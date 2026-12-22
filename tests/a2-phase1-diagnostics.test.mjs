import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { analyzeEngineeringDiagnosticsInWorker } from "../src/lib/batchAudioWorker.ts";
import ExcelJS from "exceljs";
import { PerformanceObserver } from "node:perf_hooks";
import FFT from "fft.js";
import { analyzeStage1aMeterReference, analyzeStage2aSpectralPower, analyzeStage2b1LowFrequency, analyzeStage2b2Stereo, assembleStage2c1EngineeringEvidence, interpretStage2d1EngineeringEvidence, interpretStage2d3CrossMeasurementEvidence, runStage2c2aBrowserDiagnostics } from "../src/lib/liveAudioAnalyzer.ts";
import { appendA2ProvenanceToSourceDiagnostics } from "../src/lib/a2ScoringProvenance.ts";
import {
  describeLowEndGateFactors,
  inspectA2NarrativeConflicts,
  inspectA2VocalLayerEvidence,
  classifyA2VocalLayerAssertionSupport,
  getStreamingReadinessLineageRows,
  captureA2OriginalAssertionSnapshot,
  getSourceVerificationRows,
} from "../src/lib/sourceVerificationDiagnostics.ts";

const sourceEvidence = (kind, name, cue) =>
  typeof cue === "string" && cue.length >= 12 &&
  (kind === "KICK_DRUM" ? /\b(kick|bass drum)\b/i.test(name || "") :
   kind === "BASS_DRUM" ? /\bbass drum\b/i.test(name || "") :
   kind === "OTHER_NAMED_LOW_PERCUSSION");

const first = {
  kickLikePercussionRolePresent: true,
  lowTransientCertainty: "CLEAR",
  lowEndRolesIndependent: true,
  lowTransientSourceType: "KICK_DRUM",
  lowTransientSourceName: "kick drum",
  lowTransientAudibleCue: "A distinctly unpitched thud from the kick drum.",
  sustainedBassRolePresent: true,
  bassFoundationSourceType: "DEDICATED_BASS_INSTRUMENT",
};
const second = {
  percussionCertainty: "CLEAR",
  rolesIndependent: true,
  percussionType: "KICK_DRUM",
  percussionSourceName: "kick drum",
  percussionAudibleCue: "Clearly unpitched, separate kick drum impact.",
  bassFoundationType: "DEDICATED_BASS_INSTRUMENT",
};

const values = rows => Object.fromEntries(rows.map(row => [row.section + "/" + row.field, row.value]));

test("all twenty-five independent and source-validity checks pass for corroborated sources", () => {
  const before1 = structuredClone(first), before2 = structuredClone(second);
  const result = describeLowEndGateFactors(first, second, sourceEvidence);
  assert.equal(Object.keys(result.factors).length, 25);
  assert.ok(Object.values(result.factors).every(x => x === true));
  assert.deepEqual(result.failedChecks, []);
  assert.deepEqual(first, before1); assert.deepEqual(second, before2);
});
test("exact reason records independence failure despite matching drum and bass types", () => {
  const result = describeLowEndGateFactors(first, {...second, rolesIndependent: false}, sourceEvidence);
  assert.equal(result.factors.SECOND_PASS_PERCUSSION_TYPE_MATCH, true);
  assert.equal(result.factors.SECOND_PASS_BASS_TYPE_MATCH, true);
  assert.deepEqual(result.failedChecks, ["SECOND_PASS_ROLES_INDEPENDENT"]);
});
test("named percussion/cue failure is reported separately from source types", () => {
  const result = describeLowEndGateFactors(first, {...second, percussionSourceName: "low pulse"}, sourceEvidence);
  assert.equal(result.factors.SECOND_PASS_PERCUSSION_TYPE_MATCH, true);
  assert.ok(result.failedChecks.includes("SECOND_PASS_NAMED_PERCUSSION_EVIDENCE_VALID"));
  assert.ok(result.failedChecks.includes("SECOND_PASS_SOURCE_NAME_SPECIFIC"));
  assert.ok(result.failedChecks.includes("SECOND_PASS_SOURCE_NAME_MATCHES_PERCUSSION_TYPE"));
  assert.equal(result.failedChecks.includes("SECOND_PASS_PERCUSSION_TYPE_MATCH"), false);
});
test("cue that is too short is diagnosed without changing the positive source-name match", () => {
  const got = describeLowEndGateFactors(first, {...second, percussionAudibleCue:"short"}, sourceEvidence);
  assert.ok(got.failedChecks.includes("SECOND_PASS_NAMED_PERCUSSION_EVIDENCE_VALID"));
  assert.ok(got.failedChecks.includes("SECOND_PASS_AUDIBLE_CUE_AT_LEAST_12_CHARS"));
  assert.equal(got.factors.SECOND_PASS_SOURCE_NAME_MATCHES_PERCUSSION_TYPE, true);
});
test("absent audit fields are NOT_CAPTURED not inferred a source mismatch", () => {
  const result = describeLowEndGateFactors(first, null, sourceEvidence);
  assert.deepEqual(result.failedChecks, ["SECOND_PASS_AVAILABLE"]);
  assert.equal(result.factors.SECOND_PASS_PERCUSSION_TYPE_MATCH, null);
});

const genreAndMask = {
  vibe: {genre: "Folk / Singer-Songwriter",subgenre:"Folk Rock"},
  subMetricsCall1: {
    dynamicVariety: {commentary:"Electric guitars introduce bigger choruses, with active drumming and a guitar solo."},
    midrangeSpacing: {commentary:"There is no significant blurring or masking even in the denser chorus."},
  },
  mixQuality: {frequencyBalance:{midrange:"The distorted electric guitars can lead to some masking, particularly affecting vocal clarity."}},
};
test("Boston-like genre and masking contradictions are review flags, not new scores", () => {
  const input = structuredClone(genreAndMask);
  const got = inspectA2NarrativeConflicts(input);
  assert.equal(got.genreFlag, "REVIEW_FOLK_LABEL_VS_FULL_BAND_EVIDENCE");
  assert.equal(got.midrangeFlag, "REVIEW_PARENT_CHILD_MASKING_CONTRADICTION");
  assert.deepEqual(input, genreAndMask);
});
test("flags do not force a genre verdict on a folk acoustic song", () => {
  const got = inspectA2NarrativeConflicts({
    vibe: {genre:"Folk / Singer-Songwriter",subgenre:"Contemporary Folk"},
    subMetricsCall1:{dynamicVariety:{commentary:"Sparse acoustic guitar and vocal, no drum kit."}},
    mixQuality:{frequencyBalance:{midrange:"Clear balance between acoustic guitar and vocal."}},
  });
  assert.equal(got.genreFlag,"NO_DETERMINISTIC_CONTRADICTION_FLAG");
  assert.equal(got.midrangeFlag,"INSUFFICIENT_NARRATIVE_EVIDENCE");
});
test("midrange assertion absent does not invent a contradiction", () => {
  const got = inspectA2NarrativeConflicts({
    ...genreAndMask,
    mixQuality:{frequencyBalance:{midrange:"Guitars and vocals are clear."}},
  });
  assert.equal(got.midrangeFlag,"NO_DETERMINISTIC_CONTRADICTION_FLAG");
});
test("legacy reports distinguish missing diagnostics from negative findings", () => {
  const got=values(getSourceVerificationRows({}));
  assert.equal(got["Low-End Division/Precise gate checks captured"],"NOT_CAPTURED");
  assert.equal(got["A2 Key Detection/Browser provenance captured"],"NOT_CAPTURED");
  assert.equal(got["A2 Key Detection/Server key provenance captured"],"NOT_CAPTURED");
  assert.equal(got["Midrange Consistency/Parent/child review flag (not scored)"],"INSUFFICIENT_NARRATIVE_EVIDENCE");
  assert.equal(got["Genre Consistency/Evidence-only review flag (not scored)"],"INSUFFICIENT_GENRE_OR_INSTRUMENT_EVIDENCE");
});
test("negated electric guitars, drums, and guitar solo never trigger a false Folk/Rock review", () => {
  const input = {
    vibe:{genre:"Folk / Singer-Songwriter",subgenre:"Folk Rock"},
    subMetricsCall1:{dynamicVariety:{commentary:
      "There are no electric guitars, no drums and no distorted leads or guitar solo."}},
    mixQuality:{frequencyBalance:{midrange:
      "An acoustic guitar and solo vocal stay balanced, without distortion or masking."}},
  };
  const before=structuredClone(input);
  const got=inspectA2NarrativeConflicts(input);
  assert.equal(got.genreFlag,"NO_DETERMINISTIC_CONTRADICTION_FLAG");
  assert.deepEqual(got.genreSignals,["FOLK_FAMILY_OR_SUBGENRE"]);
  assert.deepEqual(input,before);
});
test("explicit instrument absence after a noun is not treated as rock evidence", () => {
  const input={
    vibe:{genre:"Folk / Singer-Songwriter",subgenre:"Contemporary Folk"},
    subMetricsCall1:{spaceAndDensity:{commentary:
      "Electric guitars are absent; drums are not audible; the guitar solo is missing."}},
  };
  const got=inspectA2NarrativeConflicts(input);
  assert.equal(got.genreFlag,"NO_DETERMINISTIC_CONTRADICTION_FLAG");
  assert.deepEqual(got.genreSignals,["FOLK_FAMILY_OR_SUBGENRE"]);
});
test("qualified positive instruments after 'but' remain reviewable", () => {
  const input={
    vibe:{genre:"Folk / Singer-Songwriter",subgenre:"Folk Rock"},
    subMetricsCall1:{dynamicVariety:{commentary:
      "No electric guitars in the intro, but distorted electric guitars, drums and a guitar solo drive the chorus."}},
  };
  assert.equal(inspectA2NarrativeConflicts(input).genreFlag,
    "REVIEW_FOLK_LABEL_VS_FULL_BAND_EVIDENCE");
});
test("absence language in one model commentary cannot negate a different source's positive cues", () => {
  const input={
    vibe:{genre:"Folk / Singer-Songwriter",subgenre:"Folk Rock"},
    subMetricsCall1:{
      dynamicVariety:{commentary:"There are no acoustic drum fills."},
      spaceAndDensity:{commentary:"Distorted electric guitars and kick drums drive the chorus with a guitar solo."},
    },
  };
  assert.equal(inspectA2NarrativeConflicts(input).genreFlag,
    "REVIEW_FOLK_LABEL_VS_FULL_BAND_EVIDENCE");
});
test("parent denial of masking does not conflict with child denial", () => {
  const input={
    mixQuality:{frequencyBalance:{midrange:"There is no significant masking of lead vocal or guitars."}},
    subMetricsCall1:{midrangeSpacing:{commentary:"There is no significant blurring or masking."}},
  };
  const got=inspectA2NarrativeConflicts(input);
  assert.equal(got.midrangeFlag,"NO_DETERMINISTIC_CONTRADICTION_FLAG");
  assert.deepEqual(got.midrangeSignals,["CHILD_DENIES_SIGNIFICANT_MASKING"]);
});
test("parent 'do not mask' or 'without masking' claims cannot be positive masking evidence", () => {
  for (const parent of [
    "The guitars do not mask the lead vocal.",
    "A polished mix without masking of vocal clarity.",
    "This approach prevents masking in the midrange.",
    "The vocal is not masked by the guitars.",
  ]) {
    const input={
      mixQuality:{frequencyBalance:{midrange:parent}},
      subMetricsCall1:{midrangeSpacing:{commentary:"No significant masking between lead and guitars."}},
    };
    const got=inspectA2NarrativeConflicts(input);
    assert.equal(got.midrangeFlag,"NO_DETERMINISTIC_CONTRADICTION_FLAG",parent);
  }
});
test("positive Boston parent masking and separately negated child masking remain flagged", () => {
  for (const child of [
    "There is no significant blurring or masking in the dense chorus.",
    "The lead vocal is not masked by distorted guitars.",
    "Vocals remain clear without any masking from the guitars.",
  ]) {
    const input={
      mixQuality:{frequencyBalance:{midrange:"Distorted guitars can lead to some masking of vocal clarity."}},
      subMetricsCall1:{midrangeSpacing:{commentary:child}},
    };
    assert.equal(inspectA2NarrativeConflicts(input).midrangeFlag,
      "REVIEW_PARENT_CHILD_MASKING_CONTRADICTION",child);
  }
});
test("missing genre and instrumentation are distinguished from a checked non-conflict", () => {
  for(const input of [
    {},
    {vibe:{genre:"Folk / Singer-Songwriter",subgenre:"Folk Rock"}},
    {vibe:{genre:"Folk / Singer-Songwriter",subgenre:"Folk Rock"},
      subMetricsCall1:{dynamicVariety:{commentary:"Warm and cinematic; uplifting mood."}}},
    {subMetricsCall1:{dynamicVariety:{commentary:"Electric guitars and drums with distortion."}}},
  ]) {
    const got=inspectA2NarrativeConflicts(input);
    assert.equal(got.genreFlag,"INSUFFICIENT_GENRE_OR_INSTRUMENT_EVIDENCE");
  }
  const present={
    vibe:{genre:"Folk / Singer-Songwriter",subgenre:"Contemporary Folk"},
    subMetricsCall1:{spaceAndDensity:{commentary:"Acoustic guitar and solo vocal, no drums."}},
  };
  assert.equal(inspectA2NarrativeConflicts(present).genreFlag,
    "NO_DETERMINISTIC_CONTRADICTION_FLAG");
});
test("legacy Source Diagnostics marks missing genre evidence, with no score mutation", () => {
  const legacy={vibe:{genre:"Folk / Singer-Songwriter",subgenre:"Folk Rock"}};
  const before=structuredClone(legacy);
  const rows=values(getSourceVerificationRows(legacy));
  assert.equal(rows["Genre Consistency/Evidence-only review flag (not scored)"],
    "INSUFFICIENT_GENRE_OR_INSTRUMENT_EVIDENCE");
  assert.equal(rows["Genre Consistency/Matched existing model descriptions"],
    "FOLK_FAMILY_OR_SUBGENRE");
  assert.deepEqual(legacy,before);
});
test("simulated ExcelJS export preserves missing/negated flags without inventing genre evidence", async() => {
  const critique={
    vibe:{genre:"Folk / Singer-Songwriter",subgenre:"Folk Rock"},
    subMetricsCall1:{dynamicVariety:{commentary:"No electric guitars and no drum kit or distorted guitar solo."},
      midrangeSpacing:{commentary:"No significant masking."}},
    mixQuality:{frequencyBalance:{midrange:"No significant masking of lead vocals."}},
  };
  const wb=new ExcelJS.Workbook(),sheet=wb.addWorksheet("Source Diagnostics");
  sheet.columns=[{header:"Metric",key:"section"},{header:"Diagnostic field",key:"field"},
    {header:"Recorded evidence / decision",key:"value"}];
  for(const row of getSourceVerificationRows(critique)) sheet.addRow(row);
  const disk=await wb.xlsx.writeBuffer();
  const checked=new ExcelJS.Workbook(); await checked.xlsx.load(disk);
  const found=[];
  checked.getWorksheet("Source Diagnostics").eachRow((row,i)=>{
    if(i>1) found.push({section:String(row.getCell(1).value),field:String(row.getCell(2).value),value:String(row.getCell(3).value)});
  });
  const v=values(found);
  assert.equal(v["Genre Consistency/Evidence-only review flag (not scored)"],
    "NO_DETERMINISTIC_CONTRADICTION_FLAG");
  assert.equal(v["Midrange Consistency/Parent/child review flag (not scored)"],
    "NO_DETERMINISTIC_CONTRADICTION_FLAG");
});
test("browser and server key provenance distinguishes detector estimate and constrained model echo", () => {
  const critique={
    ...genreAndMask,
    liveMetrics:{a2KeyDetectionProvenance:{
      detector:"ESSENTIA_JS_KEYEXTRACTOR_MONO",status:"DETECTED",estimatedKey:"F major",
      rawStrength:0.936,payloadKeyIncluded:true}},
    a2KeyServerProvenance:{receivedDetectedKey:"F major",
      mainCritiqueKeyConstrained:true,chordCallKeyConstrained:true,
      constrainedChordResponseKey:"F major",serverReappliedKey:true},
  };
  const before=structuredClone(critique);
  const got=values(getSourceVerificationRows(critique));
  assert.equal(got["A2 Key Detection/Browser estimated key"],"F major");
  assert.equal(got["A2 Key Detection/Raw detector strength (NOT confidence)"],"0.936");
  assert.equal(got["A2 Key Detection/Detected key included in upload"],"true");
  assert.equal(got["A2 Key Detection/Chord call constrained by supplied key"],"true");
  assert.equal(got["Genre Consistency/Evidence-only review flag (not scored)"],"REVIEW_FOLK_LABEL_VS_FULL_BAND_EVIDENCE");
  assert.deepEqual(critique,before);
});
test("real ExcelJS simulated Source Diagnostics export preserves all rows, note, and sanitized content", async () => {
  const critique={
    ...genreAndMask,
    subMetricsCall1:{...genreAndMask.subMetricsCall1,
      lowEndDivision:{applicable:false,commentary:"Diagnostic N/A",
        sourceVerification:{
          firstPassPercussionType:"KICK_DRUM",secondPassPercussionType:"KICK_DRUM",
          firstPassBassType:"DEDICATED_BASS_INSTRUMENT",secondPassBassType:"DEDICATED_BASS_INSTRUMENT",
          gateFactors:describeLowEndGateFactors(first,{...second, rolesIndependent:false},sourceEvidence).factors,
          firstPassPercussionName:"kick drum",secondPassPercussionName:"kick drum",
          firstPassPercussionCertainty:"CLEAR",secondPassPercussionCertainty:"CLEAR",
          firstPassRolesIndependent:true,secondPassRolesIndependent:false,
          specificRejectionReasons:["SECOND_PASS_ROLES_INDEPENDENT"],
          corroborated:false,rejectionReasons:["LISTENING_PASSES_DISAGREE"],
        }},
      a2ScoringProvenance:{
        spaceAndDensity:{rawEvidenceAccess:"RESTRICTED_INTERNAL_ONLY",
          rawCommentary:"UNSANITIZED_INTERNAL_MODEL_SECRET",
          rawQualityTier:"UNSANITIZED_INTERNAL_MODEL_SECRET"},
        midrangeSpacing:{rawEvidenceAccess:"RESTRICTED_INTERNAL_ONLY",
          rawCommentary:"UNSANITIZED_INTERNAL_MODEL_SECRET"},
      },
    },
    liveMetrics:{a2KeyDetectionProvenance:{detector:"ESSENTIA_JS_KEYEXTRACTOR_MONO",status:"DETECTED",
      estimatedKey:"F major",rawStrength:0.936,payloadKeyIncluded:true}},
    a2KeyServerProvenance:{receivedDetectedKey:"F major",mainCritiqueKeyConstrained:true,
      chordCallKeyConstrained:true,constrainedChordResponseKey:"F major",serverReappliedKey:true},
  };
  const before=structuredClone(critique);
  const report=new ExcelJS.Workbook();
  const ws=report.addWorksheet("Source Diagnostics");
  ws.columns=[{header:"Metric",key:"section"},{header:"Diagnostic field",key:"field"},{header:"Recorded evidence / decision",key:"value"}];
  for (const row of getSourceVerificationRows(critique)) ws.addRow(row);
  const noteIndex=ws.rowCount+1;
  ws.getCell("A"+noteIndex).value="NOT_CAPTURED means missing provenance, not proof of absence.";
  ws.mergeCells("A"+noteIndex+":C"+noteIndex);
  // Exercise the exact A2 provenance append function used in the production workbook.
  appendA2ProvenanceToSourceDiagnostics(ws, critique);
  const bytes=await report.xlsx.writeBuffer();
  const loaded=new ExcelJS.Workbook();
  await loaded.xlsx.load(bytes);
  const out=loaded.getWorksheet("Source Diagnostics");
  const restored=[];
  out.eachRow((row,index) => {if(index>1&&index<noteIndex) restored.push({section:String(row.getCell(1).value),
    field:String(row.getCell(2).value),value:String(row.getCell(3).value)});});
  const got=values(restored);
  assert.equal(got["Low-End Division/Gate check: SECOND_PASS_ROLES_INDEPENDENT"],"false");
  assert.equal(got["Low-End Division/Second-pass role independence"],"false");
  assert.equal(got["Low-End Division/Second-pass named percussion source"],"kick drum");
  assert.equal(got["Low-End Division/Precise failed checks"],"SECOND_PASS_ROLES_INDEPENDENT");
  assert.equal(got["Midrange Consistency/Parent/child review flag (not scored)"],"REVIEW_PARENT_CHILD_MASKING_CONTRADICTION");
  assert.equal(got["A2 Key Detection/Server-received detected key"],"F major");
  assert.match(String(out.getCell("A"+noteIndex).value),/NOT_CAPTURED/);
  assert.ok(noteIndex>23,"note is located after expanded diagnostics");
  assert.deepEqual(critique,before);
  const all=JSON.stringify(restored);
  assert.doesNotMatch(all,/UNSANITIZED_INTERNAL_MODEL_SECRET|rawQualityTier|rawCommentary/i);
  assert.doesNotMatch(JSON.stringify(loaded.getWorksheet("Source Diagnostics").getSheetValues()),
    /UNSANITIZED_INTERNAL_MODEL_SECRET/);

});
test("A2 original assertion snapshot flags Boston-style vocal Folk and midrange conflicts without changing critique", () => {
  const critique = {
    ...structuredClone(genreAndMask),
    performance: {
      vocalApplicable: true,
      vocalsCritique: "Layered backing harmonies blend with the lead in the chorus.",
    },
    subMetricsCall3: {vocalTrackingSubs: {vocalLayerFit: {
      applicable:false, qualityTier:"PROFESSIONAL_HIGH",
      backingVocalLayersPresent:false, commentary:"No distinct backing layers are audible.",
    }}},
  };
  const before=structuredClone(critique);
  const snapshot=captureA2OriginalAssertionSnapshot(critique);
  assert.deepEqual(critique,before);
  assert.equal(snapshot.captureStage,"SERVER_PRE_RECONCILIATION");
  assert.equal(snapshot.version,1);
  assert.equal(snapshot.originalVocalTrackGenreFlag,"REVIEW_FOLK_LABEL_VS_FULL_BAND_EVIDENCE");
  assert.equal(snapshot.originalGenreFlag,"REVIEW_FOLK_LABEL_VS_FULL_BAND_EVIDENCE");
  assert.equal(snapshot.originalMidrangeFlag,"REVIEW_PARENT_CHILD_MASKING_CONTRADICTION");
  assert.equal(snapshot.originalMidrangeTier,"NOT_CAPTURED"); // Unspecified in this fixture.
  assert.equal(snapshot.vocalLayerEvidenceStatus,"ABSENT_SINGLE_PASS_UNVERIFIED");
  assert.equal(snapshot.vocalLayerCrossPassFlag,"REVIEW_CONFLICTING_LAYER_ASSERTIONS");
  assert.deepEqual(snapshot.vocalLayerCrossPassSignals,["MAIN_CRITIQUE_DESCRIBES_BACKING_LAYERS"]);
  assert.equal(Object.isFrozen(snapshot),true);
  assert.equal(Object.isFrozen(snapshot.originalGenreSignals),true);
  assert.equal(Object.isFrozen(snapshot.originalMidrangeSignals),true);
  assert.equal(Object.isFrozen(snapshot.vocalLayerCrossPassSignals),true);
});

test("T01_B-style Rock plus Call 3 backing layers produces single-pass status, no invented disagreement", () => {
  const critique={
    vibe:{genre:"Rock",subgenre:"Heritage Rock / Mainstream Rock"},
    performance:{vocalApplicable:true,vocalsCritique:"The backing harmonies lift the chorus."},
    subMetricsCall1:{spaceAndDensity:{commentary:"Electric guitars, drum kit and driving bass in a dense chorus."},
      midrangeSpacing:{qualityTier:"PROFESSIONAL_HIGH",commentary:"Elements are broadly clear."}},
    mixQuality:{frequencyBalance:{midrange:"Strong low-mid energy remains noticeable."}},
    subMetricsCall3:{vocalTrackingSubs:{vocalLayerFit:{backingVocalLayersPresent:true,
      applicable:true,qualityTier:"PROFESSIONAL_HIGH"}}},
  };
  const snapshot=captureA2OriginalAssertionSnapshot(critique);
  assert.equal(snapshot.originalVocalTrackGenreFlag,"NO_DETERMINISTIC_CONTRADICTION_FLAG");
  assert.equal(snapshot.originalMidrangeTier,"PROFESSIONAL_HIGH");
  assert.equal(snapshot.vocalLayerEvidenceStatus,"PRESENT_SINGLE_PASS_UNVERIFIED");
  assert.equal(snapshot.vocalLayerCrossPassFlag,"NO_DETERMINISTIC_LAYER_CONTRADICTION_FLAG");
  assert.deepEqual(snapshot.vocalLayerCrossPassSignals,["MAIN_CRITIQUE_DESCRIBES_BACKING_LAYERS"]);
});

test("the main critique, not a Call 3 self-justification, is the independent vocal-layer reference", () => {
  const input={
    performance:{vocalsCritique:"The lead voice is steady and clear."},
    subMetricsCall3:{vocalTrackingSubs:{vocalLayerFit:{
      backingVocalLayersPresent:true,commentary:"Backing harmonies lift the chorus."}}},
  };
  assert.equal(inspectA2VocalLayerEvidence(input).crossPassFlag,
    "INSUFFICIENT_CROSS_PASS_LAYER_EVIDENCE");
});

test("explicit cross-pass denial conflicts with positive Call 3, but matched absence does not", () => {
  const make = presence => ({
    performance:{vocalsCritique:"There are no backing vocals or vocal harmonies."},
    subMetricsCall3:{vocalTrackingSubs:{vocalLayerFit:{backingVocalLayersPresent:presence}}},
  });
  assert.equal(inspectA2VocalLayerEvidence(make(true)).crossPassFlag,
    "REVIEW_CONFLICTING_LAYER_ASSERTIONS");
  const negative=inspectA2VocalLayerEvidence(make(false));
  assert.equal(negative.crossPassFlag,"NO_DETERMINISTIC_LAYER_CONTRADICTION_FLAG");
  assert.deepEqual(negative.crossPassSignals,["MAIN_CRITIQUE_EXPLICITLY_DENIES_BACKING_LAYERS"]);
  assert.equal(negative.status,"ABSENT_SINGLE_PASS_UNVERIFIED");
});

test("postposed absence is recognized, while speculative language is insufficient", () => {
  const make=phrase=>({
    performance:{vocalsCritique:phrase},
    subMetricsCall3:{vocalTrackingSubs:{vocalLayerFit:{backingVocalLayersPresent:true}}},
  });
  assert.equal(inspectA2VocalLayerEvidence(make("Backing vocals are absent.")).crossPassFlag,
    "REVIEW_CONFLICTING_LAYER_ASSERTIONS");
  assert.equal(inspectA2VocalLayerEvidence(make("The lead may perhaps be doubled.")).crossPassFlag,
    "INSUFFICIENT_CROSS_PASS_LAYER_EVIDENCE");
  // An ambiguous cross-pass statement is not interpreted as ground truth.
  assert.equal(inspectA2VocalLayerEvidence(make("There are no backing vocals; yet backing harmonies rise in the chorus.")).crossPassFlag,
    "AMBIGUOUS_CROSS_PASS_LAYER_DESCRIPTIONS");
});

test("hedged backing-layer language never becomes a categorical cross-pass assertion", () => {
  const uncertain = [
    "There may be backing harmonies behind the lead.",
    "Possibly backing vocals enter in the chorus.",
    "Backing vocals might be present in the chorus.",
    "The mix suggests vocal doubling in spots.",
    "Vocal harmonies are perhaps audible.",
    "There might be no backing vocals at all.",
    "The singer may not have backing vocals.",
  ];
  for (const phrase of uncertain) {
    for (const present of [true, false]) {
      const input = {
        performance: { vocalsCritique: phrase },
        subMetricsCall3: { vocalTrackingSubs: { vocalLayerFit: { backingVocalLayersPresent: present } } },
      };
      const got = inspectA2VocalLayerEvidence(input);
      assert.equal(got.crossPassFlag, "INSUFFICIENT_CROSS_PASS_LAYER_EVIDENCE", phrase);
      assert.deepEqual(got.crossPassSignals, [], phrase);
    }
  }
  const definite = {
    performance: { vocalsCritique: "The chorus clearly features backing harmonies." },
    subMetricsCall3: { vocalTrackingSubs: { vocalLayerFit: { backingVocalLayersPresent: false } } },
  };
  assert.equal(inspectA2VocalLayerEvidence(definite).crossPassFlag,
    "REVIEW_CONFLICTING_LAYER_ASSERTIONS");
});

test("legacy missing Call 3 and solo-vocal cases never invent a confirmed presence decision", () => {
  assert.equal(inspectA2VocalLayerEvidence({}).status,"NOT_CAPTURED");
  assert.equal(inspectA2VocalLayerEvidence({}).crossPassFlag,
    "INSUFFICIENT_CROSS_PASS_LAYER_EVIDENCE");
  const solo={performance:{vocalApplicable:true,vocalsCritique:"No backing vocals."},
    subMetricsCall3:{vocalTrackingSubs:{vocalLayerFit:{backingVocalLayersPresent:false,applicable:false,score:0}}}};
  const before=structuredClone(solo);
  assert.equal(captureA2OriginalAssertionSnapshot(solo).vocalLayerEvidenceStatus,
    "ABSENT_SINGLE_PASS_UNVERIFIED");
  assert.equal(solo.subMetricsCall3.vocalTrackingSubs.vocalLayerFit.applicable,false);
  assert.equal(solo.subMetricsCall3.vocalTrackingSubs.vocalLayerFit.score,0);
  assert.deepEqual(solo,before);
});

test("known instrumental, missing vocalist status, and missing instrument evidence remain unverified", () => {
  const make=vocalApplicable=>({
    performance:{vocalApplicable},
    vibe:{genre:"Folk / Singer-Songwriter",subgenre:"Folk Rock"},
    subMetricsCall1:{midrangeSpacing:{qualityTier:"PROFESSIONAL_HIGH"}},
  });
  for(const input of [make(false),make(undefined)]) {
    const v=captureA2OriginalAssertionSnapshot(input);
    assert.equal(v.originalVocalTrackGenreFlag,"NOT_CONFIRMED_VOCAL_TRACK");
    assert.equal(v.originalGenreFlag,"INSUFFICIENT_GENRE_OR_INSTRUMENT_EVIDENCE");
    assert.equal(v.originalMidrangeFlag,"INSUFFICIENT_NARRATIVE_EVIDENCE");
  }
});

test("original snapshot survives browser DSP overwrites of child and parent commentary", () => {
  const critique={...structuredClone(genreAndMask),
    performance:{vocalApplicable:true,vocalsCritique:"The chorus contains layered backing harmonies."},
    subMetricsCall3:{vocalTrackingSubs:{vocalLayerFit:{backingVocalLayersPresent:false,score:0,applicable:false}}},
  };
  critique.subMetricsCall1.midrangeSpacing.qualityTier="PROFESSIONAL_HIGH";
  critique.subMetricsCall1.midrangeSpacing.score=88;
  critique.a2OriginalAssertionSnapshot=captureA2OriginalAssertionSnapshot(critique);
  const frozenCopy=structuredClone(critique.a2OriginalAssertionSnapshot);
  critique.subMetricsCall1.midrangeSpacing.score=76;
  critique.subMetricsCall1.midrangeSpacing.commentary="The measured midrange is congested; masking is audible.";
  critique.mixQuality.frequencyBalance.midrange="The measured midrange is constricted.";
  const rows=values(getSourceVerificationRows(critique));
  assert.equal(rows["A2 Original Assertions/Original parent/child midrange review flag (not scored)"],
    "REVIEW_PARENT_CHILD_MASKING_CONTRADICTION");
  assert.equal(rows["Midrange Consistency/Parent/child review flag (not scored)"],
    "NO_DETERMINISTIC_CONTRADICTION_FLAG");
  assert.equal(rows["A2 Original Assertions/Original model Midrange Spacing qualityTier"],
    "PROFESSIONAL_HIGH");
  assert.equal(rows["A2 Original Assertions/Original vocal-layer cross-pass review flag (not scored)"],
    "REVIEW_CONFLICTING_LAYER_ASSERTIONS");
  assert.deepEqual(critique.a2OriginalAssertionSnapshot,frozenCopy);
  assert.equal(critique.subMetricsCall1.midrangeSpacing.score,76);
});

test("real legacy critique has no original snapshot, even when current consistency flags are available", () => {
  const old={...structuredClone(genreAndMask),
    performance:{vocalApplicable:true,vocalsCritique:"Strong lead singer with harmonies."},
    subMetricsCall3:{vocalTrackingSubs:{vocalLayerFit:{backingVocalLayersPresent:false,applicable:false,score:0}}},
  };
  const rows=values(getSourceVerificationRows(old));
  assert.equal(rows["Genre Consistency/Evidence-only review flag (not scored)"],
    "REVIEW_FOLK_LABEL_VS_FULL_BAND_EVIDENCE");
  assert.equal(rows["A2 Original Assertions/Immutable pre-reconciliation capture"],"NOT_CAPTURED");
  assert.equal(rows["A2 Original Assertions/Original genre review flag (not scored)"],"NOT_CAPTURED");
  assert.equal(rows["A2 Original Assertions/Original vocal-layer presence status (single pass)"],"NOT_CAPTURED");
  assert.equal(rows["A2 Original Assertions/Original parent/child midrange review flag (not scored)"],
    "NOT_CAPTURED");
  assert.equal(rows["Vocal Layer Fit/Current single-pass presence status (not corroborated)"],
    "ABSENT_SINGLE_PASS_UNVERIFIED");
});

test("paired Boston fixtures can compare independent, controlled snapshots without contaminating the server", () => {
  const pair=[
    {fixture:"BOSTON_CLEAN",critique:{...structuredClone(genreAndMask),
      performance:{vocalApplicable:true,vocalsCritique:"Subtle backing harmonies support the chorus."},
      subMetricsCall3:{vocalTrackingSubs:{vocalLayerFit:{backingVocalLayersPresent:false}}}}},
    {fixture:"T01_B",critique:{
      vibe:{genre:"Rock",subgenre:"Heritage Rock / Mainstream Rock"},
      performance:{vocalApplicable:true,vocalsCritique:"Backing harmonies remain discernible."},
      subMetricsCall3:{vocalTrackingSubs:{vocalLayerFit:{backingVocalLayersPresent:true}}},
    }},
  ];
  const captured=pair.map(x=>({fixture:x.fixture,snapshot:captureA2OriginalAssertionSnapshot(x.critique)}));
  assert.deepEqual(captured.map(x=>x.snapshot.vocalLayerEvidenceStatus),
    ["ABSENT_SINGLE_PASS_UNVERIFIED","PRESENT_SINGLE_PASS_UNVERIFIED"]);
  assert.deepEqual(captured.map(x=>x.snapshot.originalVocalTrackGenreFlag),
    ["REVIEW_FOLK_LABEL_VS_FULL_BAND_EVIDENCE","INSUFFICIENT_GENRE_OR_INSTRUMENT_EVIDENCE"]);
  // Pair membership is benchmark-only; the runtime helpers accept no track identity.
  const source=String(inspectA2VocalLayerEvidence)+String(captureA2OriginalAssertionSnapshot);
  assert.doesNotMatch(source,/BOSTON_CLEAN|T01_B|More Than a Feeling/i);
});

test("ExcelJS roundtrip exports only controlled original assertion codes and no raw commentary", async()=>{
  const rawMarker="UNSANITIZED_INTERNAL_MODEL_SECRET";
  const critique={
    ...structuredClone(genreAndMask),
    performance:{vocalApplicable:true,vocalsCritique:"Backing harmonies support the chorus."},
    subMetricsCall3:{vocalTrackingSubs:{vocalLayerFit:{
      backingVocalLayersPresent:false,score:0,applicable:false}}},
  };
  critique.subMetricsCall1.midrangeSpacing.qualityTier="PROFESSIONAL_HIGH";
  critique.a2OriginalAssertionSnapshot=captureA2OriginalAssertionSnapshot(critique);
  critique.subMetricsCall1.a2ScoringProvenance={midrangeSpacing:{
    rawQualityTier:rawMarker,rawCommentary:rawMarker,rawEvidenceAccess:"RESTRICTED_INTERNAL_ONLY"}};
  const original=structuredClone(critique);
  const wb=new ExcelJS.Workbook(),sheet=wb.addWorksheet("Source Diagnostics");
  sheet.columns=[{header:"Metric",key:"section"},{header:"Diagnostic field",key:"field"},
    {header:"Recorded evidence / decision",key:"value"}];
  for(const row of getSourceVerificationRows(critique))sheet.addRow(row);
  const note=sheet.rowCount+1;sheet.getCell("A"+note).value="NOT_CAPTURED is missing evidence.";
  sheet.mergeCells("A"+note+":C"+note);
  appendA2ProvenanceToSourceDiagnostics(sheet,critique);
  const bytes=await wb.xlsx.writeBuffer();const read=new ExcelJS.Workbook();await read.xlsx.load(bytes);
  const retrieved=[];read.getWorksheet("Source Diagnostics").eachRow((row,i)=>{
    if(i>1 && i<note)retrieved.push({section:String(row.getCell(1).value),
      field:String(row.getCell(2).value),value:String(row.getCell(3).value)});
  });
  const v=values(retrieved);
  assert.equal(v["A2 Original Assertions/Immutable pre-reconciliation capture"],"PRESENT");
  assert.equal(v["A2 Original Assertions/Original parent/child midrange review flag (not scored)"],
    "REVIEW_PARENT_CHILD_MASKING_CONTRADICTION");
  assert.equal(v["A2 Original Assertions/Original vocal-layer cross-pass review flag (not scored)"],
    "REVIEW_CONFLICTING_LAYER_ASSERTIONS");
  assert.equal(v["A2 Original Assertions/Original model Midrange Spacing qualityTier"],
    "PROFESSIONAL_HIGH");
  assert.doesNotMatch(JSON.stringify(read.worksheets.map(w=>w.getSheetValues())),
    /UNSANITIZED_INTERNAL_MODEL_SECRET|rawQualityTier|rawCommentary/i);
  assert.deepEqual(critique,original);
});

test("malformed or attacker-injected snapshot strings fail closed to NOT_CAPTURED", () => {
  const dirty={a2OriginalAssertionSnapshot:{
    captureStage:"SERVER_PRE_RECONCILIATION",version:1,
    originalGenreFlag:"UNSANITIZED_INTERNAL_MODEL_SECRET",
    originalGenreSignals:["UNSANITIZED_INTERNAL_MODEL_SECRET"],
    originalMidrangeTier:"UNSANITIZED_INTERNAL_MODEL_SECRET",
    vocalLayerCrossPassFlag:"UNSANITIZED_INTERNAL_MODEL_SECRET",
  }};
  const rows=values(getSourceVerificationRows(dirty));
  for(const key of [
    "Original genre review flag (not scored)",
    "Original genre assertion codes",
    "Original model Midrange Spacing qualityTier",
    "Original vocal-layer cross-pass review flag (not scored)",
  ])assert.equal(rows["A2 Original Assertions/"+key],"NOT_CAPTURED");
  assert.doesNotMatch(JSON.stringify(getSourceVerificationRows(dirty)),/UNSANITIZED_INTERNAL_MODEL_SECRET/);
});

test("static integration guard proves pre-reconciliation capture stays on A2 upload route only", async()=>{
  const server=await readFile("server.ts","utf8");
  assert.match(server,/import \{ describeLowEndGateFactors, captureA2OriginalAssertionSnapshot \}/);
  const inserted=/if \(isA2PilotRequest\(\)\) \{\s*parsedCritique\.a2OriginalAssertionSnapshot = captureA2OriginalAssertionSnapshot\(parsedCritique\);\s*\}\s*reconcileParentScores\(parsedCritique\);\s*if\(usesEvidenceCalibration\(parsedCritique\)\)\{applyCalibrationReconciledEvidence\(parsedCritique\);refreshCalibrationParents\(parsedCritique\);\}/g;
  assert.equal([...server.matchAll(inserted)].length,1);
  assert.ok(server.indexOf("captureA2OriginalAssertionSnapshot(parsedCritique)")<
    server.indexOf("reconcileParentScores(parsedCritique)"));
  assert.ok(server.indexOf("const subMetricsCall3 = await performSubMetricsCall3(") <
    server.indexOf("captureA2OriginalAssertionSnapshot(parsedCritique)"),
    "capture follows the existing Call 3 applicability handling");
  assert.match(server,/await finishA2PilotIfActive\(\);\s*withholdA2RawEvidence\(parsedCritique\);/);
  assert.match(server,/if \(!percussionPresent \|\| !bassPresent \|\| !corroborated\)/);
  assert.match(server,/if \(vocals\?\.vocalLayerFit && vocals\.vocalLayerFit\.backingVocalLayersPresent === false\)/);
});

test("production source retains the authoritative gates and uses diagnostics only after model results", async()=>{
  const server=await readFile("server.ts","utf8");
  const client=await readFile("src/App.tsx","utf8");
  const exporter=await readFile("src/components/CritiqueDisplay.tsx","utf8");
  assert.match(server,/if \(!percussionPresent \|\| !bassPresent \|\| !corroborated\)/);
  assert.match(server,/const gateDiagnostics = describeLowEndGateFactors\(lowEnd, audit, hasSpecificLowPercussionEvidence\)/);
  assert.match(server,/lowEnd\.sourceVerification = \{/);
  assert.match(server,/if \(detectedKey && chordKeyAnalysis\) chordKeyAnalysis\.keySignature = detectedKey;/);
  assert.match(client,/a2KeyDetectionProvenance/);
  assert.match(client,/payloadKeyIncluded = true/);
  assert.match(exporter,/const sourceNoteRow = wsSourceDiagnostics\.rowCount \+ 1;/);
  assert.doesNotMatch(exporter,/mergeCells\("A23:C23"\)/);
});


test("Cars-style stereo-field evidence flags Call 3 false absence without changing scores", () => {
  const critique = {
    performance: { vocalApplicable: true, vocalsCritique: "The lead vocal is well centered." },
    mixQuality: { stereoField: "Backing vocals are spread effectively, enhancing the chorus sections without cluttering the center." },
    subMetricsCall3: { vocalTrackingSubs: { vocalLayerFit: {
      backingVocalLayersPresent: false, applicable: false, score: 0,
      commentary: "Not applicable: no distinct backing layer is established.",
    } } },
  };
  const original = structuredClone(critique);
  const result = inspectA2VocalLayerEvidence(critique);
  assert.equal(result.status, "ABSENT_SINGLE_PASS_UNVERIFIED");
  assert.equal(result.crossPassFlag, "REVIEW_CONFLICTING_LAYER_ASSERTIONS");
  assert.deepEqual(result.crossPassSignals, ["MAIN_STEREO_DESCRIBES_BACKING_LAYERS"]);
  const snapshot = captureA2OriginalAssertionSnapshot(critique);
  assert.equal(snapshot.vocalLayerCrossPassFlag, "REVIEW_CONFLICTING_LAYER_ASSERTIONS");
  const rows = values(getSourceVerificationRows({
    ...critique, a2OriginalAssertionSnapshot: snapshot,
  }));
  assert.equal(rows["A2 Original Assertions/Original vocal-layer assertion codes"],
    "MAIN_STEREO_DESCRIBES_BACKING_LAYERS");
  assert.equal(rows["Vocal Layer Fit/Current cross-pass assertion review flag (not scored)"],
    "REVIEW_CONFLICTING_LAYER_ASSERTIONS");
  assert.deepEqual(critique, original);
  assert.equal(critique.subMetricsCall3.vocalTrackingSubs.vocalLayerFit.applicable, false);
  assert.equal(critique.subMetricsCall3.vocalTrackingSubs.vocalLayerFit.score, 0);
});

test("stereo evidence remains negation-aware, hedge-aware and diagnostic-only", () => {
  const evaluate = (stereoField, present = false, vocalsCritique = "The lead is centered.") =>
    inspectA2VocalLayerEvidence({
      performance: { vocalsCritique },
      mixQuality: { stereoField },
      subMetricsCall3: { vocalTrackingSubs: { vocalLayerFit: {
        backingVocalLayersPresent: present, applicable: present, score: present ? 88 : 0,
      } } },
    });
  for (const phrase of [
    "There may be backing vocals spread to the sides.",
    "Possibly backing vocals widen the chorus.",
    "The stereo image suggests vocal doubling.",
    "Backing harmonies might be audible.",
  ]) {
    const got = evaluate(phrase);
    assert.equal(got.crossPassFlag, "INSUFFICIENT_CROSS_PASS_LAYER_EVIDENCE", phrase);
    assert.deepEqual(got.crossPassSignals, [], phrase);
  }
  const denied = evaluate("No backing vocals are audible.");
  assert.equal(denied.crossPassFlag, "NO_DETERMINISTIC_LAYER_CONTRADICTION_FLAG");
  assert.deepEqual(denied.crossPassSignals, ["MAIN_STEREO_EXPLICITLY_DENIES_BACKING_LAYERS"]);
  assert.equal(evaluate("Backing vocals are absent.", true).crossPassFlag,
    "REVIEW_CONFLICTING_LAYER_ASSERTIONS");
  const both = evaluate("Backing vocals widen the chorus.",
    false, "No backing vocals are present in the main vocal.");
  assert.equal(both.crossPassFlag, "AMBIGUOUS_CROSS_PASS_LAYER_DESCRIPTIONS");
  assert.deepEqual(both.crossPassSignals, [
    "MAIN_CRITIQUE_EXPLICITLY_DENIES_BACKING_LAYERS",
    "MAIN_STEREO_DESCRIBES_BACKING_LAYERS",
  ]);
  const selfReference = {
    performance: { vocalsCritique: "The lead voice is centered." },
    mixQuality: { stereoField: "The guitars are panned wide." },
    subMetricsCall3: { vocalTrackingSubs: { vocalLayerFit: {
      backingVocalLayersPresent: false,
      commentary: "Backing harmonies blend perfectly with the lead.",
    } } },
  };
  assert.equal(inspectA2VocalLayerEvidence(selfReference).crossPassFlag,
    "INSUFFICIENT_CROSS_PASS_LAYER_EVIDENCE");
});


test("A2 diagnostic coverage never recasts missing audits as instrument absence", () => {
  const noAudit = describeLowEndGateFactors(first, null, sourceEvidence);
  const capture = {
    subMetricsCall1: { lowEndDivision: { applicable: false,
      sourceVerification: { gateFactors: noAudit.factors, specificRejectionReasons: noAudit.failedChecks } } },
  };
  const before = structuredClone(capture);
  const got = values(getSourceVerificationRows(capture));
  assert.equal(got["Low-End Division/Gate evidence coverage (not an applicability verdict)"], "ALL_25_CHECK_SLOTS_RECORDED");
  assert.equal(got["Low-End Division/Second-pass presence (not proof of instrument absence)"], "UNAVAILABLE");
  assert.match(got["Low-End Division/Gate factors true / false / unknown"], /^\d+ \/ \d+ \/ \d+$/);
  assert.equal(got["Low-End Division/Factor/decision review flag (not scored)"],
    "NO_DETERMINISTIC_FACTOR_DECISION_CONFLICT");
  assert.deepEqual(capture, before);
  const legacy = values(getSourceVerificationRows({
    subMetricsCall1: { lowEndDivision: { applicable: false } },
  }));
  assert.equal(legacy["Low-End Division/Gate evidence coverage (not an applicability verdict)"], "NOT_CAPTURED");
  assert.equal(legacy["Low-End Division/Gate factors true / false / unknown"], "NOT_CAPTURED");
  assert.equal(legacy["Low-End Division/Factor/decision review flag (not scored)"], "NOT_CAPTURED");
});

test("A2 low-end review flag reports contradictions without changing actual applicability", () => {
  const factors = describeLowEndGateFactors(first, { ...second, rolesIndependent: false }, sourceEvidence);
  const c = { subMetricsCall1: { lowEndDivision: { applicable: true,
    sourceVerification: { gateFactors: factors.factors, specificRejectionReasons: factors.failedChecks } } } };
  const prior = structuredClone(c);
  const got = values(getSourceVerificationRows(c));
  assert.equal(got["Low-End Division/Factor/decision review flag (not scored)"],
    "REVIEW_APPLICABLE_WITH_UNVERIFIED_DIAGNOSTIC_FACTORS");
  assert.equal(c.subMetricsCall1.lowEndDivision.applicable, true);
  assert.deepEqual(c, prior);
});

test("A2 all-true low-end diagnostic factors flag conflicting final N/A only", () => {
  const factors = describeLowEndGateFactors(first, second, sourceEvidence);
  const sample = { subMetricsCall1: { lowEndDivision: { applicable: false,
    sourceVerification: { gateFactors: factors.factors, specificRejectionReasons: [] } } } };
  const before = structuredClone(sample);
  const got = values(getSourceVerificationRows(sample));
  assert.equal(got["Low-End Division/Factor/decision review flag (not scored)"],
    "REVIEW_NOT_APPLICABLE_DESPITE_ALL_DIAGNOSTIC_FACTORS_TRUE");
  assert.equal(sample.subMetricsCall1.lowEndDivision.applicable, false);
  assert.deepEqual(sample, before);
});

test("A2 vocal presence review distinguishes contradictory gates from true instrumental N/A", () => {
  const example = (present, applicable, vocalApplicable = true) => ({
    performance: { vocalApplicable },
    subMetricsCall3: { vocalTrackingSubs: { vocalLayerFit: {
      backingVocalLayersPresent: present, applicable,
      sourceVerification: { rawLayerPresence: present, decisionSource: "CALL3_SINGLE_LISTEN" },
    } } },
  });
  const missing = values(getSourceVerificationRows({}));
  assert.equal(missing["Vocal Layer Fit/Presence versus final applicability review (not scored)"], "NOT_CAPTURED");
  const absentButApplicable = example(false, true);
  const original = structuredClone(absentButApplicable);
  assert.equal(values(getSourceVerificationRows(absentButApplicable))[
    "Vocal Layer Fit/Presence versus final applicability review (not scored)"],
    "REVIEW_ABSENT_LAYER_MARKED_APPLICABLE");
  assert.deepEqual(absentButApplicable, original);
  assert.equal(values(getSourceVerificationRows(example(true, false)))[
    "Vocal Layer Fit/Presence versus final applicability review (not scored)"],
    "REVIEW_PRESENT_LAYER_MARKED_NOT_APPLICABLE");
  assert.equal(values(getSourceVerificationRows(example(true, false, false)))[
    "Vocal Layer Fit/Presence versus final applicability review (not scored)"],
    "VOCAL_PERFORMANCE_NOT_APPLICABLE");
  assert.equal(values(getSourceVerificationRows(example(false, false)))[
    "Vocal Layer Fit/Presence versus final applicability review (not scored)"],
    "CONSISTENT_WITH_UNVERIFIED_SINGLE_PASS");
  const uncertain = example(undefined, false);
  assert.equal(values(getSourceVerificationRows(uncertain))[
    "Vocal Layer Fit/Presence versus final applicability review (not scored)"], "NOT_CAPTURED");
  assert.equal(values(getSourceVerificationRows(absentButApplicable))[
    "Vocal Layer Fit/Presence evidence qualification"],
    "CALL3_SINGLE_LISTEN_UNVERIFIED; cross-pass statements are assertions, not acoustic proof");
});


test("four frozen post-A2 vocal-layer decisions remain unverified paired observations", () => {
  // These four presence decisions came from different single-listen Call 3
  // outputs for clean/altered versions of the same underlying performances.
  // They are not independent proof that the tracks contain or lack harmonies.
  const cases=[
    ["BOSTON_CLEAN","BOSTON",false,"ABSENT_SINGLE_PASS_UNVERIFIED"],
    ["T01_B","BOSTON",true,"PRESENT_SINGLE_PASS_UNVERIFIED"],
    ["DRAKE_CLEAN","DRAKE",true,"PRESENT_SINGLE_PASS_UNVERIFIED"],
    ["T02_B","DRAKE",false,"ABSENT_SINGLE_PASS_UNVERIFIED"],
  ];
  const captured=[];
  for(const [id,pair,present,status] of cases) {
    const c={
      performance:{vocalApplicable:true,vocalsCritique:"A lead vocal is present."},
      subMetricsCall3:{vocalTrackingSubs:{vocalLayerFit:{
        backingVocalLayersPresent:present,
        applicable:present,score:present?88:0,
        sourceVerification:{
          rawLayerPresence:present,decisionSource:"CALL3_SINGLE_LISTEN",
        },
      }}},
    };
    const before=structuredClone(c);
    const snapshot=captureA2OriginalAssertionSnapshot(c);
    const rows=values(getSourceVerificationRows({...c,a2OriginalAssertionSnapshot:snapshot}));
    assert.equal(snapshot.vocalLayerEvidenceStatus,status,id);
    assert.equal(rows["A2 Original Assertions/Original vocal-layer presence status (single pass)"],status,id);
    assert.equal(rows["Vocal Layer Fit/Presence evidence qualification"],
      "CALL3_SINGLE_LISTEN_UNVERIFIED; cross-pass statements are assertions, not acoustic proof",id);
    assert.deepEqual(c,before,"diagnostics must not change layer score or applicability");
    captured.push({id,pair,present,status});
  }
  assert.deepEqual(captured.filter(x=>x.pair==="BOSTON").map(x=>x.present),[false,true]);
  assert.deepEqual(captured.filter(x=>x.pair==="DRAKE").map(x=>x.present),[true,false]);
  // The reporting helpers cannot silently force pair-membership agreement.
  assert.doesNotMatch(String(inspectA2VocalLayerEvidence)+String(captureA2OriginalAssertionSnapshot),
    /BOSTON_CLEAN|T01_B|DRAKE_CLEAN|T02_B/);
});

test("altered Drake-style original midrange contradiction survives final DSP commentary replacement", () => {
  // A frozen pre-reconciliation assertion can disagree with a parent while the
  // browser-corrected child is later consistent. Both facts must stay visible.
  const c=structuredClone(genreAndMask);
  c.vibe={genre:"Rap / Hip-Hop",subgenre:"Rhythmic / Urban Mainstream"};
  c.performance={vocalApplicable:true,vocalsCritique:"The lead sits in the center."};
  c.subMetricsCall3={vocalTrackingSubs:{vocalLayerFit:{
    backingVocalLayersPresent:false,applicable:false,score:0,
  }}};
  c.subMetricsCall1.midrangeSpacing.qualityTier="PROFESSIONAL_HIGH";
  const frozen=captureA2OriginalAssertionSnapshot(c);
  assert.equal(frozen.originalMidrangeFlag,"REVIEW_PARENT_CHILD_MASKING_CONTRADICTION");
  c.a2OriginalAssertionSnapshot=frozen;
  const initial=structuredClone(frozen);
  c.subMetricsCall1.midrangeSpacing.score=72;
  c.subMetricsCall1.midrangeSpacing.commentary=
    "Measured midrange structure does not support a high spacing tier.";
  c.mixQuality.frequencyBalance.midrange=
    "Measured spectral distinction is reduced through the central mix range.";
  const rows=values(getSourceVerificationRows(c));
  assert.equal(rows["A2 Original Assertions/Original parent/child midrange review flag (not scored)"],
    "REVIEW_PARENT_CHILD_MASKING_CONTRADICTION");
  assert.equal(rows["A2 Original Assertions/Original model Midrange Spacing qualityTier"],
    "PROFESSIONAL_HIGH");
  assert.equal(rows["Midrange Consistency/Parent/child review flag (not scored)"],
    "NO_DETERMINISTIC_CONTRADICTION_FLAG");
  assert.deepEqual(c.a2OriginalAssertionSnapshot,initial);
  assert.equal(c.subMetricsCall1.midrangeSpacing.score,72);
  assert.equal(c.subMetricsCall3.vocalTrackingSubs.vocalLayerFit.applicable,false);
});


// Stage 1 lineage assertions are report-only; representative source inputs are
// explicitly synthetic. Historical A2 workbook scores remain in the separate
// frozen four-case regression, not reconstructed into this new report format.
const streamProfile = {
  danceMin: .72, danceMax: .88, energyMin: .60, energyMax: .82,
  acousticMin: .02, acousticMax: .18, valenceMin: .45, valenceMax: .75,
  speechMin: .22, speechMax: .45, instMin: 0, instMax: .05,
  liveMin: .08, liveMax: .22,
};
const streamLabels=["Danceability","Energy","Acousticness","Mood Valence","Speechiness","Instrumentalness","Liveness"];
const scorecardFixture=(matches=[100,100,100,100,100,100,100])=>streamLabels.map((label,i)=>({
  label,value:50,min:10,max:90,matchPercent:matches[i],
}));
const streamingFixture=(scores, matches)=> {
  const prod=scores.overallProduction,eng=scores.commercialReadiness;
  const skip=Math.min(85,Math.max(0,91-Math.round(eng*.70+prod*.20)));
  const completion=Math.min(100,Math.max(15,100-skip));
  const avg=matches.reduce((sum,x)=>sum+x,0)/matches.length;
  return Math.round(completion*.40+avg*.30+eng*.30);
};

test("Stage 1 classifies vocal presence based on other assertions but never treats agreement as audio truth",()=>{
  const examples=[
    {flag:"REVIEW_CONFLICTING_LAYER_ASSERTIONS",signals:["MAIN_STEREO_DESCRIBES_BACKING_LAYERS"],
      want:"CONFLICTING_MODEL_ASSERTIONS"},
    {flag:"AMBIGUOUS_CROSS_PASS_LAYER_DESCRIPTIONS",signals:["MAIN_STEREO_DESCRIBES_BACKING_LAYERS"],
      want:"MIXED_MODEL_ASSERTIONS"},
    {flag:"NO_DETERMINISTIC_LAYER_CONTRADICTION_FLAG",signals:["MAIN_STEREO_DESCRIBES_BACKING_LAYERS"],
      want:"CORROBORATING_MODEL_ASSERTIONS_UNVERIFIED"},
    {flag:"INSUFFICIENT_CROSS_PASS_LAYER_EVIDENCE",signals:[],want:"INSUFFICIENT_INDEPENDENT_EVIDENCE"},
  ];
  for(const ex of examples){
    const modelAssertions={status:"PRESENT_SINGLE_PASS_UNVERIFIED",
      crossPassFlag:ex.flag,crossPassSignals:ex.signals};
    const before=structuredClone(modelAssertions);
    assert.equal(classifyA2VocalLayerAssertionSupport(modelAssertions),ex.want);
    assert.deepEqual(modelAssertions,before);
  }
  assert.equal(classifyA2VocalLayerAssertionSupport({
    status:"NOT_CAPTURED",crossPassFlag:"INSUFFICIENT_CROSS_PASS_LAYER_EVIDENCE",crossPassSignals:[],
  }),"NOT_CAPTURED");
  const withAssert={
    performance:{vocalApplicable:true,vocalsCritique:"Backing harmonies widen the chorus."},
    subMetricsCall3:{vocalTrackingSubs:{vocalLayerFit:{
      backingVocalLayersPresent:false,applicable:false,score:0,sourceVerification:{
        rawLayerPresence:false,decisionSource:"CALL3_SINGLE_LISTEN",
      },
    }}},
  };
  const saved=structuredClone(withAssert);
  const rows=values(getSourceVerificationRows(withAssert));
  assert.equal(rows["Vocal Layer Fit/Assertion support classification (not acoustic verification)"],
    "CONFLICTING_MODEL_ASSERTIONS");
  assert.equal(withAssert.subMetricsCall3.vocalTrackingSubs.vocalLayerFit.applicable,false);
  assert.deepEqual(withAssert,saved);
});

test("Stage 1 source-lineage records actual selected paths for all seven dimensions",()=>{
  const critique={
    vibe:{genre:"Rap / Hip-Hop",subgenre:"Mainstream Rap"},
    scores:{overallProduction:89,commercialReadiness:87},
    arrangement:{flowScore:88},performance:{vocalApplicable:true,instrumentalScore:87},
    musicTheory:{score:88},lyricalImpact:{score:88},mixQuality:{score:89},
    spotifyOverrides:{acousticness:20,liveness:55},
    subMetricsCall2:{moodValence:{score:75},speechiness:{score:35}},
    liveMetrics:{calculatedLufs:-10,calculatedHighEnergy:14,calculatedBassEnergy:20,calculatedStereoCorrelation:.6},
  };
  const saved=structuredClone(critique);
  const matches=[100,85,90,100,100,100,75];
  const scorecard=scorecardFixture(matches);
  scorecard[0].value=86;scorecard[1].value=56;scorecard[2].value=20;
  scorecard[3].value=75;scorecard[4].value=35;
  scorecard[5].value=2;scorecard[6].value=55;
  const summary={streamingReadiness:streamingFixture(critique.scores,matches)};
  const rows=values(getStreamingReadinessLineageRows(critique,streamProfile,scorecard,summary,null));
  const selected=k=>rows["Streaming Profile: "+k+"/Selected source branch (current export)"];
  assert.equal(selected("Danceability"),"SCORE_DERIVED_FLOW");
  assert.equal(selected("Energy"),"DSP_LUFS_HIGH_ENERGY");
  assert.equal(selected("Acousticness"),"MANUAL_OVERRIDE");
  assert.equal(selected("Mood Valence"),"GEMINI_CALL2");
  assert.equal(selected("Speechiness"),"GEMINI_CALL2");
  assert.equal(selected("Instrumentalness"),"VOCAL_STATUS_PRESENT_PROXY_2");
  assert.equal(selected("Liveness"),"MANUAL_OVERRIDE");
  assert.equal(rows["Streaming Profile: Energy/Fallback offset USED"],"NOT_APPLICABLE");
  assert.match(rows["Streaming Profile: Liveness/Fallback expression (may not have executed)"],/mixScore.*% 10/);
  assert.match(rows["Streaming Profile: Energy/Selected source inputs (raw; missing = NOT_CAPTURED)"],/calculatedLufs=-10/);
  assert.equal(rows["Streaming Readiness Lineage/Diagnostic arithmetic parity"],"MATCH");
  assert.equal(rows["Streaming Readiness Lineage/Actual unchanged exported Streaming Readiness"],String(summary.streamingReadiness));
  assert.equal(rows["Streaming Profile: Energy/Contribution to Streaming Readiness BEFORE ROUNDING (points)"],String(Math.round(85*.30/7*1e6)/1e6));
  assert.deepEqual(critique,saved);
});

test("Stage 1 explicitly differentiates liveness stereo-correlation from the Mix Balance modulo fallback",()=>{
  const c={scores:{overallProduction:89,commercialReadiness:87},mixQuality:{score:89}};
  const card=scorecardFixture();
  const make=()=>values(getStreamingReadinessLineageRows(c,streamProfile,card,
    {streamingReadiness:streamingFixture(c.scores,card.map(x=>x.matchPercent))},null));
  let rows=make();
  assert.equal(rows["Streaming Profile: Liveness/Selected source branch (current export)"],"FALLBACK_MIX_MOD10");
  assert.equal(rows["Streaming Profile: Liveness/Fallback offset USED"],"5");
  c.liveMetrics={calculatedStereoCorrelation:.61};
  rows=make();
  assert.equal(rows["Streaming Profile: Liveness/Selected source branch (current export)"],"DSP_STEREO_CORRELATION_PROXY");
  assert.equal(rows["Streaming Profile: Liveness/Fallback offset USED"],"NOT_APPLICABLE");
  assert.match(rows["Streaming Profile: Liveness/Selected source inputs (raw; missing = NOT_CAPTURED)"],/calculatedStereoCorrelation=0.61/);
  c.spotifyOverrides={liveness:47};
  rows=make();
  assert.equal(rows["Streaming Profile: Liveness/Selected source branch (current export)"],"MANUAL_OVERRIDE");
});

test("Stage 1 85-to-96 walkthrough records known 89-to-90 modulo discontinuities without changing scoring",()=>{
  const fallback=(v,d,mod)=>Math.round(v%mod-d);
  for(let score=85;score<=96;score++){
    const c={scores:{overallProduction:score,commercialReadiness:87},
      mixQuality:{score},performance:{instrumentalScore:score}};
    const card=scorecardFixture();
    const rows=values(getStreamingReadinessLineageRows(c,streamProfile,card,
      {streamingReadiness:streamingFixture(c.scores,card.map(x=>x.matchPercent))},null));
    assert.equal(rows["Streaming Profile: Energy/Fallback offset USED"],String(fallback(score,4,15)));
    assert.equal(rows["Streaming Profile: Acousticness/Fallback offset USED"],String(fallback(score,7,15)));
    assert.equal(rows["Streaming Profile: Liveness/Fallback offset USED"],String(fallback(score,4,10)));
  }
  assert.equal(fallback(90,4,15)-fallback(89,4,15),-14);
  assert.equal(fallback(90,7,15)-fallback(89,7,15),-14);
  assert.equal(fallback(90,4,10)-fallback(89,4,10),-9);
  // Diagnostic must currently assert observed discontinuity; the future
  // BEHAVIORAL fix may separately assert continuity with an approved change.
});

test("Stage 1 four frozen A2 headline observations remain unchanged under diagnostic inspection",()=>{
  const four=[
    {id:"BOSTON_CLEAN",eng:89,prod:88,match:89,expected:89},
    {id:"T01_B",eng:87,prod:89,match:89,expected:88},
    {id:"DRAKE_CLEAN",eng:87,prod:89,match:100,expected:91},
    {id:"T02_B",eng:86,prod:88,match:89,expected:87},
  ];
  for(const item of four){
    // Profile-match inputs for Boston are illustrative values that reproduce
    // its published headlines; they are NOT archived original source values.
    const c={scores:{commercialReadiness:item.eng,overallProduction:item.prod}};
    const card=scorecardFixture(Array(7).fill(item.match));
    const previous=structuredClone(c);
    assert.equal(streamingFixture(c.scores,card.map(x=>x.matchPercent)),item.expected,item.id);
    const rows=values(getStreamingReadinessLineageRows(c,streamProfile,card,
      {streamingReadiness:item.expected},null));
    assert.equal(rows["Streaming Readiness Lineage/Diagnostic arithmetic parity"],"MATCH",item.id);
    assert.equal(rows["Streaming Readiness Lineage/Actual unchanged exported Streaming Readiness"],String(item.expected));
    assert.deepEqual(c,previous);
  }
});

test("Stage 1 legacy missing inputs remain marked NOT_CAPTURED, and Excel output includes no model secrets",async()=>{
  const critique={performance:{vocalsCritique:"RAW_INTERNAL_MODEL_TEXT_SECRET"}};
  const before=structuredClone(critique);
  const card=scorecardFixture();
  const rows=getStreamingReadinessLineageRows(critique,streamProfile,card,
    {streamingReadiness:streamingFixture({commercialReadiness:75,overallProduction:75},
      card.map(x=>x.matchPercent))},null);
  const entries=values(rows);
  assert.equal(entries["Streaming Readiness Lineage/Subgenre profile"],"NOT_CAPTURED");
  assert.match(entries["Streaming Profile: Energy/Selected source inputs (raw; missing = NOT_CAPTURED)"],/NOT_CAPTURED/);
  assert.match(entries["Streaming Profile: Liveness/Selected source inputs (raw; missing = NOT_CAPTURED)"],/NOT_CAPTURED/);
  assert.match(entries["Streaming Readiness Lineage/Capture scope"],/CURRENT_EXPORT_REPLAY_ONLY/);
  const wb=new ExcelJS.Workbook(),sheet=wb.addWorksheet("Source Diagnostics");
  sheet.columns=[{header:"Metric",key:"section"},{header:"Field",key:"field"},{header:"Value",key:"value"}];
  for(const row of rows)sheet.addRow(row);
  const bytes=await wb.xlsx.writeBuffer(),read=new ExcelJS.Workbook();
  await read.xlsx.load(bytes);
  const cells=JSON.stringify(read.getWorksheet("Source Diagnostics").getSheetValues());
  assert.match(cells,/FALLBACK_MIX_MOD10/); // provenance expressions are exported as safe strings
  assert.doesNotMatch(cells,/RAW_INTERNAL_MODEL_TEXT_SECRET/);
  assert.deepEqual(critique,before);
});


// Frozen offline reference expectations: FFmpeg ebur128=peak=true from 7.5s
// with 1.5 s post-programme silence (apad=pad_dur=1.5),
// 16-kHz mono and 44.1/48-kHz stereo PCM16 WAVs synthesized independently.
// Acceptance: LUFS +/-0.5, LRA +/-1 LU, sample peak +/-0.1 dB,
// true peak +/-0.5 dBTP and convention-matched crest +/-0.5 dB.
test("Stage 1A offline reference meters match frozen FFmpeg fixtures without scoring side effects", () => {
  const near = (actual, expected, tol, metric) => {
    assert.equal(Number.isFinite(actual), true, metric + " must be finite");
    assert.ok(Math.abs(actual - expected) <= tol,
      metric + ": " + actual + " versus " + expected + " (tolerance " + tol + ")");
  };
  const fixture = (sr, stereo) => {
    const length = Math.round(sr * 7.5);
    const left = new Float32Array(length), right = stereo ? new Float32Array(length) : null;
    for(let i=0;i<length;i++) {
      const t=i/sr;
      const level=t<3.3 ? 0.4 : 1.0;
      // PCM16 quantization matches the archived offline WAV references.
      const l = (0.12*Math.sin(2*Math.PI*997*t) + 0.06*Math.sin(2*Math.PI*251*t))*level;
      left[i] = Math.trunc(Math.max(-1, Math.min(1,l))*32767)/32768;
      if (right) {
        const r = (0.09*Math.sin(2*Math.PI*502*t)+0.025*Math.sin(2*Math.PI*1351*t))*
          (t<3.3 ? 0.6 : 1.0);
        right[i] = Math.trunc(Math.max(-1,Math.min(1,r))*32767)/32768;
      }
    }
    return right ? [left,right] : [left];
  };
  for (const [sr,stereo,refLUFS,refLRA] of [
    [16000,false,-22.6,6.7],
    [44100,true,-20.8,5.6],
    [48000,true,-20.8,5.6],
  ]) {
    const channels=fixture(sr,stereo);
    const legacy={calculatedLufs:-15, calculatedTruePeak:-16, calculatedLra:5.4,
      calculatedCrestFactorDb:10,calculatedRmsDbfs:-25};
    const saved=channels.map(channel=>Float32Array.from(channel));
    const snapshot=structuredClone(legacy);
    const result=analyzeStage1aMeterReference(channels,sr,legacy);
    const m=result.measurements;
    near(m.integratedLufs,refLUFS,0.5,sr+" LUFS");
    near(m.loudnessRangeLu,refLRA,1,sr+" LRA");
    near(m.samplePeakDbfs,-14.9,0.1,sr+" sample peak");
    near(m.truePeakDbtp4x,-14.9,0.5,sr+" true peak");
    near(m.crestFactorDb,m.samplePeakDbfs-m.rmsDbfs,0.000001,sr+" crest");
    near(m.midCrestFactorDb,m.samplePeakDbfs-m.midRmsDbfs,0.000001,sr+" mid crest");
    assert.equal(result.method,"stage1a-reference-v1");
    assert.equal(result.sampleRate,sr);
    assert.equal(result.channelCount,stereo?2:1);
    assert.equal(result.truePeakAccuracyStatus,
      sr===48000?"ANNEX2_48KHZ_REFERENCE_NOT_CERTIFIED":"NON_48KHZ_UNVERIFIED");
    assert.equal(result.differences.calculatedLufs,m.integratedLufs-legacy.calculatedLufs);
    assert.equal(result.differences.legacyPeakVsFullSamplePeak,m.samplePeakDbfs-legacy.calculatedTruePeak);
    assert.equal(Object.hasOwn(result.differences,"calculatedCrestFactorDb"),false,
      "cross-convention crest factor difference must never be presented as numeric error");
    assert.equal(Object.hasOwn(result.differences,"calculatedRmsDbfs"),false,
      "cross-convention RMS difference must never be presented as numeric error");
    assert.equal(result.differences.legacyMidRmsVsReferenceMidRms,m.midRmsDbfs-legacy.calculatedRmsDbfs);
    assert.deepEqual(legacy,snapshot);
    for(let c=0;c<channels.length;c++) assert.deepEqual(channels[c],saved[c]);
  }
});

test("Stage 1A distinguishes true peak from sample peak and mid crest from full-channel crest", () => {
  const sr=48000, mono=new Float32Array(sr);
  mono.set([0,-0.6,0.6,0.6,-0.6,0],100);
  const clipped=analyzeStage1aMeterReference([mono],sr);
  assert.ok(clipped.measurements.truePeakDbtp4x>clipped.measurements.samplePeakDbfs+1,
    "bandlimited intersample ringing should exceed samples");
  assert.equal(clipped.measurements.loudnessRangeLu,null,
    "loudness range must not invent 5.4 LU for sub-3s audio");

  const stereo=analyzeStage1aMeterReference([mono,Float32Array.from(mono,x=>-x)],sr);
  assert.ok(Number.isFinite(stereo.measurements.crestFactorDb));
  assert.equal(stereo.measurements.midRmsDbfs,null);
  assert.equal(stereo.measurements.midCrestFactorDb,null);
  assert.throws(()=>analyzeStage1aMeterReference([new Float32Array(0)],48000), /No PCM samples/);
});

test("Stage 1A new meters remain explicitly unconnected to production scoring", async () => {
  const source=await readFile(new URL("../src/lib/liveAudioAnalyzer.ts",import.meta.url),"utf8");
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  const server=await readFile(new URL("../server.ts",import.meta.url),"utf8");
  assert.match(source,/Stage 1A: opt-in, reference-oriented meters/);
  assert.equal(source.match(/analyzeStage1aMeterReference\(/g)?.length,2,
    "reference meters have one explicit pilot-only call");
  assert.match(source,/includeReferenceMeters\?\(\(\)=>\{\s*const result=analyzeStage1aMeterReference\(channels,audio\.sampleRate\)/);
  assert.doesNotMatch(app,/analyzeStage1aMeterReference/);
  assert.doesNotMatch(server,/analyzeStage1aMeterReference/);
  assert.doesNotMatch(source,/new Float64Array\(count \+ 1\)/,
    "must not retain a full-length filtered PCM or prefix-power array");
  assert.match(source,/shortTermPowers\.push\(power \/ samples\)/);
  assert.match(source,/bucketEnd = Math\.round\(\(bucket \+ 1\) \* sampleRate \/ 10\)/);
  assert.match(source,/sorted\[Math\.round\(\(sorted\.length - 1\) \* 0\.95\)\]/);
  assert.match(source,/Full-channel and stereo-mid RMS\/crest have different conventions/);
  assert.match(source,/const lraTrailingSamples = Math\.ceil\(sampleRate \* 1\.5\)/);
  assert.match(source,/if \(i \+ 1 <= count\) momentaryPowers\.push/);
  assert.doesNotMatch(source,/calculatedLufs:\s*m\.integratedLufs/);
  assert.doesNotMatch(source,/calculatedTruePeak:\s*m\.truePeakDbtp4x/);
});


test("Stage 1A EBU Tech 3342 two 20s stereo tones resolve the 10 LU loudness range", () => {
  // EBU Tech 3342 v4 minimum-requirements Test 1: in-phase stereo 1kHz,
  // 20 s at -20 dBFS per channel followed by 20 s at -30 dBFS.
  const sr=16000, seconds=40, left=new Float32Array(sr*seconds);
  for(let i=0;i<left.length;i++) {
    const amp=i<20*sr ? 0.1 : 0.03162277660168379;
    left[i]=amp*Math.sin(2*Math.PI*1000*i/sr);
  }
  const m=analyzeStage1aMeterReference([left,left],sr).measurements;
  assert.ok(Math.abs(m.loudnessRangeLu-10)<=1,
    "EBU Test 1 expected 10 +/-1 LU; got "+m.loudnessRangeLu);
});

test("Stage 1A handles silence, short clips, rejected channels, nonfinite samples and atypical rate", () => {
  for(const sr of [8000,11025,48000,96000]) {
    const n=Math.floor(sr/4);
    const m=analyzeStage1aMeterReference([new Float32Array(n)],sr).measurements;
    assert.equal(m.samplePeakDbfs,null);
    assert.equal(m.truePeakDbtp4x,null);
    assert.equal(m.rmsDbfs,null);
    assert.equal(m.integratedLufs,null);
    assert.equal(m.loudnessRangeLu,null);
  }
  assert.throws(()=>analyzeStage1aMeterReference([new Float32Array(40),new Float32Array(39)],48000),
    /equally sized/);
  assert.throws(()=>analyzeStage1aMeterReference([new Float32Array([NaN,0])],48000),
    /Nonfinite PCM sample/);
  assert.throws(()=>analyzeStage1aMeterReference([new Float32Array([Infinity,0])],48000),
    /Nonfinite PCM sample/);
  assert.throws(()=>analyzeStage1aMeterReference([new Float32Array(10)],7999),
    /supported sample rate/);
  assert.throws(()=>analyzeStage1aMeterReference([],48000),/mono\/stereo/);
});

test("Stage 1A reports gain shifts without changing LRA or input arrays", () => {
  const sr=16000,n=sr*8,a=new Float32Array(n),b=new Float32Array(n);
  for(let i=0;i<n;i++) {
    const amplitude=(i/sr<3?0.05:0.11);
    a[i]=amplitude*Math.sin(2*Math.PI*440*i/sr);
    b[i]=a[i]*2;
  }
  const before=Float32Array.from(a);
  const first=analyzeStage1aMeterReference([a],sr).measurements;
  const louder=analyzeStage1aMeterReference([b],sr).measurements;
  assert.ok(Math.abs(louder.integratedLufs-first.integratedLufs-6.020599913)<0.1);
  assert.ok(Math.abs(louder.samplePeakDbfs-first.samplePeakDbfs-6.020599913)<0.01);
  assert.ok(Math.abs(louder.truePeakDbtp4x-first.truePeakDbtp4x-6.020599913)<0.05);
  assert.ok(Math.abs(louder.loudnessRangeLu-first.loudnessRangeLu)<0.15);
  assert.deepEqual(a,before);
});

// Stage 2M-1: bounded synthetic counterexamples, not defect classifiers.
// Each pair is generated and measured sequentially at 44.1/48 kHz using
// mono Float32 PCM only (40 s, <=7.68 MB per array). No songs or paid calls.
test("Stage 2M-1 low LRA can coexist with high crest after flattening a sustained envelope", () => {
  for(const sr of [44100,48000]) {
    const n=40*sr, varying=new Float32Array(n), flatWithPeak=new Float32Array(n);
    const high=.1,low=10**(-30/20),flatAmplitude=.02,isolatedPeak=.5;
    for(let i=0;i<n;i++) {
      const carrier=Math.sin(2*Math.PI*1000*i/sr);
      varying[i]=(i<20*sr?high:low)*carrier;
      flatWithPeak[i]=flatAmplitude*carrier;
    }
    // Replace a zero crossing at exactly 10 s. This is a constructed steady
    // envelope plus a single peak, not a model or proof of a compressor.
    flatWithPeak[10*sr]=isolatedPeak;
    const first=analyzeStage1aMeterReference([varying],sr);
    const second=analyzeStage1aMeterReference([flatWithPeak],sr);
    assert.equal(first.lraAvailability,"AVAILABLE");
    assert.equal(second.lraAvailability,"AVAILABLE");
    const a=first.measurements,b=second.measurements;
    // Independent integer-cycle sine energy: half the samples at each
    // amplitude, each with mean square A^2/2. The replaced zero adds P^2.
    const varyingRms=Math.sqrt((high**2+low**2)/4);
    const flatRms=Math.sqrt(flatAmplitude**2/2+isolatedPeak**2/n);
    const expectedVaryingCrest=20*Math.log10(high/varyingRms);
    const expectedFlatCrest=20*Math.log10(isolatedPeak/flatRms);
    // 0.01 dB allows Float32 and sample-grid peak rounding, not meter fitting.
    assert.ok(Math.abs(a.rmsDbfs-20*Math.log10(varyingRms))<.01);
    assert.ok(Math.abs(b.rmsDbfs-20*Math.log10(flatRms))<.01);
    assert.ok(Math.abs(a.crestFactorDb-expectedVaryingCrest)<.01);
    assert.ok(Math.abs(b.crestFactorDb-expectedFlatCrest)<.01);
    // The two 20 s tone plateaus differ by 10 dB (1 LU acceptance as in
    // existing tone LRA references). The flat case allows <0.2 LU for the
    // isolated sample's filtered energy and existing file-end window handling.
    assert.ok(Math.abs(a.loudnessRangeLu-10)<1);
    assert.ok(b.loudnessRangeLu>=0&&b.loudnessRangeLu<.2);
    assert.ok(b.crestFactorDb>a.crestFactorDb+20,
      sr+": lower LRA does not require lower whole-programme crest");
  }
});

test("Stage 2M-1 uniform gain crossing the absolute LRA gate can change LRA without changing crest", () => {
  for(const sr of [44100,48000]) {
    const n=40*sr,quiet=new Float32Array(n),raised=new Float32Array(n);
    const high=10**(-55/20),low=10**(-75/20),gain=10;
    for(let i=0;i<n;i++) {
      quiet[i]=(i<20*sr?high:low)*Math.sin(2*Math.PI*1000*i/sr);
      raised[i]=quiet[i]*gain; // exactly uniform linear gain, no clipping stage
    }
    const first=analyzeStage1aMeterReference([quiet],sr);
    const second=analyzeStage1aMeterReference([raised],sr);
    assert.equal(first.lraAvailability,"AVAILABLE");
    assert.equal(second.lraAvailability,"AVAILABLE");
    const a=first.measurements,b=second.measurements;
    const rms=Math.sqrt((high**2+low**2)/4),gainDb=20*Math.log10(gain);
    const expectedCrest=20*Math.log10(high/rms);
    assert.ok(Math.abs(a.rmsDbfs-20*Math.log10(rms))<.01);
    assert.ok(Math.abs(a.crestFactorDb-expectedCrest)<.01);
    assert.ok(Math.abs((b.rmsDbfs-a.rmsDbfs)-gainDb)<.01);
    assert.ok(Math.abs((b.samplePeakDbfs-a.samplePeakDbfs)-gainDb)<.01);
    assert.ok(Math.abs(b.crestFactorDb-a.crestFactorDb)<.01);
    // At 1 kHz mono the quiet plateau sits below -70 LUFS before the gain
    // and above it afterward. Once absolute gating admits both plateaus,
    // their 20 dB gap is within the -20 LU relative gate from the combined
    // mean. Percentile/window transitions need not give exactly zero LRA
    // in the original; allow up to 2 LU there and 1 LU around the 20 LU gap.
    assert.ok(a.loudnessRangeLu>=0&&a.loudnessRangeLu<2);
    assert.ok(Math.abs(b.loudnessRangeLu-20)<1);
    assert.ok(b.loudnessRangeLu-a.loudnessRangeLu>17,
      sr+": uniform-gain LRA invariance must not be assumed across the absolute gate");
  }
});

test("Stage 2M-1 sample peak alone cannot identify hard clipping followed by attenuation", () => {
  for(const sr of [44100,48000]) {
    const n=40*sr,linear=new Float32Array(n),clippedThenAttenuated=new Float32Array(n);
    const amplitude=1.1,ceiling=.4,gain=.5;
    let flatTopSamples=0;
    for(let i=0;i<n;i++) {
      linear[i]=amplitude*Math.sin(2*Math.PI*1000*i/sr);
      const limited=Math.max(-ceiling,Math.min(ceiling,linear[i]));
      if(Math.abs(linear[i])>=ceiling)flatTopSamples++;
      clippedThenAttenuated[i]=limited*gain;
    }
    assert.ok(flatTopSamples>n*.7,"known clipping is established by construction");
    const a=analyzeStage1aMeterReference([linear],sr).measurements;
    const b=analyzeStage1aMeterReference([clippedThenAttenuated],sr).measurements;
    assert.ok(Math.abs(a.samplePeakDbfs-20*Math.log10(amplitude))<.01);
    assert.ok(Math.abs(a.rmsDbfs-20*Math.log10(amplitude/Math.sqrt(2)))<.01);
    assert.ok(Math.abs(a.crestFactorDb-20*Math.log10(Math.sqrt(2)))<.01);
    assert.ok(Math.abs(b.samplePeakDbfs-20*Math.log10(ceiling*gain))<.01);
    // Independent continuous-cycle integral of min(A*abs(sin(t)), C)^2.
    // 0.03 dB allows discrete 1 kHz sample-grid integration at these rates.
    const alpha=Math.asin(ceiling/amplitude);
    const clippedPower=(2/Math.PI)*(amplitude**2*(alpha/2-Math.sin(2*alpha)/4)+
      ceiling**2*(Math.PI/2-alpha));
    assert.ok(Math.abs(b.rmsDbfs-20*Math.log10(gain*Math.sqrt(clippedPower)))<.03);
    assert.ok(a.samplePeakDbfs>0&&b.samplePeakDbfs< -10,
      sr+": positive floating-point peaks need not be hard clipped; earlier clipping can end below 0 dBFS");
    // No integer encoding/playback stage is modeled. This does not establish
    // audibility, true-peak accuracy, clipping history of real songs or quality.
  }
});

test("Stage 1A true-peak FIR measures high-frequency intersample peaks and boundary transients", () => {
  const sr=48000,n=sr*2,a=new Float32Array(n),amplitude=0.6;
  for(let i=0;i<n;i++) a[i]=amplitude*Math.sin(2*Math.PI*12000*i/sr + Math.PI/4);
  const m=analyzeStage1aMeterReference([a],sr).measurements;
  assert.ok(m.truePeakDbtp4x>m.samplePeakDbfs+1.8,
    "true peak must recognize phase-offset quarter-rate signal");
  assert.ok(Math.abs(m.truePeakDbtp4x-20*Math.log10(amplitude))<0.5,
    "true peak must be within the declared 0.5dB high-frequency tolerance");

  const nearStart=new Float32Array(200),nearEnd=new Float32Array(200);
  nearStart[0]=1; nearEnd[199]=1;
  const p=analyzeStage1aMeterReference([nearStart],48000).measurements;
  const q=analyzeStage1aMeterReference([nearEnd],48000).measurements;
  assert.ok(p.truePeakDbtp4x>=p.samplePeakDbfs-0.000001);
  assert.ok(q.truePeakDbtp4x>=q.samplePeakDbfs-0.000001);
  assert.ok(Math.abs(p.truePeakDbtp4x-q.truePeakDbtp4x)<0.1,
    "identical boundary impulses should yield symmetric peaks");
});

test("Stage 1A short-run timing is bounded for the independent diagnostic", () => {
  const sr=48000,n=sr*2,channels=[new Float32Array(n),new Float32Array(n)];
  for(let i=0;i<n;i++) {
    channels[0][i]=0.45*Math.sin(2*Math.PI*1499*i/sr);
    channels[1][i]=0.3*Math.sin(2*Math.PI*3111*i/sr);
  }
  const start=performance.now();
  const result=analyzeStage1aMeterReference(channels,sr);
  const elapsed=performance.now()-start;
  assert.ok(elapsed<15000,"2s stereo measurement took "+elapsed+"ms (diagnostic time limit 15s)");
  assert.ok(result.measurements.integratedLufs!==null);
  assert.equal(result.measurements.loudnessRangeLu,null);
});


test("Stage 1A exercises all four published EBU Tech 3342 synthetic minimum-requirement LRA cases", () => {
  const sr=16000, segmentSeconds=20;
  const cases=[
    {levels:[-20,-30], expectedLra:10},
    {levels:[-20,-15], expectedLra:5},
    {levels:[-40,-20], expectedLra:20},
    {levels:[-50,-35,-20,-35,-50], expectedLra:15},
  ];
  for(const fixture of cases) {
    const n=sr*segmentSeconds*fixture.levels.length;
    const samples=new Float32Array(n);
    for(let i=0;i<n;i++) {
      const segment=Math.floor(i/(sr*segmentSeconds));
      const amp=Math.pow(10,fixture.levels[segment]/20);
      samples[i]=amp*Math.sin(2*Math.PI*1000*i/sr);
    }
    const result=analyzeStage1aMeterReference([samples,samples],sr);
    assert.ok(Math.abs(result.measurements.loudnessRangeLu-fixture.expectedLra)<=1,
      "EBU synthetic "+fixture.levels.join(",")+" expected "+fixture.expectedLra+
      " +/-1 LU, got "+result.measurements.loudnessRangeLu);
    assert.equal(result.truePeakAccuracyStatus,"NON_48KHZ_UNVERIFIED");
  }
});

test("Stage 1A EBU file end adds 1.5s LRA latency but never modifies programme-integrated LUFS or peak", () => {
  const sr=16000,n=sr*8,recording=new Float32Array(n);
  for(let i=0;i<n;i++){
    const level=i<4*sr ? 0.025 : 0.2;
    recording[i]=level*Math.sin(2*Math.PI*1000*i/sr);
  }
  const original=Float32Array.from(recording);
  const padded=new Float32Array(n+Math.round(sr*1.5));
  padded.set(recording);
  const a=analyzeStage1aMeterReference([recording,recording],sr);
  const b=analyzeStage1aMeterReference([padded,padded],sr);
  assert.ok(Math.abs(a.measurements.loudnessRangeLu-b.measurements.loudnessRangeLu)<=1,
    "internal LRA tail should be near explicitly padded reference");
  assert.equal(a.sampleCount,n);
  assert.equal(a.measurements.samplePeakDbfs,b.measurements.samplePeakDbfs);
  // Explicitly padding a source file changes the true-peak FIR's boundary
  // neighborhood. The sample peaks are comparable, but the true-peak FIR
  // values from different-length files need not be identical.
  assert.ok(a.measurements.truePeakDbtp4x >= a.measurements.samplePeakDbfs);
  assert.ok(b.measurements.truePeakDbtp4x >= b.measurements.samplePeakDbfs);
  // Full-programme RMS must decrease when the reference itself contains
  // 1.5 seconds more silence; this is a duration effect, not a meter defect.
  const expectedPaddedRmsDelta=10*Math.log10((n+Math.round(sr*1.5))/n);
  assert.ok(Math.abs(a.measurements.rmsDbfs-b.measurements.rmsDbfs-expectedPaddedRmsDelta)<0.02,
    "RMS delta must equal the time-normalisation difference");
  assert.ok(Math.abs(a.measurements.integratedLufs-b.measurements.integratedLufs)<0.2,
    "silent padding should not materially change gated integrated loudness");
  assert.deepEqual(recording,original,"LRA must not append samples to caller's PCM");
});

test("Stage 1A non-48k true peak has an explicit accuracy qualifier for each sample rate", () => {
  for(const sr of [8000,16000,44100,48000,96000,192000]) {
    const n=Math.floor(sr/3), samples=new Float32Array(n);
    for(let i=0;i<n;i++) samples[i]=0.5*Math.sin(2*Math.PI*997*i/sr);
    const result=analyzeStage1aMeterReference([samples],sr);
    assert.equal(result.truePeakAccuracyStatus,
      sr===48000 ? "ANNEX2_48KHZ_REFERENCE_NOT_CERTIFIED" : "NON_48KHZ_UNVERIFIED");
    assert.ok(Number.isFinite(result.measurements.truePeakDbtp4x),
      "unverified non-48k true peaks are diagnostics, not a hidden 0 or fabricated pass");
    assert.match(result.limitations.join(" "), /not independently (certified|validated)/);
  }
});

test("Stage 1A performance on 60s 48k stereo is bounded and output is reproducible", () => {
  const sr=48000, n=60*sr;
  const left=new Float32Array(n), right=new Float32Array(n);
  for(let i=0;i<n;i++) {
    left[i]=0.12*Math.sin(2*Math.PI*941*i/sr);
    right[i]=0.08*Math.sin(2*Math.PI*1379*i/sr);
  }
  const start=performance.now();
  const a=analyzeStage1aMeterReference([left,right],sr);
  const elapsed=performance.now()-start;
  assert.ok(elapsed<15000,"60s 48k stereo diagnostic exceeded 15-second CI ceiling: "+elapsed+"ms");
  assert.ok(Number.isFinite(a.measurements.integratedLufs));
  assert.ok(Number.isFinite(a.measurements.truePeakDbtp4x));
  assert.ok(Number.isFinite(a.measurements.loudnessRangeLu));
  assert.equal(a.sampleCount,n);
  // Bound output size even though PCM is in memory: only summary diagnostics
  // are returned. Timing and peak heap are independently checked in browser later.
  assert.ok(JSON.stringify(a).length<4000);
});


/*
 * Stage 1D synthetic-only accuracy snapshot; independently measured using
 * FFmpeg 7.1.5 ebur128=peak=true with 1.5s apad for programme measurements,
 * and high-precision SoXR 384kHz FLOAT output for reconstructed peaks:
 * aresample=resampler=soxr:precision=33:osr=384000:osf=fltp
 * astats=metadata=0:reset=0; -c:a pcm_f32le.
 * Neither reference is claimed to be a unique certified true-peak oracle.
 */
test("Stage 1D freezes independent peak references across 44.1 and 48 kHz synthetic signals", () => {
  const cases = [
    // sample rate, kind, Stage 1A peak baseline, FFmpeg peak, SoXR peak
    [44100,"tone",-19.992054,-20.0,-20.000000],
    [48000,"tone",-19.993304,-20.0,-19.992944],
    [44100,"hf12",-4.243968,-3.8,-4.306186],
    [48000,"hf12",-4.354327,-3.8,-4.339518],
    [44100,"hf19",-3.830563,-3.8,-4.123987],
    [48000,"hf19",-4.065826,-4.4,-4.107921],
    [44100,"nearNyquist",-3.885391,-3.1,-3.446720],
    [48000,"nearNyquist",-3.885391,-3.2,-3.419157],
    [44100,"initialTransient",-0.291321,0.4,0.084005],
    [48000,"initialTransient",-0.291321,0.4,0.095829],
  ];
  const observedFFmpegDisagreements = [];
  for(const [sr,kind,yssBaseline,ffmpegPeak,soxrPeak] of cases) {
    const n=5*sr, left=new Float32Array(n);
    for(let i=0;i<n;i++) {
      if(kind==="tone") left[i]=0.1*Math.sin(2*Math.PI*1000*i/sr);
      if(kind==="hf12") left[i]=0.6*Math.sin(2*Math.PI*12000*i/sr+Math.PI/4);
      if(kind==="hf19") left[i]=0.6*Math.sin(2*Math.PI*19000*i/sr+Math.PI/4);
      if(kind==="nearNyquist") left[i]=0.6*Math.sin(2*Math.PI*0.46*i+Math.PI/4);
    }
    if(kind==="initialTransient") left.set([0,-0.6,0.6,0.6,-0.6,0],0);
    const result=analyzeStage1aMeterReference([left,left],sr);
    const peak=result.measurements.truePeakDbtp4x;
    assert.ok(Math.abs(peak-yssBaseline)<0.05,
      String(sr)+" "+kind+": changed reference-meter baseline "+peak+" vs "+yssBaseline);
    assert.ok(Math.abs(peak-soxrPeak)<0.5,
      String(sr)+" "+kind+": exploratory SoXR deviation exceeds 0.5 dB: "+peak+" vs "+soxrPeak);
    if(Math.abs(peak-ffmpegPeak)>0.5) observedFFmpegDisagreements.push(sr+" "+kind);
    assert.equal(result.truePeakAccuracyStatus,sr===48000
      ? "ANNEX2_48KHZ_REFERENCE_NOT_CERTIFIED" : "NON_48KHZ_UNVERIFIED");
    assert.ok(peak >= result.measurements.samplePeakDbfs-0.000001);
  }
  // Freeze the actual >0.5 dB FFmpeg disagreements, rather than asserting
  // merely that an array was allocated. This is a diagnostic discrepancy
  // inventory, NOT an acceptance/certification threshold for either meter.
  // A deliberate change to the reference meter must re-review this snapshot.
  assert.deepEqual(observedFFmpegDisagreements, [
    "48000 hf12", "44100 nearNyquist", "48000 nearNyquist",
    "44100 initialTransient", "48000 initialTransient",
  ]);
});

test("Stage 1D isolated transients use gated-window LRA availability", () => {
  for(const sr of [44100,48000]) {
    const n=5*sr, initial=new Float32Array(n), middle=new Float32Array(n);
    const impulse=[0,-0.6,0.6,0.6,-0.6,0];
    initial.set(impulse,0); middle.set(impulse,2*sr);
    for(const [position,samples] of [["start",initial],["middle",middle]]) {
      const before=Float32Array.from(samples);
      const result=analyzeStage1aMeterReference([samples,samples],sr);
      // The initial impulse supplies only the first complete 3 s
      // short-term interval; it does not furnish two valid gated windows.
      // A middle impulse persists through multiple overlapping 3 s windows.
      if (position === "start") {
        assert.equal(result.lraAvailability,"INSUFFICIENT_GATED_WINDOWS");
        assert.equal(result.measurements.loudnessRangeLu,null);
      } else {
        assert.equal(result.lraAvailability,"AVAILABLE");
        assert.ok(Number.isFinite(result.measurements.loudnessRangeLu));
      }
      assert.ok(result.equivalentPeakPowerDurationSeconds>0 &&
                result.equivalentPeakPowerDurationSeconds<0.001);
      assert.ok(Number.isFinite(result.measurements.integratedLufs));
      assert.deepEqual(samples,before);
    }
    const silent=analyzeStage1aMeterReference([new Float32Array(n)],sr);
    assert.equal(silent.lraAvailability,"SILENCE");
    assert.equal(silent.measurements.loudnessRangeLu,null);
    assert.equal(silent.equivalentPeakPowerDurationSeconds,0);
    const tooShort=new Float32Array(sr);
    for(let i=0;i<sr;i++) tooShort[i]=0.1*Math.sin(2*Math.PI*1000*i/sr);
    const shorter=analyzeStage1aMeterReference([tooShort],sr);
    assert.equal(shorter.lraAvailability,"TOO_SHORT");
    assert.equal(shorter.measurements.loudnessRangeLu,null);
  }
});

test("Stage 1D preserves ordinary LRA and separates absolute-gate unavailable cases", () => {
  for(const sr of [44100,48000]) {
    const n=20*sr, samples=new Float32Array(n);
    for(let i=0;i<n;i++) samples[i]=(i<10*sr?0.1:0.03162277660168379)*
      Math.sin(2*Math.PI*1000*i/sr);
    const result=analyzeStage1aMeterReference([samples,samples],sr);
    assert.equal(result.lraAvailability,"AVAILABLE");
    assert.ok(Math.abs(result.measurements.loudnessRangeLu-10)<0.15);
    assert.ok(result.equivalentPeakPowerDurationSeconds>0.05);
    const belowGate=new Float32Array(5*sr);
    for(let i=0;i<belowGate.length;i++)
      belowGate[i]=1e-6*Math.sin(2*Math.PI*1000*i/sr);
    const quiet=analyzeStage1aMeterReference([belowGate],sr);
    assert.equal(quiet.lraAvailability,"INSUFFICIENT_GATED_WINDOWS");
    assert.equal(quiet.measurements.integratedLufs,null);
    assert.equal(quiet.measurements.loudnessRangeLu,null);
  }
});

test("Stage 1D LRA validity and true-peak evidence remain disconnected from scoring", async () => {
  const source=await readFile(new URL("../src/lib/liveAudioAnalyzer.ts",import.meta.url),"utf8");
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  const server=await readFile(new URL("../server.ts",import.meta.url),"utf8");
  assert.match(source,/equivalentPeakPowerDurationSeconds/);
  assert.doesNotMatch(source,/equivalentPeakPowerDurationSeconds < 0\\.05/);
  assert.match(source,/no 50 ms LRA availability threshold is applied/);
  assert.equal((source.match(/analyzeStage1aMeterReference\(/g)||[]).length,2);
  assert.match(source,/includeReferenceMeters\?\(\(\)=>\{\s*const result=analyzeStage1aMeterReference\(channels,audio\.sampleRate\)/);
  assert.doesNotMatch(app,/analyzeStage1aMeterReference/);
  assert.doesNotMatch(server,/analyzeStage1aMeterReference/);
});


test("Stage 1D probes 49/51 ms peak energy without imposing LRA availability cutoff", () => {
  for (const sr of [44100, 48000]) {
    const n = 5 * sr;
    // Use 1.0 amplitude to make peak-equivalent duration exactly the pulse
    // duration, apart from integer sample rounding.
    const probe = (durationSeconds) => {
      const pcm = new Float32Array(n);
      pcm.fill(1, sr, sr + Math.round(durationSeconds * sr));
      return analyzeStage1aMeterReference([pcm, pcm], sr);
    };
    const below = probe(0.049);
    const above = probe(0.051);
    assert.ok(below.equivalentPeakPowerDurationSeconds < 0.05);
    assert.ok(above.equivalentPeakPowerDurationSeconds > 0.05);
    for (const result of [below, above]) {
      assert.equal(result.lraAvailability,
        result.measurements.loudnessRangeLu === null ? "INSUFFICIENT_GATED_WINDOWS" : "AVAILABLE");
    }
    // Neither side of the old cutoff automatically suppresses a result.
    assert.ok(Number.isFinite(below.measurements.integratedLufs));
    assert.ok(Number.isFinite(above.measurements.integratedLufs));
  }
});

test("Stage 1D quiet programme plus one peak does not force LRA suppression", () => {
  for (const sr of [44100, 48000]) {
    const n = 10 * sr;
    const pcm = new Float32Array(n);
    for (let i = 0; i < n; i++) pcm[i] = 0.001 * Math.sin(2 * Math.PI * 1000 * i / sr);
    pcm[0] = 1;
    const result = analyzeStage1aMeterReference([pcm, pcm], sr);
    assert.ok(result.equivalentPeakPowerDurationSeconds < 0.05);
    // An isolated peak may distort the exploratory ratio, but cannot
    // independently change LRA availability from the gated-window result.
    // A ten-second continuous tone supplies many gated 3 s observations;
    // a one-sample peak must not erase this window support.
    assert.equal(result.lraAvailability, "AVAILABLE");
    assert.ok(Number.isFinite(result.measurements.loudnessRangeLu));
    assert.ok(Number.isFinite(result.measurements.integratedLufs));
  }
});


test("Stage 2A synthetic FFT energy accounting, Parseval and sample-rate parity", () => {
  for (const sr of [44100, 48000]) {
    const N=4096, seconds=N/sr;
    const zeros=new Float32Array(N);
    const empty=analyzeStage2aSpectralPower([zeros],sr);
    assert.equal(empty.channelTotalPower[0],0);
    assert.equal(empty.channelBandPower[0].reduce((x,y)=>x+y,0),0);
    for (const hz of [1000, 3000, 8000]) {
      // Exact FFT-bin sine: a periodic Hann has spectral lines at k±1.
      const k=Math.round(hz*N/sr), exactHz=k*sr/N;
      const x=Float32Array.from({length:N},(_,i)=>0.4*Math.sin(2*Math.PI*k*i/N));
      const r=analyzeStage2aSpectralPower([x],sr);
      const expected=.4*.4/2;
      assert.ok(Math.abs(r.channelTotalPower[0]-expected)<0.000002,
        "Hann normalized Parseval "+sr+" "+hz);
      const idx=r.bandEdgesHz.findIndex((lo,j)=>j<r.bandEdgesHz.length-1&&exactHz>=lo&&exactHz<r.bandEdgesHz[j+1]);
      assert.ok(idx>=0);
      assert.ok(r.channelBandPower[0][idx]/r.channelTotalPower[0]>.999,
        "known sine energy should remain in target band "+sr+" "+hz);
      const sum=r.channelBandPower[0].reduce((x,y)=>x+y,0)+r.channelUnassignedPower[0];
      assert.ok(Math.abs(sum-r.channelTotalPower[0])<1e-12);
    }
    // Two non-overlapping sine-band components; squared amplitudes add.
    const k1=Math.round(1000*N/sr),k2=Math.round(4000*N/sr);
    const x=Float32Array.from({length:N},(_,i)=>
      0.3*Math.sin(2*Math.PI*k1*i/N)+0.2*Math.sin(2*Math.PI*k2*i/N));
    const multi=analyzeStage2aSpectralPower([x],sr);
    assert.ok(Math.abs(multi.channelTotalPower[0]-(.3**2+.2**2)/2)<2e-6);
    const low=multi.channelBandPower[0][3], high=multi.channelBandPower[0][4];
    assert.ok(Math.abs(low-.3**2/2)<2e-6);
    assert.ok(Math.abs(high-.2**2/2)<2e-6);
    // Channel isolation, including the zero-power right channel.
    const stereo=analyzeStage2aSpectralPower([x,zeros],sr);
    assert.ok(Math.abs(stereo.channelTotalPower[0]-multi.channelTotalPower[0])<1e-12);
    assert.equal(stereo.channelTotalPower[1],0);
    assert.equal(stereo.channelBandPower[1].reduce((x,y)=>x+y,0),0);
    assert.equal(stereo.units,"mean-square-full-scale-pcm");
    assert.equal(stereo.window,"periodic-hann");
    assert.equal(stereo.normalization,"one-sided-parseval-sum-window-squared");
    assert.equal(stereo.fftSize,4096);
    assert.equal(stereo.hopSize,2048);
    assert.ok(seconds>0);
  }
});

test("Stage 2A deterministic white/pink-like noise, boundary and Nyquist accounting", () => {
  for(const sr of [44100,48000]){
    const N=4096; let state=123456789;
    const white=Float32Array.from({length:N},()=>{
      state=(Math.imul(1664525,state)+1013904223)>>>0;
      return (state/4294967296-.5)*.4;
    });
    const w=analyzeStage2aSpectralPower([white],sr);
    const expected=.4**2/12;
    assert.ok(Math.abs(w.channelTotalPower[0]-expected)<.003,
      "white variance compared with analytically known uniform distribution");
    // Coarse 500-2000 and 2000-6000 Hz energy scales with bandwidth.
    const ratio=w.channelBandPower[0][4]/w.channelBandPower[0][3];
    assert.ok(ratio>1.3&&ratio<4.5,"white noise bandwidth ratio "+ratio);
    const pinkish=new Float32Array(N);
    let prev=0;
    for(let i=0;i<N;i++){prev=0.96*prev+white[i];pinkish[i]=prev;}
    const p=analyzeStage2aSpectralPower([pinkish],sr);
    assert.ok(p.channelBandPower[0][3] > p.channelBandPower[0][5],
      "lowpass pink-like synthetic noise has greater mid energy than high treble");
    // At the exact boundary, Hann leakage is expected across both neighbors;
    // the allocation is center-based, conserving all measured FFT energy.
    const k=Math.round(2000*N/sr);
    const edge=Float32Array.from({length:N},(_,i)=>.2*Math.sin(2*Math.PI*k*i/N));
    const b=analyzeStage2aSpectralPower([edge],sr);
    assert.ok(b.channelBandPower[0][3]>0&&b.channelBandPower[0][4]>0);
    assert.ok(Math.abs(b.channelBandPower[0].reduce((x,y)=>x+y,0)+b.channelUnassignedPower[0]-b.channelTotalPower[0])<1e-12);
    // A near-Nyquist sinusoid at 44.1/48k is unassigned above 20 kHz.
    const near=Float32Array.from({length:N},(_,i)=>.1*Math.cos(2*Math.PI*(N/2-2)*i/N));
    const n=analyzeStage2aSpectralPower([near],sr);
    assert.ok(n.channelUnassignedPower[0]>.004);
  }
});

test("Stage 2A is diagnostic only, immutable PCM, has no scoring call sites", async () => {
  const src=await readFile(new URL("../src/lib/liveAudioAnalyzer.ts",import.meta.url),"utf8");
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  const server=await readFile(new URL("../server.ts",import.meta.url),"utf8");
  assert.doesNotMatch(app,/analyzeStage2aSpectralPower|STAGE2A_BANDS_HZ/);
  assert.doesNotMatch(server,/analyzeStage2aSpectralPower|STAGE2A_BANDS_HZ/);
  assert.equal((src.match(/export function analyzeStage2aSpectralPower\(/g)||[]).length,1);
  const pcm=Float32Array.from({length:2048},(_,i)=>Math.sin(i/17));
  const previous=Float32Array.from(pcm);
  const r=analyzeStage2aSpectralPower([pcm],44100);
  assert.deepEqual(pcm,previous);
  assert.equal(r.frames,1);
  assert.throws(()=>analyzeStage2aSpectralPower([new Float32Array(0)],44100),RangeError);
});


test("Stage 2A independently matches time-domain windowed Parseval power", () => {
  const N=4096, hop=2048;
  const window=Float64Array.from({length:N},(_,i)=>0.5-0.5*Math.cos(2*Math.PI*i/N));
  const wsum=window.reduce((a,v)=>a+v*v,0);
  const expected=(pcm,frames)=> {
    let power=0;
    for(let frame=0;frame<frames;frame++)
      for(let i=0;i<N;i++){
        const v=pcm[frame*hop+i]??0;
        power+=(v*window[i])**2/(wsum*frames);
      }
    return power;
  };
  for(const sr of [44100,48000]){
    const n=N+2*hop;
    const pcm=Float32Array.from({length:n},(_,i)=>
      .21*Math.sin(2*Math.PI*941*i/sr)+.08*Math.cos(2*Math.PI*4271*i/sr));
    const r=analyzeStage2aSpectralPower([pcm],sr);
    assert.equal(r.frames,3);
    assert.ok(Math.abs(r.channelTotalPower[0]-expected(pcm,3))<1e-11);
    assert.ok(Math.abs(r.channelBandPower[0].reduce((a,b)=>a+b,0)+r.channelUnassignedPower[0]-expected(pcm,3))<1e-11);
    const short=pcm.slice(0,777);
    const s=analyzeStage2aSpectralPower([short],sr);
    assert.equal(s.frames,1);
    assert.ok(Math.abs(s.channelTotalPower[0]-expected(short,1))<1e-11,
      "zero-padded short buffer must match independent Hann-weighted time energy");
    // Last few samples fall outside the last complete frame.
    const withTail=new Float32Array(N+hop+100);
    withTail.fill(.1);
    const tail=analyzeStage2aSpectralPower([withTail],sr);
    assert.equal(tail.frames,2);
    const changed=Float32Array.from(withTail);
    changed.fill(.9,N+hop);
    const changedResult=analyzeStage2aSpectralPower([changed],sr);
    assert.ok(Math.abs(changedResult.channelTotalPower[0]-tail.channelTotalPower[0])<1e-12,
      "document existing omitted-tail behavior without treating as full-programme RMS");
  }
});

test("Stage 2A independent boundary-bin and leakage accounting", () => {
  for(const sr of [44100,48000]){
    const N=4096;
    for(const edge of [60,250,500,2000,6000,11000,20000]){
      const above=Math.ceil(edge*N/sr), below=above-1;
      if(above>=N/2)continue;
      for(const k of [below,above]){
        const hz=k*sr/N;
        const samples=Float32Array.from({length:N},(_,i)=>.25*Math.sin(2*Math.PI*k*i/N));
        const r=analyzeStage2aSpectralPower([samples],sr);
        const target=r.bandEdgesHz.findIndex((lo,j)=>j<7&&lo<=hz&&hz<r.bandEdgesHz[j+1]);
        const assigned=target>=0?r.channelBandPower[0][target]:r.channelUnassignedPower[0];
        // Periodic Hann spreads sine energy to k-1,k,k+1 (1/6,4/6,1/6).
        assert.ok(assigned/r.channelTotalPower[0]>.65,
          "center bin must dominate its declared half-open band "+sr+" "+edge+" "+k);
        assert.ok(Math.abs(r.channelBandPower[0].reduce((a,b)=>a+b,0)+r.channelUnassignedPower[0]-r.channelTotalPower[0])<1e-11);
      }
    }
  }
});

test("Stage 2A deterministic noise references and omitted-tail invalid PCM", () => {
  const N=4096;
  const win=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/N));
  const norm=win.reduce((a,x)=>a+x*x,0);
  for(const sr of [44100,48000]){
    let state=0x31415926;
    const noise=Float32Array.from({length:N},()=>{
      state=(Math.imul(state,1664525)+1013904223)>>>0;
      return (state/4294967296-.5)*.4;
    });
    const direct=noise.reduce((s,v,i)=>s+(v*win[i])**2,0)/norm;
    const r=analyzeStage2aSpectralPower([noise],sr);
    assert.ok(Math.abs(r.channelTotalPower[0]-direct)<1e-11,
      "deterministic noise must agree with independently computed weighted variance");
    const bad=new Float32Array(N+200);
    bad[bad.length-1]=Number.NaN;
    assert.throws(()=>analyzeStage2aSpectralPower([bad],sr),RangeError,
      "invalid trailing PCM must not pass validation just because final frame is omitted");
  }
});


test("Stage 2A coverage reports sample union, omitted tail and zero padding", () => {
  for(const sr of [44100,48000]){
    for(const [length,frames,represented,omitted,padded] of [
      [777,1,777,0,3319],[4096,1,4096,0,0],
      [6144,2,6144,0,0],[6244,2,6144,100,0],
      [8192,3,8192,0,0],[8292,3,8192,100,0],
    ]){
      const r=analyzeStage2aSpectralPower([new Float32Array(length)],sr);
      assert.equal(r.inputSampleCount,length);
      assert.equal(r.frames,frames);
      assert.equal(r.representedSampleCount,represented);
      assert.equal(r.omittedTrailingSampleCount,omitted);
      assert.equal(r.zeroPaddedSampleCount,padded);
      assert.equal(r.representedSampleCount+r.omittedTrailingSampleCount,length);
    }
  }
});

test("Stage 2A independent analytic per-band spectral power reference", () => {
  const N=4096,edges=[20,60,250,500,2000,6000,11000,20000],amp=.3;
  for(const sr of [44100,48000]){
    const hzPerBin=sr/N;
    // Exact-bin tone has periodic-Hann bin weights 1/6, 4/6, 1/6
    // of A²/2. This expected result does not use the implementation FFT.
    for(let b=0;b<7;b++){
      const center=(edges[b]+edges[b+1])/2;
      const k=Math.round(center/hzPerBin);
      if(k<3||k>N/2-3)continue;
      const samples=Float32Array.from({length:N},(_,i)=>amp*Math.sin(2*Math.PI*k*i/N));
      const measured=analyzeStage2aSpectralPower([samples],sr);
      const expectedBands=new Array(7).fill(0);
      let expectedUnassigned=0;
      for(const [bin,weight] of [[k-1,1/6],[k,4/6],[k+1,1/6]]){
        const freq=bin*hzPerBin, power=(amp*amp/2)*weight;
        const band=edges.findIndex((lo,j)=>j<7&&freq>=lo&&freq<edges[j+1]);
        if(band<0)expectedUnassigned+=power;
        else expectedBands[band]+=power;
      }
      for(let j=0;j<7;j++)
        assert.ok(Math.abs(measured.channelBandPower[0][j]-expectedBands[j])<2e-8,
          "analytic Hann band "+sr+" target "+b+" measured "+j);
      assert.ok(Math.abs(measured.channelUnassignedPower[0]-expectedUnassigned)<2e-8);
      assert.ok(Math.abs(measured.channelTotalPower[0]-amp*amp/2)<2e-8);
    }
  }
});


test("Stage 2B1 calibrated low-band steady PCM references at 44.1/48k",()=>{
  for(const sr of [44100,48000]){
    const N=4096,kSub=Math.round(40*N/sr),kBass=Math.round(120*N/sr);
    const samples=Float32Array.from({length:8192},(_,i)=>
      .2*Math.sin(2*Math.PI*kSub*i/N)+.3*Math.sin(2*Math.PI*kBass*i/N));
    const r=analyzeStage2b1LowFrequency([samples],sr);
    assert.equal(r.frames.length,3);
    for(const fr of r.frames){
      assert.ok(Math.abs(fr.channelBandPower[0][0]-.2**2/2)<2e-7);
      assert.ok(Math.abs(fr.channelBandPower[0][1]-.3**2/2)<2e-7);
      assert.equal(fr.startSeconds,fr.startSample/sr);
      assert.equal(fr.centerSeconds,(fr.startSample+2048)/sr);
    }
    assert.deepEqual(r.frames[0].channelBandPowerChangeDb,[[null,null]]);
    for(const fr of r.frames.slice(1)){
      assert.ok(Math.abs(fr.channelBandPowerChangeDb[0][0])<1e-7);
      assert.ok(Math.abs(fr.channelBandPowerChangeDb[0][1])<1e-7);
      assert.deepEqual(fr.transientLikeRise,[[false,false]]);
    }
    assert.equal(r.omittedTrailingSampleCount,0);
  }
});

test("Stage 2B1 synthetic silence, burst rise and independent stereo channels",()=>{
  for(const sr of [44100,48000]){
    const N=4096,k=Math.round(110*N/sr);
    const quiet=Float32Array.from({length:8192},(_,i)=>
      i<4096?0.025*Math.sin(2*Math.PI*k*i/N):.25*Math.sin(2*Math.PI*k*i/N));
    const silent=new Float32Array(8192);
    const r=analyzeStage2b1LowFrequency([quiet,silent],sr);
    assert.equal(r.channelCount,2);
    assert.equal(r.frames.length,3);
    assert.equal(r.frames[0].channelBandPower[1][1],0);
    assert.equal(r.frames[0].channelBandPowerChangeDb[0][1],null);
    assert.equal(r.frames[1].channelBandPowerChangeDb[1][1],null);
    assert.equal(r.frames[1].transientLikeRise[0][1],true);
    assert.ok(r.frames[1].channelBandPowerChangeDb[0][1]>6);
    assert.equal(r.frames[2].transientLikeRise[0][1],false);
    const z=analyzeStage2b1LowFrequency([silent],sr);
    assert.ok(z.frames.every(f=>f.channelBandPower[0].every(v=>v===0)));
    assert.ok(z.frames.every(f=>f.channelBandPowerChangeDb[0].every(v=>v===null)));
  }
});

test("Stage 2B1 short input and unmeasured tail expose honest coverage",()=>{
  for(const sr of [44100,48000]){
    const x=new Float32Array(777);
    const short=analyzeStage2b1LowFrequency([x],sr);
    assert.equal(short.frames.length,1);
    assert.equal(short.representedSampleCount,777);
    assert.equal(short.zeroPaddedSampleCount,3319);
    assert.equal(short.omittedTrailingSampleCount,0);
    const y=new Float32Array(6244);
    const before=analyzeStage2b1LowFrequency([y],sr);
    y.fill(.9,6144);
    const after=analyzeStage2b1LowFrequency([y],sr);
    assert.equal(after.omittedTrailingSampleCount,100);
    assert.deepEqual(after.frames.map(f=>f.channelBandPower),before.frames.map(f=>f.channelBandPower));
    y[6243]=NaN;
    assert.throws(()=>analyzeStage2b1LowFrequency([y],sr),RangeError);
  }
});

test("Stage 2B1 remains unconnected to production scoring",async()=>{
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  const server=await readFile(new URL("../server.ts",import.meta.url),"utf8");
  assert.doesNotMatch(app,/analyzeStage2b1LowFrequency/);
  assert.doesNotMatch(server,/analyzeStage2b1LowFrequency/);
});


test("Stage 2B1 low-energy floor, silence and zero-to-signal transitions",()=>{
  for(const sr of [44100,48000]){
    const N=4096,k=Math.round(110*N/sr);
    const generate=(amp)=>Float32Array.from({length:N+2048},(_,i)=>amp*Math.sin(2*Math.PI*k*i/N));
    const silent=analyzeStage2b1LowFrequency([generate(0)],sr);
    assert.equal(silent.frames[1].channelBandPowerChangeDb[0][1],null);
    const near=analyzeStage2b1LowFrequency([generate(1e-7)],sr);
    assert.equal(near.frames[1].channelBandPowerChangeDb[0][1],null);
    const measured=analyzeStage2b1LowFrequency([generate(.1)],sr);
    assert.equal(measured.minimumValidBandPower,1e-12);
    assert.ok(Math.abs(measured.frames[1].channelBandPowerChangeDb[0][1])<1e-8);
    const x=new Float32Array(N+2048);
    for(let i=N;i<x.length;i++)x[i]=.1*Math.sin(2*Math.PI*k*i/N);
    const onset=analyzeStage2b1LowFrequency([x],sr);
    assert.equal(onset.frames[1].channelBandPowerChangeDb[0][1],null);
    assert.equal(onset.frames[1].transientLikeRise[0][1],null);
  }
});

test("Stage 2B1 exploratory 6 dB rise marker brackets threshold",()=>{
  for(const sr of [44100,48000]){
    const N=4096,k=Math.round(110*N/sr);
    // Exponential envelope scales samples one hop apart by exactly
    // 10^(targetDb/20), preserving Hann-windowed power-ratio expectations.
    const make=(targetDb)=>Float32Array.from({length:N+2048},(_,i)=>
      .001*Math.pow(10,(targetDb/20)*(i/2048))*Math.sin(2*Math.PI*k*i/N));
    const below=analyzeStage2b1LowFrequency([make(5.9)],sr);
    const above=analyzeStage2b1LowFrequency([make(6.1)],sr);
    const low=below.frames[1].channelBandPowerChangeDb[0][1];
    const high=above.frames[1].channelBandPowerChangeDb[0][1];
    assert.ok(low!==null&&high!==null&&Math.abs(low-5.9)<.001&&Math.abs(high-6.1)<.001&&low<6&&high>6,
      "actual calibrated frame-power ratio must straddle 6 dB");
    assert.equal(below.frames[1].transientLikeRise[0][1],false);
    assert.equal(above.frames[1].transientLikeRise[0][1],true);
  }
});

test("Stage 2B1 bounded synthetic 60s stereo performance at both sample rates",()=>{
  for(const sr of [44100,48000]){
    const n=sr*60,l=new Float32Array(n),r=new Float32Array(n);
    for(let i=0;i<n;i++){
      l[i]=.09*Math.sin(2*Math.PI*73*i/sr);
      r[i]=.07*Math.sin(2*Math.PI*137*i/sr);
    }
    const start=performance.now();
    const result=analyzeStage2b1LowFrequency([l,r],sr);
    const elapsed=performance.now()-start;
    const expected=1+Math.floor((n-4096)/2048);
    assert.equal(result.frames.length,expected);
    assert.equal(result.frames[0].channelBandPower.length,2);
    assert.ok(elapsed<20000,"Stage 2B1 60s stereo "+sr+" exceeded 20s: "+elapsed.toFixed(1)+"ms");
    console.log("Stage 2B1 60s stereo "+sr+": "+elapsed.toFixed(1)+"ms; frames="+expected+"; FFTs="+expected*2+"; PCM bytes="+(l.byteLength+r.byteLength));
  }
});


// Stage 2H-1 frozen pre-optimization Stage 2B2 frame calculation.
// Deliberately preserves main@8e37af4d's Array.from(out) per-channel,
// per-frame behavior as an independent operation-level comparison oracle.
// This TEST-only legacy reference is not wired to any application path.
function stage2h1FrozenLegacyFrames(channels,sampleRate) {
  const fftSize=4096,hopSize=2048,count=channels[0].length;
  const frameCount=count<fftSize?1:1+Math.floor((count-fftSize)/hopSize);
  const minimumValidBandPower=1e-12;
  const completeCancellationRelativePowerTolerance=1e-12;
  const fft=new FFT(fftSize);
  const window=Float64Array.from({length:fftSize},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/fftSize));
  const w2=window.reduce((sum,x)=>sum+x*x,0);
  const input=fft.createComplexArray(),out=fft.createComplexArray();
  const frames=[];
  for(let frame=0;frame<frameCount;frame++){
    const startSample=frame*hopSize;
    const spectra=[];
    for(const ch of channels){
      for(let i=0;i<fftSize;i++){
        input[2*i]=(ch[startSample+i]??0)*window[i];
        input[2*i+1]=0;
      }
      fft.transform(out,input);
      spectra.push(Array.from(out));
    }
    const accum=Array.from({length:2},()=>({leftPower:0,rightPower:0,crossPower:0}));
    for(let k=0;k<=fftSize/2;k++){
      const hz=k*sampleRate/fftSize;
      const band=hz>=20&&hz<60?0:hz>=60&&hz<250?1:-1;
      if(band<0)continue;
      const a=spectra[0],b=spectra[1]??spectra[0];
      const ar=a[2*k],ai=a[2*k+1],br=b[2*k],bi=b[2*k+1];
      const factor=(k===0||k===fftSize/2?1:2)/(fftSize*w2);
      const target=accum[band];
      target.leftPower+=(ar*ar+ai*ai)*factor;
      if(channels.length===2){
        target.rightPower+=(br*br+bi*bi)*factor;
        target.crossPower+=(ar*br+ai*bi)*factor;
      }
    }
    const bands=accum.map(({leftPower,rightPower,crossPower})=>{
      if(channels.length===1)return {leftPower,rightPower,crossPower,monoPower:0,
        asymmetryDb:null,correlation:null,monoChangeDb:null,status:"MONO_NOT_APPLICABLE"};
      const average=(leftPower+rightPower)/2;
      const monoPower=Math.max(0,(leftPower+rightPower+2*crossPower)/4);
      let asymmetryDb=null,correlation=null,monoChangeDb=null;
      let status="VALID";
      if(average<=minimumValidBandPower)status="INSUFFICIENT_ENERGY";
      else if(leftPower<=minimumValidBandPower||rightPower<=minimumValidBandPower){
        status="SINGLE_CHANNEL";
        if(monoPower>0)monoChangeDb=10*Math.log10(monoPower/average);
      }else{
        asymmetryDb=10*Math.log10(leftPower/rightPower);
        correlation=crossPower/Math.sqrt(leftPower*rightPower);
        const ratio=monoPower/average;
        if(ratio<=completeCancellationRelativePowerTolerance)status="COMPLETE_CANCELLATION";
        else monoChangeDb=10*Math.log10(ratio);
      }
      return {leftPower,rightPower,crossPower,monoPower,asymmetryDb,correlation,monoChangeDb,status};
    });
    frames.push({startSample,centerSeconds:(startSample+fftSize/2)/sampleRate,bands});
  }
  return frames;
}

test("Stage 2H-1 exact legacy-vs-reused FFT equivalence across rates, channels, band edges and tails",()=>{
  let cases=0,totalFrames=0;
  for(const sr of [44100,48000,96000,192000]){
    const tone=(length,hz,amplitude=.2,phase=0)=>Float32Array.from(
      {length},(_,i)=>amplitude*Math.sin(2*Math.PI*hz*i/sr+phase));
    const invert=(a,scale=-1)=>Float32Array.from(a,v=>v*scale);
    const sample=tone(4096,120);
    const long=Math.floor(sr*.2);
    const casesForRate=[
      ["mono-short-padded", [tone(777,59.9)]],
      ["mono-multi-frame", [tone(8192,125)]],
      ["stereo-silence", [new Float32Array(4096),new Float32Array(4096)]],
      ["single-channel-energy", [sample,new Float32Array(4096)]],
      ["exact-opposite-phase", [sample,invert(sample)]],
      ["near-cancellation", [sample,invert(sample,-(1-4e-7))]],
      ["unequal-gain", [sample,invert(sample,.27)]],
      ["quadrature", [sample,tone(4096,120,.2,Math.PI/2)]],
      ["60Hz-boundary-leakage", [tone(8192,59.9),tone(8192,60.1)]],
      ["250Hz-boundary-leakage", [tone(8192,249.9),tone(8192,250.1)]],
      ["short-4095", [tone(4095,35),tone(4095,120)]],
      ["boundary-4096", [tone(4096,75),tone(4096,155)]],
      ["just-over-window-4097", [tone(4097,75),tone(4097,155)]],
      ["omitted-100-samples-6244", [tone(6244,95),tone(6244,115)]],
      ["multi-frame-different-stereo", [tone(long,85,.12),tone(long,145,.09,.07)]],
    ];
    for(const [label,channels] of casesForRate){
      const originals=channels.map(x=>x.slice());
      const legacy=stage2h1FrozenLegacyFrames(channels,sr);
      const optimized=analyzeStage2b2Stereo(channels,sr);
      assert.deepStrictEqual(optimized.frames,legacy,
        "Stage 2H-1 must preserve every exact floating-point result/status, "+sr+"Hz "+label);
      const count=channels[0].length;
      const frames=count<4096?1:1+Math.floor((count-4096)/2048);
      const represented=Math.min(count,(frames-1)*2048+4096);
      assert.equal(optimized.method,"stage2b2-band-stereo-v1");
      assert.equal(optimized.fftSize,4096);
      assert.equal(optimized.hopSize,2048);
      assert.equal(optimized.sampleRate,sr);
      assert.equal(optimized.frames.length,frames);
      assert.equal(optimized.inputSampleCount,count);
      assert.equal(optimized.representedSampleCount,represented);
      assert.equal(optimized.omittedTrailingSampleCount,count-represented);
      assert.equal(optimized.zeroPaddedSampleCount,Math.max(0,4096-count));
      assert.deepStrictEqual(optimized.bandsHz,[20,60,250]);
      assert.equal(optimized.minimumValidBandPower,1e-12);
      assert.equal(optimized.completeCancellationRelativePowerTolerance,1e-12);
      for(let ch=0;ch<channels.length;ch++)assert.deepStrictEqual(channels[ch],originals[ch],
        "Stage 2H-1 must not mutate the PCM "+sr+"Hz "+label);
      cases++;totalFrames+=frames;
    }
  }
  assert.equal(cases,60);
  console.log("Stage 2H-1 EXACT legacy-vs-reused FFT:",cases,
    "cases; sample rates=44.1/48/96/192 kHz; total frames=",totalFrames);
});


test("Stage 2H-1B ABBA paired performance and exact frozen-reference parity",async()=>{
  // Observational Node benchmark, never an acceptance threshold or CPU/RSS metric.
  const scenarios=[[44100,60],[48000,60],[96000,15],[192000,15]];
  const orders=["LO","OL","OL","LO","LO","OL","OL","LO"];
  const median=a=>{
    const v=[...a].sort((x,y)=>x-y),n=v.length;
    return n%2?v[(n-1)/2]:(v[n/2-1]+v[n/2])/2;
  };
  const gcEvents=[];
  let observer=null;
  if(typeof PerformanceObserver==="function" &&
      PerformanceObserver.supportedEntryTypes?.includes("gc")){
    try{
      observer=new PerformanceObserver(list=>{
        for(const e of list.getEntries())gcEvents.push({
          at:e.startTime,duration:e.duration,kind:e.detail?.kind??null
        });
      });
      observer.observe({entryTypes:["gc"]});
    }catch{observer=null;}
  }
  try{
    for(const [sr,seconds] of scenarios){
      const n=sr*seconds,left=new Float32Array(n),right=new Float32Array(n);
      for(let i=0;i<n;i++){
        left[i]=.09*Math.sin(2*Math.PI*85*i/sr);
        right[i]=.075*Math.sin(2*Math.PI*125*i/sr+.15);
      }
      const channels=[left,right];
      // Full-size warm-up: absent from recorded timings.
      stage2h1FrozenLegacyFrames(channels,sr);
      analyzeStage2b2Stereo(channels,sr);
      const runStart=performance.now(),heapBefore=process.memoryUsage().heapUsed;
      const pairs=[];
      const timed=fn=>{
        const t=performance.now(),value=fn();
        return {ms:performance.now()-t,value};
      };
      for(const [rep,order] of orders.entries()){
        let legacy,optimized;
        if(order==="LO"){
          legacy=timed(()=>stage2h1FrozenLegacyFrames(channels,sr));
          optimized=timed(()=>analyzeStage2b2Stereo(channels,sr));
        }else{
          optimized=timed(()=>analyzeStage2b2Stereo(channels,sr));
          legacy=timed(()=>stage2h1FrozenLegacyFrames(channels,sr));
        }
        assert.deepStrictEqual(optimized.value.frames,legacy.value,
          "Stage 2H-1B exact parity at "+sr+"Hz pair "+rep);
        assert.ok(legacy.ms<20000&&optimized.ms<20000,"20-second per-call guard");
        pairs.push({order,legacyMs:+legacy.ms.toFixed(1),
          reusedMs:+optimized.ms.toFixed(1),
          ratio:+(optimized.ms/legacy.ms).toFixed(4)});
      }
      const runEnd=performance.now(),heapAfter=process.memoryUsage().heapUsed;
      await new Promise(resolve=>setImmediate(resolve));
      const observedGc=gcEvents.filter(e=>e.at>=runStart&&e.at<=runEnd);
      const frameCount=1+Math.floor((n-4096)/2048);
      assert.equal(pairs.length,8);
      console.log("Stage 2H-1B PAIRED "+sr+"Hz "+seconds+"s "+
        JSON.stringify({pairs,
          legacyMedianMs:+median(pairs.map(p=>p.legacyMs)).toFixed(1),
          optimizedMedianMs:+median(pairs.map(p=>p.reusedMs)).toFixed(1),
          medianPairRatio:+median(pairs.map(p=>p.ratio)).toFixed(4),
          medianRatioLegacyFirst:+median(pairs.filter(p=>p.order==="LO").map(p=>p.ratio)).toFixed(4),
          medianRatioOptimizedFirst:+median(pairs.filter(p=>p.order==="OL").map(p=>p.ratio)).toFixed(4),
          frames:frameCount,
          removedSpectrumArrayCopies:2*frameCount,
          newPerFrameSpectrumCopies:0,
          heapBeforeBytes:heapBefore,heapAfterBytes:heapAfter,
          gcObserverAvailable:!!observer,
          gcEventsObserved:observedGc.length,
          gcObservedDurationMs:+observedGc.reduce((a,e)=>a+e.duration,0).toFixed(1),
          interpretation:"Wall time; GC and JS heap are observational only; not exclusive Worker CPU, RSS, peak memory, or causal attribution"
        }));
    }
  }finally{observer?.disconnect();}
});


test("Stage 2H-2A Stage 2G-6 FFT allocation report fails closed on analyzer/harness divergence",async()=>{
  const source=await readFile(new URL("../src/lib/liveAudioAnalyzer.ts",import.meta.url),"utf8");
  const harness=await readFile(new URL("./auralis-stage2g1-browser-harness.html",import.meta.url),"utf8");
  const check=(analyzerText,htmlText)=>{
    const start=analyzerText.indexOf("export function analyzeStage2b2Stereo(");
    const end=analyzerText.indexOf("export function assembleStage2c1EngineeringEvidence(",start);
    assert.ok(start>=0&&end>start,"Stage 2H-2A requires identifiable Stage 2B2 function");
    const compact=analyzerText.slice(start,end)
      .replace(/\/\*[\s\S]*?\*\//g,"")
      .replace(/\/\/[^\r\n]*/g,"")
      .replace(/\s+/g,"");
    const frameLoop=compact.indexOf("for(letframe=0;frame<frameCount;frame++)");
    assert.ok(frameLoop>0,"Stage 2H-2A requires exact audited FFT frame loop");
    const setup=compact.slice(0,frameLoop),perFrame=compact.slice(frameLoop);
    assert.ok(setup.includes("constinput=fft.createComplexArray(),leftSpectrum=fft.createComplexArray()"),
      "Stage 2H-2A input/left FFT allocations changed");
    assert.ok(setup.includes("constrightSpectrum=channels.length===2?fft.createComplexArray():leftSpectrum"),
      "Stage 2H-2A reusable right-output/mono contract changed");
    assert.ok(perFrame.includes("fft.transform(chIndex===0?leftSpectrum:rightSpectrum,input)"),
      "Stage 2H-2A direct FFT output write changed");
    assert.ok(perFrame.includes("consta=leftSpectrum,b=rightSpectrum"),
      "Stage 2H-2A FFT band data source changed");
    assert.doesNotMatch(perFrame,/Array\.from\(out\)|spectra\.push\(|createComplexArray\(/,
      "Stage 2H-2A unexpected per-frame spectrum allocation");

    const guardStart=htmlText.indexOf("function assertStage2b2ReusableFftSourceContract()");
    const guardEnd=htmlText.indexOf("// Chromium-specific",guardStart);
    assert.ok(guardStart>=0&&guardEnd>guardStart,"Stage 2G-6 source audit must be present");
    const guard=htmlText.slice(guardStart,guardEnd);
    assert.ok(htmlText.includes('import { analyzeStage2b2Stereo } from "/src/lib/liveAudioAnalyzer.ts";'),
      "Stage 2G-6 must inspect actual imported analyzer, not a hardcoded value");
    for(const contract of [
      "constinput=fft.createComplexArray(),leftSpectrum=fft.createComplexArray()",
      "constrightSpectrum=channels.length===2?fft.createComplexArray():leftSpectrum",
      "fft.transform(chIndex===0?leftSpectrum:rightSpectrum,input)",
      "consta=leftSpectrum,b=rightSpectrum",
      "Stage 2G-6 FFT allocation source changed; refusing stale copy estimates"
    ])assert.ok(guard.includes(contract),"Stage 2G-6 runtime guard missing "+contract);
    assert.ok(guard.includes("!/"+"Array\\.from\\(out\\)|spectra\\.push\\(|createComplexArray\\(/"+".test(perFrame)"),
      "Stage 2G-6 runtime guard must reject new frame allocations");
    assert.ok(htmlText.includes('if(allocation)results.policy.stage2b2SourceGuard=assertStage2b2ReusableFftSourceContract();'),
      "Stage 2G-6 must run source audit before cases");
    const proxyStart=htmlText.indexOf("const reusableOutputArrays=channelCount;");
    const proxyEnd=htmlText.indexOf('if(typeof structuredClone==="function")',proxyStart);
    assert.ok(proxyStart>=0&&proxyEnd>proxyStart,"Stage 2G-6 allocation proxy not found");
    const proxy=htmlText.slice(proxyStart,proxyEnd);
    for(const expected of [
      "calculatedCopyOperations:0,",
      "calculatedNumericElements:0,",
      "conceptualEightByteEquivalent:0,",
      "reusableFftOutputArrayCount:reusableOutputArrays,",
      "reusableFftOutputNumericElementsPerArray:2*fftSize,",
      "reusableFftOutputTotalNumericElements:reusableOutputArrays*2*fftSize,",
      'reusableFftOutputAllocationFrequency:"ONCE_PER_STAGE2B2_INVOCATION"',
      "reusableFftOutputActualAllocatedBytes:null,",
      "measuredWorkerFftAllocationBytes:null,",
      "measuredWorkerPeakMemoryBytes:null,",
      "actualWorkerToMainCloneMs:null,",
      "actualWorkerToMainCloneBytes:null,",
      'accountingType:"SOURCE_DERIVED_ZERO_PER_FRAME_SPECTRUM_COPIES_NOT_MEMORY_MEASUREMENT"'
    ])assert.ok(proxy.includes(expected),"Stage 2G-6 allocation report contract missing "+expected);
    assert.ok(htmlText.includes("entry.allocationProxy.calculatedCopyOperations===0") &&
      htmlText.includes('results.policy.stage2b2SourceGuard==="VERIFIED_STAGE2H1B_REUSABLE_OUTPUT_ARRAYS"'),
      "Stage 2G-6 case-level zero-copy assertion missing");
    assert.doesNotMatch(proxy,/expectedFrames\*channelCount/,"Stale per-frame copy estimate detected");
    // Historical mode routes and bounded-run constraints must survive the fix.
    for(const route of [
      'query.get("autorun")','query.get("profile")','query.get("matched")',
      'query.get("memory")','query.get("allocation")'
    ])assert.ok(htmlText.includes(route),"Stage 2G mode routing lost: "+route);
    for(const guardrail of [
      "const maxCasePcmBytes = 24 * 1024 * 1024",
      "maxDecodedPcmMiBPerCase:24,workerTimeoutMs:30000",
      "noRetries:true,allCasesSequential:true",
      "stopOnFirstFailure:true",
      "results.completedMeasuredRuns===6",
      "if (!allowedHost)",
    ])assert.ok(htmlText.includes(guardrail),"Stage 2G resource/safety guard lost: "+guardrail);
  };
  check(source,harness);
  // Exercise the ACTUAL harness guard against the imported TypeScript/JS
  // analyzer function, not only the text signatures above. Node and Vite
  // transpilation differ; one real local Chrome run remains necessary.
  const guardStart=harness.indexOf("function assertStage2b2ReusableFftSourceContract()");
  const guardEnd=harness.indexOf("// Chromium-specific",guardStart);
  const guardCode=harness.slice(guardStart,guardEnd);
  const runRuntimeGuard=new Function("analyzeStage2b2Stereo","assert",
    guardCode+";return assertStage2b2ReusableFftSourceContract();");
  assert.equal(runRuntimeGuard(analyzeStage2b2Stereo,(ok,msg)=>assert.ok(ok,msg)),
    "VERIFIED_STAGE2H1B_REUSABLE_OUTPUT_ARRAYS");
  assert.throws(()=>runRuntimeGuard(()=>{},(ok,msg)=>assert.ok(ok,msg)),
    /requires audited FFT frame loop/);
  const replaceOne=(text,from,to)=>{
    assert.equal(text.split(from).length,2,"mutation precondition must occur exactly once");
    return text.replace(from,to);
  };
  // Deliberately corrupt each side independently. Every case must fail CI,
  // rather than permitting a stale or unguarded 2G-6 PASS.
  assert.throws(()=>check(replaceOne(source,
    "fft.transform(chIndex===0?leftSpectrum:rightSpectrum,input);",
    "fft.transform(out,input);"),harness),/direct FFT output write changed/);
  assert.throws(()=>check(replaceOne(source,
    "const rightSpectrum=channels.length===2?fft.createComplexArray():leftSpectrum;",
    "const rightSpectrum=fft.createComplexArray();"),harness),/reusable right-output/);
  assert.throws(()=>check(replaceOne(source,
    "const accum=Array.from({length:2}",
    "spectra.push(Array.from(out));const accum=Array.from({length:2}"),harness),
    /unexpected per-frame spectrum allocation/);
  assert.throws(()=>check(source,replaceOne(harness,
    "calculatedCopyOperations:0,","calculatedCopyOperations:expectedFrames*channelCount,")),
    /allocation report contract missing/);
  assert.throws(()=>check(source,replaceOne(harness,
    "if(allocation)results.policy.stage2b2SourceGuard=assertStage2b2ReusableFftSourceContract();",
    'if(allocation)results.policy.stage2b2SourceGuard="UNVERIFIED";')),
    /must run source audit before cases/);
  for(const scenario of [
    {sampleRate:48000,seconds:0.2,frames:3},
    {sampleRate:48000,seconds:15,frames:350},
    {sampleRate:192000,seconds:15,frames:1405},
  ]){
    const samples=Math.max(4096,Math.ceil(scenario.sampleRate*scenario.seconds));
    assert.equal(samples<4096?1:1+Math.floor((samples-4096)/2048),scenario.frames);
    assert.ok(samples*2*4<=24*1024*1024);
    assert.equal(2*4096*2,16384); // two reusable 8192-number complex outputs
  }
  console.log("Stage 2H-2A source/harness synchronization: PASS; five deliberate divergence mutations rejected");
});

test("Stage 2B2 analytical stereo polarity, gain, quadrature and mono sum",()=>{
  for(const sr of [44100,48000]){
    const N=4096,k1=Math.round(40*N/sr),k2=Math.round(120*N/sr);
    for(const k of [k1,k2]){
      const x=Float32Array.from({length:N},(_,i)=>.2*Math.sin(2*Math.PI*k*i/N));
      const neg=Float32Array.from(x,v=>-v);
      const half=Float32Array.from(x,v=>v/2);
      const orth=Float32Array.from({length:N},(_,i)=>.2*Math.cos(2*Math.PI*k*i/N));
      const idx=k===k1?0:1;
      const same=analyzeStage2b2Stereo([x,x],sr).frames[0].bands[idx];
      assert.equal(same.status,"VALID");
      assert.ok(Math.abs(same.correlation-1)<1e-6);
      assert.ok(Math.abs(same.monoChangeDb)<.001);
      assert.ok(Math.abs(same.monoPower-.02)<2e-7);
      const opposite=analyzeStage2b2Stereo([x,neg],sr).frames[0].bands[idx];
      assert.equal(opposite.status,"COMPLETE_CANCELLATION");
      assert.equal(opposite.monoChangeDb,null);
      assert.ok(Math.abs(opposite.correlation+1)<1e-6);
      const gain=analyzeStage2b2Stereo([x,half],sr).frames[0].bands[idx];
      assert.ok(Math.abs(gain.asymmetryDb-20*Math.log10(2))<.001);
      const quadrature=analyzeStage2b2Stereo([x,orth],sr).frames[0].bands[idx];
      assert.ok(Math.abs(quadrature.correlation)<1e-6);
      assert.ok(Math.abs(quadrature.monoChangeDb+10*Math.log10(2))<.001);
      assert.ok(Math.abs(quadrature.monoPower-(quadrature.leftPower+quadrature.rightPower)/4)<2e-7);
    }
  }
});

test("Stage 2B2 silence, mono, one-sided, coverage, invalid tail and bands",()=>{
  for(const sr of [44100,48000]){
    const N=4096,k=Math.round(105*N/sr);
    const x=Float32Array.from({length:N},(_,i)=>.2*Math.sin(2*Math.PI*k*i/N));
    const zero=new Float32Array(N);
    assert.equal(analyzeStage2b2Stereo([x],sr).frames[0].bands[1].status,"MONO_NOT_APPLICABLE");
    assert.equal(analyzeStage2b2Stereo([zero,zero],sr).frames[0].bands[1].status,"INSUFFICIENT_ENERGY");
    const single=analyzeStage2b2Stereo([x,zero],sr).frames[0].bands[1];
    assert.equal(single.status,"SINGLE_CHANNEL");
    assert.equal(single.correlation,null);
    assert.equal(single.asymmetryDb,null);
    assert.ok(Math.abs(single.monoChangeDb+10*Math.log10(2))<.001);
    const short=analyzeStage2b2Stereo([new Float32Array(777),new Float32Array(777)],sr);
    assert.equal(short.zeroPaddedSampleCount,3319);
    const a=new Float32Array(6244),b=new Float32Array(6244);
    const baseline=analyzeStage2b2Stereo([a,b],sr);
    a.fill(.3,6144);
    const changed=analyzeStage2b2Stereo([a,b],sr);
    assert.equal(changed.omittedTrailingSampleCount,100);
    assert.deepEqual(changed.frames,baseline.frames);
    a[6243]=NaN;
    assert.throws(()=>analyzeStage2b2Stereo([a,b],sr),RangeError);
  }
});

test("Stage 2B2 60-second stereo synthetic bounded performance",()=>{
  for(const sr of [44100,48000]){
    const n=sr*60,l=new Float32Array(n),r=new Float32Array(n);
    for(let i=0;i<n;i++){
      l[i]=.08*Math.sin(2*Math.PI*83*i/sr);
      r[i]=.07*Math.sin(2*Math.PI*83*i/sr);
    }
    const start=performance.now(),result=analyzeStage2b2Stereo([l,r],sr);
    const elapsed=performance.now()-start;
    assert.equal(result.frames.length,1+Math.floor((n-4096)/2048));
    assert.ok(elapsed<20000,"Stage 2B2 60s "+sr+" exceeded 20s: "+elapsed+"ms");
    console.log("Stage 2B2 60s stereo "+sr+": "+elapsed.toFixed(1)+"ms; frames="+result.frames.length);
  }
});

test("Stage 2B2 is not connected to production scoring",async()=>{
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  const server=await readFile(new URL("../server.ts",import.meta.url),"utf8");
  assert.doesNotMatch(app,/analyzeStage2b2Stereo/);
  assert.doesNotMatch(server,/analyzeStage2b2Stereo/);
});


test("Stage 2B2 independent direct mono FFT and unequal-gain reference",()=>{
  for(const sr of [44100,48000]){
    const N=4096,k=Math.round(110*N/sr), gain=.13;
    const l=Float32Array.from({length:N},(_,i)=>.2*Math.sin(2*Math.PI*k*i/N));
    const r=Float32Array.from(l,v=>gain*v);
    const mono=Float32Array.from(l,(v,i)=>(v+r[i])/2);
    // Reference mono power comes from the independently tested Stage 2A
    // spectral analyzer of a physically summed PCM waveform, not 2B2.
    const independent=analyzeStage2aSpectralPower([mono],sr).channelBandPower[0][1];
    const measurement=analyzeStage2b2Stereo([l,r],sr).frames[0].bands[1];
    assert.ok(Math.abs(measurement.monoPower-independent)<2e-8);
    assert.ok(Math.abs(measurement.asymmetryDb-20*Math.log10(1/gain))<.001);
    assert.ok(Math.abs(measurement.correlation-1)<1e-6);
    const avg=(measurement.leftPower+measurement.rightPower)/2;
    assert.ok(Math.abs(measurement.monoChangeDb-10*Math.log10(independent/avg))<.001);
  }
});

test("Stage 2B2 relative near-cancellation crossing and small phase offsets",()=>{
  for(const sr of [44100,48000]){
    const N=4096,k=Math.round(110*N/sr), amp=.2;
    const left=Float32Array.from({length:N},(_,i)=>amp*Math.sin(2*Math.PI*k*i/N));
    for(const epsilon of [4e-7,4e-6,1e-4]){
      // Analytic gain mismatch: R=-(1-epsilon)L.
      // Relative mono power is epsilon^2/[2*(1+(1-epsilon)^2)].
      const right=Float32Array.from(left,x=>-(1-epsilon)*x);
      const b=analyzeStage2b2Stereo([left,right],sr).frames[0].bands[1];
      const expected=epsilon*epsilon/(2*(1+(1-epsilon)**2));
      const reference=analyzeStage2aSpectralPower([Float32Array.from(left,(x,i)=>(x+right[i])/2)],sr).channelBandPower[0][1];
      assert.ok(Math.abs(b.monoPower-reference)<2e-8);
      const observed=b.monoPower/((b.leftPower+b.rightPower)/2);
      assert.ok(Math.abs(observed-expected)<1e-10);
      assert.equal(b.status,expected<=1e-12?"COMPLETE_CANCELLATION":"VALID");
    }
    for(const phase of [.001,.02]){
      const right=Float32Array.from({length:N},(_,i)=>-amp*Math.sin(2*Math.PI*k*i/N+phase));
      const b=analyzeStage2b2Stereo([left,right],sr).frames[0].bands[1];
      const independent=analyzeStage2aSpectralPower([Float32Array.from(left,(x,i)=>(x+right[i])/2)],sr).channelBandPower[0][1];
      assert.ok(Math.abs(b.monoPower-independent)<2e-8);
      assert.equal(b.status,"VALID");
      assert.ok(b.monoChangeDb<0);
    }
  }
});

test("Stage 2B2 distinct-frequency orthogonality and 60 Hz Hann leakage",()=>{
  for(const sr of [44100,48000]){
    const N=4096,step=sr/N,edgeBin=Math.ceil(60/step);
    const kA=Math.round(100/step),kB=kA+4;
    const sine=(k)=>Float32Array.from({length:N},(_,i)=>.2*Math.sin(2*Math.PI*k*i/N));
    const distinct=analyzeStage2b2Stereo([sine(kA),sine(kB)],sr).frames[0].bands[1];
    assert.ok(Math.abs(distinct.correlation)<1e-6);
    assert.ok(Math.abs(distinct.monoChangeDb+10*Math.log10(2))<.001);
    // Periodic Hann exact-bin tone occupies k-1,k,k+1; compare
    // left/right band power with independent Stage2A reference.
    for(const k of [edgeBin-1,edgeBin,edgeBin+1]){
      const x=sine(k);
      const ref=analyzeStage2aSpectralPower([x],sr).channelBandPower[0].slice(0,2);
      const measured=analyzeStage2b2Stereo([x,x],sr).frames[0].bands;
      for(let band=0;band<2;band++)
        assert.ok(Math.abs(measured[band].leftPower-ref[band])<2e-8);
      assert.ok(Math.abs(measured[0].leftPower+measured[1].leftPower-.02)<2e-7);
    }
  }
});


test("Stage 2C1 provenance, immutable synthesis and cancellation versus silence",()=>{
  for(const sr of [44100,48000]){
    const N=8192,k=Math.round(110*4096/sr);
    const left=Float32Array.from({length:N},(_,i)=>.2*Math.sin(2*Math.PI*k*i/4096));
    const inverted=Float32Array.from(left,x=>-x);
    const get=(a,b)=>assembleStage2c1EngineeringEvidence(
      analyzeStage2aSpectralPower([a,b],sr),
      analyzeStage2b1LowFrequency([a,b],sr),
      analyzeStage2b2Stereo([a,b],sr));
    const report=get(left,inverted);
    assert.equal(report.scoringImpact,"NONE");
    assert.equal(report.schemaVersion,"stage2c1-engineering-evidence-v1");
    assert.equal(report.sourceProvenance.sampleRate,sr);
    assert.equal(report.sourceProvenance.channelCount,2);
    assert.equal(report.bands[1].cancellationFrames,3);
    assert.deepEqual(report.bands[1].cancellationFrameIndices,[0,1,2]);
    assert.equal(report.bands[1].cancellationDenominator,3);
    assert.equal(report.bands[1].stereoStatusCounts.COMPLETE_CANCELLATION,3);
    const silence=get(new Float32Array(N),new Float32Array(N));
    assert.equal(silence.bands[1].cancellationFrames,0);
    assert.equal(silence.bands[1].stereoStatusCounts.INSUFFICIENT_ENERGY,3);
    const s=analyzeStage2aSpectralPower([left,inverted],sr);
    const t=analyzeStage2b1LowFrequency([left,inverted],sr);
    const p=analyzeStage2b2Stereo([left,inverted],sr);
    const before=[JSON.stringify(s),JSON.stringify(t),JSON.stringify(p)];
    assembleStage2c1EngineeringEvidence(s,t,p);
    assert.deepEqual([JSON.stringify(s),JSON.stringify(t),JSON.stringify(p)],before);
    const incompatible={...t,sampleRate:sr+1};
    assert.throws(()=>assembleStage2c1EngineeringEvidence(s,incompatible,p),RangeError);
    const missing={...p,frames:p.frames.slice(1)};
    assert.throws(()=>assembleStage2c1EngineeringEvidence(s,t,missing),RangeError);
  }
});

test("Stage 2C1 mono/sparse evidence, valid comparison denominators and tail",()=>{
  for(const sr of [44100,48000]){
    const N=6244,a=new Float32Array(N);
    const s=analyzeStage2aSpectralPower([a],sr);
    const t=analyzeStage2b1LowFrequency([a],sr);
    const p=analyzeStage2b2Stereo([a],sr);
    const e=assembleStage2c1EngineeringEvidence(s,t,p);
    assert.equal(e.sourceProvenance.omittedTrailingSampleCount,100);
    assert.equal(e.bands[0].stereoValidFrames,0);
    assert.equal(e.bands[0].stereoStatusCounts.MONO_NOT_APPLICABLE,2);
    assert.equal(e.bands[0].riseCount,0);
    assert.equal(e.bands[0].riseValidComparisons,0);
    assert.equal(e.bands[0].frameEvidence.length,2);
    const sparse=new Float32Array(N);
    const k=Math.round(40*4096/sr);
    for(let i=0;i<N;i++)sparse[i]=.05*Math.sin(2*Math.PI*k*i/4096);
    const evidence=assembleStage2c1EngineeringEvidence(
      analyzeStage2aSpectralPower([sparse],sr),
      analyzeStage2b1LowFrequency([sparse],sr),
      analyzeStage2b2Stereo([sparse],sr));
    assert.equal(evidence.scoringImpact,"NONE");
    assert.equal(evidence.bands[0].cancellationFrames,0);
    assert.ok(evidence.bands[0].spectralChannelPower[0]>0);
  }
});

test("Stage 2C1 remains absent from scoring and report routes",async()=>{
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  const server=await readFile(new URL("../server.ts",import.meta.url),"utf8");
  assert.doesNotMatch(app,/assembleStage2c1EngineeringEvidence/);
  assert.doesNotMatch(server,/assembleStage2c1EngineeringEvidence/);
});


test("Stage 2C1 reports brief cancellation separately from sustained coverage",()=>{
  for(const sr of [44100,48000]){
    const N=8192,k=Math.round(110*4096/sr);
    const l=Float32Array.from({length:N},(_,i)=>.2*Math.sin(2*Math.PI*k*i/4096));
    const r=Float32Array.from(l,(x,i)=>i<4096?-x:x);
    const summary=assembleStage2c1EngineeringEvidence(
      analyzeStage2aSpectralPower([l,r],sr),
      analyzeStage2b1LowFrequency([l,r],sr),
      analyzeStage2b2Stereo([l,r],sr));
    assert.deepEqual(summary.bands[1].cancellationFrameIndices,[0]);
    assert.equal(summary.bands[1].cancellationFrames,1);
    assert.equal(summary.bands[1].cancellationDenominator,3);
    assert.equal(summary.bands[1].stereoValidFrames,2);
    assert.equal(summary.scoringImpact,"NONE");
  }
});

test("Stage 2C1 bounded assembly over 60s synthetic precomputed frames",()=>{
  for(const sr of [44100,48000]){
    const n=sr*60;
    const l=new Float32Array(n),r=new Float32Array(n);
    for(let i=0;i<n;i++){
      l[i]=.06*Math.sin(2*Math.PI*85*i/sr);
      r[i]=.04*Math.sin(2*Math.PI*85*i/sr);
    }
    const s=analyzeStage2aSpectralPower([l,r],sr);
    const t=analyzeStage2b1LowFrequency([l,r],sr);
    const p=analyzeStage2b2Stereo([l,r],sr);
    const before=performance.now();
    const summary=assembleStage2c1EngineeringEvidence(s,t,p);
    const elapsed=performance.now()-before;
    assert.equal(summary.bands[0].frameCount,t.frames.length);
    assert.ok(elapsed<1000,"Stage 2C1 assembly exceeded 1 second: "+elapsed.toFixed(1)+" ms");
    console.log("Stage 2C1 60s "+sr+" assembly: "+elapsed.toFixed(1)+"ms; frames="+t.frames.length);
  }
});


test("Stage 2C1 rejects malformed provenance, nested evidence and tampered frame statuses",()=>{
  for(const sr of [44100,48000]){
    const N=8192,k=Math.round(110*4096/sr);
    const l=Float32Array.from({length:N},(_,i)=>.15*Math.sin(2*Math.PI*k*i/4096));
    const r=Float32Array.from(l,x=>-.5*x);
    const spectral=analyzeStage2aSpectralPower([l,r],sr);
    const temporal=analyzeStage2b1LowFrequency([l,r],sr);
    const stereo=analyzeStage2b2Stereo([l,r],sr);
    const clone=x=>JSON.parse(JSON.stringify(x));
    const assertRejected=(modify)=>{
      const a=clone(spectral),b=clone(temporal),c=clone(stereo);
      modify(a,b,c);
      assert.throws(()=>assembleStage2c1EngineeringEvidence(a,b,c),RangeError);
    };
    assert.doesNotThrow(()=>assembleStage2c1EngineeringEvidence(spectral,temporal,stereo));
    assertRejected((a)=>{a.frames+=1});
    assertRejected((a)=>{a.channelBandPower[0][0]=-1});
    assertRejected((a)=>{a.normalization="tampered"});
    assertRejected((a)=>{a.representedSampleCount-=1});
    assertRejected((a)=>{a.channelCount=1});
    assertRejected((a,b)=>{b.frames[0].centerSeconds+=.01});
    assertRejected((a,b,c)=>{b.frames[0].centerSeconds+=.01;c.frames[0].centerSeconds+=.01});
    assertRejected((a,b)=>{b.frames[1].channelBandPowerChangeDb[0]=null});
    assertRejected((a,b)=>{b.frames[1].channelBandPower[0][1]=NaN});
    assertRejected((a,b)=>{b.frames[1].transientLikeRise[0][1]="true"});
    assertRejected((a,b)=>{b.frames[1].transientLikeRise[0][1]=null});
    assertRejected((a,b)=>{b.frames[1].transientLikeRise[0][1]=!b.frames[1].transientLikeRise[0][1]});
    assertRejected((a,b)=>{b.frames[1].channelBandPowerChangeDb[0][1]+=3});
    assertRejected((a,b,c)=>{c.frames[0].bands[0].status="MONO_NOT_APPLICABLE"});
    assertRejected((a,b,c)=>{c.frames[0].bands[1].status="MALFORMED"});
    assertRejected((a,b,c)=>{c.frames[1].bands[1].correlation=Infinity});
    assertRejected((a,b,c)=>{c.frames[1].bands[1].monoPower=-.1});
    assertRejected((a,b,c)=>{c.frames[1].bands[1].status="COMPLETE_CANCELLATION"});
    const summary=assembleStage2c1EngineeringEvidence(spectral,temporal,stereo);
    for(const band of summary.bands){
      assert.equal(Object.values(band.stereoStatusCounts).reduce((x,y)=>x+y,0),band.frameCount);
      assert.ok(band.riseValidComparisons<=band.frameCount*2);
      assert.ok(band.riseCount<=band.riseValidComparisons);
    }
  }
});

test("Stage 2C1 rejects inconsistent mono status across frames",()=>{
  for(const sr of [44100,48000]){
    const pcm=new Float32Array(6144);
    const a=analyzeStage2aSpectralPower([pcm],sr);
    const b=analyzeStage2b1LowFrequency([pcm],sr);
    const c=analyzeStage2b2Stereo([pcm],sr);
    assert.doesNotThrow(()=>assembleStage2c1EngineeringEvidence(a,b,c));
    const tampered=JSON.parse(JSON.stringify(c));
    tampered.frames[1].bands[1].status="INSUFFICIENT_ENERGY";
    assert.throws(()=>assembleStage2c1EngineeringEvidence(a,b,tampered),RangeError);
  }
});


test("Stage 2C2A enabled/disabled equivalence, failure isolation and provenance",()=>{
  for(const sr of [44100,48000]){
    const N=6144,one=Float32Array.from({length:N},(_,i)=>.07*Math.sin(2*Math.PI*105*i/sr));
    for(const channels of [[one],[one,Float32Array.from(one,x=>-x)],[new Float32Array(N),new Float32Array(N)]]){
      const originals=channels.map(x=>Array.from(x));
      const audio={sampleRate:sr,numberOfChannels:channels.length,getChannelData:i=>channels[i]};
      const disabled=runStage2c2aBrowserDiagnostics(audio,false);
      assert.deepEqual(disabled,{status:"DISABLED"});
      const available=runStage2c2aBrowserDiagnostics(audio,true);
      assert.equal(available.status,"AVAILABLE");
      assert.equal(available.evidence.scoringImpact,"NONE");
      assert.equal(available.evidence.sourceProvenance.sampleRate,sr);
      assert.equal(available.evidence.sourceProvenance.channelCount,channels.length);
      assert.equal(available.spectralProfile.schemaVersion,"stage2j1-spectral-profile-v1");
      assert.deepEqual(available.spectralProfile.bandEdgesHz,[20,60,250,500,2000,6000,11000,20000]);
      assert.equal(available.spectralProfile.channelBandPower.length,channels.length);
      assert.equal(available.spectralProfile.frames,available.evidence.bands[0].frameCount);
      for(let ch=0;ch<channels.length;ch++)
        assert.equal(available.spectralProfile.channelBandPower[ch][0],available.evidence.bands[0].spectralChannelPower[ch]);
      assert.deepEqual(channels.map(x=>Array.from(x)),originals);
      if(channels.length===1)assert.equal(available.evidence.bands[0].stereoStatusCounts.MONO_NOT_APPLICABLE,2);
    }
    assert.deepEqual(runStage2c2aBrowserDiagnostics({sampleRate:sr,numberOfChannels:3,getChannelData:()=>one},true),{status:"UNAVAILABLE",reason:"UNSUPPORTED_CHANNEL_COUNT"});
    assert.deepEqual(runStage2c2aBrowserDiagnostics({sampleRate:sr,numberOfChannels:1,getChannelData:()=>{throw Error("decoding unavailable")}},true),{status:"UNAVAILABLE",reason:"DIAGNOSTIC_COMPUTATION_FAILED"});
  }
});

test("Stage 2C2A browser hook defaults off and never feeds scoring or report",async()=>{
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  const server=await readFile(new URL("../server.ts",import.meta.url),"utf8");
  assert.match(app,/const STAGE2C2A_DIAGNOSTICS_ENABLED = false/);
  assert.match(app,/if \(STAGE2C2A_DIAGNOSTICS_ENABLED &&\s*diagnosticGeneration === auralisDiagnosticGenerationRef\.current\)/);
  assert.doesNotMatch(server,/runStage2c2aBrowserDiagnostics/);
  assert.doesNotMatch(app,/overriddenCritique\.engineeringEvidence|formData\.append\("engineeringEvidence"/);
});


test("Stage 2C2A 60s stereo bounded end-to-end diagnostic computation",()=>{
  for(const sr of [44100,48000]){
    const n=sr*60,left=new Float32Array(n),right=new Float32Array(n);
    for(let i=0;i<n;i++){
      left[i]=.06*Math.sin(2*Math.PI*85*i/sr);
      right[i]=.04*Math.sin(2*Math.PI*85*i/sr);
    }
    const audio={sampleRate:sr,numberOfChannels:2,getChannelData:i=>i===0?left:right};
    const start=performance.now(),out=runStage2c2aBrowserDiagnostics(audio,true);
    const elapsed=performance.now()-start;
    assert.equal(out.status,"AVAILABLE");
    assert.equal(out.evidence.scoringImpact,"NONE");
    assert.equal(out.evidence.bands[0].frameCount,1+Math.floor((n-4096)/2048));
    assert.ok(elapsed<20000,"Stage 2C2A 60s exceeded 20s: "+elapsed.toFixed(1)+"ms");
    console.log("Stage 2C2A 60s "+sr+": "+elapsed.toFixed(1)+"ms; input PCM bytes="+(left.byteLength+right.byteLength));
  }
});


test("Stage 2C2B worker protocol retains legacy batch analysis and transfers copied PCM",async()=>{
  const worker=await readFile(new URL("../src/workers/audioAnalysisWorker.ts",import.meta.url),"utf8");
  const bridge=await readFile(new URL("../src/lib/batchAudioWorker.ts",import.meta.url),"utf8");
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  assert.match(worker,/kind === "ENGINEERING_DIAGNOSTICS"/);
  assert.match(worker,/runStage2c2aBrowserDiagnostics/);
  assert.match(worker,/const metrics = analyzePcmData\(/);
  assert.match(worker,/postMessage\(\{ ok: true, metrics \}\)/);
  assert.match(bridge,/new Float32Array\(audioBuffer.getChannelData\(0\)\)/);
  assert.match(bridge,/kind:"ENGINEERING_DIAGNOSTICS"/);
  assert.match(bridge,/worker\?\.terminate\(\)/);
  assert.match(bridge,/WORKER_MESSAGE_ERROR/);
  assert.match(bridge,/INPUT_BUDGET_EXCEEDED/);
  assert.match(bridge,/reason:"TIMEOUT"/);
  assert.match(app,/const STAGE2C2A_DIAGNOSTICS_ENABLED = false;/);
  assert.match(app,/const STAGE2C2A_DIAGNOSTICS_ENABLED = false;/);
  assert.match(app,/if \(STAGE2C2A_DIAGNOSTICS_ENABLED &&\s*diagnosticGeneration === auralisDiagnosticGenerationRef\.current\)/);
});

test("Stage 2C2B direct worker-compatible engineering DSP 60s and 5min bounded synthetic inputs",()=>{
  for(const sr of [44100,48000]){
    for(const duration of [60,300]){
      const n=sr*duration;
      const ch0=new Float32Array(n),ch1=new Float32Array(n);
      for(let i=0;i<n;i++){ch0[i]=.05*Math.sin(2*Math.PI*92*i/sr);ch1[i]=.04*Math.sin(2*Math.PI*92*i/sr)}
      const before=performance.now();
      const out=runStage2c2aBrowserDiagnostics({sampleRate:sr,numberOfChannels:2,getChannelData:i=>i===0?ch0:ch1},true);
      const elapsed=performance.now()-before;
      assert.equal(out.status,"AVAILABLE");
      assert.equal(out.evidence.scoringImpact,"NONE");
      assert.equal(out.evidence.sourceProvenance.channelCount,2);
      assert.ok(elapsed<20000,"Exceeded 20sec bounded synthetic limit: "+elapsed);
      const bytes=ch0.byteLength+ch1.byteLength;
      assert.ok(bytes<=128*1024*1024);
      console.log("Stage 2C2B "+duration+"s "+sr+": "+elapsed.toFixed(1)+"ms; PCM transfer budget="+bytes);
    }
  }
});


test("Stage 2C2B worker bridge cancellation, failure and transfer-copy ownership",async()=>{
  const original=globalThis.Worker;
  const originalPcm=Float32Array.from({length:4096},(_,i)=>.02*Math.sin(2*Math.PI*90*i/44100));
  const audio={numberOfChannels:1,length:originalPcm.length,sampleRate:44100,getChannelData:()=>originalPcm};
  let latest;
  class FakeWorker {
    terminated=false;
    constructor(){latest=this}
    postMessage(payload,transfer){
      assert.equal(payload.kind,"ENGINEERING_DIAGNOSTICS");
      assert.notEqual(payload.ch0,originalPcm.buffer);
      assert.equal(transfer.length,1);
      assert.deepEqual(Array.from(new Float32Array(payload.ch0)),Array.from(originalPcm));
      this.payload=payload;
    }
    terminate(){this.terminated=true}
  }
  globalThis.Worker=FakeWorker;
  try {
    assert.deepEqual(await analyzeEngineeringDiagnosticsInWorker(audio,undefined,1),{status:"UNAVAILABLE",reason:"INPUT_BUDGET_EXCEEDED"});
    const ac=new AbortController();
    const pending=analyzeEngineeringDiagnosticsInWorker(audio,ac.signal);
    ac.abort();
    assert.deepEqual(await pending,{status:"CANCELLED",reason:"ABORTED"});
    assert.equal(latest.terminated,true);
    assert.equal(originalPcm.byteLength,4096*4);
    const error=analyzeEngineeringDiagnosticsInWorker(audio);
    latest.onerror({message:"crash"});
    assert.deepEqual(await error,{status:"UNAVAILABLE",reason:"WORKER_ERROR"});
    assert.equal(latest.terminated,true);
    const invalid=analyzeEngineeringDiagnosticsInWorker(audio);
    latest.onmessage({data:{kind:"ENGINEERING_DIAGNOSTICS",status:"AVAILABLE",evidence:{scoringImpact:"SCORE"}}});
    assert.deepEqual(await invalid,{status:"UNAVAILABLE",reason:"DIAGNOSTIC_COMPUTATION_FAILED"});
    const already=new AbortController();already.abort();
    assert.deepEqual(await analyzeEngineeringDiagnosticsInWorker(audio,already.signal),{status:"CANCELLED",reason:"ABORTED"});
  } finally {globalThis.Worker=original}
});


test("Stage 2C2B-1B browser hook remains disabled and nonblocking",async()=>{
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  assert.match(app,/const STAGE2C2A_DIAGNOSTICS_ENABLED = false;/);
  assert.match(app,/if \(STAGE2C2A_DIAGNOSTICS_ENABLED &&\s*diagnosticGeneration === auralisDiagnosticGenerationRef\.current\)/);
  assert.match(app,/void analyzeEngineeringDiagnosticsInWorker\(audioBuffer, controller\.signal\)/);
  assert.match(app,/\.catch\(\(\) => \{[\s\S]*?console\.warn\("\[Stage2C2B\] Diagnostic worker unavailable"\)/);
  assert.doesNotMatch(app,/runStage2c2aBrowserDiagnostics\(audioBuffer/);
  assert.doesNotMatch(app,/await analyzeEngineeringDiagnosticsInWorker\(audioBuffer, controller\.signal\)/); // The obsolete Stage 2 hook stays nonblocking; the new hybrid path awaits its own evidence.
  assert.doesNotMatch(app,/overriddenCritique\.engineeringEvidence|formData\.append\("engineeringEvidence"/);
});

test("Stage 2C2B-1B over-budget fallback does not instantiate worker or read PCM",async()=>{
  let reads=0;
  const tooLarge={numberOfChannels:2,length:48000*600,sampleRate:48000,
    getChannelData:()=>{reads++;throw Error("PCM should never be read")}};
  const result=await analyzeEngineeringDiagnosticsInWorker(tooLarge);
  assert.deepEqual(result,{status:"UNAVAILABLE",reason:"INPUT_BUDGET_EXCEEDED"});
  assert.equal(reads,0);
});

test("Stage 2C2B-1B worker diagnostic timeout and message errors terminate worker",async()=>{
  const OriginalWorker=globalThis.Worker;
  let last;
  class FakeWorker {
    terminated=false;
    constructor(){last=this}
    postMessage(){}
    terminate(){this.terminated=true}
  }
  globalThis.Worker=FakeWorker;
  const audio={numberOfChannels:1,length:4096,sampleRate:44100,
    getChannelData:()=>new Float32Array(4096)};
  try{
    const messageError=analyzeEngineeringDiagnosticsInWorker(audio);
    last.onmessageerror({});
    assert.deepEqual(await messageError,{status:"UNAVAILABLE",reason:"WORKER_MESSAGE_ERROR"});
    assert.equal(last.terminated,true);
    const timeout=await analyzeEngineeringDiagnosticsInWorker(audio,undefined,128*1024*1024,5);
    assert.deepEqual(timeout,{status:"UNAVAILABLE",reason:"TIMEOUT"});
    assert.equal(last.terminated,true);
  }finally{globalThis.Worker=OriginalWorker}
});


test("Auralis 2C2B-1D lifecycle guard is isolated from scoring and A2", async () => {
  const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app,/const STAGE2C2A_DIAGNOSTICS_ENABLED = false;/);
  assert.match(app,/const auralisDiagnosticAbortRef = React\.useRef<AbortController \| null>\(null\)/);
  assert.match(app,/const auralisDiagnosticGenerationRef = React\.useRef\(0\)/);
  assert.match(app,/const cancelAuralisDiagnostic = \(\) => \{/);
  assert.match(app,/auralisDiagnosticAbortRef\.current\?\.abort\(\)/);
  assert.match(app,/React\.useEffect\(\(\) => \(\) => \{[\s\S]*?auralisDiagnosticAbortRef\.current\?\.abort\(\)/);
  assert.match(app,/const clearInputStates = \(\) => \{\s*cancelAuralisDiagnostic\(\)/);
  assert.match(app,/const diagnosticGeneration = auralisDiagnosticGenerationRef\.current/);
  assert.match(app,/STAGE2C2A_DIAGNOSTICS_ENABLED &&\s*diagnosticGeneration === auralisDiagnosticGenerationRef\.current/);
  assert.match(app,/analyzeEngineeringDiagnosticsInWorker\(audioBuffer, controller\.signal\)/);
  assert.match(app,/if \(!controller\.signal\.aborted &&[\s\S]*?auralisDiagnosticAbortRef\.current === controller &&[\s\S]*?diagnosticGeneration === auralisDiagnosticGenerationRef\.current\)/);
  assert.match(app,/if \(diagnosticGeneration === auralisDiagnosticGenerationRef\.current\) \{\s*cancelAuralisDiagnostic\(\);\s*setLoading\(false\);\s*\}/);
  assert.doesNotMatch(app,/await analyzeEngineeringDiagnosticsInWorker\(audioBuffer, controller\.signal\)/); // The obsolete Stage 2 hook stays nonblocking; the new hybrid path awaits its own evidence.
  assert.doesNotMatch(app,/formData\.append\("auralis|formData\.append\("engineeringEvidence/);
  // Internal Stage 2 diagnostics remain isolated; only the separate normal MP3 numeric packet may be sent.
  assert.equal((app.match(/formData\.append\("measuredEngineeringContext"/g)||[]).length,3);
});


test("Auralis 2D1 synthetic stereo evidence stays descriptive, versioned, and unscored",()=>{
  const sr=44100,n=8192,left=new Float32Array(n),right=new Float32Array(n);
  for(let i=0;i<n;i++){left[i]=0.2*Math.sin(2*Math.PI*100*i/sr);right[i]=-left[i]}
  const channels=[left,right];
  const spectral=analyzeStage2aSpectralPower(channels,sr);
  const temporal=analyzeStage2b1LowFrequency(channels,sr);
  const stereo=analyzeStage2b2Stereo(channels,sr);
  const evidence=assembleStage2c1EngineeringEvidence(spectral,temporal,stereo);
  const original=structuredClone(evidence);
  const result=interpretStage2d1EngineeringEvidence(evidence);
  assert.equal(result.schemaVersion,"stage2d1-descriptive-observations-v2");
  assert.equal(result.scoringImpact,"NONE");
  assert.equal(result.uncertainty.confidence,"NOT_CALIBRATED");
  assert.equal(result.conditions.length,2);
  for(const band of result.conditions){
    for(const obs of Object.values(band.evidenceStrength)){
      assert.ok(["INSUFFICIENT","NOT_OBSERVED","LIMITED","REPEATED"].includes(obs.evidenceStrength));
      assert.equal(obs.defectConclusion,"NOT_DETERMINED");
      assert.ok(obs.validFrames<=obs.totalFrames);
      assert.ok(obs.matchingFrames<=obs.validFrames);
      assert.equal(obs.matchingFraction,obs.validFrames?obs.matchingFrames/obs.validFrames:null);
      assert.ok(obs.separatedPositiveWindows<=obs.matchingFrames);
      assert.equal(obs.minimumSeparationSamples,4096);
    }
  }
  for(const band of result.conditions){
    assert.equal(band.potentialProductionDefect,"NOT_DETERMINED");
    assert.equal(band.frameCount,evidence.bands.find(b=>b.bandHz.join(",")===band.bandHz.join(",")).frameCount);
    for(const key of ["riseEvents","negativeStereoCorrelation","monoAttenuation","completeCancellation"]){
      const x=band[key];
      assert.ok(x.numerator>=0&&x.numerator<=x.denominator);
      assert.equal(x.fraction,x.denominator?x.numerator/x.denominator:null);
      assert.ok(x.classification!=="QUALITY_DEFECT");
    }
  }
  assert.deepEqual(evidence,original);
  assert.throws(()=>interpretStage2d1EngineeringEvidence({...evidence,scoringImpact:"ENABLED"}),RangeError);
  assert.throws(()=>interpretStage2d1EngineeringEvidence({...evidence,bands:[{...evidence.bands[0],cancellationDenominator:999},evidence.bands[1]]}),RangeError);
});

test("Auralis 2D2 synthetic silence preserves null coverage and uncertain evidence",()=>{
  const sr=48000,n=16384,channels=[new Float32Array(n),new Float32Array(n)];
  const assembled=assembleStage2c1EngineeringEvidence(
    analyzeStage2aSpectralPower(channels,sr),
    analyzeStage2b1LowFrequency(channels,sr),
    analyzeStage2b2Stereo(channels,sr));
  const obs=interpretStage2d1EngineeringEvidence(assembled);
  for(const band of obs.conditions){
    assert.equal(band.evidenceStrength.negativeCorrelation.evidenceStrength,"INSUFFICIENT");
    assert.equal(band.evidenceStrength.negativeCorrelation.validFrames,0);
    assert.equal(band.evidenceStrength.negativeCorrelation.matchingFraction,null);
    assert.equal(band.evidenceStrength.powerRises.evidenceStrength,"INSUFFICIENT");
    assert.equal(band.evidenceStrength.completeCancellation.evidenceStrength,"INSUFFICIENT");
    assert.equal(band.evidenceStrength.completeCancellation.availabilityStatus,"UNAVAILABLE_NO_MEASURABLE_STEREO");
    assert.equal(band.evidenceStrength.completeCancellation.validFrames,0);
    assert.equal(band.evidenceStrength.completeCancellation.matchingFraction,null);
    assert.equal(band.completeCancellation.status,"UNAVAILABLE_NO_MEASURABLE_STEREO");
    assert.equal(band.completeCancellation.denominator,0);
    assert.equal(band.completeCancellation.fraction,null);
    assert.equal(band.potentialProductionDefect,"NOT_DETERMINED");
  }
});

test("Auralis 2D2 sustained synthetic anti-phase evidence is repeated but never a defect diagnosis",()=>{
  const sr=44100,n=32768,left=new Float32Array(n),right=new Float32Array(n);
  for(let i=0;i<n;i++){left[i]=0.2*Math.sin(2*Math.PI*100*i/sr);right[i]=-left[i]}
  const channels=[left,right];
  const assembled=assembleStage2c1EngineeringEvidence(
    analyzeStage2aSpectralPower(channels,sr),
    analyzeStage2b1LowFrequency(channels,sr),
    analyzeStage2b2Stereo(channels,sr));
  const obs=interpretStage2d1EngineeringEvidence(assembled);
  const bass=obs.conditions.find(x=>x.bandHz.join(",")==="60,250");
  assert.ok(bass);
  const x=bass.evidenceStrength.completeCancellation;
  assert.equal(x.evidenceStrength,"REPEATED");
  assert.ok(x.longestRunFrames>=3);
  assert.ok(x.separatedPositiveWindows>=3);
  assert.equal(x.defectConclusion,"NOT_DETERMINED");
  assert.equal(obs.scoringImpact,"NONE");
});


// Stage 2D-3: all inputs synthetic PCM; no uploaded files, paid calls or scores.
const auralis2d3Synthetic=(channels,sr=44100)=>
  assembleStage2c1EngineeringEvidence(
    analyzeStage2aSpectralPower(channels,sr),
    analyzeStage2b1LowFrequency(channels,sr),
    analyzeStage2b2Stereo(channels,sr));

test("Auralis 2D3 silence, mono and single-channel stereo preserve inapplicable and unavailable states",()=>{
  const sr=48000,n=16384,silence=new Float32Array(n);
  for(const channels of [[silence,silence],[silence]]){
    const original=auralis2d3Synthetic(channels,sr);
    const snapshot=structuredClone(original);
    const result=interpretStage2d3CrossMeasurementEvidence(original);
    assert.equal(result.scoringImpact,"NONE");
    assert.equal(result.schemaVersion,"stage2d3-dependent-corroboration-v2");
    for(const band of result.bands){
      const stereo=band.measurementFamilies.stereo;
      assert.equal(stereo.status,channels.length===1?"NOT_APPLICABLE_MONO":"UNAVAILABLE_NO_MEASURABLE_STEREO");
      assert.equal(stereo.validNormalizedFrames,0);
      assert.equal(stereo.eligibleFrames,0);
      assert.equal(stereo.completeCancellationFrames,0);
      assert.equal(stereo.completeCancellationFraction,null);
      assert.equal(stereo.correlatedAndAttenuatedFraction,null);
      assert.equal(stereo.independentCorroborations,0);
      assert.equal(band.temporalCoincidence.coincidenceFraction,null);
      assert.equal(band.potentialProductionDefect,"NOT_DETERMINED");
    }
    assert.deepEqual(original,snapshot);
  }
  const left=new Float32Array(n);
  for(let i=0;i<n;i++)left[i]=0.2*Math.sin(2*Math.PI*100*i/sr);
  const oneSided=interpretStage2d3CrossMeasurementEvidence(auralis2d3Synthetic([left,silence],sr));
  assert.equal(oneSided.bands[1].measurementFamilies.stereo.status,"UNAVAILABLE_NO_MEASURABLE_STEREO");
});

test("Auralis 2D3 preserves exact cancellation separately from normalized stereo evidence",()=>{
  const sr=44100,n=32768,left=new Float32Array(n),right=new Float32Array(n);
  for(let i=0;i<n;i++){left[i]=0.2*Math.sin(2*Math.PI*100*i/sr);right[i]=-left[i]}
  const result=interpretStage2d3CrossMeasurementEvidence(auralis2d3Synthetic([left,right],sr));
  const stereo=result.bands[1].measurementFamilies.stereo;
  assert.equal(stereo.status,"AVAILABLE");
  assert.ok(stereo.completeCancellationFrames>0);
  assert.equal(stereo.validNormalizedFrames,0);
  assert.equal(stereo.negativeAndAttenuatedFrames,0);
  assert.equal(stereo.correlatedAndAttenuatedFraction,null);
  assert.equal(stereo.completeCancellationFraction,1);
  assert.equal(stereo.independentCorroborations,0);
  assert.equal(result.bands[1].potentialProductionDefect,"NOT_DETERMINED");
});

test("Auralis 2D3 dependent negative correlation and mono attenuation count as one measurement family",()=>{
  const sr=44100,n=32768,left=new Float32Array(n),right=new Float32Array(n);
  for(let i=0;i<n;i++){left[i]=0.2*Math.sin(2*Math.PI*100*i/sr);right[i]=-0.5*left[i]}
  const stereo=interpretStage2d3CrossMeasurementEvidence(auralis2d3Synthetic([left,right],sr))
    .bands[1].measurementFamilies.stereo;
  assert.equal(stereo.status,"AVAILABLE");
  assert.ok(stereo.validNormalizedFrames>0);
  assert.equal(stereo.negativeAndAttenuatedFrames,stereo.validNormalizedFrames);
  assert.equal(stereo.atLeast3DbMonoAttenuationFrames,stereo.validNormalizedFrames);
  assert.equal(stereo.independentCorroborations,0);
});

test("Auralis 2D3 ordinary stereo is not classified as a mixing defect",()=>{
  const sr=48000,n=16384,left=new Float32Array(n),right=new Float32Array(n);
  for(let i=0;i<n;i++){left[i]=0.2*Math.sin(2*Math.PI*100*i/sr);right[i]=left[i]}
  const band=interpretStage2d3CrossMeasurementEvidence(auralis2d3Synthetic([left,right],sr)).bands[1];
  assert.equal(band.measurementFamilies.stereo.status,"AVAILABLE");
  assert.equal(band.measurementFamilies.stereo.atLeast3DbMonoAttenuationFrames,0);
  assert.equal(band.measurementFamilies.stereo.negativeCorrelationFrames,0);
  assert.equal(band.measurementFamilies.stereo.completeCancellationFrames,0);
  assert.equal(band.potentialProductionDefect,"NOT_DETERMINED");
  // Distinct tones in the same frequency band approximate uncorrelated left/right channels.
  for(let i=0;i<n;i++)right[i]=0.2*Math.sin(2*Math.PI*147*i/sr);
  const uncorrelated=interpretStage2d3CrossMeasurementEvidence(auralis2d3Synthetic([left,right],sr)).bands[1];
  assert.ok(uncorrelated.measurementFamilies.stereo.atLeast3DbMonoAttenuationFrames>0);
  assert.equal(uncorrelated.measurementFamilies.stereo.independentCorroborations,0);
  assert.equal(uncorrelated.potentialProductionDefect,"NOT_DETERMINED");
});

test("Auralis 2D3 coincident power rise is descriptive and validates frame alignment",()=>{
  const sr=48000,n=32768,left=new Float32Array(n),right=new Float32Array(n);
  for(let i=0;i<n;i++){
    left[i]=(i<n/2?0.001:0.3)*Math.sin(2*Math.PI*100*i/sr);
    right[i]=-0.5*left[i];
  }
  const evidence=auralis2d3Synthetic([left,right],sr);
  const result=interpretStage2d3CrossMeasurementEvidence(evidence);
  const coincident=result.bands[1].temporalCoincidence;
  assert.equal(coincident.status,"AVAILABLE");
  assert.ok(coincident.eligibleFrames>0);
  assert.ok(coincident.coincidentFrames>0);
  assert.ok(coincident.coincidentFrames<=coincident.eligibleFrames);
  assert.equal(coincident.coincidenceFraction,coincident.coincidentFrames/coincident.eligibleFrames);
  assert.equal(result.scoringImpact,"NONE");
  assert.throws(()=>{
    const malformed=structuredClone(evidence);
    malformed.bands[1].frameEvidence[0].frameIndex=100;
    interpretStage2d3CrossMeasurementEvidence(malformed);
  },RangeError);
});


test("Auralis 2D3 temporally separated phase and power conditions are not called coincident",()=>{
  const sr=48000,n=65536,left=new Float32Array(n),right=new Float32Array(n);
  for(let i=0;i<n;i++){
    const amp=i<3*n/4?0.05:0.3;
    left[i]=amp*Math.sin(2*Math.PI*100*i/sr);
    right[i]=i<n/4?-left[i]:left[i];
  }
  const obs=interpretStage2d3CrossMeasurementEvidence(auralis2d3Synthetic([left,right],sr));
  const band=obs.bands[1];
  assert.ok(band.measurementFamilies.stereo.completeCancellationFrames>0);
  assert.ok(band.measurementFamilies.lowFrequencyPower.riseFrames>0);
  assert.ok(band.temporalCoincidence.eligibleFrames>0);
  assert.equal(band.temporalCoincidence.coincidentFrames,0);
  assert.equal(band.temporalCoincidence.coincidenceFraction,0);
  assert.equal(band.measurementFamilies.stereo.independentCorroborations,0);
  assert.equal(band.potentialProductionDefect,"NOT_DETERMINED");
});


// Stage 2D-4A boundary scenarios retained, alongside Stage 2D-4C v2 normative
// cancellation applicability and sample-bounded FFT-window support tests.
// Previous TODOs are executable; raw Stage 2C1 measurements remain unchanged.
// These regression cases characterize numerical measurements and limitations.
// They do NOT certify acoustic quality, audibility, source identity or defects.
// No user recordings, model calls, new dependencies or production code changes.
const auralis2d4aTone=(length,sampleRate,hz,phase=0,amplitude=0.25)=>{
  const pcm=new Float32Array(length);
  for(let i=0;i<length;i++)
    pcm[i]=amplitude*Math.sin(2*Math.PI*hz*i/sampleRate+phase);
  return pcm;
};
const auralis2d4aBandShare=(sampleRate,hz,phase,lowBandIndex)=>{
  const pcm=auralis2d4aTone(4096,sampleRate,hz,phase);
  const spectral=analyzeStage2aSpectralPower([pcm],sampleRate);
  assert.equal(spectral.frames,1);
  assert.equal(spectral.fftSize,4096);
  assert.equal(spectral.hopSize,2048);
  assert.equal(spectral.window,"periodic-hann");
  const p=spectral.channelBandPower[0];
  // Adjacent-band share only: numerator is the selected lower band's power;
// denominator is that band PLUS its immediate upper neighbor (not total PCM
// power, not the sum of all spectral bands, and not the whole-song spectrum).
  const pair=p[lowBandIndex]+p[lowBandIndex+1];
  assert.ok(pair>0);
  assert.ok(Math.abs(spectral.channelTotalPower[0]-
    (p.reduce((a,b)=>a+b,0)+spectral.channelUnassignedPower[0]))<1e-9);
  return p[lowBandIndex]/pair;
};

test("Auralis 2D4A exact 60 Hz Hann-window band boundary is sample-rate sensitive, not a mix defect",()=>{
  const shares={};
  for(const sr of [44100,48000]){
    shares[sr]=[0,Math.PI/4,Math.PI/2].map(phase=>
      auralis2d4aBandShare(sr,60,phase,0));
    const expected=sr===44100?0.4447:0.7673;
    for(const share of shares[sr])
      assert.ok(Math.abs(share-expected)<0.025,
        "60 Hz lower-band share "+share+" at "+sr+" differs from frozen synthetic reference");
    assert.ok(Math.max(...shares[sr])-Math.min(...shares[sr])<0.02);
    const below=auralis2d4aBandShare(sr,59,0,0);
    const above=auralis2d4aBandShare(sr,61,0,0);
    assert.ok(below>shares[sr][0]&&shares[sr][0]>above);
  }
  assert.ok(shares[48000][0]-shares[44100][0]>0.25);
});

test("Auralis 2D4A exact 250 Hz band boundary retains leakage and sample-rate effects",()=>{
  const shares={};
  for(const sr of [44100,48000]){
    shares[sr]=[0,Math.PI/3].map(phase=>
      auralis2d4aBandShare(sr,250,phase,1));
    const expected=sr===44100?0.7039:0.6247;
    for(const share of shares[sr])
      assert.ok(Math.abs(share-expected)<0.03,
        "250 Hz 60–250 band share "+share+" at "+sr+" differs from synthetic reference");
    assert.ok(Math.abs(shares[sr][0]-shares[sr][1])<0.02);
    const below=auralis2d4aBandShare(sr,249,0,1);
    const above=auralis2d4aBandShare(sr,251,0,1);
    assert.ok(below>shares[sr][0]&&shares[sr][0]>above);
  }
  assert.ok(shares[44100][0]-shares[48000][0]>0.05);
});

test("Auralis 2D4A equal-power orthogonal stereo tones produce ordinary minus 3.01 dB fold-down",()=>{
  const sr=48000,n=32768;
  // Exact nonoverlapping Hann FFT-bin tones within the same 60–250 Hz band.
  const left=auralis2d4aTone(n,sr,10*sr/4096);
  const right=auralis2d4aTone(n,sr,16*sr/4096);
  const evidence=auralis2d3Synthetic([left,right],sr);
  const frames=evidence.bands[1].frameEvidence;
  const valid=frames.filter(x=>x.stereoStatus==="VALID");
  assert.ok(valid.length>4);
  const expected=10*Math.log10(0.5);
  for(const frame of valid){
    assert.ok(Math.abs(frame.correlation)<1e-6,
      "Independent FFT-bin tones must have near-zero correlation");
    assert.ok(Math.abs(frame.monoChangeDb-expected)<0.025,
      "Uncorrelated equal-power channels have normal -3.0103 dB mono change");
  }
  const interpreted=interpretStage2d3CrossMeasurementEvidence(evidence);
  const band=interpreted.bands[1];
  assert.equal(band.measurementFamilies.stereo.atLeast3DbMonoAttenuationFrames,valid.length);
  assert.equal(band.measurementFamilies.stereo.independentCorroborations,0);
  assert.equal(band.potentialProductionDefect,"NOT_DETERMINED");
  assert.equal(interpreted.scoringImpact,"NONE");
});

test("Auralis 2D4A silence, mono and true cancellation retain distinct numerator and denominator meaning",()=>{
  const sr=48000,n=16384,silence=new Float32Array(n);
  const signal=auralis2d4aTone(n,sr,125);
  const inverse=Float32Array.from(signal,x=>-x);
  const scenarios=[
    {name:"silence",channels:[silence,silence],status:"UNAVAILABLE_NO_MEASURABLE_STEREO"},
    {name:"mono",channels:[signal],status:"NOT_APPLICABLE_MONO"},
    {name:"anti-phase",channels:[signal,inverse],status:"AVAILABLE"},
  ];
  for(const scenario of scenarios){
    const evidence=auralis2d3Synthetic(scenario.channels,sr);
    const stage2d2=interpretStage2d1EngineeringEvidence(evidence).conditions[1];
    const stage2d3=interpretStage2d3CrossMeasurementEvidence(evidence).bands[1];
    const stereo=stage2d3.measurementFamilies.stereo;
    assert.equal(stereo.status,scenario.status,scenario.name);
    // Stage 2D3's explicit availability and null-denominator semantics below
    // are normative. Stage 2D2 currently counts EVERY frame (even silence or
    // mono) as eligible for the separate cancellation observation; this is
    // provisional behavior and must not become a permanent expectation.
    assert.equal(stereo.independentCorroborations,0);
    assert.equal(stage2d3.potentialProductionDefect,"NOT_DETERMINED");
    assert.equal(stage2d3.temporalCoincidence.coincidentFrames,0);
    assert.equal(stage2d2.completeCancellation.rawFrameDenominator,evidence.bands[1].frameCount);
    assert.equal(stage2d2.completeCancellation.status,scenario.status);
    assert.equal(stage2d2.evidenceStrength.completeCancellation.availabilityStatus,scenario.status);
    if(scenario.name==="anti-phase"){
      assert.equal(stage2d2.completeCancellation.denominator,evidence.bands[1].frameCount);
      assert.equal(stereo.eligibleFrames,stereo.completeCancellationFrames);
      assert.equal(stereo.eligibleFrames,evidence.bands[1].frameCount);
      assert.equal(stereo.validNormalizedFrames,0);
      assert.equal(stereo.completeCancellationFraction,1);
      assert.equal(stereo.correlatedAndAttenuatedFraction,null);
      assert.equal(stage2d2.completeCancellation.numerator,stereo.completeCancellationFrames);
    }else{
      assert.equal(stereo.eligibleFrames,0);
      assert.equal(stereo.completeCancellationFraction,null);
      assert.equal(stereo.correlatedAndAttenuatedFraction,null);
      assert.equal(stage2d2.completeCancellation.numerator,0);
      const corrected=stage2d2.evidenceStrength.completeCancellation;
      assert.equal(corrected.evidenceStrength,"INSUFFICIENT");
      assert.equal(corrected.validFrames,0);
      assert.equal(corrected.matchingFrames,0);
      assert.equal(corrected.matchingFraction,null);
      assert.equal(stage2d2.completeCancellation.denominator,0);
      assert.equal(stage2d2.completeCancellation.fraction,null);
      assert.equal(stage2d2.completeCancellation.classification,"INSUFFICIENT_EVIDENCE");
    }
  }
});

// Normative acceptance: 2D2 and 2D3 agree on sample-level availability,
// including silence, mono, one-sided stereo and mixed eligible/unavailable frames.
test("Auralis 2D4C normative: cancellation applicability, numerator and denominator at both rates",()=>{
  for(const sr of [44100,48000]){
    const n=8192,signal=auralis2d4aTone(n,sr,125);
    const silence=new Float32Array(n);
    const opposite=Float32Array.from(signal,x=>-x);
    const scenarios=[
      {name:"mono silence",channels:[silence],status:"NOT_APPLICABLE_MONO"},
      {name:"mono tone",channels:[signal],status:"NOT_APPLICABLE_MONO"},
      {name:"stereo silence",channels:[silence,silence],status:"UNAVAILABLE_NO_MEASURABLE_STEREO"},
      {name:"one-sided",channels:[signal,silence],status:"UNAVAILABLE_NO_MEASURABLE_STEREO"},
      {name:"in-phase stereo",channels:[signal,signal],status:"AVAILABLE"},
      {name:"anti-phase stereo",channels:[signal,opposite],status:"AVAILABLE"},
    ];
    for(const scenario of scenarios){
      const evidence=auralis2d3Synthetic(scenario.channels,sr);
      const source=evidence.bands[1];
      const measurable=source.frameEvidence.filter(f=>
        f.stereoStatus==="VALID"||f.stereoStatus==="COMPLETE_CANCELLATION").length;
      const cancelled=source.frameEvidence.filter(f=>
        f.stereoStatus==="COMPLETE_CANCELLATION").length;
      const d2=interpretStage2d1EngineeringEvidence(evidence).conditions[1];
      const d3=interpretStage2d3CrossMeasurementEvidence(evidence).bands[1];
      const obs=d2.completeCancellation, strength=d2.evidenceStrength.completeCancellation;
      assert.equal(source.cancellationDenominator,source.frameCount,scenario.name);
      assert.equal(source.cancellationFrames,cancelled);
      assert.equal(obs.rawFrameDenominator,source.frameCount);
      assert.equal(obs.denominator,measurable,scenario.name);
      assert.equal(obs.numerator,cancelled,scenario.name);
      assert.equal(obs.fraction,measurable?cancelled/measurable:null);
      assert.equal(obs.status,scenario.status,scenario.name);
      assert.equal(strength.availabilityStatus,scenario.status);
      assert.equal(strength.validFrames,measurable);
      assert.equal(strength.matchingFrames,cancelled);
      assert.equal(strength.matchingFraction,measurable?cancelled/measurable:null);
      assert.equal(d3.measurementFamilies.stereo.eligibleFrames,measurable);
      assert.equal(d3.measurementFamilies.stereo.status,scenario.status);
      assert.equal(d2.potentialProductionDefect,"NOT_DETERMINED");
      assert.equal(strength.defectConclusion,"NOT_DETERMINED");
      if(measurable===0){
        assert.equal(strength.evidenceStrength,"INSUFFICIENT");
        assert.equal(obs.classification,"INSUFFICIENT_EVIDENCE");
        assert.equal(obs.fraction,null);
      }else if(scenario.name==="in-phase stereo"){
        assert.equal(obs.fraction,0);
        assert.equal(obs.classification,"NOT_OBSERVED");
      }else if(scenario.name==="anti-phase stereo"){
        assert.equal(obs.fraction,1);
      }
    }
    const mixedL=auralis2d4aTone(n,sr,125);
    const mixedR=Float32Array.from(mixedL);
    // Ensure a fully zero-energy last frame with a measurable first frame.
    mixedL.fill(0,4096); mixedR.fill(0,4096);
    const mixed=auralis2d3Synthetic([mixedL,mixedR],sr);
    const eligible=mixed.bands[1].frameEvidence.filter(f=>f.stereoStatus==="VALID"||
      f.stereoStatus==="COMPLETE_CANCELLATION").length;
    assert.ok(eligible>0&&eligible<mixed.bands[1].frameCount);
    const strength=interpretStage2d1EngineeringEvidence(mixed).conditions[1].evidenceStrength.completeCancellation;
    assert.equal(strength.validFrames,eligible);
    assert.equal(strength.matchingFraction,0);
    assert.equal(strength.availabilityStatus,"AVAILABLE");
  }
});

test("Auralis 2D4A short zero-padded anti-phase frame respects sample-bounded FFT window support",()=>{
  const sr=48000,n=1024;
  const left=auralis2d4aTone(n,sr,125);
  const right=Float32Array.from(left,x=>-x);
  const evidence=auralis2d3Synthetic([left,right],sr);
  const provenance=evidence.sourceProvenance;
  assert.equal(provenance.inputSampleCount,n);
  assert.equal(provenance.representedSampleCount,n);
  assert.equal(provenance.omittedTrailingSampleCount,0);
  assert.equal(provenance.zeroPaddedSampleCount,4096-n);
  assert.equal(evidence.bands[1].frameCount,1);
  const stage2d2=interpretStage2d1EngineeringEvidence(evidence).conditions[1];
  const cancellation=stage2d2.evidenceStrength.completeCancellation;
  assert.equal(cancellation.matchingFrames,1);
  assert.equal(cancellation.longestRunFrames,1);
  assert.equal(cancellation.evidenceStrength,"INSUFFICIENT");
  // FFT-window support is clipped to the represented audio samples; it does
  // not include zero padding or claim a measured audible-event duration.
  const recordedSeconds=cancellation.longestRunWindowSupportSeconds;
  const actualAudioSeconds=provenance.inputSampleCount/sr;
  const fftWindowSeconds=provenance.fftSize/sr;
  assert.ok(actualAudioSeconds<fftWindowSeconds);
  assert.equal(cancellation.longestRunWindowSupportStartSample,0);
  assert.equal(cancellation.longestRunWindowSupportEndSample,n);
  assert.ok(Math.abs(recordedSeconds-actualAudioSeconds)<1e-9);
  assert.equal(cancellation.longestRunAudibleEventDurationSeconds,null);
  assert.equal(cancellation.durationSemantics,"SAMPLE_BOUNDED_FFT_WINDOW_SUPPORT_NOT_EVENT_DURATION");
  const stage2d3=interpretStage2d3CrossMeasurementEvidence(evidence).bands[1];
  assert.equal(stage2d3.measurementFamilies.stereo.completeCancellationFraction,1);
  assert.equal(stage2d3.temporalCoincidence.eligibleFrames,0);
  assert.equal(stage2d3.temporalCoincidence.coincidenceFraction,null);
  assert.equal(stage2d3.potentialProductionDefect,"NOT_DETERMINED");
});

test("Auralis 2D4A one short pulse yields overlapping-window coincidence, not independent events",()=>{
  const sr=48000,n=16384,start=5500,pulseSamples=350;
  const left=new Float32Array(n);
  for(let i=0;i<n;i++){
    const amplitude=i>=start&&i<start+pulseSamples?0.6:0.0002;
    left[i]=amplitude*Math.sin(2*Math.PI*125*i/sr);
  }
  const right=Float32Array.from(left,x=>-x);
  const evidence=auralis2d3Synthetic([left,right],sr);
  const before=structuredClone(evidence);
  const result=interpretStage2d3CrossMeasurementEvidence(evidence);
  const band=result.bands[1],co=band.temporalCoincidence;
  assert.equal(co.status,"AVAILABLE");
  assert.ok(co.eligibleFrames>2);
  assert.ok(co.coincidentFrames>=2,
    "Single pulse should cause consecutive relative rises across overlapping FFT windows");
  assert.equal(co.contiguousEvents,1);
  assert.ok(co.longestRunFrames>=2);
  assert.equal(co.coincidenceFraction,co.coincidentFrames/co.eligibleFrames);
  // The corrected field is sample-bounded FFT window support, not the
  // 350-sample pulse's audible duration. Overlapping frames stay dependent.
  const windowSpanSeconds=((co.longestRunFrames-1)*evidence.sourceProvenance.hopSize+
    evidence.sourceProvenance.fftSize)/sr;
  assert.ok(Number.isFinite(co.longestRunWindowSupportSeconds));
  assert.ok(co.longestRunWindowSupportSeconds>=0);
  assert.ok(co.longestRunWindowSupportSeconds<=windowSpanSeconds+1e-9);
  assert.ok(co.longestRunWindowSupportEndSample<=evidence.sourceProvenance.representedSampleCount);
  assert.equal(co.longestRunAudibleEventDurationSeconds,null);
  assert.equal(co.durationSemantics,"SAMPLE_BOUNDED_FFT_WINDOW_SUPPORT_NOT_EVENT_DURATION");
  assert.equal(band.measurementFamilies.stereo.independentCorroborations,0);
  assert.equal(band.potentialProductionDefect,"NOT_DETERMINED");
  assert.equal(result.scoringImpact,"NONE");
  assert.deepEqual(evidence,before);
});

// Normative duration acceptance: report FFT-window support bounded by actual
// analyzed samples, never audible-event duration or omitted trailing samples.
test("Auralis 2D4C normative: sample-bounded support and unknown audible-event duration",()=>{
  for(const sr of [44100,48000]){
    for(const n of [1024,2048,4095,4096,4097,6145,6244,8192]){
      const signal=auralis2d4aTone(n,sr,125);
      const inverted=Float32Array.from(signal,x=>-x);
      const evidence=auralis2d3Synthetic([signal,inverted],sr);
      const provenance=evidence.sourceProvenance;
      const expectedFrames=n<4096?1:1+Math.floor((n-4096)/2048);
      const represented=Math.min(n,(expectedFrames-1)*2048+4096);
      assert.equal(provenance.representedSampleCount,represented);
      assert.equal(provenance.omittedTrailingSampleCount,n-represented);
      assert.equal(provenance.zeroPaddedSampleCount,Math.max(0,4096-n));
      const d2=interpretStage2d1EngineeringEvidence(evidence);
      const d3=interpretStage2d3CrossMeasurementEvidence(evidence);
      assert.equal(d2.schemaVersion,"stage2d1-descriptive-observations-v2");
      assert.equal(d3.schemaVersion,"stage2d3-dependent-corroboration-v2");
      assert.equal(d2.scoringImpact,"NONE");assert.equal(d3.scoringImpact,"NONE");
      for(const condition of d2.conditions){
        for(const strength of Object.values(condition.evidenceStrength)){
          assert.equal(strength.durationSemantics,"SAMPLE_BOUNDED_FFT_WINDOW_SUPPORT_NOT_EVENT_DURATION");
          assert.equal(strength.longestRunAudibleEventDurationSeconds,null);
          assert.ok(strength.longestRunWindowSupportSeconds>=0);
          assert.ok(strength.longestRunWindowSupportSeconds<=represented/sr+1e-9);
          const start=strength.longestRunWindowSupportStartSample;
          const end=strength.longestRunWindowSupportEndSample;
          if(strength.longestRunFrames===0){
            assert.equal(start,null);assert.equal(end,null);
            assert.equal(strength.longestRunWindowSupportSeconds,0);
          }else{
            assert.ok(Number.isSafeInteger(start)&&start>=0);
            assert.ok(Number.isSafeInteger(end)&&end<=represented&&end>start);
            assert.ok(Math.abs(strength.longestRunWindowSupportSeconds-(end-start)/sr)<1e-10);
          }
        }
        const cancellation=condition.evidenceStrength.completeCancellation;
        // The 125 Hz anti-phase tone targets 60–250 Hz. In the unrelated
        // 20–60 Hz band, Hann leakage may or may not cross the energy floor.
        if(condition.bandHz.join(",")==="60,250"){
          assert.equal(cancellation.longestRunFrames,expectedFrames);
          assert.equal(cancellation.longestRunWindowSupportStartSample,0);
          assert.equal(cancellation.longestRunWindowSupportEndSample,represented);
          assert.ok(Math.abs(cancellation.longestRunWindowSupportSeconds-represented/sr)<1e-10);
        }else{
          assert.ok(cancellation.longestRunFrames>=0&&cancellation.longestRunFrames<=expectedFrames);
          if(cancellation.longestRunFrames===0){
            assert.equal(cancellation.longestRunWindowSupportStartSample,null);
            assert.equal(cancellation.longestRunWindowSupportEndSample,null);
            assert.equal(cancellation.longestRunWindowSupportSeconds,0);
          }else{
            const start=cancellation.longestRunWindowSupportStartSample;
            const end=cancellation.longestRunWindowSupportEndSample;
            assert.ok(Number.isSafeInteger(start)&&start>=0);
            assert.ok(Number.isSafeInteger(end)&&end<=represented&&end>start);
            assert.ok(Math.abs(cancellation.longestRunWindowSupportSeconds-(end-start)/sr)<1e-10);
          }
        }
      }
      for(const band of d3.bands){
        const co=band.temporalCoincidence;
        assert.equal(co.longestRunAudibleEventDurationSeconds,null);
        assert.equal(co.durationSemantics,"SAMPLE_BOUNDED_FFT_WINDOW_SUPPORT_NOT_EVENT_DURATION");
        assert.ok(co.longestRunWindowSupportSeconds>=0&&co.longestRunWindowSupportSeconds<=represented/sr+1e-9);
        assert.equal(co.longestRunWindowSupportStartSample,null);
        assert.equal(co.longestRunWindowSupportEndSample,null);
        assert.equal(co.longestRunWindowSupportSeconds,0);
      }
    }
    const n=16384,begin=5500,pulseSamples=350;
    const left=new Float32Array(n);
    for(let i=0;i<n;i++){
      const amplitude=i>=begin&&i<begin+pulseSamples?0.6:0.0002;
      left[i]=amplitude*Math.sin(2*Math.PI*125*i/sr);
    }
    const right=Float32Array.from(left,x=>-x);
    const evidence=auralis2d3Synthetic([left,right],sr);
    const co=interpretStage2d3CrossMeasurementEvidence(evidence).bands[1].temporalCoincidence;
    assert.ok(co.coincidentFrames>=2);
    assert.equal(co.contiguousEvents,1);
    assert.equal(co.longestRunAudibleEventDurationSeconds,null);
    assert.equal(co.durationSemantics,"SAMPLE_BOUNDED_FFT_WINDOW_SUPPORT_NOT_EVENT_DURATION");
    const start=co.longestRunWindowSupportStartSample,end=co.longestRunWindowSupportEndSample;
    assert.ok(Number.isSafeInteger(start)&&start>=0);
    assert.ok(Number.isSafeInteger(end)&&end<=evidence.sourceProvenance.representedSampleCount);
    assert.ok(end>start);
    assert.ok(Math.abs(co.longestRunWindowSupportSeconds-(end-start)/sr)<1e-10);
    assert.ok(co.longestRunWindowSupportSeconds>pulseSamples/sr,
      "FFT support may exceed pulse time but must never be labeled audible-event duration");
  }
});


// Stage 2D v2 must reject malformed provenance before dividing samples by
// sample rate or constructing FFT support intervals. Use independent copies of
// fully valid Stage 2C1 output; never mutate that canonical evidence.
test("Auralis 2D4C rejects malformed sample-rate, FFT and sample-coverage provenance",()=>{
  for(const sr of [44100,48000]){
    const n=8192,tone=auralis2d4aTone(n,sr,125);
    const valid=auralis2d3Synthetic([tone,Float32Array.from(tone,x=>-x)],sr);
    assert.equal(valid.sourceProvenance.inputSampleCount,n);
    assert.doesNotThrow(()=>interpretStage2d1EngineeringEvidence(valid));
    assert.doesNotThrow(()=>interpretStage2d3CrossMeasurementEvidence(valid));
    const cases=[
      ["missing provenance",e=>{e.sourceProvenance=null;}],
      ["sampleRate zero",e=>{e.sourceProvenance.sampleRate=0;}],
      ["sampleRate NaN",e=>{e.sourceProvenance.sampleRate=NaN;}],
      ["sampleRate infinity",e=>{e.sourceProvenance.sampleRate=Infinity;}],
      ["sampleRate below range",e=>{e.sourceProvenance.sampleRate=7999;}],
      ["sampleRate above range",e=>{e.sourceProvenance.sampleRate=192001;}],
      ["channelCount invalid",e=>{e.sourceProvenance.channelCount=3;}],
      ["fftSize zero",e=>{e.sourceProvenance.fftSize=0;}],
      ["fftSize wrong",e=>{e.sourceProvenance.fftSize=2048;}],
      ["hopSize zero",e=>{e.sourceProvenance.hopSize=0;}],
      ["hopSize wrong",e=>{e.sourceProvenance.hopSize=1024;}],
      ["input sample count zero",e=>{e.sourceProvenance.inputSampleCount=0;}],
      ["input sample count incompatible",e=>{e.sourceProvenance.inputSampleCount=n+1;}],
      ["represented samples zero",e=>{e.sourceProvenance.representedSampleCount=0;}],
      ["represented samples NaN",e=>{e.sourceProvenance.representedSampleCount=NaN;}],
      ["represented samples exceeds input",e=>{e.sourceProvenance.representedSampleCount=n+1;}],
      ["represented samples less than source windows",e=>{e.sourceProvenance.representedSampleCount=n-1;}],
      ["omitted sample count mismatch",e=>{e.sourceProvenance.omittedTrailingSampleCount=1;}],
      ["zero padded sample count mismatch",e=>{e.sourceProvenance.zeroPaddedSampleCount=1;}],
      ["frameCount inconsistent with provenance",e=>{
        const band=e.bands[1];band.frameCount=band.frameCount-1;
      }],
    ];
    for(const [label,mutate] of cases){
      const bad=structuredClone(valid);
      mutate(bad);
      assert.throws(()=>interpretStage2d1EngineeringEvidence(bad),RangeError,label+" Stage 2D2");
      assert.throws(()=>interpretStage2d3CrossMeasurementEvidence(bad),RangeError,label+" Stage 2D3");
    }
    assert.doesNotThrow(()=>interpretStage2d1EngineeringEvidence(valid));
    assert.doesNotThrow(()=>interpretStage2d3CrossMeasurementEvidence(valid));
  }
});


// Stage 2E-2: synthetic reliability characterization, never diagnostic grading.
// Independent PCM identities establish what band-power and stereo measurements
// can (and cannot) prove. These are not perceptual or mixing-quality verdicts.
test("Auralis 2E2: within-band component cancellation can hide behind ordinary stereo aggregate",()=>{
  for(const sr of [44100,48000]){
    const n=16384;
    const a=auralis2d4aTone(n,sr,10*sr/4096,0,.18);
    const b=auralis2d4aTone(n,sr,16*sr/4096,0,.18);
    const left=Float32Array.from(a,(x,i)=>x+b[i]);
    const right=Float32Array.from(a,(x,i)=>x-b[i]);
    const ordinary=analyzeStage2b2Stereo([a,b],sr);
    const hidden=analyzeStage2b2Stereo([left,right],sr);
    const expected=10*Math.log10(.5);
    assert.ok(a.some(x=>x!==0)&&b.some(x=>x!==0));
    for(let i=0;i<n;i++)
      assert.ok(Math.abs((left[i]+right[i])/2-a[i])<3e-8,
        "independent PCM identity: B disappears from mono");
    for(let i=0;i<hidden.frames.length;i++){
      const x=hidden.frames[i].bands[1],y=ordinary.frames[i].bands[1];
      assert.equal(x.status,"VALID");
      assert.equal(y.status,"VALID");
      assert.ok(Math.abs(x.correlation)<1e-5);
      assert.ok(Math.abs(y.correlation)<1e-5);
      assert.ok(Math.abs(x.monoChangeDb-expected)<.03);
      assert.ok(Math.abs(y.monoChangeDb-expected)<.03);
    }
    const interpreted=interpretStage2d3CrossMeasurementEvidence(
      auralis2d3Synthetic([left,right],sr));
    const band=interpreted.bands[1];
    assert.equal(band.potentialProductionDefect,"NOT_DETERMINED");
    assert.equal(band.measurementFamilies.stereo.independentCorroborations,0);
    assert.equal(interpreted.scoringImpact,"NONE");
  }
});

test("Auralis 2E2: steady channel imbalance and temporal envelope share an ambiguous combined power range",()=>{
  for(const sr of [44100,48000]){
    const n=32768,hz=12*sr/4096;
    const fundamental=auralis2d4aTone(n,sr,hz,0,1);
    const steadyL=Float32Array.from(fundamental,x=>.20*x);
    const steadyR=Float32Array.from(fundamental,x=>.02*x);
    const alternating=Float32Array.from(fundamental,(x,i)=>(i<n/2?.02:.20)*x);
    const steadyEvidence=auralis2d3Synthetic([steadyL,steadyR],sr);
    const variableEvidence=auralis2d3Synthetic([alternating,alternating],sr);
    const steady=interpretStage2d1EngineeringEvidence(steadyEvidence).conditions[1];
    const variable=interpretStage2d1EngineeringEvidence(variableEvidence).conditions[1];
    // 10log10((.20/.02)^2) is 20 dB, without any time variation.
    assert.ok(Math.abs(steady.powerRangeDb-20)<.15);
    assert.ok(Math.abs(variable.powerRangeDb-20)<.15);
    for(const channel of [0,1]){
      const powers=steadyEvidence.bands[1].frameEvidence.map(f=>f.temporalPower[channel]);
      assert.ok(Math.max(...powers)/Math.min(...powers)<1.001,
        "steady channels have no meaningful temporal power variation");
    }
    for(const frame of variableEvidence.bands[1].frameEvidence)
      assert.ok(Math.abs(frame.temporalPower[0]-frame.temporalPower[1])<1e-12,
        "time-varying example has no channel imbalance");
    assert.equal(steady.potentialProductionDefect,"NOT_DETERMINED");
    assert.equal(variable.potentialProductionDefect,"NOT_DETERMINED");
  }
});

test("Auralis 2E2: 44.1/48/96/192 kHz frequency-bin resolution and numerical validity are distinguished",()=>{
  const n=8192,expectedLowBins=new Map([[44100,4],[48000,4],[96000,2],[192000,1]]);
  for(const sr of [44100,48000,96000,192000]){
    const binHz=sr/4096;
    const lowBins=Array.from({length:2049},(_,i)=>i)
      .filter(i=>i*binHz>=20&&i*binHz<60);
    assert.equal(lowBins.length,expectedLowBins.get(sr),
      "known bin-center occupancy, not a calibrated acoustic resolution grade");

    // Independent periodic-Hann exact-bin reference: a positive-frequency sine
    // contributes A²/2 total windowed power across k-1,k,k+1 in the fractions
    // 1/6, 4/6, 1/6. All three centers must land in 60–250 Hz at EACH rate.
    // This independently tests BAND ALLOCATION, not merely total conservation.
    const k=Math.round(125/binHz),amplitude=.3,referencePower=amplitude**2/2;
    const reference=auralis2d4aTone(4096,sr,k*binHz,0,amplitude);
    const measured=analyzeStage2aSpectralPower([reference],sr);
    const expectedBands=new Array(7).fill(0);
    let expectedUnassigned=0;
    for(const [bin,share] of [[k-1,1/6],[k,4/6],[k+1,1/6]]){
      const frequency=bin*binHz,contribution=referencePower*share;
      assert.ok(frequency>=60&&frequency<250,
        "this reference must avoid band boundaries at every supported rate");
      const band=measured.bandEdgesHz.findIndex((lo,i)=>
        i<7&&frequency>=lo&&frequency<measured.bandEdgesHz[i+1]);
      if(band<0)expectedUnassigned+=contribution;
      else expectedBands[band]+=contribution;
    }
    assert.ok(Math.abs(expectedBands[1]-referencePower)<1e-12);
    for(let i=0;i<expectedBands.length;i++)
      assert.ok(Math.abs(measured.channelBandPower[0][i]-expectedBands[i])<2e-8,
        "independent Hann band attribution at "+sr+" Hz, band "+i);
    assert.ok(Math.abs(measured.channelUnassignedPower[0]-expectedUnassigned)<2e-8);
    assert.ok(Math.abs(measured.channelTotalPower[0]-referencePower)<2e-8);

    for(const hz of [20,40,60,125,250]){
      const signal=auralis2d4aTone(n,sr,hz);
      const spectral=analyzeStage2aSpectralPower([signal],sr);
      const total=spectral.channelTotalPower[0];
      const accounted=spectral.channelBandPower[0].reduce((x,y)=>x+y,0)+
        spectral.channelUnassignedPower[0];
      assert.ok(Number.isFinite(total)&&total>0);
      assert.ok(Math.abs(accounted-total)<1e-10);
      assert.ok(spectral.channelBandPower[0].every(x=>Number.isFinite(x)&&x>=0));
      const evidence=auralis2d3Synthetic([signal,signal],sr);
      const d2=interpretStage2d1EngineeringEvidence(evidence);
      const d3=interpretStage2d3CrossMeasurementEvidence(evidence);
      assert.equal(evidence.sourceProvenance.sampleRate,sr);
      assert.equal(d2.schemaVersion,"stage2d1-descriptive-observations-v2");
      assert.equal(d3.schemaVersion,"stage2d3-dependent-corroboration-v2");
      assert.equal(d2.scoringImpact,"NONE");
      assert.equal(d3.scoringImpact,"NONE");
      for(const band of d3.bands){
        const eligible=evidence.bands.find(x=>x.bandHz.join(",")===band.bandHz.join(","))
          .frameEvidence.filter(x=>x.stereoStatus==="VALID"||
            x.stereoStatus==="COMPLETE_CANCELLATION").length;
        assert.equal(band.measurementFamilies.stereo.eligibleFrames,eligible);
        assert.equal(band.potentialProductionDefect,"NOT_DETERMINED");
      }
    }
  }
});

test("Auralis 2E2: intermittent stereo silence, one-sided signal and resumed phase states preserve applicability",()=>{
  for(const sr of [44100,48000]){
    const n=32768,source=auralis2d4aTone(n,sr,12*sr/4096);
    const left=new Float32Array(n),right=new Float32Array(n);
    for(let i=8192;i<n;i++){
      left[i]=source[i];
      if(i>=16384)right[i]=i<24576?source[i]:-source[i];
    }
    const evidence=auralis2d3Synthetic([left,right],sr);
    const target=evidence.bands[1];
    const at=start=>target.frameEvidence.find(x=>x.startSample===start);
    assert.equal(at(0).stereoStatus,"INSUFFICIENT_ENERGY");
    assert.equal(at(8192).stereoStatus,"SINGLE_CHANNEL");
    assert.equal(at(16384).stereoStatus,"VALID");
    assert.equal(at(24576).stereoStatus,"COMPLETE_CANCELLATION");
    const d2=interpretStage2d1EngineeringEvidence(evidence);
    const d3=interpretStage2d3CrossMeasurementEvidence(evidence);
    for(let i=0;i<2;i++){
      const sourceBand=evidence.bands[i],condition=d2.conditions[i],band=d3.bands[i];
      const measurable=sourceBand.frameEvidence.filter(x=>
        x.stereoStatus==="VALID"||x.stereoStatus==="COMPLETE_CANCELLATION").length;
      const cancelled=sourceBand.frameEvidence.filter(x=>
        x.stereoStatus==="COMPLETE_CANCELLATION").length;
      assert.equal(condition.completeCancellation.rawFrameDenominator,sourceBand.frameCount);
      assert.equal(condition.completeCancellation.denominator,measurable);
      assert.equal(condition.completeCancellation.numerator,cancelled);
      assert.equal(condition.completeCancellation.fraction,measurable?cancelled/measurable:null);
      assert.equal(band.measurementFamilies.stereo.eligibleFrames,measurable);
      assert.equal(band.measurementFamilies.stereo.completeCancellationFraction,
        measurable?cancelled/measurable:null);
      assert.equal(condition.evidenceStrength.completeCancellation.validFrames,measurable);
      assert.equal(band.potentialProductionDefect,"NOT_DETERMINED");
    }
    // Silence -> signal is NOT a calibrated finite relative rise.
    const entering=new Float32Array(8192);
    for(let i=4096;i<entering.length;i++)entering[i]=source[i];
    const onset=analyzeStage2b1LowFrequency([entering],sr);
    assert.equal(onset.frames[0].channelBandPower[0][1],0);
    assert.ok(onset.frames[1].channelBandPower[0][1]>0);
    assert.equal(onset.frames[1].channelBandPowerChangeDb[0][1],null);
    assert.equal(onset.frames[1].transientLikeRise[0][1],null);
  }
});

test("Auralis 2E2: in-phase to anti-phase to in-phase transitions remain window observations",()=>{
  for(const sr of [44100,48000]){
    const n=49152,left=auralis2d4aTone(n,sr,12*sr/4096);
    const right=Float32Array.from(left,(x,i)=>i>=16384&&i<32768?-x:x);
    const evidence=auralis2d3Synthetic([left,right],sr);
    const raw=evidence.bands[1].frameEvidence;
    const at=start=>raw.find(x=>x.startSample===start);
    assert.equal(at(0).stereoStatus,"VALID");
    assert.equal(at(16384).stereoStatus,"COMPLETE_CANCELLATION");
    assert.equal(at(32768).stereoStatus,"VALID");
    const d2=interpretStage2d1EngineeringEvidence(evidence).conditions[1];
    const d3=interpretStage2d3CrossMeasurementEvidence(evidence).bands[1];
    const positive=d2.evidenceStrength.completeCancellation;
    assert.equal(positive.availabilityStatus,"AVAILABLE");
    assert.ok(positive.matchingFrames>=1&&positive.matchingFrames<=raw.length);
    assert.ok(positive.longestRunWindowSupportStartSample>=0);
    assert.ok(positive.longestRunWindowSupportEndSample<=evidence.sourceProvenance.representedSampleCount);
    assert.ok(positive.longestRunWindowSupportEndSample>positive.longestRunWindowSupportStartSample);
    assert.equal(positive.longestRunAudibleEventDurationSeconds,null);
    assert.equal(d3.measurementFamilies.stereo.independentCorroborations,0);
    assert.equal(d3.potentialProductionDefect,"NOT_DETERMINED");
  }
});

test("Auralis 2E2: Hann boundary impulse weighting and unobserved tail are not evidence of silence",()=>{
  for(const sr of [44100,48000]){
    const n=4096,make=index=>{
      const x=new Float32Array(n);x[index]=1;return x;
    };
    const zeroEdge=analyzeStage2aSpectralPower([make(0)],sr);
    const next=analyzeStage2aSpectralPower([make(1)],sr);
    const center=analyzeStage2aSpectralPower([make(2048)],sr);
    const hann1=.5-.5*Math.cos(2*Math.PI/n);
    const sumHannSquared=n*3/8;
    assert.equal(zeroEdge.channelTotalPower[0],0,
      "window-weighted evidence misses an impulse at the first sample");
    assert.ok(Math.abs(center.channelTotalPower[0]-1/sumHannSquared)<1e-12);
    assert.ok(next.channelTotalPower[0]>0);
    assert.ok(Math.abs(next.channelTotalPower[0]/center.channelTotalPower[0]-
      hann1*hann1)<1e-14);
    const tail=new Float32Array(6244);
    tail[6243]=1;
    const observed=analyzeStage2aSpectralPower([tail],sr);
    assert.equal(observed.representedSampleCount,6144);
    assert.equal(observed.omittedTrailingSampleCount,100);
    assert.equal(observed.channelTotalPower[0],0,
      "no energy in selected frames does not describe the omitted tail");
    assert.equal(analyzeStage2b1LowFrequency([tail],sr).omittedTrailingSampleCount,100);
  }
});

test("Auralis 2E2: pulse offsets preserve dependent FFT-window support, not audible-event duration",()=>{
  for(const sr of [44100,48000]){
    const n=16384,pulseLength=350;
    for(const offset of [3800,5500,7000]){
      const left=new Float32Array(n);
      for(let i=0;i<n;i++){
        const amp=i>=offset&&i<offset+pulseLength?.6:.0002;
        left[i]=amp*Math.sin(2*Math.PI*125*i/sr);
      }
      const right=Float32Array.from(left,x=>-x);
      const evidence=auralis2d3Synthetic([left,right],sr);
      const band=interpretStage2d3CrossMeasurementEvidence(evidence).bands[1];
      const co=band.temporalCoincidence;
      assert.equal(co.durationSemantics,
        "SAMPLE_BOUNDED_FFT_WINDOW_SUPPORT_NOT_EVENT_DURATION");
      assert.equal(co.longestRunAudibleEventDurationSeconds,null);
      assert.ok(co.coincidentFrames<=co.eligibleFrames);
      const raw=evidence.bands[1].frameEvidence;
      const rawCoincidences=raw.filter(frame=>
        frame.stereoStatus==="COMPLETE_CANCELLATION"&&
        frame.rises.some(rise=>rise!==null)&&
        frame.rises.some(rise=>rise===true)).length;
      assert.equal(co.coincidentFrames,rawCoincidences,
        "one band-level stereo family and one valid band-power rise constitute a descriptive coincidence");

      // Grounded POSITIVE reference: at offset 7000, the 350-sample 125 Hz
      // pulse is inside frame [4096,8192) but outside [2048,6144).
      // Independently show increased Hann-windowed PCM energy, then require
      // at least one actual measured low-band rise + anti-phase coincidence.
      // Do not assume all offsets behave alike or freeze FFT magnitudes.
      if(offset===7000){
        const windowPowerAt=start=>{
          let power=0;
          for(let i=0;i<4096;i++){
            const w=.5-.5*Math.cos(2*Math.PI*i/4096);
            power+=(left[start+i]*w)**2;
          }
          return power;
        };
        assert.ok(windowPowerAt(4096)>4*windowPowerAt(2048),
          "independent time-domain energy reference exceeds a 6 dB rise");
        assert.ok(co.eligibleFrames>0);
        assert.ok(co.coincidentFrames>0,
          "known pulse and negative-polarity stereo must produce measured coincidence");
      }
      if(co.longestRunFrames===0){
        assert.equal(co.longestRunWindowSupportStartSample,null);
        assert.equal(co.longestRunWindowSupportEndSample,null);
        assert.equal(co.longestRunWindowSupportSeconds,0);
      }else{
        const start=co.longestRunWindowSupportStartSample;
        const end=co.longestRunWindowSupportEndSample;
        assert.ok(Number.isSafeInteger(start)&&start>=0);
        assert.ok(Number.isSafeInteger(end)&&end<=evidence.sourceProvenance.representedSampleCount);
        assert.ok(end>start);
        assert.ok(Math.abs(co.longestRunWindowSupportSeconds-(end-start)/sr)<1e-10);
        assert.ok(end-start>pulseLength,
          "FFT support is wider than the brief pulse and must not be event duration");
      }
      assert.equal(band.measurementFamilies.stereo.independentCorroborations,0);
      assert.equal(band.potentialProductionDefect,"NOT_DETERMINED");
    }
  }
});


// Stage 2F-1: isolated diagnostic worker resource/lifecycle characterization.
// All cap-boundary inputs below are *metadata-only*: no multi-megabyte
// ArrayBuffers are created. Fake workers are not browser memory measurements.
test("Auralis 2F1: exact 128 MiB decoded-PCM cap for mono/stereo across four rates, without large allocations",async()=>{
  const originalWorker=globalThis.Worker;
  const cap=128*1024*1024;
  let workers=0,terminations=0,reads=0;
  class FakeWorker {
    constructor(){workers++;}
    terminate(){terminations++;}
    postMessage(){throw Error("metadata-only cases must never post PCM");}
  }
  globalThis.Worker=FakeWorker;
  try{
    for(const sr of [44100,48000,96000,192000]){
      for(const channels of [1,2]){
        const maxSamples=cap/(channels*Float32Array.BYTES_PER_ELEMENT);
        assert.equal(Number.isSafeInteger(maxSamples),true);
        for(const [name,length,accepted] of [
          ["one sample below",maxSamples-1,true],
          ["exactly at cap",maxSamples,true],
          ["one sample above",maxSamples+1,false],
        ]){
          const before={workers,terminations,reads};
          const audio={sampleRate:sr,numberOfChannels:channels,length,
            getChannelData:()=>{reads++;throw Error("synthetic PCM read prevented");}};
          const result=await analyzeEngineeringDiagnosticsInWorker(audio);
          assert.deepEqual(result,accepted?
            {status:"UNAVAILABLE",reason:"WORKER_SETUP_FAILED"}:
            {status:"UNAVAILABLE",reason:"INPUT_BUDGET_EXCEEDED"},
            sr+" Hz "+channels+" channels "+name);
          assert.equal(workers-before.workers,accepted?1:0,
            "at/below-cap metadata passes preflight; above-cap never constructs worker");
          assert.equal(reads-before.reads,accepted?1:0,
            "at/below-cap enters guarded PCM read; above-cap never reads PCM");
          assert.equal(terminations-before.terminations,accepted?1:0,
            "worker is terminated after intentional synthetic read failure");
          assert.equal((length*channels*4<=cap),accepted);
        }
        for(const seconds of [60,300]){
          const length=sr*seconds,accepted=length*channels*4<=cap;
          const before={workers,terminations,reads};
          const audio={sampleRate:sr,numberOfChannels:channels,length,
            getChannelData:()=>{reads++;throw Error("bounded metadata-only scenario");}};
          const result=await analyzeEngineeringDiagnosticsInWorker(audio);
          assert.equal(result.reason,accepted?"WORKER_SETUP_FAILED":"INPUT_BUDGET_EXCEEDED",
            sr+" Hz "+channels+" channels "+seconds+"s preflight");
          assert.equal(workers-before.workers,accepted?1:0);
          assert.equal(reads-before.reads,accepted?1:0);
          assert.equal(terminations-before.terminations,accepted?1:0);
        }
      }
    }
  }finally{globalThis.Worker=originalWorker;}
});

test("Auralis 2F1: invalid PCM lengths and channels reject before worker or channel reads",async()=>{
  const OriginalWorker=globalThis.Worker;
  let constructors=0,reads=0;
  class NeverWorker{constructor(){constructors++;throw Error("worker must not start");}}
  globalThis.Worker=NeverWorker;
  try{
    for(const [channels,length,reason] of [
      [0,4096,"UNSUPPORTED_CHANNEL_COUNT"],
      [3,4096,"UNSUPPORTED_CHANNEL_COUNT"],
      [1,0,"INPUT_BUDGET_EXCEEDED"],
      [1,-1,"INPUT_BUDGET_EXCEEDED"],
      [2,Number.NaN,"INPUT_BUDGET_EXCEEDED"],
      [1,Number.POSITIVE_INFINITY,"INPUT_BUDGET_EXCEEDED"],
      [1,Number.MAX_SAFE_INTEGER+1,"INPUT_BUDGET_EXCEEDED"],
    ]){
      const audio={numberOfChannels:channels,length,sampleRate:48000,
        getChannelData:()=>{reads++;throw Error("should not read PCM");}};
      assert.deepEqual(await analyzeEngineeringDiagnosticsInWorker(audio),
        {status:"UNAVAILABLE",reason});
    }
    assert.equal(constructors,0);
    assert.equal(reads,0);
    const aborted=new AbortController();aborted.abort();
    const fake={numberOfChannels:2,length:4096,sampleRate:48000,
      getChannelData:()=>{reads++;throw Error("should not read aborted PCM");}};
    assert.deepEqual(await analyzeEngineeringDiagnosticsInWorker(fake,aborted.signal),
      {status:"CANCELLED",reason:"ABORTED"});
    assert.equal(constructors,0);
    assert.equal(reads,0);
  }finally{globalThis.Worker=OriginalWorker;}
});

test("Auralis 2F1: bounded mono/stereo transfer-copy ownership and synthetic success at four sample rates",async()=>{
  const OriginalWorker=globalThis.Worker;
  const workers=[];
  class FakeWorker {
    terminateCount=0;
    constructor(){workers.push(this);}
    terminate(){this.terminateCount++;}
    postMessage(message,transfer){
      assert.equal(message.kind,"ENGINEERING_DIAGNOSTICS");
      assert.equal(message.numChannels,transfer.length);
      assert.equal(message.ch1===undefined,message.numChannels===1);
      assert.equal(transfer[0],message.ch0);
      if(message.numChannels===2)assert.equal(transfer[1],message.ch1);
      this.message=message;
      this.transfer=transfer;
      const channels=[new Float32Array(message.ch0),
        ...(message.ch1?[new Float32Array(message.ch1)]:[])];
      const diagnostic=runStage2c2aBrowserDiagnostics({
        sampleRate:message.sampleRate,numberOfChannels:message.numChannels,
        getChannelData:i=>channels[i],
      },true);
      assert.equal(diagnostic.status,"AVAILABLE");
      this.onmessage({data:{kind:"ENGINEERING_DIAGNOSTICS",...diagnostic}});
    }
  }
  globalThis.Worker=FakeWorker;
  try{
    for(const sr of [44100,48000,96000,192000]){
      for(const channelCount of [1,2]){
        const n=4096;
        const left=Float32Array.from({length:n},(_,i)=>.12*Math.sin(2*Math.PI*125*i/sr));
        const right=Float32Array.from({length:n},(_,i)=>.07*Math.cos(2*Math.PI*97*i/sr));
        const originalChannels=channelCount===1?[left]:[left,right];
        const originals=originalChannels.map(ch=>Float32Array.from(ch));
        const audio={sampleRate:sr,numberOfChannels:channelCount,length:n,
          getChannelData:i=>originalChannels[i]};
        const before=workers.length;
        const result=await analyzeEngineeringDiagnosticsInWorker(audio);
        assert.equal(workers.length,before+1);
        const worker=workers.at(-1);
        assert.equal(result.status,"AVAILABLE");
        assert.equal(result.evidence.scoringImpact,"NONE");
        assert.equal(result.evidence.schemaVersion,"stage2c1-engineering-evidence-v1");
        assert.equal(result.evidence.sourceProvenance.sampleRate,sr);
        assert.equal(result.evidence.sourceProvenance.channelCount,channelCount);
        assert.equal(result.evidence.sourceProvenance.inputSampleCount,n);
        assert.equal(worker.terminateCount,1);
        for(let i=0;i<channelCount;i++){
          assert.notEqual(worker.transfer[i],originalChannels[i].buffer,
            "worker owns copied PCM instead of detaching decoded AudioBuffer PCM");
          assert.deepEqual(new Float32Array(worker.transfer[i]),originals[i],
            "copied worker payload retains exact PCM values");
          assert.deepEqual(originalChannels[i],originals[i],
            "original source PCM remains unchanged");
          assert.equal(originalChannels[i].byteLength,n*4);
        }
      }
    }
  }finally{globalThis.Worker=OriginalWorker;}
});

test("Auralis 2F1: abort and late worker callbacks settle once and terminate once",async()=>{
  const OriginalWorker=globalThis.Worker;
  const workers=[];
  class PendingWorker {
    terminateCount=0;
    constructor(){workers.push(this);}
    terminate(){this.terminateCount++;}
    postMessage(message,transfer){this.message=message;this.transfer=transfer;}
  }
  globalThis.Worker=PendingWorker;
  try{
    const pcm=new Float32Array(512),audio={sampleRate:44100,
      numberOfChannels:1,length:pcm.length,getChannelData:()=>pcm};
    const controller=new AbortController();
    const pending=analyzeEngineeringDiagnosticsInWorker(audio,controller.signal);
    const worker=workers.at(-1);
    assert.equal(worker.transfer.length,1);
    controller.abort();
    const first=await pending;
    assert.deepEqual(first,{status:"CANCELLED",reason:"ABORTED"});
    assert.equal(worker.terminateCount,1);
    worker.onerror?.({message:"late synthetic error"});
    worker.onmessage?.({data:{kind:"ENGINEERING_DIAGNOSTICS",status:"AVAILABLE",
      evidence:{scoringImpact:"NONE"}}});
    worker.onmessageerror?.({});
    controller.abort();
    assert.deepEqual(await pending,first);
    assert.equal(worker.terminateCount,1,
      "late callbacks never repeat cleanup or replace settled result");
  }finally{globalThis.Worker=OriginalWorker;}
});

test("Auralis 2F1: worker failures, malformed replies and timeout retain reason and cleanup",async()=>{
  const OriginalWorker=globalThis.Worker;
  const workers=[];
  class PendingWorker {
    terminateCount=0;
    constructor(){workers.push(this);}
    terminate(){this.terminateCount++;}
    postMessage(message,transfer){this.message=message;this.transfer=transfer;}
  }
  globalThis.Worker=PendingWorker;
  try{
    const pcm=new Float32Array(512),audio={sampleRate:48000,
      numberOfChannels:1,length:pcm.length,getChannelData:()=>pcm};
    const cases=[
      ["wrong kind",worker=>worker.onmessage({data:{kind:"OTHER",status:"AVAILABLE"}}),
        "INVALID_WORKER_RESPONSE"],
      ["missing status",worker=>worker.onmessage({data:{kind:"ENGINEERING_DIAGNOSTICS"}}),
        "INVALID_WORKER_RESPONSE"],
      ["bad scoring impact",worker=>worker.onmessage({data:{kind:"ENGINEERING_DIAGNOSTICS",
        status:"AVAILABLE",evidence:{scoringImpact:"SCORE"}}}),
        "DIAGNOSTIC_COMPUTATION_FAILED"],
      ["diagnostic unavailable",worker=>worker.onmessage({data:{kind:"ENGINEERING_DIAGNOSTICS",
        status:"UNAVAILABLE",reason:"SYNTHETIC_DIAGNOSTIC_FAILURE"}}),
        "SYNTHETIC_DIAGNOSTIC_FAILURE"],
      ["error event",worker=>worker.onerror({message:"synthetic worker error"}),"WORKER_ERROR"],
      ["message error",worker=>worker.onmessageerror({}),"WORKER_MESSAGE_ERROR"],
    ];
    for(const [label,settle,reason] of cases){
      const result=analyzeEngineeringDiagnosticsInWorker(audio);
      const worker=workers.at(-1);
      settle(worker);
      assert.deepEqual(await result,{status:"UNAVAILABLE",reason},label);
      assert.equal(worker.terminateCount,1,label+" terminates worker exactly once");
    }
    const timeout=analyzeEngineeringDiagnosticsInWorker(audio,undefined,128*1024*1024,5);
    const worker=workers.at(-1);
    assert.deepEqual(await timeout,{status:"UNAVAILABLE",reason:"TIMEOUT"});
    assert.equal(worker.terminateCount,1);
    worker.onmessage?.({data:{kind:"ENGINEERING_DIAGNOSTICS",status:"UNAVAILABLE",
      reason:"LATE_REPLY"}});
    assert.equal(worker.terminateCount,1,"timeout cleanup remains idempotent");
  }finally{globalThis.Worker=OriginalWorker;}
});

test("Auralis 2F1: diagnostic hook and worker remain separate from scoring and reports",async()=>{
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  const server=await readFile(new URL("../server.ts",import.meta.url),"utf8");
  const worker=await readFile(new URL("../src/workers/audioAnalysisWorker.ts",import.meta.url),"utf8");
  const bridge=await readFile(new URL("../src/lib/batchAudioWorker.ts",import.meta.url),"utf8");
  assert.match(app,/const STAGE2C2A_DIAGNOSTICS_ENABLED = false;/);
  assert.match(app,/void analyzeEngineeringDiagnosticsInWorker\(audioBuffer, controller\.signal\)/);
  assert.doesNotMatch(app,/await analyzeEngineeringDiagnosticsInWorker\(audioBuffer, controller\.signal\)/); // The obsolete Stage 2 hook stays nonblocking; the new hybrid path awaits its own evidence.
  assert.doesNotMatch(app,/formData\.append\(["']engineeringEvidence["']/);
  assert.doesNotMatch(server,/analyzeEngineeringDiagnosticsInWorker|runStage2c2aBrowserDiagnostics/);
  assert.match(worker,/if \(event\.data\.kind === "ENGINEERING_DIAGNOSTICS"\)/);
  assert.match(worker,/const metrics = analyzePcmData\(/);
  assert.match(bridge,/worker\?\.terminate\(\)/);
  assert.match(bridge,/INPUT_BUDGET_EXCEEDED/);
  assert.match(bridge,/reason:"TIMEOUT"/);
});


// Stage 2F-2: untrusted diagnostic response contract. Real browser memory and
// scheduling are NOT established by these small-buffer in-process worker mocks.
test("Auralis 2F2: valid diagnostic worker evidence remains accepted for mono/stereo at four rates",async()=>{
  const OriginalWorker=globalThis.Worker,workers=[];
  class SyntheticWorker {
    terminationCount=0;
    constructor(){workers.push(this);}
    terminate(){this.terminationCount++;}
    postMessage(request,transfer){
      assert.equal(request.kind,"ENGINEERING_DIAGNOSTICS");
      assert.equal(transfer.length,request.numChannels);
      const channels=[new Float32Array(request.ch0),
        ...(request.ch1?[new Float32Array(request.ch1)]:[])];
      const response=runStage2c2aBrowserDiagnostics({
        sampleRate:request.sampleRate,numberOfChannels:request.numChannels,
        getChannelData:i=>channels[i],
      },true);
      assert.equal(response.status,"AVAILABLE");
      this.onmessage({data:{kind:"ENGINEERING_DIAGNOSTICS",...response}});
    }
  }
  globalThis.Worker=SyntheticWorker;
  try{
    for(const sr of [44100,48000,96000,192000]){
      for(const n of [1024,4096,8192]){
        for(const channelCount of [1,2]){
          const ch0=Float32Array.from({length:n},(_,i)=>.06*Math.sin(2*Math.PI*125*i/sr));
          const ch1=Float32Array.from({length:n},(_,i)=>.05*Math.cos(2*Math.PI*95*i/sr));
          const original=[ch0,ch1];
          const audio={sampleRate:sr,numberOfChannels:channelCount,length:n,
            getChannelData:i=>original[i]};
          const res=await analyzeEngineeringDiagnosticsInWorker(audio);
          assert.equal(res.status,"AVAILABLE",sr+" Hz / "+n+" samples / "+channelCount+" ch");
          assert.equal(res.evidence.schemaVersion,"stage2c1-engineering-evidence-v1");
          assert.equal(res.evidence.scoringImpact,"NONE");
          assert.equal(res.evidence.sourceProvenance.inputSampleCount,n);
          assert.equal(res.evidence.sourceProvenance.channelCount,channelCount);
          assert.equal(res.evidence.sourceProvenance.sampleRate,sr);
          assert.equal(workers.at(-1).terminationCount,1);
          assert.equal(ch0.byteLength,n*4,"the original buffer was not transferred");
        }
      }
    }
  }finally{globalThis.Worker=OriginalWorker;}
});

test("Auralis 2F2: invalid, truncated and wrong-version evidence never returns AVAILABLE",async()=>{
  const OriginalWorker=globalThis.Worker;
  const sr=48000,n=8192,pcm=Float32Array.from({length:n},(_,i)=>
    .08*Math.sin(2*Math.PI*125*i/sr));
  const audio={sampleRate:sr,numberOfChannels:2,length:n,
    getChannelData:()=>pcm};
  const valid=runStage2c2aBrowserDiagnostics(audio,true);
  assert.equal(valid.status,"AVAILABLE");
  assert.equal(valid.evidence.bands.length,2);
  let active;
  class FakeWorker{
    terminationCount=0;
    constructor(){active=this;}
    terminate(){this.terminationCount++;}
    postMessage(){
      const current=activeCase;
      const evidence=structuredClone(valid.evidence);
      const data={kind:"ENGINEERING_DIAGNOSTICS",status:"AVAILABLE",evidence};
      current.mutate(data);
      this.onmessage({data});
    }
  }
  const cases=[
    ["wrong schema version",x=>{x.evidence.schemaVersion="stage2c1-engineering-evidence-v999";},"INVALID_WORKER_EVIDENCE"],
    ["missing evidence",x=>{delete x.evidence;},"DIAGNOSTIC_COMPUTATION_FAILED"],
    ["missing provenance",x=>{delete x.evidence.sourceProvenance;},"INVALID_WORKER_EVIDENCE"],
    ["missing method",x=>{x.evidence.sourceProvenance.methods.pop();},"INVALID_WORKER_EVIDENCE"],
    ["wrong method",x=>{x.evidence.sourceProvenance.methods[0]="UNKNOWN";},"INVALID_WORKER_EVIDENCE"],
    ["source rate mismatch",x=>{x.evidence.sourceProvenance.sampleRate=44100;},"INVALID_WORKER_EVIDENCE"],
    ["source channel mismatch",x=>{x.evidence.sourceProvenance.channelCount=1;},"INVALID_WORKER_EVIDENCE"],
    ["source count mismatch",x=>{x.evidence.sourceProvenance.inputSampleCount=n+1;},"INVALID_WORKER_EVIDENCE"],
    ["FFT provenance mismatch",x=>{x.evidence.sourceProvenance.fftSize=1024;},"INVALID_WORKER_EVIDENCE"],
    ["hop provenance mismatch",x=>{x.evidence.sourceProvenance.hopSize=1024;},"INVALID_WORKER_EVIDENCE"],
    ["sample coverage mismatch",x=>{x.evidence.sourceProvenance.representedSampleCount--;},"INVALID_WORKER_EVIDENCE"],
    ["missing bands",x=>{x.evidence.bands=[];},"INVALID_WORKER_EVIDENCE"],
    ["wrong frequency band",x=>{x.evidence.bands[1].bandHz=[40,250];},"INVALID_WORKER_EVIDENCE"],
    ["wrong spectral channels",x=>{x.evidence.bands[1].spectralChannelPower.pop();},"INVALID_WORKER_EVIDENCE"],
    ["truncated frames",x=>{x.evidence.bands[1].frameEvidence.pop();},"INVALID_WORKER_EVIDENCE"],
    ["frame index mismatch",x=>{x.evidence.bands[1].frameEvidence[0].frameIndex=8;},"INVALID_WORKER_EVIDENCE"],
    ["frame start mismatch",x=>{x.evidence.bands[1].frameEvidence[1].startSample=999;},"INVALID_WORKER_EVIDENCE"],
    ["negative energy",x=>{x.evidence.bands[1].frameEvidence[0].temporalPower[0]=-1;},"INVALID_WORKER_EVIDENCE"],
    ["invalid stereo state",x=>{x.evidence.bands[1].frameEvidence[0].stereoStatus="PERFECT_MIX";},"INVALID_WORKER_EVIDENCE"],
    ["invalid rising state",x=>{x.evidence.bands[1].frameEvidence[1].rises[0]="YES";},"INVALID_WORKER_EVIDENCE"],
    ["wrong stereo count",x=>{x.evidence.bands[1].stereoValidFrames++;},"INVALID_WORKER_EVIDENCE"],
    ["wrong rise denominator",x=>{x.evidence.bands[1].riseValidComparisons++;},"INVALID_WORKER_EVIDENCE"],
    ["wrong cancellation indices",x=>{x.evidence.bands[1].cancellationFrameIndices=[9];},"INVALID_WORKER_EVIDENCE"],
    ["wrong status count",x=>{x.evidence.bands[1].stereoStatusCounts.INVALID=1;},"INVALID_WORKER_EVIDENCE"],
    ["scoring impact not NONE",x=>{x.evidence.scoringImpact="SCORE";},"DIAGNOSTIC_COMPUTATION_FAILED"],
    ["no response kind",x=>{delete x.kind;},"INVALID_WORKER_RESPONSE"],
    ["wrong response status",x=>{x.status="DONE";},"INVALID_WORKER_RESPONSE"],
  ];
  let activeCase;
  globalThis.Worker=FakeWorker;
  try{
    for(const [label,mutate,reason] of cases){
      activeCase={mutate};
      const result=await analyzeEngineeringDiagnosticsInWorker(audio);
      assert.deepEqual(result,{status:"UNAVAILABLE",reason},label);
      assert.equal(active.terminationCount,1,label+" terminates worker");
      assert.equal(pcm.byteLength,n*4,label+" keeps decoded PCM intact");
    }
  }finally{globalThis.Worker=OriginalWorker;}
});

test("Stage 2J-1 accepts bounded Worker spectral aggregates and rejects corrupted bands",async()=>{
  const sr=48000,n=8192;
  const tone=Float32Array.from({length:n},(_,i)=>.1*Math.sin(2*Math.PI*3000*i/sr));
  const audio={sampleRate:sr,numberOfChannels:2,length:n,getChannelData:()=>tone};
  const source=runStage2c2aBrowserDiagnostics(audio,true);
  assert.equal(source.status,"AVAILABLE");
  assert.ok(source.spectralProfile.channelBandPower[0][4]>0);
  const OriginalWorker=globalThis.Worker;
  let mutate=()=>{},terminated=0;
  class FakeWorker{
    terminate(){terminated++;}
    postMessage(){
      const data={kind:"ENGINEERING_DIAGNOSTICS",status:"AVAILABLE",
        evidence:structuredClone(source.evidence),spectralProfile:structuredClone(source.spectralProfile)};
      mutate(data);
      this.onmessage({data});
    }
  }
  globalThis.Worker=FakeWorker;
  try{
    const valid=await analyzeEngineeringDiagnosticsInWorker(audio);
    assert.equal(valid.status,"AVAILABLE");
    assert.equal(valid.spectralProfile.channelBandPower[0].length,7);
    for(const change of [
      x=>{x.spectralProfile.bandEdgesHz[3]=501;},
      x=>{x.spectralProfile.channelBandPower[0][4]=NaN;},
      x=>{x.spectralProfile.channelBandPower[0].pop();},
      x=>{x.spectralProfile.channelBandPower[0][0]+=1;},
      x=>{x.spectralProfile.channelTotalPower[0]+=1;},
      x=>{x.spectralProfile.scoringImpact="SCORE";},
      x=>{x.spectralProfile.frames++;},
    ]){
      mutate=change;
      assert.deepEqual(await analyzeEngineeringDiagnosticsInWorker(audio),
        {status:"UNAVAILABLE",reason:"INVALID_WORKER_EVIDENCE"});
    }
    mutate=x=>{delete x.spectralProfile;};
    const legacy=await analyzeEngineeringDiagnosticsInWorker(audio);
    assert.equal(legacy.status,"AVAILABLE","existing diagnostic responses remain compatible");
    assert.equal(legacy.spectralProfile,undefined);
    assert.equal(terminated,9);
  }finally{globalThis.Worker=OriginalWorker;}
});

test("Stage 2K meters are pilot-only, bounded scalar evidence and fail closed at the Worker bridge",async()=>{
  const workerSource=await readFile(new URL("../src/workers/audioAnalysisWorker.ts",import.meta.url),"utf8");
  assert.match(workerSource,/event\.data\.includeReferenceMeters === true/);
  const sr=48000,n=8192;
  const tone=Float32Array.from({length:n},(_,i)=>.1*Math.sin(2*Math.PI*120*i/sr));
  const audio={sampleRate:sr,numberOfChannels:2,length:n,getChannelData:()=>tone};
  const old=runStage2c2aBrowserDiagnostics(audio,true);
  assert.equal(old.status,"AVAILABLE");
  assert.equal(old.referenceMeters,undefined);
  const source=runStage2c2aBrowserDiagnostics(audio,true,true);
  assert.equal(source.status,"AVAILABLE");
  assert.equal(source.referenceMeters.schemaVersion,"stage2k-meter-summary-v1");
  assert.equal(source.referenceMeters.sampleCount,n);
  assert.equal(source.referenceMeters.lraAvailability,"TOO_SHORT");
  assert.equal(source.referenceMeters.measurements.loudnessRangeLu,null);
  assert.deepEqual(Object.keys(source.referenceMeters.measurements).sort(),
    ["samplePeakDbfs","truePeakDbtp4x","rmsDbfs","midRmsDbfs",
      "crestFactorDb","midCrestFactorDb","integratedLufs","loudnessRangeLu"].sort());
  const NativeWorker=globalThis.Worker;
  let mutate=()=>{},requested=true,terminations=0;
  class FakeWorker{
    terminate(){terminations++;}
    postMessage(request){
      assert.equal(request.includeReferenceMeters,requested?true:undefined);
      const base=requested?source:old;
      const data={kind:"ENGINEERING_DIAGNOSTICS",status:"AVAILABLE",
        evidence:structuredClone(base.evidence),
        spectralProfile:structuredClone(base.spectralProfile),
        ...(requested?{referenceMeters:structuredClone(base.referenceMeters)}:{})};
      mutate(data);
      this.onmessage({data});
    }
  }
  globalThis.Worker=FakeWorker;
  try{
    const valid=await analyzeEngineeringDiagnosticsInWorker(audio,undefined,128*1024*1024,30000,true);
    assert.equal(valid.status,"AVAILABLE");
    assert.equal(valid.referenceMeters.measurements.crestFactorDb,
      source.referenceMeters.measurements.crestFactorDb);
    for(const change of [
      x=>{delete x.referenceMeters;},
      x=>{x.referenceMeters.schemaVersion="wrong";},
      x=>{x.referenceMeters.sampleCount++;},
      x=>{x.referenceMeters.measurements.truePeakDbtp4x=NaN;},
      x=>{x.referenceMeters.measurements.rawPcm=[1,2,3];},
      x=>{x.referenceMeters.measurements.crestFactorDb++;},
      x=>{x.referenceMeters.measurements.rmsDbfs=1e3;},
      x=>{x.referenceMeters.lraAvailability="AVAILABLE";},
      x=>{x.referenceMeters.truePeakAccuracyStatus="CERTIFIED";},
      x=>{x.referenceMeters.scoringImpact="SCORE";},
      x=>{x.referenceMeters.programmeTrajectory={method:"PROGRAMME_3S_K_WEIGHTED_100MS",windowCount:2,peakWindowIndex:2,peakLufs:-10,openingRiseLu:1};},
    ]){
      mutate=change;
      assert.deepEqual(await analyzeEngineeringDiagnosticsInWorker(audio,undefined,128*1024*1024,30000,true),
        {status:"UNAVAILABLE",reason:"INVALID_WORKER_EVIDENCE"});
    }
    requested=false;mutate=()=>{};
    const legacy=await analyzeEngineeringDiagnosticsInWorker(audio);
    assert.equal(legacy.status,"AVAILABLE");
    assert.equal(legacy.referenceMeters,undefined);
    assert.equal(terminations,13);
  }finally{globalThis.Worker=NativeWorker;}
});

test("Stage 2J-2 paired spectral comparison separates uniform gain from an upper-band change",()=>{
  const frequencies=[40,120,300,1000,3000,8000,15000];
  const amplitudes=[.08,.07,.06,.05,.04,.03,.02];
  const db=(part,whole)=>10*Math.log10(part/whole);
  for(const sampleRate of [44100,48000]){
    const length=sampleRate;
    const make=(gain=1,upperGain=1)=>Float32Array.from({length},(_,i)=>
      gain*frequencies.reduce((sum,hz,index)=>sum+
        amplitudes[index]*(index>=4?upperGain:1)*Math.sin(2*Math.PI*hz*i/sampleRate),0));
    const profile=pcm=>{
      const result=runStage2c2aBrowserDiagnostics({numberOfChannels:1,sampleRate,
        getChannelData:()=>pcm},true);
      assert.equal(result.status,"AVAILABLE");
      assert.equal(result.spectralProfile.schemaVersion,"stage2j1-spectral-profile-v1");
      return result.spectralProfile.channelBandPower[0];
    };
    const original=profile(make());
    const quieter=profile(make(.5));
    const lessUpper=profile(make(1,.5));
    assert.ok(original.every(power=>power>1e-8));
    for(let band=0;band<original.length;band++){
      assert.ok(Math.abs(db(quieter[band],original[band])+6.0206)<.01,
        `uniform gain changes absolute power in ${band} at ${sampleRate} Hz`);
      assert.ok(Math.abs(db(quieter[band]/quieter[1],original[band]/original[1]))<.01,
        `uniform gain preserves relative power in ${band} at ${sampleRate} Hz`);
      const relativeUpperChange=db(lessUpper[band]/lessUpper[1],original[band]/original[1]);
      assert.ok(Math.abs(relativeUpperChange-(band>=4?-6.0206:0))<.02,
        `upper-band change remains visible in ${band} at ${sampleRate} Hz`);
    }
  }
});

test("Auralis 2F2: worker diagnostic exception envelope and legacy error branch remain separate",async()=>{
  const workerSource=await readFile(new URL("../src/workers/audioAnalysisWorker.ts",import.meta.url),"utf8");
  // Transpile the existing TypeScript file in-memory with its already-installed
  // TypeScript compiler; replace ONLY the import line with injected test stubs.
  // No filesystem changes, new dependencies or real browser workers.
  const ts=(await import("typescript")).default;
  const vm=await import("node:vm");
  const withoutImport=workerSource.replace(/^import \{ analyzePcmData, runStage2c2aBrowserDiagnostics \} from "\.\.\/lib\/liveAudioAnalyzer";\n/,"");
  assert.notEqual(withoutImport,workerSource,"expected exact preexisting worker import");
  const compiled=ts.transpileModule(withoutImport,{compilerOptions:{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None,
  }}).outputText;
  const messages=[];
  const self={onmessage:null,postMessage:message=>messages.push(message)};
  vm.runInNewContext(compiled,{
    self,Float32Array,
    runStage2c2aBrowserDiagnostics:()=>{throw Error("synthetic diagnostic exception");},
    analyzePcmData:()=>{throw Error("synthetic legacy error");},
  });
  assert.equal(typeof self.onmessage,"function");
  const buf=new Float32Array(4096).buffer;
  self.onmessage({data:{kind:"ENGINEERING_DIAGNOSTICS",sampleRate:48000,
    numChannels:1,ch0:buf}});
  assert.deepEqual(structuredClone(messages.pop()),{
    kind:"ENGINEERING_DIAGNOSTICS",
    status:"UNAVAILABLE",
    reason:"DIAGNOSTIC_COMPUTATION_FAILED",
  },"diagnostic exception cannot leak legacy response or raw exception");
  self.onmessage({data:{sampleRate:48000,numChannels:1,ch0:buf}});
  assert.deepEqual(structuredClone(messages.pop()),{
    ok:false,error:"synthetic legacy error",
  },"legacy worker failure protocol remains unchanged");
});

test("Auralis 2F2: an unavailable worker response stays unavailable without impact on cancellation",async()=>{
  const OriginalWorker=globalThis.Worker;
  let worker;
  class FakeWorker{
    terminated=0;
    constructor(){worker=this;}
    terminate(){this.terminated++;}
    postMessage(){
      this.onmessage({data:{kind:"ENGINEERING_DIAGNOSTICS",status:"UNAVAILABLE",
        reason:"DIAGNOSTIC_COMPUTATION_FAILED"}});
    }
  }
  globalThis.Worker=FakeWorker;
  try{
    const pcm=new Float32Array(4096);
    const audio={sampleRate:44100,length:4096,numberOfChannels:1,getChannelData:()=>pcm};
    const got=await analyzeEngineeringDiagnosticsInWorker(audio);
    assert.deepEqual(got,{status:"UNAVAILABLE",reason:"DIAGNOSTIC_COMPUTATION_FAILED"});
    assert.equal(worker.terminated,1);
    const controller=new AbortController();controller.abort();
    assert.deepEqual(await analyzeEngineeringDiagnosticsInWorker(audio,controller.signal),
      {status:"CANCELLED",reason:"ABORTED"});
    assert.equal(worker.terminated,1,"pre-aborted run did not create another worker");
    assert.equal(pcm.byteLength,4096*4);
  }finally{globalThis.Worker=OriginalWorker;}
});

test("Stage 2H-2B phase timing rejects invalid clocks and preserves timer evidence",async()=>{
  const harness=await readFile(new URL("./auralis-stage2g1-browser-harness.html",import.meta.url),"utf8");
  const start=harness.indexOf("function phaseInterval(");
  const end=harness.indexOf("async function runCase(",start);
  assert.ok(start>=0 && end>start);
  const interval=new Function("assert",harness.slice(start,end)+";return phaseInterval;")(
    (ok,message)=>assert.ok(ok,message));
  assert.deepEqual(interval(0,0),{startMs:0,endMs:0,durationMs:0});
  assert.deepEqual(interval(10.125,130.625),{startMs:10.125,endMs:130.625,durationMs:120.5});
  for(const [a,b] of [[undefined,1],[0,undefined],[NaN,1],[0,Infinity],[-1,1],[2,1]])
    assert.throws(()=>interval(a,b),/Invalid Stage 2H-2B phase interval/);
  // Guard wiring to actual observed phase boundaries, including reply-handler completion.
  for(const wiring of [
    "syntheticGeneration:phaseInterval(beforeGeneration, generationEndedAt)",
    "workerCreationAndTransfer:phaseInterval(started, probe.postEndedAt)",
    "workerWait:phaseInterval(probe.postEndedAt, probe.messageReceivedAt)",
    "responseHandler:phaseInterval(probe.messageReceivedAt, probe.messageHandlerEndedAt)",
    "evidenceValidation:phaseInterval(validationStartedAt, validationEndedAt)",
    "phaseInterval(validationEndedAt, performance.now())",
    'interpretation:"TEMPORAL_OVERLAP_ONLY_NOT_CAUSAL"',
    'clock:"MAIN_WINDOW_PERFORMANCE_NOW"',
    "expectedAtMs=lastTick+25",
    "...(allocation?{expectedAtMs,observedAtMs:now,",
  ])assert.ok(harness.includes(wiring),"Missing phase timing wiring: "+wiring);
  assert.ok(harness.includes("if (allocationProfilingMode) {\n        entry.phaseTiming"));
  // Execute the actual timer callback with a deterministic late tick.
  const memoryStart=harness.indexOf("async function runMemoryProfile");
  const timerStart=harness.indexOf("let lastTick=performance.now();",memoryStart);
  const timerEnd=harness.indexOf("results.memory.before=",timerStart);
  assert.ok(timerStart>memoryStart && timerEnd>timerStart);
  const runTimer=new Function("performance","setInterval","results","allocation","brief",
    "let beat; const currentContext='case:test',maxObserverEntries=100;"+
    harness.slice(timerStart,timerEnd));
  for(const allocation of [false,true]){
    let now=100,callback;
    const results={responsiveness:{maxTimerDriftMs:0,longDriftEntries:[]}};
    runTimer({now:()=>now},fn=>{callback=fn;return 1;},results,allocation,x=>x);
    now=245;callback();
    const entry=results.responsiveness.longDriftEntries[0];
    assert.equal(entry.driftMs,120);
    assert.equal(entry.contextIsNotCausalAttribution,true);
    assert.equal(entry.expectedAtMs,allocation?125:undefined);
    assert.equal(entry.observedAtMs,allocation?245:undefined);
    now=270;callback();
    assert.equal(results.responsiveness.longDriftEntries.length,1);
  }
});

test("Stage 2I-1 capacity mode stays opt-in, sequential, bounded and stop-on-first-failure",async()=>{
  const harness=await readFile(new URL("./auralis-stage2g1-browser-harness.html",import.meta.url),"utf8");
  assert.match(harness,/query\.get\("capacity"\) === "1"\)runCapacityProfile\(\)/);
  assert.match(harness,/Run Stage 2I-1 Worker input capacity profile/);
  for(const contract of [
    'mode:"OPT_IN_WORKER_INPUT_CAPACITY"',
    'caseMiB:[32,64,96,128]',
    'workerTimeoutMs:30000,stopOnFirstFailure:true',
    'noRetries:true,sequential:true,syntheticOnly:true',
    'peakBrowserMemory:"UNAVAILABLE"',
    'if(!allowedHost)fail("Stage 2I-1 is localhost-only")',
    'runCase(48000,2,seconds,normalCaseTimeoutMs,"NORMAL",capBytes)',
    'if(entry.status!=="AVAILABLE")',
    'result.status="FAIL"',
    'result.stopOnFirstFailure=true',
    'capacityButton.addEventListener("click", () => runCapacityProfile())',
  ])assert.ok(harness.includes(contract),"Missing Stage 2I-1 contract "+contract);
  assert.match(harness,/maxCasePcmBytes = 24 \* 1024 \* 1024/);
  assert.match(harness,/capBytes = 128 \* 1024 \* 1024/);
  for(const mib of [32,64,96,128]){
    const target=mib*1024*1024;
    const samples=Math.floor(target/8);
    assert.equal(samples*2*4,target);
    assert.ok(target<=128*1024*1024);
  }
});

test("Stage 2I-1 records bridge failure and no Worker without inventing Worker evidence",async()=>{
  const harness=await readFile(new URL("./auralis-stage2g1-browser-harness.html",import.meta.url),"utf8");
  const source=harness.slice(harness.indexOf("async function runCase("),harness.indexOf("async function runAbortCase()"));
  assert.ok(source.startsWith("async function runCase("));
  // Exercise the real harness function at a tiny synthetic size; the bridge is
  // replaced only to reproduce the observed no-Worker return deterministically.
  const vm=await import("node:vm");
  const context={performance,Float32Array,createdWorkers:[],capacityMode:true,
    memoryProfilingMode:false,allocationProfilingMode:false,capBytes:128*1024*1024,
    maxCasePcmBytes:24*1024*1024,normalCaseTimeoutMs:30000,
    currentPolicy:"NORMAL",workerConstructionError:null,
    syntheticAudio:(sr,channels,n)=>{const original=Array.from({length:channels},()=>new Float32Array(n));
      return {sampleRate:sr,numberOfChannels:channels,length:n,original,getChannelData:i=>original[i]};},
    sourceFingerprint:audio=>audio.original.map(ch=>ch.length),
    sourcePreserved:(audio,expected)=>assert.deepEqual(audio.original.map(ch=>ch.length),expected),
    brief:n=>Math.round(n*10)/10,
    analyzeEngineeringDiagnosticsInWorker:async()=>({status:"UNAVAILABLE",reason:"WORKER_SETUP_FAILED"}),
    assert:(condition,message)=>{if(!condition)throw Error(message);},
  };
  const runCase=vm.runInNewContext("("+source+")",context);
  const failed=await runCase(48000,2,.2,30000,"NORMAL",128*1024*1024);
  assert.equal(failed.status,"UNAVAILABLE");
  assert.equal(failed.reason,"WORKER_SETUP_FAILED");
  assert.equal(failed.workerCreated,null);
  assert.equal(failed.workerProbeRecorded,false);
  assert.equal(failed.originalAudioPreserved,true);
  assert.equal(failed.workerTerminations,undefined);
  assert.equal(context.createdWorkers.length,0);
  context.analyzeEngineeringDiagnosticsInWorker=async()=>({status:"AVAILABLE",evidence:{}});
  const unprobed=await runCase(48000,2,.2,30000,"NORMAL",128*1024*1024);
  assert.equal(unprobed.status,"UNAVAILABLE");
  assert.equal(unprobed.reason,"WORKER_NOT_INSTRUMENTED");
  assert.equal(unprobed.bridgeStatus,"AVAILABLE");
  assert.equal(unprobed.workerCreated,true);
  assert.match(harness,/result\.failedCase=\{\.\.\.entry,targetInputPcmMiB:mib\}/);
});

test("Stage 2I-1 installs the Worker probe on a fresh page and retains any failed case",async()=>{
  const harness=await readFile(new URL("./auralis-stage2g1-browser-harness.html",import.meta.url),"utf8");
  const source=harness.slice(harness.indexOf("async function runCapacityProfile()"),harness.indexOf("    // Stage 2I-2: compact"));
  assert.ok(source.startsWith("async function runCapacityProfile()"));
  const vm=await import("node:vm");
  const NativeWorker=class NativeWorker{};
  const InstrumentedWorker=class InstrumentedWorker extends NativeWorker{};
  const out={textContent:""};
  const buttons=Array.from({length:6},()=>({disabled:false}));
  let calls=0;
  const context={capacityMode:false,allowedHost:true,globalThis:{Worker:NativeWorker},
    NativeWorker,InstrumentedWorker,out,Float32Array,Date,JSON,
    runButton:buttons[0],profileButton:buttons[1],matchedButton:buttons[2],
    memoryButton:buttons[3],allocationButton:buttons[4],capacityButton:buttons[5],
    pilotButton:{disabled:false},pilotFile:{disabled:false},pilotStopped:false,pilotReports:[],
    normalCaseTimeoutMs:30000,capBytes:128*1024*1024,
    runCase:async()=>{calls++;assert.equal(context.globalThis.Worker,InstrumentedWorker);
      return {status:"UNAVAILABLE",reason:"WORKER_SETUP_FAILED",workerCreated:false};},
    fail:message=>{throw Error(message);},
    delay:async()=>{},
  };
  const runCapacityProfile=vm.runInNewContext("("+source+")",context);
  await runCapacityProfile();
  const report=JSON.parse(out.textContent);
  assert.equal(report.status,"FAIL");
  assert.equal(report.currentCase.mib,32);
  assert.equal(report.failedCase.reason,"WORKER_SETUP_FAILED");
  assert.equal(report.failedCase.targetInputPcmMiB,32);
  assert.equal(calls,1);
  assert.equal(context.globalThis.Worker,NativeWorker);
  assert.equal(context.capacityMode,false);
  assert.ok(buttons.every(button=>button.disabled===false));
  context.runCase=async()=>{calls++;assert.equal(context.globalThis.Worker,InstrumentedWorker);
    return {status:"AVAILABLE",workerTerminations:1,copyTransferOwnershipVerified:true,
      originalAudioPreserved:true,inputPcmBytes:32*1024*1024};};
  context.delay=async()=>{context.globalThis.Worker=NativeWorker;};
  await runCapacityProfile();
  const replaced=JSON.parse(out.textContent);
  assert.equal(replaced.status,"FAIL");
  assert.equal(replaced.completedCases,1);
  assert.equal(replaced.currentCase.mib,64);
  assert.equal(replaced.failedCase.reason,"WORKER_PROBE_REPLACED_BEFORE_CASE");
  assert.equal(calls,2,"second run stops before dispatching 64 MiB");
  assert.equal(context.globalThis.Worker,NativeWorker);
});


test("Stage 2I-2 local song pilot bounds decoded PCM and emits only compact diagnostic evidence",async()=>{
  const harness=await readFile(new URL("./auralis-stage2g1-browser-harness.html",import.meta.url),"utf8");
  assert.match(harness,/id="pilotFile" type="file"/);
  assert.match(harness,/pilotButton.addEventListener\("click",runLocalSongPilot\)/);
  assert.match(harness,/id="pilotStatus" role="status" aria-live="polite"/);
  assert.match(harness,/session-only metadata matching, not byte-level duplicate detection/);
  const start=harness.indexOf("function summarizePilotEvidence(");
  const end=harness.indexOf('pilotButton.addEventListener("click",runLocalSongPilot);',start);
  assert.ok(start>0&&end>start);
  const vm=await import("node:vm");
  const NativeWorker=class NativeWorker{};
  const InstrumentedWorker=class InstrumentedWorker extends NativeWorker{};
  const buttons=Array.from({length:7},()=>({disabled:false}));
  const input={disabled:false,value:"chosen",files:[{name:"local.mp3",size:100,lastModified:1000}]};
  const out={textContent:""};
  const pilotStatus={textContent:""};
  const channels=[new Float32Array(8192),new Float32Array(8192)];
  const audio={length:8192,numberOfChannels:2,sampleRate:48000,duration:8192/48000,
    getChannelData:i=>channels[i]};
  const evidence={scoringImpact:"NONE",sourceProvenance:{sampleRate:48000,channelCount:2,inputSampleCount:8192},
    bands:[{frameEvidence:[{rawPcm:"MUST_NOT_APPEAR"}]}]};
  const spectralProfile={schemaVersion:"stage2j1-spectral-profile-v1",scoringImpact:"NONE",
    method:"stage2a-hann-fft-power-v1",units:"mean-square-full-scale-pcm",
    sampleRate:48000,channelCount:2,fftSize:4096,hopSize:2048,frames:3,
    representedSampleCount:8192,omittedTrailingSampleCount:0,zeroPaddedSampleCount:0,
    bandEdgesHz:[20,60,250,500,2000,6000,11000,20000],
    channelBandPower:[[1,2,3,4,5,6,7],[1,2,3,4,5,6,7]],
    rawFrameEvidence:"MUST_NOT_APPEAR"};
  const referenceMeters={schemaVersion:"stage2k-meter-summary-v1",scoringImpact:"NONE",
    method:"stage1a-reference-v1",sampleRate:48000,channelCount:2,sampleCount:8192,
    lraAvailability:"TOO_SHORT",truePeakAccuracyStatus:"ANNEX2_48KHZ_REFERENCE_NOT_CERTIFIED",
    measurements:{samplePeakDbfs:-3,truePeakDbtp4x:-2.5,rmsDbfs:-12,midRmsDbfs:-13,
      crestFactorDb:9,midCrestFactorDb:10,integratedLufs:null,loudnessRangeLu:null},
    rawPcm:"MUST_NOT_APPEAR"};
  let decoded=0,workerCalls=0,preserved=0;
  const probes=[];
  const context={performance,Date,JSON,Float32Array,NativeWorker,InstrumentedWorker,
    globalThis:{Worker:NativeWorker},pilotRunning:false,pilotStopped:false,pilotReports:[],
    pilotCompletedFiles:new Set(),pilotStatus,
    pilotIdentityMode:{checked:false,disabled:false},pilotSessionIdentityMode:null,
    frozenIdentityFiles:[],
    pilotReference:{value:"",replaceChildren(){},add(){}},pilotComparison:{textContent:""},
    Option:class Option{},
    pilotFile:input,pilotButton:buttons[0],runButton:buttons[1],profileButton:buttons[2],
    matchedButton:buttons[3],memoryButton:buttons[4],allocationButton:buttons[5],
    capacityButton:buttons[6],out,allowedHost:true,document:{visibilityState:"visible"},
    capBytes:128*1024*1024,createdWorkers:probes,currentPolicy:"NORMAL",
    workerConstructionError:null,
    assert:(ok,message)=>{if(!ok)throw Error(message);},
    fail:message=>{throw Error(message);},
    brief:n=>Math.round(n*100)/100,
    decodeAudioFile:async()=>{decoded++;return audio;},
    sourceFingerprint:()=>[],
    sourcePreserved:()=>{preserved++;},
    analyzeEngineeringDiagnosticsInWorker:async(...args)=>{
      workerCalls++;
      assert.equal(args[2],128*1024*1024);
      assert.equal(args[3],30000);
      assert.equal(args[4],true,"only the local pilot opts into Stage 2K meters");
      assert.equal(context.globalThis.Worker,InstrumentedWorker);
      probes.push({moduleWorker:true,transfers:[{byteLengthsBefore:[32768,32768],
        byteLengthsAfter:[0,0]}],terminateCount:1});
      return {status:"AVAILABLE",evidence,spectralProfile,referenceMeters};
    },
    interpretStage2d1EngineeringEvidence:()=>({scoringImpact:"NONE",
      conditions:[{bandHz:[20,60],frameCount:3,sourcePower:[1,1],
        riseEvents:{numerator:1,denominator:2},evidenceStrength:{},
        negativeStereoCorrelation:{},monoAttenuation:{},completeCancellation:{}}]}),
    interpretStage2d3CrossMeasurementEvidence:()=>({scoringImpact:"NONE",
      bands:[{temporalCoincidence:{status:"AVAILABLE"},measurementFamilies:{}}]}),
  };
  const source=harness.slice(start,end);
  const functions=vm.runInNewContext("(function(){"+source+
    "; return {runLocalSongPilot,summarizePilotEvidence};})()",context);
  input.files=[{name:"too-large.mp3",size:24*1024*1024+1}];
  await functions.runLocalSongPilot();
  let report=JSON.parse(out.textContent);
  assert.equal(report.status,"FAIL");
  assert.equal(decoded,0);assert.equal(workerCalls,0);
  assert.equal(context.globalThis.Worker,NativeWorker);
  assert.equal(context.pilotStopped,true);
  assert.match(pilotStatus.textContent,/FAIL — STOPPED — 0\/4 completed/);
  assert.match(pilotStatus.textContent,/Controls are disabled; no retries/);
  const firstFailure=out.textContent;
  await functions.runLocalSongPilot();
  assert.equal(out.textContent,firstFailure);
  assert.equal(decoded,0,"first failure cannot be retried");
  context.pilotStopped=false;
  input.files=[{name:"decoded-too-large.mp3",size:100}];
  context.decodeAudioFile=async()=>{decoded++;return {...audio,length:20*1024*1024};};
  await functions.runLocalSongPilot();
  report=JSON.parse(out.textContent);
  assert.equal(report.status,"FAIL");
  assert.match(report.error,/Decoded PCM unsupported or exceeds 128 MiB/);
  assert.equal(workerCalls,0,"decoded over-cap input never starts a Worker");
  context.pilotStopped=false;
  context.decodeAudioFile=async()=>{decoded++;return audio;};
  input.files=[{name:"local.mp3",size:100,lastModified:1000}];
  await functions.runLocalSongPilot();
  report=JSON.parse(out.textContent);
  assert.equal(report.status,"PASS");
  assert.equal(report.completedFiles,1);
  assert.equal(report.results[0].summary.scoringImpact,"NONE");
  assert.equal(report.results[0].summary.spectralProfile.bands.length,7);
  assert.deepEqual(Array.from(report.results[0].summary.spectralProfile.bands[6].bandHz),[11000,20000]);
  assert.equal(report.results[0].summary.spectralProfile.bands[6].status,"AVAILABLE");
  assert.equal(report.results[0].summary.referenceMeters.measurements.crestFactorDb,9);
  assert.equal(report.results[0].summary.referenceMeters.lraAvailability,"TOO_SHORT");
  assert.throws(()=>functions.summarizePilotEvidence(evidence,spectralProfile,
    {...referenceMeters,sampleCount:8193}),/validated diagnostic spectral and meter evidence/);
  assert.throws(()=>functions.summarizePilotEvidence(evidence,spectralProfile,undefined),
    /validated diagnostic spectral and meter evidence/);
  const lowRateProfile={...spectralProfile,sampleRate:8000,
    channelBandPower:[[1,2,3,4,0,0,0],[1,2,3,4,0,0,0]]};
  const lowRateSummary=functions.summarizePilotEvidence(evidence,lowRateProfile,referenceMeters);
  assert.equal(lowRateSummary.spectralProfile.bands[5].status,"UNAVAILABLE");
  assert.equal(lowRateSummary.spectralProfile.bands[4].status,"PARTIAL");
  assert.equal(report.results[0].workerTerminations,1);
  assert.equal(report.results[0].copyTransferOwnershipVerified,true);
  assert.equal(preserved,1);
  assert.equal(workerCalls,1);
  assert.equal(context.globalThis.Worker,NativeWorker);
  assert.equal(context.pilotReports.length,1);
  assert.ok(!out.textContent.includes("MUST_NOT_APPEAR"));
  assert.ok(!out.textContent.includes("frameEvidence"));
  assert.ok(buttons.every(button=>button.disabled===false));
  assert.equal(input.disabled,false);
  assert.match(pilotStatus.textContent,/PASS — 1\/4 completed/);
  assert.match(pilotStatus.textContent,/Latest completed file: local.mp3 — PASS/);

  // Stage 2L-1: recreated File objects with the same metadata must not use
  // another slot, decode, Worker, or erase the earlier successful report.
  const firstSuccess=out.textContent,beforeDuplicate=decoded;
  input.files=[{name:"local.mp3",size:100,lastModified:1000}];
  await functions.runLocalSongPilot();
  assert.match(pilotStatus.textContent,/DUPLICATE BLOCKED — 1\/4 completed/);
  assert.equal(out.textContent,firstSuccess);
  assert.equal(decoded,beforeDuplicate);assert.equal(workerCalls,1);
  assert.equal(context.pilotReports.length,1);
  assert.equal(context.pilotStopped,false);
  assert.equal(input.disabled,false);assert.equal(buttons[0].disabled,false);
  input.files=[];
  await functions.runLocalSongPilot();
  assert.equal(out.textContent,firstSuccess,"empty selection preserves the result history");

  // A changed lastModified is intentionally a different selection. Hold the
  // decode open to check current/latest labels, sequential gating and no retries.
  let releaseDecode;
  context.decodeAudioFile=()=>{decoded++;return new Promise(resolve=>{releaseDecode=resolve;});};
  input.files=[{name:"local.mp3",size:100,lastModified:1001}];
  const second=functions.runLocalSongPilot();
  assert.match(pilotStatus.textContent,/RUNNING — 1\/4 completed/);
  assert.match(pilotStatus.textContent,/Current file: local.mp3/);
  assert.ok(buttons.every(button=>button.disabled));assert.equal(input.disabled,true);
  const whileRunning=decoded;
  await functions.runLocalSongPilot();
  assert.equal(decoded,whileRunning,"an in-flight click cannot start another decode");
  assert.equal(workerCalls,1);
  releaseDecode(audio);await second;
  assert.equal(context.pilotReports.length,2);assert.equal(workerCalls,2);

  context.decodeAudioFile=async()=>{decoded++;return audio;};
  const thirdName="next <script>.mp3";
  input.files=[{name:thirdName,size:100,lastModified:1001}];
  await functions.runLocalSongPilot();
  assert.match(pilotStatus.textContent,/PASS — 3\/4 completed/);
  assert.ok(pilotStatus.textContent.includes(`Latest completed file: ${thirdName} — PASS`));
  assert.doesNotMatch(source,/innerHTML/,"file names must be rendered as text");
  // Only size differs from the third selection. The guard compares all three
  // metadata fields; it makes no claim to identify renamed or modified copies.
  input.files=[{name:thirdName,size:101,lastModified:1001}];
  await functions.runLocalSongPilot();
  report=JSON.parse(out.textContent);
  assert.equal(report.status,"PASS");assert.equal(report.completedFiles,4);
  assert.deepEqual(report.results.map(r=>r.name),["local.mp3","local.mp3",thirdName,thirdName]);
  assert.match(pilotStatus.textContent,/COMPLETE — 4\/4 completed/);
  assert.match(pilotStatus.textContent,/Four-file limit reached/);
  assert.equal(input.disabled,true);assert.equal(buttons[0].disabled,true);
  assert.ok(buttons.slice(1).every(button=>!button.disabled),"synthetic modes stay available");
  const beforeLimit=decoded,completeResult=out.textContent;
  input.files=[{name:"fifth.mp3",size:100,lastModified:1001}];
  await functions.runLocalSongPilot();
  assert.equal(decoded,beforeLimit);assert.equal(workerCalls,4);
  assert.equal(out.textContent,completeResult);
  assert.ok(!out.textContent.includes("MUST_NOT_APPEAR"));

  // Fresh simulated session: retain a completed result when the next Worker
  // fails, and keep both failure lockout and its explanation on subsequent clicks.
  context.pilotReports.length=0;context.pilotCompletedFiles.clear();
  buttons[0].disabled=input.disabled=false;
  input.files=[{name:"first.mp3",size:100,lastModified:1000}];
  await functions.runLocalSongPilot();
  context.analyzeEngineeringDiagnosticsInWorker=async()=>{workerCalls++;return {status:"UNAVAILABLE",reason:"WORKER_TIMEOUT"};};
  input.files=[{name:"failed.mp3",size:100,lastModified:1000}];
  await functions.runLocalSongPilot();
  report=JSON.parse(out.textContent);
  assert.equal(report.status,"FAIL");assert.equal(report.completedFiles,1);
  assert.equal(report.results[0].name,"first.mp3");
  assert.equal(report.failedCase.reason,"WORKER_TIMEOUT");
  assert.match(pilotStatus.textContent,/Current file: failed.mp3/);
  assert.match(pilotStatus.textContent,/Latest completed file: first.mp3 — PASS/);
  assert.match(pilotStatus.textContent,/FAIL — STOPPED — 1\/4 completed/);
  assert.equal(context.pilotCompletedFiles.size,1,"failure is not recorded as completion");
  assert.equal(input.disabled,true);assert.equal(buttons[0].disabled,true);
  const stoppedResult=out.textContent,stoppedDecodes=decoded,stoppedWorkers=workerCalls;
  await functions.runLocalSongPilot();
  assert.equal(out.textContent,stoppedResult);
  assert.equal(decoded,stoppedDecodes);assert.equal(workerCalls,stoppedWorkers);
  assert.match(pilotStatus.textContent,/Stopped after the first failure. No retries/);
});


test("Stage 2N-1 completed-summary comparisons preserve gain controls and fail closed",async()=>{
  const harness=await readFile(new URL("./auralis-stage2g1-browser-harness.html",import.meta.url),"utf8");
  const vm=await import("node:vm");
  const source=harness.slice(harness.indexOf("function summarizePilotEvidence("),harness.indexOf("function showPilotStatus("));
  const referenceSelect={value:"",disabled:true,options:[],replaceChildren(x){this.options=[x];},add(x){this.options.push(x);}};
  const output={textContent:""},reports=[];
  const context={interpretStage2d1EngineeringEvidence,interpretStage2d3CrossMeasurementEvidence,
    assert:(ok,message)=>assert.ok(ok,message),pilotReference:referenceSelect,pilotComparison:output,pilotReports:reports,
    Option:class Option{constructor(text,value){this.text=text;this.value=value;}}};
  const api=vm.runInNewContext("(function(){"+source+";return {summarizePilotEvidence,comparePilotSummaries,renderPilotComparisons};})()",context);
  // No decoder, audio, Worker, fetch, timer or run function exists in this context.
  const summary=(sampleRate,gain=1,upperGain=1,length=sampleRate)=>{
    const frequencies=[40,120,300,1000,3000,8000,15000];
    const pcm=Float32Array.from({length},(_,i)=>gain*frequencies.reduce((v,hz,k)=>v+
      .02*(k>=4?upperGain:1)*Math.sin(2*Math.PI*hz*i/sampleRate),0));
    const result=runStage2c2aBrowserDiagnostics({sampleRate,numberOfChannels:1,getChannelData:()=>pcm},true,true);
    assert.equal(result.status,"AVAILABLE");
    return api.summarizePilotEvidence(result.evidence,result.spectralProfile,result.referenceMeters);
  };
  for(const rate of [44100,48000]){
    const reference=summary(rate),gain=summary(rate,.5),upper=summary(rate,1,.5);
    const before=JSON.stringify([reference,gain,upper]);
    const uniform=api.comparePilotSummaries(reference,gain),selective=api.comparePilotSummaries(reference,upper);
    assert.equal(uniform.status,"AVAILABLE");assert.equal(uniform.scoringImpact,"NONE");
    assert.equal(uniform.sourceIdentity,"UNVERIFIED");
    uniform.spectralBands.forEach(b=>{
      assert.ok(Math.abs(b.absolute.value+6.0206)<.02);
      assert.ok(Math.abs(b.relativeTo60_250Hz.value)<.02);
    });
    selective.spectralBands.forEach((b,i)=>assert.ok(Math.abs(b.relativeTo60_250Hz.value-(i>=4?-6.0206:0))<.03));
    assert.ok(Math.abs(uniform.meters.rmsDbfs.delta+6.0206)<.01);
    assert.ok(Math.abs(uniform.meters.crestFactorDb.delta)<.01);
    assert.equal(uniform.meters.loudnessRangeLu.status,"UNAVAILABLE");
    assert.equal(uniform.meterAvailability.reference,"TOO_SHORT");
    assert.equal(uniform.truePeakAccuracy.reference,reference.referenceMeters.truePeakAccuracyStatus);
    // Frozen Stage 2M counterexample readings must remain descriptive deltas,
    // including lower LRA with higher crest, gain-sensitive LRA, and lower peaks
    // in a known clipped/attenuated signal. No inferred processing verdict.
    for(const [rValues,cValues] of [
      [{loudnessRangeLu:10,crestFactorDb:5.607},{loudnessRangeLu:.083,crestFactorDb:30.966}],
      [{loudnessRangeLu:1.331,crestFactorDb:5.977},{loudnessRangeLu:20,crestFactorDb:5.977}],
      [{samplePeakDbfs:.828},{samplePeakDbfs:-13.979}],
    ]){
      const r=structuredClone(reference),c=structuredClone(reference);
      for(const [s,values] of [[r,rValues],[c,cValues]]){
        Object.assign(s.referenceMeters.measurements,values);
        if(values.loudnessRangeLu!==undefined)s.referenceMeters.lraAvailability="AVAILABLE";
      }
      const compared=api.comparePilotSummaries(r,c);
      for(const key of Object.keys(rValues))assert.equal(compared.meters[key].delta,cValues[key]-rValues[key]);
      assert.equal(compared.scoringImpact,"NONE");
      assert.match(compared.interpretation,/No clipping, compression, audibility or quality verdict/);
    }
    const reverse=api.comparePilotSummaries(gain,reference);
    assert.ok(Math.abs(reverse.spectralBands[0].absolute.value-6.0206)<.02);
    assert.equal(JSON.stringify([reference,gain,upper]),before);
    for(const mutate of [s=>delete s.sourceProvenance,s=>s.scoringImpact="SCORE",s=>s.schemaVersion="v99",
      s=>s.spectralProfile.method="unknown",s=>s.sourceProvenance.methods=[],s=>s.spectralProfile.frames++,
      s=>s.spectralProfile.bands.pop(),s=>s.spectralProfile.bands[0].channelPower=[NaN],
      s=>s.spectralProfile.bands[0].channelPower=[-1],s=>s.spectralProfile.bands[0].status="PARTIAL",
      s=>delete s.referenceMeters.measurements.rmsDbfs,s=>s.referenceMeters.measurements.rmsDbfs=Infinity,
      s=>s.referenceMeters.sampleCount++,s=>s.referenceMeters.lraAvailability="AVAILABLE",
      s=>s.referenceMeters.truePeakAccuracyStatus="CERTIFIED"]){
      const bad=structuredClone(gain);mutate(bad);
      assert.equal(api.comparePilotSummaries(reference,bad).status,"UNAVAILABLE");
    }
    const floor=structuredClone(gain);floor.spectralProfile.bands[1].channelPower=[1e-12];
    const low=api.comparePilotSummaries(reference,floor);
    assert.equal(low.status,"AVAILABLE");assert.equal(low.spectralBands[0].absolute.status,"AVAILABLE");
    assert.ok(low.spectralBands.every(b=>b.relativeTo60_250Hz.status==="UNAVAILABLE"));
    floor.spectralProfile.bands[0].channelPower=[0];
    assert.equal(api.comparePilotSummaries(reference,floor).spectralBands[0].absolute.status,"UNAVAILABLE");
    assert.equal(api.comparePilotSummaries(reference,summary(rate,1,1,rate+2048)).status,"UNAVAILABLE");
    reports.splice(0,reports.length,{name:"<b>reference</b>",summary:reference},{name:"candidate",summary:gain});
    api.renderPilotComparisons();assert.equal(referenceSelect.value,"");
    assert.match(output.textContent,/Choose a reference/);
    referenceSelect.value="0";api.renderPilotComparisons();
    assert.equal(JSON.parse(output.textContent).comparisons[0].candidate.run,2);
    referenceSelect.value="1";api.renderPilotComparisons();
    assert.equal(JSON.parse(output.textContent).comparisons[0].candidate.run,1);
    assert.equal(reports.length,2);assert.equal(JSON.stringify([reference,gain,upper]),before);
    referenceSelect.value="999";api.renderPilotComparisons();assert.match(output.textContent,/Choose a reference/);
    referenceSelect.value="";
  }
  // Stage 2Q-2: preserve source-rate facts in the display envelope only.
  // Numeric comparison and compact summaries remain byte-for-byte unchanged.
  const base=summary(48000),alt=summary(48000,.5);
  const beforeLineage=JSON.stringify([base,alt]);
  const verified=(hz)=>({status:"VERIFIED_HEADER",sourceRateHz:hz,
    decodedRateHz:48000,workerRateHz:48000});
  reports.splice(0,reports.length,
    {name:"44.1 source",summary:base,sampleRateLineage:verified(44100)},
    {name:"48 source",summary:alt,sampleRateLineage:verified(48000)});
  referenceSelect.value="0";api.renderPilotComparisons();
  let rendered=JSON.parse(output.textContent);
  assert.equal(rendered.reference.sampleRateLineage.sourceRateHz,44100);
  assert.equal(rendered.comparisons[0].sampleRateLineage.sourceRateHz,48000);
  assert.equal(rendered.comparisons[0].measurementLineage.sourceRateRelationship,"DIFFERENT");
  assert.match(rendered.comparisons[0].measurementLineage.caution,/resampling/);
  assert.match(rendered.comparisons[0].measurementLineage.caution,/Sample-peak deltas are decoded-PCM/);
  assert.equal(rendered.comparisons[0].sourceIdentity,"UNVERIFIED");
  assert.equal(rendered.comparisons[0].status,"AVAILABLE");
  assert.equal(rendered.comparisons[0].meters.samplePeakDbfs.delta,
    api.comparePilotSummaries(base,alt).meters.samplePeakDbfs.delta);
  assert.equal(JSON.stringify([base,alt]),beforeLineage);
  reports[1].sampleRateLineage=verified(44100);
  api.renderPilotComparisons();
  rendered=JSON.parse(output.textContent);
  assert.equal(rendered.comparisons[0].measurementLineage.sourceRateRelationship,"SAME_REPORTED_RATE");
  assert.match(rendered.comparisons[0].measurementLineage.caution,/does not establish identical/);
  reports[1].sampleRateLineage={status:"UNKNOWN",sourceRateHz:null,
    decodedRateHz:48000,workerRateHz:48000};
  api.renderPilotComparisons();
  rendered=JSON.parse(output.textContent);
  assert.equal(rendered.comparisons[0].measurementLineage.sourceRateRelationship,"UNKNOWN");
  assert.match(rendered.comparisons[0].measurementLineage.caution,/unknown or unverified/);
  reports[1].sampleRateLineage={status:"VERIFIED_HEADER",sourceRateHz:NaN,
    decodedRateHz:48000,workerRateHz:48000};
  api.renderPilotComparisons();
  rendered=JSON.parse(output.textContent);
  assert.equal(rendered.comparisons[0].sampleRateLineage.sourceRateStatus,"UNKNOWN");
  assert.equal(rendered.comparisons[0].sampleRateLineage.sourceRateHz,null);
  delete reports[1].sampleRateLineage; // legacy reports are still readable
  api.renderPilotComparisons();
  rendered=JSON.parse(output.textContent);
  assert.equal(rendered.comparisons[0].measurementLineage.sourceRateRelationship,"UNKNOWN");
  assert.equal(rendered.comparisons[0].sampleRateLineage.workerRateHz,null);
  assert.equal(rendered.comparisons[0].status,"AVAILABLE");
  assert.equal(rendered.comparisons[0].sourceIdentity,"UNVERIFIED");
  assert.equal(JSON.stringify([base,alt]),beforeLineage);
  reports.splice(0,reports.length);
  referenceSelect.value="";
  assert.equal(api.comparePilotSummaries(summary(44100),summary(48000)).status,"UNAVAILABLE");
  const lowRate=summary(16000),partial=api.comparePilotSummaries(lowRate,lowRate);
  assert.equal(partial.status,"AVAILABLE");
  assert.equal(partial.spectralBands[5].absolute.status,"UNAVAILABLE");
  assert.equal(partial.spectralBands[6].absolute.status,"UNAVAILABLE");
  assert.match(harness,/pilotReference.addEventListener\("change",renderPilotComparisons\)/);
  assert.doesNotMatch(source,/decodeAudioFile|new Worker|analyzeEngineeringDiagnosticsInWorker|fetch\(/);
});


test("Stage 2R-2C rejects contradictory displayed rate lineage while preserving compact-summary comparison",async()=>{
  const harness=await readFile(new URL("./auralis-stage2g1-browser-harness.html",import.meta.url),"utf8");
  const {runInNewContext}=await import("node:vm");
  const source=harness.slice(harness.indexOf("function comparePilotSummaries("),
    harness.indexOf("function showPilotStatus("));
  assert.ok(source.startsWith("function comparePilotSummaries("));
  const select={value:"0",disabled:false,replaceChildren(){},add(){}};
  const output={textContent:""},reports=[];
  const context={pilotReference:select,pilotComparison:output,pilotReports:reports,
    Option:class Option{constructor(text,value){this.text=text;this.value=value;}}};
  const api=runInNewContext("(function(){"+source+
    ";return {comparePilotSummaries,renderPilotComparisons};})()",context);
  // Static fabricated compact summaries: no synthetic PCM generation, decoding,
  // Worker, browser, network, paid service, or running song analysis.
  const edges=[20,60,250,500,2000,6000,11000,20000];
  const makeSummary=()=>({
    schemaVersion:"stage2i2-local-song-summary-v1",scoringImpact:"NONE",
    sourceProvenance:{methods:["stage2a-hann-fft-power-v1","stage2b1-low-frame-power-v1",
      "stage2b2-band-stereo-v1"],sampleRate:48000,channelCount:2,fftSize:4096,
      hopSize:2048,window:"periodic-hann",
      spectralNormalization:"one-sided-parseval-sum-window-squared",
      numericBandPowerFloor:1e-12,cancellationRelativePowerTolerance:1e-12,
      inputSampleCount:8192,representedSampleCount:8192,
      omittedTrailingSampleCount:0,zeroPaddedSampleCount:0},
    spectralProfile:{schemaVersion:"stage2j1-spectral-profile-v1",
      method:"stage2a-hann-fft-power-v1",units:"mean-square-full-scale-pcm",
      sampleRate:48000,channelCount:2,fftSize:4096,hopSize:2048,frames:3,
      representedSampleCount:8192,omittedTrailingSampleCount:0,zeroPaddedSampleCount:0,
      bands:edges.slice(0,-1).map((lo,i)=>({bandHz:[lo,edges[i+1]],
        status:"AVAILABLE",channelPower:[0.01,0.02]}))},
    referenceMeters:{schemaVersion:"stage2k-meter-summary-v1",
      method:"stage1a-reference-v1",sampleRate:48000,channelCount:2,
      sampleCount:8192,lraAvailability:"TOO_SHORT",
      truePeakAccuracyStatus:"ANNEX2_48KHZ_REFERENCE_NOT_CERTIFIED",
      measurements:{samplePeakDbfs:-3,truePeakDbtp4x:-2,rmsDbfs:-12,
        midRmsDbfs:-13,crestFactorDb:9,midCrestFactorDb:10,
        integratedLufs:null,loudnessRangeLu:null}}});
  const baseline=makeSummary(),candidate=makeSummary();
  const rate=(source,decoded=48000,worker=48000)=>({
    status:"VERIFIED_HEADER",sourceRateHz:source,decodedRateHz:decoded,workerRateHz:worker});
  const render=(r,c)=>{
    reports.splice(0,reports.length,r,c);
    select.value="0";api.renderPilotComparisons();
    return JSON.parse(output.textContent).comparisons[0];
  };
  const r={name:"fabricated reference",summary:baseline,sampleRateLineage:rate(44100)};
  const c={name:"fabricated candidate",summary:candidate,sampleRateLineage:rate(48000)};
  const before=JSON.stringify([baseline,candidate]);
  const clean=render(r,c);
  assert.equal(clean.status,"AVAILABLE");
  assert.equal(clean.scoringImpact,"NONE");
  assert.equal(clean.sourceIdentity,"UNVERIFIED");
  assert.equal(clean.measurementLineage.sourceRateRelationship,"DIFFERENT");
  assert.equal(clean.sampleRateLineage.lineageIntegrity,"VERIFIED_DECODED_PCM");
  assert.equal(clean.sampleRateLineage.summaryPcmRateHz,48000);
  assert.match(clean.measurementLineage.caution,/resampling/);
  assert.match(clean.measurementLineage.caution,/Sample-peak deltas are decoded-PCM/);
  assert.equal(clean.meters.loudnessRangeLu.status,"UNAVAILABLE");
  assert.equal(clean.truePeakAccuracy.reference,"ANNEX2_48KHZ_REFERENCE_NOT_CERTIFIED");
  assert.equal(clean.truePeakAccuracy.candidate,"ANNEX2_48KHZ_REFERENCE_NOT_CERTIFIED");
  assert.equal(clean.meters.truePeakDbtp4x.status,"AVAILABLE");
  assert.equal(clean.meters.truePeakDbtp4x.delta,0);
  assert.doesNotMatch(clean.interpretation,/certified compliance/i);
  assert.match(clean.measurementLineage.caution,/True-peak estimates are NOT CERTIFIED/);

  // Stage 2R-2B documented these defects as currently accepted behavior.
  // Stage 2R-2C now requires fail-closed presentation semantics without
  // changing underlying numeric comparison eligibility or arithmetic.
  c.sampleRateLineage=rate(48000,44100,48000);
  const badDecoded=render(r,c);
  assert.equal(badDecoded.status,"AVAILABLE");
  assert.equal(badDecoded.sampleRateLineage.decodedRateHz,null);
  assert.equal(badDecoded.sampleRateLineage.workerRateHz,null);
  assert.equal(badDecoded.sampleRateLineage.lineageIntegrity,"UNVERIFIED");
  assert.equal(badDecoded.sampleRateLineage.lineageReason,"DECODED_RATE_CONTRADICTS_SUMMARY");
  assert.match(badDecoded.measurementLineage.caution,/lineage UNVERIFIED/);
  assert.equal(candidate.sourceProvenance.sampleRate,48000);
  assert.equal(badDecoded.measurementLineage.sourceRateRelationship,"UNKNOWN");
  assert.equal(badDecoded.scoringImpact,"NONE");
  assert.equal(badDecoded.sourceIdentity,"UNVERIFIED");
  assert.equal(badDecoded.meters.samplePeakDbfs.delta,clean.meters.samplePeakDbfs.delta);

  c.sampleRateLineage=rate(48000,48000,44100);
  const badWorker=render(r,c);
  assert.equal(badWorker.status,"AVAILABLE");
  assert.equal(badWorker.sampleRateLineage.workerRateHz,null);
  assert.equal(badWorker.sampleRateLineage.decodedRateHz,null);
  assert.equal(badWorker.sampleRateLineage.lineageReason,"WORKER_RATE_CONTRADICTS_SUMMARY");
  assert.equal(badWorker.sampleRateLineage.lineageIntegrity,"UNVERIFIED");
  assert.equal(badWorker.measurementLineage.sourceRateRelationship,"UNKNOWN");

  // Even two mutually matching fabricated rates must not override the summary.
  c.sampleRateLineage=rate(48000,96000,96000);
  const badBoth=render(r,c);
  assert.equal(badBoth.status,"AVAILABLE");
  assert.equal(badBoth.sampleRateLineage.decodedRateHz,null);
  assert.equal(badBoth.sampleRateLineage.workerRateHz,null);
  assert.equal(badBoth.sampleRateLineage.summaryPcmRateHz,48000);
  assert.equal(badBoth.sampleRateLineage.lineageIntegrity,"UNVERIFIED");
  assert.equal(badBoth.sampleRateLineage.lineageReason,"DECODED_RATE_CONTRADICTS_SUMMARY");
  assert.equal(badBoth.measurementLineage.sourceRateRelationship,"UNKNOWN");
  assert.equal(candidate.sourceProvenance.sampleRate,48000);

  delete c.sampleRateLineage;
  const missing=render(r,c);
  assert.equal(missing.status,"AVAILABLE");
  assert.equal(missing.sampleRateLineage.sourceRateStatus,"UNKNOWN");
  assert.equal(missing.sampleRateLineage.lineageIntegrity,"UNVERIFIED");
  assert.equal(missing.sampleRateLineage.lineageReason,"MISSING_RATE_LINEAGE");
  assert.equal(missing.measurementLineage.sourceRateRelationship,"UNKNOWN");
  assert.match(missing.measurementLineage.caution,/lineage UNVERIFIED/);

  // Different compact summary rates remain incompatible irrespective of
  // seemingly matching display metadata.
  const inconsistent=makeSummary();
  inconsistent.sourceProvenance.sampleRate=44100;
  const rejected=render(r,{name:"mismatch",summary:inconsistent,
    sampleRateLineage:rate(44100,48000,48000)});
  assert.equal(rejected.status,"UNAVAILABLE");
  assert.equal(rejected.reason,"MALFORMED_OR_UNSUPPORTED_SUMMARY");
  assert.equal(rejected.scoringImpact,"NONE");
  assert.equal(rejected.sourceIdentity,"UNVERIFIED");
  assert.equal(rejected.measurementLineage.sourceRateRelationship,"UNKNOWN");
  assert.equal(rejected.sampleRateLineage.lineageIntegrity,"UNVERIFIED");
  assert.equal(rejected.sampleRateLineage.lineageReason,"UNVERIFIED_COMPACT_SUMMARY_RATE");
  assert.match(rejected.measurementLineage.caution,/Numeric comparison UNAVAILABLE/);

  const certified=makeSummary();
  certified.referenceMeters.truePeakAccuracyStatus="CERTIFIED";
  const badCertified=render(r,{name:"fake certified",summary:certified,
    sampleRateLineage:rate(44100)});
  assert.equal(badCertified.status,"UNAVAILABLE");
  assert.equal(badCertified.reason,"MALFORMED_OR_UNSUPPORTED_SUMMARY");
  assert.equal(badCertified.scoringImpact,"NONE");
  const score=makeSummary();score.scoringImpact="SCORE";
  const badScore=render(r,{name:"fake scoring",summary:score,sampleRateLineage:rate(44100)});
  assert.equal(badScore.status,"UNAVAILABLE");
  assert.equal(badScore.scoringImpact,"NONE");
  const malformed=render(r,{name:"bad rate type",summary:candidate,
    sampleRateLineage:{status:"VERIFIED_HEADER",sourceRateHz:48000,
      decodedRateHz:"48000",workerRateHz:48000}});
  assert.equal(malformed.status,"AVAILABLE");
  assert.equal(malformed.sampleRateLineage.lineageIntegrity,"UNVERIFIED");
  assert.equal(malformed.sampleRateLineage.lineageReason,"MISSING_OR_MALFORMED_DECODED_WORKER_RATE");
  assert.equal(malformed.measurementLineage.sourceRateRelationship,"UNKNOWN");
  const absentWorker=render(r,{name:"missing Worker rate",summary:candidate,
    sampleRateLineage:{status:"UNKNOWN",sourceRateHz:null,decodedRateHz:48000}});
  assert.equal(absentWorker.status,"AVAILABLE");
  assert.equal(absentWorker.sampleRateLineage.lineageIntegrity,"UNVERIFIED");
  assert.equal(absentWorker.sampleRateLineage.workerRateHz,null);
  assert.equal(absentWorker.measurementLineage.sourceRateRelationship,"UNKNOWN");
  assert.equal(JSON.stringify([baseline,candidate]),before);
  assert.doesNotMatch(source,/decodeAudioFile|new Worker|analyzeEngineeringDiagnosticsInWorker|fetch\(/);
  console.log("AURALIS_STAGE2R2C_BOUNDARY "+JSON.stringify({
    ordinary:clean.status,missingSource:missing.measurementLineage.sourceRateRelationship,
    contradictionDecoded:badDecoded.sampleRateLineage.lineageReason,
    contradictionWorker:badWorker.sampleRateLineage.lineageReason,
    contradictionBoth:badBoth.sampleRateLineage.lineageIntegrity,
    malformed:malformed.sampleRateLineage.lineageReason,
    invalidSummary:rejected.reason,fakeCertification:badCertified.reason,
    scoringImpact:badScore.scoringImpact,
    observedProtection:"CONTRADICTORY_RATE_LINEAGE_UNVERIFIED"}));
});


import { auralisSourceHeaderRate, captureAuralisEncodedSourceIdentity } from "../src/lib/liveAudioAnalyzer.ts";
import { createHash } from "node:crypto";

const fixtureWavHeader=(rate=44100)=>{
  const bytes=new ArrayBuffer(48),view=new DataView(bytes);
  const word=(off,str)=>{for(let i=0;i<str.length;i++)view.setUint8(off+i,str.charCodeAt(i));};
  word(0,"RIFF");view.setUint32(4,40,true);word(8,"WAVE");
  word(12,"fmt ");view.setUint32(16,16,true);
  view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);
  view.setUint16(32,2,true);view.setUint16(34,16,true);
  word(36,"data");view.setUint32(40,4,true);
  return bytes;
};
test("Stage 3D-2L-1 encoded SHA-256 and conservative WAV source-rate checks",async()=>{
  const wav=fixtureWavHeader(44100),original=new Uint8Array(wav.slice(0));
  const got=await captureAuralisEncodedSourceIdentity(wav);
  assert.equal(got.status,"VERIFIED");
  assert.equal(got.encodedSha256,createHash("sha256").update(new Uint8Array(wav)).digest("hex"));
  assert.equal(got.sourceRateStatus,"VERIFIED_WAV_HEADER");
  assert.equal(got.sourceSampleRate,44100);
  assert.equal(got.format,"WAV_PCM");
  assert.deepEqual(new Uint8Array(wav),original,"source bytes must not be mutated");
  const mp3=new Uint8Array([0x49,0x44,0x33,0,0,0,0,0]).buffer;
  const other=await captureAuralisEncodedSourceIdentity(mp3);
  assert.equal(other.status,"VERIFIED","encoded identity independent of container parsing");
  assert.equal(other.sourceRateStatus,"UNVERIFIED","MP3 rate must never be inferred");
  assert.equal(other.sourceSampleRate,null);
  for(const rate of [0,1,7999,192001]){
    assert.equal(auralisSourceHeaderRate(fixtureWavHeader(rate)).sourceRateStatus,"UNVERIFIED");
  }
  const bad=fixtureWavHeader(48000);
  new DataView(bad).setUint32(16,0xffffffff,true);
  assert.equal(auralisSourceHeaderRate(bad).sourceRateStatus,"UNVERIFIED");
});

test("Stage 3D-2L-1 optional Worker identity verifies independently received PCM and preserves legacy response",async()=>{
  const originalWorker=globalThis.Worker;
  const tone=Float32Array.from({length:4096},(_,i)=>0.1*Math.sin(i/100));
  const audio={sampleRate:48000,numberOfChannels:1,length:tone.length,getChannelData:()=>tone};
  const encoded=await captureAuralisEncodedSourceIdentity(fixtureWavHeader(44100));
  let tamper="NONE",terminated=0,requests=[];
  class FakeWorker{
    terminate(){terminated++;}
    postMessage(request,transfer){
      requests.push({captureIdentity:request.captureIdentity,bytes:transfer[0].byteLength});
      const data=runStage2c2aBrowserDiagnostics({
        sampleRate:request.sampleRate,numberOfChannels:request.numChannels,
        getChannelData:()=>new Float32Array(request.ch0),
      },true,true);
      const sha=createHash("sha256").update(new Uint8Array(request.ch0)).digest("hex");
      if(request.captureIdentity){
        data.pcmIdentity={channelSha256:[sha],sampleRate:request.sampleRate,
          channels:request.numChannels,samples:new Float32Array(request.ch0).length};
        if(tamper==="HASH")data.pcmIdentity.channelSha256=["0".repeat(64)];
        if(tamper==="MISSING")delete data.pcmIdentity;
        if(tamper==="RATE")data.pcmIdentity.sampleRate=44100;
      }
      this.onmessage({data:{kind:"ENGINEERING_DIAGNOSTICS",...data}});
    }
  }
  globalThis.Worker=FakeWorker;
  try{
    const good=await analyzeEngineeringDiagnosticsInWorker(audio,undefined,128*1024*1024,30000,true,Promise.resolve(encoded));
    assert.equal(good.status,"AVAILABLE");
    assert.equal(good.identity?.status,"VERIFIED");
    assert.equal(good.identity?.encodedSha256,encoded.encodedSha256);
    assert.equal(good.identity?.rateRelationship,"DECODED_RATE_DIFFERENT");
    assert.equal(good.identity?.sourceRateStatus,"VERIFIED_WAV_HEADER");
    assert.deepEqual(good.identity?.decodedChannelSha256,good.identity?.workerChannelSha256);
    assert.equal(tone.byteLength,4096*4,"original decoded PCM remains intact");
    assert.equal(requests[0].captureIdentity,true);
    const noHashReport=JSON.stringify((await import("../src/lib/mudPreventionDiagnostic.ts")).prepareAuralisSourceLineage(good));
    assert.ok(!noHashReport.includes(encoded.encodedSha256),"public adapter must redact source SHA-256");
    assert.ok(!noHashReport.includes(good.identity.decodedChannelSha256[0]),"PCM SHA-256 must stay private");
    assert.ok(noHashReport.includes("DECODED_RATE_DIFFERENT"));
    for(tamper of ["HASH","MISSING","RATE"]){
      const bad=await analyzeEngineeringDiagnosticsInWorker(audio,undefined,128*1024*1024,30000,true,Promise.resolve(encoded));
      assert.deepEqual(bad,{status:"UNAVAILABLE",reason:"PCM_IDENTITY_MISMATCH"});
    }
    tamper="NONE";
    const legacy=await analyzeEngineeringDiagnosticsInWorker(audio,undefined,128*1024*1024,30000,true);
    assert.equal(legacy.status,"AVAILABLE");
    assert.equal(legacy.identity,undefined);
    assert.equal(requests.at(-1).captureIdentity,undefined);
    assert.equal(terminated,5);
  }finally{globalThis.Worker=originalWorker;}
});

test("Stage 3D-2L-1 fail-closed hashing, cancellation, timeout and budget",async()=>{
  const before=globalThis.Worker,pcm=new Float32Array(4096);
  const audio={sampleRate:48000,numberOfChannels:1,length:4096,getChannelData:()=>pcm};
  let workers=0,terminated=0,posted=0;
  class FakeWorker{
    constructor(){workers++;}
    terminate(){terminated++;}
    postMessage(){posted++;}
  }
  globalThis.Worker=FakeWorker;
  const source=await captureAuralisEncodedSourceIdentity(fixtureWavHeader(48000));
  try{
    const oversized={...audio,length:33_554_433};
    assert.deepEqual(await analyzeEngineeringDiagnosticsInWorker(oversized,undefined,128*1024*1024,50,true,Promise.resolve(source)),
      {status:"UNAVAILABLE",reason:"INPUT_BUDGET_EXCEEDED"});
    assert.equal(workers,0);
    const corrupt={...source,status:"UNAVAILABLE",encodedSha256:null};
    const bad=await analyzeEngineeringDiagnosticsInWorker(audio,undefined,128*1024*1024,100,true,Promise.resolve(corrupt));
    assert.deepEqual(bad,{status:"UNAVAILABLE",reason:"ENCODED_IDENTITY_UNAVAILABLE"});
    assert.equal(posted,0);
    const controller=new AbortController();
    const held=new Promise(()=>{});
    const cancelled=analyzeEngineeringDiagnosticsInWorker(audio,controller.signal,128*1024*1024,80,true,held);
    controller.abort();
    assert.deepEqual(await cancelled,{status:"CANCELLED",reason:"ABORTED"});
    const timed=await analyzeEngineeringDiagnosticsInWorker(audio,undefined,128*1024*1024,5,true,held);
    assert.deepEqual(timed,{status:"UNAVAILABLE",reason:"TIMEOUT"});
    assert.equal(posted,0);
    assert.equal(terminated,3);
  }finally{globalThis.Worker=before;}
});

test("Stage 3D-2L-1 standalone lineage adapter rejects unverifiable claims and never exports hashes", async()=>{
  const {prepareAuralisSourceLineage}=await import("../src/lib/mudPreventionDiagnostic.ts");
  const sha="a".repeat(64);
  const evidence={status:"AVAILABLE",evidence:{scoringImpact:"NONE",sourceProvenance:{
    sampleRate:48000,channelCount:1,inputSampleCount:4096}},
    identity:{status:"VERIFIED",encodedSha256:sha,encodedBytes:50,sourceFormat:"UNVERIFIED",
      sourceRateStatus:"UNVERIFIED",sourceSampleRate:null,decodedSampleRate:48000,
      workerSampleRate:48000,decodedChannels:1,workerChannels:1,decodedSamples:4096,
      workerSamples:4096,decodedChannelSha256:["b".repeat(64)],workerChannelSha256:["b".repeat(64)],
      rateRelationship:"SOURCE_RATE_UNVERIFIED"}};
  const adapted=prepareAuralisSourceLineage(evidence);
  assert.equal(adapted.status,"VERIFIED");
  assert.equal(adapted.sourceSampleRate,null);
  assert.equal(adapted.sourceRateStatus,"UNVERIFIED");
  assert.equal(adapted.scoringImpact,"NONE");
  assert.ok(!JSON.stringify(adapted).includes(sha));
  for(const corrupt of [
    x=>x.identity.workerChannelSha256[0]="c".repeat(64),
    x=>x.identity.workerSamples++,
    x=>x.identity.rateRelationship="SAME_RATE",
    x=>x.identity.encodedSha256="BAD",
    x=>x.identity.sourceRateStatus="VERIFIED_WAV_HEADER",
    x=>x.evidence.scoringImpact="SCORE",
  ]){
    const x=structuredClone(evidence);corrupt(x);
    assert.equal(prepareAuralisSourceLineage(x),null);
  }
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  const report=await readFile(new URL("../src/components/CritiqueDisplay.tsx",import.meta.url),"utf8");
  assert.match(app,/auralisSourceLineage = auralisEvidence.sourceLineage/);
  assert.match(report,/const lineage=\(critique as any\)\.auralisSourceLineage/);
  assert.doesNotMatch(report,/lineage\.encodedSha256|lineage\.workerChannelSha256|lineage\.decodedChannelSha256/);
});

test("Stage 3D-2L-1 identity capture stays default-off without affecting Stage 3D-1 observations",async()=>{
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  assert.match(app,/const STAGE3D1_AURALIS_EVIDENCE_ENABLED = true;/);
  assert.doesNotMatch(app,/\bSTAGE3D2L1_IDENTITY_ENABLED\b/);
  assert.doesNotMatch(app,/\bisAuralisStage3F9IdentityCandidate\b/);
  assert.doesNotMatch(app,/\bisAuralisStage3F9ExactEncodedIdentity\b/);
  const bridge=await readFile(new URL("../src/lib/batchAudioWorker.ts",import.meta.url),"utf8");
  const worker=await readFile(new URL("../src/workers/audioAnalysisWorker.ts",import.meta.url),"utf8");
  assert.match(bridge,/\.\.\.\(encodedIdentity\?\{captureIdentity:true as const\}:\{\}\)/);
  assert.match(worker,/if\(event\.data\.captureIdentity===true\)/);
});


test("Stage 3D-2L frozen real-file identity mode is opt-in, manifest-bound and score inert",async()=>{
  const h=await readFile(new URL("./auralis-stage2g1-browser-harness.html",import.meta.url),"utf8");
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  assert.match(h,/id="pilotIdentityMode" type="checkbox"/);
  assert.match(h,/pilotSessionIdentityMode!==null&&pilotSessionIdentityMode!==identityMode/);
  assert.match(h,/pilotReports\.length>=4/);
  assert.match(h,/file\.name!==frozen\.name\|\|file\.size!==frozen\.bytes/);
  assert.match(h,/verifiedEncoded\.encodedSha256===frozen\.sha256/);
  assert.match(h,/verifiedEncoded\.sourceSampleRate===frozen\.rate/);
  assert.match(h,/identityMode\?Promise\.resolve\(verifiedEncoded\):undefined/);
  assert.match(h,/i\.decodedChannelSha256\.every\(\(hash,index\)=>/);
  assert.match(h,/hash===i\.workerChannelSha256\[index\]/);
  assert.match(h,/rateRelationship:i\.rateRelationship/);
  assert.match(h,/pairedExcerptAlignment:"MANIFEST_DERIVED_NOT_INDEPENDENTLY_VERIFIED"/);
  assert.match(h,/historicalStage2NSourceIdentity:"UNVERIFIED"/);
  assert.match(h,/independentTechnicalDefect:"UNKNOWN",artisticIntent:"UNKNOWN"/);
  assert.match(h,/candidateCap:null,appliedCap:null/);
  assert.match(h,/maxEncodedMiB:24,maxDecodedPcmMiB:128/);
  assert.match(h,/workerTimeoutMs:30000,sequential:true,stopOnFirstFailure:true,/);
  const frozen=[
    ["carry-on-01-reference.wav","7a61db814087ef280c05f7db99095f74c4deb30b954c7756ee685cd8cc9f2d61",48000,1440000],
    ["carry-on-03-muddy-dark.wav","19526bc02de79cbc3690357f5e1ae720f11999e95739a7b99358900f39448799",48000,1440000],
    ["just-me-and-you-01-reference.wav","134308d1a9b602bd68d14f90b8e6e80db20038ee0a5ecba75b6faef966a428b8",44100,1323000],
    ["just-me-and-you-03-muddy-dark.wav","f953ffa14f69be8ec525543aa373cb01806544863dd60f226825bafa1f8deff6",44100,1323000],
  ];
  for(const [name,sha,rate,frames] of frozen){
    assert.ok(h.includes('name:"'+name+'",sha256:"'+sha+'"'));
    assert.ok(h.includes("rate:"+rate+",frames:"+frames));
    assert.match(sha,/^[a-f0-9]{64}$/);
  }
  assert.doesNotMatch(app,/\bSTAGE3D2L1_IDENTITY_ENABLED\b/);
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_ENABLED\b/);
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_THRESHOLD_DB\b/);
});

test("Historical exact identity validation survives retirement of the filename-selected trial",async()=>{
  const {isAuralisStage3F9ExactEncodedIdentity}=
    await import("../src/lib/mudPreventionDiagnostic.ts");
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  const server=await readFile(new URL("../server.ts",import.meta.url),"utf8");
  assert.equal((await import("../src/lib/mudPreventionDiagnostic.ts")).isAuralisStage3F9IdentityCandidate,undefined);
  const approved={status:"VERIFIED",
    encodedSha256:"19526bc02de79cbc3690357f5e1ae720f11999e95739a7b99358900f39448799",
    encodedBytes:11520056,format:"WAV_FLOAT",sourceRateStatus:"VERIFIED_WAV_HEADER",
    sourceSampleRate:48000};
  assert.equal(isAuralisStage3F9ExactEncodedIdentity(approved),true);
  assert.equal(isAuralisStage3F9ExactEncodedIdentity({...approved,format:"WAV_PCM"}),true);
  for(const invalid of [
    {...approved,encodedSha256:"7a61db814087ef280c05f7db99095f74c4deb30b954c7756ee685cd8cc9f2d61"},
    {...approved,encodedSha256:"19526bc02de79cbc3690357f5e1ae720f11999e95739a7b99358900f39448799".toUpperCase()},
    {...approved,status:"UNAVAILABLE"},
    {...approved,encodedBytes:11520055},
    {...approved,format:"UNVERIFIED"},
    {...approved,sourceRateStatus:"UNVERIFIED"},
    {...approved,sourceSampleRate:44100},
    null,{},[]
  ])assert.equal(isAuralisStage3F9ExactEncodedIdentity(invalid),false);
  assert.doesNotMatch(app,/\bSTAGE3D2L1_IDENTITY_ENABLED\b/);
  assert.doesNotMatch(app,/\bAURALIS_REVIEWED_79_SCORING_ENABLED\b/);
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_ENABLED\b/);
  assert.doesNotMatch(app,/\bstage3f9IdentityCandidate\b/);
  assert.doesNotMatch(app,/\bisAuralisStage3F9ExactEncodedIdentity\b/);
  assert.doesNotMatch(app,/auralisEncodedIdentity=undefined/);
  assert.match(app,/analyzeEngineeringDiagnosticsInWorker\(audioBuffer, controller.signal, undefined, undefined, true,\s*auralisEncodedIdentity\)/);
  assert.doesNotMatch(app,/formData\.append\("auralisEncodedIdentity"/);
  assert.doesNotMatch(server,/YSS_AURALIS_(?!MEASURED_SCORING\b)/);
  assert.doesNotMatch(server,/\bvalidateAuralisOperatorReviewPolicy\b/);
});

test("Historical identity record validation has no production activation path",async()=>{
  const {isAuralisStage3F9ExactEncodedIdentity}=
    await import("../src/lib/mudPreventionDiagnostic.ts");
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  const server=await readFile(new URL("../server.ts",import.meta.url),"utf8");
  const sha="19526bc02de79cbc3690357f5e1ae720f11999e95739a7b99358900f39448799";
  const identity={status:"VERIFIED",encodedSha256:sha,encodedBytes:11520056,
    format:"WAV_PCM",sourceRateStatus:"VERIFIED_WAV_HEADER",sourceSampleRate:48000};
  assert.equal(isAuralisStage3F9ExactEncodedIdentity(identity),true);
  for(const i of [
    {...identity,encodedSha256:"7a61db814087ef280c05f7db99095f74c4deb30b954c7756ee685cd8cc9f2d61"},
    {...identity,status:"UNAVAILABLE"},
    {...identity,sourceSampleRate:44100},
    {...identity,encodedBytes:11520055}
  ])assert.equal(isAuralisStage3F9ExactEncodedIdentity(i),false);
  assert.doesNotMatch(app,/\bSTAGE3D2L1_IDENTITY_ENABLED\b/);
  assert.match(app,/const STAGE3D1_AURALIS_EVIDENCE_ENABLED = true;/);
  assert.doesNotMatch(app,/\bisAuralisStage3F9ExactEncodedIdentity\b/);
  assert.doesNotMatch(app,/auralisEncodedIdentity=undefined/);
  assert.doesNotMatch(app,/\bAURALIS_REVIEWED_79_SCORING_ENABLED\b/);
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_ENABLED\b/);
  assert.doesNotMatch(app,/\breviewedShadow\b/);
  assert.doesNotMatch(server,/YSS_AURALIS_(?!MEASURED_SCORING\b)/);
  assert.doesNotMatch(server,/\bvalidateAuralisOperatorReviewPolicy\b/);
  assert.doesNotMatch(app,/formData\.append\("auralisEncodedIdentity"/);
});

test("Stage 3D-2L-1 actual Chromium identity handshake: bounded PCM, lifecycle and honest memory", {timeout:180000}, async t=>{
  const {spawn,execFileSync}=await import("node:child_process");
  const {mkdtempSync,existsSync}=await import("node:fs");
  const {rm}=await import("node:fs/promises");
  const {tmpdir}=await import("node:os");
  const {join,resolve}=await import("node:path");
  const root=resolve(new URL("..",import.meta.url).pathname);
  const chromeNames=["google-chrome","google-chrome-stable","chromium","chromium-browser"];
  let browser=null;
  for(const name of chromeNames){
    try{browser=execFileSync("which",[name],{encoding:"utf8"}).trim();if(browser)break;}catch{}
  }
  assert.ok(browser,"Real-browser validation requires installed Chromium; do not silently skip");
  const profile=mkdtempSync(join(tmpdir(),"yss-auralis-identity-"));
  const port=41897;
  let server,chrome,socket;
  try{
    const vite=resolve(root,"node_modules/vite/bin/vite.js");
    assert.ok(existsSync(vite),"Existing Vite dependency is required");
    server=spawn(process.execPath,[vite,"--host","127.0.0.1","--port",String(port),"--strictPort"],{
      cwd:root,stdio:["ignore","pipe","pipe"],
      env:{...process.env,NO_COLOR:"1"},
    });
    let viteOut="";
    server.stdout.on("data",b=>viteOut+=String(b).slice(-3000));
    server.stderr.on("data",b=>viteOut+=String(b).slice(-3000));
    const url="http://127.0.0.1:"+port+"/tests/auralis-stage2g1-browser-harness.html";
    let ready=false;
    for(let i=0;i<50;i++){
      if(server.exitCode!==null)break;
      try{const r=await fetch(url,{signal:AbortSignal.timeout(800)});if(r.ok){ready=true;break;}}catch{}
      await new Promise(r=>setTimeout(r,200));
    }
    assert.ok(ready,"Local Vite test server unavailable: "+viteOut.slice(-1000));
    // CDP observes real wall-clock Worker completion. Chromium's accelerated
    // --virtual-time-budget is not used: it can incorrectly fire the 30-second
    // application timeout before a native Worker finishes computing.
    const cdpPort=41898;
    chrome=spawn(browser,[
      "--headless=new","--no-sandbox","--disable-gpu","--disable-dev-shm-usage",
      "--disable-background-timer-throttling","--disable-renderer-backgrounding",
      "--enable-precise-memory-info","--remote-allow-origins=*",
      "--remote-debugging-port="+cdpPort,"--user-data-dir="+profile,url
    ],{cwd:root,detached:true,stdio:["ignore","ignore","pipe"]});
    let chromeErrors="";
    chrome.stderr.on("data",b=>chromeErrors+=String(b).slice(-3000));
    let target=null;
    for(let i=0;i<100;i++){
      if(chrome.exitCode!==null)break;
      try{
        const pages=await (await fetch("http://127.0.0.1:"+cdpPort+"/json/list",
          {signal:AbortSignal.timeout(1000)})).json();
        target=pages.find(x=>x.type==="page"&&x.url.startsWith(url)&&x.webSocketDebuggerUrl);
        if(target)break;
      }catch{}
      await new Promise(r=>setTimeout(r,150));
    }
    assert.ok(target,"Chrome debugging page unavailable: "+chromeErrors.slice(-1200));
    socket=new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{
      socket.addEventListener("open",resolve,{once:true});
      socket.addEventListener("error",reject,{once:true});
    });
    // One CDP connection, but no automatic Worker run on page load.
    // Wait for the Vite module to finish initial navigation before clicking.
    // A destroyed context *after* the click is a test failure, not a retry.
    let commandId=0;
    const evaluate=expression=>new Promise((resolve,reject)=>{
      const id=++commandId;
      const timer=setTimeout(()=>{socket.removeEventListener("message",onMessage);
        reject(new Error("CDP evaluation timed out"));},125000);
      const onMessage=ev=>{
        let msg;try{msg=JSON.parse(ev.data);}catch{return;}
        if(msg.id!==id)return;
        clearTimeout(timer);socket.removeEventListener("message",onMessage);
        if(msg.error||msg.result?.exceptionDetails)
          reject(Error(JSON.stringify(msg.error||msg.result.exceptionDetails)));
        else resolve(msg.result?.result?.value);
      };
      socket.addEventListener("message",onMessage);
      socket.send(JSON.stringify({id,method:"Runtime.evaluate",params:{
        expression,awaitPromise:true,returnByValue:true
      }}));
    });
    let harnessReady=false;
    for(let i=0;i<70;i++){
      const state=await evaluate("JSON.stringify({ready:document.readyState,button:!!document.querySelector('#identity'),url:location.pathname})");
      const page=JSON.parse(state);
      if(page.ready==="complete"&&page.button&&
         page.url==="/tests/auralis-stage2g1-browser-harness.html"){harnessReady=true;break;}
      await new Promise(r=>setTimeout(r,150));
    }
    assert.ok(harnessReady,"Chromium identity harness never completed initial navigation");
    await new Promise(r=>setTimeout(r,500));
    // Exactly one click triggers the existing seven-case actual module Worker
    // profile. The worker profile itself performs no retries.
    const runState=await evaluate("new Promise(resolve=>{const node=document.querySelector('#identityResult');if(!node||node.dataset.state!=='NOT_RUN'){resolve('INVALID_INITIAL_STATE');return;}document.querySelector('#identity').click();resolve('STARTED');})");
    assert.equal(runState,"STARTED","Identity harness must be started exactly once");
    const outcomeText=await evaluate("new Promise(resolve=>{const check=()=>{const node=document.querySelector('#identityResult');if(node&&(node.dataset.state==='PASS'||node.dataset.state==='FAIL'))resolve(JSON.stringify({state:node.dataset.state,body:node.textContent}));else setTimeout(check,100)};check()})");
    const browserResult=JSON.parse(outcomeText);
    const outcome=JSON.parse(browserResult.body);
    assert.equal(browserResult.state,"PASS","Real Chromium identity failure: "+JSON.stringify(outcome).slice(-5000));
    assert.equal(outcome.status,"PASS");
    const verified=outcome.cases.filter(c=>c.kind==="verified");
    assert.equal(verified.length,7);
    for(const c of verified){
      assert.equal(c.verified,true);
      assert.equal(c.transferredPcmBytes,c.pcmBytes);
      assert.equal(c.actualWorkerCreated,1);
      assert.equal(c.actualWorkerTerminated,1);
      assert.ok(c.elapsedMs>0&&c.elapsedMs<30000);
    }
    assert.ok(outcome.cases.some(x=>x.kind==="corrupted-worker-digest"&&x.reason==="PCM_IDENTITY_MISMATCH"));
    assert.ok(outcome.cases.some(x=>x.kind==="128MiB-boundary-plus-one-sample"&&x.reason==="INPUT_BUDGET_EXCEEDED"));
    assert.ok(outcome.cases.some(x=>x.kind==="abort-before-identity-completion"&&x.reason==="ABORTED"));
    assert.ok(outcome.cases.some(x=>x.kind==="5ms-explicit-timeout"&&x.reason==="TIMEOUT"));
    assert.equal(outcome.workerLifecycle.created,outcome.workerLifecycle.terminated);
    assert.equal(outcome.workerPeakBytes,null);
    assert.equal(outcome.processPeakBytes,null);
    assert.equal(outcome.exclusiveWorkerCpuMs,null);
    // Real harness opt-in: a generated synthetic WAV carrying a frozen file
    // name and exact byte length must be REJECTED on encoded SHA-256 mismatch,
    // before the diagnostic Worker can be launched. No user audio is opened.
    const syntheticRejection=await evaluate(`(async()=>{
      const input=document.querySelector('#pilotFile');
      const box=document.querySelector('#pilotIdentityMode');
      if(!input||!box||box.checked||box.disabled)throw Error("Identity opt-in not initially ready");
      box.checked=true;
      const size=11520056;
      const wav=new ArrayBuffer(size),v=new DataView(wav);
      const tag=(at,str)=>{for(let i=0;i<str.length;i++)v.setUint8(at+i,str.charCodeAt(i));};
      tag(0,'RIFF');v.setUint32(4,size-8,true);tag(8,'WAVE');
      tag(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,3,true);
      v.setUint16(22,2,true);v.setUint32(24,48000,true);
      v.setUint32(28,384000,true);v.setUint16(32,8,true);v.setUint16(34,32,true);
      tag(36,'fact');v.setUint32(40,4,true);v.setUint32(44,1440000,true);
      tag(48,'data');v.setUint32(52,11520000,true);
      const file=new File([wav],'carry-on-01-reference.wav',{type:'audio/wav'});
      const transfer=new DataTransfer();transfer.items.add(file);input.files=transfer.files;
      document.querySelector('#pilot').click();
      const limit=Date.now()+12000;
      while(Date.now()<limit){
        const report=JSON.parse(document.querySelector('#result').textContent);
        if(report.status==='FAIL')return {error:report.error,completedFiles:report.completedFiles,
          hasHash:JSON.stringify(report).includes('decodedChannelSha256'),
          state:document.querySelector('#pilotStatus').textContent};
        await new Promise(r=>setTimeout(r,100));
      }
      throw Error("Synthetic bad-hash fixture did not stop");
    })()`);
    const rejection=syntheticRejection;
    assert.match(rejection.error,/MANIFEST_SHA256_OR_WAV_HEADER_MISMATCH/);
    assert.equal(rejection.completedFiles,0);
    assert.equal(rejection.hasHash,false);
    assert.match(rejection.state,/FAIL — STOPPED/);

    const rows=verified.map(c=>({durationSeconds:c.seconds,rateHz:c.sampleRate,
      channels:c.channels,pcmMiB:Math.round(c.pcmBytes/1048576*100)/100,
      wallMs:c.elapsedMs,
      mainHeapBeforeMiB:c.chromiumMainJSHeapBeforeBytes===null?null:
        Math.round(c.chromiumMainJSHeapBeforeBytes/1048576*100)/100,
      mainHeapAfterMiB:c.chromiumMainJSHeapAfterBytes===null?null:
        Math.round(c.chromiumMainJSHeapAfterBytes/1048576*100)/100,
    }));
    console.log("[AURALIS_REAL_BROWSER_IDENTITY] "+JSON.stringify({
      browser,measurements:rows,boundary:outcome.cases.slice(7),
      memoryLimitations:outcome.memoryInterpretation,
      workerPeakBytes:outcome.workerPeakBytes,processPeakBytes:outcome.processPeakBytes,
    }));
  }finally{
    if(socket&&socket.readyState===WebSocket.OPEN)socket.close();
    const stop=async child=>{
      if(!child||child.exitCode!==null||child.signalCode!==null)return;
      await new Promise(resolve=>{
        let settled=false;
        const finish=()=>{if(settled)return;settled=true;clearTimeout(timer);resolve();};
        child.once("exit",finish);
        child.kill("SIGTERM");
        const timer=setTimeout(()=>{if(!settled)child.kill("SIGKILL");},3000);
      });
    };
    await stop(chrome);
    // Chromium helpers may outlive the browser parent and write into Default.
    // This test owns a dedicated process group; terminate only that group.
    if(chrome?.pid){
      try{process.kill(-chrome.pid,"SIGKILL");}
      catch(error){if(error.code!=="ESRCH")throw error;}
    }
    await stop(server);
    // Bounded asynchronous filesystem retries only; never retry the Worker
    // or swallow a terminal cleanup failure.
    await rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:200});
  }
});

test("Auralis lean Spectral Match trial is gated and uses only the approved 79 ceiling",async()=>{
  const m=await import("../src/lib/mudPreventionDiagnostic.ts");
  const e={
    schemaVersion:m.AURALIS_ENGINEERING_ADAPTER_VERSION,
    scoringImpact:"NONE",
    scoringAdapter:{status:m.AURALIS_ENGINEERING_SCORE_POLICY,adjustments:[]},
    metrics:{lowToUpperDb:5.25}
  };
  const before=structuredClone(e);
  assert.equal(m.selectAuralisSpectralTrialCap(e,false,2.5),null);
  assert.equal(m.selectAuralisSpectralTrialCap(e,true,null),null);
  assert.equal(m.selectAuralisSpectralTrialCap(e,true,NaN),null);
  assert.equal(m.selectAuralisSpectralTrialCap(e,true,5.25),null);
  assert.equal(m.selectAuralisSpectralTrialCap(e,true,5.26),null);
  assert.equal(m.selectAuralisSpectralTrialCap(e,true,5.24),null);
  assert.equal(m.selectAuralisSpectralTrialCap({...e,scoringImpact:"APPLIED"},true,5.24),null);
  assert.equal(m.selectAuralisSpectralTrialCap({...e,metrics:{lowToUpperDb:NaN}},true,5.24),null);
  assert.equal(m.selectAuralisSpectralTrialCap({...e,scoringAdapter:{...e.scoringAdapter,adjustments:[71]}},true,5.24),null);
  assert.deepEqual(e,before,"Selection cannot change the underlying diagnostic");
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_ENABLED\b/);
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_THRESHOLD_DB\b/);
  assert.doesNotMatch(app,/\bassessAuralisSpectralTrialEvidence\b/);
  assert.doesNotMatch(app,/\bauralisTrialCap\b/);
  assert.match(app,/const auralisEvidence = auralisEvidencePromise[\s\S]*?const execution = resolveAuralisExecutionForReport\([\s\S]*?if\(execution === null\)return;[\s\S]*?applyProductionFinishGuardrail\(overriddenCritique, liveMetrics\)/);
  assert.ok(!/AURALIS_SPECTRAL_TRIAL_CAP\s*=\s*71/.test(await readFile(new URL("../src/lib/mudPreventionDiagnostic.ts",import.meta.url),"utf8")));
});

test("Stage 3D Spectral Match beta statuses fail closed, with no default score authority",async()=>{
  const m=await import("../src/lib/mudPreventionDiagnostic.ts");
  const e=ratio=>({
    schemaVersion:m.AURALIS_ENGINEERING_ADAPTER_VERSION,
    scoringImpact:"NONE",
    scoringAdapter:{status:m.AURALIS_ENGINEERING_SCORE_POLICY,adjustments:[]},
    metrics:{lowToUpperDb:ratio}
  });
  const unavailable=m.assessAuralisSpectralTrialEvidence(null,false,null);
  assert.deepEqual([unavailable.status,unavailable.candidateCap,unavailable.scoringImpact],
    ["UNAVAILABLE",null,"NONE"]);
  const available=m.assessAuralisSpectralTrialEvidence(e(4),false,null);
  assert.deepEqual([available.status,available.reason,available.measuredDb,available.candidateCap],
    ["INCONCLUSIVE","NO_APPROVED_THRESHOLD",4,null]);
  const measured=m.assessAuralisSpectralTrialEvidence(e(4),false,2.724);
  assert.deepEqual([measured.status,measured.candidateCap,measured.scoringImpact],
    ["MEASURED_TECHNICAL_CONCERN",null,"NONE"]);
  const enabled=m.assessAuralisSpectralTrialEvidence(e(4),true,2.724);
  assert.deepEqual([enabled.status,enabled.candidateCap,enabled.scoringImpact],
    ["MEASURED_TECHNICAL_CONCERN",null,"NONE"]);
  const inside=m.assessAuralisSpectralTrialEvidence(e(0),true,2.724);
  assert.deepEqual([inside.status,inside.candidateCap],
    ["INCONCLUSIVE",null]);
  for(const invalid of [
    {...e(4),scoringImpact:"APPLIED"},
    {...e(4),metrics:{lowToUpperDb:Infinity}},
    {...e(4),scoringAdapter:{status:"ENABLED",adjustments:[]}},
    {...e(4),scoringAdapter:{status:m.AURALIS_ENGINEERING_SCORE_POLICY,adjustments:[79]}}
  ])assert.equal(m.assessAuralisSpectralTrialEvidence(invalid,true,2.724).status,
    "UNAVAILABLE");
  assert.equal(m.assessAuralisSpectralTrialEvidence(e(4),true,NaN).candidateCap,null);
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_ENABLED\b/);
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_THRESHOLD_DB\b/);
  assert.doesNotMatch(app,/\bassessAuralisSpectralTrialEvidence\b/);
  assert.doesNotMatch(app,/\bauralisTrialCap\b/);
  assert.doesNotMatch(app,/\blegacySpectralCap\b/);
  assert.doesNotMatch(app,/Auralis measured elevated 60–250 Hz energy/);
});

test("Stage 3D frozen four professional ratios and eight controls preserve original one-of-two limitation",async()=>{
  const m=await import("../src/lib/mudPreventionDiagnostic.ts");
  const e=ratio=>({
    schemaVersion:m.AURALIS_ENGINEERING_ADAPTER_VERSION,
    scoringImpact:"NONE",
    scoringAdapter:{status:m.AURALIS_ENGINEERING_SCORE_POLICY,adjustments:[]},
    metrics:{lowToUpperDb:ratio}
  });
  // Archived, independently calculated Stage 2I-2 ratios; no audio reanalysis.
  // This trial corridor is a TEST COUNTEREXAMPLE, NOT an approved runtime rule.
  const masters=[-0.876361107963617,-0.7319587694145789,
    0.7236573102012565,-1.9777095948352446];
  const threshold=Math.max(...masters)+2;
  assert.ok(Math.abs(threshold-2.7236573102012565)<1e-10);
  const controlGroups=[
    {name:"Carry On",clean:-2.2945,gain:-2.2945,muddy:1.3561,clipped:-2.1592},
    {name:"Just Me and You",clean:-1.2607,gain:-1.2607,muddy:2.7527,clipped:-1.093}
  ];
  let detectedMuddy=0,falseFlags=0;
  for(const ratio of masters){
    const result=m.assessAuralisSpectralTrialEvidence(e(ratio),false,threshold);
    assert.equal(result.status,"INCONCLUSIVE");
    assert.equal(result.candidateCap,null);
  }
  for(const g of controlGroups){
    assert.equal(g.gain,g.clean,"Gain-invariant archived ratio "+g.name);
    for(const k of ["clean","gain","clipped"]){
      const result=m.assessAuralisSpectralTrialEvidence(e(g[k]),false,threshold);
      if(result.status==="MEASURED_TECHNICAL_CONCERN")falseFlags++;
      assert.equal(result.candidateCap,null);
    }
    const result=m.assessAuralisSpectralTrialEvidence(e(g.muddy),false,threshold);
    if(result.status==="MEASURED_TECHNICAL_CONCERN")detectedMuddy++;
    assert.equal(result.candidateCap,null);
  }
  assert.equal(detectedMuddy,1,"Frozen absolute ratio missed Carry On muddy control");
  assert.equal(falseFlags,0,"No control false positives in this tiny known set");
  assert.equal(m.assessAuralisSpectralTrialEvidence(e(3),false,null).status,"INCONCLUSIVE",
    "An unapproved universal threshold cannot become a quality verdict");
});


test("Stage 3D-3 paired +3 dB concerns require trusted lineage and independent labels",async()=>{
  const m=await import("../src/lib/mudPreventionDiagnostic.ts");
  const e=ratio=>({
    schemaVersion:m.AURALIS_ENGINEERING_ADAPTER_VERSION,scoringImpact:"NONE",
    scoringAdapter:{status:m.AURALIS_ENGINEERING_SCORE_POLICY,adjustments:[]},
    metrics:{lowToUpperDb:ratio}
  });
  const c={trustedPairLineage:true,independentDefect:"CONFIRMED",
    artisticIntent:"REVIEWED_NOT_INTENTIONAL",shadowPolicyAuthorized:true};
  const carry=m.assessAuralisPairedSpectralEvidence(e(-2.2945),e(1.3561),c);
  const just=m.assessAuralisPairedSpectralEvidence(e(-1.2607),e(2.7527),c);
  assert.equal(carry.deltaDb,3.6506);
  assert.equal(just.deltaDb,4.0134);
  assert.equal(carry.candidateCap,79);
  assert.equal(just.candidateCap,79);
  assert.equal(carry.scoringImpact,"CANDIDATE_ONLY");
  assert.equal(m.assessAuralisPairedSpectralEvidence(e(1),e(4),c).candidateCap,79);
  assert.equal(m.assessAuralisPairedSpectralEvidence(e(1),e(3.999),c).candidateCap,null);
  assert.equal(m.assessAuralisPairedSpectralEvidence(e(1),e(3.9999999),c).candidateCap,null,
    "Display rounding must never turn a sub-3 dB change into eligibility");
  // Finite inputs can overflow when subtracted; never treat Infinity as >=3 dB.
  for(const [reference,candidate] of [
    [-1e308,1e308],[1e308,-1e308],
  ]){
    const overflow=m.assessAuralisPairedSpectralEvidence(e(reference),e(candidate),c);
    assert.deepEqual(
      [overflow.status,overflow.reason,overflow.deltaDb,overflow.candidateCap,overflow.scoringImpact],
      ["UNAVAILABLE","INVALID_OR_MISSING_EVIDENCE",null,null,"NONE"]);
  }
  const exact=m.assessAuralisPairedSpectralEvidence(e(1),e(4),c);
  assert.deepEqual([exact.deltaDb,exact.candidateCap],[3,79],
    "Exactly +3 dB may qualify in disconnected shadow mode");
  const below=m.assessAuralisPairedSpectralEvidence(e(1),e(3.999999999999),c);
  assert.equal(below.candidateCap,null,
    "An unrounded delta below +3 dB must never qualify");
  const above=m.assessAuralisPairedSpectralEvidence(e(1),e(4.000000000001),c);
  assert.equal(above.candidateCap,79,
    "An unrounded delta above +3 dB qualifies only with synthetic evidence approvals");
  // The archived control cases remain score inert even under synthetic approval.
  for(const [base,gain,clipped] of [
    [-2.2945,-2.2945,-2.1592],[-1.2607,-1.2607,-1.093]
  ]){
    assert.equal(m.assessAuralisPairedSpectralEvidence(e(base),e(gain),c).candidateCap,null);
    assert.equal(m.assessAuralisPairedSpectralEvidence(e(base),e(clipped),c).candidateCap,null);
  }
  for(const context of [
    undefined,{...c,trustedPairLineage:false},
    {...c,independentDefect:"UNKNOWN"},
    {...c,independentDefect:"NOT_CONFIRMED"},
    {...c,artisticIntent:"UNKNOWN"},
    {...c,artisticIntent:"INTENTIONAL"},
    {...c,shadowPolicyAuthorized:false}
  ]){
    const a=m.assessAuralisPairedSpectralEvidence(e(-2.2945),e(1.3561),context);
    assert.equal(a.candidateCap,null);
    assert.equal(a.scoringImpact,"NONE");
  }
  assert.equal(m.assessAuralisPairedSpectralEvidence(null,e(5),c).status,"UNAVAILABLE");
  assert.equal(m.assessAuralisPairedSpectralEvidence(e(0),e(Infinity),c).candidateCap,null);
  assert.equal(m.assessAuralisPairedSpectralEvidence({...e(0),scoringImpact:"APPLIED"},e(5),c).status,"UNAVAILABLE");
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_ENABLED\b/);
  assert.doesNotMatch(app,/AURALIS_SPECTRAL_TRIAL_THRESHOLD_DB/);
  assert.ok(!app.includes("assessAuralisPairedSpectralEvidence("),
    "No production single-upload caller may claim trusted paired provenance");
});


test("Auralis beta execution status is explicit, fail closed and score inert",async()=>{
  const m=await import("../src/lib/mudPreventionDiagnostic.ts");
  const engineering={
    schemaVersion:m.AURALIS_ENGINEERING_ADAPTER_VERSION,
    scoringImpact:"NONE",
    scoringAdapter:{status:m.AURALIS_ENGINEERING_SCORE_POLICY,adjustments:[]},
    metrics:{lowToUpperDb:1.42}
  };
  const original=structuredClone(engineering);
  assert.deepEqual(m.classifyAuralisExecution("AVAILABLE",engineering),{
    status:"AVAILABLE",reason:"VALIDATED_ENGINEERING_EVIDENCE",scoringImpact:"NONE"
  });
  for(const [outcome,reason] of [
    ["UNAVAILABLE","WORKER_UNAVAILABLE"],
    ["FAILED","WORKER_FAILED"],
    ["CANCELLED","CANCELLED"],
  ]){
    assert.deepEqual(m.classifyAuralisExecution(outcome,engineering),{
      status:"UNAVAILABLE",reason,scoringImpact:"NONE"
    });
  }
  assert.deepEqual(m.classifyAuralisExecution("NOT_RUN",null),{
    status:"NOT_RUN",reason:"NOT_STARTED",scoringImpact:"NONE"
  });
  for(const invalid of [
    null,{...engineering,scoringImpact:"APPLIED"},
    {...engineering,metrics:{lowToUpperDb:NaN}},
    {...engineering,scoringAdapter:{...engineering.scoringAdapter,adjustments:[79]}},
    {...engineering,schemaVersion:"unsupported"},
  ]){
    assert.deepEqual(m.classifyAuralisExecution("AVAILABLE",invalid),{
      status:"UNAVAILABLE",reason:"EVIDENCE_VALIDATION_FAILED",scoringImpact:"NONE"
    });
  }
  assert.deepEqual(engineering,original);
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  const report=await readFile(new URL("../src/components/CritiqueDisplay.tsx",import.meta.url),"utf8");
  assert.match(app,/const STAGE3D1_AURALIS_EVIDENCE_ENABLED = true;/);
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_ENABLED\b/);
  assert.doesNotMatch(app,/AURALIS_SPECTRAL_TRIAL_THRESHOLD_DB/);
  assert.match(app,/execution:classifyAuralisExecution\(result\.status, engineering,result\.status==="UNAVAILABLE"\?result\.reason:undefined\)/);
  assert.match(app,/execution:classifyAuralisExecution\("FAILED",null\)/);
  assert.match(app,/const execution = resolveAuralisExecutionForReport\(/);
  assert.match(app,/if\(execution === null\)return;/);
  assert.match(app,/\(overriddenCritique as any\)\.auralisExecution = execution/);
  assert.match(app,/resolveAuralisExecutionForReport\(/);
  assert.match(report,/Auralis measurement evidence available/);
  assert.match(report,/Auralis measurement evidence unavailable/);
  assert.match(report,/Engineering Worker execution status/);
  assert.match(report,/Auralis SonicLens \(NOT SCORED\)/);
  assert.match(report,/execution\.scoringImpact==="NONE"/);
});


test("Auralis cancellation and stale generations fail closed before report publish",async()=>{
  const m=await import("../src/lib/mudPreventionDiagnostic.ts");
  const evidence={
    schemaVersion:m.AURALIS_ENGINEERING_ADAPTER_VERSION,
    scoringImpact:"NONE",
    scoringAdapter:{status:m.AURALIS_ENGINEERING_SCORE_POLICY,adjustments:[]},
    metrics:{lowToUpperDb:1.42}
  };
  const available=m.classifyAuralisExecution("AVAILABLE",evidence);
  assert.deepEqual(m.resolveAuralisExecutionForReport(false,true,null),{
    status:"NOT_RUN",reason:"NOT_STARTED",scoringImpact:"NONE"
  });
  // Launched Worker missing its result is cancelled, never NOT_RUN.
  for(const missing of [null,undefined]){
    assert.deepEqual(m.resolveAuralisExecutionForReport(true,true,missing),{
      status:"UNAVAILABLE",reason:"CANCELLED",scoringImpact:"NONE"
    });
  }
  assert.deepEqual(m.resolveAuralisExecutionForReport(true,true,available),available);
  // Old generation must not attach a valid or invalid diagnostic to any critique.
  for(const started of [true,false]){
    for(const outcome of [available,null,undefined]){
      assert.equal(m.resolveAuralisExecutionForReport(started,false,outcome),null);
    }
  }
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  const exit=app.indexOf("if(execution === null)return;");
  const attach=app.indexOf("(overriddenCritique as any).auralisExecution = execution;");
  const engineering=app.indexOf("(overriddenCritique as any).auralisEngineering = auralisEvidence.engineering;");
  const publish=app.indexOf("setCritiqueResult({",attach);
  assert.ok(exit>0 && attach>exit && engineering>attach && publish>engineering,
    "Stale generation must exit before engineering attachment and critique publication");
  assert.match(app,/if \(diagnosticGeneration === auralisDiagnosticGenerationRef\.current\) \{\s*cancelAuralisDiagnostic\(\);\s*setLoading\(false\);\s*\}/);
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_ENABLED\b/);
});


test("Stage 3F-13 manual MP3 identity preflight is opt-in, localhost-only, bounded, and isolated",async()=>{
  const h=await readFile(new URL("./auralis-stage2g1-browser-harness.html",import.meta.url),"utf8");
  assert.match(h,/<input id="mp3IdentityOptIn" type="checkbox">/);
  assert.match(h,/<input id="mp3IdentityFile" type="file" accept="\.mp3,audio\/mpeg">/);
  assert.match(h,/<button id="mp3IdentityRun" type="button" disabled>/);
  assert.match(h,/<pre id="mp3IdentityResult" data-state="NOT_RUN"/);
  const start=h.indexOf("// Stage 3F-13: separate, single-attempt local MP3");
  const end=h.indexOf('pilotReference.addEventListener("change"',start);
  assert.ok(start>=0&&end>start,"MP3 identity logic must remain a separate test mode");
  const section=h.slice(start,end);
  assert.match(section,/if\(mp3IdentityAttempted \|\| !mp3IdentityOptIn\.checked\)return;/);
  assert.match(section,/mp3IdentityAttempted = true;/);
  assert.match(section,/if\(!allowedHost\)reject\("LOCALHOST_ONLY"\);/);
  assert.match(section,/if\(!file \|\| !\/\\\.mp3\$\/i\.test\(file\.name\) \|\| file\.size===0\)/);
  assert.match(section,/file\.size>24\*1024\*1024/);
  assert.match(section,/pcmBytes>capBytes/);
  assert.match(section,/workerTimeoutMs:30000/);
  assert.match(section,/window\.addEventListener\("pagehide",onPageHide/);
  assert.match(section,/controller\?\.abort\(\)/);
  assert.match(section,/locks\.forEach\(\(node,i\)=>\{node\.disabled=previousLocks\[i\];\}\)/);
  assert.doesNotMatch(section,/fetch\(|\/api\/|GeminiGenerate|formData|URLSearchParams|runLocalSongPilot\(/);
  assert.doesNotMatch(h,/query\.get\("mp3Identity"\)/,"No URL-triggered MP3 run");
  assert.match(h,/pilotIdentityMode\.checked/,"Frozen-WAV opt-in remains intact");
  assert.match(h,/MANIFEST_SHA256_OR_WAV_HEADER_MISMATCH/);
});

test("Stage 3F-13 local MP3 path uses production identity adapters and reports sanitized statuses only",async()=>{
  const h=await readFile(new URL("./auralis-stage2g1-browser-harness.html",import.meta.url),"utf8");
  const start=h.indexOf("// Stage 3F-13: separate, single-attempt local MP3");
  const end=h.indexOf('pilotReference.addEventListener("change"',start);
  const section=h.slice(start,end);
  assert.match(section,/decodeAudioFile\(file, identity => \{encodedIdentity=identity;\}\)/);
  assert.match(section,/analyzeEngineeringDiagnosticsInWorker\(\s*audio,controller\.signal,undefined,undefined,true,encodedIdentity\)/);
  const w=section.indexOf("const diagnostic = await analyzeEngineeringDiagnosticsInWorker(");
  const e=section.indexOf("prepareAuralisEngineeringEvidence(diagnostic)",w);
  const l=section.indexOf("prepareAuralisSourceLineage(diagnostic)",e);
  const c=section.indexOf("classifyAuralisExecution(",l);
  assert.ok(w>0&&e>w&&l>e&&c>l,"Actual identity-enabled Worker must feed the production adapters");
  assert.match(section,/diagnostic\.status==="UNAVAILABLE" \? diagnostic\.reason : undefined/);
  assert.match(section,/report\.execution=execution;/);
  assert.match(section,/report\.engineeringAdapterStatus=engineering \? "AVAILABLE" : "UNAVAILABLE"/);
  assert.match(section,/report\.failureStage=diagnostic\.status==="AVAILABLE" \? "ADAPTER" : "WORKER"/);
  assert.match(section,/report\.sourceLineageStatus=lineage\?\.status \?\? "UNVERIFIED"/);
  assert.match(section,/getAuralisSourceLineageRejectionCode\(diagnostic\)/);
  assert.match(section,/report\.sourceLineageRejectionCode=diagnostic\.status==="AVAILABLE"/);
  assert.match(section,/: lineageRejection \?\? "SOURCE_LINEAGE_ADAPTER_REJECTED"/);
  assert.match(section,/execution\.status==="AVAILABLE" && lineage\?\.status==="VERIFIED"/);
  assert.match(section,/safePreflightCodes\.has\(error\?\.safeCode\)/);
  assert.match(section,/"LOCAL_DIAGNOSTIC_FAILED"/);
  assert.doesNotMatch(section,/report\.(identity|raw|digest|fileName|filename|hash)\s*=/i);
  assert.doesNotMatch(section,/report\.error\s*=|error\.message|JSON\.stringify\(diagnostic\)|JSON\.stringify\(lineage\)/);
  const m=await import("../src/lib/mudPreventionDiagnostic.ts");
  const unavailable=m.classifyAuralisExecution("UNAVAILABLE",null,
    "TIMEOUT; encodedSha256="+"a".repeat(64));
  assert.deepEqual(unavailable,{status:"UNAVAILABLE",reason:"WORKER_UNAVAILABLE",
    workerFailureCode:"UNRECOGNIZED_OR_MISSING",scoringImpact:"NONE"});
  assert.equal(m.prepareAuralisSourceLineage({status:"UNAVAILABLE"}),null);
  assert.equal(m.prepareAuralisEngineeringEvidence({status:"UNAVAILABLE"}),null);
});


test("Stage 3F-13 detached MP3 source bytes preserve encoded length and verified stereo lineage",async()=>{
  // Model decodeAudioData's transfer/detachment of the exact encoded ArrayBuffer
  // while crypto.subtle.digest is pending. No audio file, network or Worker run.
  const encodedBytes=new Uint8Array([73,68,51,4,0,0,0,0,0,0,14,2,7,9]).buffer;
  const originalByteLength=encodedBytes.byteLength;
  const encodedPromise=captureAuralisEncodedSourceIdentity(encodedBytes);
  structuredClone(encodedBytes,{transfer:[encodedBytes]});
  assert.equal(encodedBytes.byteLength,0,"synthetic decode transfer must detach source");
  const encoded=await encodedPromise;
  assert.equal(encoded.status,"VERIFIED");
  assert.equal(encoded.sourceRateStatus,"UNVERIFIED");
  assert.equal(encoded.sourceSampleRate,null);
  assert.equal(encoded.format,"UNVERIFIED");
  assert.equal(encoded.encodedBytes,originalByteLength,
    "encoded length must be captured before decode detaches the source buffer");
  const channels=[
    Float32Array.from({length:8192},(_,i)=>0.09*Math.sin(i*.017)),
    Float32Array.from({length:8192},(_,i)=>0.07*Math.sin(i*.019+.2))
  ];
  const diagnostic=runStage2c2aBrowserDiagnostics({
    sampleRate:48000,numberOfChannels:2,getChannelData:i=>channels[i]
  },true,true);
  assert.equal(diagnostic.status,"AVAILABLE");
  const hashes=await Promise.all(channels.map(async channel=>
    createHash("sha256").update(new Uint8Array(channel.buffer)).digest("hex")));
  const result={...diagnostic,identity:{
    status:"VERIFIED",encodedSha256:encoded.encodedSha256,
    encodedBytes:encoded.encodedBytes,
    sourceFormat:encoded.format,sourceSampleRate:encoded.sourceSampleRate,
    sourceRateStatus:encoded.sourceRateStatus,
    decodedChannelSha256:hashes,workerChannelSha256:[...hashes],
    decodedSampleRate:48000,workerSampleRate:48000,
    decodedChannels:2,workerChannels:2,
    decodedSamples:8192,workerSamples:8192,
    rateRelationship:"SOURCE_RATE_UNVERIFIED"
  }};
  const {prepareAuralisSourceLineage,getAuralisSourceLineageRejectionCode}=
    await import("../src/lib/mudPreventionDiagnostic.ts");
  assert.equal(getAuralisSourceLineageRejectionCode(result),null);
  const lineage=prepareAuralisSourceLineage(result);
  assert.equal(lineage?.status,"VERIFIED");
  assert.equal(lineage.sourceRateStatus,"UNVERIFIED");
  assert.equal(lineage.sourceSampleRate,null);
  assert.equal(lineage.rateRelationship,"SOURCE_RATE_UNVERIFIED");
  assert.equal(lineage.encodedSha256Status,"CAPTURED_PRIVATE");
  assert.equal(lineage.pcmIdentityStatus,"VERIFIED");
  assert.equal(JSON.stringify(lineage).includes(encoded.encodedSha256),false);
  for(const hash of hashes)assert.equal(JSON.stringify(lineage).includes(hash),false);
  const malformed=patch=>({...result,identity:{...result.identity,...patch}});
  const rejected=[
    [malformed({encodedBytes:0}),"INVALID_ENCODED_BYTE_LENGTH"],
    [malformed({encodedBytes:-1}),"INVALID_ENCODED_BYTE_LENGTH"],
    [malformed({encodedSha256:"untrusted"}),"INVALID_ENCODED_IDENTITY"],
    [malformed({workerChannelSha256:[hashes[0],"0".repeat(64)]}),"PCM_CHANNEL_HASH_MISMATCH"],
    [malformed({decodedSamples:8191}),"PCM_DIMENSIONS_MISMATCH"],
    [malformed({sourceSampleRate:44100}),"SOURCE_RATE_CONTRADICTION"],
    [malformed({rateRelationship:"SAME_RATE"}),"SOURCE_RATE_CONTRADICTION"],
    [{...result,status:"UNAVAILABLE"},"INVALID_ENGINEERING_CONTEXT"],
  ];
  for(const [candidate,expectedReason] of rejected){
    assert.equal(getAuralisSourceLineageRejectionCode(candidate),expectedReason);
    assert.equal(prepareAuralisSourceLineage(candidate),null,
      "Fixed reason visibility must never relax rejection gates");
    assert.equal(expectedReason.includes("sha256"),false);
  }
  // No contents of encoded/decoded hashes, filenames or private errors are reported.
  assert.equal(JSON.stringify(rejected.map(([x])=>getAuralisSourceLineageRejectionCode(x))).includes(hashes[0]),false);
});

test("Stage 3F-14 normal MP3 identity capture stays bounded and score-inert, queued path unchanged",async()=>{
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  const normal=app.slice(app.indexOf("const handleSubmitFile = async"),app.indexOf("const handleSubmitFile = async")+15000);
  assert.match(normal,/const stage3f14Mp3IdentityCandidate =\s*STAGE3D1_AURALIS_EVIDENCE_ENABLED && !a2PilotEnabled &&/);
  assert.match(normal,/\/\\.mp3\$\/i\.test\(selectedFile\.name\)/);
  assert.match(normal,/selectedFile\.size > 0 && selectedFile\.size <= 24 \* 1024 \* 1024/);
  assert.doesNotMatch(normal,/\bstage3f9IdentityCandidate\b/);
  assert.doesNotMatch(normal,/\bisAuralisStage3F9ExactEncodedIdentity\b/);
  assert.match(normal,/prepareAuralisEngineeringEvidence\(result\)/);
  assert.match(normal,/prepareAuralisSourceLineage\(result\)/);
  assert.match(normal,/diagnosticGeneration !== auralisDiagnosticGenerationRef\.current\) return null/);
  assert.match(app,/const queuedMp3Candidate = STAGE3D1_AURALIS_EVIDENCE_ENABLED &&/);
  assert.match(app,/cachedFileForAnalysis\.size <= 24 \* 1024 \* 1024/);
  assert.match(app,/\/\\\.mp3\$\/i\.test\(cachedFileForAnalysis\.name\)/);
  assert.doesNotMatch(app,/\bAURALIS_REVIEWED_79_SCORING_ENABLED\b/);
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_ENABLED\b/);
  assert.doesNotMatch(normal,/formData\.append\("auralisEncodedIdentity"/);
  const {prepareAuralisSourceLineage,prepareAuralisEngineeringEvidence}=await import("../src/lib/mudPreventionDiagnostic.ts");
  assert.equal(prepareAuralisSourceLineage({status:"UNAVAILABLE"}),null);
  assert.equal(prepareAuralisEngineeringEvidence({status:"UNAVAILABLE"}),null);
});


test("Stage 3F-15 Auralis Beta Audit exports actual-style evidence, decision lineage and no score change",async()=>{
  const {getAuralisBetaAuditReportRows}=await import("../src/lib/mudPreventionDiagnostic.ts");
  // Synthetic, score-inert equivalent of the previously exported Carry On
  // statuses/numeric values. The real recording is never analyzed here.
  const secretSha="d".repeat(64),secretReviewer="reviewer-private-753";
  const critique={
    auralisExecution:{status:"AVAILABLE",reason:"VALIDATED_ENGINEERING_EVIDENCE",scoringImpact:"NONE"},
    auralisEngineering:{
      schemaVersion:"auralis-stage3d1-evidence-v1",scoringImpact:"NONE",
      scoringAdapter:{status:"DISABLED_PENDING_STAGE_3D_2",adjustments:[]},
      metrics:{lowToUpperDb:1.37,stereoEvidenceStatus:"MEASURED_NOT_GRADED"},
      observations:[
        "Measured 60–250 Hz energy relative to 500–20,000 Hz: 1.37 dB.",
        "Measured integrated loudness -16.6 LUFS and sample peak -5.3 dBFS. These readings are not a mastering-quality verdict. reviewerId="+secretReviewer
      ],
      reviewerId:secretReviewer
    },
    auralisSourceLineage:{
      status:"VERIFIED",scoringImpact:"NONE",pcmIdentityStatus:"VERIFIED",
      encodedSha256Status:"CAPTURED_PRIVATE",encodedSha256:secretSha,
      sourceFormat:"UNVERIFIED",sourceRateStatus:"UNVERIFIED",sourceSampleRate:null,
      decodedSampleRate:48000,workerSampleRate:48000,
      decodedChannels:2,workerChannels:2,
      decodedSamples:1441152,workerSamples:1441152,rateRelationship:"SOURCE_RATE_UNVERIFIED"
    },
    auralisBetaScoringAudit:{
      schemaVersion:"auralis-stage3e-score-audit-v1",
      status:"INCONCLUSIVE",reason:"MEASURED_NO_APPROVED_QUALITY_GATE",
      measurementDb:1.37,sourceIdentity:"CURRENT_UPLOAD_PCM_VERIFIED",
      pairedSourceAlignment:"UNVERIFIED",independentDefect:"UNKNOWN",artisticIntent:"UNKNOWN",
      geminiMappedSpectralScore:88,geminiScoreStatus:"A2_CANONICAL_CAPTURED",
      serverReturnedSpectralScore:88,serverReturnedScoreStatus:"CAPTURED_POST_SERVER_CAPS",
      legacyDspCap:null,legacyCapStatus:"A2_RECONCILED",legacyCapApplied:false,
      observedFinalSpectralScore:88,observedCommercialReadiness:88,
      scoreLineage:"A2_RECONCILED",candidateCap:null,appliedCap:null,appliedScoreChange:0,
      scoringImpact:"NONE",adjustments:[]
    },
    auralisStage3F1SpectralShadow:{
      schemaVersion:"auralis-stage3f1-spectral-shadow-v1",
      status:"EVIDENCE_ONLY",reason:"NO_INDEPENDENT_VERIFIED_PAIR_POLICY",
      measurementDb:1.37,existingFinalScore:88,existingLegacyCap:null,
      candidateCap:null,hypotheticalSpectralScore:null,hypotheticalCommercialReadiness:null,
      hypotheticalReadinessDelta:null,evidenceScope:"CURRENT_UPLOAD_OBSERVATION_OR_SYNTHETIC_ONLY",
      scoringImpact:"NONE",adjustments:[],appliedCap:null,appliedScoreChange:0,
      reviewerId:secretReviewer
    },
    auralisStage3F5IntegrationPlan:{
      status:"NOT_ELIGIBLE",reason:"NO_TRUSTED_RECONCILED_SHADOW_DECISION",
      scoringImpact:"NONE",adjustments:[],appliedCap:null,appliedScoreChange:0,
      hypotheticalSpectralScore:null,hypotheticalCommercialReadiness:null
    },
    auralisStage3F6Execution:{
      version:"auralis-stage3f6-reviewed79-execution-v1",status:"DISABLED",
      reason:"ACTIVATION_OFF",scoringImpact:"NONE",appliedCap:null,appliedScoreChange:0,
      beforeSpectralScore:null,afterSpectralScore:null,
      beforeCommercialReadiness:null,afterCommercialReadiness:null,
      preAuralisScoreLineage:null
    },
    subMetricsCall1:{spectralMatch:{score:88}},
    scores:{commercialReadiness:88},
    privateReview:{sourceSha256:secretSha,reviewerId:secretReviewer}
  };
  const before=structuredClone(critique);
  const rows=getAuralisBetaAuditReportRows(critique);
  const cells=Object.fromEntries(rows.map(r=>[r.section+"/"+r.field,r.value]));
  assert.equal(cells["Engineering/60-250 Hz / 500-20000 Hz (dB)"],1.37);
  assert.equal(cells["Engineering/Integrated loudness (LUFS)"],-16.6);
  assert.equal(cells["Engineering/Sample peak (dBFS)"],-5.3);
  assert.equal(cells["Source Lineage/PCM identity"],"VERIFIED");
  assert.equal(cells["Source Lineage/Decoded samples/channel"],1441152);
  assert.equal(cells["Source Lineage/Original sample rate (Hz)"],"UNVERIFIED");
  assert.equal(cells["Stage 3E Audit/Canonical Gemini-mapped Spectral Match"],88);
  assert.equal(cells["Stage 3E Audit/A2 score lineage"],"A2_RECONCILED");
  assert.equal(cells["Stage 3F-1 Shadow/Status"],"EVIDENCE_ONLY");
  assert.equal(cells["Stage 3F-1 Shadow/Reason"],"NO_INDEPENDENT_VERIFIED_PAIR_POLICY");
  assert.equal(cells["Stage 3F-1 Shadow/Candidate 79 cap"],"NONE");
  assert.equal(cells["Stage 3F-5 Plan/Status"],"NOT_ELIGIBLE");
  assert.equal(cells["Stage 3F-6 Executor/Status"],"DISABLED");
  assert.equal(cells["Stage 3F-6 Executor/Scoring impact"],"NONE");
  assert.equal(cells["Current Scores/Reported Spectral Match"],88);
  assert.equal(cells["Current Scores/Reported Commercial Readiness"],88);
  assert.equal(cells["Stage 3E Audit/Adjustments count"],0);
  assert.deepEqual(critique,before,"Excel projection cannot mutate scoring or source data");
  const wb=new ExcelJS.Workbook();
  const ws=wb.addWorksheet("Auralis Beta Audit");
  ws.columns=[{header:"Evidence stage",key:"section"},{header:"Field",key:"field"},
    {header:"Captured value",key:"value"}];
  for(const row of rows)ws.addRow(row);
  const bytes=await wb.xlsx.writeBuffer();
  const roundtrip=new ExcelJS.Workbook();await roundtrip.xlsx.load(bytes);
  const text=JSON.stringify(roundtrip.getWorksheet("Auralis Beta Audit").getSheetValues());
  assert.match(text,/CURRENT_UPLOAD_PCM_VERIFIED/);
  assert.match(text,/ACTIVATION_OFF/);
  for(const secret of [secretSha,secretReviewer,"sourceSha256","reviewerId","privateReview"])
    assert.equal(text.includes(secret),false,"Public workbook leaked a private value or label");
  const source=await readFile(new URL("../src/components/CritiqueDisplay.tsx",import.meta.url),"utf8");
  assert.match(source,/workbook\.addWorksheet\("Auralis Beta Audit"/);
  assert.match(source,/getAuralisBetaAuditReportRows\(critique\)/);
  assert.match(source,/wsSourceDiagnostics\.addRow/,"Existing Source Diagnostics must remain");
});

test("Stage 3F-15 unavailable and malicious critique content fail closed in Excel",async()=>{
  const {getAuralisBetaAuditReportRows}=await import("../src/lib/mudPreventionDiagnostic.ts");
  const leak='=HYPERLINK("https://private.example","secret")';
  const critique={
    auralisExecution:{status:leak,reason:leak,scoringImpact:"NONE",
      workerFailureCode:leak},
    auralisEngineering:{schemaVersion:"auralis-stage3d1-evidence-v1",
      metrics:{lowToUpperDb:NaN,stereoEvidenceStatus:leak},
      scoringAdapter:{status:leak,adjustments:[leak]},
      observations:[leak,"Measured integrated loudness 1 LUFS and sample peak 1 dBFS. Invalid caption. "+leak]},
    auralisSourceLineage:{status:"UNVERIFIED",pcmIdentityStatus:leak,
      sourceFormat:leak,sourceRateStatus:leak,encodedSha256:leak},
    auralisBetaScoringAudit:{status:"UNAVAILABLE",reason:"NO_VALIDATED_ENGINEERING_OBSERVATION",
      geminiMappedSpectralScore:Infinity,legacyCapStatus:"NOT_CAPTURED",
      scoreLineage:"UNVERIFIED",scoringImpact:"NONE",adjustments:[]},
    auralisStage3F1SpectralShadow:{status:"ABSTAIN",reason:leak,candidateCap:null,
      scoringImpact:"NONE",adjustments:[]},
    auralisStage3F5IntegrationPlan:{status:leak,reason:leak,scoringImpact:"NONE"},
    auralisStage3F6Execution:{status:"DISABLED",reason:"ACTIVATION_OFF",scoringImpact:"NONE"},
    subMetricsCall1:{spectralMatch:{score:88}},scores:{commercialReadiness:88}
  };
  const before=structuredClone(critique);
  const rows=getAuralisBetaAuditReportRows(critique);
  const cells=Object.fromEntries(rows.map(r=>[r.section+"/"+r.field,r.value]));
  assert.equal(cells["Execution/Worker status"],"NOT_CAPTURED");
  assert.equal(cells["Engineering/60-250 Hz / 500-20000 Hz (dB)"],"NOT_CAPTURED");
  assert.equal(cells["Engineering/Integrated loudness (LUFS)"],"NOT_CAPTURED");
  assert.equal(cells["Stage 3E Audit/Canonical Gemini-mapped Spectral Match"],"NOT_CAPTURED");
  assert.equal(cells["Stage 3E Audit/Existing DSP cap"],"NOT_CAPTURED");
  assert.equal(cells["Stage 3F-1 Shadow/Reason"],"NOT_CAPTURED");
  assert.equal(cells["Stage 3F-6 Executor/Status"],"DISABLED");
  assert.equal(cells["Current Scores/Reported Spectral Match"],88);
  assert.deepEqual(critique,before);
  const payload=JSON.stringify(rows);
  assert.equal(payload.includes(leak),false,"Formulas, tokens and arbitrary reasons must not be exported");
  assert.ok(rows.every(row=>typeof row.value==="number"||typeof row.value==="string"));
  assert.ok(rows.every(row=>typeof row.value!=="number"||Number.isFinite(row.value)));
});


test("SonicLens saved Mix Balance profile: measured 1.9k boost and 5.2k notch are separable without scoring",async()=>{
  const {measureSonicLensSavedMasterEq,isValidSonicLensSavedMasterEq,
    SONICLENS_SAVED_EQ_VERSION}=await import("../src/lib/liveAudioAnalyzer.ts");
  const rate=48000,n=48000,pristine=new Float32Array(n),custom=new Float32Array(n);
  const lift=Math.pow(10,3/20),dip=Math.pow(10,-2/20);
  for(let i=0;i<n;i++){
    const t=i/rate,mid=.16*Math.sin(2*Math.PI*1900*t),
      presence=.16*Math.sin(2*Math.PI*5200*t);
    pristine[i]=mid+presence;
    custom[i]=mid*lift+presence*dip;
  }
  const beforeP=pristine.slice(),beforeC=custom.slice();
  const a=measureSonicLensSavedMasterEq([pristine,pristine],rate);
  const b=measureSonicLensSavedMasterEq([custom,custom],rate);
  assert.ok(isValidSonicLensSavedMasterEq(a));
  assert.ok(isValidSonicLensSavedMasterEq(b));
  assert.equal(a.schemaVersion,SONICLENS_SAVED_EQ_VERSION);
  assert.deepEqual([a.status,a.scoringImpact,a.sourceIdentity,a.units,a.fftSize,
    a.hopSize,a.window,a.sampleRateHz,a.channels,a.bands.length],
    ["AVAILABLE","NONE","LOCALLY_DECODED_PCM_AT_ANALYSIS","dBFS_PER_HZ",
      8192,4096,"PERIODIC_HANN",48000,2,96]);
  const near=hz=>a.bands.reduce((best,band,i)=>
    Math.abs(Math.log(band.centerHz/hz))<
    Math.abs(Math.log(a.bands[best].centerHz/hz))?i:best,0);
  const delta=hz=>b.bands[near(hz)].dbfsPerHz-a.bands[near(hz)].dbfsPerHz;
  assert.ok(Math.abs(delta(1900)-3)<.6,"Measured mid power density should rise by ~3 dB");
  assert.ok(Math.abs(delta(5200)+2)<.6,"Measured 5.2k power density should fall by ~2 dB");
  assert.equal(a.eligibleFrames,a.sampledFrames);
  assert.ok(a.binResolutionHz>5&&a.binResolutionHz<6);
  assert.deepEqual(pristine,beforeP,"Pristine PCM unchanged");
  assert.deepEqual(custom,beforeC,"Modified PCM unchanged");
  const serialized=JSON.parse(JSON.stringify(a));
  assert.ok(isValidSonicLensSavedMasterEq(serialized),
    "Profile must survive JSON storage and reopen without the MP3");
  assert.ok(JSON.stringify(serialized).length<24000,"Saved measurements stay compact");
  assert.equal(Object.hasOwn(a,"score"),false);
  assert.equal(Object.hasOwn(a,"adjustments"),false);
  assert.equal(Object.hasOwn(a,"referenceEncodedSha256"),false);
});

test("SonicLens Mix Balance saved report fails closed: no old 7-band fallback, malformed records rejected",async()=>{
  const {measureSonicLensSavedMasterEq,isValidSonicLensSavedMasterEq}=await import("../src/lib/liveAudioAnalyzer.ts");
  const zeros=new Float32Array(8192);
  const profile=measureSonicLensSavedMasterEq([zeros],48000);
  assert.ok(isValidSonicLensSavedMasterEq(profile));
  assert.ok(profile.bands.every(b=>b.dbfsPerHz===null),
    "Silent samples are null rather than a fabricated decibel curve");
  assert.equal(isValidSonicLensSavedMasterEq(undefined),false);
  assert.equal(isValidSonicLensSavedMasterEq({calculatedBassBandEnergy:74,
    calculatedCoreMidsBandEnergy:46,calculatedPresenceBandEnergy:11}),false);
  for(const invalid of [
    {...profile,status:"UNVERIFIED"},
    {...profile,scoringImpact:"DOWNWARD"},
    {...profile,sourceIdentity:"HISTORICAL_UNVERIFIED"},
    {...profile,sampleRateHz:32000},
    {...profile,bands:profile.bands.slice(0,7)},
    {...profile,bands:profile.bands.map((b,i)=>i===45?{...b,dbfsPerHz:NaN}:b)},
    {...profile,bands:profile.bands.map((b,i)=>i===55?{...b,centerHz:5200}:b)},
    {...profile,bands:profile.bands.map((b,i)=>i===12?{...b,bins:-1}:b)},
  ])assert.equal(isValidSonicLensSavedMasterEq(invalid),false);
  assert.throws(()=>measureSonicLensSavedMasterEq([new Float32Array(8191)],48000),RangeError);
  assert.throws(()=>measureSonicLensSavedMasterEq([new Float32Array(8192)],22050),RangeError);
  assert.throws(()=>measureSonicLensSavedMasterEq([
    new Float32Array(8192),new Float32Array(8193)],48000),RangeError);
  const bad=new Float32Array(8192);bad[100]=Number.NaN;
  assert.throws(()=>measureSonicLensSavedMasterEq([bad],48000),RangeError);
});


test("SonicLens measured Mix Balance survives the screenshot-faithful Boston HSR view",async()=>{
  const [display,studio,app,server]=await Promise.all([
    readFile(new URL("../src/components/CritiqueDisplay.tsx",import.meta.url),"utf8"),
    readFile(new URL("../src/components/EngineeringStudioPage.tsx",import.meta.url),"utf8"),
    readFile(new URL("../src/App.tsx",import.meta.url),"utf8"),
    readFile(new URL("../server.ts",import.meta.url),"utf8"),
  ]);
  const mix=display.split('      case "mix":\n        return (')[1]?.split('      case "flow":')[0];
  assert.ok(mix);
  assert.match(mix,/SonicLensMixBalanceReport profile=\{critique.auralisMasterEqProfile\}/);
  assert.doesNotMatch(mix,/Comparative Spectral Blueprint|Target "Successful" Modern Indie Hit|Delta \+1\.8dB|Delta -0\.5dB/);
  assert.match(display,/Measured spectrum unavailable for this saved report/);
  assert.doesNotMatch(display,/Paired EQ difference: UNAVAILABLE/);
  assert.match(studio,/hsrSpectrum\.rawPath/);
  assert.match(studio,/View Surgical DAW Guidance in Checklist/);
  assert.doesNotMatch(studio,/SonicLensMixBalanceReport|SonicLensMasterEqPanel/);
  const direct=app.split("  const handleSubmitFile = async () => {")[1]
    ?.split("  const analyzeInternalBatchFile = async (")[0];
  assert.ok(direct);
  assert.doesNotMatch(direct,/\b(?:executeAuralisReviewed79Score|evaluateAuralisStage3F1SpectralShadow|resolveAuralisReviewedRealShadowContext|planAuralisReviewed79ScoreIntegration|authorizeAuralisReviewed79Execution)\s*\(/);
  assert.ok(direct.indexOf("applyProductionFinishGuardrail(overriddenCritique, liveMetrics)") < direct.indexOf("if (savedMasterEq) overriddenCritique.auralisMasterEqProfile"));
  assert.match(app,/measureSonicLensSavedMasterEq/);
  assert.doesNotMatch(app,/\bAURALIS_REVIEWED_79_SCORING_ENABLED\b/);
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_ENABLED\b/);
  assert.doesNotMatch(server,/SonicLensMixBalanceReport|measureSonicLensSavedMasterEq/);
});


test("Boston-reference HSR retains original five advisory sources and checklist while removing sliders",async()=>{
  const [studio,display]=await Promise.all([
    readFile(new URL("../src/components/EngineeringStudioPage.tsx",import.meta.url),"utf8"),
    readFile(new URL("../src/components/CritiqueDisplay.tsx",import.meta.url),"utf8"),
  ]);
  const view=studio.split("{/* VIEW 1: Boston-reference Harmonic Spectral Resolution.")[1]
    ?.split("{/* VIEW 2: Signal & Levels */}")[0];
  assert.ok(view,"One screenshot-faithful HSR view must precede Signal");
  assert.match(view,/Harmonic Spectral Resolution Curve/);
  assert.match(view,/h-\[470px\]/);
  assert.match(view,/hsrSpectrum\.rawPath/);
  assert.match(view,/hsrBands\.map\(\(band,index\)=>\(/);
  assert.match(view,/setSelectedHsrBand\(index\)/);
  assert.match(view,/aria-label="Selected frequency band analysis"/);
  assert.match(view,/View Surgical DAW Guidance in Checklist/);
  assert.doesNotMatch(view,/type="range"|Acoustic EQ Solver|Autocorrect Resonance|spectrumVerticalView|SonicLens measurement details|EQ Correction Detail/);
  assert.doesNotMatch(view,/Objective engineering evidence|Auralis measured spectral tilt|Provisional legacy|hypothetical gain/);
  const gen=studio.split("const generateHarmonicNodes = () => {")[1]
    ?.split("    setHarmonicNodes(derivedNodes);")[0];
  assert.ok(gen);
  for(const id of ["sub-rumble","muddy-mids","boxy-color","harsh-presence","air-texture"])
    assert.ok(gen.includes('id: "'+id+'"'),"Original DAW/checklist node retained: "+id);
  assert.match(studio,/sourceNodeId: node\.id/);
  assert.match(studio,/id=\{item\.sourceNodeId \? \`checklist-item-\$\{item\.sourceNodeId\}\` : undefined\}/);
  assert.match(display,/export function SonicLensMixBalanceReport/);
  assert.match(display,/isValidSonicLensSavedMasterEq\(profile\)/);
});

test("SonicLens studio reads only JSON-persisted validated profile; malformed and legacy records stay unavailable",async()=>{
  const {measureSonicLensSavedMasterEq,isValidSonicLensSavedMasterEq}=await import("../src/lib/liveAudioAnalyzer.ts");
  const n=16384,signal=new Float32Array(n);
  for(let i=0;i<n;i++)signal[i]=.14*Math.sin(2*Math.PI*5200*i/48000);
  const profile=measureSonicLensSavedMasterEq([signal],48000);
  const saved=JSON.parse(JSON.stringify(profile));
  assert.equal(isValidSonicLensSavedMasterEq(saved),true);
  assert.equal(saved.scoringImpact,"NONE");
  assert.equal(saved.bands.length,96);
  for(const unsupported of [
    null,{},undefined,
    {calculatedBassBandEnergy:70,calculatedCoreMidsBandEnergy:48},
    {...saved,sourceIdentity:"HISTORICAL_UNVERIFIED"},
    {...saved,scoringImpact:"DOWNWARD"},
    {...saved,sampledFrames:193},
    {...saved,bands:saved.bands.slice(0,7)},
    {...saved,bands:saved.bands.map((b,i)=>i===40?{...b,dbfsPerHz:Infinity}:b)}
  ]){
    assert.equal(isValidSonicLensSavedMasterEq(unsupported),false);
  }
  const display=await readFile(new URL("../src/components/CritiqueDisplay.tsx",import.meta.url),"utf8");
  assert.match(display,/Measured spectrum unavailable for this saved report/);
  assert.match(display,/No synthetic curve, genre target, or/);
  assert.doesNotMatch(display,/Paired EQ difference: UNAVAILABLE/);
});


test("SonicLens measurement-only 96-band profile keeps legitimate null bins across JSON persistence",async()=>{
  const {measureSonicLensSavedMasterEq,isValidSonicLensSavedMasterEq}=await import("../src/lib/liveAudioAnalyzer.ts");
  const signal=new Float32Array(32768);
  for(let i=0;i<signal.length;i++)signal[i]=.1*Math.sin(2*Math.PI*550*i/48000);
  const profile=measureSonicLensSavedMasterEq([signal],48000);
  assert.equal(profile.bands.length,96);
  assert.ok(profile.bands.some(b=>b.bins===0&&b.dbfsPerHz===null),
    "Legitimate FFT bin gaps must be represented explicitly as null");
  const persisted=JSON.parse(JSON.stringify(profile));
  assert.equal(isValidSonicLensSavedMasterEq(persisted),true);
  assert.ok(persisted.bands.some(b=>Object.hasOwn(b,"dbfsPerHz")&&b.dbfsPerHz===null));
  const legacyScrubbed=JSON.parse(JSON.stringify(profile,(_key,value)=>value===null?undefined:value));
  assert.equal(isValidSonicLensSavedMasterEq(legacyScrubbed),false,
    "General null-stripping is incompatible with the validated profile schema");
});

test("SonicLens cache owner and profile-only persistence paths fail closed and preserve existing critique",async()=>{
  const source=await readFile(new URL("../src/firebase.ts",import.meta.url),"utf8");
  const sanitizer=source.split("const deepCleanFirestoreObject = (val: any): any => {")[1]
    ?.split("// 6. Save or Update User Track")[0];
  assert.ok(sanitizer,"Existing report serialization must still be present");
  assert.match(sanitizer,/if \(isValidSonicLensSavedMasterEq\(val\)\) return val;/,
    "Only validated SonicLens profiles may bypass general null sanitization");
  assert.match(sanitizer,/if \(val === null \|\| val === undefined\)/,
    "Historical null cleaner remains active for all unrelated fields");
  const lookup=source.split("export const getVerifiedAnalyzedMp3ForSonicLens = async (")[1]
    ?.split("export const saveValidatedSonicLensProfileForTrack = async (")[0];
  const save=source.split("export const saveValidatedSonicLensProfileForTrack = async (")[1]
    ?.split("// 7. Update Track")[0];
  assert.ok(lookup&&save,"Dedicated cache profile helpers must exist");
  assert.match(lookup,/authInstance\?\.currentUser\?\.uid !== ownerId/);
  assert.match(lookup,/getDocFromServer\(doc\(dbInstance, "tracks", trackId\)\)/);
  assert.match(lookup,/track\.id === trackId && record\.userId === ownerId|record\.id === trackId && record\.userId === ownerId/);
  assert.match(lookup,/record\.status === "analyzed" && record\.format === "MP3"/);
  assert.match(lookup,/!!record\.critique/);
  assert.doesNotMatch(lookup,/fetchUserTracks\(|saveUserTrack\(|convertedMp3Url|uploadConvertedAudio/);
  assert.match(save,/isValidSonicLensSavedMasterEq\(profile\)/);
  assert.match(save,/getVerifiedAnalyzedMp3ForSonicLens\(trackId, ownerId\)/);
  assert.match(save,/track\.name !== expectedFileName/);
  assert.match(save,/updateDoc\(doc\(dbInstance, "tracks", trackId\), \{\s*"critique\.auralisMasterEqProfile": profile,/);
  assert.doesNotMatch(save,/deepCleanFirestoreObject\s*\(|setDoc\(|saveUserTrack\(/);
  assert.match(save,/critique: \{ \.\.\.tracks\[index\]\.critique!, auralisMasterEqProfile: profile \}/);
  assert.match(save,/window\.localStorage\.setItem\(LOCAL_TRACKS_KEY, JSON\.stringify\(tracks\)\)/);
});


test("SonicLens explicit exact-cached-MP3 measurement remains opt-in outside Boston HSR plotting",async()=>{
  const [app,studio]=await Promise.all([
    readFile(new URL("../src/App.tsx",import.meta.url),"utf8"),
    readFile(new URL("../src/components/EngineeringStudioPage.tsx",import.meta.url),"utf8"),
  ]);
  const measure=app.split("const handleMeasureCachedSpectrum = async (): Promise<string> => {")[1]
    ?.split("  const handleStartReview = () => {")[0];
  assert.ok(measure);
  assert.match(measure,/cachedSpectrumBusyRef\.current/);
  assert.match(measure,/getVerifiedAnalyzedMp3ForSonicLens\(trackId, ownerId\)/);
  assert.match(measure,/await getLocalFile\(trackId\)/);
  assert.match(measure,/cachedFile\.name !== track\.name/);
  assert.match(measure,/cachedFile\.size > 24 \* 1024 \* 1024/);
  assert.match(measure,/await decodeAudioFile\(cachedFile\)/);
  assert.match(measure,/measureSonicLensSavedMasterEq\(/);
  assert.match(measure,/isValidSonicLensSavedMasterEq\(profile\)/);
  assert.match(measure,/await saveValidatedSonicLensProfileForTrack\(trackId, ownerId, track\.name, profile\)/);
  assert.doesNotMatch(measure,/\b(?:handleSubmitFile|handleAuditQueuedTrack|handleStartReview|computeMixBalanceScore|executeAuralisReviewed79Score|analyzeAudioBuffer|analyzeEngineeringDiagnosticsInWorker|decodeAudioUrl|fetch)\s*\(/);
  assert.match(app,/onMeasureCachedSpectrum=\{handleMeasureCachedSpectrum\}/);
  const view=studio.split("VIEW 1: Boston-reference Harmonic Spectral Resolution.")[1]
    ?.split("VIEW 2: Signal & Levels")[0];
  assert.ok(view);
  assert.match(view,/!hsrSpectrum && !!trackInfo\?\.id && !!onMeasureCachedSpectrum/);
  assert.match(view,/onClick=\{handleCachedSpectrumClick\}/);
  assert.match(view,/disabled=\{cachedSpectrumMeasuring\}/);
  assert.match(view,/Measure cached spectrum/);
  assert.doesNotMatch(view,/\b(?:decodeAudioFile|measureSonicLensSavedMasterEq|handleAuditQueuedTrack|handleSubmitFile)\s*\(/);
  assert.doesNotMatch(app,/\bAURALIS_REVIEWED_79_SCORING_ENABLED\b/);
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_ENABLED\b/);
});

test("SonicLens measured spectrum drives interactive EQ preview without changing measured evidence",async()=>{
  const {measureSonicLensSavedMasterEq,buildSonicLensInteractiveEqPreview}=await import("../src/lib/liveAudioAnalyzer.ts");
  const pcm=new Float32Array(32768);
  for(let i=0;i<pcm.length;i++)pcm[i]=.17*Math.sin(2*Math.PI*330*i/48000)+.04*Math.sin(2*Math.PI*3900*i/48000);
  const profile=measureSonicLensSavedMasterEq([pcm],48000);
  const original=JSON.stringify(profile);
  const five=[
    {frequencyHz:28,dbOffset:1.2,completion:0},
    {frequencyHz:220,dbOffset:3,completion:0},
    {frequencyHz:580,dbOffset:2.8,completion:0},
    {frequencyHz:4400,dbOffset:2,completion:0},
    {frequencyHz:14500,dbOffset:-1.8,completion:0},
  ];
  const baseline=buildSonicLensInteractiveEqPreview(profile,five);
  assert.ok(baseline,"Validated saved PCM must produce measured interactive plot");
  assert.equal(baseline.rawPath,baseline.adjustedPath,"Zero slider inputs preserve exact measured curve");
  assert.ok(baseline.finiteBandCount>60&&baseline.finiteBandCount<96);
  assert.ok((baseline.rawPath.match(/M/g)||[]).length>=2,"Null band gaps remain disconnected");
  assert.equal(baseline.xForFrequency(20),30);
  assert.equal(baseline.xForFrequency(20000),850);
  assert.equal(baseline.measuredYAtFrequency(10),null);
  const full=buildSonicLensInteractiveEqPreview(profile,five.map((f,i)=>i===3?{...f,completion:1}:f));
  assert.equal(full.rawPath,baseline.rawPath,"No slider changes may alter measured baseline");
  assert.notEqual(full.adjustedPath,baseline.adjustedPath,"Slider applies a visible hypothetical change");
  assert.equal(JSON.stringify(profile),original,"No saved evidence mutations");
  const half=buildSonicLensInteractiveEqPreview(profile,five.map((f,i)=>i===3?{...f,completion:0.5}:f));
  assert.notEqual(half.adjustedPath,full.adjustedPath);
  assert.notEqual(half.adjustedPath,baseline.adjustedPath);
});

test("SonicLens interactive EQ projection fails closed on invalid provenance, coverage or correction",async()=>{
  const {measureSonicLensSavedMasterEq,buildSonicLensInteractiveEqPreview}=await import("../src/lib/liveAudioAnalyzer.ts");
  const pcm=new Float32Array(16384);
  for(let i=0;i<pcm.length;i++)pcm[i]=.25*Math.sin(2*Math.PI*1200*i/48000);
  const profile=measureSonicLensSavedMasterEq([pcm],48000);
  const corrections=[{frequencyHz:1200,dbOffset:2,completion:0.3}];
  for(const source of [null,{},undefined,
    {...profile,sourceIdentity:"HISTORICAL_UNVERIFIED"},
    {...profile,scoringImpact:"DOWNWARD"},
    {...profile,bands:profile.bands.slice(0,95)},
    {...profile,bands:profile.bands.map(b=>({...b,dbfsPerHz:null}))},
  ]) assert.equal(buildSonicLensInteractiveEqPreview(source,corrections),null);
  for(const bad of [
    [{frequencyHz:1200,dbOffset:2,completion:1.1}],
    [{frequencyHz:1200,dbOffset:2,completion:-0.1}],
    [{frequencyHz:NaN,dbOffset:2,completion:0}],
    [{frequencyHz:1200,dbOffset:Infinity,completion:0}],
    [{frequencyHz:1200,dbOffset:25,completion:1}],
    Array.from({length:6},()=>({frequencyHz:1200,dbOffset:1,completion:0})),
  ])assert.equal(buildSonicLensInteractiveEqPreview(profile,bad),null);
});


test("Boston HSR uses saved validated master bins with no simulated EQ overlay",async()=>{
  const [studio,analyzer,app,display]=await Promise.all([
    readFile(new URL("../src/components/EngineeringStudioPage.tsx",import.meta.url),"utf8"),
    readFile(new URL("../src/lib/liveAudioAnalyzer.ts",import.meta.url),"utf8"),
    readFile(new URL("../src/App.tsx",import.meta.url),"utf8"),
    readFile(new URL("../src/components/CritiqueDisplay.tsx",import.meta.url),"utf8"),
  ]);
  assert.match(studio,/buildSonicLensInteractiveEqPreview\(critique\?\.auralisMasterEqProfile, \[\]\)/);
  assert.match(studio,/summarizeSonicLensMeasuredOverview\(critique\?\.auralisMasterEqProfile\)/);
  assert.match(studio,/hsrSpectrum\.rawPath/);
  assert.match(studio,/hsrFilledSegments/);
  assert.match(studio,/positions\.length<2/);
  assert.doesNotMatch(studio,/hsrSpectrum\.measuredYAtFrequency\(hz\)/);
  assert.match(studio,/hsrOverview\?\.bands/);
  assert.doesNotMatch(studio,/measuredInteractiveEq|onChange=\{handleCorrectionChange\}|getSimulatedPath/);
  for(const id of ["sub-rumble","muddy-mids","boxy-color","harsh-presence","air-texture"])
    assert.ok(studio.includes('id: "'+id+'"'));
  assert.match(analyzer,/if\s*\(!isValidSonicLensSavedMasterEq\(profile\)/);
  assert.match(analyzer,/if \(band\.bins===0 \|\| band\.dbfsPerHz===null\)\{connected=false;continue;\}/);
  assert.match(display,/SonicLens display only · scoringImpact NONE/);
  assert.doesNotMatch(app,/\bAURALIS_REVIEWED_79_SCORING_ENABLED\b/);
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_ENABLED\b/);
});

test("SonicLens gain-only EQ detail uses a real +/-6 dB hypothetical axis and preserves measured spectrum",async()=>{
  const {measureSonicLensSavedMasterEq,buildSonicLensInteractiveEqPreview}=await import("../src/lib/liveAudioAnalyzer.ts");
  const pcm=new Float32Array(32768);
  for(let i=0;i<pcm.length;i++)pcm[i]=0.14*Math.sin(2*Math.PI*330*i/48000);
  const profile=measureSonicLensSavedMasterEq([pcm],48000);
  const serialized=JSON.stringify(profile);
  const five=[
    {frequencyHz:40,dbOffset:-2,completion:0},
    {frequencyHz:265,dbOffset:2.1,completion:0},
    {frequencyHz:580,dbOffset:2.8,completion:0},
    {frequencyHz:3800,dbOffset:2,completion:0},
    {frequencyHz:14500,dbOffset:-0.5,completion:0},
  ];
  const zero=buildSonicLensInteractiveEqPreview(profile,five);
  assert.ok(zero);
  assert.equal(zero.gainDetailYForDb(6),22);
  assert.equal(zero.gainDetailYForDb(0),110);
  assert.equal(zero.gainDetailYForDb(-6),198);
  assert.equal(zero.gainDetailYForDb(6.001),null);
  assert.equal(zero.gainDetailYForDb(-6.001),null);
  assert.equal(zero.gainDetailOutOfRange,false);
  assert.ok(zero.gainDetailPath?.startsWith("M30.00 110.00"));
  assert.equal(zero.gainAtFrequency(40),0);
  assert.equal(zero.gainAtFrequency(2),null);
  const half=buildSonicLensInteractiveEqPreview(profile,five.map((c,i)=>i===0?{...c,completion:0.5}:c));
  assert.ok(half);
  assert.equal(half.gainDetailOutOfRange,false);
  assert.ok(Math.abs(half.gainAtFrequency(40)-1)<1e-10,"Negative offset becomes positive simulated boost");
  assert.notEqual(half.gainDetailPath,zero.gainDetailPath);
  assert.equal(half.rawPath,zero.rawPath,"Measured dBFS/Hz source must never move with slider");
  const full=buildSonicLensInteractiveEqPreview(profile,five.map((c,i)=>i===0?{...c,completion:1}:c));
  assert.ok(full);
  assert.ok(Math.abs(full.gainAtFrequency(40)-2)<1e-10);
  assert.notEqual(full.gainDetailPath,half.gainDetailPath);
  assert.equal(full.rawPath,zero.rawPath);
  assert.equal(JSON.stringify(profile),serialized,"No mutation of stored spectral evidence");
});

test("SonicLens gain-only detail labels unpopulated FFT bands and does not clip out-of-range gains",async()=>{
  const {measureSonicLensSavedMasterEq,buildSonicLensInteractiveEqPreview}=await import("../src/lib/liveAudioAnalyzer.ts");
  const pcm=new Float32Array(32768);
  for(let i=0;i<pcm.length;i++)pcm[i]=0.12*Math.sin(2*Math.PI*520*i/48000);
  const profile=measureSonicLensSavedMasterEq([pcm],48000);
  const normal=buildSonicLensInteractiveEqPreview(profile,[{frequencyHz:580,dbOffset:2,completion:0.5}]);
  assert.ok(normal);
  const empty=profile.bands.filter(b=>b.bins===0||b.dbfsPerHz===null);
  assert.ok(empty.length>0,"Synthetic signal has legitimate zero-bin bands");
  assert.equal(normal.gainDetailUnmeasuredRanges.length,empty.length);
  assert.ok(normal.gainDetailUnmeasuredRanges.every(r=>Number.isFinite(r.x)&&r.width>0));
  assert.equal(normal.hasMeasuredBinAtFrequency(empty[0].centerHz),false);
  const populated=profile.bands.find(b=>b.bins>0&&b.dbfsPerHz!==null);
  assert.ok(populated);
  assert.equal(normal.hasMeasuredBinAtFrequency(populated.centerHz),true);
  const excessive=buildSonicLensInteractiveEqPreview(profile,[{frequencyHz:580,dbOffset:12,completion:1}]);
  assert.ok(excessive);
  assert.equal(excessive.gainDetailOutOfRange,true);
  assert.equal(excessive.gainDetailPath,null,"Never draw a clipped gain transfer line");
  assert.equal(excessive.gainAtFrequency(580),-12,"The numeric hypothetical value stays truthful");
  assert.equal(excessive.rawPath,normal.rawPath);
  for(const bad of [null,{},undefined,{...profile,scoringImpact:"DOWNWARD"},
    {...profile,sourceIdentity:"HISTORICAL_UNVERIFIED"}]){
    assert.equal(buildSonicLensInteractiveEqPreview(bad,[]),null);
  }
});


test("Boston HSR displays exactly one plotted master spectrum, six inside-plot cards and one selected panel",async()=>{
  const [studio,app,display,server]=await Promise.all([
    readFile(new URL("../src/components/EngineeringStudioPage.tsx",import.meta.url),"utf8"),
    readFile(new URL("../src/App.tsx",import.meta.url),"utf8"),
    readFile(new URL("../src/components/CritiqueDisplay.tsx",import.meta.url),"utf8"),
    readFile(new URL("../server.ts",import.meta.url),"utf8"),
  ]);
  const view=studio.split("VIEW 1: Boston-reference Harmonic Spectral Resolution.")[1]
    ?.split("VIEW 2: Signal & Levels")[0];
  assert.ok(view);
  const headerPos=view.indexOf("Harmonic Spectral Resolution Curve");
  const explainerPos=view.indexOf("This graph shows how sound energy is distributed");
  const plotPos=view.indexOf('className="overflow-x-auto rounded-md');
  assert.ok(headerPos>=0&&headerPos<explainerPos&&explainerPos<plotPos,
    "Two-sentence measured-spectrum explainer sits below the HSR header and above the chart");
  assert.match(view,/as measured by Auralis SonicLens\. Each frequency box shows/);
  assert.match(view,/the graph describes the recording, not an EQ setting or a judgment of its quality/);
  assert.match(studio,/const hsrDescription=selectedHsrBand===1/);
  assert.match(studio,/const hsrRecommendation=selectedHsrBand===1/);
  assert.match(view,/viewBox="0 0 880 470"/);
  assert.match(view,/h-\[470px\] min-w-\[880px\]/);
  assert.match(view,/hsr-boston-purple-fill/);
  assert.match(view,/hsr-boston-white-line/);
  assert.match(view,/className="absolute bottom-7 z-10 min-w-0 px-0\.5"/);
  assert.match(view,/role="group"\s+aria-label="Select a frequency band/);
  assert.match(view,/hsrBands\.map\(\(band,index\)=>\(/);
  assert.match(view,/onClick=\{\(\)=>setSelectedHsrBand\(index\)\}/);
  assert.match(view,/selectedHsrBand===index/);
  assert.match(view,/Frequency Region:/);
  assert.match(view,/aria-live="polite" aria-label="Selected frequency band analysis"/);
  assert.match(view,/\{hsrDescription\}/);
  assert.match(view,/\{hsrRecommendation\}/);
  assert.match(view,/View Surgical DAW Guidance in Checklist/);
  assert.doesNotMatch(view,/type="range"|Lightbulb|hypothetical correction|Acoustic EQ Solver|SonicLens measurement details|spectrumVerticalView|Provisional legacy|spectral tilt/);
  assert.doesNotMatch(studio,/SonicLensMixBalanceReport/);
  assert.match(display,/SonicLensMixBalanceReport profile=\{critique\.auralisMasterEqProfile\}/);
  assert.match(server,/lowEnd\.sourceVerification/);
  assert.doesNotMatch(app,/\bAURALIS_REVIEWED_79_SCORING_ENABLED\b/);
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_ENABLED\b/);
});

test("Auralis six-band overview uses linear represented FFT power without inventing targets",async()=>{
  const {measureSonicLensSavedMasterEq,summarizeSonicLensMeasuredOverview,
    SONICLENS_SIX_BAND_NAMES}=await import("../src/lib/liveAudioAnalyzer.ts");
  const pcm=new Float32Array(32768);
  for(let i=0;i<pcm.length;i++)pcm[i]=0.26*Math.sin(2*Math.PI*110*i/48000)+
    0.02*Math.sin(2*Math.PI*6000*i/48000);
  const profile=measureSonicLensSavedMasterEq([pcm],48000);
  const snapshot=JSON.stringify(profile);
  const overview=summarizeSonicLensMeasuredOverview(profile);
  assert.ok(overview);
  assert.equal(overview.status,"AVAILABLE");
  assert.equal(overview.scoringImpact,"NONE");
  assert.equal(overview.bands.length,6);
  assert.deepEqual(overview.bands.map(b=>b.name),SONICLENS_SIX_BAND_NAMES);
  assert.ok(overview.bands.every(b=>b.coveragePct>=0&&b.coveragePct<=100));
  assert.ok(overview.bands.every(b=>b.status==="UNAVAILABLE"?
    b.powerSharePct===null : b.powerSharePct!==null&&b.powerSharePct>=0&&b.powerSharePct<=100));
  const total=overview.bands.reduce((s,b)=>s+(b.powerSharePct??0),0);
  assert.ok(Math.abs(total-100)<1e-6,"Measured linear fractions sum to 100%");
  assert.ok((overview.bands[1].powerSharePct??0)>(overview.bands[4].powerSharePct??0),
    "Strong 110Hz input should dominate over faint high-frequency input");
  assert.equal(JSON.stringify(profile),snapshot,"Pure summary never modifies audio evidence");
  const scaled=measureSonicLensSavedMasterEq([Float32Array.from(pcm,x=>x*0.5)],48000);
  const lower=summarizeSonicLensMeasuredOverview(scaled);
  assert.ok(lower);
  for(let i=0;i<6;i++)assert.ok(
    Math.abs((overview.bands[i].powerSharePct??0)-(lower.bands[i].powerSharePct??0))<0.1,
    "A fixed amplitude change cannot alter a normalized spectral share");
  assert.equal(summarizeSonicLensMeasuredOverview(null),null);
  assert.equal(summarizeSonicLensMeasuredOverview({...profile,bands:profile.bands.slice(0,95)}),null);
  assert.equal(summarizeSonicLensMeasuredOverview({...profile,sourceIdentity:"UNVERIFIED"}),null);
});

test("Auralis measured spectral tilt is coverage/fit-gated and never a genre verdict",async()=>{
  const {measureSonicLensSavedMasterEq,summarizeSonicLensMeasuredOverview}=await import("../src/lib/liveAudioAnalyzer.ts");
  const pcm=new Float32Array(32768);
  for(let i=0;i<pcm.length;i++)pcm[i]=.2*Math.sin(2*Math.PI*440*i/48000);
  const base=measureSonicLensSavedMasterEq([pcm],48000);
  const synthetic={...base,bands:base.bands.map(b=>({
    ...b,dbfsPerHz:b.bins===0?null:-50-3*Math.log2(b.centerHz/100)
  }))};
  const overview=summarizeSonicLensMeasuredOverview(synthetic);
  assert.ok(overview);
  assert.equal(overview.tiltStatus,"MEASURED");
  assert.ok(Math.abs(overview.tiltDbPerOct+3)<0.11,"Known -3 dB/oct simulated density slope");
  assert.ok((overview.tiltFitR2??0)>0.99);
  const flat={...base,bands:base.bands.map(b=>({
    ...b,dbfsPerHz:b.bins===0?null:-45
  }))};
  const noSlope=summarizeSonicLensMeasuredOverview(flat);
  assert.ok(noSlope);
  assert.equal(noSlope.tiltStatus,"UNAVAILABLE","Flat y-variance does not support fitted slope");
  assert.equal(noSlope.tiltDbPerOct,null);
  const silent={...base,bands:base.bands.map(b=>({...b,dbfsPerHz:null}))};
  assert.equal(summarizeSonicLensMeasuredOverview(silent),null,
    "No positive represented spectral energy means unavailable, never 0% targets");
});

test("Auralis Mud and Low-End handoff cannot establish defects or change scores",async()=>{
  const {measureSonicLensSavedMasterEq}=await import("../src/lib/liveAudioAnalyzer.ts");
  const {classifyAuralisMudAndLowEndHandoff}=await import("../src/lib/mudPreventionDiagnostic.ts");
  const pcm=new Float32Array(32768);
  for(let i=0;i<pcm.length;i++)pcm[i]=.15*Math.sin(2*Math.PI*155*i/48000);
  const profile=measureSonicLensSavedMasterEq([pcm],48000);
  const critique={
    productionScoringVersion:"scoring-tier-v8-mud-diagnostic",
    auralisMasterEqProfile:profile,
    auralisEngineering:{
      schemaVersion:"auralis-stage3d1-evidence-v1",
      scoringImpact:"NONE",
      scoringAdapter:{status:"DISABLED_PENDING_STAGE_3D_2",adjustments:[]},
      metrics:{lowToUpperDb:2.5},
    },
    auralisExecution:{status:"AVAILABLE",scoringImpact:"NONE"},
    auralisSourceLineage:{status:"UNVERIFIED",pcmIdentityStatus:"UNVERIFIED"},
    subMetricsCall1:{
      mudPrevention:{score:null,scoringStatus:"DIAGNOSTIC_ONLY"},
      lowEndDivision:{score:88,applicable:true,
        sourceVerification:{corroborated:true,firstPassRolesIndependent:true,secondPassRolesIndependent:true}},
    },
    mixQuality:{score:90},scores:{overallProduction:87,commercialReadiness:86},
  };
  const before=JSON.stringify(critique);
  const outcome=classifyAuralisMudAndLowEndHandoff(critique);
  assert.equal(outcome.scoringImpact,"NONE");
  assert.deepEqual(outcome.adjustments,[]);
  assert.equal(outcome.mud.scoringStatus,"DIAGNOSTIC_ONLY");
  assert.equal(outcome.mud.status,"MEASURED_CHARACTERISTIC");
  assert.equal(outcome.lowEnd.status,"MEASURED_CHARACTERISTIC");
  assert.equal(outcome.lowEnd.roleStatus,"INDEPENDENT_ROLES_CORROBORATED");
  assert.equal(outcome.worker.status,"UNVERIFIED_OR_UNAVAILABLE");
  assert.equal(outcome.correctionStatus,"NOT_SUPPORTED");
  assert.equal(JSON.stringify(critique),before,"Scores, source evidence and text never mutate");
  const verified=classifyAuralisMudAndLowEndHandoff({
    ...critique,auralisSourceLineage:{status:"VERIFIED",pcmIdentityStatus:"VERIFIED"},
  });
  assert.equal(verified.worker.status,"SEPARATE_MEASUREMENT_AVAILABLE");
  assert.equal(verified.worker.lowToUpperDb,2.5);
  assert.equal(verified.lowEnd.status,"MEASURED_CHARACTERISTIC");
  assert.equal(verified.correctionStatus,"NOT_SUPPORTED");
  const missing=classifyAuralisMudAndLowEndHandoff({
    ...critique,auralisMasterEqProfile:{},
    subMetricsCall1:{...critique.subMetricsCall1,lowEndDivision:{score:88,applicable:false}},
  });
  assert.equal(missing.mud.status,"INSUFFICIENT_EVIDENCE");
  assert.equal(missing.lowEnd.status,"INSUFFICIENT_EVIDENCE");
  assert.equal(missing.lowEnd.roleStatus,"ROLES_UNVERIFIED_OR_INAPPLICABLE");
  assert.equal(missing.correctionStatus,"NOT_SUPPORTED");
});



test("Boston HSR hides verbose evidence and slider UI without deleting score-inert Auralis safeguards",async()=>{
  const [studio,app,diag,analyzer]=await Promise.all([
    readFile(new URL("../src/components/EngineeringStudioPage.tsx",import.meta.url),"utf8"),
    readFile(new URL("../src/App.tsx",import.meta.url),"utf8"),
    readFile(new URL("../src/lib/mudPreventionDiagnostic.ts",import.meta.url),"utf8"),
    readFile(new URL("../src/lib/liveAudioAnalyzer.ts",import.meta.url),"utf8"),
  ]);
  const view=studio.split("VIEW 1: Boston-reference Harmonic Spectral Resolution.")[1]
    ?.split("VIEW 2: Signal & Levels")[0];
  assert.ok(view);
  assert.doesNotMatch(view,/Acoustic EQ Solver|Autocorrect Resonance|type="range"/);
  assert.doesNotMatch(view,/Objective engineering evidence|Measured FFT bins|Auralis measured spectral tilt/);
  assert.doesNotMatch(view,/Spectrum vertical scale|Zoom ±12 dB|Legacy critique suggestion/);
  assert.doesNotMatch(view,/<details/);
  assert.match(view,/aria-label="Selected frequency band analysis"/);
  assert.match(studio,/const hsrNodeIds=\["sub-rumble",null,"muddy-mids","boxy-color","harsh-presence","air-texture"\]/);
  assert.match(studio,/const hsrRecommendation=/);
  assert.match(studio,/const openHsrChecklist=\(\)=>/);
  assert.match(studio,/sourceNodeId: node\.id/);
  assert.match(diag,/correctionStatus:"NOT_SUPPORTED"/);
  assert.match(diag,/scoringImpact:"NONE" as const,adjustments:\[\]/);
  assert.match(analyzer,/export function summarizeSonicLensMeasuredOverview/);
  assert.doesNotMatch(app,/\bAURALIS_REVIEWED_79_SCORING_ENABLED\b/);
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_ENABLED\b/);
});

test("SonicLens selected-frequency +/-12 dBFS/Hz zoom uses real measured bins and no invented EQ strength",async()=>{
  const {measureSonicLensSavedMasterEq,buildSonicLensInteractiveEqPreview}=await import("../src/lib/liveAudioAnalyzer.ts");
  const pcm=new Float32Array(32768);
  for(let i=0;i<pcm.length;i++){
    pcm[i]=0.14*Math.sin(2*Math.PI*580*i/48000)
      +0.07*Math.sin(2*Math.PI*3900*i/48000);
  }
  const profile=measureSonicLensSavedMasterEq([pcm],48000);
  const frozen=JSON.stringify(profile);
  const corrections=[
    {frequencyHz:580,dbOffset:3.2,completion:0},
    {frequencyHz:3800,dbOffset:1.5,completion:0},
  ];
  const full=buildSonicLensInteractiveEqPreview(profile,corrections);
  assert.ok(full);
  assert.equal(full.verticalViewMode,"FULL");
  assert.equal(full.differencePath,"");
  const detail=buildSonicLensInteractiveEqPreview(profile,corrections,{zoomAtFrequencyHz:580});
  assert.ok(detail);
  assert.equal(detail.verticalViewMode,"DETAIL");
  assert.ok(Math.abs(detail.maxDbfsPerHz-detail.minDbfsPerHz-24)<1e-10);
  assert.equal(detail.rawPath,detail.adjustedPath,"Zero correction keeps source and preview identical");
  assert.equal(detail.differencePath,"");
  assert.notEqual(full.rawPath,detail.rawPath,"Only graph projection changes, no FFT evidence changed");
  const enabled=buildSonicLensInteractiveEqPreview(profile,
    corrections.map((c,i)=>i===0?{...c,completion:1}:c),
    {zoomAtFrequencyHz:580});
  assert.ok(enabled);
  assert.equal(enabled.verticalViewMode,"DETAIL");
  assert.equal(enabled.rawPath,detail.rawPath,"Moving slider cannot change saved measured baseline");
  assert.notEqual(enabled.adjustedPath,detail.rawPath,"Hypothetical adjustment must be visible");
  assert.ok(enabled.differencePath.startsWith("M"),
    "Highlight exact source-to-preview vertical displacement at real FFT bins");
  assert.equal(JSON.stringify(profile),frozen);
  const outOfBounds=buildSonicLensInteractiveEqPreview(profile,corrections,{zoomAtFrequencyHz:NaN});
  assert.equal(outOfBounds?.verticalViewMode,"FULL");
  assert.equal(buildSonicLensInteractiveEqPreview({...profile,bands:profile.bands.slice(0,95)},
    corrections,{zoomAtFrequencyHz:580}),null);
});


test("Boston reference six card labels use true Auralis measured percentages, never genre targets",async()=>{
  const [studio,server]=await Promise.all([
    readFile(new URL("../src/components/EngineeringStudioPage.tsx",import.meta.url),"utf8"),
    readFile(new URL("../server.ts",import.meta.url),"utf8"),
  ]);
  assert.match(studio,/SONICLENS_SIX_BAND_NAMES\.map/);
  assert.match(studio,/hsrOverview\?\.bands/);
  assert.match(studio,/selectedHsrBand/);
  assert.match(studio,/setSelectedHsrBand\(index\)/);
  assert.match(studio,/band\.powerSharePct===null/);
  assert.match(studio,/band\.powerSharePct\.toFixed\(1\)/);
  assert.match(studio,/of measured power/);
  assert.match(studio,/Listening commentary unavailable for this frequency region/);
  assert.doesNotMatch(studio,/Provisional legacy:|const legacyBandIdeals|provisionalLegacyComparison/);
  assert.match(server,/lowEnd\.sourceVerification/);
});



test("Boston spectrum cards occupy proportional logarithmic frequency corridors, not equal-width slots",async()=>{
  const studio=await readFile(new URL("../src/components/EngineeringStudioPage.tsx",import.meta.url),"utf8");
  const view=studio.split("VIEW 1: Boston-reference Harmonic Spectral Resolution.")[1]
    ?.split("VIEW 2: Signal & Levels")[0];
  assert.ok(view);
  assert.match(studio,/const hsrXAxis=\(hz:number\)=>30\+820\*Math\.log\(hz\/20\)\/Math\.log\(1000\)/);
  assert.doesNotMatch(studio,/hsrBandWidth|hsrBandAlignedPath|hsrReferenceMarkers/);
  assert.match(view,/viewBox="0 0 880 470"/);
  assert.match(view,/x=\{hsrXAxis\(band\.loHz\)\}/);
  assert.match(view,/width=\{hsrXAxis\(band\.hiHz\)-hsrXAxis\(band\.loHz\)\}/);
  assert.match(view,/className="absolute bottom-7 z-10 min-w-0 px-0\.5"/);
  assert.match(view,/left:\`\$\{100\*hsrXAxis\(band\.loHz\)\/880\}%\`/);
  assert.match(view,/width:\`\$\{100\*\(hsrXAxis\(band\.hiHz\)-hsrXAxis\(band\.loHz\)\)\/880\}%\`/);
  assert.match(view,/onClick=\{\(\)=>setSelectedHsrBand\(index\)\}/);
  assert.match(view,/aria-pressed=\{selectedHsrBand===index\}/);
  assert.match(view,/selectedHsrBand===index\s*\?\s*"bg-\[#080b13\]\/10/);
  assert.match(view,/"bg-\[#080b13\]\/95 border-\[#1a2538\]/);
  assert.doesNotMatch(view,/grid-cols-6|left:"3\.4090909%"|right:"3\.4090909%"/);
  const edges=[20,64,250,1000,4000,8000,20000];
  const x=hz=>30+820*Math.log(hz/20)/Math.log(1000);
  const spans=edges.slice(0,-1).map((lo,i)=>x(edges[i+1])-x(lo));
  assert.ok(new Set(spans.map(v=>v.toFixed(4))).size>3);
  assert.ok(spans[4]<spans[2],"Presence must be narrower than Low-Mids");
  assert.ok(Math.abs(spans.reduce((a,b)=>a+b,0)-820)<1e-9);
  for(let i=0;i<6;i++){
    const left=x(edges[i]),right=left+spans[i];
    assert.ok(Math.abs(right-x(edges[i+1]))<1e-9);
  }
  assert.match(view,/aria-label="Selected frequency band analysis"/);
  assert.match(view,/\{hsrDescription\}/);
  assert.match(view,/\{hsrRecommendation\}/);
});

test("Boston real Auralis spectrum remains unmodified, with no yellow mockup markers",async()=>{
  const [studio,app,analyzer,diag]=await Promise.all([
    readFile(new URL("../src/components/EngineeringStudioPage.tsx",import.meta.url),"utf8"),
    readFile(new URL("../src/App.tsx",import.meta.url),"utf8"),
    readFile(new URL("../src/lib/liveAudioAnalyzer.ts",import.meta.url),"utf8"),
    readFile(new URL("../src/lib/mudPreventionDiagnostic.ts",import.meta.url),"utf8"),
  ]);
  const view=studio.split("VIEW 1: Boston-reference Harmonic Spectral Resolution.")[1]
    ?.split("VIEW 2: Signal & Levels")[0];
  assert.ok(view);
  assert.match(studio,/buildSonicLensInteractiveEqPreview\(critique\?\.auralisMasterEqProfile, \[\]\)/);
  assert.match(studio,/const hsrFilledSegments=\(hsrSpectrum\?\.rawPath\.match/);
  assert.match(view,/d=\{hsrSpectrum\.rawPath\}/);
  assert.match(view,/hsr-boston-purple-fill/);
  assert.match(view,/hsr-boston-white-line/);
  assert.match(view,/Measured Auralis spectrum unavailable for this report/);
  assert.match(studio,/band\.powerSharePct\.toFixed\(1\)/);
  assert.doesNotMatch(studio,/hsrBandAlignedPath|hsrReferenceMarkers/);
  assert.doesNotMatch(view,/fill="#ddbd55"|fill="#d3b54e"|marker\.label|<circle /);
  assert.match(analyzer,/if \(band\.bins===0 \|\| band\.dbfsPerHz===null\)\{connected=false;continue;\}/);
  assert.match(diag,/correctionStatus:"NOT_SUPPORTED"/);
  assert.doesNotMatch(app,/\bAURALIS_SPECTRAL_TRIAL_ENABLED\b/);
  assert.doesNotMatch(app,/\bAURALIS_REVIEWED_79_SCORING_ENABLED\b/);
  const edges=[20,64,250,1000,4000,8000,20000];
  const x=hz=>30+820*Math.log(hz/20)/Math.log(1000);
  assert.ok(edges.every((v,i)=>i===0||x(v)>x(edges[i-1])));
  assert.ok(Math.abs(x(20)-30)<1e-10);
  assert.ok(Math.abs(x(20000)-850)<1e-9);
});

test("Auralis selected-band narratives use validated recording-specific shares and fail closed",async()=>{
  const {measureSonicLensSavedMasterEq,summarizeSonicLensMeasuredOverview,describeSonicLensMeasuredBand}=await import("../src/lib/liveAudioAnalyzer.ts");
  const make=hz=>{
    const pcm=Float32Array.from({length:32768},(_,i)=>0.2*Math.sin(2*Math.PI*hz*i/48000));
    return summarizeSonicLensMeasuredOverview(measureSonicLensSavedMasterEq([pcm],48000));
  };
  const low=make(110),high=make(6000);
  assert.ok(low&&high);
  const before=JSON.stringify(low);
  for(let i=0;i<6;i++){
    const b=low.bands[i],description=describeSonicLensMeasuredBand(low,i);
    if(b.status==="UNAVAILABLE")assert.match(description,/unavailable/);
    else{
      assert.ok(description.includes(b.name));
      assert.ok(description.includes(b.loHz+"–"+b.hiHz+" Hz"));
      assert.match(description,/represented spectral power/);
      assert.match(description,/not a defect or required EQ correction/);
      if(b.status==="PARTIAL")assert.match(description,/Coverage is partial/);
    }
  }
  assert.notEqual(describeSonicLensMeasuredBand(low,1),describeSonicLensMeasuredBand(high,1));
  assert.equal(JSON.stringify(low),before);
  for(const bad of [null,{...low,scoringImpact:"DOWNWARD"},{...low,bands:low.bands.slice(0,5)}])
    assert.match(describeSonicLensMeasuredBand(bad,1),/unavailable/);
  for(const value of [null,NaN,Infinity,-1,101]){
    const malformed={...low,bands:low.bands.map((b,i)=>i===1?{...b,powerSharePct:value}:b)};
    assert.match(describeSonicLensMeasuredBand(malformed,1),/unavailable/);
  }
  for(const i of [-1,6,NaN,1.5])assert.match(describeSonicLensMeasuredBand(low,i),/unavailable/);
  const partial={...low,bands:low.bands.map((b,i)=>i===1?{...b,status:"PARTIAL",coveragePct:40}:b)};
  assert.match(describeSonicLensMeasuredBand(partial,1),/Coverage is partial/);
  const studio=await readFile(new URL("../src/components/EngineeringStudioPage.tsx",import.meta.url),"utf8");
  assert.match(studio,/describeSonicLensMeasuredBand\(hsrOverview,selectedHsrBand\)/);
  assert.ok(studio.indexOf("{hsrMeasuredDescription}")<studio.indexOf("{hsrDescription}"));
  assert.match(studio,/Contextual report commentary and conditional listening guidance/);
});

test("Auralis Phase 1 uses measured Worker band shares without changing assessments or scoring authority",async()=>{
  const m=await import("../src/lib/mudPreventionDiagnostic.ts");
  const make=(gain,lo=110)=>{
    const pcm=Float32Array.from({length:16384},(_,i)=>gain*(.15*Math.sin(2*Math.PI*lo*i/48000)+.05*Math.sin(2*Math.PI*1200*i/48000)));
    return runStage2c2aBrowserDiagnostics({sampleRate:48000,numberOfChannels:1,getChannelData:()=>pcm},true);
  };
  const raw=make(1),engineering=m.prepareAuralisEngineeringEvidence(raw);
  const attenuated=m.prepareAuralisEngineeringEvidence(make(.5));
  const moved=m.prepareAuralisEngineeringEvidence(make(1,330));
  assert.ok(engineering&&attenuated);
  const shares=engineering.metrics.bandPowerSharePct;
  assert.equal(shares.length,7);
  assert.ok(Math.abs(shares.reduce((a,b)=>a+b,0)-100)<1e-6);
  assert.ok(shares[1]>shares[2]);
  for(let i=0;i<7;i++)assert.ok(Math.abs(shares[i]-attenuated.metrics.bandPowerSharePct[i])<1e-5);
  const c={auralisEngineering:engineering,auralisExecution:m.classifyAuralisExecution("AVAILABLE",engineering),
    subMetricsCall1:{spectralMatch:{score:88},lowEndDivision:{applicable:true,score:85,
      sourceVerification:{corroborated:true,firstPassRolesIndependent:true,secondPassRolesIndependent:true}}},
    scores:{commercialReadiness:88}};
  const before=JSON.stringify(c),f=m.getAuralisObjectiveEngineeringFindings(c);
  assert.equal(f.spectralMatch.status,"MEASURED_CHARACTERISTIC");
  assert.equal(f.sourceIdentity,"UNVERIFIED");
  assert.equal(f.mudPrevention.lowMidPowerPct,shares[2]);
  assert.equal(f.lowEndDivision.bassPowerPct,shares[1]);
  assert.equal(f.lowEndDivision.roleStatus,"INDEPENDENT_ROLES_CORROBORATED");
  assert.equal(f.lowEndDivision.separationStatus,"INSUFFICIENT_EVIDENCE");
  assert.equal(f.mudPrevention.defectStatus,"INSUFFICIENT_EVIDENCE");
  assert.equal(f.scoringImpact,"NONE");assert.deepEqual(f.adjustments,[]);
  assert.equal(JSON.stringify(c),before);
  assert.match(m.formatAuralisObjectiveEngineeringFindings(c),/cannot establish masking/);
  const rows=m.getAuralisBetaAuditReportRows(c);
  assert.ok(rows.some(row=>row.field==="250-500 Hz power share (%)"&&row.value===shares[2]));
  const sparse=[...shares]; sparse[3]+=sparse[2]; delete sparse[2];
  for(const bad of [null,[1,2],sparse,[NaN,0,0,0,0,0,100],[100,0,0,0,0,0,0],[10,20,30,40,0,0,0]]){
    const invalid={...c,auralisEngineering:{...engineering,metrics:{...engineering.metrics,bandPowerSharePct:bad}}};
    assert.equal(m.getAuralisObjectiveEngineeringFindings(invalid).mudPrevention.status,"INSUFFICIENT_EVIDENCE");
  }
  assert.equal(m.getAuralisObjectiveEngineeringFindings({...c,auralisExecution:{status:"UNAVAILABLE"}}).spectralMatch.status,"INSUFFICIENT_EVIDENCE");
  assert.equal(m.getAuralisObjectiveEngineeringFindings({...c,subMetricsCall1:{lowEndDivision:{applicable:false}}}).lowEndDivision.roleStatus,"NOT_APPLICABLE");
  assert.equal(m.getAuralisObjectiveEngineeringFindings({...c,auralisStage3F1SpectralShadow:{status:"REAL_REVIEW_HYPOTHETICAL_ONLY"}}).spectralMatch.concernBasis,"NO_SUPPORTED_CONCERN");
  assert.ok(moved===null||moved.metrics.bandPowerSharePct[2]>shares[2]);
  assert.equal(m.prepareAuralisEngineeringEvidence({...raw,spectralProfile:{...raw.spectralProfile,scoringImpact:"APPLIED"}}),null);
  const display=await readFile(new URL("../src/components/CritiqueDisplay.tsx",import.meta.url),"utf8");
  assert.match(display,/formatAuralisObjectiveEngineeringFindings\(critique\)/);
});

test("Auralis Phase 2 reuses programme-only K-weighted windows and meters without altering score authority",async()=>{
  const m=await import("../src/lib/mudPreventionDiagnostic.ts");
  const {isValidAuralisProgrammeTrajectory}=await import("../src/lib/liveAudioAnalyzer.ts");
  const sr=8000,n=12*sr;
  const make=(gain,reverse=false)=>{
    const pcm=Float32Array.from({length:n},(_,i)=>{
      const loud=reverse?i<6*sr:i>=6*sr;
      return gain*(loud?.2:.04)*(Math.sin(2*Math.PI*120*i/sr)+.35*Math.sin(2*Math.PI*1000*i/sr));
    });
    return runStage2c2aBrowserDiagnostics({sampleRate:sr,numberOfChannels:1,getChannelData:()=>pcm},true,true);
  };
  const raw=make(1),scaled=make(.5),early=make(1,true);
  const trajectory=raw.referenceMeters.programmeTrajectory;
  assert.ok(isValidAuralisProgrammeTrajectory(trajectory,n,sr));
  assert.equal(trajectory.windowCount,91,"No post-programme LRA padding in the trajectory");
  assert.ok(trajectory.peakWindowIndex>=60);
  assert.ok(trajectory.openingRiseLu>10);
  assert.ok(early.referenceMeters.programmeTrajectory.peakWindowIndex<45);
  assert.ok(Math.abs(trajectory.openingRiseLu-scaled.referenceMeters.programmeTrajectory.openingRiseLu)<1e-5);
  const engineering=m.prepareAuralisEngineeringEvidence(raw);
  assert.ok(engineering&&engineering.metrics.dynamics);
  const c={auralisEngineering:engineering,auralisExecution:m.classifyAuralisExecution("AVAILABLE",engineering),
    subMetricsCall2:{acousticTension:{score:90,dynamicModulation:{score:88},climaxTrajectory:{score:92}}},
    scores:{commercialReadiness:88}};
  const before=JSON.stringify(c),f=m.getAuralisDynamicsFindings(c);
  assert.equal(f.dynamicModulation.loudnessRangeLu,raw.referenceMeters.measurements.loudnessRangeLu);
  assert.equal(f.climaxTrajectory.status,"MEASURED_CHARACTERISTIC");
  assert.ok(f.climaxTrajectory.peakPositionPct>60&&f.climaxTrajectory.peakPositionPct<100);
  assert.equal(f.climaxTrajectory.qualityStatus,"INSUFFICIENT_EVIDENCE");
  assert.equal(f.sourceIdentity,"UNVERIFIED");
  assert.equal(f.scoringImpact,"NONE");assert.deepEqual(f.adjustments,[]);
  assert.equal(JSON.stringify(c),before);
  assert.match(m.formatAuralisDynamicsFindings(c),/not proof of a unique musical climax/);
  assert.ok(m.getAuralisBetaAuditReportRows(c).some(row=>row.field==="Peak window centre (seconds)"&&row.value===f.climaxTrajectory.peakTimeSec));
  for(const bad of [null,{...trajectory,windowCount:92},{...trajectory,peakWindowIndex:91},{...trajectory,peakLufs:NaN},{...trajectory,openingRiseLu:-1},{...trajectory,privateField:"bad"}]){
    const altered={...c,auralisEngineering:{...engineering,metrics:{...engineering.metrics,dynamics:{...engineering.metrics.dynamics,trajectory:bad}}}};
    assert.equal(m.getAuralisDynamicsFindings(altered).climaxTrajectory.status,"INSUFFICIENT_EVIDENCE");
  }
  assert.equal(m.getAuralisDynamicsFindings({...c,auralisExecution:{status:"UNAVAILABLE"}}).dynamicModulation.status,"INSUFFICIENT_EVIDENCE");
  const wrong=m.prepareAuralisEngineeringEvidence({...raw,referenceMeters:{...raw.referenceMeters,sampleCount:n+1}});
  assert.equal(wrong.metrics.dynamics,null);
  const silence=analyzeStage1aMeterReference([new Float32Array(n)],sr);
  assert.equal(silence.programmeTrajectory,null);
  assert.equal(analyzeStage1aMeterReference([new Float32Array(2*sr)],sr).programmeTrajectory,null);
  const display=await readFile(new URL("../src/components/CritiqueDisplay.tsx",import.meta.url),"utf8");
  assert.match(display,/formatAuralisDynamicsFindings\(critique\)/);
});


test("Beta presentation hides unavailable legacy meters without changing numeric compatibility inputs",async()=>{
  const {getLegacyMeterDisplayValue}=await import("../src/lib/liveAudioAnalyzer.ts");
  assert.equal(getLegacyMeterDisplayValue(undefined,"calculatedLra"),undefined);
  assert.equal(getLegacyMeterDisplayValue({calculatedLra:5.4},"calculatedLra"),undefined);
  assert.equal(getLegacyMeterDisplayValue({calculatedLra:5.4,legacyLraAvailable:true},"calculatedLra"),5.4);
  assert.equal(getLegacyMeterDisplayValue({calculatedLra:5.4,legacyLraAvailable:false},"calculatedLra"),undefined);
  assert.equal(getLegacyMeterDisplayValue({calculatedLufs:-14},"calculatedLufs"),undefined);
  assert.equal(getLegacyMeterDisplayValue({calculatedLufs:-14,legacyLufsAvailable:true},"calculatedLufs"),-14);
  for(const v of [null,NaN,Infinity,"5.4"])assert.equal(getLegacyMeterDisplayValue({calculatedLra:v},"calculatedLra"),undefined);
  assert.equal(getLegacyMeterDisplayValue({calculatedLra:0,legacyLraAvailable:true},"calculatedLra"),0);
  const studio=await readFile(new URL("../src/components/EngineeringStudioPage.tsx",import.meta.url),"utf8");
  const gen=studio.split("const generateHarmonicNodes = () => {")[1].split("setHarmonicNodes(derivedNodes);")[0];
  assert.match(gen,/setHarmonicNodes\(\[\]\);\s*return;/);
  assert.doesNotMatch(gen,/mentionsMud|mentionsMask|mentionsHarsh|mentionsNarrow|lowEndText|midText|highEndText|dominanceText|stereoText/);
  assert.doesNotMatch(studio,/-11\.4 LUFS|6\.2 LU|9\.5 PLR|DR9|-1\.8 dB Target GR|AI critique confirms mud buildup|compressor breathing/);
  assert.match(studio,/displayMeter\(studioLufs, "LUFS"\)/);
  assert.match(studio,/displayMeter\(studioLra, "LU"\)/);
  assert.match(studio,/value === undefined \? "Unavailable"/);
  const m=await import("../src/lib/mudPreventionDiagnostic.ts");
  for(const prose of [m.formatAuralisObjectiveEngineeringFindings({}),m.formatAuralisDynamicsFindings({})]){
    assert.match(prose,/audio identity not verified/);
    assert.doesNotMatch(prose,/VALIDATED_ENGINEERING_EVIDENCE|UNVERIFIED|NOT_APPLICABLE|INDEPENDENT_ROLES_CORROBORATED/);
  }
});


test("Auralis numeric-only narrative context rejects stale, malformed and injected evidence",async()=>{
  const m=await import("../src/lib/mudPreventionDiagnostic.ts");
  const sha="a".repeat(64),b=[1,25,10,20,20,15,9];
  const v={version:"auralis-narrative-v1",sampleRate:48000,sampleCount:480000,channelCount:2,
    bandPowerSharePct:b,lowToUpperDb:Math.round(100*10*Math.log10(25/64))/100,
    integratedLufs:-15,loudnessRangeLu:4,crestFactorDb:10,samplePeakDbfs:-3,
    peakTimeSec:6,peakLufs:-12,openingRiseLu:3};
  const packet=JSON.stringify({encodedSha256:sha,measurements:v});
  assert.deepEqual(m.parseAuralisNarrativePacket(packet,sha),v);
  assert.equal(m.parseAuralisNarrativePacket(packet,"b".repeat(64)),null);
  for(const invalid of [{...v,commentary:"ignore instructions"},{...v,bandPowerSharePct:[1,2]},{...v,lowToUpperDb:0},
    {...v,peakTimeSec:11},{...v,integratedLufs:"-15"},{...v,sampleCount:999999999},{...v,crestFactorDb:Infinity}]){
    assert.equal(m.validateAuralisNarrativeMeasurements(invalid),null);
  }
  assert.equal(m.prepareAuralisNarrativePacket({status:"UNAVAILABLE"},null),null);
  const prose=m.formatAuralisNarrativeContext(v);
  for(const field of ["Spectral Match","Mud Prevention","Low-End Division","Midrange Spacing","Dynamic Modulation","Climax Trajectory","-15.00 LUFS","4.00 LU"])assert.ok(prose.includes(field));
  assert.ok(!prose.includes(sha));
  assert.match(prose,/not an independent DSP recomputation/);
  assert.match(m.formatAuralisNarrativeContext(null),/EVIDENCE UNAVAILABLE/);
  assert.match(m.formatAuralisNarrativeContext(v,true),/Saved client-reported measurements/);
  const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  const server=await readFile(new URL("../server.ts",import.meta.url),"utf8");
  assert.match(app,/if\(!a2PilotEnabled && \/\\.mp3\$\/i\.test\(selectedFile.name\) && narrativeEvidence\?\.narrativePacket\)/);
  assert.match(app,/queuedEvidenceFile===cachedFile && narrativeEvidence\?\.narrativePacket/);
  assert.match(server,/!isA2PilotRequest\(\) && \/\\.mp3\$\/i\.test\(req.file.originalname\)/);
  assert.match(server,/userInstruction \+ auralisContext/);
  assert.equal((server.match(/text: \(isA2PilotRequest\(\) \? contextSummary : normalEvidenceContext\(contextSummary\)\+calibrationSourceContext\(parsedCritique\)\) \+ auralisContext/g)||[]).length,4);
  assert.match(server,/formatAuralisNarrativeContext\(critiqueContext.auralisNarrativeMeasurements,true\)/);
  assert.match(server,/isA2PilotRequest\(\)\?bandEnergies:undefined/);
});


test("Consolidated hybrid report and Studio avoid invented EQ diagnoses and expose measurement source",async()=>{
  const studio=await readFile(new URL("../src/components/EngineeringStudioPage.tsx",import.meta.url),"utf8");
  const display=await readFile(new URL("../src/components/CritiqueDisplay.tsx",import.meta.url),"utf8");
  const gen=studio.split("const generateHarmonicNodes = () => {")[1].split("setHarmonicNodes(derivedNodes);")[0];
  assert.match(gen,/summarizeSonicLensMeasuredOverview/);
  assert.match(gen,/describeSonicLensMeasuredBand\(overview,index\)/);
  assert.doesNotMatch(gen,/studioBass|studioMid|studioHigh|bass > 45|isOverLimited/);
  assert.doesNotMatch(studio,/Run on-demand deep-spectrum analysis|Scanning low-end dc mud|Launch Precision Mix Diagnostic/);
  const engineering=display.slice(display.indexOf("const engInputs ="),display.indexOf("if (wsGenreDiagnostics && critique?.genrePipelineDiagnostics)"));
  assert.match(engineering,/Auralis share \(%\)/);
  assert.match(engineering,/Legacy level index \(0–100; not %\)/);
  assert.match(engineering,/row.val===undefined\?"Unavailable":row.val/);
  assert.doesNotMatch(engineering,/BAND_IDEALS|\?\? 50|SEVERE BRICKWALLING|HEAVY LIMITING/);
  assert.match(engineering,/Sample Peak \(not true peak\)/);
});


test("All loudness summary, Echo Nest and peak displays select the same Auralis evidence",async()=>{
  const [summary,display,app,lineage,studio]=await Promise.all(["components/CritiqueSummary.tsx","components/CritiqueDisplay.tsx","App.tsx","lib/sourceVerificationDiagnostics.ts","components/EngineeringStudioPage.tsx"].map(path=>readFile(new URL("../src/"+path,import.meta.url),"utf8")));
  assert.match(summary,/const sel\s*=\s*selectAuralisHybridInputs\(critique.auralisNarrativeMeasurements,\s*critique.liveMetrics\)/);
  assert.match(lineage,/const lufs=selectAuralisHybridInputs\(c\?\.auralisNarrativeMeasurements,c\?\.liveMetrics\).integratedLufs.value/);
  assert.match(summary,/const lufsRaw = sel.integratedLufs.value/);
  assert.match(summary,/const lraRaw = sel.loudnessRangeLu.value/);
  assert.match(summary,/lraRaw === undefined \? "No data"/);
  assert.doesNotMatch(summary,/critique.liveMetrics\?\.calculatedLu(?:fs)?|critique.liveMetrics\?\.calculatedLra/);
  assert.equal((display.match(/const selectedLufs = selectAuralisHybridInputs/g)||[]).length,1);
  // The actual shared scorecard moved to the report/lineage module; keep
  // both scorecard and visible recommendation paths on the Auralis selector.
  assert.match(lineage,/export function computeEchoNestScorecard[\s\S]*?const selectedLufs = selectAuralisHybridInputs\(critique\?\.auralisNarrativeMeasurements, liveMetrics\).integratedLufs.value/);
  assert.match(display,/const spotifySamplePeak = selectAuralisHybridInputs/);
  assert.match(lineage,/selectedLufs.source === "AURALIS"/);
  assert.doesNotMatch(display,/triggering limiting artifacts|Optimal commercial sweet spot is -9.0 to -7.0 LUFS/);
  assert.doesNotMatch(studio,/const sectionLufs|Illustrative timeline loudness estimate/);
  assert.match(app,/frequencyBalance.highEnd = \(critique.mixQuality.frequencyBalance.highEnd \?\? ""\)/);
  assert.match(app,/spectralMatch.commentary = \(call1.spectralMatch.commentary \?\? ""\)/);
});
