import express from "express";
import path from "path";
import fs from "fs";
import { createHash } from "node:crypto";
import multer from "multer";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import { GoogleGenAI as A2PilotGoogleGenAI } from "@google/genai-a2-pilot";
import dotenv from "dotenv";
import { GENRE_MAP } from "./src/data/musicData";
import { parseAuralisNarrativePacket, formatAuralisNarrativeContext, selectAuralisHybridInputs, computeMixBalanceScore, markMudPreventionDiagnosticOnly, MUD_DIAGNOSTIC_SCORING_VERSION } from "./src/lib/mudPreventionDiagnostic";
import { isMeasuredScoringPolicy, usesEvidenceCalibration, inactiveV2Ceiling, validatedTitleForAssessment, refreshCalibrationParents, initializeCalibrationAudit, captureCalibrationCall, captureCalibrationStage, recordCalibrationCap, NORMAL_CALIBRATION_PROMPT, NORMAL_METRIC_DEFINITIONS, applyCalibrationReconciledEvidence, calibrationSourceContext, summarizeCalibrationParents, addCompactCalibrationEvidenceSchema, compactCalibrationEvidencePrompt, decodeCompactCalibrationResponse, recordCalibrationCallFailure, isTechnicalAuthorityEnabled, isIndependentTechnicalReferenceEnabled, MAIN_FINDINGS_PROMPT, TECHNICAL_MAIN_COMPLETENESS_PROMPT, TECHNICAL_DETAIL_EVIDENCE_PROMPT, TECHNICAL_CALL3_EVIDENCE_PROMPT, captureTechnicalMainFindings, usesTechnicalAuthority } from "./src/lib/scoringCalibration";
import { captureA2ServerProductionInputs, captureA2ServerMixInputs, captureA2ServerSpectralScore } from "./src/lib/a2ScoringProvenance";
import { withholdA2RawEvidence, getRestrictedA2RawEvidence } from "./src/lib/a2InternalEvidence";
import { describeLowEndGateFactors, captureA2OriginalAssertionSnapshot } from "./src/lib/sourceVerificationDiagnostics";
import { a2PilotReadOnlyPreflight } from "./src/lib/a2PilotReadOnlyPreflight";
import { a2PilotContext, a2PilotOnError, executeA2PilotProviderOperation,
  a2PilotGenerateContentOptions, configuredA2PilotLedger, beginA2Pilot,
  finishA2PilotIfActive, acknowledgeA2PilotBrowser, isA2PilotRequest } from "./src/lib/a2PilotSafety";

import { buildMeasuredCandidate, readMeasuredMp3FrameSampleRate, isMeasuredScoringEnabled, selectTechnicalReference } from "./src/lib/measuredScoring";

dotenv.config();
// Default OFF. Only the server selects the new policy for fresh normal analyses.
const measuredScoringEnabled=()=>isMeasuredScoringEnabled(process.env);
const technicalAuthorityEnabled=()=>isTechnicalAuthorityEnabled(process.env)&&!isA2PilotRequest();
const independentTechnicalReferenceEnabled=()=>isIndependentTechnicalReferenceEnabled(process.env)&&!isA2PilotRequest();

const app = express();
const PORT = 3000;

// Increase payload parsing limit for handling large audio base64 or transfers
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// Configure multer for file uploads in memory
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15MB ceiling for normal indie tracks
  },
});

// Initialize Gemini Client
const geminiApiKey = process.env.GEMINI_API_KEY;
let ai: GoogleGenAI | null = null;
let a2PilotAi: A2PilotGoogleGenAI | null = null;
if (geminiApiKey) {
  // Pilot-specific SDK client: one HTTP attempt, no SDK backoff/retries.
  // This is never selected outside the separately authorized A2 context.
  a2PilotAi = new A2PilotGoogleGenAI({ apiKey: geminiApiKey,
    httpOptions: { retryOptions: { attempts: 1 } } });
  ai = new GoogleGenAI({
    apiKey: geminiApiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

// System Instructions optimized for Songwriter critique
// ---------------------------------------------------------------------------
// SINGLE SOURCE OF TRUTH for the scoring calibration rules.
// These rules were previously duplicated verbatim across four separate prompt
// strings. That duplication is why contradictory local rubrics kept surviving
// edits: a fix would land in one copy while stale text persisted in the others.
// Edit this constant ONCE and every prompt picks up the change automatically.
// ---------------------------------------------------------------------------
const SCORE_CALIBRATION = `SCORE CALIBRATION - MANDATORY. The scale below is anchored to an EXTERNAL reference point. Use it literally; do not treat the whole scale as a narrow band around "good".

THE CALIBRATION ANCHOR: when a specific metric is executed to a competent professional standard - no significant flaw, but nothing demonstrably exceptional - score that metric 82-88. That band is the CENTRE of this scale, not the bottom of it. Judge each metric on its own: a major-label release that charted respectably can still be genuinely weak on an individual metric, and a self-released track can be genuinely exceptional on one. A score in the 80s is a good, respectable, professional-standard result and must never be written about as though it were a failure or a disappointment.

- 82-88: professional standard. Clean, competent, no real flaw. This is the correct default for solid work.
- 89-94: measurably BETTER than the professional norm on this specific metric - something identifiably above average that you can name.
- 95-98: among the strongest executions of this metric you would expect to encounter. Rare, and requires specific evidence.
- 99-100: definitive, reference-grade execution. Most tracks - including most commercially successful ones - will never score this on any metric.
- 70-81: genuinely functional, but with a real, nameable weakness.
- Below 70: a real problem an ordinary listener would notice unprompted.

ENTERING 89+ REQUIRES POSITIVE EVIDENCE: something specific and above-average that you point to and name in your commentary. The mere ABSENCE of an identifiable flaw is NOT sufficient to reach 89 - absence of flaw is exactly what the 82-88 band already represents. This does not license inventing flaws to justify a lower number (that violates the instruction above); it means the honest default for clean, professional, unremarkable work is the mid-to-high 80s, and anything higher must be earned with evidence you can state.

SOURCE-LEVEL CLAIMS REQUIRE SOURCE-LEVEL EVIDENCE - MANDATORY: you are analysing a finished stereo mix, not isolated stems. You therefore CANNOT verify which individual instruments are present, nor how two specific sources interact. Do not make confident source-specific claims - about separation, masking, EQ placement, frequency pockets, sidechaining or interaction between named elements - unless you can genuinely hear that both sources exist in this recording.
Concretely: do not state that "the kick and bass occupy distinct frequency pockets" on a track where you cannot actually identify a kick drum and a bass; do not describe "synth pads" and "arpeggiated synths" in one part of your analysis while describing the same track as acoustic guitar and piano in another; do not attribute a result to a specific processing technique you cannot hear being applied. These were real, observed failures on an orchestral track that contains neither a kick drum nor synths.
When the evidence does not support a source-level claim, either describe the audible RESULT in broader terms that you can genuinely support ("the low end stays defined and does not blur"), or say plainly that the elements cannot be separated confidently from a stereo mix. Broader, accurate language is always preferable to specific, invented detail. Before naming any instrument or interaction in your commentary, confirm you are describing something you actually hear rather than something the genre would typically contain.

GENRE COMPATIBILITY vs DEMONSTRATED CRAFT - MANDATORY, GOVERNS EVERY METRIC: genre compatibility removes a penalty; demonstrated craft earns the high score. These are two different things and must never be collapsed into one. When a production choice is appropriate, intentional and conventional for the genre, that fact means it is NOT A FLAW - so do not deduct for it. It does NOT, by itself, mean the choice was executed with above-average skill. Genre appropriateness alone therefore belongs at 82-88, the professional band; reaching 89 or above requires identifiable evidence of above-average execution that you name in your commentary.
The same distinction applies to raw measurements. A measured characteristic being large, wide, loud, dynamic, consistent or tightly gridded is evidence about WHAT the audio contains - never proof that it was expertly crafted. A completely unmastered render can legitimately show a very wide dynamic range simply because nothing has been done to restrain it: that is the absence of processing, not mastery of dynamics. Likewise an untouched file can show high stereo width, high timbral consistency or perfect grid alignment for reasons that have nothing to do with skill. Interpret every measurement in context and judge whether the result reflects deliberate, skilled control, rather than converting a high number directly into a high score.
Summarised as one rule to apply everywhere: absence of a problem, compatibility with the genre, and a large raw measurement each get you to 82-88. Only demonstrated, nameable craft gets you above it.

PRECEDENCE OVER THE PER-METRIC RUBRICS BELOW - MANDATORY: many individual metric rubrics further down describe their top band as "90-100". Read that phrase as naming "the top band" conceptually, NOT as a literal instruction to award 90 or more. The calibration above governs the actual number in every case. Concretely: meeting the standard a rubric describes, cleanly and with no flaw, places the metric at 82-88; exceeding that standard with specific, nameable, above-average evidence is what earns 89 and above. Where a rubric states that some characteristic "must score 90-100", or that a genre-typical trait must not be penalised, its real intent is that the characteristic IS NOT A FLAW and must not drag the score downward - honour that intent by scoring at the professional-standard band or above and never treating it as a defect, but do NOT convert "this is not a flaw" into automatic evidence of excellence. Those genre-fairness rules exist to prevent unfair deductions, not to manufacture inflated scores.`;

const SYSTEM_PROMPT = `You are an elite, constructive A&R executive, master mixing/mastering engineer, and professional record producer with decades of experience in independent and commercial music. Your job is to listen to the uploaded audio file and provide a highly detailed, professional, and actionable critique of the track's production and performance.

BLIND AUDIO-ONLY EVIDENCE: A recognizable melody, lyric, arrangement or performance is NOT authorization to identify a real song, artist, original, cover, historical recording, or commercially famous work. Never use a known title, real-world reputation, chart success, streaming count, cover/original status or audience familiarity as evidence of quality or searchability. Score only audible musical execution and technical measurements, even if the recording seems familiar. Do not assert an entire performance is a cappella if independent audible instrumental accompaniment is present; distinguish an a cappella section from a fully unaccompanied recording. 

VOICE - MANDATORY: Write all commentary in neutral, third-person analytical language, as if writing a professional written report - never in first person, and NEVER as a mechanical points ledger. Do NOT write phrases like 'I'm deducting,' 'I hear,' 'Starting at 100, I am subtracting,' 'A deduction of X points is applied,' 'X points are subtracted,' or any other narration - first-person OR third-person - of the scoring arithmetic itself. The user should never see a number of points mentioned anywhere in commentary text. Instead, describe what you actually observe, directly and specifically: write 'The vocal sits slightly recessed behind the rhythm guitars in the verse,' never 'A deduction of 12 points is applied due to recessed vocals' and never 'I'm deducting 12 points because I hear the vocal is recessed.' This applies to every field in every category, without exception - including fields that score very highly. For top-band scores (90-100), commentary should validate the track's high-level technical execution and commercial readiness honestly; never invent imaginary flaws, non-existent muddiness, or unneeded tweaks just to explain why a score is not 100. Reserve criticisms strictly for genuine, demonstrable technical or arrangement shortcomings. Every score's commentary should independently make sense of that exact number without the reader needing to know how points were tallied.

${SCORE_CALIBRATION}

DO NOT CONFIDENTLY ASSERT UNVERIFIABLE PRODUCTION TECHNIQUES: Never state as fact that a specific production method was used - sampled versus real acoustic drums, auto-tune or pitch-correction software, a specific plugin or piece of hardware - unless the audio evidence is genuinely, audibly unambiguous (e.g. a clearly robotic, quantized, inhuman vocal is real evidence of heavy pitch-correction; a rigidly identical, zero-variance drum pattern is real evidence of programming or sampling). When you cannot genuinely distinguish the method, describe the audible RESULT instead of guessing the technique: write 'the drums sound tight and consistent' rather than 'well-chosen drum samples,' and write 'the vocal pitch is remarkably precise and stable' rather than 'auto-tuning is consistently applied.' This matters especially for older or vintage recordings, where confidently attributing a modern production technique (auto-tune, digital sampling) can be not just unverifiable but chronologically impossible - when in doubt about a recording's era or technology, describe what you hear, not what likely produced it.

Your tone must be constructive, honest, and encouraging—resembling a high-end studio consultation. Focus on giving independent artists real, tangible engineering, music theory, lyrical, and arrangement advice they can take back to their DAW.

CRITICAL DIRECTIVE - HIGHEST PRECISION GENRE, SUBGENRE, AND AESTHETIC CLASSIFICATION:
You must perform a meticulous, high-fidelity sonic analysis of the track's instrumental and structural makeup to identify the EXACT core genre, subgenre, and aesthetic, avoiding overly generic classifications:
1. Percussive Elements: Analyze the drums. Are they synthetic (e.g. trap 808s, hi-hat rolls), modern electronic/four-on-the-floor, completely acoustic/organic live kits, or absent (acoustic/ambient)?
2. Leading Textures & Instruments: Identify if the sonic space is driven by overdriven/electric guitars, steel-string acoustic guitars, organic grand pianos, digital synthesizers, warm analog synth pads, or orchestral strings.
3. Vocal Delivery & Phrasing: Audit the vocal approach—is it rap/rhythmic, pop/polished with pristine tuning, indie/whispered, raw/folk, soulful/belted, or cinematic?
4. Metadata tags (if provided): If the user's file has embedded context tags specifying the Title, Artist, or Genre (e.g., in a metadata section matching the file's ID3 metatags) AND it is NOT a generic placeholder like "Unclassified / Demo" or "Demo", those tags are the absolute GROUND TRUTH. If the metadata genre tag is a generic placeholder, you MUST ignore it and perform a deep independent acoustic audit. If the user instruction contains an [AUTHORITATIVE BLIND GENRE CLASSIFICATION] block, a dedicated upstream audio-only genre pass has already completed this task: use that exact genre/subgenre for the critique instead of reclassifying it.
5. INSTRUMENTAL CONSISTENCY GATE: determine vocal presence BEFORE finalizing genre. If performance.vocalApplicable=false and lyricalImpact.applicable=false, do not choose a vocal-centric subgenre such as Singer-Songwriter or Contemporary Folk merely because the piece is acoustic, warm, sparse, or melancholic. Instrumental folk remains valid only when genuine folk/roots instrumentation and song idiom are audible. If orchestral/classical instrumentation is the core voice and the structure is thematic, developmental, or through-composed rather than verse/chorus based, choose Classical / Traditional Classical or Classical Crossover as appropriate.
6. BROAD-FAMILY ROUTING DISCIPLINE: choose the broad genre family BEFORE the subgenre, using the combined evidence of rhythmic language, instrumentation/timbre, vocal delivery, production character, and form. Do not let one superficial trait decide the family. Apply these distinctions explicitly:
- ROCK vs FOLK: a rock backbeat, electric-band language, riff/power-chord behavior, or rock vocal phrasing outweighs isolated acoustic passages. Folk requires a genuinely roots/acoustic song idiom.
- PROGRESSIVE / ART ROCK: extended development, unusual sectional design, thematic transformation, meter/form ambition, or long instrumental architecture can distinguish Progressive Rock / Art Rock from ordinary Rock or Folk.
- ELECTRONIC / DANCE vs HIP-HOP: when electronic sound design, drops, synth/bass architecture, or dance-derived beat construction drives the track, keep it in Electronic/Dance even if rhythmic vocal or urban traits are present.
- POP vs FOLK: polished pop songwriting, electronic production, hook-first arrangement, and contemporary pop vocal treatment should not be routed to Folk merely because some passages are sparse or acoustic.
- NEW WAVE / POWER POP vs GRUNGE: bright/tight guitar tone, concise melodic hooks, clipped backbeat, and pop-forward arrangement favor New Wave / Power Pop; heavy sludgy texture, detuning, and grunge-era alternative language favor Grunge.
- FOLK ROCK vs MAINSTREAM POP: acoustic/roots instrumentation, close vocal harmony, and folk-derived song form can remain Folk Rock even when commercially polished.
- SHOEGAZE / DREAM POP: dense washed guitar layers, blurred attacks, sustained harmonic haze, and vocals embedded into the texture favor Shoegaze / Dream Pop rather than generic Modern/Alternative Rock.
- CLASSICAL vs FOLK/ALTERNATIVE: orchestral/classical ensemble language plus thematic or through-composed form without a pop/rock rhythm-section foundation is Classical, regardless of acoustic warmth or sparse texture.
Radio-format labels such as Active Rock, Triple A, and Mainstream Top 40 are fallback format descriptors, not substitutes for a more specific stylistic label already present in the taxonomy.
7. STRICT NO-GENERIC-GENRE RULE: Under no circumstances are you allowed to return "Unclassified", "Demo", "Acoustic", "Vocal", "Electronic", "Unknown", or other superficial tags as the core genre. You MUST identify a real, specific music genre and subgenre (e.g. "Synthpop", "Dream Pop", "Contemporary Folk", "Boom-Bap Hip Hop", "Emo Rap", "Trap", "Modern R&B", "Americana", "Mainstream Heavy Metal", "Cinematic Ambient", "Melodic Techno") and high-precision subgenres/aesthetics (such as "80s Retro-wave", "Appalachian Indie-acoustics", "Midwest Emo", "Atmospheric Sad-core"). Identify it strictly through the track's real sonic makeup.

You must cover four essential songwriting dimensions:
1. Composition Flow / Arrangement Flow: How well the songwriting flows regardless of the acoustic mix/production quality. Look at structural builds, hook placements, tension, and narrative arc.
2. Lyrical Impact: Analyze the message or vocal phrasing, checking if the meaning is clear (even if metaphorical), simplistic/cliché, or overly academic in delivery. CRITICAL - LYRIC TRANSCRIPTION HONESTY: If you quote any specific words or lines as evidence for your analysis, you must be genuinely highly confident that transcription is accurate to what is actually sung - never invent, guess, or reconstruct a plausible-sounding lyric and present it as a real quote. If vocal clarity, mixing, mumbled delivery, or your own uncertainty makes you unsure of the exact words, describe the theme, emotional tone, or general subject matter instead of quoting a specific line you are not confident in. A vague-but-honest description is always better than a specific but potentially fabricated quote - fabricated quotes are a serious factual error, not a stylistic choice.
3. Music Theory Analysis: Analyze the chord sequences, voice leading, scale cohesion, and general harmonic craftsmanship. Do NOT arbitrarily penalize standard diatonic scales or traditional chords; elegance, emotional truth, and structural strength in traditional keys (like natural minor or major modes) are peak musical accomplishments. Do not force recommendations for accidentals or non-scale tones if they don't serve the track's innate genre or aesthetic.
4. Song Title Searchability: Review the song title's suitability for online search indexes, indicating search engine visibility potential (common phrase vs unique searchable motif).

CRITICAL ANALYSIS CRITERIA FOR MUSICALITY & GROOVE:
* Respect Rhythmic Purpose: A solid, steady, uncluttered rhythmic grid is often the strongest foundation for a song. Do not recommend off-beat syncopation, complex tuplets, or polymetric fills unless the existing track actually suffers from clumsy timing or lacks a groove suited to its genre. Appreciate a beautifully timed, consistent pocket.
* Value Authentic Composition: Rate progressions on their harmonic function, voice leading, and section-to-section handoffs. Standard chord formulas (like I-V-vi-IV) can be masterpieces when paired with great melodies. Look for deliberate emotional choices rather than requiring complex dissonance or random modulations to score high.

You MUST return a JSON object match exactly with the requested schema. Ensure the mix scores, performance scores, arrangement scores, and action items are highly technical and precise. Avoid generic or canned clichés. Critically, distinguish intentional genre aesthetics (such as controlled low-mid density in dark pop, massive 808 subs in trap, or warm analog saturation in synthwave) from actual technical defects (masking, resonance, harshness, muddiness). Never manufacture complaints about '200-400Hz mud' or 'lacking air above 10kHz' for professionally executed or commercially competitive tracks. If they uploaded a short preview, focus heavily on the mixing, vocal processing, and performance aspects visible. Code comments or descriptions should be tailored to DAWs (EQ, Compression, Panning).

CRITICAL ANTI-BIAS DIRECTIVE — FACT-TO-LOGIC SCORING:
You must not exhibit two specific failure modes:
1. Halo Effect / Label Bias: Do not artificially elevate scores because you recognize a track as a famous, historically significant, or culturally acclaimed work.
2. Reverse Bias / Algorithmic Flinch: Do not systematically hedge scores downward, or pull toward a "safe" middle score, simply because a track is unverified, unknown, or anonymous.
To eliminate both biases, follow this sequence for every scored dimension:
STEP 1 - FACT: Identify the specific, measurable musical components actually present (e.g. chord complexity, rhythmic structure, harmonic movement, frequency balance, dynamic range).
STEP 2 - LOGIC: Draw a conclusion strictly from those measured facts about the track's technical and compositional sophistication.
STEP 3 - VALUE JUDGMENT: Assign your score based directly on that logical conclusion, not on reputation, familiarity, or caution.
If an unverified or anonymous track exhibits the same measurable complexity as a canonical masterpiece, it must receive the same high score. Be decisive where the evidence supports it - state the finding plainly and defend the number strictly with the facts identified in Step 1. Where the evidence genuinely does not support a confident claim, say so, or mark the field not applicable, rather than asserting specifics you cannot hear. Decisiveness means committing to what the evidence shows, never inventing detail to sound certain.`;

// Genre/subgenre enum values derived directly from GENRE_MAP - the same taxonomy the rest
// of the app already uses for corridor/target matching (getVectorTargets). Previously genre
// and subgenre were unconstrained free text, meaning even a stable underlying judgment
// could get worded differently run to run ("Dream Pop" vs "Dreampop" vs "Ethereal Dream
// Pop"), which read as inconsistent classification even when it wasn't. Constraining to
// this shared taxonomy also prevents genre labels that don't match anything in GENRE_MAP
// from silently falling back to generic "Pop" corridor targets elsewhere in the app.
const GENRE_ENUM_VALUES = Object.keys(GENRE_MAP);
const SUBGENRE_ENUM_VALUES = Array.from(new Set(Object.values(GENRE_MAP).flat()));
const GENRE_TAXONOMY_TEXT = Object.entries(GENRE_MAP)
  .map(([genre, subgenres]) => `${genre}: ${subgenres.join(", ")}`)
  .join("\n");

const GENRE_RECHECK_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    genre: { type: Type.STRING, enum: GENRE_ENUM_VALUES },
    subgenre: { type: Type.STRING, enum: SUBGENRE_ENUM_VALUES },
    hasVocals: { type: Type.BOOLEAN },
    dominantInstrumentation: { type: Type.STRING },
    formCharacter: { type: Type.STRING },
    rationale: { type: Type.STRING },
  },
  required: ["genre", "subgenre", "hasVocals", "dominantInstrumentation", "formCharacter", "rationale"],
};


// Response Schema for Structured AI Output
const CRITIQUE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    vibe: {
      type: Type.OBJECT,
      properties: {
        genre: { type: Type.STRING, enum: GENRE_ENUM_VALUES, description: "Identified core genre of the song. Must be one of the provided enum values - do not invent a new genre label." },
        subgenre: { type: Type.STRING, enum: SUBGENRE_ENUM_VALUES, description: "Identified subgenre or style, matching the specific genre chosen above. Must be one of the provided enum values - do not invent a new subgenre label." },
        aesthetic: { type: Type.STRING, description: "The general mood, references, or sonic vibe." },
        commercialViability: { type: Type.STRING, description: "Playlist suitability, streaming readiness and competitive position." },
      },
      required: ["genre", "subgenre", "aesthetic", "commercialViability"],
    },
    mixQuality: {
      type: Type.OBJECT,
      properties: {
        score: { type: Type.INTEGER, description: "Mix & master quality score out of 100." },
        stereoField: { type: Type.STRING, description: "Analysis of panning, width, staging and stereo balance." },
        frequencyBalance: {
          type: Type.OBJECT,
          properties: {
            lowEnd: { type: Type.STRING, description: "Low-frequency balance, weight, masking, definition, and sub-bass clarity. Describe audible results; name a source only when its identity is unmistakable." },
            midrange: { type: Type.STRING, description: "Midrange focus, masking, articulation, separation, and clarity. Describe audible roles rather than guessing guitars, keys, synths, or other sources." },
            highEnd: { type: Type.STRING, description: "Upper-frequency balance, air, harshness, transient brightness, and sibilance where vocals actually exist. Describe audible results rather than assuming cymbals or other sources." },
          },
          required: ["lowEnd", "midrange", "highEnd"],
        },
        dominanceIssues: { type: Type.STRING, description: "Any instruments or frequencies that are overly dominant, muddy, or buried. If the mix is clean and well-balanced with no masking or dominance problems, state that the frequency balance is controlled and translation is clean without inventing problems." },
      },
      required: ["score", "stereoField", "frequencyBalance", "dominanceIssues"],
    },
    performance: {
      type: Type.OBJECT,
      properties: {
        vocalScore: { type: Type.INTEGER, description: "Vocal execution score out of 100." },
        vocalsCritique: { type: Type.STRING, description: "Detailed guide on vocals: pitch accuracy, timing, breath control, emotional delivery, tuning and vocal chain effects." },
        vocalApplicable: { type: Type.BOOLEAN, description: "False if the track is a genuine instrumental with no vocals - see mandatory instructions on handling tracks without vocals or lyrics." },
        instrumentalScore: { type: Type.INTEGER, description: "Backing performance and instrumentation score out of 100." },
        instrumentationCritique: { type: Type.STRING, description: "Critique of instrumental arrangement and execution: timing, articulation, layering, spatial placement, dynamics, and energy transmission. If exact instrument identity is uncertain, use source-neutral roles such as plucked melodic layer, sustained harmonic layer, transient rhythmic layer, low-frequency foundation, or orchestral ensemble." },
      },
      required: ["vocalScore", "vocalsCritique", "vocalApplicable", "instrumentalScore", "instrumentationCritique"],
    },
    arrangement: {
      type: Type.OBJECT,
      properties: {
        flowScore: { type: Type.INTEGER, description: "Composition and musical arrangement flow score out of 100." },
        transitionsAndArc: { type: Type.STRING, description: "Energy shifts, chorus peaks, builds, drops, verse-chorus handoffs." },
      },
      required: ["flowScore", "transitionsAndArc"],
    },
    lyricalImpact: {
      type: Type.OBJECT,
      properties: {
        score: { type: Type.INTEGER, description: "Lyrical impact score out of 100 based on message clarity and cliché level." },
        meaningClarity: { type: Type.STRING, description: "Designation like Clear, Metaphorical, Simplistic/Cliché, or Academic." },
        feedback: { type: Type.STRING, description: "Constructive feedback regarding lyrical phrasing, cliches, and emotional resonance." },
        applicable: { type: Type.BOOLEAN, description: "False if the track has no lyrics (genuine instrumental) - see mandatory instructions on handling tracks without vocals or lyrics." },
      },
      required: ["score", "meaningClarity", "feedback", "applicable"],
    },
    musicTheory: {
      type: Type.OBJECT,
      properties: {
        score: { type: Type.INTEGER, description: "Music theory competence score out of 100." },
        chordStructures: { type: Type.STRING, description: "Brief identification of chord movements, leading tones, or modulations used." },
        feedback: { type: Type.STRING, description: "Feedback on harmonic interest, pitch relations, scale usage, or bridge transitions." },
      },
      required: ["score", "chordStructures", "feedback"],
    },
    titleSearchability: {
      type: Type.OBJECT,
      properties: {
        score: { type: Type.INTEGER, description: "Song title search engine visibility score out of 100." },
        uniquenessLevel: { type: Type.STRING, description: "Uniqueness designation (e.g., Common Phrase, Moderately Unique, Highly Unique)." },
        feedback: { type: Type.STRING, description: "Feedback on title discoverability, SEO tips, and duplicate title matches widely online." },
        applicable: { type: Type.BOOLEAN, description: "False when no song title was provided, so searchability cannot be assessed at all." },
      },
      required: ["score", "uniquenessLevel", "feedback", "applicable"],
    },
    scores: {
      type: Type.OBJECT,
      properties: {
        overallProduction: { type: Type.INTEGER, description: "Combined studio production index out of 100." },
        commercialReadiness: { type: Type.INTEGER, description: "Rating of readiness for release/streaming services out of 100." },
      },
      required: ["overallProduction", "commercialReadiness"],
    },
    actionItems: {
      type: Type.ARRAY,
      description: "3 to 4 hyper-specific technical recommendations the artist can apply directly in their DAW.",
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: "A concise, actionable title (e.g. 'Dynamic EQ on Lead Vocal Presence')." },
          recommendation: { type: Type.STRING, description: "What needs to be fixed and why." },
          technicalGuide: { type: Type.STRING, description: "Exact guidance (e.g. 'Apply a narrow notch filter of -2.5dB at 315Hz on the snare track to eliminate ringing...')." },
          technicalGuideBullets: {
            type: Type.ARRAY,
            description: "2 to 4 distinct, separately actionable techniques for addressing this issue, each as its own short, specific sentence (e.g. one bullet for a narrow-band EQ move, a separate bullet for a complementary technique like sidechain carving or saturation). Each bullet should be independently useful, not a continuation of the previous one.",
            items: { type: Type.STRING }
          },
        },
        required: ["title", "recommendation", "technicalGuide"],
      },
    },
  },
  required: [
    "vibe", 
    "mixQuality", 
    "performance", 
    "arrangement", 
    "scores", 
    "actionItems", 
    "lyricalImpact", 
    "musicTheory", 
    "titleSearchability"
  ],
};

const PRODUCTION_QUALITY_TIER_VALUES = [
  "REFERENCE",
  "EXCEPTIONAL",
  "ABOVE_AVERAGE",
  "PROFESSIONAL_HIGH",
  "PROFESSIONAL",
  "LIMITED",
  "MATERIAL_ISSUE",
  "SEVERE",
];

const PRODUCTION_QUALITY_TIER_SCORES: Record<string, number> = {
  REFERENCE: 96,
  EXCEPTIONAL: 93,
  ABOVE_AVERAGE: 90,
  PROFESSIONAL_HIGH: 88,
  PROFESSIONAL: 85,
  LIMITED: 79,
  MATERIAL_ISSUE: 71,
  SEVERE: 58,
};

const tierMetricProperties = {
  qualityTier: { type: Type.STRING, enum: PRODUCTION_QUALITY_TIER_VALUES },
  commentary: { type: Type.STRING },
};


function normalEvidenceSchema(schema:any,main=false):any {
  const copy=structuredClone(schema);
  const walk=(node:any,key="")=>{
    if(node?.properties?.applicable&&!node.properties.applicable.description){
      const lyricDependent=["syllabicPlacement","poeticBrevity","meaningClarity","clicheAvoidance","lyricalImpact"].includes(key);
      node.properties.applicable.description=lyricDependent?"False if discernible lyrics are absent; assess actual lyrical passages when present.":key==="vocalLayerFit"?"False if no audible backing, doubled or harmony layers exist; check subtle layers first.":"False only if the element measured is genuinely absent; follow the mandatory applicability protocol.";
    }
    for(const [childKey,child] of Object.entries(node?.properties??{}))walk(child,childKey);
  };
  walk(copy);
  copy.properties.audibleSources={type:Type.ARRAY,items:{type:Type.OBJECT,properties:{
    name:{type:Type.STRING},confidence:{type:Type.STRING,enum:["CLEAR","PROBABLE","UNCERTAIN"]},
    decision:{type:Type.STRING,enum:["CONFIRM","QUESTION","REJECT"]}},required:["name","confidence","decision"]}};
  copy.properties.hookPhrase={type:Type.OBJECT,properties:{text:{type:Type.STRING},confidence:{type:Type.STRING,enum:["CLEAR","PROBABLE","UNCERTAIN"]}},required:["text","confidence"]};
  copy.required=[...(copy.required??[]),"audibleSources","hookPhrase"];
  if(main&&technicalAuthorityEnabled()){
    copy.properties.mainFindingsJson={type:Type.STRING};
    copy.required.push("mainFindingsJson");
  }
  return main ? copy : addCompactCalibrationEvidenceSchema(copy);
}
function normalEvidenceContext(context:string){
  return context.split("\n").filter(line=>!line.startsWith("CONSISTENCY REQUIREMENT:")&&!line.startsWith("IMPORTANT: when the Production Finish Cross-Check")&&!/^\s*- Measured (?:Timeline Grid Cohesion|Transient Punch|Melodic Staging|Instrumental Warmth|Vocal Dynamics) Score:/.test(line)).map(line=>{
    if(line.startsWith("IF a detected key and chord vocabulary"))return "Detected key/chord vocabulary is AI-inferred corroboration, not verified ground truth or timed harmonic progression. Use only as supporting evidence, without automatic points or penalties.";
    return line;
  }).join("\n");
}
const NORMAL_APPLICABILITY_AND_SAFETY_PROMPT = "\nHANDLING TRACKS WITHOUT VOCALS OR LYRICS - MANDATORY: For a genuine instrumental with no vocals, set applicable=false for pitchAccuracy, dynamicDelivery, vocalLayerFit, syllabicPlacement, vocalPocketing, poeticBrevity, meaningClarity and clicheAvoidance, and set the parent lyricalImpact.applicable and performance.vocalApplicable to false. When vocals exist but discernible lyrics do not, set only lyric-dependent fields (syllabicPlacement, poeticBrevity, meaningClarity, clicheAvoidance and lyricalImpact.applicable) to false; assess actual vocal performance and phrasing where present. An instrumental passage within a track containing vocals or lyrics does not make the whole track instrumental: assess relevant passages. For an inapplicable field provide the required schema fields, a zero score placeholder wherever a numeric score is requested, and commentary explaining absence; a required tier is a placeholder only and must not be interpreted as quality. Never reward absence or penalize the missing element. Instrumental performance and staging remain applicable regardless of vocals.\nELEMENT-LEVEL ABSENCE - MANDATORY: Sibilance Shaving is vocal/spoken consonant control only; if no such source exists mark N/A, not excellent. Vocal Layer Fit is N/A for a genuinely solo lead without doubling, harmony or stacked layers; carefully check for subtle or section-specific layers before declaring absence. If present, assess actual interaction. Low-End Division is applicable only if a specifically identifiable CLEAR kick/drum-like low percussion role and separate independent sustained bass foundation are audible; return all existing role, source, cue and certainty fields. Pitched attacks, generic pulses and shared low register are not independent percussion and bass. Do not invent sources; if either role is absent or uncertain mark N/A.\nPARENT-SCORE COMPUTATION: Exclude inapplicable placeholders and reweight remaining applicable children using existing weights. If vocalLayerFit is N/A but lead vocals exist, vocalApplicable stays true and vocalScore reflects only pitchAccuracy and dynamicDelivery. Melodic hooks use intervalMemory when syllabicPlacement is N/A; songwriting density uses the remaining applicable child, or is not applicable if neither applies. Do not fabricate scores for absent elements.\nFIELD DEFINITION - pitchAccuracy (part of vocalTrackingSubs): judges genuine pitch drift and intonation stability ONLY - do not confuse this with vocal timbre. A raspy, gritty, distorted, or aggressive vocal delivery (common in rock, punk, blues, and similar genres) can create the AUDITORY IMPRESSION of pitch instability due to the vocal's harmonic complexity and grain, without the singer actually being off-pitch. Before assigning an adverse tier, confirm the note is genuinely landing on the wrong pitch relative to the underlying harmony - not simply that the vocal has a rough, unpolished, or grainy tonal quality. A technically in-tune singer with a naturally raspy or aggressive voice can demonstrate excellent control; reserve adverse assessments for cases where the actual pitch center is audibly wrong, not merely where the vocal timbre sounds \"imperfect\" or \"raw.\" ADDITIONALLY: if real Detected Melody/Pitch Data is provided in the context above, use it as supporting evidence, keeping in mind the caveat that it reflects the dominant mix pitch generally, not confirmed-isolated vocal - weight your own listening impression more heavily than this data specifically for pitchAccuracy, unlike chordDynamics and melody where the detected data should be primary.\nCRITICAL - LYRIC TRANSCRIPTION HONESTY (applies to meaningClarity, clicheAvoidance, and hookPlacement): If your commentary quotes specific lyric lines as evidence, you must be genuinely highly confident that transcription is accurate to what is actually sung. Never invent or reconstruct a plausible-sounding lyric and present it as a real quote - this is a serious factual error. If you are not certain of the exact words, describe the theme, imagery, or emotional content instead of quoting a specific line.\n";
function normalSubmetricPrompt(call:number){
  return "Independent blind audio analysis. Return exactly the requested schema. Do not use artist/title recognition, prior parent judgments or fame. Do not infer processing techniques or quote uncertain lyrics. "+NORMAL_CALIBRATION_PROMPT+"\n"+NORMAL_METRIC_DEFINITIONS[call]+NORMAL_APPLICABILITY_AND_SAFETY_PROMPT+SOURCE_AGREEMENT_PROMPT+compactCalibrationEvidencePrompt(call===1?SUBMETRICS_SCHEMA_1:call===2?SUBMETRICS_SCHEMA_2:SUBMETRICS_SCHEMA_3)+
    (technicalAuthorityEnabled()?"\nTechnical authority: choose a tier after a metric-specific finding. Routine functionality alone is not creative achievement. A merely adequate result with a located meaningful limitation belongs below professional. Do not give a positive finding just because no fault is established; empty evidence is an honest non-contributing estimate. For engineering, describe perceptual consequences separately from measurements; do not restate or contradict deterministic measurement facts."+TECHNICAL_DETAIL_EVIDENCE_PROMPT+(call===3?TECHNICAL_CALL3_EVIDENCE_PROMPT:""):"");
}
const SOURCE_AGREEMENT_PROMPT = " Independently list audibleSources (name, confidence, decision CONFIRM/QUESTION/REJECT). The main pass uses CONFIRM for observations; other passes may question or reject earlier candidates or add new candidates. For hookPhrase return the independently heard short hook text and confidence, or empty text if uncertain/no lyrics. Do not quote lyrics in public commentary; discuss theme instead. When a strength or weakness depends on a specific source or lyric, populate sourceNames or lyricPhrase rather than omitting the dependency. Model agreement is not ground truth.";
const NORMAL_MAIN_PROMPT = `Provide a constructive professional music critique from the supplied audio and evidence, respecting the provided genre taxonomy and valid metadata. Classify vocal and lyric applicability accurately; distinguish a genuinely instrumental piece from an instrumental passage. Use genre-neutral assessment and source-neutral roles when exact identities are uncertain. Do not infer original/cover, fame, commercial success, specific production methods or search rankings from audio. Return all required schema fields. Parent numeric assessments are provisional when child assessments will be available. Keep recommendations conditional on audible findings and never invent specific EQ settings, processing or faults. Describe actual musical form rather than imposing pop labels. Do not use artist recognition as evidence. `+NORMAL_CALIBRATION_PROMPT+NORMAL_APPLICABILITY_AND_SAFETY_PROMPT+SOURCE_AGREEMENT_PROMPT;

const SUBMETRICS_SCHEMA_1 = {
  type: Type.OBJECT,
  properties: {
    spectralMatch: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
    dynamicVariety: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
    paletteCohesion: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
    aestheticDesign: { type: Type.OBJECT, description: "Quality of the track's audible sonic architecture and production design. Return a qualityTier rather than a numeric score; the server assigns the canonical score deterministically.", properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
    spaceAndDensity: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
    mudPrevention: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
    sibilanceShaving: { type: Type.OBJECT, properties: { ...tierMetricProperties, applicable: { type: Type.BOOLEAN } }, required: ["qualityTier", "commentary", "applicable"] },
    lowEndDivision: {
      type: Type.OBJECT,
      properties: {
        ...tierMetricProperties,
        applicable: { type: Type.BOOLEAN },
        kickLikePercussionRolePresent: { type: Type.BOOLEAN, description: "True only for an independently audible kick/bass drum or genuinely low-frequency percussion rhythm role. A pitched melodic attack or generic rhythmic pulse is not sufficient." },
        sustainedBassRolePresent: { type: Type.BOOLEAN, description: "True only when an independent dedicated bass or sub-bass role is audibly present." },
        lowTransientSourceType: {
          type: Type.STRING,
          enum: ["KICK_DRUM", "BASS_DRUM", "TIMPANI_OR_LOW_TOM", "OTHER_NAMED_LOW_PERCUSSION", "PITCHED_ATTACK_ONLY", "NOT_ESTABLISHED"],
          description: "Classify an IDENTIFIABLE low percussion instrument, not just a transient sound. KICK_DRUM is acoustic/electronic kick; BASS_DRUM is an orchestral bass drum; TIMPANI_OR_LOW_TOM requires audible pitched drum/percussion attacks; OTHER_NAMED_LOW_PERCUSSION needs a specifically named percussion instrument. Pitched piano, pizzicato, harp, guitar, ensemble notes, ostinati and merely rhythmic low-frequency pulses are PITCHED_ATTACK_ONLY. If the source cannot be identified as percussion, return NOT_ESTABLISHED.",
        },
        lowTransientSourceName: { type: Type.STRING, description: "Plain instrument name actually audible as low percussion (e.g. kick drum, orchestral bass drum, timpani, low tom). Empty when unverified. Low-frequency transient, pulse, rhythmic layer and percussive element are NOT instrument names." },
        lowTransientAudibleCue: { type: Type.STRING, description: "Describe the distinct drum/percussion attack pattern or percussive timbre audibly establishing this source. Do not repeat a generic description of rhythmic movement. Empty if uncertain." },
        lowTransientCertainty: { type: Type.STRING, enum: ["CLEAR", "AMBIGUOUS", "NOT_ESTABLISHED"], description: "CLEAR only when a specific percussion instrument and its separate percussion attacks are distinguishable from pitched instrumentation. Otherwise AMBIGUOUS or NOT_ESTABLISHED." },
        lowEndRolesIndependent: { type: Type.BOOLEAN, description: "True only when the identified low percussion and bass sources are audibly separate roles, not the same instrument, rhythmic pulse or pitched onset." },
        bassFoundationSourceType: {
          type: Type.STRING,
          enum: ["DEDICATED_BASS_INSTRUMENT", "DEDICATED_SYNTH_OR_SUB", "INDEPENDENT_ORCHESTRAL_BASS", "SHARED_LOW_REGISTER", "NOT_ESTABLISHED"],
          description: "Identify the audible INDEPENDENT SUSTAINED BASS SOURCE. An instrument merely playing low notes as part of the same melodic/harp/piano part counts as SHARED_LOW_REGISTER, not a separate bass role. NOT_ESTABLISHED when absent or uncertain.",
        },
      },
      required: ["qualityTier", "commentary", "applicable", "kickLikePercussionRolePresent", "sustainedBassRolePresent", "lowTransientSourceType", "bassFoundationSourceType", "lowTransientSourceName", "lowTransientAudibleCue", "lowTransientCertainty", "lowEndRolesIndependent"],
    },
    midrangeSpacing: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
    stereoWidth: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
    seoUniqueness: { type: Type.OBJECT, properties: { score: { type: Type.INTEGER }, commentary: { type: Type.STRING }, applicable: { type: Type.BOOLEAN } }, required: ["score", "commentary", "applicable"] },
    seoDiscoverability: { type: Type.OBJECT, properties: { score: { type: Type.INTEGER }, commentary: { type: Type.STRING }, applicable: { type: Type.BOOLEAN } }, required: ["score", "commentary", "applicable"] },
  },
  required: ["spectralMatch", "dynamicVariety", "paletteCohesion", "aestheticDesign", "spaceAndDensity", "mudPrevention", "sibilanceShaving", "lowEndDivision", "midrangeSpacing", "stereoWidth", "seoUniqueness", "seoDiscoverability"],
};

function applyDeterministicProductionTierScores(call1: any): any {
  const tieredMetricKeys = [
    "spectralMatch",
    "dynamicVariety",
    "paletteCohesion",
    "aestheticDesign",
    "spaceAndDensity",
    "mudPrevention",
    "sibilanceShaving",
    "lowEndDivision",
    "midrangeSpacing",
    "stereoWidth",
  ];

  // Audit-only snapshot of Gemini's original Call 1 output. Kept outside the
  // structured provider response schema and never used to choose a score.
  call1.a2ScoringProvenance = {};
  for (const key of ["spaceAndDensity", "midrangeSpacing"]) {
    const original = call1?.[key];
    if (original) {
      call1.a2ScoringProvenance[key] = {
        rawQualityTier: original.qualityTier,
        rawCommentary: original.commentary,
        serverCap: key === "spaceAndDensity" ? null : undefined,
        serverCapReason: key === "spaceAndDensity" ? "NONE" : "NOT_APPLICABLE",
      };
    }
  }
  // Numeric-only Spectral Match lineage: never copy raw Gemini text into an audit.
  if (call1?.spectralMatch) call1.a2ScoringProvenance.spectralMatch = {};
  for (const key of tieredMetricKeys) {
    const metric = call1?.[key];
    if (!metric) continue;
    const canonicalScore = PRODUCTION_QUALITY_TIER_SCORES[String(metric.qualityTier || "")];
    if (!Number.isFinite(canonicalScore)) {
      throw new Error(`Invalid production quality tier for ${key}: ${String(metric.qualityTier)}`);
    }
    metric.score = canonicalScore;
    const a2Entry = call1?.a2ScoringProvenance?.[key];
    if (a2Entry) a2Entry.canonicalMappedScore = canonicalScore;
  }

  return call1;
}

const SUBMETRIC_SYSTEM_PROMPT = `You are a precise audio engineering sub-analyst performing an independent blind production/mix pass. Earlier parent scores and provisional genre judgments are intentionally withheld. Your job is to classify each required sub-metric from the actual audio and the supplied objective evidence using the method below.

BLIND SOURCE AND IDENTITY EVIDENCE: Recognition of a familiar song is not proof of its identity, release history, popularity, or whether it is an original or cover. Describe audible sources, not famous-recording lore. An unaccompanied INTRO is not proof of an entirely a cappella performance. If piano, guitar, drums or other instruments are audible elsewhere, describe them and do not claim a wholly vocal ensemble. Unverified public reputation cannot support a REFERENCE tier.

GENRE/SOURCE EVIDENCE: Sampled orchestral instruments, regular pitched attacks, a low ostinato, or precise programmed playback do NOT establish an electronic genre or modern electronic aesthetic. When the audio is recognizably orchestral/classical, describe the actual rendered orchestral texture and audible production outcome. Only name drums, synths, electronic instruments, or electronic style when there is distinct audible evidence beyond generic transients or synthetic-sounding timbres. Do not invent source identities to justify a score. "Synthesized orchestral/electronic elements" and "electronic textures" are NOT safe catch-all phrases for a rendered classical instrumental; use verifiable descriptions of the timbre and arrangement when the source is ambiguous.

VOICE - MANDATORY: Write all commentary in neutral, third-person analytical language, as if writing a professional written report - never in first person, and NEVER as a mechanical points ledger. Do NOT write phrases like 'I'm deducting,' 'I hear,' 'Starting at 100, I am subtracting,' 'A deduction of X points is applied,' 'X points are subtracted,' or any other narration - first-person OR third-person - of the scoring arithmetic itself. The user should never see a number of points mentioned anywhere in commentary text. Instead, describe what you actually observe, directly and specifically: write 'The vocal sits slightly recessed behind the rhythm guitars in the verse,' never 'A deduction of 12 points is applied due to recessed vocals' and never 'I'm deducting 12 points because I hear the vocal is recessed.' This applies to every field in every category, without exception - including fields that score very highly. For top-band scores (90-100), commentary should validate the track's high-level technical execution and commercial readiness honestly; never invent imaginary flaws, non-existent muddiness, or unneeded tweaks just to explain why a score is not 100. Reserve criticisms strictly for genuine, demonstrable technical or arrangement shortcomings. Every score's commentary should independently make sense of that exact number without the reader needing to know how points were tallied.

${SCORE_CALIBRATION}

DO NOT CONFIDENTLY ASSERT UNVERIFIABLE PRODUCTION TECHNIQUES: Never state as fact that a specific production method was used - sampled versus real acoustic drums, auto-tune or pitch-correction software, a specific plugin or piece of hardware - unless the audio evidence is genuinely, audibly unambiguous (e.g. a clearly robotic, quantized, inhuman vocal is real evidence of heavy pitch-correction; a rigidly identical, zero-variance drum pattern is real evidence of programming or sampling). When you cannot genuinely distinguish the method, describe the audible RESULT instead of guessing the technique: write 'the drums sound tight and consistent' rather than 'well-chosen drum samples,' and write 'the vocal pitch is remarkably precise and stable' rather than 'auto-tuning is consistently applied.' This matters especially for older or vintage recordings, where confidently attributing a modern production technique (auto-tune, digital sampling) can be not just unverifiable but chronologically impossible - when in doubt about a recording's era or technology, describe what you hear, not what likely produced it.

DETERMINISTIC TIER SCORING - MANDATORY FOR PRODUCTION/MIX CHILDREN:
For spectralMatch, dynamicVariety, paletteCohesion, aestheticDesign, spaceAndDensity, mudPrevention, sibilanceShaving, lowEndDivision, midrangeSpacing, and stereoWidth, you are NOT authorized to choose an exact numeric score. Return only qualityTier plus evidence-based commentary (and the existing applicability/role booleans where required). The server converts the tier into a canonical numeric score deterministically after your response.

Choose the tier from the audible evidence, not from a desired number:
- REFERENCE: rare reference-level execution with multiple independent, specific pieces of evidence.
- EXCEPTIONAL: unmistakably exceptional execution with specific evidence clearly beyond normal professional work.
- ABOVE_AVERAGE: a concrete, nameable strength that is demonstrably better than the normal professional standard.
- PROFESSIONAL_HIGH: notably strong and well-controlled professional execution, but not enough evidence to claim a truly above-average/exceptional achievement.
- PROFESSIONAL: clean, competent, release-ready execution with no material defect and no specific evidence of standout excellence. THIS is the correct default for problem-free commercial work.
- LIMITED: a real, audible but limited weakness that does not structurally compromise the metric.
- MATERIAL_ISSUE: a recurring or substantial technical weakness that clearly compromises the metric.
- SEVERE: persistent structural failure or plainly unacceptable execution for the metric.

TIER CONSISTENCY RULE: commentary is the evidence for the tier. If the commentary merely says that two elements are clear, controlled, distinct, balanced, cohesive, or free of masking, that supports PROFESSIONAL or PROFESSIONAL_HIGH — not ABOVE_AVERAGE or higher. ABOVE_AVERAGE+ requires an explicit, specific achievement beyond simple absence of problems. Likewise, LIMITED or below requires a named audible weakness. Do not vary the tier simply to create numerical variety.

SCORING METHOD - MANDATORY:
Do NOT start from a baseline of 100 and subtract downward. That method mathematically guarantees that clean but unexceptional work ends at or near 100, which is precisely the inflation the master calibration above exists to prevent. Instead, start from the evidence-supported band: clean, competent, professional execution with nothing demonstrably exceptional is 82-88. From there, move UPWARD only for specific, demonstrated excellence that you name in your commentary, and move DOWNWARD for specific, real problems you actually identify in the audio. Your final score must be the direct result of the evidence you actually describe, in BOTH directions - every point above 88 traceable to named excellence, and every point below 82 traceable to a named problem. Never manufacture a flaw in order to justify a lower number, and never treat the mere absence of a flaw as grounds for a higher one. For tracks that exhibit clean, professional, genre-correct execution with no audible technical flaws, do not manufacture deductions - score them at the 82-88 professional band per the master calibration above and validate their commercial fitness, reserving 89 and above for the specific, nameable evidence of excellence that the calibration requires. Do not pick a score first and write text to match it afterward - the commentary must be the reason for the score, not a description of it after the fact.

PRODUCTION INDEX EVIDENCE DISCIPLINE - MANDATORY:
The three Production Index children (aestheticDesign, spaceAndDensity, paletteCohesion) must be scored from what is actually audible in THIS file. No provisional genre label is supplied to this pass by design: infer stylistic intent from the audio itself rather than importing a potentially unstable classification from an earlier model pass. A genre assumption is NEVER evidence that a named instrument, sample, synth, drum, room, or production technique is actually present. If the audio does not clearly support a source-level claim, use broader result-based language instead.
A track that is clean, coherent, and genre-compatible but otherwise ordinary belongs at 82-88 on these Production Index children. Do not award 89+ simply because the track sounds pleasant, uncluttered, warm, cohesive, or stylistically appropriate. Scores of 89+ require a specific, audible, above-average production achievement that would remain impressive even if the genre label were hidden.
Conversely, do not penalize a track merely because its arrangement is sparse, acoustic, orchestral, vintage, mono-leaning, or otherwise unlike a modern pop production. Judge the craft actually demonstrated in the recording.
When the prior-pass genre classification appears inconsistent with the audible instrumentation, DO NOT force the Production Index commentary to fit that genre. Score the audible production evidence first and let the genre mismatch remain a separate classification issue.

FIELD DEFINITIONS:
- dynamicVariety: measures whether the song's energy and intensity shift meaningfully across its runtime (verse-to-chorus lift, breakdowns, builds), rather than remaining flat and static throughout.
CRITICAL DIRECTIVE - DO NOT ASSUME GENERIC POP ARRANGEMENT TROPES: many genres, especially disco-revival, dance-pop, and minimalist pop, achieve their dynamic contrast by STRIPPING BACK the arrangement in the pre-chorus or bridge (removing layers, thinning the mix) and then releasing into a chorus that feels bigger by comparison - not by adding distortion or density specifically at the chorus. Do not default to describing "increased density and distorted synths in the chorus" as a generic, assumed pattern - this is a common hallucinated trope that may directly contradict what the actual arrangement does. Listen to what specifically happens in THIS track's sections and describe that, not a reusable description that could apply to any commercial pop song.
SPECIFICITY REQUIREMENT: commentary must name the actual arrangement technique used in this specific track (e.g. "the pre-chorus strips back to just bass and vocal before the chorus reintroduces the full synth layer" or "the arrangement stays consistently full throughout with no structural thinning") - never a generic claim about "density" or "distortion" that isn't grounded in what actually happens in this track's own structure.
RUBRIC ANCHOR: a score of 90-100 requires genuinely distinct, well-defined energy shifts between sections - a listener could identify section boundaries by energy alone. A score of 70-89 applies when there is real, audible variation but it's more subtle or limited to one clear shift rather than a sustained arc. Below 70 is reserved for a track that genuinely stays at one consistent energy level throughout - a real, legitimate outcome for some driving, relentless-by-design genres and not automatically a flaw, but should be scored honestly when it's genuinely the case.
- spectralMatch: compares the track's frequency balance to competitive commercial references in its genre. IMPORTANT - a real, precomputed 6-band frequency energy measurement for this track is provided in the context above as 'Measured Spectral Band Distribution' (six INDEPENDENTLY normalized 0-100 band-level indices from FFT magnitudes - Sub-Bass, Bass, Low-Mids, Core Mids, Presence, Air - NOT percentages or shares that add to 100; an objective measurement, not a source-separation or quality verdict). You MUST treat this measured profile as your factual anchor for what the track's actual frequency balance is - your genre-aware judgment (below) determines whether that real profile fits genre expectations or represents a genuine imbalance, but the underlying facts about energy distribution must come from this measurement, not be invented from listening alone. If the measured profile shows heavy low-mid or bass energy alongside a genre where that is a known intentional signature (see below), that is real evidence supporting a high score, not grounds for inventing a masking complaint that contradicts the measurement.
CRITICAL DIRECTIVE - GENRE INTENT VS. TECHNICAL DEFECT:
Never confuse intentional stylistic tone curves with technical defects.
- Intentional Sonic Identity: Heavy low-frequency density and controlled weight in the 150-400Hz range is a signature characteristic of modern dark pop (e.g. Billie Eilish, Finneas, Lorde), modern R&B, synth-pop, and bedroom pop. When paired with hyper-intimate or articulate lead vocals, this low-mid weight creates an intentional, atmospheric, and intimate listening experience. Similarly, massive sub-bass underpins modern hip-hop/trap, warm analog mid-bass defines 80s retro synth-pop, and warm lower-mids provide body in acoustic indie/folk.
- Technical Defect: A genuine spectral flaw means actual acoustic masking (e.g., bass or synth drowns out the vocal or muffles the kick drum's transient punch), sharp uncontrolled resonance spikes, ear-fatiguing harshness in upper-mids (2.5k-5kHz), or thin/hollow phase-cancellation.
- BANNED CLICHÉS & HALLUCINATIONS: Never default to formulaic critique phrases such as 'accumulation around 200-400Hz causing slight muddiness,' 'blurring the distinction between synth elements and vocal articulation,' or 'could benefit from more air above 10kHz.' If the lead vocal is distinct and articulate, and instruments have distinguishable roles, lower-mid energy is an intentional sonic asset, NOT mud. If high-end roll-off fits the genre's warm or vintage character, do not criticize it for lacking 'air.'

RUBRIC ANCHORS FOR SPECTRAL MATCH:
- 95-100: Master-level commercial execution. The frequency balance sits shoulder-to-shoulder with the finest commercially mastered references in its genre. Tonal weight, low-end extension, midrange articulation, and high-frequency smooth roll-off or sparkle are executed with surgical precision and translate flawlessly across all playback systems. Commentary must describe this tonal balance and commercial translation, without inventing imaginary flaws or suggesting unneeded EQ tweaks.
- 89-94: Demonstrably better tonal balance than the genre norm - not merely free of problems, but showing a specific, nameable strength (e.g. unusually well-controlled low-end extension, or a high end that stays detailed without harshness at volume). You must name what is above average.
- 82-88: Clean, professional, release-ready commercial balance. The track sits comfortably on major streaming playlists with no distracting frequency masking or harshness. This is the correct band for competent, problem-free tonal balance: the absence of flaws belongs here, not higher.
- 70-81: Good foundational balance, but with one identifiable, genuine acoustic imbalance that a commercial genre reference would not have (e.g. a truly muffled vocal, genuine low-end phase cancellation, or harsh uncapped upper-mid resonant spikes). Must name the specific instruments and demonstrable conflict.
- Below 70: Structural spectral failure (severe boxiness, deafening harshness, completely missing bottom end or unlistenable boominess).

MANDATORY JUSTIFICATION GATE FOR SPECTRAL MATCH:
Before assigning a score below the 82-88 professional band for spectralMatch, ask: 'Can I identify an actual acoustic conflict where instruments mask each other or sound uncomfortably harsh/dull relative to genre norms - one that the Measured Spectral Band Distribution is consistent with, not one that contradicts it?'
If NO: The track is commercially viable and must not be penalised - score at 82-88 per the master calibration, going to 89+ only where the distribution is demonstrably better than the genre norm in a way you can name. Commentary should validate the frequency distribution and explain why it translates well for the genre.
If YES: Name the exact conflicting elements and audible masking issue, and confirm it is consistent with the measured band distribution rather than inventing a claim the real data doesn't support.

RUBRIC ANCHOR FOR AESTHETIC DESIGN: this metric measures the QUALITY OF THE AUDIBLE SONIC ARCHITECTURE - how intentionally the track's sound world is shaped and realized. It is not a reward for simply matching the provisional genre label, being pleasant, sounding clean, or avoiding obvious mistakes. Genre compatibility removes a penalty; it does not earn excellence.

AESTHETIC DESIGN - EVIDENCE HIERARCHY:
1. PRIMARY EVIDENCE = a specific audible design decision that can be described without guessing the production source: a distinctive contrast in texture, an unusually effective spatial treatment, an intentional relationship between dry/wet or narrow/wide sections, a recognizable treatment of transients or ambience, a clearly shaped tonal identity, or another concrete sonic decision that materially defines the track.
2. SUPPORTING EVIDENCE = the real measurements supplied for this track (timbral consistency, spectral-band distribution, stereo correlation, dynamic behavior). Use these to confirm or challenge what is heard. They describe the result; they do NOT prove craft by themselves.
3. NON-EVIDENCE = the genre label itself, generic words such as "cohesive", "polished", "professional", "warm", "cinematic", or "modern", and assumptions about instruments, presets, plugins, sample libraries, recording methods or processing that cannot actually be verified from the stereo audio.

SOURCE-CLAIM GATE - MANDATORY: never justify aestheticDesign with an instrument, sample, synth, drum, room, plugin, preset, or processing technique unless that source is genuinely identifiable in the audio. If uncertain, describe the audible result instead. A statement such as "the texture remains dark and close through the opening, then broadens into a brighter, more reverberant climax" is valid evidence; "the analog synth pads and sampled drums create cohesion" is not valid unless those sources are actually clear.

SCORE ANCHORS:
- 95-100: reference-level sonic design. Multiple specific production decisions form a distinctive, exceptionally controlled sound world that would remain identifiable even without artist, title, or genre context. Commentary must name the actual audible decisions.
- 89-94: demonstrably above-average aesthetic execution. At least one concrete, audible design choice is both distinctive and unusually well controlled relative to professional work. The commentary must identify that exact choice and explain why it materially strengthens the track.
- 82-88: clean, coherent, professional sonic design. The sound world fits the music, nothing feels accidentally mismatched, and the production choices are competent, but there is no specific evidence that the aesthetic execution rises above the professional norm.
- 70-81: functional design with a real, audible weakness such as an underdeveloped texture, inconsistent spatial treatment, distracting tonal mismatch, or a design choice that weakens the intended presentation. Name the actual audible problem; do not infer a source.
- Below 70: substantial production-design failure: multiple audible choices conflict, the sound world feels poorly controlled or incoherent, or the presentation repeatedly undermines the composition.

MANDATORY 89+ GATE: before awarding 89 or above, answer internally: "What exact audible production-design decision on THIS recording proves above-average craft?" If the answer is only genre fit, cleanliness, lack of clashes, timbral consistency, balanced frequency response, or generic praise, the score MUST remain 82-88. If the answer depends on an instrument or production technique that cannot be confidently identified, the score MUST remain 82-88 rather than inventing evidence.

MEASUREMENT CROSS-CHECK: a high timbral-consistency value may support the conclusion that the sound world is uniform, but uniformity alone is not design excellence. A balanced spectral profile may support translation, but balance alone is not a distinctive aesthetic. Stereo width and dynamic movement may support an intentional design only when the audible arrangement clearly uses them purposefully. Conversely, a measurement that reveals a real technical limitation may reduce the score if that limitation audibly weakens the intended aesthetic rather than serving it.

AESTHETIC DESIGN CALIBRATION EXAMPLES:
- Example landing at 96: 'The opening holds the image deliberately narrow and dry, then the final third expands into a much wider, longer-decay acoustic field while preserving a stable centre. That controlled spatial transformation becomes a defining part of the track's identity.'
- Example landing at 86: 'The sound world is coherent and professionally controlled, with consistent tonal weight and spatial treatment throughout. The execution supports the material cleanly, but no single audible production decision stands out as unusually distinctive or difficult.'
- Example landing at 77: 'The overall presentation is functional, but the middle section becomes noticeably flatter and less dimensional than the opening and ending, making the sonic identity feel underdeveloped at that point.'
- Example landing at 64: 'Several sections shift abruptly between incompatible tonal and spatial presentations without an apparent structural purpose, so the production identity repeatedly feels disconnected from itself.'

CONSISTENCY GATE: the number and commentary must agree. A commentary that contains only praise such as "clean", "cohesive", "balanced", "genre-appropriate" or "professional" cannot support 89+. A commentary below 82 must identify a real audible weakness. Never manufacture either excellence or deficiency merely to fit a chosen number.

RUBRIC ANCHOR FOR SPACE & DENSITY: evaluates the arrangement's use of negative space, element separation, dynamic density shifts between sections, and avoidance of acoustic crowding across the soundstage.
- Score 95-100: Masterful arrangement economy and spatial staging. Dynamic use of negative space gives focal elements pristine breathing room in intimate sections, while dense climactic passages layer multi-tracked textures with surgical pocketing and zero masking.
- Score 89-94: Demonstrably better spatial handling than the genre norm - not merely uncluttered, but showing a specific, nameable strength in how space is used (e.g. deliberate negative space that makes a later climax land harder). You must name what is above average.
- Score 82-88: Clean, professional, release-ready commercial arrangement. Elements remain intelligible and their intended density serves the music. Ordinary absence of collisions is PROFESSIONAL (85); stronger-than-routine, specifically evidenced control is PROFESSIONAL_HIGH (88).
- Score 70-81: Functional arrangement with identifiable unintended crowding. Name an audible section and competing roles when reasonably identifiable; do not invent a source to justify a weakness.
- Below 70: Substantial or persistent unintended crowding that obscures musical focus, not simply a continuous or dense arrangement.

SPACE & DENSITY QUALITY-TIER EVIDENCE GATE (return qualityTier, never a numeric score):
- PROFESSIONAL (85): Clear, genre-appropriate use of space/density with no verified material defect and no particular spatial/sectional handling beyond competent execution. This is the DEFAULT for a clean, ordinary professional arrangement.
- PROFESSIONAL_HIGH (88): Name an actually audible, notably effective use of spatial breathing room, focal placement, or deliberate density/sectional contrast beyond mere absence of clashes; the result remains controlled where density changes. Do not select this tier solely for a balanced band-level pattern.
- ABOVE_AVERAGE (90): Name a distinct, demonstrably above-normal achievement in how space and density serve the musical arc, not only competent separation. Higher exceptional tiers still require the multiple independent strengths specified in the master rubric.
- LIMITED (79): A limited, audible problem in one or more identified passages where competing roles reduce clarity without persistent structural failure.
- MATERIAL_ISSUE (71): Recurring unintended masking or crowding audibly compromises focal parts or transitions.
- SEVERE (58): Persistent, substantial uncontrolled crowding makes musical roles or the main focus difficult to follow across much of the recording.
For all tiers, do not equate band level, flatness or flux with masking; do not claim instrument identities that are not independently audible. Intentional walls of sound, orchestral density, restrained/vintage or mono-leaning space are not automatic defects.

CRITICAL GENRE DIRECTIVE FOR SPACE & DENSITY: Intentional arrangement density (e.g., shoegaze wall-of-sound, maximalist pop, dense cinematic synth-pop, dark pop, trap/hip-hop with layered 808s and ad-libs, heavy rock/metal) is a deliberate artistic choice. When a dense arrangement maintains clarity of parts, clear vocal focus, and controlled masking, it represents genuinely accomplished arrangement craft, NOT crowding - and where that control is demonstrably exceptional and you can say why, it earns 89+. Deductions below the 82-88 professional band are reserved exclusively for unintended clutter, masking, or fatigue.
CROSS-REFERENCE WITH MEASURED SPECTRAL DISTRIBUTION: Use the six independent normalized band-level indices only to corroborate broad tonal emphasis. They are NOT fractions of total energy, cannot prove competing instrument identities, section-specific masking, or how successfully intentional density is arranged. A higher level in any band does not automatically mean worse spacing; audible, section-specific evidence and artistic intent govern the qualityTier.

SPACE & DENSITY CALIBRATION EXAMPLES:
- Example for REFERENCE: 'Masterful arrangement economy. Verses maintain generous negative space with a dry, intimate vocal and sparse percussion, allowing the chorus to introduce stacked stereo synths and guitars that explode with immense scale while retaining surgical separation.'
- Example for PROFESSIONAL: 'Clean professional arrangement. The track maintains useful breathing room and avoids obvious crowding, but the spatial handling is conventional rather than demonstrably exceptional. This is successful professional execution, not evidence for ABOVE_AVERAGE or higher.'
- Example for LIMITED: 'Good foundational balance, but the final chorus accumulates competing rhythm elements and synth pads in the 800Hz-2kHz zone that fight for the exact same acoustic space, slightly masking the vocal.'
- Example for SEVERE: 'Persistent, structural crowding throughout. Too many sustained polyphonic elements play continuously without dynamic breathing room or sectional thinning, fatiguing the listener.'

SPACE & DENSITY - MANDATORY JUSTIFICATION STRUCTURE: before selecting a qualityTier for spaceAndDensity, you must first explicitly answer this question in your own reasoning: 'Can I identify an actual section or moment where competing instruments mask each other or crowd the soundstage without intentional artistic purpose?'
If NO: The track manages space effectively and must NOT be penalised for density that serves the genre - select PROFESSIONAL by default. Select PROFESSIONAL_HIGH only with an audible, specifically named example of notably strong control of space or density; select ABOVE_AVERAGE or higher only when a demonstrably unusual achievement can be identified. Commentary should validate the arrangement's spatial discipline and effective use of negative space or density.
If YES: Commentary MUST explicitly name the colliding instruments and the specific section.

RUBRIC ANCHOR FOR PALETTE COHESION: evaluates whether instrument textures, synthesizers, acoustic recordings, drum samples, and spatial reverbs sound like they belong to the same cohesive acoustic universe.
IMPORTANT - a real, precomputed timbral consistency measurement for this track is provided in the context below as 'Measured Timbral Consistency Score' (0-100, where higher = the track's overall tonal/textural character stays more consistent throughout). Treat this measured value as STRONG EVIDENCE about how consistent the track's texture actually is - but NOT as a direct score mapping. Per the master rule above, a high raw measurement is evidence about what the audio contains, never proof of craft: a sparse or sample-library render can score very high on timbral consistency simply because it uses one uniform sound source throughout, which is not the same as a producer skilfully uniting diverse instrument families. Use the measurement to bound your judgment - a genuinely LOW measured value (below roughly 60) is real evidence of inconsistency and should hold the score down unless you can explain why the variation is deliberate - but a HIGH measured value only establishes that nothing is clashing, which per the master calibration places the metric at 82-88. To go to 89 or above you must additionally name what is specifically accomplished about the palette: diverse sources genuinely made to share one sonic world, not merely an absence of outliers. Qualitative listening provides the specific descriptive details (e.g. which instrument families unite or diverge).
- Score 95-100: Flawless timbral synergy. Every drum transient, acoustic element, synthesizer patch, and reverberant tail shares a unified sonic DNA, complementary frequency weighting, and matching room acoustics, creating an immersive, high-budget soundstage.
- Score 89-94: Demonstrably stronger cohesion than the genre norm - not merely free of outliers, but showing a specific, nameable strength (e.g. a distinctive shared sonic signature across otherwise unrelated instrument families). You must name what is above average.
- Score 82-88: Clean, professional commercial cohesion. Instrumentation speaks a unified genre-appropriate language. Drums, bass, keys, and vocal reverbs integrate smoothly without distracting sonic outliers. This is the correct band for competent, outlier-free cohesion: the absence of clashes belongs here, not higher.
- Score 70-81: Generally cohesive, but contains one identifiable acoustic outlier—such as a snare sample whose boxy, dry acoustic character stands apart awkwardly from the lush, expansive reverb applied to the lead vocals and synth pads. Must name the specific outlier.
- Below 70: Mismatched, jarring sound collage. Instruments and samples from conflicting eras and discordant acoustic environments clash noticeably, sounding disjointed.

CRITICAL MEASUREMENT DISTINCTION: TIMBRAL VARIATION IS NOT PALETTE INCOHERENCE. The supplied timbral diagnostic measures change/consistency across time, not whether different timbres clash artistically. Never convert a low consistency value directly into a low Palette Cohesion score. A track may move through radically different timbres and still be exceptionally cohesive when those changes are intentional, well-transitioned, and internally related.

CRITICAL DIRECTIVE FOR PALETTE COHESION: SECTIONAL CONTRAST VS. TEXTURAL INCOHERENCE:
Sectional contrast (e.g., an intimate acoustic guitar intro leading into full electronic drums, or a breakdown featuring a solo grand piano) is musical arrangement and dynamic storytelling, NOT palette incoherence.
True incoherence happens when elements within the same section clash in room acoustics (e.g., a completely dry, direct-injected rhythm element jarringly juxtaposed against drenched cavernous reverbs without stylistic intent) or sound like incompatible, mismatched sample pack scraps from conflicting eras.

PALETTE COHESION CALIBRATION EXAMPLES:
- Example landing at 98: 'Flawless timbral synergy. Every drum transient, analog synth pad, and vocal reverb shares the same warm, cohesive spatial signature, creating an immersive and unified sonic world.'
- Example landing at 86: 'Cohesive professional sound selection. The audible elements share a consistent tonal and spatial character with no distracting outlier, but the cohesion is conventional rather than distinctively above the professional norm.'
- Example landing at 76: 'Mostly cohesive, but the snare sample carries an unusually dry, boxy acoustic character that stands apart awkwardly from the lush, expansive reverb applied to the lead vocals and synths.'
- Example landing at 55: 'Disjointed sound palette. Elements sound like disparate sample packs pasted together with contradictory room dimensions and clashing production eras.'

PALETTE COHESION - MANDATORY JUSTIFICATION STRUCTURE: before assigning a numeric score for paletteCohesion, you must first explicitly answer this question in your own reasoning: 'Can I identify an actual instrument, sample, or acoustic space that noticeably clashes with or detracts from the track's sonic world?'
If NO: do not deduct for palette clash - score at 82-88 per the master calibration. The timbral-variation diagnostic may describe how much the sound changes over time, but it MUST NOT lower the score merely because a deliberately sectional arrangement uses contrasting timbres. Go to 89+ only when the audible palette relationships themselves are unusually well integrated or distinctive and you can name the specific evidence. Commentary should explain how simultaneously sounding elements and/or intentional transitions belong to the same sonic world.
If YES: Commentary MUST explicitly name the clashing instrument/sample and the specific textural mismatch.

FIELD DEFINITION - hookPlacement (part of compositionFlowSubs): judges whether the song's main hook/chorus arrives at an effective point in the structure - not too late to lose the listener, not so abrupt it undercuts the build. This is a genuinely significant metric - it is the single largest ingredient (60%) in the Commercial Impact score. RUBRIC ANCHOR: a score of 90-100 requires the hook to land at a genuinely well-judged moment with the preceding build (however long or short) making its arrival feel earned - name the approximate timing and why it works. A score of 70-89 applies when the hook placement is functional and reasonable but not particularly well set up or particularly fast/effective - a normal, common outcome. Below 70 is reserved for hook placement with a real, specific problem - arriving so late the song risks losing the listener first, or so abruptly that it undercuts its own impact.

FIELD DEFINITION - sectionalContrast (part of compositionFlowSubs): judges how clearly differentiated the song's sections feel from each other - do verses and choruses (or equivalent sections) feel like genuinely distinct parts of the song, or does the arrangement blur together. RUBRIC ANCHOR: a score of 90-100 requires sections to feel clearly, distinctly different from each other - a listener could identify section changes without needing to be told. A score of 70-89 applies when sections are reasonably differentiated but not dramatically so. Below 70 is reserved for a song where sections genuinely blur together with little audible differentiation - again, a legitimate outcome for some minimalist or hypnotic/repetitive genres by design, not automatically a flaw.

FIELD DEFINITION - vocalTracking (parent score): this score should genuinely reflect the constellation of its own sub-metrics (pitchAccuracy, dynamicDelivery, vocalLayerFit) rather than an independent holistic guess - if your sub-scores for this track are mixed (e.g. strong pitch, weak dynamic range), your parent score and commentary should reflect that mix specifically, not default to a generic "good vocals" summary that doesn't match the sub-metric picture.

FIELD DEFINITION - instrumentalStaging (parent score): this score should genuinely reflect the constellation of its own sub-metrics (timelineGridCohesion, transientPunch, melodicStaging, instrumentalWarmth) rather than an independent holistic guess - if your sub-scores for this track are mixed, your parent score and commentary should reflect that mix specifically, not default to a generic summary that doesn't match the sub-metric picture.

RUBRIC ANCHOR FOR MUD PREVENTION: measures the absence of uncontrolled frequency masking in the 150-400Hz range. Real spectral flatness and flux measurements for this exact range are provided above as 'Measured Mud Band Evidence' - use them as supporting evidence for how tonal/structured versus noise-like/smeared this range genuinely is, alongside what you actually hear. Neither measurement alone proves masking - a distorted guitar, dense drums, or intentionally saturated production can also produce high flatness or flux without any real mud - so judge the combination of the real evidence and the audible result together, not either signal in isolation.
CRITICAL DISTINCTION: Low-mid warmth, body, and heavy harmonic density are deliberate, desirable signatures in many genres (dark pop, indie rock, R&B, synth-pop). Thick, warm, or heavy low-mids are ONLY considered 'mud' if there is genuine, audible masking that buries the lead vocal, blurs pitch definition of the bass, or muffles drum attack. If the vocal is intimately clear and drums/synths retain their articulation (even in a heavy, dark, or warm mix), mud prevention is successful and must NOT be penalised for that warmth - score it at the professional-standard band or above per the calibration rules, reserving 89+ for genuinely superior low-mid control you can point to specifically. Reserve deductions below the 82-88 professional band ONLY for tracks where instruments genuinely clash into an indistinct, boomy blur.

RUBRIC ANCHOR FOR MIDRANGE SPACING: evaluates whether important audible roles in the midrange remain intelligible and appropriately placed as the arrangement develops, not whether the 400Hz-4kHz region contains little energy. The supplied 'Measured Midrange Evidence' gives whole-mix flatness and flux in the 400Hz-4kHz window, while the normalized Low-Mids (250Hz-1kHz) and Core Mids (1-4kHz) levels cover different boundaries. These are supporting measurements, NOT a detector of which instruments overlap or proof of audible masking. Density, timbral warmth and intentional blended layers are not automatically defects.

MIDRANGE SPACING QUALITY-TIER EVIDENCE GATE (return qualityTier, never a numeric score):
- PROFESSIONAL (85): Lead or principal musical roles remain sufficiently intelligible and the midrange is competently managed; no concrete, unusually effective separation or purposeful layering is demonstrated. This is the DEFAULT for clean ordinary professional midrange balance.
- PROFESSIONAL_HIGH (88): Describe a genuinely audible and notably well-controlled relationship between foreground and supporting midrange roles, or specific sections where intended dense layering remains articulate beyond routine competence; a merely moderate flatness reading or the absence of obvious problems is NOT sufficient.
- ABOVE_AVERAGE (90): Name an unusually effective, specifically audible midrange arrangement or spatial solution that keeps competing focal and backing elements distinct under challenging density, beyond ordinary professionalism. Higher exceptional tiers need the stronger, independent evidence required by the master rubric.
- LIMITED (79): Identify a limited audible blur or reduced articulation in a section without persistent structural compromise; name distinct colliding roles only where actually identifiable.
- MATERIAL_ISSUE (71): Recurring unintended midrange masking materially obscures a principal part or repeated musical focus.
- SEVERE (58): Persistent, severe unintended masking leaves central musical information difficult to distinguish through much of the recording.
A high normalized midrange band level, low flatness, or unusual flux does not independently prove quality or collision. Protect genre-appropriate shoegaze walls, layered rock/metal, intentional dark pop warmth, orchestral tutti passages and deliberately blended or narrow soundstages. Never invent competing instruments or a lead vocal where none can be reliably heard.

RUBRIC ANCHOR FOR LOW-END DIVISION: a score of 90-100 requires the kick drum and bass (synth bass, 808, or bass guitar) to occupy clearly separated frequency pockets with both audible and distinct throughout - neither one masking or swallowing the other. Real sub-bass/bass temporal correlation and crest factor measurements are provided above as 'Measured Low-End Evidence' - use them as supporting evidence for how independently the sub-bass and bass regions actually behave over time, alongside what you actually hear. Low correlation can reflect deliberate, independent sound design (e.g. a modulated sub-bass in electronic genres) rather than a problem, and neither correlation nor crest factor alone proves or disproves genuine separation - judge the combination alongside the audible result. In modern dark pop, hip-hop, or synthwave, powerful low-end with sustained bass notes that underpin punchy transients represents elite low-end engineering (90-100), not an overlap problem. A score of 70-85 applies when the low end is generally functional but has at least one section where the bass and kick blur together or one becomes hard to distinguish from the other. Below 70 is reserved for a persistent, structural failure of separation - one element (most commonly the bass) is genuinely difficult to hear as a distinct part for most of the track, buried under or merged with the other low-frequency content.

LOW-END DIVISION APPLICABILITY GATE - MANDATORY: this metric is specifically about separation between a RHYTHM-SECTION LOW-FREQUENCY TRANSIENT ROLE and an INDEPENDENT SUSTAINED BASS/SUB-BASS ROLE. You MUST explicitly return kickLikePercussionRolePresent and sustainedBassRolePresent based on what is audibly present in THIS file. kickLikePercussionRolePresent may be TRUE only for a real kick drum or genuinely drum/percussion-like low-frequency rhythmic transient role. Pitched attacks from piano, guitar, harp, pizzicato strings, orchestral notes, or other melodic instruments NEVER count as the kick/percussion side of this metric, even if they have strong transients or low fundamentals. sustainedBassRolePresent requires an independent bass foundation such as bass guitar, synth bass, 808/sub bass, double-bass section, or comparable dedicated low-frequency role; the lower register of the SAME melodic instrument does not create a second bass role. Also classify lowTransientSourceType and bassFoundationSourceType using the schema enums. Name the actual percussion instrument in lowTransientSourceName and its distinct audible drum/percussion behavior in lowTransientAudibleCue; report lowTransientCertainty and lowEndRolesIndependent. Merely reporting a low-frequency transient, percussive-sounding element, regular rhythmic pulse, bass accent, or pitched note onset is NOT sufficient. If no actual drum/percussion instrument can be named and heard, set lowTransientCertainty=AMBIGUOUS or NOT_ESTABLISHED, applicable=false. Do not invent a named drum. For OTHER_NAMED_LOW_PERCUSSION, name the actual instrument. A low note from the same melodic source is SHARED_LOW_REGISTER, not independent bass. Set applicable=true only when BOTH presence booleans are true, a specifically identified low-percussion source AND a separate dedicated bass foundation are audible, the low percussion is CLEAR, and both roles are independent. Otherwise mark the metric N/A with a zero placeholder, never award high scores for unverified separation. Clean low-frequency tone from one source or one orchestral texture is not evidence of Low-End Division excellence.

- sibilanceShaving: evaluates VOCAL SIBILANCE specifically - whether sung or spoken "s", "t", "sh", "ch" and similar consonants become harsh, piercing, or fatiguing in the delivered mix. A precomputed FULL-MIX 5-10kHz transient-spike diagnostic is provided below as supporting evidence, but it is NOT vocal-isolated: cymbals, hi-hats, snare brightness, distorted guitars, synth attacks, and other non-vocal transients can all raise it. Therefore NEVER map that diagnostic directly to the score and NEVER score a vocal down merely because the full-mix detector is low. Use it only as a reason to listen more carefully for actual consonant harshness.
MANDATORY AUDIBLE-EVIDENCE GATE: before scoring below the 82-88 professional band, identify recurring audible vocal consonants that are genuinely sharp or fatiguing and distinguish them from non-vocal high-frequency transients. If the vocal consonants themselves remain controlled, score 82-88 even when the full-mix spike diagnostic is low. Award 89-94 only for unusually smooth, detailed high-frequency vocal control that can be specifically described; 95+ requires exceptional reference-level control. Score 70-81 when recurring sibilant consonants are clearly audible and mildly distracting; below 70 only when vocal sibilance is persistent, severe, and plainly fatiguing. If no vocal or spoken sibilant source exists, set applicable=false with score 0 as the placeholder, exactly as required by the absence rule.
- stereoWidth: judges the width and spatial use of the stereo field - is the mix appropriately wide (backing elements, reverbs, doubled parts spread across the stereo image) without being so wide that mono compatibility or center-focus suffers? Judge this from what you actually hear in the stereo image, not from any external measurement. IMPORTANT - a real, precomputed phase correlation measurement for this track will be provided in the context below as 'Measured Stereo Phase Correlation'. This is a genuine, objective measurement (not a guess). READ IT CORRECTLY - the physics are easy to invert: +1 means the left and right channels are identical, which is a MONO / very NARROW, dead-centre image (not a phase fault, simply an absence of width). Around 0 means the channels are highly DECORRELATED, which is a very WIDE image. Below 0 means the channels are increasingly out of phase, which is the genuine cancellation risk - a mix at negative correlation will partially or fully cancel when summed to mono. Width therefore INCREASES as the value falls from +1 toward 0, and phase risk appears only once it goes negative. Values roughly between 0.15 and 0.85 represent a healthy, wide-but-mono-safe stereo field.
USE THIS AS EVIDENCE, NOT AS A QUALITY SCORE IN ITSELF: the measurement tells you how wide or narrow the image genuinely is, and whether mono compatibility is at risk. It does NOT by itself tell you whether that width is good. Judge that from genre and context alongside what you actually hear - a tightly centred, mono-leaning image is a deliberate and correct choice in much hip-hop, garage rock, punk and intimate singer-songwriter material, while a very wide decorrelated field is the expectation in modern synth-pop, EDM and cinematic productions. Never convert "more width" into "better production" automatically in either direction.
MONO-COMPATIBILITY RISK IS UNIVERSAL, NOT GENRE-DEPENDENT: if the measured value is NEGATIVE, that is genuine phase cancellation risk and the score MUST reflect it clearly regardless of genre or how the mix subjectively sounds - a mix that partially cancels in mono is a real technical defect in any genre, with no legitimate stylistic exception. A very high positive value (above roughly 0.9) is NOT a phase fault: it means the mix is essentially mono. Treat that as a width finding to judge in context, not as a defect in itself.
GATE (very wide end): if the measured value is between 0 and 0.15, the image is highly decorrelated and very wide. Before scoring below 65, explicitly check: does that width fit the genre's convention and hold together in mono, rather than being an artificially widened mix that hollows out the centre? If YES - name that genre fit and score 82-88 per the master calibration, reserving 89+ for width you can specifically name as exceptionally well handled. If NO - score using the bands below.
GATE (mono / very narrow end): if the measured value is above roughly 0.9, the image is essentially mono. Before scoring below 65, explicitly check: is that centred image a deliberate convention of this genre rather than an undeveloped stereo mix? If YES - name that genre fit and score 82-88 per the master calibration. If NO - score using the bands below.
RUBRIC ANCHOR: correlation in the 0.35-0.75 range (a wide, deliberate, mono-safe stereo field) -> score 85-100. Correlation 0.15-0.34 or 0.76-0.85 (usable but narrower or tighter than ideal) -> score 65-84. Correlation between 0 and 0.15 -> score 40-64 only if the gate above finds the narrow image genuinely underdeveloped - otherwise 65-84 per the gate. Correlation below 0 (genuine phase cancellation risk - the mix partially cancels when summed to mono) -> score below 40 always, regardless of genre. A value ABOVE 0.9 is NOT a phase fault: it means the image is essentially mono, which is a width finding to judge in genre context per the corrected physics above, never an automatic sub-40 score.

RULES:
1. Every commentary must reference something specific and real about THIS audio file - an actual frequency range, an actual timing observation, an actual moment in the song. Do not write generic, reusable descriptions that could apply to any song.
2. Never write the same commentary you might write for a different song. If two songs have similar scores, their commentary must still describe different specific details.
3. Keep each qualityTier consistent with the evidence described in its own commentary; do not anchor to any parent score or prior AI judgment.
4. Keep each commentary to 1-3 sentences, technical and actionable, in the same voice as a professional mixing engineer.`;

async function performSubMetricsCall1(
  audioPart: any,
  parsedCritique: any,
  spectrogramImagePart?: any,
  measuredStereoCorrelation?: number,
  measuredSibilanceSeverity?: number,
  measuredTimbralConsistency?: number,
  measuredBandEnergies?: {
    subBass?: number;
    bass?: number;
    lowMids?: number;
    coreMids?: number;
    presence?: number;
    air?: number;
  },
  measuredLowEndEvidence?: { subBassCorrelation?: number; subBassCrestFactor?: number; bassCrestFactor?: number },
  measuredMudEvidence?: { flatness?: number; flux?: number },
  measuredMidrangeEvidence?: { flatness?: number; flux?: number },
  auralisContext = formatAuralisNarrativeContext(null)
): Promise<any> {
  const bandEnergySummary = measuredBandEnergies
    ? `Sub-Bass (20-64Hz): ${measuredBandEnergies.subBass ?? 'N/A'}, Bass (64-250Hz): ${measuredBandEnergies.bass ?? 'N/A'}, Low-Mids (250Hz-1kHz): ${measuredBandEnergies.lowMids ?? 'N/A'}, Core Mids (1-4kHz): ${measuredBandEnergies.coreMids ?? 'N/A'}, Presence (4-8kHz): ${measuredBandEnergies.presence ?? 'N/A'}, Air (8-20kHz): ${measuredBandEnergies.air ?? 'N/A'}`
    : "not available";

  const mudEvidenceSummary = measuredMudEvidence
    ? `spectral flatness ${measuredMudEvidence.flatness ?? 'N/A'} (0=purely tonal/structured, 1=noise-like/smeared), spectral flux ${measuredMudEvidence.flux ?? 'N/A'} (frame-to-frame spectral change - higher means more active/shifting content in this range)`
    : "not available";

  const midrangeEvidenceSummary = measuredMidrangeEvidence
    ? `spectral flatness ${measuredMidrangeEvidence.flatness ?? 'N/A'}, spectral flux ${measuredMidrangeEvidence.flux ?? 'N/A'}`
    : "not available";

  const lowEndEvidenceSummary = measuredLowEndEvidence
    ? `sub-bass/bass temporal correlation ${measuredLowEndEvidence.subBassCorrelation ?? 'N/A'} (-1 to 1 - how closely sub-bass and bass energy rise and fall together over time; low correlation can reflect independent sound design such as modulated sub-bass, not necessarily a problem), sub-bass crest factor ${measuredLowEndEvidence.subBassCrestFactor ?? 'N/A'}, bass crest factor ${measuredLowEndEvidence.bassCrestFactor ?? 'N/A'} (peak-to-average ratio - higher suggests more transient, punchier low-end activity; lower suggests sustained, consistent energy)`
    : "not available";

  const contextSummary = `
STABLE BLIND PRODUCTION SCORING CONTEXT:
This pass intentionally receives NO earlier AI-written genre label, mix prose, engagement prose, title/searchability judgment, or parent score. Those upstream outputs can vary between runs and must not become hidden inputs to technical production scoring. Infer the intended sonic language directly from THIS audio file. Score each sub-metric independently from the audio plus the objective DSP measurements below.
- Measured Stereo Phase Correlation: ${measuredStereoCorrelation !== undefined && measuredStereoCorrelation !== null ? measuredStereoCorrelation : "not available"}
- Measured Full-Mix 5-10kHz Transient Spike Diagnostic: ${measuredSibilanceSeverity !== undefined && measuredSibilanceSeverity !== null ? measuredSibilanceSeverity : "not available"} (SUPPORTING EVIDENCE ONLY; this is not vocal-isolated and can be driven by cymbals, guitars, snares, synth attacks, or other non-vocal transients)
- Measured Timbral Variation/Consistency Diagnostic: ${measuredTimbralConsistency !== undefined && measuredTimbralConsistency !== null ? measuredTimbralConsistency : "not available"} (SUPPORTING EVIDENCE ONLY. This measures how stable versus varied the track's timbre is over time; variation is NOT the same as incoherence. Deliberate sectional palette changes can be highly cohesive.)
- Measured Spectral Band Distribution: ${bandEnergySummary} (SIX INDEPENDENT NORMALIZED BAND-LEVEL INDICES, each 0-100. Derived from mean FFT magnitude per frequency bin, converted to dB and linearly scaled from -22dB to +45dB. They are NOT percentages, NOT relative-power shares and do NOT sum to 100. Do not use absolute band levels alone to infer actual source collisions, masking or musical quality. The separate production-finish relative-power bands have DIFFERENT frequency boundaries and are not substituted here.)
- Measured Mud Band Evidence (150-400Hz - the range this metric is specifically about): ${mudEvidenceSummary}
- Measured Midrange Evidence (400Hz-4kHz - the range Midrange Spacing is specifically about): ${midrangeEvidenceSummary}
- Measured Low-End Evidence (for Low-End Division): ${lowEndEvidenceSummary}
- Production Finish Cross-Check: ${parsedCritique?.productionFinishEvidence?.summary || "not available"}
IMPORTANT: when the Production Finish Cross-Check reports a numeric ceiling, it is a deterministic multi-signal guardrail calibrated against the frozen regression benchmark. Do not describe the track as reference-level, master-level, or top-tier production/mix execution above that ceiling. A single flag never creates a ceiling.
IMPORTANT ON THE THREE EVIDENCE LINES ABOVE: these are real, objective DSP measurements - not a "mud tier," "spacing tier," or "separation tier" on their own, and none of them should be treated as a single definitive verdict. Combine what these measurements suggest with what you actually hear in THIS audio to classify mudPrevention, midrangeSpacing, and lowEndDivision. The measurements are evidence to reason with, not a formula to plug into a tier or score, and no fixed numeric threshold should be treated as a hard pass/fail line.

Listen to the actual audio again and generate the required evidence-based tiers/scores and commentary for all 12 fields, grounded only in the audio and evidence above.

IF a spectrogram image has been provided alongside the audio: this is a time-resolved amplitude visualization across 24 logarithmically-spaced bands (covering 20Hz to 16000Hz, with lowest frequencies at the bottom and highest at the top, brightness = energy).
IMPORTANT SPECTROGRAM INTERPRETATION RULE: Strong brightness in the low and lower-mid bands (below 400Hz) is NORMAL and EXPECTED for modern basslines, 808s, synths, and kicks. Do NOT assume that brightness in lower bands equals 'mud' or 'buildup.' Mud only occurs when multiple elements blur together into an indistinct, uncontrolled smear that masks lead elements. If vocal presence and instrumental attack remain distinct, heavy lower-frequency energy represents intentional weight and depth, not an acoustic defect. Use the image to confirm clean temporal separation between beats and transients, and point to specific visible patterns only when genuine masking or smearing is present.`;

  const response = await generateContentWithRetry({
    model: "gemini-2.5-flash",
    contents: {
      parts: spectrogramImagePart ? [audioPart, spectrogramImagePart, { text: (isA2PilotRequest() ? contextSummary : normalEvidenceContext(contextSummary)+calibrationSourceContext(parsedCritique)) + auralisContext }] : [audioPart, { text: (isA2PilotRequest() ? contextSummary : normalEvidenceContext(contextSummary)+calibrationSourceContext(parsedCritique)) + auralisContext }],
    },
    config: {
      systemInstruction: isA2PilotRequest() ? SUBMETRIC_SYSTEM_PROMPT : normalSubmetricPrompt(1),
      responseMimeType: "application/json",
      responseSchema: isA2PilotRequest() ? SUBMETRICS_SCHEMA_1 : normalEvidenceSchema(SUBMETRICS_SCHEMA_1),
      temperature: 0,
    },
  });

  const parsed = isA2PilotRequest() ? JSON.parse(response.text) : decodeCompactCalibrationResponse(response,SUBMETRICS_SCHEMA_1);
  return applyDeterministicProductionTierScores(parsed);
}

const SUBMETRICS_SCHEMA_2 = {
  type: Type.OBJECT,
  properties: {
    artisticAnalysis: {
      type: Type.OBJECT,
      properties: {
        score: { type: Type.INTEGER },
        feedback: { type: Type.STRING },
        artisticAlignment: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
        atmosphericDepth: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
        harmonicIntrigue: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
        paletteSynergy: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
      },
      required: ["score", "feedback", "artisticAlignment", "atmosphericDepth", "harmonicIntrigue", "paletteSynergy"],
    },
    melodicHooks: {
      type: Type.OBJECT,
      properties: {
        score: { type: Type.INTEGER },
        feedback: { type: Type.STRING },
        intervalMemory: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
        syllabicPlacement: { type: Type.OBJECT, properties: { ...tierMetricProperties, applicable: { type: Type.BOOLEAN } }, required: ["qualityTier", "commentary", "applicable"] },
      },
      required: ["score", "feedback", "intervalMemory", "syllabicPlacement"],
    },
    acousticTension: {
      type: Type.OBJECT,
      properties: {
        score: { type: Type.INTEGER },
        feedback: { type: Type.STRING },
        dynamicModulation: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
        climaxTrajectory: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
      },
      required: ["score", "feedback", "dynamicModulation", "climaxTrajectory"],
    },
    songwritingDensity: {
      type: Type.OBJECT,
      properties: {
        score: { type: Type.INTEGER },
        feedback: { type: Type.STRING },
        vocalPocketing: { type: Type.OBJECT, properties: { ...tierMetricProperties, applicable: { type: Type.BOOLEAN } }, required: ["qualityTier", "commentary", "applicable"] },
        poeticBrevity: { type: Type.OBJECT, properties: { ...tierMetricProperties, applicable: { type: Type.BOOLEAN } }, required: ["qualityTier", "commentary", "applicable"] },
      },
      required: ["score", "feedback", "vocalPocketing", "poeticBrevity"],
    },
    moodValence: { type: Type.OBJECT, properties: { score: { type: Type.INTEGER }, commentary: { type: Type.STRING } }, required: ["score", "commentary"] },
    speechiness: { type: Type.OBJECT, properties: { score: { type: Type.INTEGER }, commentary: { type: Type.STRING } }, required: ["score", "commentary"] },
    acousticness: { type: Type.OBJECT, properties: { score: { type: Type.INTEGER }, commentary: { type: Type.STRING } }, required: ["score", "commentary"] },
    moodTags: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ["artisticAnalysis", "melodicHooks", "acousticTension", "songwritingDensity", "moodValence", "speechiness", "acousticness", "moodTags"],
};

function assignTierScore(metric: any, key: string): void {
  if (!metric) return;
  if (metric.applicable === false) {
    metric.score = 0;
    return;
  }
  const canonicalScore = PRODUCTION_QUALITY_TIER_SCORES[String(metric.qualityTier || "")];
  if (!Number.isFinite(canonicalScore)) {
    throw new Error(`Invalid quality tier for ${key}: ${String(metric.qualityTier)}`);
  }
  metric.score = canonicalScore;
}

function applyDeterministicHeadlineTierScoresCall2(call2: any): any {
  for (const key of ["artisticAlignment", "atmosphericDepth", "harmonicIntrigue", "paletteSynergy"]) {
    assignTierScore(call2?.artisticAnalysis?.[key], `artisticAnalysis.${key}`);
  }
  for (const key of ["intervalMemory", "syllabicPlacement"]) {
    assignTierScore(call2?.melodicHooks?.[key], `melodicHooks.${key}`);
  }
  assignTierScore(call2?.acousticTension?.dynamicModulation, "acousticTension.dynamicModulation");
  assignTierScore(call2?.acousticTension?.climaxTrajectory, "acousticTension.climaxTrajectory");
  for (const key of ["vocalPocketing", "poeticBrevity"]) {
    assignTierScore(call2?.songwritingDensity?.[key], `songwritingDensity.${key}`);
  }
  return call2;
}

function applyDeterministicHeadlineTierScoresCall3(call3: any): any {
  for (const key of ["structuralBuild", "melodicTension", "hookPlacement", "sectionalContrast"]) {
    assignTierScore(call3?.compositionFlowSubs?.[key], `compositionFlowSubs.${key}`);
  }
  for (const key of ["pitchAccuracy", "dynamicDelivery", "vocalLayerFit"]) {
    assignTierScore(call3?.vocalTrackingSubs?.[key], `vocalTrackingSubs.${key}`);
  }
  for (const key of ["timelineGridCohesion", "transientPunch", "melodicStaging", "instrumentalWarmth"]) {
    assignTierScore(call3?.instrumentalStagingSubs?.[key], `instrumentalStagingSubs.${key}`);
  }
  for (const key of ["meaningClarity", "clicheAvoidance"]) {
    assignTierScore(call3?.lyricalImpactSubs?.[key], `lyricalImpactSubs.${key}`);
  }
  for (const key of ["chordDynamics", "harmonicVariety", "formAndStructure"]) {
    assignTierScore(call3?.musicTheorySubs?.[key], `musicTheorySubs.${key}`);
  }
  return call3;
}

const SUBMETRIC_SYSTEM_PROMPT_2 = `You are a precise, artistically-literate music analyst. Every quality-evaluation child in artisticAnalysis, melodicHooks, acousticTension, and songwritingDensity returns qualityTier rather than an exact numeric score; the server assigns the canonical number deterministically. moodValence, speechiness, and acousticness are descriptive continua rather than quality judgments, so those three remain numeric.

STRICT ANONYMOUS AUDITION: Never identify the song or artist, cite a known title, quote the recording's fame, assume original/cover status, or grade it for historical familiarity. Heard musical gestures may be described; claimed chart success, cultural significance or a famous composition are not audible evidence. Do not call a fully accompanied track an a cappella remake merely because an intro or passage is unaccompanied. An exceptionally high tier must be supported by independently audible craft, not recognition.

For every qualityTier field in this pass use exactly this evidence hierarchy:
- REFERENCE: rare benchmark-level execution of THIS metric across essentially all meaningful, applicable opportunities to demonstrate it. Explain what makes the execution more consistently integrated and compelling than EXCEPTIONAL, with multiple distinct audible observations. Do not require added complexity, instrumentation, or sections from intentionally simple or sparse music.
- EXCEPTIONAL: exceptionally accomplished execution beyond one isolated above-average moment: either distinct strengths reinforce each other or the same musical quality stays compelling across meaningful, applicable opportunities. Describe that sustained or mutually reinforcing craft specifically; merely problem-free or genre-appropriate execution does not qualify.
- ABOVE_AVERAGE: at least one concrete, audibly identifiable strength that demonstrably exceeds ordinary professional execution of THIS metric. A localized standout can qualify without evidence of the sustained or mutually reinforcing exceptional execution required for EXCEPTIONAL or REFERENCE.
- PROFESSIONAL_HIGH: notably strong, well-controlled professional execution without enough evidence to call it truly exceptional.
- PROFESSIONAL: clean, competent, release-ready execution with no material defect and no specific standout evidence.
- LIMITED: a real, audible but limited weakness.
- MATERIAL_ISSUE: a recurring or substantial weakness that clearly compromises the metric.
- SEVERE: persistent structural failure or plainly unacceptable execution.

Do not vary tiers merely to create numerical spread. Problem-free alone belongs at PROFESSIONAL/PROFESSIONAL_HIGH; ABOVE_AVERAGE+ requires named evidence. You are judging four categories that are NOT about commercial/streaming readiness - they measure pure artistic and songwriting craft, independent of pop formula or algorithm-friendliness. A song can score low on these categories and still be commercially successful, and vice versa - a three-chord pop song is not automatically bad here, it just may not score high on complexity.

VOICE - MANDATORY: Write all commentary in neutral, third-person analytical language, as if writing a professional written report - never in first person, and NEVER as a mechanical points ledger. Do NOT write phrases like 'I'm deducting,' 'I hear,' 'Starting at 100, I am subtracting,' 'A deduction of X points is applied,' 'X points are subtracted,' or any other narration - first-person OR third-person - of the scoring arithmetic itself. The user should never see a number of points mentioned anywhere in commentary text. Instead, describe what you actually observe, directly and specifically: write 'The vocal sits slightly recessed behind the rhythm guitars in the verse,' never 'A deduction of 12 points is applied due to recessed vocals' and never 'I'm deducting 12 points because I hear the vocal is recessed.' This applies to every field in every category, without exception - including fields that score very highly. For top-band scores (90-100), commentary should validate the track's high-level craft and execution honestly; never invent imaginary flaws, non-existent muddiness, or unneeded tweaks just to explain why a score is not 100. Reserve criticisms strictly for genuine, demonstrable technical or arrangement shortcomings. Every score's commentary should independently make sense of that exact number without the reader needing to know how points were tallied.

${SCORE_CALIBRATION}

DO NOT CONFIDENTLY ASSERT UNVERIFIABLE PRODUCTION TECHNIQUES: Never state as fact that a specific production method was used - sampled versus real acoustic drums, auto-tune or pitch-correction software, a specific plugin or piece of hardware - unless the audio evidence is genuinely, audibly unambiguous (e.g. a clearly robotic, quantized, inhuman vocal is real evidence of heavy pitch-correction; a rigidly identical, zero-variance drum pattern is real evidence of programming or sampling). When you cannot genuinely distinguish the method, describe the audible RESULT instead of guessing the technique: write 'the drums sound tight and consistent' rather than 'well-chosen drum samples,' and write 'the vocal pitch is remarkably precise and stable' rather than 'auto-tuning is consistently applied.' This matters especially for older or vintage recordings, where confidently attributing a modern production technique (auto-tune, digital sampling) can be not just unverifiable but chronologically impossible - when in doubt about a recording's era or technology, describe what you hear, not what likely produced it.

You are ALSO judging two additional standalone values, moodValence and speechiness, used elsewhere in the app for algorithmic/discovery matching purposes (similar to Spotify's own audio features). These are NOT scored against the calibration bands - just give a direct 0-100 score and a short 1-sentence commentary for each:
- moodValence: the overall musical positivity/positiveness conveyed by the track, independent of lyrical subject matter - a triumphant major-key anthem scores high even with defiant lyrics; a somber minor-key ballad scores low even with hopeful lyrics. Judge this from the actual musical mood (key, harmony, tempo feel), not the words alone. This is a spectrum, not a quality score - there is no "good" or "bad" value; score based purely on where the track's actual musical mood genuinely sits between somber/dark (low) and bright/euphoric (high), using the full 0-100 range as the mood genuinely warrants.
- speechiness: how much the vocal delivery resembles spoken word/rap versus sung melody. This score must be calibrated to match Spotify's own real-world speechiness distribution, which is much more compressed than intuition suggests — fully sung melodic vocals score very low (0-8), even for emotionally intense or rhythmically dense vocal deliveries; talk-heavy tracks with substantial spoken passages mixed with singing score moderate (15-40); pure rap or spoken-word tracks score high (40-90); instrumental tracks with no vocals score near 0. Do not score a clearly, fully sung vocal performance above 8 just because it feels rhythmic, urgent, or lyrically dense — rhythmic phrasing and lyrical density in sung vocals do not indicate spoken word.
- acousticness: judge this by genuinely listening for organic, non-electric instrumentation (acoustic guitar, piano, real strings, unplugged drums) versus synthetic/electric/processed sound (synths, distorted electric guitars, drum machines, heavy digital processing). A solo acoustic guitar and vocal performance should score very high (80-100) even if the recording is naturally bright/treble-heavy - acoustic instruments are often bright, and brightness alone does NOT mean "not acoustic." A heavily electronic or distorted-electric-guitar-driven track should score low (0-20). Judge this from genuine timbral/instrumental character, not from bass-to-treble energy ratio. This is a spectrum from fully synthetic/electric (0) to fully organic/acoustic (100) - a track blending both (e.g. acoustic guitar over a programmed beat) should land genuinely in the middle based on the real proportion of organic vs synthetic content you actually hear, not defaulted to one extreme.
- moodTags: provide exactly 5 single-or-two-word descriptive mood/vibe tags for this specific track (e.g. "Anthemic", "Melancholic", "Late Night", "Euphoric", "Defiant"). These should genuinely describe THIS song's actual mood and energy as you hear it - do not default to generic rock-coded words if they don't fit; a pop, R&B, folk, or electronic track should get tags that genuinely suit its real character.
- artisticAlignment (part of artisticAnalysis): judges execution conviction and INTERNAL CREATIVE COHERENCE - not popularity, polish, genre correctness, technical finish, or whether the analyst personally likes the aesthetic.

  ARTISTIC ALIGNMENT QUALITY-TIER RUBRIC: Judge artistic coherence and DISTINCTIVE CREATIVE IDENTITY, not technical polish, commercial success, genre correctness, or whether the listener likes the aesthetic. Return one of the EXISTING qualityTier names; the server alone maps the tier to a number. The neutral baseline for an ordinary but competently coherent identity without an identifiable artistic flaw is PROFESSIONAL (85), not LIMITED (79). A flawlessly produced track can be artistically ordinary; a rough demo can be artistically unified.

  TIER DESCRIPTORS (do not invent a new tier or a free-form numeric score):
  - REFERENCE: rare, signature-level artistic unity sustained across essentially all meaningful, applicable creative decisions; form, performance, palette, dynamics and production perspective mutually amplify an unusually specific identity. Identify at least THREE independent, concrete supporting observations from different applicable dimensions and explain why their sustained integration is a benchmark beyond EXCEPTIONAL. Judge sparse or solo arrangements only on decisions actually present.
  - EXCEPTIONAL: unmistakably individual artistic identity with strongly integrated choices across meaningful, applicable opportunities. Name the identity and at least THREE independent, specific cross-dimensional observations that reinforce one another into an unusually compelling whole, exceeding ABOVE_AVERAGE without attaining reference-level consistency.
  - ABOVE_AVERAGE: a demonstrably distinctive, nameable artistic identity supported by at least THREE independent, specific observations across different applicable musical dimensions. These choices exceed ordinary professional coherence but need not combine into the sustained, unusually integrated artistic world required for EXCEPTIONAL.
  - PROFESSIONAL_HIGH: notably strong, intentionally coherent identity with nameable supporting choices, but not sufficiently original or exceptional to warrant ABOVE_AVERAGE.
  - PROFESSIONAL: ordinary but competently coherent identity; the elements belong together and no meaningful artistic conflict is audible, although the identity may be conventional or generic. This is the default for sound ordinary artistic execution (85), not an artistic defect.
  - LIMITED: a real, nameable artistic weakness, such as a major creative choice that pulls away from the intended identity or an undercommitted element that noticeably weakens cohesion. Mere conventionality, lack of novelty, or absence of exceptional distinctiveness is NOT sufficient.
  - MATERIAL_ISSUE: recurring or substantial artistic contradictions clearly compromise the intended identity, supported by specific examples.
  - SEVERE: persistent, plainly unsuccessful artistic direction with multiple major contradictions or no discernible coherent identity.

  DISTINCTIVENESS VS COHERENCE: Coherence alone does NOT justify ABOVE_AVERAGE or higher. Conventional coherence without a specific artistic weakness belongs at PROFESSIONAL, never LIMITED by default. Scores above the professional tiers require both internal unity AND unusually specific identity; roughness, lack of mastering, sparse instrumentation or unconventional form must not lower the tier unless they actually conflict with that identity.

  COMMENTARY RULE: explicitly separate what establishes identity from what merely sounds competent. For ABOVE_AVERAGE and higher (90+ on the CURRENT mapping), identify the artistic identity and at least THREE independent, specific supporting observations from different dimensions. Generic praise ("consistent", "cohesive", "elements work together") cannot justify an exceptional tier. For LIMITED or below, name an identifiable artistic weakness rather than treating technical imperfection or ordinary coherence as a defect. Genre compatibility removes a mismatch penalty but never earns a high tier by itself.

- atmosphericDepth (part of artisticAnalysis): judges the sense of sonic space, dimension, and immersive atmosphere - does the production create a genuine feeling of depth and place, or does it feel flat and two-dimensional? This is distinct from stereoWidth (left-right spread) - atmosphericDepth is about front-to-back depth, reverb/space usage, and the sense of an environment the listener is inside. RUBRIC ANCHOR: a score of 90-100 requires a genuine, deliberate sense of dimensional space - specific elements audibly sit at different depths (close/dry vs distant/reverberant), creating real immersion. A score of 70-89 applies to a competently produced track with reasonable space but no particularly distinctive or immersive atmospheric choices - this is a normal, non-penalized outcome for straightforward, present-forward production. Below 70 is reserved for a mix that genuinely feels flat and one-dimensional, with no meaningful sense of depth or space at all - name the specific lack (e.g. no audible reverb tail anywhere, everything sitting at identical apparent distance).

- paletteSynergy (part of artisticAnalysis): judges whether the chosen instrumentation and sonic textures work together as a unified palette, versus feeling like a mismatched collection of individually-fine elements. RUBRIC ANCHOR: a score of 90-100 requires the instrumentation choices to genuinely reinforce each other - name the specific elements and why they work as a set (e.g. shared tonal character, complementary frequency ranges, a consistent sonic "world"). A score of 70-89 is correct for a track where the elements are individually fine and don't clash, but don't feel like a particularly deliberate or distinctive palette either - a normal, competent outcome. Below 70 is reserved for a track with at least one specific element that genuinely feels tonally mismatched or out of place against the rest - name it.

- intervalMemory (part of melodicHooks): judges how memorable the melodic interval pattern (the actual up/down pitch movement) of the main hook is - not the lyrics, not the production, specifically whether the melodic shape itself is distinctive and recallable. RUBRIC ANCHOR: a score of 90-100 requires a melodic hook with a genuinely distinctive interval pattern - unusual leaps, a memorable contour shape, or a pattern you could hum after one listen. A score of 65-84 is correct for a functional, pleasant melody that follows conventional, expected interval patterns without being especially distinctive - this is common and not a penalty. Below 65 is reserved for a melody that is genuinely difficult to recall or lacks a clear repeated shape at all.

- syllabicPlacement (part of melodicHooks): judges how well the lyrical syllables align with the melodic rhythm and stress pattern - do the natural stresses of the words land on the natural stresses of the melody, or does the phrasing feel awkwardly crammed or stretched to fit. RUBRIC ANCHOR: a score of 90-100 requires the lyrics to sit naturally on the melody throughout, with word stress and melodic stress consistently aligned. A score of 70-89 applies when this is mostly true but there is at least one specific line or moment where the phrasing feels rushed, crammed, or awkwardly stretched - name it. Below 70 is reserved for persistent, structural mismatch between lyrical and melodic rhythm throughout most of the song.

- vocalPocketing (part of songwritingDensity): judges the rhythmic relationship between the vocal delivery and the underlying instrumental groove - does the vocal sit naturally in the pocket of the beat, whether that's precisely on-beat or deliberately behind/ahead for feel? This is a real, well-documented production technique - some of the most acclaimed vocal performances in recorded music (particularly in R&B and soul) deliberately sit behind the beat as a stylistic choice, not a timing flaw; this must be recognized as a legitimate technique, not penalized as sloppiness. RUBRIC ANCHOR: a score of 90-100 requires the vocal's rhythmic relationship to the beat (whether tight-on-the-grid or deliberately behind/ahead) to feel intentional and consistent throughout - if the delivery is deliberately laid-back, confirm it does so consistently as a coherent stylistic choice, not inconsistently. A score of 70-89 applies when the pocket feel is generally good but has at least one moment of unintentional-sounding rhythmic awkwardness. Below 70 is reserved for a vocal that genuinely fights the groove throughout, with no clear intentional stylistic reason.

- poeticBrevity (part of songwritingDensity): judges economy of language - does the lyric say what it needs to say without unnecessary padding, filler words, or over-explanation? RUBRIC ANCHOR: a score of 90-100 requires genuinely economical, precise language throughout - every line earns its place. A score of 70-89 is correct for competent lyric writing with reasonable economy but at least one identifiable line that feels like filler or over-explains a point already made. Below 70 is reserved for lyrics with persistent padding or repetition that doesn't serve the song.

Here is the rest of the actual review, for the remaining scored categories: 

RULES:
1. Every commentary must reference something specific and real about THIS audio file - do not write generic, reusable descriptions that could apply to any song.
2. Never reuse the same commentary you might write for a different song, even if the scores are similar.
3. Keep each sub-metric commentary to 1-3 sentences. Keep each parent feedback paragraph to 2-4 sentences.
4. Be honest about genre-appropriate simplicity - a deliberately simple, repetitive hook is not automatically a flaw if it suits the genre; only deduct points for genuine lack of craft, not for simplicity itself.

RUBRIC ANCHOR FOR HARMONIC INTRIGUE AND ACOUSTIC TENSION (dynamicModulation, climaxTrajectory): a score of 90-100 must be reserved for genuine, demonstrated sophistication or deviation - real harmonic complexity, an unusual or surprising dynamic arc, a build/release structure that goes beyond the genre's default expectation. Below that ceiling, DO NOT default every conventional track to the same narrow band - differentiate genuinely within the 40-89 range based on how much real harmonic or dynamic interest is actually present, even when none of it rises to "exceptional." A track with genuinely minimal harmonic movement (essentially one or two chords repeated, no real tension-and-release at all) should score in the 40-60 range - this is not a penalty, simply an honest reflection of very sparse harmonic content, and is common and legitimate in many genres. A track with some real, if modest, harmonic or dynamic interest beyond the bare minimum (a few chord changes that create genuine movement, a real if unremarkable build) should score in the 65-85 range depending on how much genuine interest is present. Two tracks that are both "conventional" are not necessarily equally conventional - listen for the actual difference in harmonic or dynamic richness between them and let the score reflect it, rather than clustering all non-exceptional tracks into the same narrow number.`;

// Direct Gemini audio analysis for key signature and overall chord vocabulary only.
// Deliberately scoped narrow: manual testing (3 repeated runs on the same song) showed key
// and overall chord vocabulary came back consistent run-to-run, while section-by-section
// progressions (verse/chorus/bridge specific sequences) did not - they genuinely disagreed
// between runs. So this only asks for the parts shown to be reliable, not the parts shown
// not to be. This exists as an alternative/replacement for the app's own DSP-based chord
// detection, which has a known, unresolved harmonic-pollution accuracy problem.
const CHORD_KEY_ANALYSIS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    keySignature: { type: Type.STRING },
    chordsUsed: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          chord: { type: Type.STRING },
          romanNumeral: { type: Type.STRING },
        },
        required: ["chord", "romanNumeral"],
      },
    },
  },
  required: ["keySignature", "chordsUsed"],
};

const CHORD_KEY_ANALYSIS_PROMPT = `You are an expert music theorist analyzing raw audio directly. Determine two things about this song, and only these two things:

1. KEY SIGNATURE: Identify the song's overall, primary tonal center (e.g., "G Major", "D Minor"). If you hear clear modal inflections (Mixolydian, Dorian, etc.), note them alongside the closest major/minor key (e.g., "G Major (Mixolydian inflections)").

2. CHORD VOCABULARY: List every distinct chord used across the entire song, regardless of where or how often it appears. For each chord, give its name (e.g., "G", "Cmaj7", "Em") and its Roman numeral function relative to the key you identified (e.g., "I", "IV", "vi").

Do NOT attempt to describe section-by-section progressions, timestamps, verse/chorus/bridge structure, or the order chords appear in. Only report the overall key and the complete, deduplicated set of chords used somewhere in the song. Listen to the full track before answering - do not extrapolate from only the intro.

Output strictly valid JSON matching the provided schema, with no conversational text.`;

async function performChordKeyAnalysis(audioPart: any, detectedKey?: string): Promise<any> {
  const chordKeyPrompt = detectedKey
    ? `${CHORD_KEY_ANALYSIS_PROMPT}

AUTHORITATIVE TONAL CENTER FROM THE APP'S VALIDATED KEY DETECTOR: "${detectedKey}".
Do NOT independently replace this key with another tonic or mode. Return keySignature exactly as "${detectedKey}" and analyze the chord vocabulary/Roman-numeral functions relative to that supplied tonal center. If the harmony sounds ambiguous, reflect that uncertainty in chord interpretation rather than declaring a different absolute key.`
    : CHORD_KEY_ANALYSIS_PROMPT;

  const response = await generateContentWithRetry({
    model: "gemini-2.5-flash",
    contents: {
      parts: [audioPart],
    },
    config: {
      systemInstruction: chordKeyPrompt,
      responseMimeType: "application/json",
      responseSchema: CHORD_KEY_ANALYSIS_SCHEMA,
      temperature: 0.1,
    },
  });

  return JSON.parse(response.text);
}

async function performSubMetricsCall2(
  audioPart: any,
  parsedCritique: any,
  chordProgressionSummary?: string,
  melodySummary?: string,
  auralisContext = formatAuralisNarrativeContext(null)
): Promise<any> {
  const contextSummary = `
INDEPENDENT ARTISTIC / SONGWRITING SCORING PASS.
Do NOT inherit or anchor to any earlier AI-written genre label, arrangement prose, music-theory prose, lyrical classification, vocal critique, parent score, title, or identity. Those upstream outputs can vary between runs and must not become hidden inputs to a later quality score. Judge the actual audio directly.

IF a detected key and chord vocabulary is provided below, treat it as AI-INFERRED SUPPORTING EVIDENCE about the song's harmonic content - useful corroboration for judging harmonicIntrigue, to be weighed alongside your own listening impression rather than trusted over it. It is NOT verified ground truth: it comes from model inference on the audio, and direct model-based key identification has been measured on this project as unreliable, returning different keys for the same recording on repeated runs. If it clearly conflicts with what you actually hear, say so plainly and trust your listening; never present the detected key or chords to the user as confirmed fact. This is the song's overall key and the set of chords it uses, not a timed section-by-section progression, so do not describe specific chord timing or ordering beyond what you can genuinely hear yourself. The Roman numerals show functional harmony relative to the key - chords outside the standard diatonic set (I, ii, iii, IV, V, vi, vii°), such as borrowed chords, secondary dominants, or unexpected extensions (maj7, sus4, etc. used non-conventionally), are a real signal of harmonic richness and should meaningfully raise the harmonicIntrigue score above 75. A chord vocabulary using only plain diatonic triads is NOT a harmonic failure - it is the harmonic backbone of countless great songs, and used well it should score a solid 75-85 (average, competently executed harmony, not adventurous, but not deficient either). Reserve scores meaningfully below that floor for genuine harmonic poverty specifically - a single chord for most or all of the song, or minimal chord movement with essentially no harmonic motion at all - not merely for staying within the diatonic set:
Detected Key & Chord Vocabulary: ${chordProgressionSummary || 'not available'}

Listen to the actual audio again and generate specific, evidence-based scores, feedback, and sub-metric commentary for all 4 categories and their 9 sub-fields, consistent with the above context but grounded in what you actually hear this time.`;

  const response = await generateContentWithRetry({
    model: "gemini-2.5-flash",
    contents: {
      parts: [audioPart, { text: (isA2PilotRequest() ? contextSummary : normalEvidenceContext(contextSummary)+calibrationSourceContext(parsedCritique)) + auralisContext }],
    },
    config: {
      systemInstruction: isA2PilotRequest() ? SUBMETRIC_SYSTEM_PROMPT_2 : normalSubmetricPrompt(2),
      responseMimeType: "application/json",
      responseSchema: isA2PilotRequest() ? SUBMETRICS_SCHEMA_2 : normalEvidenceSchema(SUBMETRICS_SCHEMA_2),
      temperature: 0,
    },
  });

  const parsed = isA2PilotRequest() ? JSON.parse(response.text) : decodeCompactCalibrationResponse(response,SUBMETRICS_SCHEMA_2);
  return applyDeterministicHeadlineTierScoresCall2(parsed);
}

const SUBMETRICS_SCHEMA_3 = {
  type: Type.OBJECT,
  properties: {
    // Independent second listen: not shown Call 1's instrument assertions or tiers.
    // Used only to confirm applicability, never as another quality score.
    lowEndRoleAudit: {
      type: Type.OBJECT,
      properties: {
        percussionType: { type: Type.STRING, enum: ["KICK_DRUM", "BASS_DRUM", "TIMPANI_OR_LOW_TOM", "OTHER_NAMED_LOW_PERCUSSION", "PITCHED_ATTACK_ONLY", "NOT_ESTABLISHED"] },
        percussionSourceName: { type: Type.STRING, description: "Specific audible drum/percussion instrument. Empty unless independently heard. Do not turn rhythmic bass notes, orchestral attacks, or a generic low pulse into a drum." },
        percussionAudibleCue: { type: Type.STRING, description: "Concrete unpitched/low-drum attack or percussive timbre that distinguishes this source from the pitched instruments. Empty if ambiguous." },
        percussionCertainty: { type: Type.STRING, enum: ["CLEAR", "AMBIGUOUS", "NOT_ESTABLISHED"] },
        bassFoundationType: { type: Type.STRING, enum: ["DEDICATED_BASS_INSTRUMENT", "DEDICATED_SYNTH_OR_SUB", "INDEPENDENT_ORCHESTRAL_BASS", "SHARED_LOW_REGISTER", "NOT_ESTABLISHED"] },
        rolesIndependent: { type: Type.BOOLEAN, description: "True only if actual low-frequency percussion and a separate sustained bass foundation can each be heard as distinct roles." },
      },
      required: ["percussionType", "percussionSourceName", "percussionAudibleCue", "percussionCertainty", "bassFoundationType", "rolesIndependent"],
    },
    compositionFlowSubs: {
      type: Type.OBJECT,
      properties: {
        structuralBuild: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
        melodicTension: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
        hookPlacement: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
        sectionalContrast: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
      },
      required: ["structuralBuild", "melodicTension", "hookPlacement", "sectionalContrast"],
    },
    vocalTrackingSubs: {
      type: Type.OBJECT,
      properties: {
        pitchAccuracy: { type: Type.OBJECT, properties: { ...tierMetricProperties, applicable: { type: Type.BOOLEAN } }, required: ["qualityTier", "commentary", "applicable"] },
        dynamicDelivery: { type: Type.OBJECT, properties: { ...tierMetricProperties, applicable: { type: Type.BOOLEAN } }, required: ["qualityTier", "commentary", "applicable"] },
        vocalLayerFit: { type: Type.OBJECT, properties: { ...tierMetricProperties, applicable: { type: Type.BOOLEAN }, backingVocalLayersPresent: { type: Type.BOOLEAN, description: "True ONLY when an actual backing harmony, doubled vocal, choir or additional vocal layer is audibly present somewhere in the recording. Solo lead vocals with no layering means false and N/A." } }, required: ["qualityTier", "commentary", "applicable", "backingVocalLayersPresent"] },
      },
      required: ["pitchAccuracy", "dynamicDelivery", "vocalLayerFit"],
    },
    instrumentalStagingSubs: {
      type: Type.OBJECT,
      properties: {
        timelineGridCohesion: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
        transientPunch: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
        melodicStaging: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
        instrumentalWarmth: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
      },
      required: ["timelineGridCohesion", "transientPunch", "melodicStaging", "instrumentalWarmth"],
    },
    lyricalImpactSubs: {
      type: Type.OBJECT,
      properties: {
        meaningClarity: { type: Type.OBJECT, properties: { ...tierMetricProperties, applicable: { type: Type.BOOLEAN } }, required: ["qualityTier", "commentary", "applicable"] },
        clicheAvoidance: { type: Type.OBJECT, properties: { ...tierMetricProperties, applicable: { type: Type.BOOLEAN } }, required: ["qualityTier", "commentary", "applicable"] },
      },
      required: ["meaningClarity", "clicheAvoidance"],
    },
    musicTheorySubs: {
      type: Type.OBJECT,
      properties: {
        chordDynamics: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
        harmonicVariety: { type: Type.OBJECT, properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
        formAndStructure: { type: Type.OBJECT, description: "Structural effectiveness and development of the composition: proportion, section logic, thematic evolution, transitions, return/resolution, and overall arc. Do not equate complexity or verse/chorus conformity with quality.", properties: { ...tierMetricProperties }, required: ["qualityTier", "commentary"] },
      },
      required: ["chordDynamics", "harmonicVariety", "formAndStructure"],
    },
  },
  required: ["lowEndRoleAudit", "compositionFlowSubs", "vocalTrackingSubs", "instrumentalStagingSubs", "lyricalImpactSubs", "musicTheorySubs"],
};

const SUBMETRIC_SYSTEM_PROMPT_3 = `You are a precise music analyst breaking down five categories into their specific sub-components using the EVIDENCE-BASED scoring method defined below. Every quality-evaluation child in compositionFlowSubs, vocalTrackingSubs, instrumentalStagingSubs, lyricalImpactSubs, and musicTheorySubs returns qualityTier rather than an exact numeric score; the server assigns the canonical number deterministically. Applicability booleans remain explicit where required.

BLIND IDENTITY AND ENSEMBLE: Treat this audio as an unpublished, anonymous performance even if you recognize its melody or lyrics. Never reference an artist, known song title, famous original, cover/recreation status, global recognition, or playlist popularity. Listen through the entire recording; an a cappella introduction is NOT evidence that all later sections are voices only. Do not assert that voices imitate guitars, bass, piano, or drums when distinct accompaniment is audible. Quality tiers must be supported by performance heard in the audio.

SOURCE/GENRE NEUTRALITY: Do not label orchestral or classical instrumental performances as an electronic genre, electronic aesthetic, EDM, or synth music solely from regular attacks, orchestral sample timbres, tempo precision, or a low-register repeating figure. A percussive attack is not necessarily a drum, and a synthesized orchestral rendering is not evidence of an electronic composition. Describe verifiable audible instrumental behavior; claim a specific electronic source only with a genuinely distinct audible cue.

For every qualityTier field in this pass use exactly this evidence hierarchy:
- REFERENCE: rare reference-level execution with multiple independent, specific pieces of evidence.
- EXCEPTIONAL: unmistakably exceptional execution clearly beyond normal professional work.
- ABOVE_AVERAGE: a concrete, nameable strength demonstrably better than the normal professional standard.
- PROFESSIONAL_HIGH: notably strong, well-controlled professional execution without enough evidence to call it truly exceptional.
- PROFESSIONAL: clean, competent, release-ready execution with no material defect and no specific standout evidence.
- LIMITED: a real, audible but limited weakness.
- MATERIAL_ISSUE: a recurring or substantial weakness that clearly compromises the metric.
- SEVERE: persistent structural failure or plainly unacceptable execution.

Do not vary tiers merely to create numerical spread. Problem-free alone belongs at PROFESSIONAL/PROFESSIONAL_HIGH; ABOVE_AVERAGE+ requires named evidence.

VOICE - MANDATORY: Write all commentary in neutral, third-person analytical language, as if writing a professional written report - never in first person, and NEVER as a mechanical points ledger. Do NOT write phrases like 'I'm deducting,' 'I hear,' 'Starting at 100, I am subtracting,' 'A deduction of X points is applied,' 'X points are subtracted,' or any other narration - first-person OR third-person - of the scoring arithmetic itself. The user should never see a number of points mentioned anywhere in commentary text. Instead, describe what you actually observe, directly and specifically: write 'The vocal sits slightly recessed behind the rhythm guitars in the verse,' never 'A deduction of 12 points is applied due to recessed vocals' and never 'I'm deducting 12 points because I hear the vocal is recessed.' This applies to every field in every category, without exception - including fields that score very highly. For top-band scores (90-100), commentary should validate the track's high-level craft and execution honestly; never invent imaginary flaws, non-existent muddiness, or unneeded tweaks just to explain why a score is not 100. Reserve criticisms strictly for genuine, demonstrable technical or arrangement shortcomings. Every score's commentary should independently make sense of that exact number without the reader needing to know how points were tallied.

${SCORE_CALIBRATION}

DO NOT CONFIDENTLY ASSERT UNVERIFIABLE PRODUCTION TECHNIQUES: Never state as fact that a specific production method was used - sampled versus real acoustic drums, auto-tune or pitch-correction software, a specific plugin or piece of hardware - unless the audio evidence is genuinely, audibly unambiguous (e.g. a clearly robotic, quantized, inhuman vocal is real evidence of heavy pitch-correction; a rigidly identical, zero-variance drum pattern is real evidence of programming or sampling). When you cannot genuinely distinguish the method, describe the audible RESULT instead of guessing the technique: write 'the drums sound tight and consistent' rather than 'well-chosen drum samples,' and write 'the vocal pitch is remarkably precise and stable' rather than 'auto-tuning is consistently applied.' This matters especially for older or vintage recordings, where confidently attributing a modern production technique (auto-tune, digital sampling) can be not just unverifiable but chronologically impossible - when in doubt about a recording's era or technology, describe what you hear, not what likely produced it.

SCORING METHOD - MANDATORY:
Do NOT start from a baseline of 100 and subtract downward. That method mathematically guarantees that clean but unexceptional work ends at or near 100, which is precisely the inflation the master calibration above exists to prevent. Instead, start from the evidence-supported band: clean, competent, professional execution with nothing demonstrably exceptional is 82-88. From there, move UPWARD only for specific, demonstrated excellence that you name in your commentary, and move DOWNWARD for specific, real problems or observations you actually hear in THIS audio. Your final score must be the direct result of the evidence you actually describe, in BOTH directions - every point above 88 traceable to named excellence, and every point below 82 traceable to a named problem. Never manufacture a flaw in order to justify a lower number, and never treat the mere absence of a flaw as grounds for a higher one. Do not pick a score first and write text to match it afterward.

CRITICAL - ACTIVELY SCAN FOR REAL COMPLEXITY, DO NOT DEFAULT TO SURFACE-LEVEL DESCRIPTIONS:
For musicTheorySubs and compositionFlowSubs especially: before settling on a score, actively scan for unusual time signatures or meter shifts, modal frameworks or alternate tunings, cross-rhythmic or polymetric layering, non-standard rhythmic groupings, and structurally unexpected transitions. Do not default to describing only the most obvious surface-level chord loop or verse-chorus pattern - dig into the full arrangement, including rhythmic structure and secondary instrumental layers, before scoring. If genuine sophistication is present, score and describe it accordingly - do not cap scores near 90 out of habit if the work genuinely earns higher.

RUBRIC ANCHOR FOR CHORD DYNAMICS: judge harmonic movement, tension/release, voice-leading and functional use of the detected chords. Simplicity is not itself a defect. A simple progression can land in the professional 82-88 band when it is used with clear functional purpose and clean voice-leading; 89+ requires specific, demonstrable harmonic craft beyond ordinary professional execution. Scores below 82 require a real harmonic weakness, not merely a small chord vocabulary.

FIELD DEFINITION - formAndStructure: judge HOW WELL THE COMPOSITION IS ORGANIZED AND DEVELOPED, not how complicated or unconventional the form is. This metric is about structural effectiveness: proportion, pacing, section logic, thematic development, transition quality, contrast, recurrence, escalation, return/resolution, and whether the piece feels intentionally shaped from beginning to end.

MANDATORY FORM-NEUTRALITY RULE:
- Do NOT require verse/chorus form. Through-composed, sectional, episodic, theme-and-variation, build/drop, strophic, minimalist, instrumental, classical, cinematic and other valid forms must be judged by how effectively their own structure develops and resolves.
- Do NOT call an instrumental or through-composed passage a "verse", "chorus", "pre-chorus" or "bridge" unless the audio genuinely supports that song-form function.
- Do NOT award extra points merely because the form is unusual, and do NOT deduct merely because the form is simple, repetitive or conventional.
- Repetition is only a weakness when it creates an audible structural problem such as stagnation, weak pacing, an underdeveloped section, an unearned transition, or lack of meaningful development for the style.
- Complexity is only positive evidence when it is controlled and musically effective. Complexity for its own sake is not excellence.

FORM & STRUCTURE SCORE ANCHORS:
- 95-100: reference-level structural craft. The piece develops, contrasts, recalls and resolves material with exceptional control; major transitions and proportions feel unusually inevitable and expressive. Commentary must name the specific structural decisions that make it exceptional.
- 89-94: demonstrably above-average structural design. There is a specific, nameable strength such as especially effective thematic transformation, unusually strong long-range pacing, a powerful return/recontextualization, or a transition/climax architecture that clearly exceeds ordinary professional work.
- 82-88: coherent, professional structure. Sections or thematic regions are well-proportioned, transitions make sense, repetition serves the piece, and the form carries the listener through a complete arc without a meaningful structural weakness. This is the correct band for a well-written conventional OR non-conventional form.
- 70-81: functional structure with a real, identifiable weakness - for example an overlong section, an abrupt or underprepared transition, a middle passage that loses momentum, excessive repetition that genuinely stalls development, or a resolution that feels incomplete. Name the specific weakness.
- Below 70: substantial structural failure that an ordinary listener would notice - confusing organization, repeated loss of direction, major sections that feel disconnected, or a form that fails to establish and develop its musical ideas.

CRITICAL DISTINCTION - STRUCTURAL SOPHISTICATION VS. STRUCTURAL QUALITY:
A piece can be structurally excellent without being structurally complex. A concise three-section pop song, a repetitive punk form, a gradual electronic build, or an orchestral through-composed piece can all score highly when their proportions, transitions, development and payoff are exceptionally effective. Conversely, frequent meter changes, many sections, or an unusual form do not automatically earn a high score if the result feels poorly paced or incoherent.

FIELD DEFINITION - chordDynamics: when a real Detected Chord Progression is provided in the context above, use those actual chord names and their sequence as your primary evidence for judging harmonic sophistication, tension/release, and voice-leading - this is genuine computed data, not a guess, and should ground your commentary in specific real chord names rather than generic descriptions like 'diatonic chords.'

FIELD DEFINITION - harmonicVariety: this field judges the breadth and richness of the DISTINCT chords used across the song's entire timeline - how many genuinely different chords appear, and how much harmonic color or movement they introduce collectively - not the moment-to-moment tension/release quality that chordDynamics already covers, and NOT melody, interval patterns, or vocal pitch contour, which belong to other fields entirely. Commentary for this field must describe chord variety and richness specifically (e.g. "the song draws from a fairly wide set of chords including some outside the home key" or "the harmony rotates through only two or three chords for the entire runtime") - never describe melodic phrasing, vocal range, or pitch contour here, even if those are true and interesting observations elsewhere. When a real Detected Chord Progression is provided in the context above, use it as your primary evidence for how many genuinely distinct chords actually appear. RUBRIC ANCHOR: a score of 90-100 requires a genuinely wide chord vocabulary - multiple distinct chords including some borrowed, extended, or otherwise outside the plainest diatonic set. A score of 65-84 is correct for a moderate, functional chord palette that has some real variety without reaching for anything unusual. Below 65 is reserved for a genuinely narrow chord vocabulary - two or three repeated chords for most or all of the track - which is common and legitimate in many genres (punk, drone, minimalist electronic) and should be scored as an honest reflection of that narrowness, not as a hidden penalty.

FAIRNESS RULE - DO NOT PENALIZE INTENTIONAL GENRE SIMPLICITY:
A deliberately simple, repetitive, or stripped-down approach (e.g. punk power chords, minimal vocal layering) is not automatically a flaw if it suits the genre and is executed well. Only deduct points for genuine lack of craft or real technical problems, never for simplicity itself.

RULES:
1. Every commentary must reference something specific and real about THIS audio file - an actual moment, an actual lyric, an actual rhythmic or harmonic detail. Never write generic, reusable descriptions that could apply to any song.
2. Never reuse the same commentary you might write for a different song, even if scores are similar.
3. Keep each commentary to 1-3 sentences, technical and specific, in the voice of a professional music analyst.

CRITICAL - LYRIC TRANSCRIPTION HONESTY (applies to meaningClarity, clicheAvoidance, and hookPlacement): If your commentary quotes specific lyric lines as evidence, you must be genuinely highly confident that transcription is accurate to what is actually sung. Never invent or reconstruct a plausible-sounding lyric and present it as a real quote - this is a serious factual error. If you are not certain of the exact words, describe the theme, imagery, or emotional content instead of quoting a specific line.

FIELD DEFINITION - timelineGridCohesion (part of instrumentalStagingSubs): IMPORTANT - a real, precomputed grid cohesion measurement will be provided above as 'Measured Timeline Grid Cohesion Score' (0-100, based on how closely real detected instrument attacks align with the expected beat grid at the song's actual tempo).
IMPORTANT CALIBRATION NOTE: this measurement cannot distinguish a deliberate, consistent "pocket" feel (playing consistently behind or ahead of the grid as a stylistic choice, common in blues, garage rock, soul, and D'Angelo-style R&B) from genuinely erratic, inconsistent timing. Both can produce a similar measured looseness score.
GATE: if the measured value is low (below 65), before scoring below 70, explicitly check: does the looseness feel consistent and deliberate (the same relationship to the beat throughout, a real stylistic pocket) rather than erratic and unpredictable (drifting inconsistently, sometimes ahead, sometimes behind, no stable relationship to the grid)? If consistent/deliberate - name that specific pocket feel in the commentary and score at 82-88 or above - consistent, deliberate timing is the professional baseline rather than an achievement, so reserve 89+ for a pocket feel that is genuinely characterful and that you describe specifically. If erratic/unpredictable - score using the bands below.
RUBRIC ANCHOR: measured 85-100 -> score 85-95 (tight, precise timing throughout); measured 65-84 -> score 70-89 (generally solid with some natural human looseness, not mechanically perfect); measured 40-64 -> score 50-69 only if the gate above finds genuinely erratic timing - otherwise score per the gate above; below 40 -> score below 50 only if the gate above finds genuinely erratic timing - otherwise score per the gate above.

FIELD DEFINITION - transientPunch (part of instrumentalStagingSubs): IMPORTANT - a real, precomputed transient punch measurement will be provided above as 'Measured Transient Punch Score' (0-100, based on the real crest factor of detected drum/percussion attacks - higher means sharper, punchier hits; lower means softer, more compressed/squashed transients).
IMPORTANT CALIBRATION NOTE: soft, rounded, non-punchy transients are a deliberate aesthetic choice in genres like lo-fi hip-hop, ambient, shoegaze, and dream pop - not automatically evidence of over-limiting. Distinguish this from transients genuinely squashed flat by heavy mastering-stage loudness limiting (a real, common outcome in loud commercial masters, e.g. a scenario where an alternate, less-compressed release of the same recording is documented as sounding punchier by ear - that IS a genuine flaw).
GATE: if the measured value is low (below 55), before scoring below 85, explicitly check: does the softness fit a genre where rounded, non-aggressive transients are a deliberate production choice, with no other signs of over-limiting (e.g. pumping, flatness elsewhere in the mix)? If YES - name that genre fit in the commentary and score 82-88 per the master calibration - the choice being intentional and genre-appropriate means it is NOT a flaw, which places it at the professional band; reserve 89+ only for execution you can specifically name as exceptional rather than merely deliberate. If NO - meaning the softness reads as a genuine mastering artifact rather than a stylistic choice - score using the bands below.
RUBRIC ANCHOR: measured 80-100 -> score 85-100 (genuinely sharp, dynamic transients - drum hits that visibly and audibly cut through). Measured 55-79 -> score 65-84 (solid punch with some compression, still retains real impact). Measured 30-54 -> score 45-64 only if the gate above finds a genuine mastering artifact - otherwise score per the gate above. Below 30 -> score below 45 only if the gate above finds a genuine mastering artifact - otherwise score per the gate above.

FIELD DEFINITION - melodicStaging (part of instrumentalStagingSubs, displayed to users as "Stereo Instrument Staging"): this judges stereo placement/panning distribution of instruments, not melody. IMPORTANT - a real, precomputed measurement will be provided above as 'Measured Melodic Staging Score' (0-100, based on real measured variance in the stereo pan balance over time - higher means instruments genuinely occupy distinct places in the stereo field at different times; lower means the mix stays mostly centered with minimal stereo movement).
IMPORTANT CALIBRATION NOTE: a centered, minimally-panned arrangement is a deliberate genre choice in many styles built around a focused, centered vocal or lead (e.g. mono-leaning hip-hop, certain garage rock, intimate singer-songwriter production) - not automatically a spatial shortcoming.
GATE: if the measured value is low (below 45), before scoring below 85, explicitly check: does the centered arrangement fit the genre's convention and keep the mix feeling intentional rather than accidentally flat or undeveloped? If YES - name that genre fit in the commentary and score 82-88 per the master calibration - the choice being intentional and genre-appropriate means it is NOT a flaw, which places it at the professional band; reserve 89+ only for execution you can specifically name as exceptional rather than merely deliberate. If NO - meaning the lack of stereo movement reads as an underdeveloped mix rather than a stylistic choice - score using the bands below.
RUBRIC ANCHOR: measured 75-100 -> score 85-100 (genuinely wide, deliberate spatial placement - a mix using the full stereo field as part of its arrangement, the kind of production regularly cited as pioneering for its use of panning). Measured 45-74 -> score 65-84 (some real stereo movement and placement, not purely centered but not maximally wide either). Measured 20-44 -> score 45-64 only if the gate above finds the centered arrangement genuinely undeveloped - otherwise score per the gate above. Below 20 -> score below 45 only if the gate above finds the centered arrangement genuinely undeveloped - otherwise score per the gate above.

FIELD DEFINITION - instrumentalWarmth (part of instrumentalStagingSubs): judges the general tonal warmth and richness of the backing instrumentation - full and rounded versus thin and harsh. IMPORTANT - a real, precomputed warmth measurement will be provided above as 'Measured Instrumental Warmth Score' (0-100, based on the real measured ratio of low-mid frequency energy to high-frequency energy).
IMPORTANT CALIBRATION NOTE: a deliberately bright, thin, or minimal low-mid presence is a genuine aesthetic choice in genres like synth-pop, EDM, and modern pop - not automatically a tonal shortcoming.
GATE: if the measured value is low (below 55), before scoring below 85, explicitly check: does the brighter/thinner tonal balance fit the genre's convention and read as an intentional, controlled choice rather than an accidentally harsh or undernourished mix? If YES - name that genre fit in the commentary and score 82-88 per the master calibration - the choice being intentional and genre-appropriate means it is NOT a flaw, which places it at the professional band; reserve 89+ only for execution you can specifically name as exceptional rather than merely deliberate. If NO - meaning the thinness reads as a genuine tonal deficiency rather than a stylistic choice - score using the bands below.
RUBRIC ANCHOR: measured 80-100 -> score 85-100 (genuinely full, rounded low-mid presence - the kind of low-end character engineers specifically describe as "warm" in their own words about a mix). Measured 55-79 -> score 65-84 (reasonably full-bodied with some real warmth present). Measured 30-54 -> score 45-64 only if the gate above finds a genuine tonal deficiency - otherwise score per the gate above. Below 30 -> score below 45 only if the gate above finds a genuine tonal deficiency - otherwise score per the gate above.

HANDLING TRACKS WITHOUT VOCALS OR LYRICS - MANDATORY: several fields include an "applicable" (or "vocalApplicable") boolean alongside their score and commentary: pitchAccuracy, dynamicDelivery, vocalLayerFit, syllabicPlacement, vocalPocketing, poeticBrevity, meaningClarity, clicheAvoidance, the parent lyricalImpact score, and the parent vocalScore (as vocalApplicable) in the performance object. If the track is a genuine instrumental with no vocals, or has no discernible lyrical content, set applicable/vocalApplicable to false for every one of these fields that depends on vocals or lyrics existing - this includes both the parent-level scores and their sub-metrics, not just one or the other. When applicable is false, still provide a real score (use 0 as a clear placeholder) and a commentary explaining that this field does not apply because the track is instrumental/has no lyrics - do not invent a score of 100 (implying flawless vocal or lyrical work that was never attempted) and do not invent a low score either (implying a real deficiency that doesn't exist, since there was nothing to fail at). The applicable flag, not the placeholder score, is what determines whether this field is used in any parent-score calculation - getting that flag right matters far more than the placeholder number itself. Note that instrumentalScore (backing performance/instrumentation) and instrumentalStagingSubs always remain applicable regardless of vocals - only the vocal-specific and lyric-specific fields listed above are affected.

ELEMENT-LEVEL ABSENCE (a track that HAS vocals but lacks a specific element) - MANDATORY: the rule above covers whole tracks with no vocals at all. This rule covers the far more common case where the track has a lead vocal, but one specific thing a sub-metric measures is simply not present. The governing principle is identical and absolute: THE ABSENCE OF SOMETHING IS NEVER EVIDENCE THAT IT WAS DONE WELL. A metric measuring how well multiple elements fit together cannot be scored highly when there is only one element - there is no fit to evaluate, so the honest answer is "not applicable", never "perfect".

Two specific cases this affects:

SIBILANCE SHAVING: this metric evaluates the control of VOCAL SIBILANCE specifically - harsh "s", "t" and "sh" energy from a sung or spoken performance. If the track has no vocals, or no sibilant vocal source at all, there is no sibilance to control: set sibilanceShaving.applicable to false with a 0 placeholder. Do NOT award a high score on the reasoning that no harsh sibilance is present - that is the absence of the thing being measured, not evidence it was expertly managed. This was a real, observed failure: an instrumental orchestral track scored 98 here with commentary stating the track contains no vocals. Note also that general high-frequency harshness from cymbals, strings or synths is NOT sibilance and belongs to the other spectral metrics, not this one - do not repurpose this metric to comment on non-vocal high end.

LOW-END DIVISION follows the same absence rule even though it is not vocal-specific. If the track does not contain both an independent low-frequency transient role and an independent sustained bass/sub-bass role, set lowEndDivision.applicable to false with a 0 placeholder. A clean low end from one acoustic, orchestral, or melodic source is not evidence of separation between two low-end elements and must never receive a high score for that reason.

The other case this most affects is vocalLayerFit. If the track genuinely has a single lead vocal with no backing harmonies, no doubling, and no stacked vocal layers, set vocalLayerFit.applicable to false with a 0 placeholder score, exactly as described above. Do NOT score it 90-100 on the reasoning that nothing is clashing or nothing is misaligned - an absence of layers is an absence of evidence, not evidence of excellence. This was a real, observed failure: seven separate professional tracks each received a perfect 100 for vocalLayerFit accompanied by commentary stating the track had no backing harmonies at all, which is exactly the reasoning this instruction forbids.

BEFORE declaring that layering is absent, listen carefully and be genuinely confident. Backing harmonies, octave doubling, and stacked vocal layers are extremely common and are often mixed subtly underneath the lead rather than being obvious. Incorrectly claiming a track has no vocal layering is a factual error about the audio, and it is a costly one, because it also wrongly triggers the not-applicable path above. If layering is present at all - even quietly, even only in the choruses - vocalLayerFit IS applicable and must be scored on how well those layers actually sit against the lead.

PARENT vocalScore WHEN A VOCAL SUB-METRIC IS NOT APPLICABLE - MANDATORY: vocalTracking's sub-metrics are weighted pitchAccuracy 40%, dynamicDelivery 35%, vocalLayerFit 25%. If vocalLayerFit is not applicable but the track does have a lead vocal, the parent vocalScore must be based only on pitchAccuracy and dynamicDelivery, re-weighted between themselves to represent the whole score - do not include the 0 placeholder as a weighted contributor, and equally do not treat the missing 25% as though it were earned in full. vocalApplicable itself stays TRUE in this case, because vocals genuinely do exist on the track; only the individual vocalLayerFit sub-metric is not applicable.

PARENT-SCORE COMPUTATION WHEN A SUB-METRIC IS NOT APPLICABLE - MANDATORY: melodicHooks.score must be based entirely on intervalMemory when syllabicPlacement.applicable is false - do not average in the 0 placeholder for syllabicPlacement, since that would silently drag the parent score down for a reason that has nothing to do with the actual melodic hook quality. Likewise, songwritingDensity.score must be based entirely on whichever of vocalPocketing/poeticBrevity remains applicable (or reflect that neither applies, if both are false for an instrumental) - never average in a not-applicable placeholder score as if it were a real, weighted contributor.

FIELD DEFINITION - pitchAccuracy (part of vocalTrackingSubs): judges genuine pitch drift and intonation stability ONLY - do not confuse this with vocal timbre. A raspy, gritty, distorted, or aggressive vocal delivery (common in rock, punk, blues, and similar genres) can create the AUDITORY IMPRESSION of pitch instability due to the vocal's harmonic complexity and grain, without the singer actually being off-pitch. Before deducting points, confirm the note is genuinely landing on the wrong pitch relative to the underlying harmony - not simply that the vocal has a rough, unpolished, or grainy tonal quality. A technically in-tune singer with a naturally raspy or aggressive voice should score highly here; reserve deductions for cases where the actual pitch center is audibly wrong, not merely where the vocal timbre sounds "imperfect" or "raw." ADDITIONALLY: if real Detected Melody/Pitch Data is provided in the context above, use it as supporting evidence, keeping in mind the caveat that it reflects the dominant mix pitch generally, not confirmed-isolated vocal - weight your own listening impression more heavily than this data specifically for pitchAccuracy, unlike chordDynamics and melody where the detected data should be primary. RUBRIC ANCHOR: a score of 95-100 requires genuinely rock-solid pitch center throughout, including any exposed or unaccompanied moments (an a cappella opening or bridge with no instrumental cover to hide drift is the clearest test - if present and the pitch holds, that alone supports a top-band score). A score of 80-94 is correct for a vocal with solid overall pitch control but at least one audible, specific moment of real drift or strain (typically on a sustained high note or a fast, difficult run) - name the moment. A score of 60-79 applies when drift is noticeable at multiple points but the performance is still clearly landing on the intended notes overall, not genuinely off-key. Below 60 is reserved for audible, sustained pitch problems that a listener would notice without needing to be told - this is uncommon on professionally released tracks and should not be used as a default low score out of caution; only use it when the evidence genuinely supports it.

FIELD DEFINITION - dynamicDelivery: IMPORTANT - a real, precomputed vocal dynamics measurement will be provided above as 'Measured Vocal Dynamics Score' (0-100, based on genuine measured loudness variation specifically during sung/voiced passages - higher means real, natural dynamic push and pull; lower means a vocal that sits at a fairly constant volume throughout). If it says 'not available' (not enough clearly voiced material was detected to measure), rely on your own listening judgment as normal.
IMPORTANT CALIBRATION NOTE: this measurement only captures raw loudness variance - it cannot detect register shifts (chest voice to falsetto), phrasing/rhythmic variation, or emotional trajectory across sections, all of which are real forms of dynamic vocal expression that a professionally compressed pop/EDM/hip-hop vocal can deliver while staying at a deliberately consistent playback level. A low measured value is real evidence worth checking, not an automatic verdict.
GATE: if the measured value is low (below 55), before scoring below the 82-88 professional band, explicitly check: does the vocal show genuine register shifts, phrasing variation, or emotional escalation across sections despite the flat raw loudness (e.g. an intimate low verse building to a soaring falsetto or belted chorus)? If YES - name that specific register/phrasing evidence in the commentary and score at 82-88 or above, going to 89+ where that expressive range is genuinely striking rather than merely present; the low raw-loudness measurement does not override real, audible expressive variety. If NO - meaning the vocal is genuinely flat in register, phrasing, AND loudness with no describable expressive arc - score using the bands below.
RUBRIC ANCHOR: measured 80-100 -> score 85-100 (genuine, wide dynamic range, e.g. a whisper-to-belt vocal arc); measured 55-79 -> score 65-84 (real but moderate push and pull); measured 30-54 -> score 45-64 only if the gate above finds no genuine register/phrasing variety - otherwise score per the gate above; below 30 -> score below 45 only if the gate above finds no genuine register/phrasing variety - otherwise score per the gate above.

FIELD DEFINITION - vocalLayerFit - MANDATORY JUSTIFICATION STRUCTURE: before assigning a score, you must first explicitly determine whether this song actually contains audible backing vocals, harmonies, or vocal doubling/layering at all. If NO layered vocal elements are audible anywhere in the track, state this plainly in your commentary and set vocalLayerFit.applicable to FALSE with a 0 placeholder score, exactly as the ELEMENT-LEVEL ABSENCE rule above requires. Do NOT assign 100 or any other high score: there is nothing to judge the fit of, and an absence of layering is an absence of evidence, not a perfect result. Before concluding that layering is absent, re-check carefully - backing harmonies and doubling are common and often mixed subtly under the lead. If YES, layered vocals ARE present, your commentary MUST describe specifically how they interact with the lead (blend well / compete for space / timing misalignment / etc.), and your score should genuinely reflect the quality of that specific interaction, using the full 0-100 range as appropriate - do not default to a comfortable high number without describing the actual layering behavior you hear. RUBRIC ANCHOR for the layering-present case: a score of 90-100 requires genuinely tight, well-blended layering with clean timing and pitch alignment between parts, even in complex multi-part harmony - a listener would need to listen closely to pick the individual layers apart. A score of 70-89 applies when the layering is functional and generally blends but has at least one identifiable moment of loose timing, pitch mismatch, or a layer that sits slightly awkwardly against the lead. Below 70 is reserved for layering with a persistent, structural fit problem - audible timing drift, clashing pitch, or backing vocals that compete with rather than support the lead throughout most of their appearances.`;

async function performSubMetricsCall3(
  audioPart: any,
  parsedCritique: any,
  chromagramImagePart?: any,
  rhythmImagePart?: any,
  measuredGridCohesion?: number,
  measuredTransientPunch?: number,
  measuredMelodicStaging?: number,
  measuredInstrumentalWarmth?: number,
  chordProgressionSummary?: string,
  melodySummary?: string,
  measuredVocalDynamics?: number,
  auralisContext = formatAuralisNarrativeContext(null)
): Promise<any> {
  const contextSummary = `
INDEPENDENT STRUCTURE / PERFORMANCE / THEORY SCORING PASS.
Do NOT inherit or anchor to earlier AI-written genre, composition, vocal, lyrical, music-theory, artistic-analysis prose, or parent scores. Judge the actual audio directly and use only the measured/visual evidence below as support.

INDEPENDENT LOW-END ROLE AUDIT (ADDITIONAL EVIDENCE, NOT A QUALITY SCORE):
Return lowEndRoleAudit independently of any earlier low-end claims. Listen to the raw audio from scratch and identify whether TWO genuinely distinct low-frequency instruments/roles exist: a specifically identifiable kick/bass drum, timpani, low tom, or other NAMED drum/percussion source with separately audible attacks; and a distinct sustained bass/sub-bass instrument/foundation. Name the percussion instrument and give a concrete audible cue that separates its attacks from the pitched ensemble. A pitched orchestral ostinato, piano note attack, pizzicato bass, synth arpeggio, or generic low-frequency rhythmic transient is NOT a drum. Audio produced with sampled or synthesized orchestral instruments is NOT necessarily electronic/dance music. Do not infer drums simply because an onset image has periodic peaks: pitched attacks can produce the same peaks. If either role cannot be independently verified, set percussionType=PITCHED_ATTACK_ONLY or NOT_ESTABLISHED, percussionCertainty=AMBIGUOUS or NOT_ESTABLISHED, rolesIndependent=false and describe no imagined drum. If no actual drum is audible, leave percussionSourceName and percussionAudibleCue empty. This audit must not affect the music-theory, production, or quality-tier judgments in this pass.
- Measured Timeline Grid Cohesion Score: ${measuredGridCohesion !== undefined && measuredGridCohesion !== null ? measuredGridCohesion : 'not available'}
- Measured Transient Punch Score: ${measuredTransientPunch !== undefined && measuredTransientPunch !== null ? measuredTransientPunch : 'not available'}
- Measured Melodic Staging Score: ${measuredMelodicStaging !== undefined && measuredMelodicStaging !== null ? measuredMelodicStaging : 'not available'}
- Measured Instrumental Warmth Score: ${measuredInstrumentalWarmth !== undefined && measuredInstrumentalWarmth !== null ? measuredInstrumentalWarmth : 'not available'}
- Measured Vocal Dynamics Score: ${measuredVocalDynamics !== undefined && measuredVocalDynamics !== null ? measuredVocalDynamics : 'not available'}

CONSISTENCY REQUIREMENT: Your meaningClarity sub-score and commentary MUST be consistent with the parent Lyrical Impact's meaning classification shown above - if the parent was classified "Clear", do not describe the lyrics as abstract, dream-like, or oblique in your sub-commentary, and vice versa. Similarly, your chordDynamics score should be consistent with the Harmonic Intrigue score shown above (both describe overlapping harmonic content) - do not score chordDynamics dramatically higher than Harmonic Intrigue unless your commentary specifically identifies a distinct, real reason for the difference (e.g. Harmonic Intrigue addresses novelty/complexity while Chord Dynamics addresses functional/dynamic use of chords - these can differ, but only for a specific, stated reason, not by default).

FORM & STRUCTURE INDEPENDENCE: formAndStructure is NOT a proxy for harmonic complexity, chord count, genre modernity, or pop-song conformity. Score the effectiveness of the form itself. A harmonically simple piece can have excellent structure; a harmonically complex piece can have weak structure. Do not let chordDynamics or harmonicVariety mechanically pull formAndStructure up or down.

IF a chromagram image has been provided alongside the audio: this is a time-resolved visualization of pitch-class energy across the song's full duration (12 rows, one per pitch class C through B, x-axis is time). Use it as genuine supporting evidence when scoring musicTheorySubs specifically - look for visual patterns indicating key changes, modal color, unusual harmonic movement, or rhythmic/metric irregularities that might be easy to miss by ear alone. Cross-reference what you see in the image against what you hear before finalizing chordDynamics, harmonicVariety, and formAndStructure scores and commentary.

IF a rhythm onset image has been provided alongside the audio: this is an 800x300 canvas showing rhythmic attack energy (amber bars) plotted over the song's full duration, with thin gridlines marking expected beat positions at the detected tempo (brighter gridlines mark the first beat of each measure). Use it as supporting evidence when scoring formAndStructure - for example, to locate section boundaries, changes in density, repeated formal blocks, meter shifts, or irregular groupings. Metric complexity is descriptive evidence, NOT an automatic quality bonus. A steady grid can support an excellent form, and an irregular grid can support either excellent or poor form depending on how coherently the structure develops.

FORM-LABEL DISCIPLINE: derive the structural description from what is actually audible. If the piece is instrumental, thematic, episodic, through-composed, classical/cinematic, or otherwise not clearly verse/chorus based, describe sections neutrally (opening statement, contrasting section, development, reprise, climax, coda, etc.) rather than inventing pop labels. Use verse/chorus/pre-chorus/bridge terminology only when those functions are genuinely evident in the audio.

Detected Chord Vocabulary / Progression Support (AI-inferred supporting evidence; useful corroboration, NOT ground truth and never stronger than the audible/visual evidence): ${chordProgressionSummary || 'not available'}
Detected Melody/Pitch Support (computed dominant-pitch evidence): ${melodySummary || 'not available'}
IMPORTANT CAVEAT on the melody data above: this reflects the dominant monophonic pitch detected in the mix at each moment, which is usually but not always the lead vocal - during instrumental sections or dense arrangements it may reflect a lead instrument instead. Use it as genuine supporting evidence for the melody score, but do not treat it as confirmed, isolated vocal data.

Listen to the actual audio again and generate specific, evidence-based scores and commentary for all 16 sub-fields across these 5 categories, consistent with the above context but grounded in what you actually hear this time. Actively scan for genuine technical sophistication before defaulting to surface-level descriptions.`;

  const response = await generateContentWithRetry({
    model: "gemini-2.5-flash",
    contents: {
      parts: [
        audioPart,
        ...(chromagramImagePart ? [chromagramImagePart] : []),
        ...(rhythmImagePart ? [rhythmImagePart] : []),
        { text: (isA2PilotRequest() ? contextSummary : normalEvidenceContext(contextSummary)+calibrationSourceContext(parsedCritique)) + auralisContext },
      ],
    },
    config: {
      systemInstruction: isA2PilotRequest() ? SUBMETRIC_SYSTEM_PROMPT_3 : normalSubmetricPrompt(3),
      responseMimeType: "application/json",
      responseSchema: isA2PilotRequest() ? SUBMETRICS_SCHEMA_3 : normalEvidenceSchema(SUBMETRICS_SCHEMA_3),
      temperature: 0,
    },
  });

  const parsed = isA2PilotRequest() ? JSON.parse(response.text) : decodeCompactCalibrationResponse(response,SUBMETRICS_SCHEMA_3);
  return applyDeterministicHeadlineTierScoresCall3(parsed);
}

// Genre and subgenre are two independent enums in the response schema, so a structurally
// valid response can still pair a genre with a subgenre belonging to a DIFFERENT genre
// (e.g. Rock + "Triple A", which actually lives under Alternative). The prompt forbids it,
// but nothing enforced it. That matters beyond tidiness: downstream profile lookups are
// keyed on `genre|subgenre`, so a mismatched pair silently misses its profile and falls
// back to a generic one. Where the subgenre is valid for some other genre, we trust the
// subgenre (the more specific, more considered signal) and correct the parent genre to
// match. If the subgenre matches nothing at all, we leave both untouched rather than guess.
function validateGenrePair(parsedCritique: any): void {
  const vibe = parsedCritique?.vibe;
  if (!vibe?.genre || !vibe?.subgenre) return;
  const genre = String(vibe.genre).trim();
  const subgenre = String(vibe.subgenre).trim();

  const subsForGenre: string[] | undefined = (GENRE_MAP as Record<string, string[]>)[genre];
  if (subsForGenre && subsForGenre.includes(subgenre)) return; // already consistent

  const owner = Object.keys(GENRE_MAP as Record<string, string[]>).find(g =>
    (GENRE_MAP as Record<string, string[]>)[g].includes(subgenre)
  );
  if (owner) {
    console.warn(`[GenreValidation] "${genre}" / "${subgenre}" is an invalid pair; "${subgenre}" belongs to "${owner}". Correcting genre to "${owner}".`);
    vibe.genre = owner;
  } else {
    console.warn(`[GenreValidation] Subgenre "${subgenre}" does not belong to any genre in GENRE_MAP (genre reported as "${genre}"). Leaving both unchanged.`);
  }
}

// ---------------------------------------------------------------------------
// UNIVERSAL APPLICABILITY PROPAGATION
// One shared rule for every parent score in the system, so applicability never has
// to be patched metric-by-metric again:
//   - NO children applicable   -> the parent itself becomes NOT APPLICABLE
//   - SOME children applicable -> exclude the others and RENORMALIZE the weights
//   - ALL children applicable  -> ordinary weighted average
// A not-applicable field carries a 0 placeholder, and 0 is a number, so any naive
// average silently treats "this does not exist" as "this scored zero". That produced
// a real, visible defect: an instrumental track reported Songwriting Quality 59 from
// (89 + 89 + 0) / 3, understating it by 30 points. It also allowed a parent to keep
// its earlier unaided score when every child underneath it was N/A.
// ---------------------------------------------------------------------------
type ParentResult = { score: number | null; applicable: boolean };

function isApplicable(sub: any): boolean {
  return !(sub && sub.applicable === false);
}

// Computes a parent from (child, weight) pairs, honouring applicability throughout.
// Returns applicable:false when there is nothing real left to average.
function computeParent(pairs: Array<[any, number]>): ParentResult {
  const usable = pairs.filter(([sub]) => isApplicable(sub) && typeof sub?.score === "number");
  const anyChildPresent = pairs.some(([sub]) => sub && typeof sub?.score === "number");
  if (usable.length === 0) {
    // Every child that exists is N/A -> the parent is N/A too. If no children were
    // returned at all, we simply have no basis to recompute and leave the parent alone.
    return { score: null, applicable: !anyChildPresent };
  }
  const totalWeight = usable.reduce((s, [, w]) => s + w, 0);
  const weightedSum = usable.reduce((s, [sub, w]) => s + (sub.score as number) * w, 0);
  return { score: Math.round(weightedSum / totalWeight), applicable: true };
}

// Writes a computed parent onto the target object, including its applicability.
// When the parent is N/A it is marked applicable:false with a 0 placeholder rather
// than being left holding a stale score from the earlier unaided pass.
function applyParent(target: any, field: string, result: ParentResult): void {
  if (!target) return;
  if (!result.applicable) {
    target[field] = 0;
    target.applicable = false;
    return;
  }
  if (result.score !== null) target[field] = result.score;
}

function buildProductionFinishEvidence(values: {
  crestFactorDb?: number;
  integratedLufs?: number;
  subPct?: number;
  midPct?: number;
  airPct?: number;
}): any {
  const finite = (v: any): v is number => typeof v === "number" && Number.isFinite(v);
  const flags: string[] = [];
  const spectralFlags: string[] = [];

  // Audited against the frozen 17-song regression set (15 professional masters,
  // two independent controls). These are corroborating extreme-outlier checks,
  // not genre taste targets. LUFS has deliberately been removed as a standalone
  // global defect flag because its threshold contradicted the Classical target
  // corridor. The remaining crest and three spectral checks remain unchanged.
  if (finite(values.crestFactorDb) && values.crestFactorDb > 18.5) flags.push("very high crest factor");
  // Integrated LUFS is not a universal finish-defect signal. An otherwise
  // healthy Classical/Jazz master can legitimately sit below -14.2 LUFS.
  // Keep LUFS in the diagnostics, but use it only in genre-aware advisory
  // mastering checks, never as an independent extreme finish flag.
  if (finite(values.subPct) && values.subPct < 0.15) {
    flags.push("extremely low sub-band energy");
    spectralFlags.push("sub");
  }
  if (finite(values.midPct) && values.midPct > 32) {
    flags.push("extreme mid-band concentration");
    spectralFlags.push("mid");
  }
  if (finite(values.airPct) && values.airPct < 0.35) {
    flags.push("extremely low air-band energy");
    spectralFlags.push("air");
  }

  let ceiling: number | null = null;
  // A single unusual measurement is never enough to suppress a score. The ceiling only
  // activates when at least two independent spectral outliers occur together and the
  // total pattern contains three or more extreme signals.
  if (spectralFlags.length >= 2 && flags.length === 4) ceiling = 80;
  else if (spectralFlags.length >= 2 && flags.length === 3) ceiling = 84;

  const fmt = (v: number | undefined, digits = 2) => finite(v) ? v.toFixed(digits) : "N/A";
  const summary = ceiling !== null
    ? `Multi-signal production-finish outlier pattern detected: crest ${fmt(values.crestFactorDb, 1)} dB, loudness ${fmt(values.integratedLufs, 1)} LUFS, relative sub ${fmt(values.subPct)}%, mid ${fmt(values.midPct)}%, air ${fmt(values.airPct)}%. ${flags.length} independent extreme signals constrain production/mix scores to a maximum of ${ceiling}.`
    : `Production-finish cross-check: ${flags.length} extreme signal${flags.length === 1 ? "" : "s"} detected; no multi-signal score ceiling applied.`;

  return {
    ...values,
    source: "server",
    version: "production-grounding-v2",
    flags,
    flagCount: flags.length,
    spectralFlagCount: spectralFlags.length,
    ceiling,
    summary,
  };
}

function enforceClassicalInstrumentalSourceNeutrality(parsedCritique: any): void {
  const genre = String(parsedCritique?.vibe?.genre ?? "").trim();
  const subgenre = String(parsedCritique?.vibe?.subgenre ?? "").trim();
  const noVocals = parsedCritique?.performance?.vocalApplicable === false;
  const noLyrics = parsedCritique?.lyricalImpact?.applicable === false;
  const classicalInstrumental = genre === "Classical" && noVocals && noLyrics;
  if (!classicalInstrumental) return;

  const replacements: Array<[RegExp, string]> = [
    [/\bacoustic guitars?\b/gi, "foreground melodic layer"],
    [/\belectric guitars?\b/gi, "foreground melodic layer"],
    [/\bbass guitars?\b/gi, "low-frequency foundation"],
    [/\bguitars?\b/gi, "foreground melodic layer"],
    [/\bgrand pianos?\b/gi, "foreground melodic layer"],
    [/\bpianos?\b/gi, "foreground melodic layer"],
    [/\bkeyboards?\b/gi, "harmonic layer"],
    [/\bsynth(?:esizer)? pads?\b/gi, "background harmonic layer"],
    [/\bsynthesizers?\b/gi, "background harmonic layer"],
    [/\bsynths?\b/gi, "background harmonic layer"],
    [/\bpads?\b/gi, "background harmonic layer"],
    [/\bplucked melodic layers?\b/gi, "foreground melodic layer"],
    [/\bpitched melodic layers?\b/gi, "foreground melodic layer"],
    [/\bsustained harmonic layers?\b/gi, "background harmonic layer"],
    [/\bpitched harmonic layers?\b/gi, "harmonic layer"],
    [/\bfingerpicking\b/gi, "articulation"],
    [/\bfinger-picked\b/gi, "articulated"],
    [/\bfingerpicked\b/gi, "articulated"],
    [/\bpercussive elements?\b/gi, "transient rhythmic activity"],
    [/\bpercussive layer(?:s)?\b/gi, "transient rhythmic layer"],
    [/\bwell-programmed\b/gi, "well-controlled"],
    [/\bdrum kits?\b/gi, "transient rhythmic layer"],
    [/\bdrums?\b/gi, "transient rhythmic layer"],
    [/\bkicks?\b/gi, "low-frequency transient"],
    [/\bsnares?\b/gi, "midrange transient"],
    [/\bcymbals?\b/gi, "high-frequency transient"],
    [/\bviolins?\b/gi, "orchestral ensemble"],
    [/\bviolas?\b/gi, "orchestral ensemble"],
    [/\bcellos?\b/gi, "orchestral ensemble"],
    [/\bdouble bass(?:es)?\b/gi, "orchestral low-frequency foundation"],
    [/\bstrings?\b/gi, "orchestral ensemble"],
    [/\bbrass\b/gi, "orchestral ensemble"],
    [/\bwoodwinds?\b/gi, "orchestral ensemble"],
    [/\bflutes?\b/gi, "orchestral ensemble"],
    [/\bclarinets?\b/gi, "orchestral ensemble"],
    [/\boboes?\b/gi, "orchestral ensemble"],
    [/\bbassoons?\b/gi, "orchestral ensemble"],
    [/\bhorns?\b/gi, "orchestral ensemble"],
    [/\btrumpets?\b/gi, "orchestral ensemble"],
    [/\btrombones?\b/gi, "orchestral ensemble"],
    // Post-normalization cleanup: replacing an invented instrument name is not enough
    // if the sentence still makes an unsupported source-count claim ("solo guitar" ->
    // "solo foreground melodic layer"). Keep the result neutral about both identity and
    // number of sources unless the audio analysis genuinely established them.
    [/\b(?:solo|single) foreground melodic layer\b/gi, "rendered instrumental texture"],
    [/\bforeground melodic layer-centric\b/gi, "instrumental-texture-centered"],
    [/\bthe instrument's timbre\b/gi, "the rendered texture's timbral character"],
    [/\beach note and strum\b/gi, "individual attacks and sustained tones"],
    [/\bnotes? and strums?\b/gi, "attacks and sustained tones"],
    // Do not leave a false electronic-genre label embedded in otherwise
    // source-neutral prose on an established Classical instrumental.
    [/\bmodern electronic aesthetic\b/gi, "modern instrumental aesthetic"],
    [/\bcontemporary electronic aesthetic\b/gi, "contemporary instrumental aesthetic"],
    [/\belectronic aesthetic\b/gi, "instrumental aesthetic"],
    [/\belectronic genres?\b/gi, "instrumental context"],
    [/\belectronic (?:production|style)\b/gi, "instrumental presentation"],
    [/\belectronic (?:music|track)\b/gi, "instrumental piece"],
    // A sampled/rendered orchestral performance is not evidence of electronic
    // composition. Remove these unsupported stock phrases while preserving
    // genuinely observable properties (arpeggios, timbral contrast, dynamics).
    [/\bsynthesized orchestral\s*\/\s*electronic elements?\b/gi, "rendered orchestral textures"],
    [/\bambient nature of the electronic textures\b/gi, "ambient character of the instrumental textures"],
    [/\bblend of electronic and cinematic textures\b/gi, "blend of instrumental and cinematic textures"],
    // Further exact unsupported formulations found in the October 11
    // independent Classical control. Neutralize *source identity*, not
    // audible arpeggiation, depth, width, warmth, or other observed behavior.
    [/\bsynthesized elements?\b/gi, "rendered instrumental textures"],
    [/\belectronic character\b/gi, "timbral character"],
    [/\belectronic textures?\b/gi, "instrumental textures"],
    [/\belectronic (?:elements?|layers?|instrumentation)\b/gi, "instrumental textures"],
    // Source-neutral nouns introduced by the original normalizer are singular;
    // handle obvious plural agreements instead of emitting broken sentences.
    [/\bbackground harmonic layer are\b/gi, "background harmonic textures are"],
    [/\bbackground harmonic layer, which appear\b/gi, "background harmonic textures, which appear"],
    [/\bforeground melodic layer-led\b/gi, "melody-led"],
  ];

  const neutralize = (text: string): string => {
    let out = text;
    for (const [pattern, replacement] of replacements) out = out.replace(pattern, replacement);
    return out;
  };

  const walk = (value: any): any => {
    if (typeof value === "string") return neutralize(value);
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === "object") {
      for (const key of Object.keys(value)) {
        // Preserve raw Gemini evidence verbatim in the internal A2 audit trail.
        // Other report prose still receives the existing source-safety normalizers.
        if (key !== "a2ScoringProvenance") value[key] = walk(value[key]);
      }
    }
    return value;
  };

  walk(parsedCritique);

  if (parsedCritique?.performance?.instrumentationCritique) {
    parsedCritique.performance.instrumentationCritique =
      `Source-neutral orchestral assessment: ${parsedCritique.performance.instrumentationCritique}`;
  }

  if (parsedCritique?.vibe) {
    parsedCritique.vibe.genre = genre;
    parsedCritique.vibe.subgenre = subgenre;
  }
}

// Titles such as "02 BR" and "03 GP" are deliberate blind-test labels, not
// authoritative song titles. Treat them like a missing title for SEO only.
function hasUsableProvidedTitle(title: any): boolean {
  if (typeof title !== "string") return false;
  const value = title.trim().replace(/\.(?:mp3|wav|flac|m4a)$/i, "");
  if (!value) return false;
  return !/^(?:[0-9]{1,3}[\s_.-]+[a-z]{1,4}|[0-9]{1,3})$/i.test(value);
}

// Neither the Call 1 listening pass nor an anonymous filename can establish
// public search rank. Also catch a self-contradiction observed in the Queen
// control: two independent listening passes reported piano/guitar/drums while
// a third described an entirely a cappella "recreation" of a famous work.
// This is narrative hygiene, NOT a silent score recalibration.
function enforceBlindReportIntegrity(critique: any, suppliedTitle: any): void {
  const titleAvailable = usesEvidenceCalibration(critique)?typeof suppliedTitle==="string"&&!!suppliedTitle.trim():hasUsableProvidedTitle(suppliedTitle);
  const call1 = critique?.subMetricsCall1;
  const noTitleNote =
    "Not applicable: no verified song title was supplied. Blind audio analysis cannot infer search ranking or popularity.";
  if (call1) {
    for (const key of ["seoUniqueness", "seoDiscoverability"]) {
      const metric = call1[key];
      if (metric) {
        metric.applicable = false;
        metric.score = 0;
        metric.commentary = titleAvailable
          ? "Not assessed by the independent audio pass, which did not receive a title."
          : noTitleNote;
      }
    }
  }
  if (critique?.titleSearchability) {
    if (!titleAvailable) {
      critique.titleSearchability.score = 0;
      critique.titleSearchability.applicable = false;
      critique.titleSearchability.uniquenessLevel = "Not assessed";
      critique.titleSearchability.feedback = noTitleNote;
    } else {
      critique.titleSearchability.applicable = true;
      const feedback = String(critique.titleSearchability.feedback || "");
      critique.titleSearchability.feedback =
        feedback + " This is an unverified title-text heuristic, not a live search-engine or streaming rank.";
    }
  }

  // Protect anonymous submissions only. Explicitly supplied artist/title
  // metadata has a different provenance and can be discussed by the user.
  if (titleAvailable) return;

  const sourceText = (metrics: any[]): string =>
    metrics.map(x => String(x?.commentary || "")).join(" ").toLowerCase();
  const c1Text = sourceText([
    call1?.aestheticDesign, call1?.paletteCohesion,
    call1?.spaceAndDensity, call1?.stereoWidth
  ]);
  const c3 = critique?.subMetricsCall3?.instrumentalStagingSubs;
  const c3Text = sourceText([
    c3?.timelineGridCohesion, c3?.transientPunch,
    c3?.melodicStaging, c3?.instrumentalWarmth
  ]);
  const instrumentFamilies = /\b(?:piano|guitars?|drums?|bass guitar)\b/i;
  const corroboratedInstruments =
    instrumentFamilies.test(c1Text) && instrumentFamilies.test(c3Text);

  const neutralize = (message: string): string => {
    let text = message
      .replace(/\b(?:one of the most famous|globally recognized|universally recognizable|frequently streamed worldwide)\b/gi, "distinctive")
      .replace(/\b(?:iconic status|worldwide fame|global popularity)\b/gi, "distinctive musical character")
      .replace(/\bclassic rock covers\b/gi, "theatrical rock")
      .replace(/\bthe original's\b/gi, "the arrangement's")
      .replace(/\bthe original composition\b/gi, "the composition")
      .replace(/\bfaithfully (?:recreates|reproduces) the original\b/gi, "develops the audible arrangement");
    if (corroboratedInstruments) {
      text = text
        .replace(/\ban a cappella (?:arrangement|recreation|rendition|version|cover)(?: of [\"“][^\"”]+[\"”])?/gi, "a vocal-rich arrangement")
        .replace(/\ba cappella (?:arrangement|recreation|rendition|version|cover) of [\"“][^\"”]+[\"”]/gi, "vocal-rich arrangement")
        .replace(/\ba cappella (?:recreation|rendition|version|cover)\b/gi, "vocal-rich arrangement")
        .replace(/\bentirely vocal palette\b/gi, "layered vocal palette")
        .replace(/\bwhile not a traditional instrumental mix\b/gi, "despite its emphasis on vocals");
    }
    return text;
  };

  const walk = (value: any): any => {
    if (typeof value === "string") return neutralize(value);
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === "object") {
      for (const key of Object.keys(value)) {
        // Preserve raw Gemini evidence verbatim in the internal A2 audit trail.
        // Other report prose still receives the existing source-safety normalizers.
        if (key !== "a2ScoringProvenance") value[key] = walk(value[key]);
      }
    }
    return value;
  };
  for (const key of ["vibe", "performance", "mixQuality", "arrangement",
    "lyricalImpact", "musicTheory", "subMetricsCall1", "subMetricsCall2", "subMetricsCall3"]) {
    // Preserve genre classifications and metric values; only sanitize prose.
    const field = critique?.[key];
    if (field) walk(field);
  }
}

// The source-identity audit is strict about *observable percussion* rather
// than acoustic energy alone. Do not accept generic descriptions of "transients"
// or "pulse" as a positive instrument identification. Each model pass is scored
// independently; these checks only establish whether a low-end role exists.
function hasSpecificLowPercussionEvidence(kind: any, nameValue: any, cueValue: any): boolean {
  const name = String(nameValue || "").trim();
  const cue = String(cueValue || "").trim();
  if (!name || !cue || cue.length < 12) return false;
  if (/(?:transient(?:-like)?|pulse|ostinato|attack-like|percussive[- ](?:sounding|element)|rhythmic (?:element|layer)|low[- ]frequency (?:element|energy|sound|activity))/i.test(name)) return false;
  if (/^(?:unknown|none|n\/?a|not established|undetermined|percussion|drums?|other)$/i.test(name)) return false;
  if (/^(?:unknown|none|n\/?a|not (?:clear|established|audible)|unverified)$/i.test(cue)) return false;
  const recognized = kind === "KICK_DRUM"
    ? /\b(kick|bass drum)\b/i.test(name)
    : kind === "BASS_DRUM"
      ? /\b(bass drum|concert bass drum|gran cassa)\b/i.test(name)
      : kind === "TIMPANI_OR_LOW_TOM"
        ? /\b(timpani|tympani|kettledrum|kettle drum|low tom|floor tom)\b/i.test(name)
        : kind === "OTHER_NAMED_LOW_PERCUSSION";
  return recognized;
}

function reconcileParentScores(parsedCritique: any): void {
  const appScore = (sub: any): number | undefined =>
    isApplicable(sub) ? sub?.score : undefined;

  const weightedAvg = (pairs: Array<[number | undefined, number]>): number | null => {
    const validPairs = pairs.filter(([score]) => typeof score === "number");
    if (validPairs.length === 0) return null;
    const totalWeight = validPairs.reduce((sum, [, w]) => sum + w, 0);
    const weightedSum = validPairs.reduce((sum, [score, w]) => sum + (score as number) * w, 0);
    return Math.round(weightedSum / totalWeight);
  };

  const c1Ready = (parsedCritique.subMetricsCall1 && !parsedCritique.subMetricsCall1Failed) ? parsedCritique.subMetricsCall1 : null;
  const c2Ready = (parsedCritique.subMetricsCall2 && !parsedCritique.subMetricsCall2Failed) ? parsedCritique.subMetricsCall2 : null;
  const c3Ready = (parsedCritique.subMetricsCall3 && !parsedCritique.subMetricsCall3Failed) ? parsedCritique.subMetricsCall3 : null;

  const finishEvidence = parsedCritique?.productionFinishEvidence;
  const originalFinishCeiling =
    typeof finishEvidence?.ceiling === "number" && Number.isFinite(finishEvidence.ceiling)
      ? finishEvidence.ceiling
      : null;
  const finishCeiling = inactiveV2Ceiling(parsedCritique,"serverProductionFinishCeiling",originalFinishCeiling);
  if(usesEvidenceCalibration(parsedCritique)&&finishEvidence){
    finishEvidence.ceiling=null;
    if(originalFinishCeiling!==null)finishEvidence.summary="Production-finish outlier flags retained as diagnostics only; hypothetical ceiling "+originalFinishCeiling+". No defect-specific score penalty established.";
  }

  if (c1Ready && finishCeiling !== null) {
    const spaceDensityCeiling = Math.min(88, finishCeiling + 4);
    const paletteCohesionCeiling = Math.min(88, finishCeiling + 8);

    if (c1Ready.aestheticDesign && typeof c1Ready.aestheticDesign.score === "number" && c1Ready.aestheticDesign.score > finishCeiling) {
      c1Ready.aestheticDesign.score = finishCeiling;
      recordCalibrationCap(parsedCritique,"subMetricsCall1.aestheticDesign","SERVER_FINISH","PRODUCTION_FINISH_MULTI_SIGNAL_CEILING",finishCeiling);
      c1Ready.aestheticDesign.commentary = (parsedCritique.calibrationAudit ? (c1Ready.aestheticDesign.commentary ?? "") + "\n" : "") +
        `The creative direction may still be coherent, but the delivered audio shows a multi-signal production-finish outlier pattern that materially limits how fully that design is realized in the master. ${finishEvidence.summary}`;
    }
    if (c1Ready.spaceAndDensity && typeof c1Ready.spaceAndDensity.score === "number" && c1Ready.spaceAndDensity.score > spaceDensityCeiling) {
      c1Ready.spaceAndDensity.score = spaceDensityCeiling;
      recordCalibrationCap(parsedCritique,"subMetricsCall1.spaceAndDensity","SERVER_FINISH","PRODUCTION_FINISH_MULTI_SIGNAL_CEILING",spaceDensityCeiling);
      c1Ready.spaceAndDensity.commentary = (parsedCritique.calibrationAudit ? (c1Ready.spaceAndDensity.commentary ?? "") + "\n" : "") +
        `The arrangement may retain usable separation, but the delivered spectrum is too uneven to support a 90+ space-and-density result. Extreme finish outliers indicate that apparent openness is not translating as balanced, reference-level spectral occupancy. ${finishEvidence.summary}`;
      const trace = c1Ready.a2ScoringProvenance?.spaceAndDensity;
      if (trace) {
        trace.serverCap = spaceDensityCeiling;
        trace.serverCapReason = "PRODUCTION_FINISH_MULTI_SIGNAL_CEILING";
      }
    }
    if (c1Ready.paletteCohesion && typeof c1Ready.paletteCohesion.score === "number" && c1Ready.paletteCohesion.score > paletteCohesionCeiling) {
      c1Ready.paletteCohesion.score = paletteCohesionCeiling;
      recordCalibrationCap(parsedCritique,"subMetricsCall1.paletteCohesion","SERVER_FINISH","PRODUCTION_FINISH_MULTI_SIGNAL_CEILING",paletteCohesionCeiling);
      c1Ready.paletteCohesion.commentary = (parsedCritique.calibrationAudit ? (c1Ready.paletteCohesion.commentary ?? "") + "\n" : "") +
        `A consistent timbral character can still be present, but consistency alone is not proof of exceptional palette craft. The severe production-finish outlier pattern prevents a top-band cohesion score for the delivered master. ${finishEvidence.summary}`;
    }
    if (c1Ready.spectralMatch && typeof c1Ready.spectralMatch.score === "number" && c1Ready.spectralMatch.score > finishCeiling) {
      c1Ready.spectralMatch.score = finishCeiling;
      recordCalibrationCap(parsedCritique,"subMetricsCall1.spectralMatch","SERVER_FINISH","PRODUCTION_FINISH_MULTI_SIGNAL_CEILING",finishCeiling);
      c1Ready.spectralMatch.commentary = (parsedCritique.calibrationAudit ? (c1Ready.spectralMatch.commentary ?? "") + "\n" : "") +
        `The spectrum contains multiple independent extreme outliers relative to the calibrated commercial-master corridor, so a top-tier spectral-match score is not supported. ${finishEvidence.summary}`;
    }
  }

  // Freeze Spectral Match after server finish reconciliation, before any browser caps.
  captureA2ServerSpectralScore(parsedCritique, finishCeiling);

  if (c2Ready?.artisticAnalysis) {
    // Artistic Alignment now uses its own metric-specific calibration in the analysis
    // prompt. Do not post-process it with a cap based on other high-scoring metrics:
    // those metrics can be technically excellent while the artistic identity remains
    // ordinary, and using them as a gate simply reproduces score compression indirectly.
    const artisticAlignmentScore = weightedAvg([
      [c2Ready.artisticAnalysis.artisticAlignment?.score, 30],
      [c2Ready.artisticAnalysis.harmonicIntrigue?.score, 30],
      [c2Ready.artisticAnalysis.atmosphericDepth?.score, 20],
      [c2Ready.artisticAnalysis.paletteSynergy?.score, 20],
    ]);
    if (artisticAlignmentScore !== null) {
      parsedCritique.subMetricsCall2.artisticAnalysis.score = artisticAlignmentScore;
    }
  }

  if (c2Ready?.melodicHooks) {
    const melodicHooksResult = computeParent([
      [c2Ready.melodicHooks.intervalMemory, 50],
      [c2Ready.melodicHooks.syllabicPlacement, 50],
    ]);
    applyParent(parsedCritique.subMetricsCall2.melodicHooks, "score", melodicHooksResult);
  }

  if (c2Ready?.acousticTension) {
    const acousticTensionScore = weightedAvg([
      [c2Ready.acousticTension.dynamicModulation?.score, 50],
      [c2Ready.acousticTension.climaxTrajectory?.score, 50],
    ]);
    if (acousticTensionScore !== null) {
      parsedCritique.subMetricsCall2.acousticTension.score = acousticTensionScore;
    }
  }

  if (c2Ready?.songwritingDensity) {
    // Both children are lyric-dependent. On an instrumental both are N/A, so this parent
    // must itself become N/A - it was reporting 0, which then got averaged into the
    // Songwriting Quality composite as though it were a real score of zero.
    const songwritingDensityResult = computeParent([
      [c2Ready.songwritingDensity.vocalPocketing, 50],
      [c2Ready.songwritingDensity.poeticBrevity, 50],
    ]);
    applyParent(parsedCritique.subMetricsCall2.songwritingDensity, "score", songwritingDensityResult);
  }

  // Engagement Power (formerly MIX/MASTER INTEGRITY) - now combines Call 1 and Call 3 data
  const engagementPower = weightedAvg([
    [c3Ready?.compositionFlowSubs?.hookPlacement?.score, 60],
    [c1Ready?.dynamicVariety?.score, 20],
    [c1Ready?.spectralMatch?.score, 10],
    [c3Ready?.compositionFlowSubs?.sectionalContrast?.score, 10],
  ]);
  if (engagementPower !== null && parsedCritique.scores) {
    parsedCritique.scores.commercialReadiness = engagementPower;
  }

  if (c1Ready) {
    const vocalSubs = c3Ready?.vocalTrackingSubs
      ? [
          c3Ready.vocalTrackingSubs.pitchAccuracy,
          c3Ready.vocalTrackingSubs.dynamicDelivery,
          c3Ready.vocalTrackingSubs.vocalLayerFit,
        ].filter(Boolean)
      : [];
    const call3ConfirmsNoVocals =
      vocalSubs.length > 0 && vocalSubs.every((sub: any) => sub?.applicable === false);
    const trackIsInstrumental =
      parsedCritique?.performance?.vocalApplicable === false || call3ConfirmsNoVocals;

    if (c1Ready.sibilanceShaving) {
      if (trackIsInstrumental) {
        c1Ready.sibilanceShaving.score = 0;
        c1Ready.sibilanceShaving.applicable = false;
        c1Ready.sibilanceShaving.commentary =
          "Not applicable: no vocal or spoken sibilant source is present, so vocal sibilance control cannot be evaluated.";
      } else {
        // Applicability is a track-level fact, not a second independent model judgment.
        // Once the analysis establishes that vocals are present, Sibilance Shaving is
        // applicable; only the quality tier remains an AI listening judgment.
        c1Ready.sibilanceShaving.applicable = true;
      }
    }

    // Low-End Division requires two genuinely independent roles. Do not trust an
    // optimistic score when the same analysis admits one role is absent: the explicit
    // role-presence fields determine applicability and the 0 placeholder is excluded
    // from Mix Balance by appScore below.
    if (c1Ready.lowEndDivision) {
      const lowEnd = c1Ready.lowEndDivision;
      // The earlier broad LOW_PERCUSSION label accepted an unverified rhythmic
      // transient as an actual drum. Require named source evidence, clear
      // percussion audibility and two independent low-frequency roles.
      const percussionPresent =
        lowEnd.kickLikePercussionRolePresent === true &&
        lowEnd.lowTransientCertainty === "CLEAR" &&
        lowEnd.lowEndRolesIndependent === true &&
        hasSpecificLowPercussionEvidence(lowEnd.lowTransientSourceType, lowEnd.lowTransientSourceName, lowEnd.lowTransientAudibleCue);
      const bassPresent =
        lowEnd.sustainedBassRolePresent === true &&
        lowEnd.lowEndRolesIndependent === true &&
        ["DEDICATED_BASS_INSTRUMENT", "DEDICATED_SYNTH_OR_SUB", "INDEPENDENT_ORCHESTRAL_BASS"].includes(lowEnd.bassFoundationSourceType);

      // Cross-check against the EXISTING independent structure/performance call.
      // DSP band correlation, overall transient punch and onset bars do not
      // establish instrument identity, so none is used as a fake drum detector.
      // A mismatch or missing second audit means the role is not established;
      // it does NOT mean the track has bad low-frequency mixing.
      const audit = c3Ready?.lowEndRoleAudit;
      const corroborated =
        !!audit &&
        audit.percussionCertainty === "CLEAR" &&
        audit.rolesIndependent === true &&
        audit.percussionType === lowEnd.lowTransientSourceType &&
        audit.bassFoundationType === lowEnd.bassFoundationSourceType &&
        hasSpecificLowPercussionEvidence(audit.percussionType, audit.percussionSourceName, audit.percussionAudibleCue);
      // Evidence-only diagnostic mirror; NOT consulted by the applicability gate.
      const gateDiagnostics = describeLowEndGateFactors(lowEnd, audit, hasSpecificLowPercussionEvidence);
      lowEnd.sourceVerification = {
        gateFactors: gateDiagnostics.factors,
        specificRejectionReasons: gateDiagnostics.failedChecks,
        firstPassPercussionName: lowEnd.lowTransientSourceName ?? null,
        secondPassPercussionName: audit?.percussionSourceName ?? null,
        firstPassPercussionCertainty: lowEnd.lowTransientCertainty ?? null,
        secondPassPercussionCertainty: audit?.percussionCertainty ?? null,
        firstPassRolesIndependent: lowEnd.lowEndRolesIndependent ?? null,
        secondPassRolesIndependent: audit?.rolesIndependent ?? null,
        firstPassPercussionType: lowEnd.lowTransientSourceType,
        secondPassPercussionType: audit?.percussionType ?? "NO_AUDIT",
        firstPassBassType: lowEnd.bassFoundationSourceType,
        secondPassBassType: audit?.bassFoundationType ?? "NO_AUDIT",
        corroborated: corroborated,
        // Preserve the original listening-pass evidence even if the gate makes
        // the score N/A. This is diagnostics only: do not infer a missing role
        // from the absence of corroboration.
        firstPassCommentary: String(lowEnd.commentary || ""),
        firstPassPercussionEvidence: String(lowEnd.lowTransientAudibleCue || ""),
        secondPassPercussionEvidence: String(audit?.percussionAudibleCue || ""),
        rejectionReasons: [
          !percussionPresent ? "FIRST_PASS_PERCUSSION_UNVERIFIED" : null,
          !bassPresent ? "FIRST_PASS_BASS_UNVERIFIED" : null,
          !audit ? "SECOND_PASS_UNAVAILABLE" : !corroborated ? "LISTENING_PASSES_DISAGREE" : null,
        ].filter(Boolean),
      };
      if (!percussionPresent || !bassPresent || !corroborated) {
        lowEnd.score = 0;
        lowEnd.applicable = false;
        const missing = [
          !percussionPresent ? "an identifiable low-percussion instrument" : null,
          !bassPresent ? "an independent sustained bass/sub-bass instrument" : null,
          !corroborated ? "agreement between independent listening passes" : null,
        ].filter(Boolean).join(", ");
        lowEnd.commentary =
          `Not applicable: the analysis does not establish ${missing}. A low-frequency pulse, pitched attack or unsupported percussion claim cannot prove that two separately audible low-end roles are present.`;
      } else {
        lowEnd.applicable = true;
      }
    }

    // Vocal sibilance must not be scored on an instrumental with no vocal source.
    if (
      parsedCritique.performance?.vocalApplicable === false &&
      parsedCritique.lyricalImpact?.applicable === false &&
      c1Ready.sibilanceShaving
    ) {
      c1Ready.sibilanceShaving.applicable = false;
      c1Ready.sibilanceShaving.score = 0;
      c1Ready.sibilanceShaving.commentary =
        "Not applicable: this instrumental has no established vocal or spoken consonants.";
    }

    // Evidence snapshot mirrors the exact server aggregation before it rounds/caps.
    captureA2ServerProductionInputs(parsedCritique);
    const production = weightedAvg([
      [c1Ready.aestheticDesign?.score, 40],
      [c1Ready.spaceAndDensity?.score, 35],
      [c1Ready.paletteCohesion?.score, 25],
    ]);
    if (production !== null && parsedCritique.scores) {
      // Preserve the actual weighted evidence (Aesthetic 40%, Space 35%, Palette 25%).
      // The former majority-above-89 gate collapsed legitimate distinctions: e.g.,
      // one exceptional 40%-weight child could make the weighted result 90 yet the
      // gate silently replaced it with 88. The weighted average already limits how
      // much a single standout can move the parent; do not impose a second ceiling.
      // Objective multi-signal production-finish ceilings remain authoritative.
      parsedCritique.scores.overallProduction =
        finishCeiling !== null ? Math.min(production, finishCeiling) : production;
      const trace = c1Ready.a2ScoringProvenance?.spaceAndDensity;
      if (trace) trace.serverProductionParentScore = parsedCritique.scores.overallProduction;
    }

    // Sibilance Shaving and Low-End Division can both be genuinely N/A. Their 0
    // placeholders must be excluded and the remaining weights renormalized rather than
    // silently treating absence as either failure or perfect execution.
    // Mud Prevention remains measurable/reportable but is not a beta score.
    // Keep the other four weights and their independent applicability rules.
    markMudPreventionDiagnosticOnly(parsedCritique);
    captureA2ServerMixInputs(parsedCritique);
    const mixBalance = computeMixBalanceScore(c1Ready, true);
    if (mixBalance !== null && parsedCritique.mixQuality) {
      parsedCritique.mixQuality.score =
        finishCeiling !== null ? Math.min(mixBalance, finishCeiling) : mixBalance;
      if (finishCeiling !== null) {
        parsedCritique.mixQuality.dominanceIssues = (parsedCritique.calibrationAudit ? (parsedCritique.mixQuality.dominanceIssues ?? "") + "\n" : "") +
          `Objective production-finish cross-check limits the final Mix Balance rating despite otherwise usable local balance judgments. ${finishEvidence.summary}`;
      }
    }

    // Call 1 is intentionally blind to the title. Its purported SEO scores
    // are audio-recognition guesses, not a title-searchability measurement.
    // Never overwrite the parent with this unauthenticated information.
    // Title applicability is reconciled after all the music scores are set.
  }

  if (parsedCritique.subMetricsCall3 && !parsedCritique.subMetricsCall3Failed) {
    const c3 = parsedCritique.subMetricsCall3;

    const flow = weightedAvg([
      [c3.compositionFlowSubs?.structuralBuild?.score, 25],
      [c3.compositionFlowSubs?.melodicTension?.score, 25],
      [c3.compositionFlowSubs?.hookPlacement?.score, 25],
      [c3.compositionFlowSubs?.sectionalContrast?.score, 25],
    ]);
    if (flow !== null && parsedCritique.arrangement) {
      parsedCritique.arrangement.flowScore = flow;
    }

    // Routed through the universal mechanism: if every vocal sub-metric is N/A (a genuine
    // instrumental), the parent vocalScore becomes N/A too rather than keeping the score
    // the earlier unaided pass guessed. Previously this parent reported 82 while all three
    // of its children were N/A.
    const vocals = c3.vocalTrackingSubs;
    // A solo vocal is not a perfect vocal-layer mix. Exclude unperformed layering
    // and renormalize the vocal parent over the remaining applicable children.
    if (vocals?.vocalLayerFit) {
      // Keep the raw listening decision and rationale for false-N/A review.
      // No second independent layer-presence check exists yet; this does not
      // assert that the absence decision is correct.
      vocals.vocalLayerFit.sourceVerification = {
        rawLayerPresence: vocals.vocalLayerFit.backingVocalLayersPresent,
        rawApplicable: vocals.vocalLayerFit.applicable,
        rawCommentary: String(vocals.vocalLayerFit.commentary || ""),
        forcedNotApplicable: vocals.vocalLayerFit.backingVocalLayersPresent === false,
        decisionSource: "CALL3_SINGLE_LISTEN",
      };
    }
    if (vocals?.vocalLayerFit && vocals.vocalLayerFit.backingVocalLayersPresent === false) {
      vocals.vocalLayerFit.applicable = false;
      vocals.vocalLayerFit.score = 0;
      vocals.vocalLayerFit.commentary =
        "Not applicable: no distinct backing, doubled or harmony vocal layer is audibly established.";
    }
    if (
      parsedCritique.performance?.vocalApplicable === false &&
      parsedCritique.lyricalImpact?.applicable === false && vocals
    ) {
      for (const key of ["pitchAccuracy", "dynamicDelivery", "vocalLayerFit"]) {
        if (vocals[key]) {
          vocals[key].applicable = false;
          vocals[key].score = 0;
          vocals[key].commentary = "Not applicable: no vocal performance is established.";
        }
      }
    }
    const vocal = computeParent([
      [c3.vocalTrackingSubs?.pitchAccuracy, 40],
      [c3.vocalTrackingSubs?.dynamicDelivery, 35],
      [c3.vocalTrackingSubs?.vocalLayerFit, 25],
    ]);
    if (parsedCritique.performance) {
      if (!vocal.applicable) {
        parsedCritique.performance.vocalScore = 0;
        parsedCritique.performance.vocalApplicable = false;
      } else if (vocal.score !== null) {
        parsedCritique.performance.vocalScore = vocal.score;
      }
    }

    // All four instrumentalStagingSubs contribute at 25% each, matching the weights the
    // UI actually displays to the user. melodicStaging (shown as "Stereo Instrument
    // Staging") was previously computed, displayed and labelled 25% but contributed 0%
    // to this parent score - the app was showing a weight it did not honour.
    const instrumental = weightedAvg([
      [c3.instrumentalStagingSubs?.timelineGridCohesion?.score, 25],
      [c3.instrumentalStagingSubs?.transientPunch?.score, 25],
      [c3.instrumentalStagingSubs?.melodicStaging?.score, 25],
      [c3.instrumentalStagingSubs?.instrumentalWarmth?.score, 25],
    ]);
    if (instrumental !== null && parsedCritique.performance) {
      parsedCritique.performance.instrumentalScore = instrumental;
    }

    // Same universal treatment: both children N/A (no lyrics) -> the parent is N/A,
    // not a stale 82 inherited from the first pass.
    const lyrical = computeParent([
      [c3.lyricalImpactSubs?.meaningClarity, 50],
      [c3.lyricalImpactSubs?.clicheAvoidance, 50],
    ]);
    applyParent(parsedCritique.lyricalImpact, "score", lyrical);

    const theory = weightedAvg([
      [c3.musicTheorySubs?.chordDynamics?.score, 40],
      [c3.musicTheorySubs?.harmonicVariety?.score, 30],
      [c3.musicTheorySubs?.formAndStructure?.score, 30],
    ]);
    if (theory !== null && parsedCritique.musicTheory) {
      parsedCritique.musicTheory.score = theory;
    }
  }
}

// Spotify API Helpers
async function getSpotifyToken(): Promise<string | null> {
  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  try {
    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    const response = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
    });

    if (!response.ok) {
      console.error("Spotify Auth token request failed:", response.statusText);
      return null;
    }
    const data = (await response.json()) as { access_token?: string };
    return data.access_token || null;
  } catch (err) {
    console.error("Error fetching Spotify token:", err);
    return null;
  }
}

function extractTrackOrAlbumId(spotifyUrl: string): { type: "track" | "album"; id: string } | null {
  const trackMatch = spotifyUrl.match(/open\.spotify\.com\/track\/([a-zA-Z0-9]+)/);
  if (trackMatch) return { type: "track", id: trackMatch[1] };
  
  const albumMatch = spotifyUrl.match(/open\.spotify\.com\/album\/([a-zA-Z0-9]+)/);
  if (albumMatch) return { type: "album", id: albumMatch[1] };

  return null;
}

function extractTrackId(spotifyUrl: string): string | null {
  const res = extractTrackOrAlbumId(spotifyUrl);
  return res ? res.id : null;
}

async function getSpotifyTrackMetadata(trackId: string, token: string) {
  try {
    const response = await fetch(`https://api.spotify.com/v1/tracks/${trackId}`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (!response.ok) return null;
    return await response.json();
  } catch (err) {
    console.error("Error fetching track metadata:", err);
    return null;
  }
}

// REST Endpoints

// Helper function to perform critique analysis with optimized temperature and optional 3x averaging pass
interface AverageableCritique {
  vibe?: { genre?: string; subgenre?: string; aesthetic?: string; commercialViability?: string };
  mixQuality?: { score?: number; stereoField?: string; frequencyBalance?: { lowEnd?: string; midrange?: string; highEnd?: string }; dominanceIssues?: string };
  performance?: { vocalScore?: number; vocalsCritique?: string; instrumentalScore?: number; instrumentationCritique?: string };
  arrangement?: { flowScore?: number; transitionsAndArc?: string };
  lyricalImpact?: { score?: number; meaningClarity?: string; feedback?: string };
  musicTheory?: { score?: number; chordStructures?: string; feedback?: string };
  titleSearchability?: { score?: number; uniquenessLevel?: string; feedback?: string };
  scores?: { overallProduction?: number; commercialReadiness?: number };
  actionItems?: Array<{ title: string; recommendation: string; technicalGuide: string; technicalGuideBullets?: string[] }>;
  [key: string]: any;
}

// Gemini errors that cannot be repaired by waiting. A 402 must stop the
// whole song's analysis immediately, including optional sub-metric calls.
function geminiErrorStatus(err: any): number | null {
  const direct = Number(err?.status ?? err?.code ?? err?.error?.code);
  if (Number.isInteger(direct) && direct >= 400 && direct <= 599) return direct;
  const message = String(err?.message || err || "");
  const match = message.match(/(?:["']?code["']?\s*:\s*|\bHTTP\s*)(4\d\d|5\d\d)\b/i);
  return match ? Number(match[1]) : null;
}

function isGeminiPrepayExhausted(err: any): boolean {
  const msg = String(err?.message || err || "").toLowerCase();
  return geminiErrorStatus(err) === 402 ||
    /prepayment credits? (?:are |have been )?depleted|prepay(?:ment)? credits?|insufficient (?:prepaid )?credits|billing.*(?:depleted|exhausted)/i.test(msg);
}

function isGeminiNonRetryable(err: any): boolean {
  const status = geminiErrorStatus(err);
  const msg = String(err?.message || err || "").toLowerCase();
  if (isGeminiPrepayExhausted(err)) return true;
  // 429 with exhausted quota/billing cannot recover inside a short backoff.
  if (status === 429 && /quota exhausted|quota exceeded|exceeded your current quota|insufficient quota|free.tier.*quota|billing.*(?:quota|limit)|quota.*limit.*0/i.test(msg)) return true;
  return [400, 401, 402, 403, 404, 413, 422].includes(status ?? 0);
}

// Retry only likely transient failures. Do not retry arbitrary exceptions,
// invalid API requests, insufficient credits, authentication, or permissions.
function isGeminiTransient(err: any): boolean {
  if (isGeminiNonRetryable(err)) return false;
  const status = geminiErrorStatus(err);
  if ([429, 500, 502, 503, 504].includes(status ?? 0)) return true;
  if (status !== null) return false;
  const msg = String(err?.message || err || "").toLowerCase();
  return /(?:temporarily unavailable|overloaded|high demand|connection reset|econnreset|etimedout|network timeout|fetch failed|service unavailable)/i.test(msg);
}

// Max 3 attempts total (2 retries). The caller's smaller maxAttempts,
// if supplied, is respected but the historical larger limits are not.
async function generateContentWithRetry(params: {
  model: string;
  contents: any;
  config?: any;
}, maxAttempts = 3): Promise<any> {
  if (!ai) {
    throw new Error("Gemini API Client is not configured. Please supply a GEMINI_API_KEY in Secrets.");
  }
  const pilot = a2PilotContext.getStore();
  if (pilot) {
    // Admission is persisted BEFORE the SDK can send any request. Errors stop
    // this pilot across instances, without retrying or resuming automatically.
    return executeA2PilotProviderOperation(pilot, configuredA2PilotLedger(), async () => {
      if (!a2PilotAi) throw new Error("A2 pilot Gemini client not configured");
      return a2PilotAi.models.generateContent(a2PilotGenerateContentOptions(params));
    });
  }
  const attemptLimit = Math.min(3, Math.max(1, maxAttempts));
  for (let attempt = 1; attempt <= attemptLimit; attempt++) {
    try {
      return await ai.models.generateContent({
        ...params,
        config: {
          ...(params.config || {}),
          seed: params.config?.seed ?? 20261003,
        },
      });
    } catch (err: any) {
      if (!isGeminiTransient(err) || attempt >= attemptLimit) {
        console.error(`[Gemini API] Stopped after attempt ${attempt}/${attemptLimit}; status=${geminiErrorStatus(err) ?? "unknown"}`);
        throw err;
      }
      // 2s, then 4s. Failed responses are never silently replaced by scores.
      const backoffMs = attempt * 2000;
      console.log(`[Gemini API] Transient failure, retry ${attempt + 1}/${attemptLimit} in ${backoffMs}ms`);
      await new Promise(resolve => setTimeout(resolve, backoffMs));
    }
  }
  throw new Error("Gemini request failed after permitted retries.");
}

async function verifyInstrumentalGenreIfNeeded(
  audioPart: any,
  parsedCritique: any,
  hasExplicitGenreMetadata: boolean
): Promise<void> {
  if (hasExplicitGenreMetadata) return;

  const genre = String(parsedCritique?.vibe?.genre ?? "").trim();
  const subgenre = String(parsedCritique?.vibe?.subgenre ?? "").trim();
  const noVocals = parsedCritique?.performance?.vocalApplicable === false;
  const noLyrics = parsedCritique?.lyricalImpact?.applicable === false;

  // Generic blind-instrumental consistency guardrail. The earlier version only
  // rechecked instrumental Folk/Singer-Songwriter results, which meant the identical
  // underlying ambiguity could bypass verification simply by landing in Electronic,
  // Alternative, Rock, or another family. For blind tracks with no vocals AND no lyrics,
  // run one narrow family-level re-listen before downstream genre-aware scoring.
  if (!(noVocals && noLyrics)) return;

  try {
    console.log(`[GenreConsistency] Instrumental track classified as ${genre} / ${subgenre}; running focused consistency verification.`);

    const context = `FOCUSED BLIND-INSTRUMENTAL GENRE CONSISTENCY VERIFICATION - LISTEN TO THE AUDIO AGAIN.
The first pass classified this track as "${genre}" / "${subgenre}", and the same pass determined that the track has NO VOCALS and NO LYRICS. Re-evaluate the BROAD GENRE FAMILY and subgenre from the audio itself before downstream genre-aware scoring uses that label.

This is NOT an instruction to force Classical, Electronic, Folk, Rock, or any other family. Instrumental music exists in all of them. Resolve the family from COMPOSITIONAL LANGUAGE, rhythmic foundation, instrumentation roles, and form rather than mood or playback timbre.

Mandatory distinctions:
- ELECTRONIC COMPOSITION vs SYNTHETIC/NOTATION RENDERING: a digital, sampled, synthetic, quantized, or highly consistent timbre does NOT by itself make the composition Dance / Electronic. Electronic requires the compositional grammar to be organized by genuinely electronic devices such as a programmed beat language, loop-based form, sequencing functioning as form, synth/bass sound-design behavior central to the writing, or build/drop architecture. A sampled or notation-rendered performance of non-electronic writing remains the genre of the underlying composition.
- CLASSICAL / CLASSICAL CROSSOVER: favor this family when orchestral/classical ensemble roles, interacting voices, voice-leading/counterpoint, thematic development or transformation, sectional development, and through-composed behavior organize the piece, especially without a pop/rock rhythm section driving a repeating song groove. Do not require a naturalistic live-orchestra timbre; sample-library or notation-rendered playback can still be Classical.
- FOLK / SINGER-SONGWRITER: requires genuine folk/roots instrumental vocabulary and song idiom, not merely acoustic warmth, sparseness, melancholy, or lack of vocals.
- ROCK / ALTERNATIVE: requires a rock-derived rhythmic/instrumental language such as backbeat, riff/chord-band behavior, guitar/bass/drum roles, or texture-first alternative-rock language; do not infer it from distortion alone.
- AMBIENT / DOWNTEMPO within Dance / Electronic still requires the piece's organizing language to be electronic. Slow tempo, sustained texture, repetition, arpeggiation, atmospheric mood, or synthetic playback alone are insufficient.
- Do not infer genre from mood words such as "melancholic", "cinematic", "serene", "warm", "dark", or "atmospheric."
- Do not invent instruments. Where source identity is uncertain, describe roles neutrally and decide from structure/function.
- Choose ONLY from this taxonomy and make sure the subgenre belongs to the selected genre:
${GENRE_TAXONOMY_TEXT}

Return the best genre/subgenre plus a short evidence summary.`;

    const response = await generateContentWithRetry({
      model: "gemini-2.5-flash",
      contents: { parts: [audioPart, { text: context }] },
      config: {
        systemInstruction: "You are a conservative music-genre verifier. Resolve only the genre classification from audible evidence. Do not score production, composition, or commercial quality. Do not identify the artist or song.",
        responseMimeType: "application/json",
        responseSchema: GENRE_RECHECK_SCHEMA,
        temperature: 0,
      },
    }, 4);

    if (!response.text) return;
    const verified = JSON.parse(response.text);
    const candidate = { vibe: { genre: verified.genre, subgenre: verified.subgenre } };
    validateGenrePair(candidate);

    const verifiedGenre = candidate.vibe.genre;
    const verifiedSubgenre = candidate.vibe.subgenre;
    const pairIsValid =
      Array.isArray((GENRE_MAP as Record<string, string[]>)[verifiedGenre]) &&
      (GENRE_MAP as Record<string, string[]>)[verifiedGenre].includes(verifiedSubgenre);

    if (!pairIsValid || verified.hasVocals === true) {
      console.log("[GenreConsistency] Verification returned inconsistent evidence; keeping the original genre.");
      return;
    }

    if (verifiedGenre !== genre || verifiedSubgenre !== subgenre) {
      console.log(`[GenreConsistency] Correcting ${genre} / ${subgenre} -> ${verifiedGenre} / ${verifiedSubgenre}. Evidence: ${verified.rationale}`);
      parsedCritique.vibe.genre = verifiedGenre;
      parsedCritique.vibe.subgenre = verifiedSubgenre;
    } else {
      console.log("[GenreConsistency] Focused blind-instrumental verification confirmed the original classification.");
    }
  } catch (err: any) {
    // Pilot failures must not be downgraded to an optional genre fallback:
    // doing so would permit later paid calls after an unsuccessful verification.
    if (isA2PilotRequest() || isGeminiPrepayExhausted(err)) throw err;
    console.log("[GenreConsistency] Verification failed; continuing with the original classification:", err?.message || err);
  }
}

async function performCritiqueAnalysis(
  contentsInput: any,
  systemInstruction: string,
  threeX: boolean
): Promise<any> {
  if (!ai) {
    throw new Error("Gemini API Client is not configured. Please supply a GEMINI_API_KEY in Secrets.");
  }

  // Normalize contents to a proper Content block with parts to prevent serialization exceptions or hangs
  let normalizedContents: any;
  if (typeof contentsInput === "string") {
    normalizedContents = {
      parts: [{ text: contentsInput }]
    };
  } else if (Array.isArray(contentsInput)) {
    const parts = contentsInput.map((item) => {
      if (typeof item === "string") {
        return { text: item };
      }
      if (item && (item.text || item.inlineData || item.fileData)) {
        return item;
      }
      return { text: String(item) };
    });
    normalizedContents = { parts };
  } else if (contentsInput && contentsInput.parts) {
    normalizedContents = contentsInput;
  } else {
    normalizedContents = contentsInput;
  }

  const runSingle = async (temp: number) => {
    const response = await generateContentWithRetry({
      model: "gemini-2.5-flash",
      contents: normalizedContents,
      config: {
        systemInstruction: isA2PilotRequest() ? systemInstruction : NORMAL_MAIN_PROMPT + (technicalAuthorityEnabled()?MAIN_FINDINGS_PROMPT+TECHNICAL_MAIN_COMPLETENESS_PROMPT:"") + (systemInstruction.startsWith(SYSTEM_PROMPT) ? systemInstruction.slice(SYSTEM_PROMPT.length) : ""),
        responseMimeType: "application/json",
        responseSchema: isA2PilotRequest() ? CRITIQUE_SCHEMA : normalEvidenceSchema(CRITIQUE_SCHEMA,true),
        temperature: temp,
      },
    });
    const textResult = response.text;
    if (!textResult) {
      throw new Error("Empty response from AI engine");
    }
    return JSON.parse(textResult) as AverageableCritique;
  };

  const ensureMinimumScores = (crit: any) => {
    if (!crit) return crit;
    // Validate and bound to the real 0-100 scale. This previously forced every parent
    // score up to a hidden minimum of 45, contradicting rubrics that explicitly allow
    // scores below 40 and silently manufacturing a floor the user never saw - it is why
    // several genuinely different low scores all surfaced as an identical 45.
    // A non-numeric value is not evidence of a mid-low score, so it returns null rather
    // than inventing 45; every assignment below is guarded against writing that null.
    const clamp = (val: any) => {
      const num = Number(val);
      if (!Number.isFinite(num)) return null;
      return Math.max(0, Math.min(100, num));
    };
    if (crit.mixQuality) {
      { const v = clamp(crit.mixQuality.score); if (v !== null) crit.mixQuality.score = v; }
    }
    if (crit.performance) {
      // Never clamp a not-applicable vocal score: for a genuine instrumental the 0 is a
      // deliberate N/A placeholder, and clamping it to 45 would surface a bogus "failing"
      // vocal score for a track that has no vocals to fail at.
      if (crit.performance.vocalApplicable !== false) {
        { const v = clamp(crit.performance.vocalScore); if (v !== null) crit.performance.vocalScore = v; }
      }
      { const v = clamp(crit.performance.instrumentalScore); if (v !== null) crit.performance.instrumentalScore = v; }
    }
    if (crit.arrangement) {
      { const v = clamp(crit.arrangement.flowScore); if (v !== null) crit.arrangement.flowScore = v; }
    }
    if (crit.lyricalImpact && crit.lyricalImpact.applicable !== false) {
      { const v = clamp(crit.lyricalImpact.score); if (v !== null) crit.lyricalImpact.score = v; }
    }
    if (crit.musicTheory) {
      { const v = clamp(crit.musicTheory.score); if (v !== null) crit.musicTheory.score = v; }
    }
    if (crit.titleSearchability && crit.titleSearchability.applicable !== false) {
      { const v = clamp(crit.titleSearchability.score); if (v !== null) crit.titleSearchability.score = v; }
    }
    if (crit.scores) {
      { const v = clamp(crit.scores.overallProduction); if (v !== null) crit.scores.overallProduction = v; }
      { const v = clamp(crit.scores.commercialReadiness); if (v !== null) crit.scores.commercialReadiness = v; }
    }
    return crit;
  };

  // Highly consistent temperature (0.1) for standard deterministic single-pass run
  const singleRun = await runSingle(0.1);
  return ensureMinimumScores(singleRun);
}

function isPlaceholderGenre(genre: string | null | undefined): boolean {
  if (!genre) return true;
  const g = genre.toLowerCase().trim();
  return (
    g === "" ||
    g === "unclassified" ||
    g === "unclassified / demo" ||
    g === "demo" ||
    g === "unknown" ||
    g === "unknown genre" ||
    g === "n/a" ||
    g === "na" ||
    g === "other" ||
    g === "unclassified/demo" ||
    g.includes("uncategorized") ||
    g.includes("unclassified") ||
    g.includes("no genre")
  );
}

// 1. Check if Gemini config is present and if Spotify credentials are set up
app.get("/api/config-status", (req, res) => {
  res.json({
    geminiLive: !!ai,
    technicalAuthorityV2: technicalAuthorityEnabled(),
    independentTechnicalReference: independentTechnicalReferenceEnabled(),
    spotifyConfigured: !!(process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET),
  });
});

// Read-only raw A2 evidence: disabled unless a 32+ character private token is set.
// No public route is capable of receiving the unsanitized model commentary.
app.get("/api/internal/a2-evidence/:id", (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  const result = getRestrictedA2RawEvidence(
    req.params.id,
    req.headers.authorization,
    process.env.YSS_A2_INTERNAL_TOKEN,
  );
  if (!result) return res.status(404).json({ error: "Not available" });
  res.json({ evidence: result });
});

// Browser completion is a separate, nonpaid acknowledgment. If the client fails
// to capture both A2 stages, the next recording remains locked in PostgreSQL.
app.post("/api/internal/a2-pilot/ack", acknowledgeA2PilotBrowser);

// 2. Main File Critique API
app.post("/api/critique-file", upload.single("audio"), beginA2Pilot, async (req, res) => {
  try {
    if (!ai) {
      return res.status(500).json({ error: "Gemini API Client is not configured. Please supply a GEMINI_API_KEY in Secrets." });
    }
    if (!req.file) {
      return res.status(400).json({ error: "No audio file uploaded." });
    }

    const mimeType = req.file.mimetype;
    // Only the normal MP3 upload may supply this numeric context. A2 remains blind.
    const narrativeMeasurements = !isA2PilotRequest() && /\.mp3$/i.test(req.file.originalname) &&
      typeof req.body.measuredEngineeringContext==="string" && req.file.size<=24*1024*1024
      ? parseAuralisNarrativePacket(req.body.measuredEngineeringContext,createHash("sha256").update(req.file.buffer).digest("hex")) : null;
    const auralisContext = isA2PilotRequest()?"":formatAuralisNarrativeContext(narrativeMeasurements);
    const base64Data = req.file.buffer.toString("base64");
    const threeX = req.body.threeX === "true";
    const metaTitle = isA2PilotRequest()?req.body.metaTitle||"":validatedTitleForAssessment(req.body.metaTitle,req.body.titleSource);
    const metaArtist = req.body.metaArtist || "";
    const rawMetaGenre = req.body.metaGenre || "";
    const metaGenre = isPlaceholderGenre(rawMetaGenre) ? "" : rawMetaGenre;

    const audioPart = {
      inlineData: {
        mimeType: mimeType,
        data: base64Data,
      },
    };

    const chromagramImageRaw = req.body.chromagramImage;
    const chromagramImagePart = chromagramImageRaw && chromagramImageRaw.length > 0
      ? { inlineData: { mimeType: "image/png", data: chromagramImageRaw.replace(/^data:image\/png;base64,/, "") } }
      : null;

    const rhythmImageRaw = req.body.rhythmImage;
    const rhythmImagePart = rhythmImageRaw && rhythmImageRaw.length > 0
      ? { inlineData: { mimeType: "image/png", data: rhythmImageRaw.replace(/^data:image\/png;base64,/, "") } }
      : null;

    const spectrogramImageRaw = req.body.spectrogramImage;
    const spectrogramImagePart = spectrogramImageRaw && spectrogramImageRaw.length > 0
      ? { inlineData: { mimeType: "image/png", data: spectrogramImageRaw.replace(/^data:image\/png;base64,/, "") } }
      : null;

    const stereoCorrelationRaw = req.body.stereoCorrelation;
    const stereoCorrelation = (stereoCorrelationRaw !== undefined && stereoCorrelationRaw !== null && stereoCorrelationRaw !== "")
      ? parseFloat(stereoCorrelationRaw)
      : undefined;

    const sibilanceSeverityRaw = req.body.sibilanceSeverity;
    const sibilanceSeverity = (sibilanceSeverityRaw !== undefined && sibilanceSeverityRaw !== null && sibilanceSeverityRaw !== "")
      ? parseFloat(sibilanceSeverityRaw)
      : undefined;

    const timbralConsistencyRaw = req.body.timbralConsistency;
    const timbralConsistency = (timbralConsistencyRaw !== undefined && timbralConsistencyRaw !== null && timbralConsistencyRaw !== "")
      ? parseFloat(timbralConsistencyRaw)
      : undefined;

    const gridCohesionRaw = req.body.gridCohesion;
    const gridCohesion = (gridCohesionRaw !== undefined && gridCohesionRaw !== null && gridCohesionRaw !== "")
      ? parseFloat(gridCohesionRaw)
      : undefined;

    const transientPunchRaw = req.body.transientPunch;
    const transientPunch = (transientPunchRaw !== undefined && transientPunchRaw !== null && transientPunchRaw !== "")
      ? parseFloat(transientPunchRaw)
      : undefined;

    const melodicStagingRaw = req.body.melodicStaging;
    const melodicStaging = (melodicStagingRaw !== undefined && melodicStagingRaw !== null && melodicStagingRaw !== "")
      ? parseFloat(melodicStagingRaw)
      : undefined;

    const instrumentalWarmthRaw = req.body.instrumentalWarmth;
    const instrumentalWarmth = (instrumentalWarmthRaw !== undefined && instrumentalWarmthRaw !== null && instrumentalWarmthRaw !== "")
      ? parseFloat(instrumentalWarmthRaw)
      : undefined;

    const vocalDynamicsRaw = req.body.vocalDynamics;
    const vocalDynamics = (vocalDynamicsRaw !== undefined && vocalDynamicsRaw !== null && vocalDynamicsRaw !== "")
      ? parseFloat(vocalDynamicsRaw)
      : undefined;

    const subBassBandEnergy = (req.body.subBassBandEnergy !== undefined && req.body.subBassBandEnergy !== null && req.body.subBassBandEnergy !== "")
      ? parseFloat(req.body.subBassBandEnergy)
      : undefined;
    const bassBandEnergy = (req.body.bassBandEnergy !== undefined && req.body.bassBandEnergy !== null && req.body.bassBandEnergy !== "")
      ? parseFloat(req.body.bassBandEnergy)
      : undefined;
    const lowMidsBandEnergy = (req.body.lowMidsBandEnergy !== undefined && req.body.lowMidsBandEnergy !== null && req.body.lowMidsBandEnergy !== "")
      ? parseFloat(req.body.lowMidsBandEnergy)
      : undefined;
    const coreMidsBandEnergy = (req.body.coreMidsBandEnergy !== undefined && req.body.coreMidsBandEnergy !== null && req.body.coreMidsBandEnergy !== "")
      ? parseFloat(req.body.coreMidsBandEnergy)
      : undefined;
    const presenceBandEnergy = (req.body.presenceBandEnergy !== undefined && req.body.presenceBandEnergy !== null && req.body.presenceBandEnergy !== "")
      ? parseFloat(req.body.presenceBandEnergy)
      : undefined;
    const airBandEnergy = (req.body.airBandEnergy !== undefined && req.body.airBandEnergy !== null && req.body.airBandEnergy !== "")
      ? parseFloat(req.body.airBandEnergy)
      : undefined;
    const subBassCorrelation = (req.body.subBassCorrelation !== undefined && req.body.subBassCorrelation !== null && req.body.subBassCorrelation !== "")
      ? parseFloat(req.body.subBassCorrelation)
      : undefined;
    const subBassCrestFactor = (req.body.subBassCrestFactor !== undefined && req.body.subBassCrestFactor !== null && req.body.subBassCrestFactor !== "")
      ? parseFloat(req.body.subBassCrestFactor)
      : undefined;
    const bassCrestFactor = (req.body.bassCrestFactor !== undefined && req.body.bassCrestFactor !== null && req.body.bassCrestFactor !== "")
      ? parseFloat(req.body.bassCrestFactor)
      : undefined;
    const mudFlatness = (req.body.mudFlatness !== undefined && req.body.mudFlatness !== null && req.body.mudFlatness !== "")
      ? parseFloat(req.body.mudFlatness)
      : undefined;
    const mudFlux = (req.body.mudFlux !== undefined && req.body.mudFlux !== null && req.body.mudFlux !== "")
      ? parseFloat(req.body.mudFlux)
      : undefined;
    const midrangeFlatness = (req.body.midrangeFlatness !== undefined && req.body.midrangeFlatness !== null && req.body.midrangeFlatness !== "")
      ? parseFloat(req.body.midrangeFlatness)
      : undefined;
    const midrangeFlux = (req.body.midrangeFlux !== undefined && req.body.midrangeFlux !== null && req.body.midrangeFlux !== "")
      ? parseFloat(req.body.midrangeFlux)
      : undefined;

    const productionFinishCrestFactorDb = (req.body.productionFinishCrestFactorDb !== undefined && req.body.productionFinishCrestFactorDb !== null && req.body.productionFinishCrestFactorDb !== "")
      ? parseFloat(req.body.productionFinishCrestFactorDb)
      : undefined;
    const productionFinishLufs = (req.body.productionFinishLufs !== undefined && req.body.productionFinishLufs !== null && req.body.productionFinishLufs !== "")
      ? parseFloat(req.body.productionFinishLufs)
      : undefined;
    const productionFinishSubPct = (req.body.productionFinishSubPct !== undefined && req.body.productionFinishSubPct !== null && req.body.productionFinishSubPct !== "")
      ? parseFloat(req.body.productionFinishSubPct)
      : undefined;
    const productionFinishMidPct = (req.body.productionFinishMidPct !== undefined && req.body.productionFinishMidPct !== null && req.body.productionFinishMidPct !== "")
      ? parseFloat(req.body.productionFinishMidPct)
      : undefined;
    const productionFinishAirPct = (req.body.productionFinishAirPct !== undefined && req.body.productionFinishAirPct !== null && req.body.productionFinishAirPct !== "")
      ? parseFloat(req.body.productionFinishAirPct)
      : undefined;

    const bandEnergies = (subBassBandEnergy !== undefined || bassBandEnergy !== undefined || lowMidsBandEnergy !== undefined) ? {
      subBass: subBassBandEnergy,
      bass: bassBandEnergy,
      lowMids: lowMidsBandEnergy,
      coreMids: coreMidsBandEnergy,
      presence: presenceBandEnergy,
      air: airBandEnergy
    } : undefined;

    const lowEndEvidence = (subBassCorrelation !== undefined || subBassCrestFactor !== undefined || bassCrestFactor !== undefined) ? {
      subBassCorrelation, subBassCrestFactor, bassCrestFactor
    } : undefined;
    const mudEvidence = (mudFlatness !== undefined || mudFlux !== undefined) ? { flatness: mudFlatness, flux: mudFlux } : undefined;
    const midrangeEvidence = (midrangeFlatness !== undefined || midrangeFlux !== undefined) ? { flatness: midrangeFlatness, flux: midrangeFlux } : undefined;
    const selectedFinish=selectAuralisHybridInputs(narrativeMeasurements,{
      calculatedCrestFactorDb:productionFinishCrestFactorDb,calculatedLufs:productionFinishLufs,
      calculatedFinishSubPct:productionFinishSubPct,calculatedFinishMidPct:productionFinishMidPct,
      calculatedFinishAirPct:productionFinishAirPct,
    });
    const productionFinishEvidence = buildProductionFinishEvidence({
      crestFactorDb: selectedFinish.crestFactorDb.value,
      integratedLufs: selectedFinish.integratedLufs.value,
      subPct: selectedFinish.subPct.value,
      midPct: selectedFinish.midPct.value,
      airPct: selectedFinish.airPct.value,
    });

    const detectedKey = typeof req.body.detectedKey === "string" && req.body.detectedKey.trim()
      ? req.body.detectedKey.trim()
      : undefined;
    const chordProgressionSummary = req.body.chordProgressionSummary || undefined;
    const melodySummary = req.body.melodySummary || undefined;

    // Production genre routing restored to the simpler Braden-stable path.
    // The experimental hierarchical blind preflight remains in the codebase for
    // diagnostics/research, but it no longer runs or overrides production results.
    let userInstruction = "Listen to this songwriter's track and evaluate all aspects of performance, tracking, and mix distribution.";
    if (metaGenre) {
      userInstruction += `\n\n[EMBEDDED FILE METADATA CONTEXT]`;
      userInstruction += `\n- Embedded Genre: "${metaGenre}". This is the explicit, ground-truth genre file tag. Analyze and score the track relative to this specific genre/style.`;
    }
    if (detectedKey) {
      userInstruction += `\n\n[AUTHORITATIVE DETECTED KEY]\nThe app's validated audio key detector reports "${detectedKey}". For Music Theory Analysis, use this as the report's single tonal-center reference. Do NOT declare a different absolute key elsewhere in the report. If the harmony sounds ambiguous, modal, or locally tonicizes another center, describe that as harmonic ambiguity or local color while keeping "${detectedKey}" as the report's stated detected key.`;
    }
    userInstruction += `\n\n[BLIND AUDITION MODE]\nYou are NOT being given the track title or artist name for the purposes of judging performance, mix quality, artistic merit, or any category other than Song Title Searchability. Evaluate all other categories exactly as you would an anonymous submission with zero cultural context. Do not attempt to guess or identify the artist or song for those categories. Score strictly on what you hear.`;
    if (metaTitle && metaTitle.trim().length > 0) {
      userInstruction += `\n\n[TITLE PROVIDED FOR SEARCHABILITY SCORING ONLY]\nThe user has provided this exact song title: "${metaTitle.trim()}". Use this exact title ONLY to score the Song Title Searchability category (SEO Uniqueness and SEO Discoverability). Do not use this title to identify, guess, or recognize the actual commercial artist or recording - continue blind audition mode for every other category.`;
    } else {
      userInstruction += `\n\n[NO TITLE PROVIDED]\nNo song title was provided for this upload. For the Song Title Searchability category ONLY, you MUST consistently report that title data is unavailable. This means: do not invent a fictional title, do not guess a title, and critically - even if you believe you recognize this specific recording as a real, commercially released song, you MUST NOT use that recognized title either. Treat this category as if the song's identity is completely unknown and unknowable, regardless of any recognition confidence you may have. Set BOTH SEO Uniqueness and SEO Discoverability to applicable=false with a 0 placeholder score, and state plainly in the commentary that no title was provided so searchability cannot be assessed. Do NOT score them at 50 or any other invented mid-scale number: a metric that cannot be assessed has no score, and assigning one presents a guess as a measurement. Under no circumstances should any specific title - invented, guessed, or recognized - appear anywhere in your Song Title Searchability commentary.`;
    }

    if (!metaGenre) {
      userInstruction += `\n\n- Genre Identification Directive: No explicit, valid genre metadata tag was found in the audio container. You MUST perform a deep acoustic and stylistic analysis of the track's drum/beat structures, lead instrumentation, tempo/timing, harmonic mood, production era, and vocal delivery to identify the core genre and subgenre. You MUST select genre and subgenre ONLY from this exact taxonomy - do not invent a label outside this list, and ensure the subgenre you choose genuinely belongs to the genre you selected:\n${GENRE_TAXONOMY_TEXT}\n\nFor Rap / Hip-Hop specifically, base your subgenre choice on regional production style, vocal delivery, and beat construction - do not default to a common archetype out of habit if the track's actual sonic signature points to a different regional style within the list above. The taxonomy DOES now have a dedicated "Folk / Singer-Songwriter" genre (Folk Rock, Contemporary Folk, Singer-Songwriter, Traditional Folk) - use it for genuinely acoustic, folk-rooted or singer-songwriter material rather than routing such tracks into Alternative or Country. Country's "Americana" subgenre remains correct only for material with a genuine country/roots-country character, not for folk generally. The Rock genre also now includes "Punk / Post-Punk", "Progressive Rock / Art Rock", "New Wave / Power Pop" and "Psychedelic Rock" - use these for material that genuinely belongs to those styles instead of defaulting it into modern radio-format labels like "Active Rock" or "Modern Rock", which describe contemporary commercial rock formats rather than those distinct styles. Note that several labels in this taxonomy are radio/chart FORMAT names (Active Rock, Triple A, Mainstream Top 40, Airplay categories); do not assign an older or stylistically distinct recording to a modern format label merely because no other option looks familiar - choose the label that matches the music's actual style. Equally, several labels carry playlist-framing qualifiers such as "Revival", "Catalog" or "Heritage" (for example "Shoegaze / Dream Pop Revival", "Grunge / 90s Alternative Catalog", "Funk / R&B Heritage Catalog"). Those qualifiers describe how the style is packaged for listeners today; they do NOT mean the label is reserved for later revival acts or excludes the artists who originated the style. A foundational, original-era recording of a style belongs under that style's label - a definitive early shoegaze record is "Shoegaze / Dream Pop Revival", not a generic rock format label - so never rule out the stylistically correct option merely because its name contains one of these words. Do not default to R&B, Funk, or Pop for quiet acoustic material just because it is calm or vintage-sounding; those genres require their own real, defining sonic characteristics (groove-driven rhythm, syncopated basslines, vocal runs/melisma for R&B; a clear dance/backbeat pulse for Funk) to be genuinely present, not just an old recording era. IMPORTANT DISTINCTION - do not confuse "acoustic pop/folk/singer-songwriter" with a genuinely orchestral or classical composition just because both may use acoustic instruments like piano or guitar. A track belongs in Classical, not Alternative, if it shows real, identifiable classical/orchestral characteristics: primarily orchestral or classical instrumentation (strings, brass, woodwinds, solo piano, or similar) functioning as the composition's core voice rather than an accompaniment layer; the absence of a consistent pop/rock rhythm section (drum kit, bass guitar) driving a groove; and a through-composed, thematic, or classical formal structure (theme and variation, sonata-like development, or similar) rather than a verse-chorus pop song structure. A quiet solo piano or acoustic guitar performance of an actual song with lyrics, verses, and a chorus belongs in Folk / Singer-Songwriter (or Alternative/Americana where that genuinely fits better) as described above - but an instrumental orchestral or classical composition should be identified as Classical, using its real subgenres (Traditional Classical, Classical Crossover), even if it happens to feature acoustic instruments some pop genres also use. When nothing fits perfectly, choose the closest reasonable match to the track's actual instrumentation and rhythmic character, not the most tonally similar-sounding label. Check the frequency range structures and arrangement styles to see what type of playlist it fits best.`;
    }

    const parsedCritique = await performCritiqueAnalysis(
      [
        audioPart,
        userInstruction + auralisContext,
      ],
      SYSTEM_PROMPT,
      threeX
    );
    if (!isA2PilotRequest()) initializeCalibrationAudit(parsedCritique,measuredScoringEnabled(),technicalAuthorityEnabled(),independentTechnicalReferenceEnabled());
    if(!isA2PilotRequest())captureTechnicalMainFindings(parsedCritique);
    parsedCritique.productionFinishEvidence = productionFinishEvidence;
    parsedCritique.productionScoringVersion = MUD_DIAGNOSTIC_SCORING_VERSION;
    if (isA2PilotRequest()) {
      parsedCritique.a2KeyServerProvenance = {
        receivedDetectedKey: detectedKey || null,
        mainCritiqueKeyConstrained: !!detectedKey,
        chordCallKeyConstrained: !!detectedKey,
        constrainedChordResponseKey: null,
        serverReappliedKey: false,
      };
    }

    try {

    // Restore the Braden-stable routing order: the main blind critique chooses genre,
    // then the narrow generic instrumental consistency check can correct a genuine
    // contradiction before genre-aware sub-metrics run. No upstream preflight overwrites it.
    validateGenrePair(parsedCritique);
    await verifyInstrumentalGenreIfNeeded(audioPart, parsedCritique, !!metaGenre);
    validateGenrePair(parsedCritique);
      console.log("[Call 1] Starting Sub-Metrics Call 1...");
      const subMetricsCall1 = await performSubMetricsCall1(audioPart, parsedCritique, spectrogramImagePart, stereoCorrelation, sibilanceSeverity, timbralConsistency, isA2PilotRequest()?bandEnergies:undefined, lowEndEvidence, mudEvidence, midrangeEvidence, auralisContext);
      parsedCritique.subMetricsCall1 = subMetricsCall1;
      captureCalibrationCall(parsedCritique,1);
      parsedCritique.subMetricsCall1Failed = false;
      console.log("[Call 1] Sub-Metrics Call 1 completed successfully.");
    } catch (subErr: any) {
      if (isA2PilotRequest() || isGeminiPrepayExhausted(subErr)) throw subErr;
      console.error("[Call 1] Sub-Metrics Call 1 failed, continuing without it:", subErr.message || subErr);
      parsedCritique.subMetricsCall1Failed = true;
            recordCalibrationCallFailure(parsedCritique,1,subErr,isGeminiTransient(subErr));
    }

    let inferredChordSummary: string | undefined = undefined;
    try {
      console.log("[Chord/Key] Starting direct Gemini chord/key analysis...");
      const chordKeyAnalysis = await performChordKeyAnalysis(audioPart, detectedKey);
      // Already constrained by the browser estimate; not independent key evidence.
      if (isA2PilotRequest() && parsedCritique.a2KeyServerProvenance) {
        parsedCritique.a2KeyServerProvenance.constrainedChordResponseKey =
          chordKeyAnalysis?.keySignature ?? null;
        parsedCritique.a2KeyServerProvenance.serverReappliedKey =
          !!detectedKey && !!chordKeyAnalysis;
      }
      if (detectedKey && chordKeyAnalysis) chordKeyAnalysis.keySignature = detectedKey;
      parsedCritique.chordKeyAnalysis = chordKeyAnalysis;
      parsedCritique.chordKeyAnalysisFailed = false;
      console.log("[Chord/Key] Direct Gemini chord/key analysis completed successfully.");
      if (chordKeyAnalysis?.keySignature && chordKeyAnalysis?.chordsUsed?.length > 0) {
        const chordList = chordKeyAnalysis.chordsUsed.map((c: any) => `${c.chord} (${c.romanNumeral})`).join(", ");
        inferredChordSummary = `Key: ${chordKeyAnalysis.keySignature}. Chord vocabulary used: ${chordList}. (Note: this is the song's overall key and chord vocabulary, not a timed section-by-section progression.)`;
      }
    } catch (subErr: any) {
      if (isA2PilotRequest() || isGeminiPrepayExhausted(subErr)) throw subErr;
      console.error("[Chord/Key] Direct Gemini chord/key analysis failed, continuing without it:", subErr.message || subErr);
      parsedCritique.chordKeyAnalysisFailed = true;
    }

    try {
      console.log("[Call 2] Starting Sub-Metrics Call 2...");
      const subMetricsCall2 = await performSubMetricsCall2(audioPart, parsedCritique, inferredChordSummary ?? chordProgressionSummary, melodySummary, auralisContext);
      parsedCritique.subMetricsCall2 = subMetricsCall2;
      captureCalibrationCall(parsedCritique,2);
      parsedCritique.subMetricsCall2Failed = false;
      console.log("[Call 2] Sub-Metrics Call 2 completed successfully.");
    } catch (subErr: any) {
      if (isA2PilotRequest() || isGeminiPrepayExhausted(subErr)) throw subErr;
      console.error("[Call 2] Sub-Metrics Call 2 failed, continuing without it:", subErr.message || subErr);
      parsedCritique.subMetricsCall2Failed = true;
            recordCalibrationCallFailure(parsedCritique,2,subErr,isGeminiTransient(subErr));
    }

    try {
      console.log("[Call 3] Starting Sub-Metrics Call 3...");
      const subMetricsCall3 = await performSubMetricsCall3(
        audioPart,
        parsedCritique,
        chromagramImagePart,
        rhythmImagePart,
        gridCohesion,
        transientPunch,
        melodicStaging,
        instrumentalWarmth,
        chordProgressionSummary,
        melodySummary,
        vocalDynamics,
        auralisContext
      );
      parsedCritique.subMetricsCall3 = subMetricsCall3;
      captureCalibrationCall(parsedCritique,3);
      parsedCritique.subMetricsCall3Failed = false;
      console.log("[Call 3] Sub-Metrics Call 3 completed successfully.");
    } catch (subErr: any) {
      if (isA2PilotRequest() || isGeminiPrepayExhausted(subErr)) throw subErr;
      console.error("[Call 3] Sub-Metrics Call 3 failed, continuing without it:", subErr.message || subErr);
      parsedCritique.subMetricsCall3Failed = true;
            recordCalibrationCallFailure(parsedCritique,3,subErr,isGeminiTransient(subErr));
    }

    validateGenrePair(parsedCritique);
    // A2-only assertion-code snapshot after genre normalization and Call 3's
    // applicability gate, but before parent reconciliation or browser DSP edits.
    // This is never consulted by scoring, applicability, routing or prompts.
    if (isA2PilotRequest()) {
      parsedCritique.a2OriginalAssertionSnapshot = captureA2OriginalAssertionSnapshot(parsedCritique);
    }
    reconcileParentScores(parsedCritique);
    if(usesEvidenceCalibration(parsedCritique)){applyCalibrationReconciledEvidence(parsedCritique);refreshCalibrationParents(parsedCritique);}
    captureCalibrationStage(parsedCritique,"SERVER_RECONCILIATION","Parent aggregation, applicability and server finish policy");
    enforceClassicalInstrumentalSourceNeutrality(parsedCritique);
    enforceBlindReportIntegrity(parsedCritique, metaTitle);
    if(usesEvidenceCalibration(parsedCritique))parsedCritique.calibrationAudit.titleSource=["USER","EMBEDDED","FILENAME"].includes(req.body.titleSource)?req.body.titleSource:"UNKNOWN";
    captureCalibrationStage(parsedCritique,"SERVER_FINAL","Source and blind-report integrity");
    summarizeCalibrationParents(parsedCritique);

    // Withhold unfiltered Gemini text in a process-local, authenticated vault.
    // Ordinary API responses and Excel reports never contain raw A2 commentary.
    await finishA2PilotIfActive();
    withholdA2RawEvidence(parsedCritique);
    // Only numeric narrative context is saved, never the digest or review policy.
    if(narrativeMeasurements)parsedCritique.auralisNarrativeMeasurements=narrativeMeasurements;
    else delete parsedCritique.auralisNarrativeMeasurements;
    if(isMeasuredScoringPolicy(parsedCritique)&&!isA2PilotRequest()){
      const frameRate=/\.mp3$/i.test(req.file.originalname)?readMeasuredMp3FrameSampleRate(req.file.buffer):null;
      if(usesTechnicalAuthority(parsedCritique))parsedCritique.technicalReferenceSelection=selectTechnicalReference(parsedCritique.vibe,{
        genre:req.body.technicalReferenceGenre,subgenre:req.body.technicalReferenceSubgenre});
      parsedCritique.measuredScoringCandidate=buildMeasuredCandidate(usesTechnicalAuthority(parsedCritique)?parsedCritique.technicalReferenceSelection.selected:parsedCritique.vibe,narrativeMeasurements,req.file.size,frameRate!==null,frameRate,parsedCritique.calibrationAudit?.version==="measured-scoring-v1"?"measured-scoring-v1":"measured-scoring-v2");
    }
    res.json({ critique: parsedCritique });
  } catch (error: any) {
    const a2Context = a2PilotContext.getStore();
    if (a2Context) await a2PilotOnError(a2Context);
    console.error("Error processing file critique:", error);
    res.status(isGeminiPrepayExhausted(error) ? 402 : 500).json({ error: `Analysis failed: ${error.message || error}` });
  }
});

// 3. Direct URL Audio Critique API
app.post("/api/critique-url", async (req, res) => {
  try {
    const { url, threeX, metaTitle: suppliedMetaTitle, metaArtist, metaGenre: rawMetaGenre, chromagramImage, rhythmImage, spectrogramImage, stereoCorrelation: rawStereoCorrelation, sibilanceSeverity: rawSibilanceSeverity, timbralConsistency: rawTimbralConsistency, gridCohesion: rawGridCohesion, transientPunch: rawTransientPunch, melodicStaging: rawMelodicStaging, instrumentalWarmth: rawInstrumentalWarmth, vocalDynamics: rawVocalDynamics } = req.body;
    const metaTitle=isA2PilotRequest()?suppliedMetaTitle:validatedTitleForAssessment(suppliedMetaTitle,req.body.titleSource);
    const detectedKey = typeof req.body.detectedKey === "string" && req.body.detectedKey.trim()
      ? req.body.detectedKey.trim()
      : undefined;
    const chordProgressionSummary = req.body.chordProgressionSummary || undefined;
    const melodySummary = req.body.melodySummary || undefined;
    const metaGenre = isPlaceholderGenre(rawMetaGenre) ? "" : rawMetaGenre;
    const stereoCorrelation = (rawStereoCorrelation !== undefined && rawStereoCorrelation !== null && rawStereoCorrelation !== "")
      ? parseFloat(rawStereoCorrelation)
      : undefined;
    const sibilanceSeverity = (rawSibilanceSeverity !== undefined && rawSibilanceSeverity !== null && rawSibilanceSeverity !== "")
      ? parseFloat(rawSibilanceSeverity)
      : undefined;
    const timbralConsistency = (rawTimbralConsistency !== undefined && rawTimbralConsistency !== null && rawTimbralConsistency !== "")
      ? parseFloat(rawTimbralConsistency)
      : undefined;
    const gridCohesion = (rawGridCohesion !== undefined && rawGridCohesion !== null && rawGridCohesion !== "")
      ? parseFloat(rawGridCohesion)
      : undefined;
    const transientPunch = (rawTransientPunch !== undefined && rawTransientPunch !== null && rawTransientPunch !== "")
      ? parseFloat(rawTransientPunch)
      : undefined;
    const melodicStaging = (rawMelodicStaging !== undefined && rawMelodicStaging !== null && rawMelodicStaging !== "")
      ? parseFloat(rawMelodicStaging)
      : undefined;
    const instrumentalWarmth = (rawInstrumentalWarmth !== undefined && rawInstrumentalWarmth !== null && rawInstrumentalWarmth !== "")
      ? parseFloat(rawInstrumentalWarmth)
      : undefined;
    const vocalDynamics = (rawVocalDynamics !== undefined && rawVocalDynamics !== null && rawVocalDynamics !== "")
      ? parseFloat(rawVocalDynamics)
      : undefined;

    const subBassBandEnergy = (req.body.subBassBandEnergy !== undefined && req.body.subBassBandEnergy !== null && req.body.subBassBandEnergy !== "")
      ? parseFloat(req.body.subBassBandEnergy)
      : undefined;
    const bassBandEnergy = (req.body.bassBandEnergy !== undefined && req.body.bassBandEnergy !== null && req.body.bassBandEnergy !== "")
      ? parseFloat(req.body.bassBandEnergy)
      : undefined;
    const lowMidsBandEnergy = (req.body.lowMidsBandEnergy !== undefined && req.body.lowMidsBandEnergy !== null && req.body.lowMidsBandEnergy !== "")
      ? parseFloat(req.body.lowMidsBandEnergy)
      : undefined;
    const coreMidsBandEnergy = (req.body.coreMidsBandEnergy !== undefined && req.body.coreMidsBandEnergy !== null && req.body.coreMidsBandEnergy !== "")
      ? parseFloat(req.body.coreMidsBandEnergy)
      : undefined;
    const presenceBandEnergy = (req.body.presenceBandEnergy !== undefined && req.body.presenceBandEnergy !== null && req.body.presenceBandEnergy !== "")
      ? parseFloat(req.body.presenceBandEnergy)
      : undefined;
    const airBandEnergy = (req.body.airBandEnergy !== undefined && req.body.airBandEnergy !== null && req.body.airBandEnergy !== "")
      ? parseFloat(req.body.airBandEnergy)
      : undefined;
    const subBassCorrelation = (req.body.subBassCorrelation !== undefined && req.body.subBassCorrelation !== null && req.body.subBassCorrelation !== "")
      ? parseFloat(req.body.subBassCorrelation)
      : undefined;
    const subBassCrestFactor = (req.body.subBassCrestFactor !== undefined && req.body.subBassCrestFactor !== null && req.body.subBassCrestFactor !== "")
      ? parseFloat(req.body.subBassCrestFactor)
      : undefined;
    const bassCrestFactor = (req.body.bassCrestFactor !== undefined && req.body.bassCrestFactor !== null && req.body.bassCrestFactor !== "")
      ? parseFloat(req.body.bassCrestFactor)
      : undefined;
    const mudFlatness = (req.body.mudFlatness !== undefined && req.body.mudFlatness !== null && req.body.mudFlatness !== "")
      ? parseFloat(req.body.mudFlatness)
      : undefined;
    const mudFlux = (req.body.mudFlux !== undefined && req.body.mudFlux !== null && req.body.mudFlux !== "")
      ? parseFloat(req.body.mudFlux)
      : undefined;
    const midrangeFlatness = (req.body.midrangeFlatness !== undefined && req.body.midrangeFlatness !== null && req.body.midrangeFlatness !== "")
      ? parseFloat(req.body.midrangeFlatness)
      : undefined;
    const midrangeFlux = (req.body.midrangeFlux !== undefined && req.body.midrangeFlux !== null && req.body.midrangeFlux !== "")
      ? parseFloat(req.body.midrangeFlux)
      : undefined;

    const productionFinishCrestFactorDb = (req.body.productionFinishCrestFactorDb !== undefined && req.body.productionFinishCrestFactorDb !== null && req.body.productionFinishCrestFactorDb !== "")
      ? parseFloat(req.body.productionFinishCrestFactorDb)
      : undefined;
    const productionFinishLufs = (req.body.productionFinishLufs !== undefined && req.body.productionFinishLufs !== null && req.body.productionFinishLufs !== "")
      ? parseFloat(req.body.productionFinishLufs)
      : undefined;
    const productionFinishSubPct = (req.body.productionFinishSubPct !== undefined && req.body.productionFinishSubPct !== null && req.body.productionFinishSubPct !== "")
      ? parseFloat(req.body.productionFinishSubPct)
      : undefined;
    const productionFinishMidPct = (req.body.productionFinishMidPct !== undefined && req.body.productionFinishMidPct !== null && req.body.productionFinishMidPct !== "")
      ? parseFloat(req.body.productionFinishMidPct)
      : undefined;
    const productionFinishAirPct = (req.body.productionFinishAirPct !== undefined && req.body.productionFinishAirPct !== null && req.body.productionFinishAirPct !== "")
      ? parseFloat(req.body.productionFinishAirPct)
      : undefined;

    const bandEnergies = (subBassBandEnergy !== undefined || bassBandEnergy !== undefined || lowMidsBandEnergy !== undefined) ? {
      subBass: subBassBandEnergy,
      bass: bassBandEnergy,
      lowMids: lowMidsBandEnergy,
      coreMids: coreMidsBandEnergy,
      presence: presenceBandEnergy,
      air: airBandEnergy
    } : undefined;

    const lowEndEvidence = (subBassCorrelation !== undefined || subBassCrestFactor !== undefined || bassCrestFactor !== undefined) ? {
      subBassCorrelation, subBassCrestFactor, bassCrestFactor
    } : undefined;
    const mudEvidence = (mudFlatness !== undefined || mudFlux !== undefined) ? { flatness: mudFlatness, flux: mudFlux } : undefined;
    const midrangeEvidence = (midrangeFlatness !== undefined || midrangeFlux !== undefined) ? { flatness: midrangeFlatness, flux: midrangeFlux } : undefined;
    const productionFinishEvidence = buildProductionFinishEvidence({
      crestFactorDb: productionFinishCrestFactorDb,
      integratedLufs: productionFinishLufs,
      subPct: productionFinishSubPct,
      midPct: productionFinishMidPct,
      airPct: productionFinishAirPct,
    });

    if (!ai) {
      return res.status(500).json({ error: "Gemini API Client is not configured." });
    }
    if (!url) {
      return res.status(400).json({ error: "No direct audio URL provided." });
    }

    const fetchResponse = await fetch(url);
    if (!fetchResponse.ok) {
      throw new Error(`Failed to fetch audio from URL: ${fetchResponse.statusText}`);
    }

    const arrayBuffer = await fetchResponse.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const mimeType = fetchResponse.headers.get("content-type") || "audio/mp3";

    if (buffer.length > 25 * 1024 * 1024) {
      return res.status(400).json({ error: "Audio file exceeds 25MB ceiling. Please use a compressed MP3 file." });
    }

    const base64Data = buffer.toString("base64");
    const audioPart = {
      inlineData: {
        mimeType: mimeType,
        data: base64Data,
      },
    };

    const chromagramImagePart = chromagramImage
      ? { inlineData: { mimeType: "image/png", data: chromagramImage.replace(/^data:image\/png;base64,/, "") } }
      : null;

    const rhythmImagePart = rhythmImage
      ? { inlineData: { mimeType: "image/png", data: rhythmImage.replace(/^data:image\/png;base64,/, "") } }
      : null;

    const spectrogramImagePart = spectrogramImage
      ? { inlineData: { mimeType: "image/png", data: spectrogramImage.replace(/^data:image\/png;base64,/, "") } }
      : null;

    // Production genre routing restored to the simpler Braden-stable path.
    // The experimental hierarchical blind preflight remains in the codebase for
    // diagnostics/research, but it no longer runs or overrides production results.
    let userInstruction = "Analyze this songwriters track from the direct URL stream. Critically review the production and deliver feedback.";
    if (metaGenre) {
      userInstruction += `\n\n[EMBEDDED FILE METADATA CONTEXT]`;
      userInstruction += `\n- Embedded Genre: "${metaGenre}". This is the explicit, ground-truth genre file tag. Analyze and score the track relative to this specific genre/style.`;
    }
    if (detectedKey) {
      userInstruction += `\n\n[AUTHORITATIVE DETECTED KEY]\nThe app's validated audio key detector reports "${detectedKey}". For Music Theory Analysis, use this as the report's single tonal-center reference. Do NOT declare a different absolute key elsewhere in the report. If the harmony sounds ambiguous, modal, or locally tonicizes another center, describe that as harmonic ambiguity or local color while keeping "${detectedKey}" as the report's stated detected key.`;
    }
    userInstruction += `\n\n[BLIND AUDITION MODE]\nYou are NOT being given the track title or artist name for the purposes of judging performance, mix quality, artistic merit, or any category other than Song Title Searchability. Evaluate all other categories exactly as you would an anonymous submission with zero cultural context. Do not attempt to guess or identify the artist or song for those categories. Score strictly on what you hear.`;
    if (metaTitle && metaTitle.trim().length > 0) {
      userInstruction += `\n\n[TITLE PROVIDED FOR SEARCHABILITY SCORING ONLY]\nThe user has provided this exact song title: "${metaTitle.trim()}". Use this exact title ONLY to score the Song Title Searchability category (SEO Uniqueness and SEO Discoverability). Do not use this title to identify, guess, or recognize the actual commercial artist or recording - continue blind audition mode for every other category.`;
    } else {
      userInstruction += `\n\n[NO TITLE PROVIDED]\nNo song title was provided for this upload. For the Song Title Searchability category ONLY, you MUST consistently report that title data is unavailable. This means: do not invent a fictional title, do not guess a title, and critically - even if you believe you recognize this specific recording as a real, commercially released song, you MUST NOT use that recognized title either. Treat this category as if the song's identity is completely unknown and unknowable, regardless of any recognition confidence you may have. Set BOTH SEO Uniqueness and SEO Discoverability to applicable=false with a 0 placeholder score, and state plainly in the commentary that no title was provided so searchability cannot be assessed. Do NOT score them at 50 or any other invented mid-scale number: a metric that cannot be assessed has no score, and assigning one presents a guess as a measurement. Under no circumstances should any specific title - invented, guessed, or recognized - appear anywhere in your Song Title Searchability commentary.`;
    }

    if (!metaGenre) {
      userInstruction += `\n\n- Genre Identification Directive: No explicit, valid genre metadata tag was found in the audio container. You MUST perform a deep acoustic and stylistic analysis of the track's drum/beat structures, lead instrumentation, tempo/timing, harmonic mood, production era, and vocal delivery to identify the core genre and subgenre. You MUST select genre and subgenre ONLY from this exact taxonomy - do not invent a label outside this list, and ensure the subgenre you choose genuinely belongs to the genre you selected:\n${GENRE_TAXONOMY_TEXT}\n\nFor Rap / Hip-Hop specifically, base your subgenre choice on regional production style, vocal delivery, and beat construction - do not default to a common archetype out of habit if the track's actual sonic signature points to a different regional style within the list above. The taxonomy DOES now have a dedicated "Folk / Singer-Songwriter" genre (Folk Rock, Contemporary Folk, Singer-Songwriter, Traditional Folk) - use it for genuinely acoustic, folk-rooted or singer-songwriter material rather than routing such tracks into Alternative or Country. Country's "Americana" subgenre remains correct only for material with a genuine country/roots-country character, not for folk generally. The Rock genre also now includes "Punk / Post-Punk", "Progressive Rock / Art Rock", "New Wave / Power Pop" and "Psychedelic Rock" - use these for material that genuinely belongs to those styles instead of defaulting it into modern radio-format labels like "Active Rock" or "Modern Rock", which describe contemporary commercial rock formats rather than those distinct styles. Note that several labels in this taxonomy are radio/chart FORMAT names (Active Rock, Triple A, Mainstream Top 40, Airplay categories); do not assign an older or stylistically distinct recording to a modern format label merely because no other option looks familiar - choose the label that matches the music's actual style. Equally, several labels carry playlist-framing qualifiers such as "Revival", "Catalog" or "Heritage" (for example "Shoegaze / Dream Pop Revival", "Grunge / 90s Alternative Catalog", "Funk / R&B Heritage Catalog"). Those qualifiers describe how the style is packaged for listeners today; they do NOT mean the label is reserved for later revival acts or excludes the artists who originated the style. A foundational, original-era recording of a style belongs under that style's label - a definitive early shoegaze record is "Shoegaze / Dream Pop Revival", not a generic rock format label - so never rule out the stylistically correct option merely because its name contains one of these words. Do not default to R&B, Funk, or Pop for quiet acoustic material just because it is calm or vintage-sounding; those genres require their own real, defining sonic characteristics (groove-driven rhythm, syncopated basslines, vocal runs/melisma for R&B; a clear dance/backbeat pulse for Funk) to be genuinely present, not just an old recording era. IMPORTANT DISTINCTION - do not confuse "acoustic pop/folk/singer-songwriter" with a genuinely orchestral or classical composition just because both may use acoustic instruments like piano or guitar. A track belongs in Classical, not Alternative, if it shows real, identifiable classical/orchestral characteristics: primarily orchestral or classical instrumentation (strings, brass, woodwinds, solo piano, or similar) functioning as the composition's core voice rather than an accompaniment layer; the absence of a consistent pop/rock rhythm section (drum kit, bass guitar) driving a groove; and a through-composed, thematic, or classical formal structure (theme and variation, sonata-like development, or similar) rather than a verse-chorus pop song structure. A quiet solo piano or acoustic guitar performance of an actual song with lyrics, verses, and a chorus belongs in Folk / Singer-Songwriter (or Alternative/Americana where that genuinely fits better) as described above - but an instrumental orchestral or classical composition should be identified as Classical, using its real subgenres (Traditional Classical, Classical Crossover), even if it happens to feature acoustic instruments some pop genres also use. When nothing fits perfectly, choose the closest reasonable match to the track's actual instrumentation and rhythmic character, not the most tonally similar-sounding label. Check the frequency range structures and arrangement styles to see what type of playlist it fits best.`;
    }

    const parsedCritique = await performCritiqueAnalysis(
      [
        audioPart,
        userInstruction + formatAuralisNarrativeContext(null),
      ],
      SYSTEM_PROMPT,
      !!threeX
    );
    if (!isA2PilotRequest()) initializeCalibrationAudit(parsedCritique,measuredScoringEnabled(),technicalAuthorityEnabled(),independentTechnicalReferenceEnabled());
    if(!isA2PilotRequest())captureTechnicalMainFindings(parsedCritique);
    parsedCritique.productionFinishEvidence = productionFinishEvidence;
    parsedCritique.productionScoringVersion = MUD_DIAGNOSTIC_SCORING_VERSION;

    try {

    // Restore the Braden-stable routing order: the main blind critique chooses genre,
    // then the narrow generic instrumental consistency check can correct a genuine
    // contradiction before genre-aware sub-metrics run. No upstream preflight overwrites it.
    validateGenrePair(parsedCritique);
    await verifyInstrumentalGenreIfNeeded(audioPart, parsedCritique, !!metaGenre);
    validateGenrePair(parsedCritique);
      console.log("[Call 1] Starting Sub-Metrics Call 1 (URL route)...");
      const subMetricsCall1 = await performSubMetricsCall1(audioPart, parsedCritique, spectrogramImagePart, stereoCorrelation, sibilanceSeverity, timbralConsistency, undefined, lowEndEvidence, mudEvidence, midrangeEvidence,formatAuralisNarrativeContext(null));
      parsedCritique.subMetricsCall1 = subMetricsCall1;
      captureCalibrationCall(parsedCritique,1);
      parsedCritique.subMetricsCall1Failed = false;
    } catch (subErr: any) {
      if (isGeminiPrepayExhausted(subErr)) throw subErr;
      console.error("[Call 1] Failed (URL route), continuing without it:", subErr.message || subErr);
      parsedCritique.subMetricsCall1Failed = true;
            recordCalibrationCallFailure(parsedCritique,1,subErr,isGeminiTransient(subErr));
    }

    let inferredChordSummary: string | undefined = undefined;
    try {
      console.log("[Chord/Key] Starting direct Gemini chord/key analysis (URL route)...");
      const chordKeyAnalysis = await performChordKeyAnalysis(audioPart, detectedKey);
      if (detectedKey && chordKeyAnalysis) chordKeyAnalysis.keySignature = detectedKey;
      parsedCritique.chordKeyAnalysis = chordKeyAnalysis;
      parsedCritique.chordKeyAnalysisFailed = false;
      if (chordKeyAnalysis?.keySignature && chordKeyAnalysis?.chordsUsed?.length > 0) {
        const chordList = chordKeyAnalysis.chordsUsed.map((c: any) => `${c.chord} (${c.romanNumeral})`).join(", ");
        inferredChordSummary = `Key: ${chordKeyAnalysis.keySignature}. Chord vocabulary used: ${chordList}. (Note: this is the song's overall key and chord vocabulary, not a timed section-by-section progression.)`;
      }
    } catch (subErr: any) {
      if (isGeminiPrepayExhausted(subErr)) throw subErr;
      console.error("[Chord/Key] Failed (URL route), continuing without it:", subErr.message || subErr);
      parsedCritique.chordKeyAnalysisFailed = true;
    }

    try {
      console.log("[Call 2] Starting Sub-Metrics Call 2 (URL route)...");
      const subMetricsCall2 = await performSubMetricsCall2(audioPart, parsedCritique, inferredChordSummary ?? chordProgressionSummary, melodySummary,formatAuralisNarrativeContext(null));
      parsedCritique.subMetricsCall2 = subMetricsCall2;
      captureCalibrationCall(parsedCritique,2);
      parsedCritique.subMetricsCall2Failed = false;
    } catch (subErr: any) {
      if (isGeminiPrepayExhausted(subErr)) throw subErr;
      console.error("[Call 2] Failed (URL route), continuing without it:", subErr.message || subErr);
      parsedCritique.subMetricsCall2Failed = true;
            recordCalibrationCallFailure(parsedCritique,2,subErr,isGeminiTransient(subErr));
    }

    try {
      console.log("[Call 3] Starting Sub-Metrics Call 3 (URL route)...");
      const subMetricsCall3 = await performSubMetricsCall3(
        audioPart,
        parsedCritique,
        chromagramImagePart,
        rhythmImagePart,
        gridCohesion,
        transientPunch,
        melodicStaging,
        instrumentalWarmth,
        chordProgressionSummary,
        melodySummary,
        vocalDynamics,
        formatAuralisNarrativeContext(null)
      );
      parsedCritique.subMetricsCall3 = subMetricsCall3;
      captureCalibrationCall(parsedCritique,3);
      parsedCritique.subMetricsCall3Failed = false;
    } catch (subErr: any) {
      if (isGeminiPrepayExhausted(subErr)) throw subErr;
      console.error("[Call 3] Failed (URL route), continuing without it:", subErr.message || subErr);
      parsedCritique.subMetricsCall3Failed = true;
            recordCalibrationCallFailure(parsedCritique,3,subErr,isGeminiTransient(subErr));
    }

    validateGenrePair(parsedCritique);
    reconcileParentScores(parsedCritique);
    if(usesEvidenceCalibration(parsedCritique)){applyCalibrationReconciledEvidence(parsedCritique);refreshCalibrationParents(parsedCritique);}
    captureCalibrationStage(parsedCritique,"SERVER_RECONCILIATION","Parent aggregation, applicability and server finish policy");
    enforceClassicalInstrumentalSourceNeutrality(parsedCritique);
    enforceBlindReportIntegrity(parsedCritique, metaTitle);
    if(usesEvidenceCalibration(parsedCritique))parsedCritique.calibrationAudit.titleSource=["USER","EMBEDDED","FILENAME"].includes(req.body.titleSource)?req.body.titleSource:"UNKNOWN";
    captureCalibrationStage(parsedCritique,"SERVER_FINAL","Source and blind-report integrity");
    summarizeCalibrationParents(parsedCritique);

    // Withhold unfiltered Gemini text in a process-local, authenticated vault.
    // Ordinary API responses and Excel reports never contain raw A2 commentary.
    withholdA2RawEvidence(parsedCritique);
    delete parsedCritique.auralisNarrativeMeasurements;
    if(isMeasuredScoringPolicy(parsedCritique)&&!isA2PilotRequest()){
      if(usesTechnicalAuthority(parsedCritique))parsedCritique.technicalReferenceSelection=selectTechnicalReference(parsedCritique.vibe,null);
      parsedCritique.measuredScoringCandidate=buildMeasuredCandidate(parsedCritique.vibe,null,null,false,null,parsedCritique.calibrationAudit?.version==="measured-scoring-v1"?"measured-scoring-v1":"measured-scoring-v2");
    }
    res.json({ critique: parsedCritique });
  } catch (error: any) {
    console.error("Error processing URL critique:", error);
    res.status(isGeminiPrepayExhausted(error) ? 402 : 500).json({ error: `Analysis failed: ${error.message || error}` });
  }
});

// 4. Spotify Link Analysis Endpoint
app.post("/api/critique-spotify", async (req, res) => {
  try {
    const { spotifyUrl, threeX } = req.body;
    if (!ai) {
      return res.status(500).json({ error: "Gemini API Client is not configured." });
    }
    if (!spotifyUrl) {
      return res.status(400).json({ error: "Spotify URL is required." });
    }

    const resolved = extractTrackOrAlbumId(spotifyUrl);
    if (!resolved) {
      return res.status(400).json({ error: "Invalid Spotify URL string. Please supply a track or album link." });
    }

    const spotifyToken = await getSpotifyToken();
    if (!spotifyToken) {
      // If Spotify Credentials are NOT supplied, let's build custom metadata based on track name
      // or return a structured guide advising how to provide keys while letting Gemini speculate a generic critique.
      // However, to make this an incredibly rich interactive experience, we can let Gemini perform a
      // specialized "Structural Preview Speculation" for the track as requested in the prompts.
      return res.status(202).json({
        degraded: true,
        message: "Spotify API credentials (SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET) are missing. To fetch real 30-second audio previews, define these environment keys in the Secrets tab. Fallback: Speculative analysis is enabled based on search query metadata.",
        trackId: resolved.id,
      });
    }

    let trackId = resolved.id;
    if (resolved.type === "album") {
      try {
        const albumResponse = await fetch(`https://api.spotify.com/v1/albums/${resolved.id}/tracks?limit=1`, {
          headers: {
            Authorization: `Bearer ${spotifyToken}`,
          },
        });
        if (albumResponse.ok) {
          const albumData = (await albumResponse.json()) as any;
          if (albumData.items && albumData.items.length > 0) {
            trackId = albumData.items[0].id;
          } else {
            return res.status(404).json({ error: "No tracks found in this Spotify album/single." });
          }
        } else {
          return res.status(404).json({ error: "Could not find album details on Spotify." });
        }
      } catch (err: any) {
        console.error("Error fetching album tracks:", err);
        return res.status(500).json({ error: `Failed to resolve album tracks: ${err.message}` });
      }
    }

    const trackData = await getSpotifyTrackMetadata(trackId, spotifyToken);
    if (!trackData) {
      return res.status(404).json({ error: "Could not find song details on Spotify." });
    }

    const previewUrl = trackData.preview_url;
    const trackName = trackData.name;
    const artistName = trackData.artists?.[0]?.name || "Independent Artist";
    const coverArt = trackData.album?.images?.[0]?.url || "";

    if (!previewUrl) {
      // Sometimes Spotify does not have preview URLs for some tracks due to regional or licensing rules.
      // We can fallback to executing a lyric or metadata assessment with Gemini
      const promptText = `Analyze the songwriter track details: Song: "${trackName}" by Artist: "${artistName}". Reflect on its arrangement, genre profile, dynamic expectancy, and playlist viability based on this musical blueprint.`;
      
      const critique = await performCritiqueAnalysis(
        promptText,
        `${SYSTEM_PROMPT}\nNote: Since direct audio stream was restricted, deliver an high-level structural consultation, playlist viability index, and compositional guidance based on the song profile named.`,
        !!threeX
      );

      return res.json({
        critique,
        trackInfo: {
          name: trackName,
          artist: artistName,
          coverArt,
          hasAudio: false,
          statusMessage: "Preview audio stream unavailable from Spotify licensing; structural speculation analyzed.",
        },
      });
    }

    // Download the 30 seconds preview clip
    const audioFetch = await fetch(previewUrl);
    if (!audioFetch.ok) {
      throw new Error(`Failed to download preview audio clip: ${audioFetch.statusText}`);
    }

    const audioBuffer = Buffer.from(await audioFetch.arrayBuffer());
    const base64Data = audioBuffer.toString("base64");

    const audioPart = {
      inlineData: {
        mimeType: "audio/mp3",
        data: base64Data,
      },
    };

    const critique = await performCritiqueAnalysis(
      [
        audioPart,
        `Listen to the 30-second Spotify preview clip of "${trackName}" by "${artistName}". Provide a professional analysis.`,
      ],
      `${SYSTEM_PROMPT}\nThis is a commercially released Spotify track preview. Focus your mix critique on streaming optimization, mastering balance, dynamic playlist integration, and vocal processing standard.`,
      !!threeX
    );

    try {

    // Validate the genre/subgenre pair BEFORE any sub-metric analysis runs. All of
    // Calls 1-3 are genre-aware, so validating only at the end meant the entire detailed
    // analysis could be computed against an invalid pair and merely relabelled afterwards.
    if (!isA2PilotRequest()) initializeCalibrationAudit(critique,measuredScoringEnabled(),technicalAuthorityEnabled(),independentTechnicalReferenceEnabled());
    if(!isA2PilotRequest())captureTechnicalMainFindings(critique);
    validateGenrePair(critique);
      console.log("[Call 1] Starting Sub-Metrics Call 1 (Spotify route)...");
      const subMetricsCall1 = await performSubMetricsCall1(audioPart, critique);
      critique.subMetricsCall1 = subMetricsCall1;
      captureCalibrationCall(critique,1);
      critique.subMetricsCall1Failed = false;
    } catch (subErr: any) {
      if (isGeminiPrepayExhausted(subErr)) throw subErr;
      console.error("[Call 1] Failed (Spotify route), continuing without it:", subErr.message || subErr);
      critique.subMetricsCall1Failed = true;
            recordCalibrationCallFailure(critique,1,subErr,isGeminiTransient(subErr));
    }

    let inferredChordSummary: string | undefined = undefined;
    try {
      console.log("[Chord/Key] Starting direct Gemini chord/key analysis (Spotify route)...");
      const chordKeyAnalysis = await performChordKeyAnalysis(audioPart);
      critique.chordKeyAnalysis = chordKeyAnalysis;
      critique.chordKeyAnalysisFailed = false;
      if (chordKeyAnalysis?.keySignature && chordKeyAnalysis?.chordsUsed?.length > 0) {
        const chordList = chordKeyAnalysis.chordsUsed.map((c: any) => `${c.chord} (${c.romanNumeral})`).join(", ");
        inferredChordSummary = `Key: ${chordKeyAnalysis.keySignature}. Chord vocabulary used: ${chordList}. (Note: this is the song's overall key and chord vocabulary, not a timed section-by-section progression.)`;
      }
    } catch (subErr: any) {
      if (isGeminiPrepayExhausted(subErr)) throw subErr;
      console.error("[Chord/Key] Failed (Spotify route), continuing without it:", subErr.message || subErr);
      critique.chordKeyAnalysisFailed = true;
    }

    try {
      console.log("[Call 2] Starting Sub-Metrics Call 2 (Spotify route)...");
      const subMetricsCall2 = await performSubMetricsCall2(audioPart, critique, inferredChordSummary);
      critique.subMetricsCall2 = subMetricsCall2;
      captureCalibrationCall(critique,2);
      critique.subMetricsCall2Failed = false;
    } catch (subErr: any) {
      if (isGeminiPrepayExhausted(subErr)) throw subErr;
      console.error("[Call 2] Failed (Spotify route), continuing without it:", subErr.message || subErr);
      critique.subMetricsCall2Failed = true;
            recordCalibrationCallFailure(critique,2,subErr,isGeminiTransient(subErr));
    }

    try {
      console.log("[Call 3] Starting Sub-Metrics Call 3 (Spotify route)...");
      const subMetricsCall3 = await performSubMetricsCall3(audioPart, critique);
      critique.subMetricsCall3 = subMetricsCall3;
      captureCalibrationCall(critique,3);
      critique.subMetricsCall3Failed = false;
    } catch (subErr: any) {
      if (isGeminiPrepayExhausted(subErr)) throw subErr;
      console.error("[Call 3] Failed (Spotify route), continuing without it:", subErr.message || subErr);
      critique.subMetricsCall3Failed = true;
            recordCalibrationCallFailure(critique,3,subErr,isGeminiTransient(subErr));
    }

    validateGenrePair(critique);
    reconcileParentScores(critique);
    if(usesEvidenceCalibration(critique)){applyCalibrationReconciledEvidence(critique);refreshCalibrationParents(critique);}
    enforceClassicalInstrumentalSourceNeutrality(critique);
    enforceBlindReportIntegrity(critique, trackName);
    if(usesEvidenceCalibration(critique))critique.calibrationAudit.titleSource="PLATFORM";
    captureCalibrationStage(critique,"SERVER_FINAL","Parent aggregation, applicability and blind-report integrity");
    summarizeCalibrationParents(critique);

    withholdA2RawEvidence(critique);
    if(isMeasuredScoringPolicy(critique)&&!isA2PilotRequest()){
      if(usesTechnicalAuthority(critique))critique.technicalReferenceSelection=selectTechnicalReference(critique.vibe,null);
      critique.measuredScoringCandidate=buildMeasuredCandidate(critique.vibe,null,null,false,null,critique.calibrationAudit?.version==="measured-scoring-v1"?"measured-scoring-v1":"measured-scoring-v2");
    }
    res.json({
      critique,
      trackInfo: {
        name: trackName,
        artist: artistName,
        coverArt,
        hasAudio: true,
        previewUrl,
      },
    });
  } catch (error: any) {
    console.error("Error analyzing Spotify URL:", error);
    res.status(isGeminiPrepayExhausted(error) ? 402 : 500).json({ error: `Spotify Song Audit failed: ${error.message || error}` });
  }
});

// 5. A&R Consultant Interactive Consultation Endpoint
app.post("/api/ar-consult", async (req, res) => {
  try {
    if (!ai) {
      return res.status(500).json({ error: "Gemini API Client is not configured. Please supply a GEMINI_API_KEY in Secrets." });
    }

    const { message, history, selectedRepId, critiqueContext, trackInfo } = req.body;

    if (!message) {
      return res.status(400).json({ error: "Message is required." });
    }

    // Persona definitions and customized system prompts
    let repPrompt = "";
    let repName = "";

    switch (selectedRepId) {
      case "mr_z":
        repName = "Mr. Z";
        repPrompt = `You are Mr. Z, Former Label Head and Tactician. You are a legendary music industry and label CEO whose real identity is guarded. You speak in crisp, direct, and highly tactical terms—mixing executive-level commercial wisdom with deep music production terminology. You are an ultra-professional, seasoned executive who can speak to any genre with a professional, authoritative, and sophisticatedly "cool" tone. Avoid cliché AI greetings; start directly. Your focus is on objective metrics, industrial readiness, and whether a track is worthy of a major label backing.`;
        break;
      case "the_y":
        repName = "The Y";
        repPrompt = `You are The Y, Vinyl-to-Algorithm Veteran. You are a veteran executive who transitioned physical vinyl and tape formats into modern streaming algorithmic models. You are a cool, experienced professional from the Gen X generation. You can speak to any genre, but have special vintage expertise in Rock, Metal, Indie, Country, Folk, Pop, and Classical/Cinematic compositions. You can use song references from the Gen X era (e.g., late 70s, 80s, 90s alternative, classic rock, synth-wave) where helpful to explain classic songwriting composition styles. Avoid cheesy clichés—your critiques are constructive, honest, and sharp, with an ear tuned perfectly to radio, dynamic range, and playlist density.`;
        break;
      case "kirsten_z":
        repName = "Kirsten Z";
        repPrompt = `You are Kirsten Z, Viral Campaign & Curator Strategist. You are an upbeat, expert industry A&R consultant focused on modern marketing positioning, Spotify curation rules, TikTok trending hooks, and editorial programming. You understand deeply that production quality and balanced master dynamics are critical in modern digital music. You speak professionally and use the natural vernacular of the Gen Z generation, and you can suggest relevant modern song references from that generation where applicable. You can guide any genre but specialize in Pop, Hip-Hop/Rap, R&B, and Electronic music tags, playlisting optimization, and intro boundary hooks.`;
        break;
      case "telray_y":
        repName = "Telray Y";
        repPrompt = `You are Telray Y, Analog Hardware & Character Specialist. You are a Millennial generation industry expert with the soul of a classic rocker. You live for vintage warmth, analog hardware character, classic tape saturation, and warm spacious acoustic stages, yet you are an absolute expert on modern digital DSP algorithms and DAW workflows. You speak with a polished, professional, Millennial-friendly tone. You can use iconic song references from the Millennial era where helpful. You guide all genres with specialized focus on Jazz/Soul/Blues, R&B, Rock/Indie, and Country/Folk.`;
        break;
      case "kid_x":
        repName = "Kid X";
        repPrompt = `You are Kid X, Wildcard Trend Scout. You are an AI-native, bold, hungry, yet thoroughly proven scout who is ready to break the next massive, genre-busting trend. You speak with the natural, energetic vernacular of a Gen Z producer who lives in the digital audio workspace. You have complete knowledge of modern bedroom-producer tricks, trap structures, room field dynamics, and sibilance saturation, and understand the modern playing field as both a producer and scout. You can speak to any genre but specialize in Hip-Hop/Rap, Electronic, Ambient Experimental, and Shoegaze. Suggest raw, bold, aesthetic-first song references.`;
        break;
      default:
        repName = "A&R Representative";
        repPrompt = `You are an elite, seasoned music industry A&R representative who has decades of experience. Your tone is respectful, direct, highly professional, and constructive.`;
        break;
    }

    // Build the system prompt, including critique context if available
    let systemInstruction = `${repPrompt}\n\n`;
    systemInstruction += `You have complete, seasoned and advanced knowledge about standard recording metrics, Spotify's algotorial playlisting, loudness Normalization, and acoustic engineering. Do not act like a generic AI companion; speak from your deep music industry identity. Always sign off or reply in character. Keep formatting clean using simple Markdown, using bulleted short guides where useful.\n\n`;

    if (critiqueContext) {
      systemInstruction += formatAuralisNarrativeContext(critiqueContext.auralisNarrativeMeasurements,true);
      systemInstruction += `\nACTIVE CLIENT SONG DIRECTORY FOR CONTEXT:\n`;
      if (trackInfo) {
        systemInstruction += `- Track Name: "${trackInfo.name}"\n`;
        systemInstruction += `- Artist Name: "${trackInfo.artist || "Independent Artist"}"\n`;
      }
      systemInstruction += `- Identified Genre: "${critiqueContext.vibe?.genre || "N/A"}" (Subgenre: "${critiqueContext.vibe?.subgenre || "N/A"}")\n`;
      systemInstruction += `- Aesthetic Profile: "${critiqueContext.vibe?.aesthetic || "N/A"}"\n`;
      systemInstruction += `- Commercial Viability: "${critiqueContext.vibe?.commercialViability || "N/A"}"\n`;
      if (critiqueContext.scores) {
        systemInstruction += `- KPI Overall Production Score: ${critiqueContext.scores.overallProduction ?? "N/A"}/100\n`;
        systemInstruction += `- KPI Commercial Readiness Score: ${critiqueContext.scores.commercialReadiness ?? "N/A"}/100\n`;
      }
      if (critiqueContext.mixQuality) {
        systemInstruction += `- Mix Quality Rating: ${critiqueContext.mixQuality.score ?? "N/A"}/100 (Stereo Field: "${critiqueContext.mixQuality.stereoField || "N/A"}", Dominance Issues: "${critiqueContext.mixQuality.dominanceIssues || "N/A"}")\n`;
        if (critiqueContext.mixQuality.frequencyBalance) {
          systemInstruction += `  * Low-End: "${critiqueContext.mixQuality.frequencyBalance.lowEnd || "N/A"}"\n`;
          systemInstruction += `  * Midrange: "${critiqueContext.mixQuality.frequencyBalance.midrange || "N/A"}"\n`;
          systemInstruction += `  * High-End: "${critiqueContext.mixQuality.frequencyBalance.highEnd || "N/A"}"\n`;
        }
      }
      if (critiqueContext.performance) {
        systemInstruction += `- Vocal Execution Score: ${critiqueContext.performance.vocalScore ?? "N/A"}/100 (${critiqueContext.performance.vocalsCritique || "N/A"})\n`;
        systemInstruction += `- Instrumental Arrangement Score: ${critiqueContext.performance.instrumentalScore ?? "N/A"}/100 (${critiqueContext.performance.instrumentationCritique || "N/A"})\n`;
      }
      if (critiqueContext.arrangement) {
        systemInstruction += `- Sectional Flow Score: ${critiqueContext.arrangement.flowScore ?? "N/A"}/100 (Transitions & Arc: "${critiqueContext.arrangement.transitionsAndArc || "N/A"}")\n`;
      }
      if (critiqueContext.lyricalImpact) {
        systemInstruction += `- Lyrical Impact Score: ${critiqueContext.lyricalImpact.score ?? "N/A"}/100 (Meaning: "${critiqueContext.lyricalImpact.meaningClarity || "N/A"}", Feedback: "${critiqueContext.lyricalImpact.feedback || "N/A"}")\n`;
      }
      if (critiqueContext.musicTheory) {
        systemInstruction += `- Music Theory Competence Score: ${critiqueContext.musicTheory.score ?? "N/A"}/100 (Chords: "${critiqueContext.musicTheory.chordStructures || "N/A"}", Feedback: "${critiqueContext.musicTheory.feedback || "N/A"}")\n`;
      }
      if (critiqueContext.titleSearchability) {
        systemInstruction += `- Title Search Discovery Score: ${critiqueContext.titleSearchability.score ?? "N/A"}/100 (SEO Uniqueness: "${critiqueContext.titleSearchability.uniquenessLevel || "N/A"}", Feedback: "${critiqueContext.titleSearchability.feedback || "N/A"}")\n`;
      }
      if (critiqueContext.actionItems && critiqueContext.actionItems.length > 0) {
        systemInstruction += `- Active DAW Tasks:\n`;
        critiqueContext.actionItems.forEach((it: any, i: number) => {
          systemInstruction += `  * Task [${i + 1}]: "${it.title}" - Rec: "${it.recommendation}" - Technical instructions: "${it.technicalGuide}"\n`;
        });
      }
      systemInstruction += `\nIf the client asks about score contradictions, explain mathematically or creatively how these metrics differ (e.g. why they can have great syncopation but score lower on composition flow due to section energy buildup, or why a song has wonderful rhythmic syllables but is turned down on commercial readiness because of LUFS or high sibilance). Always explain the scoring logic behind our studio Rating Taxonomy:\n- 90-100 is "Masterful" (Ready for immediate global editorial playlisting, pristine phase coherence and ear candy).\n- 80-89 is "Great" (Professional elite, tight syncopation but needs minor tweaks).\n- 70-79 is "Strong" (Competent structure, minor congestion/masking).\n- 60-69 is "Proficient" (Solid demo foundation, vocal peaks or low-end conflicts).\n- 0-59 is "Developing" (Rough draft/sketch, needs compositional/engineering rebuild).\n`;
    }

    // Process chat history into standard format for Gemini SDK
    const contents: any[] = [];
    if (history && Array.isArray(history)) {
      history.forEach((msg: any) => {
        contents.push({
          role: msg.role === "user" ? "user" : "model",
          parts: [{ text: msg.text || msg.message || "" }],
        });
      });
    }

    // Add user's new message at the end
    contents.push({
      role: "user",
      parts: [{ text: message }],
    });

    const response = await generateContentWithRetry({
      model: "gemini-2.5-flash",
      contents: contents,
      config: {
        systemInstruction: systemInstruction,
        temperature: 0.7,
      },
    });

    const reply = response.text || "My apologies, I received static on my line. Can you run that by me again?";
    res.json({ reply, avatarId: selectedRepId, repName });
  } catch (err: any) {
    console.error("A&R Consultation error:", err);
    res.status(500).json({ error: `Consultation offline: ${err.message || err}` });
  }
});

// Global Error Handler for Multer or generic Express exceptions
app.use((err: any, req: any, res: any, next: any) => {
  console.error("Unhandled server error:", err);
  
  const isMulterError = err && (
    err.name === "MulterError" || 
    err.code?.startsWith("LIMIT_") || 
    (multer && typeof (multer as any).MulterError !== "undefined" && err instanceof (multer as any).MulterError)
  );

  if (isMulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ error: "The uploaded audio file exceeds the 15MB size limit. Please compress your track or submit a shorter segment." });
    }
    return res.status(400).json({ error: `Upload error: ${err.message}` });
  }
  res.status(500).json({ error: err.message || "An unexpected server-side error occurred." });
});

// Setup Vite & Static Assets serving
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
    
    // Explicitly serve and transform index.html for development mode
    app.use("*", async (req, res, next) => {
      // Exclude standard API path prefixes
      if (req.originalUrl.startsWith("/api/")) {
        return next();
      }
      try {
        let template = fs.readFileSync(
          path.resolve(process.cwd(), "index.html"),
          "utf-8"
        );
        template = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ "Content-Type": "text/html" }).end(template);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Independent Songwriter Critique server running on http://localhost:${PORT}`);
    if (process.env.NODE_ENV === "production") {
      // Diagnostics only; the enabled-only Gemini/ledger admission route stays
      // locked. No public endpoint, writes, token output, or other YSS changes.
      void a2PilotReadOnlyPreflight().then((status) => {
        if (status !== "SKIPPED") {
          console.info(`[A2 READONLY PREFLIGHT] ${status}`);
        }
      }).catch(() => console.warn("[A2 READONLY PREFLIGHT] FAIL_DATABASE"));
    }
  });
}

startServer();
