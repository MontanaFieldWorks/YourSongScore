// Normal-analysis scoring audit. No dependency on A2, audio or provider APIs.
// Part A: literal historical predicates must not follow the current writer version.
export const CALIBRATION_VERSION = "listening-calibration-v1";
export const TECHNICAL_AUTHORITY_V1 = "auralis-technical-authority-v1" as const;
export const TECHNICAL_AUTHORITY_VERSION = "auralis-technical-authority-v2" as const;
export type TechnicalAuthorityVersion=typeof TECHNICAL_AUTHORITY_V1|typeof TECHNICAL_AUTHORITY_VERSION;
export const usesTechnicalAuthority = (c:any):boolean =>
 c?.calibrationAudit?.version==="measured-scoring-v2" &&
 (c.calibrationAudit.technicalAuthorityVersion===TECHNICAL_AUTHORITY_V1||c.calibrationAudit.technicalAuthorityVersion===TECHNICAL_AUTHORITY_VERSION);
export const usesTechnicalAuthorityV2=(c:any):boolean=>usesTechnicalAuthority(c)&&c.calibrationAudit.technicalAuthorityVersion===TECHNICAL_AUTHORITY_VERSION;
export function isTechnicalAuthorityEnabled(env:Readonly<Record<string,unknown>>):boolean {
 return env.YSS_AURALIS_MEASURED_SCORING==="true" && env.YSS_AURALIS_TECHNICAL_AUTHORITY==="true";
}
// Separate report-only policy; the established v2 quality lane is not changed.
export const TECHNICAL_REFERENCE_VERSION = "auralis-technical-reference-v1" as const;
export const usesIndependentTechnicalReference=(c:any):boolean=>usesTechnicalAuthorityV2(c)&&c.calibrationAudit.technicalReferenceVersion===TECHNICAL_REFERENCE_VERSION;
export function isIndependentTechnicalReferenceEnabled(env:Readonly<Record<string,unknown>>):boolean {
 return isTechnicalAuthorityEnabled(env)&&env.YSS_AURALIS_INDEPENDENT_TECHNICAL_REFERENCE==="true";
}
export const isCalibrationV1 = (c:any):boolean => c?.calibrationAudit?.version==="evidence-calibration-v1";
export const isCalibrationV2 = (c:any):boolean => c?.calibrationAudit?.version==="evidence-calibration-v2";
export const isListeningCalibrationV1 = (c:any):boolean => c?.calibrationAudit?.version==="listening-calibration-v1";
export const isMeasuredScoringV1 = (c:any):boolean => c?.calibrationAudit?.version==="measured-scoring-v1";
export const isMeasuredScoringV2 = (c:any):boolean => c?.calibrationAudit?.version==="measured-scoring-v2";
export const isMeasuredScoringPolicy = (c:any):boolean => isMeasuredScoringV1(c)||isMeasuredScoringV2(c);
export const usesListeningEstimatePolicy = (c:any):boolean => isListeningCalibrationV1(c)||isMeasuredScoringPolicy(c);
export const usesEvidenceCalibration = (c:any):boolean => isCalibrationV2(c)||usesListeningEstimatePolicy(c);
export const hasEvidenceAudit = (c:any):boolean => isCalibrationV1(c)||usesEvidenceCalibration(c);
export const isFrozenCalibrationReport = (c:any):boolean => isCalibrationV1(c)||isCalibrationV2(c)||(isMeasuredScoringPolicy(c)&&!!c.measuredScores);
type AuditValue = number | null;
type Stage = { stage: string; score: AuditValue; applicable: boolean; reason: string };
type MainConcernDisposition = "DETAIL_WORDING_MATCH"|"METRIC_DIRECTION_SUPPORTED"|"UNCONFIRMED"|"POTENTIAL_DISAGREEMENT"|"DEPENDENCY_UNCONFIRMED";
type MainConcernReview = { concern:Evidence; disposition:MainConcernDisposition };
export type MetricAudit = { mainConcernReviews?:MainConcernReview[]; evidenceFunnel?: EvidenceFunnel; assessmentStatus?: AssessmentStatus; proposedScore?: AuditValue; contribution?: AuditValue; path: string; call: number; originalTier: string | null; mappedScore: AuditValue; originalCommentary: string; originalApplicable: boolean; stages: Stage[] };
export type CalibrationAudit = { version: typeof CALIBRATION_VERSION | "evidence-calibration-v1" | "evidence-calibration-v2" | "measured-scoring-v1" | "measured-scoring-v2"; technicalAuthorityVersion?:TechnicalAuthorityVersion; technicalReferenceVersion?:typeof TECHNICAL_REFERENCE_VERSION; technicalFinalization?:"COMPLETE_R1"; mainNarrativeContext?:Record<string,string>; mainFindings?:Record<string,Evidence[]>; mainFindingsStatus?:"MAIN_FINDINGS_VALID"|"MAIN_FINDINGS_INVALID"; mainFindingsInvalidReason?:"MISSING"|"TYPE_OR_LENGTH"|"JSON"|"SHAPE"|"ITEM"; parentResults?:Record<string,CalibrationParentResult>; titleSource?:"USER"|"EMBEDDED"|"PLATFORM"|"FILENAME"|"UNKNOWN"; metrics: Record<string, MetricAudit>; hypotheticalCaps: Record<string, number | null>; agreement?: AgreementResult; callFailures?: Partial<Record<number,CalibrationCallFailure>> };
const numeric = (x: unknown): AuditValue => typeof x === "number" && Number.isFinite(x) ? x : null;
const text = (x: unknown) => typeof x === "string" ? x.slice(0, 4000) : "";
const at = (root: any, path: string) => path.split(".").reduce((v, key) => v?.[key], root);
const parentFields: Record<string, [string,string]> = {
  "scores.overallProduction": ["scores", "productionFeedback"],
  "scores.commercialReadiness": ["scores", "commercialFeedback"],
  "mixQuality.score": ["mixQuality", "dominanceIssues"],
  "performance.vocalScore": ["performance", "vocalsCritique"],
  "performance.instrumentalScore": ["performance", "instrumentationCritique"],
  "arrangement.flowScore": ["arrangement", "transitionsAndArc"],
  "lyricalImpact.score": ["lyricalImpact", "feedback"],
  "musicTheory.score": ["musicTheory", "feedback"],
  "titleSearchability.score": ["titleSearchability", "feedback"],
};
const metricGroups: Record<number,string[]> = {
  1: ["spectralMatch","dynamicVariety","paletteCohesion","aestheticDesign","spaceAndDensity","mudPrevention","sibilanceShaving","lowEndDivision","midrangeSpacing","stereoWidth","seoUniqueness","seoDiscoverability"],
  2: ["artisticAnalysis.artisticAlignment","artisticAnalysis.atmosphericDepth","artisticAnalysis.harmonicIntrigue","artisticAnalysis.paletteSynergy","melodicHooks.intervalMemory","melodicHooks.syllabicPlacement","acousticTension.dynamicModulation","acousticTension.climaxTrajectory","songwritingDensity.vocalPocketing","songwritingDensity.poeticBrevity","artisticAnalysis","melodicHooks","acousticTension","songwritingDensity"],
  3: ["compositionFlowSubs.structuralBuild","compositionFlowSubs.melodicTension","compositionFlowSubs.hookPlacement","compositionFlowSubs.sectionalContrast","vocalTrackingSubs.pitchAccuracy","vocalTrackingSubs.dynamicDelivery","vocalTrackingSubs.vocalLayerFit","instrumentalStagingSubs.timelineGridCohesion","instrumentalStagingSubs.transientPunch","instrumentalStagingSubs.melodicStaging","instrumentalStagingSubs.instrumentalWarmth","lyricalImpactSubs.meaningClarity","lyricalImpactSubs.clicheAvoidance","musicTheorySubs.chordDynamics","musicTheorySubs.harmonicVariety","musicTheorySubs.formAndStructure"],
};
function snapshot(c: any, path: string) {
  const parent = parentFields[path];
  const node = parent ? at(c,parent[0]) : at(c,path);
  if (!node) return null;
  const applicable = path === "performance.vocalScore" ? node.vocalApplicable !== false : node.applicable !== false && node.scoringStatus !== "DIAGNOSTIC_ONLY";
  return { score: applicable ? numeric(parent ? at(c,path) : node.score) : null, applicable,
    commentary: text(parent ? node[parent[1]] : node.commentary ?? node.feedback),
    tier: typeof node.qualityTier === "string" ? node.qualityTier : null };
}
export function initializeCalibrationAudit(c: any, measured:boolean|"measured-scoring-v1"=false,technical=false,independentReference=false) {
  if (!c || c.calibrationAudit) return;
  c.calibrationAudit = {version:measured==="measured-scoring-v1"?measured:measured?"measured-scoring-v2":CALIBRATION_VERSION,metrics:{},hypotheticalCaps:{}};
  if(measured===true&&technical===true){
    c.calibrationAudit.technicalAuthorityVersion=TECHNICAL_AUTHORITY_VERSION;
    if(independentReference===true)c.calibrationAudit.technicalReferenceVersion=TECHNICAL_REFERENCE_VERSION;
  }
  captureCalibrationCall(c,0);
}
export function captureCalibrationCall(c: any, call: number) {
  const audit: CalibrationAudit | undefined = c?.calibrationAudit;
  if (!audit || !usesEvidenceCalibration(c)) return;
  const paths = call === 0 ? Object.keys(parentFields) : (metricGroups[call] ?? []).map(p => "subMetricsCall"+call+"."+p);
  for (const path of paths) {
    const v = snapshot(c,path);
    if (!v || audit.metrics[path]) continue;
    audit.metrics[path] = {path,call,originalTier:v.tier,mappedScore:v.score,originalCommentary:v.commentary,originalApplicable:v.applicable,stages:[]};
  }
}
export function captureCalibrationStage(c: any, stage: string, reason: string) {
  const audit: CalibrationAudit | undefined = c?.calibrationAudit;
  if (!audit || !usesEvidenceCalibration(c)) return;
  for (const row of Object.values(audit.metrics)) {
    const v = snapshot(c,row.path);
    if (!v) continue;
    const prior = row.stages[row.stages.length-1];
    if (v.score !== (prior ? prior.score : row.mappedScore) || v.applicable !== (prior ? prior.applicable : row.originalApplicable)) {
      row.stages.push({stage,score:v.score,applicable:v.applicable,reason});
    }
  }
}
export function recordCalibrationCap(c: any,path: string,stage: string,reason: string,cap: number) {
  if(!usesEvidenceCalibration(c))return;
  const row: MetricAudit | undefined = c?.calibrationAudit?.metrics?.[path];
  const v = snapshot(c,path);
  if (row && v) row.stages.push({stage,score:v.score,applicable:v.applicable,reason:reason+"; ceiling="+cap});
}
export function getCalibrationAuditRows(c: any) {
  const audit: CalibrationAudit | undefined = c?.calibrationAudit;
  if (!audit || !hasEvidenceAudit(c)) return [];
  return Object.values(audit.metrics).map(row => {
    const v = snapshot(c,row.path);
    const first = row.stages[0];
    const firstCeiling=row.stages.find(s=>s.reason.includes("ceiling="));
    const preCap=firstCeiling ? (row.stages[row.stages.indexOf(firstCeiling)-1]?.score ?? row.mappedScore) : row.mappedScore;
    return {path:row.path,call:row.call,originalTier:row.originalTier ?? "NOT_CAPTURED",mainPassProvisionalScore:row.call===0?row.mappedScore??"N/A":"",mappedScore:row.call===0?"":row.mappedScore ?? "N/A",
      preCapScore:row.call===0?"":preCap ?? "N/A",finalScore:v?.score ?? "N/A",applicable:v?.applicable ?? false,
      changes:(row.call===0?"Main-pass provisional assessment; final score uses recomputed children where applicable.\n":"")+(row.stages.map(s=>s.stage+": "+(s.score??"N/A")+" ("+s.reason+")").join("\n") || "NONE"),
      originalCommentary:row.originalCommentary,finalCommentary:c.calibrationParentSummaries?.[row.path] ?? v?.commentary ?? "",
      acceptedStrengths:JSON.stringify(at(c,row.path)?.acceptedStrengths ?? []),acceptedWeaknesses:JSON.stringify(at(c,row.path)?.acceptedWeaknesses ?? []),
      firstChange:first?.stage ?? "NONE", assessmentStatus:row.assessmentStatus??"HISTORICAL_OR_NOT_CAPTURED", proposedScore:row.proposedScore??"N/A", contribution:row.contribution??"N/A", evidenceFunnel:row.evidenceFunnel?JSON.stringify(row.evidenceFunnel):"NOT_CAPTURED"};
  });
}


/** Provider transport only: one unconstrained string instead of repeated nested
 * evidence schemas. All tier/role/applicability fields retain their existing schema.
 * Expected metric paths come from that same schema, never from model prose. */
export function calibrationTierPaths(schema:any):string[] {
  const paths:string[]=[];
  const walk=(node:any,path:string)=>{
    if(node?.properties?.qualityTier)paths.push(path);
    for(const [key,child] of Object.entries(node?.properties??{}))walk(child,path?path+"."+key:key);
  };
  walk(schema,"");
  return paths;
}
export function addCompactCalibrationEvidenceSchema(schema:any):any {
  // Callers supply an independent clone; do not modify the legacy/A2 schema.
  schema.properties.evidenceJson={type:"STRING"};
  schema.required=[...(schema.required??[]),"evidenceJson"];
  return schema;
}
export function compactCalibrationEvidencePrompt(schema:any):string {
  return "\nNORMAL EVIDENCE TRANSPORT (overrides only the placement of the strength and weakness arrays above): Return evidenceJson as a STRING containing a valid JSON array, not a nested response-schema object. Each entry has exactly path, strengths, weaknesses; use one entry per listed path, no duplicates or extra paths. Example of the string content: [{\"path\":\""+(calibrationTierPaths(schema)[0]??"metric")+"\",\"strengths\":[],\"weaknesses\":[]}]. Include all applicable and inapplicable paths. For each applicable path include at least one honest located finding in either array; only if no finding is established leave both arrays empty and write \"no established finding\" in that metric's commentary. For inapplicable paths leave both arrays empty. Before returning, check every entry for the complete required fields and exact enums; do not use null or omit sourceNames (use []) or lyricPhrase (use \"\" if no dependency). Use the full structured finding fields and enums defined above; maximum 12 strengths and 12 weaknesses per path. Do not place evidence arrays directly on metric objects. Keep the original qualityTier, commentary, applicability and role fields on their original objects. Exact required evidence paths: "+JSON.stringify(calibrationTierPaths(schema))+".";
}
type CalibrationFailureKind="SCHEMA_COMPLEXITY"|"INVALID_REQUEST"|"INVALID_RESPONSE"|"TRUNCATED_RESPONSE"|"TRANSIENT_PROVIDER"|"PROVIDER_REJECTED"|"UNKNOWN";
export type CalibrationCallFailure={kind:CalibrationFailureKind;status:number|null};
class CalibrationTransportError extends Error {
  readonly kind:"INVALID_RESPONSE"|"TRUNCATED_RESPONSE";
  constructor(kind:"INVALID_RESPONSE"|"TRUNCATED_RESPONSE"){super("Normal calibration response "+(kind==="TRUNCATED_RESPONSE"?"was incomplete":"did not match the evidence transport"));this.name="CalibrationTransportError";this.kind=kind;}
}
export function decodeCompactCalibrationResponse(response:any,schema:any):any {
  const finish=response?.candidates?.[0]?.finishReason;
  if(finish==="MAX_TOKENS")throw new CalibrationTransportError("TRUNCATED_RESPONSE");
  if(finish&&finish!=="STOP"&&finish!=="FINISH_REASON_UNSPECIFIED")throw new CalibrationTransportError("INVALID_RESPONSE");
  try {
    if(typeof response?.text!=="string")throw Error();
    const parsed=JSON.parse(response.text);
    if(!parsed||typeof parsed!=="object"||Array.isArray(parsed)||typeof parsed.evidenceJson!=="string")throw Error();
    const entries=JSON.parse(parsed.evidenceJson);
    const expected=new Set(calibrationTierPaths(schema)),seen=new Set<string>();
    if(!Array.isArray(entries)||entries.length!==expected.size)throw Error();
    // Validate the entire envelope before attaching anything. Individual finding
    // admissibility is still decided by the existing server evidence validator.
    const attach:{node:any;strengths:unknown[];weaknesses:unknown[]}[]=[];
    for(const entry of entries){
      if(!entry||typeof entry!=="object"||typeof entry.path!=="string"||!expected.has(entry.path)||seen.has(entry.path)||
         !Array.isArray(entry.strengths)||!Array.isArray(entry.weaknesses)||entry.strengths.length>12||entry.weaknesses.length>12)throw Error();
      const node=at(parsed,entry.path);
      if(!node||typeof node!=="object"||Array.isArray(node)||typeof node.qualityTier!=="string"||typeof node.commentary!=="string")throw Error();
      seen.add(entry.path);
      attach.push({node,strengths:entry.strengths,weaknesses:entry.weaknesses});
    }
    if(seen.size!==expected.size)throw Error();
    for(const entry of attach){entry.node.strengths=entry.strengths;entry.node.weaknesses=entry.weaknesses;}
    delete parsed.evidenceJson;
    return parsed;
  }catch{throw new CalibrationTransportError("INVALID_RESPONSE");}
}
export function classifyCalibrationCallFailure(err:any,transient=false):CalibrationCallFailure {
  if(err instanceof CalibrationTransportError)return {kind:err.kind,status:null};
  const message=[err?.message,err?.error?.message,typeof err==="string"?err:""].filter(v=>typeof v==="string").join(" ");
  const raw=Number(err?.status??err?.code??err?.error?.code);
  const matched=message.match(/(?:["']?code["']?\s*:\s*|\bHTTP\s*)([45]\d\d)\b/i);
  const status=Number.isInteger(raw)&&raw>=400&&raw<=599?raw:matched?Number(matched[1]):null;
  if(status===400&&/schema[\s\S]{0,300}(?:too many states|too complex|complexity)|constraint[\s\S]{0,100}too many states/i.test(message))return {kind:"SCHEMA_COMPLEXITY",status};
  if(status===400||status===413||status===422)return {kind:"INVALID_REQUEST",status};
  if(transient)return {kind:"TRANSIENT_PROVIDER",status};
  if(status!==null)return {kind:"PROVIDER_REJECTED",status};
  return {kind:"UNKNOWN",status:null};
}
export function recordCalibrationCallFailure(c:any,call:number,err:unknown,transient=false){
  if(!usesEvidenceCalibration(c))return;
  (c.calibrationAudit.callFailures??={})[call]=classifyCalibrationCallFailure(err,transient);
}
const failureText:Record<CalibrationFailureKind,string>={
  SCHEMA_COMPLEXITY:"AI provider rejected the response schema as too complex; a retry without a compatibility correction is not appropriate.",
  INVALID_REQUEST:"AI provider rejected the analysis request; investigate the request before retrying.",
  INVALID_RESPONSE:"AI response was missing or malformed; the detailed assessment was not accepted.",
  TRUNCATED_RESPONSE:"AI response was truncated; the detailed assessment was not accepted.",
  TRANSIENT_PROVIDER:"AI provider reported a transient failure after the permitted attempts.",
  PROVIDER_REJECTED:"AI provider rejected the request; check the reported status before retrying.",
  UNKNOWN:"Failure cause was not established; check diagnostics before retrying."
};
export function calibrationFallbackWarning(c:any,calls:number[]):string {
  const failed=calls.filter(n=>c?.["subMetricsCall"+n+"Failed"]===true);
  if(!failed.length)return "";
  return "⚠️ LIVE ANALYSIS INCOMPLETE — detailed scores are unavailable; any fallback estimate is not fresh analysis. "+
    failed.map(n=>{const failure=c.calibrationAudit?.callFailures?.[n] as CalibrationCallFailure|undefined;
      const reason=failure&&Object.prototype.hasOwnProperty.call(failureText,failure.kind)?failureText[failure.kind]:failureText.UNKNOWN;
      return "Call "+n+": "+reason;}).join(" ")+" — ";
}

// Provisional beta policy: LRA describes delivered loudness movement, not musical tension.
export function getCalibrationDynamicsCaps(lra: number | undefined, contrast: number | undefined, source: string) {
  const l = typeof lra === "number" && Number.isFinite(lra) ? lra : undefined;
  const c = typeof contrast === "number" && Number.isFinite(contrast) ? contrast : undefined;
  const formerLraCap = l === undefined ? null : l<=2?72:l<=3?78:l<=4?82:l<=6?86:null;
  const formerContrastCap = c === undefined ? null : c<=.5?65:c<=2?Math.round(65+(c-.5)/1.5*15):c<=4?Math.round(80+(c-2)/2*5):null;
  const formerCaps=[formerLraCap,formerContrastCap].filter((v):v is number=>v!==null);
  const formerModulationCap=formerCaps.length?Math.min(...formerCaps):null;
  return {activeVarietyCap:source==="AURALIS"&&l!==undefined&&l<=3?(l<=2?72:78):null,
    formerLraCap,formerContrastCap,formerModulationCap,formerVarietyCap:formerModulationCap===null?null:Math.min(86,formerModulationCap+7)};
}

export const NORMAL_CALIBRATION_PROMPT = `Evaluate the actual audible result, not reputation, metadata, genre popularity, complexity, or a target numerical distribution. Conventional execution can be exceptional. Use the following quality tiers directly; no numerical default, target score, or starting score.
REFERENCE: outstanding reference-caliber achievement in THIS metric, supported by a specific convincing distinction and consequence.
EXCEPTIONAL: exceptional accomplishment or control, with located evidence establishing why it is exceptional.
ABOVE_AVERAGE: clearly distinguished performance beyond ordinary professional competence; identify the specific musical distinction and effect.
PROFESSIONAL_HIGH: strong professional execution with identifiable merit beyond merely effective execution; identify that merit.
PROFESSIONAL: demonstrated competent, effective realization of this specific metric without particular distinction. Mere functional effectiveness, clean timing or stylistic fit does not establish professional achievement in a different metric. A merely usable result with a meaningful musical limitation belongs at LIMITED; absence of a proven defect alone does not establish PROFESSIONAL.
LIMITED: functional but meaningfully limited accomplishment or control, including a located limitation in development, breadth or expressive impact in the specific achievement metric.
MATERIAL_ISSUE: material shortcomings with specific consequential impairment of that metric.
SEVERE: severe shortcomings substantially compromising the assessed function throughout the work.
Judge each metric independently. A generic functional hook or chord pattern may be LIMITED in melodic identity or harmonic interest even when execution is clean. Do not confuse a lack of technical defects with creative distinction. Conversely do not mistake simple but genuinely expressive music for limited achievement. A song-wide limitation must name actual affected sections or time spans (e.g. the repeated verse and chorus passages) rather than "this song". Do not force a distribution or use AI origin, reputation or technical filename as evidence.
Control metrics judge sustained control and musical effectiveness, including conventional, sparse or exposed material. Achievement metrics judge actual creative or musical achievement within the metric definition, not novelty for its own sake. A conventional chord vocabulary may be narrow yet exceptionally effective; distinguish breadth from execution. Genre appropriateness removes an unfair penalty, but neither genre nor a raw measurement establishes quality.
Decide from evidence before assigning the tier. For EVERY applicable tiered metric, at every tier, give at least one concrete audible finding with a specific section, section list, or time span and its musical consequence. A high tier needs a located strength demonstrating the claimed distinction; a below-professional tier needs a located weakness with meaningful consequence. At 85 or 88, describe what establishes competent or strong execution; do not substitute generic praise. If no finding can honestly be established, leave both evidence arrays empty and explicitly state "no established finding" in the metric commentary; the tier is an estimate only. Do not invent findings to complete the response. Minor imperfections, even repeated ones, need not preclude excellence. Severity and recurrence are distinct. Acknowledge uncertainty. Do not manufacture weaknesses or conceal them. Never treat density, warmth, narrow stereo, simplicity, vintage sound or intentional rhythmic pocket as defects by themselves.
For every tiered child return strengths and weaknesses arrays. An applicable metric needs a real finding in at least one array, or both empty with the explicit no-established-finding commentary; an inapplicable metric has both arrays empty. Each strength has observation, location (section or time), consequence, confidence CLEAR/PROBABLE/UNCERTAIN, sourceNames (every exact source identity necessary to the finding must be declared; do not omit dependencies. Prefer genuinely source-neutral functional descriptions when identity is uncertain; incidental mentions do not verify identity), lyricPhrase (empty unless the observation depends on an actual quoted phrase). Each weakness uses the same fields plus severity MINOR_ISOLATED/NOTICEABLE_LIMITED/RECURRING/STRUCTURAL, recurrence ISOLATED/REPEATED/THROUGHOUT and impact MINOR/NOTICEABLE/MATERIAL/SEVERE. Severity is not determined by repetition alone. Use multiple entries when genuinely distinct locations matter. Commentary must reflect the evidence, without invented processing history or scoring arithmetic. Do not claim isolated instruments, masking or compression settings from stereo measurements. Treat Auralis values as supporting or contrary descriptive evidence, never points. Corroborate an actual located consequential engineering weakness only within its own metric. Low air, spectral flatness, PLR or unusual spectral shares do not establish a defect. Do not transfer engineering weaknesses to harmonic or formal composition. Raw DSP proxies are not isolated-source measurements. Keep all applicability and independent role-audit requirements. Use N/A only when the metric genuinely does not apply, not for a low-quality performance.`;
const METRIC_DEFINITION_TEXT: Record<number,string> = {
  1:`Spectral Match: tonal balance in intended musical context; no measured genre-reference match is established. Dynamic Variety: variation in delivered intensity across sections, not creative tension alone. Aesthetic Design: intentional audible sonic architecture; Palette Cohesion: complementary textures within their musical context, not mere timbral uniformity. Space & Density: intelligibility and musical use of space, including intentional dense arrangements. Mud Prevention: diagnostic only, no validated quality verdict. Midrange Spacing: audible clarity of principal roles, not a flatness threshold. Low-End Division: separation of independently audible percussion and independent sustained bass; if the roles are absent or not established, mark not applicable. Return all existing source role fields; pitched attacks, generic pulses and ostinati are not drums. Sibilance Shaving: actual vocal/spoken consonants only; instrumental tracks are not applicable. Stereo Width: appropriate image, placement and mono compatibility; no universal preferred width. SEO fields are blind and not applicable.`,
  2:`Artistic Alignment: conviction and coherent creative identity. Atmospheric Depth: effective dimension and depth, not quantity of reverb. Harmonic Intrigue: musical harmonic interest, not complexity alone. Palette Synergy: complementary artistic contributions of audible textures. Interval Memory: memorable melodic contour. Syllabic Placement: effective lyric syllable placement, not applicable without lyrics. Dynamic Modulation: musical expressive movement and tension, not determined by LRA. Climax Trajectory: preparation, impact and resolution in musical context, not automatically the loudest moment. Vocal Pocketing and Poetic Brevity: effective vocal phrasing and lyrical economy; not applicable without the relevant vocal/lyric material. Mood valence, speechiness and acousticness are descriptive numeric continua, not quality tiers.`,
  3:`Structural Build: effective preparation and pacing. Melodic Tension: effective melodic anticipation and release. Hook Placement: effectiveness of motif or hook placement, not fame or presumed retention. Sectional Contrast: effective differentiation of musical sections. Pitch Accuracy: sustained note targeting and intonation in context; honor expressive inflection. Dynamic Delivery: expressive vocal phrasing and control, not inferred compression. Vocal Layer Fit: only when real backing/doubled/harmony layers are present; solo lead is N/A and return backingVocalLayersPresent honestly. Timeline Grid Cohesion: stable musical pocket, not necessarily mechanical alignment. Transient Punch: audible articulation and impact; crest/LUFS can support but not prove this. Melodic Staging: placement and intelligibility. Instrumental Warmth: musically effective timbral body, not a universal spectral ideal. Meaning Clarity and Cliche Avoidance: actual themes and lyrical craft, N/A without lyrics; do not invent quotes. Chord Dynamics: effective harmonic movement and voice-leading; detected vocabulary is corroborative only. Harmonic Variety: breadth of distinct harmonic vocabulary, not overall craft. Form and Structure: pacing, development and resolution; valid forms include instrumental, through-composed and minimalist works; do not invent verse/chorus labels. Independently return lowEndRoleAudit: identify a specific low-percussion source and separate bass foundation from scratch, with distinct audible cue; if uncertain do not corroborate. Do not infer drums from rhythmic pitched attacks or onset bars. Do not infer electronic genre from sampled orchestral timbres.`
};
// Explicit metric types and domain-specific anchors complement, rather than replace,
// the original applicability, safety and source-role instructions.
export const CALIBRATION_METRIC_ANCHORS:Record<number,Record<string,[string,string]>>={
 1:{
  spectralMatch:["MIXED","85: competent tonal balance supporting audible roles; 88: identifiable coherent tonal relationships; 90+: located distinctive clarity/intent; limited: audible adverse balance consequence, not spectral share alone"],
  dynamicVariety:["MIXED","85: effective delivered variation; 88: meaningful sectional differentiation; 90+: unusually effective sustained contrast; limited: ineffective intensity movement"],
  paletteCohesion:["MIXED","85: compatible timbres; 88: identifiable complementary interaction; 90+: distinctive integrated palette; limited: ineffective or interfering timbres"],
  aestheticDesign:["ACHIEVEMENT","85: coherent realized sonic design with audible musical effect; 88: identifiable creative merit; 90+: distinctive realized sonic architecture; limited: generic or poorly realized sonic identity with consequence"],
  spaceAndDensity:["MIXED","85: usable intelligibility; 88: purposeful role organization; 90+: distinctive spatial/density design; limited: audible crowding or ineffective space"],
  sibilanceShaving:["CONTROL","85: intelligible controlled consonants; 88: strong preservation of articulation; 90+: exceptional located control; limited: harshness or excessive suppression"],
  lowEndDivision:["CONTROL","85: established independent roles function; 88: clear complementary articulation; 90+: distinguished control; limited: audible competition of verified roles"],
  midrangeSpacing:["CONTROL","85: principal roles intelligible; 88: consistently clear organization; 90+: distinguished separation in exposed/dense passages; limited: audible obscuring, never flatness alone"],
  stereoWidth:["CONTROL","85: appropriate usable image; 88: purposeful placement/compatibility; 90+: distinctive spatial control; limited: audible ineffective spatial relationship or instability"]
 },
 2:{
  artisticAlignment:["ACHIEVEMENT","85: coherent style; 88: identifiable expressive identity; 90+: distinctive conviction with musical consequence; limited: generic or under-realized identity"],
  atmosphericDepth:["ACHIEVEMENT","85: effective spatial depth serving the arrangement; 88: purposeful perspective; 90+: distinctive expressive depth; limited: ineffective depth"],
  harmonicIntrigue:["ACHIEVEMENT","85: competent harmonic movement sustaining musical interest; 88: identifiable expressive harmonic merit; 90+: distinctive compelling harmonic decision; limited: undifferentiated harmonic behavior that constrains interest"],
  paletteSynergy:["ACHIEVEMENT","85: complementary textures; 88: meaningful artistic interaction; 90+: distinctive contribution; limited: textures contribute little to expression"],
  intervalMemory:["ACHIEVEMENT","85: recognizable contour; 88: identifiable memorable merit; 90+: distinctive recurring contour; limited: weak melodic identity"],
  syllabicPlacement:["MIXED","85: natural syllable fit; 88: purposeful phrasing; 90+: distinctive expressive placement; limited: awkward fit impairing phrasing"],
  dynamicModulation:["ACHIEVEMENT","85: effective expressive development across sections; 88: purposeful development; 90+: distinctive tension and release; limited: static or ineffective development; LRA is not musical tension"],
  climaxTrajectory:["ACHIEVEMENT","85: effective preparation and satisfying payoff; 88: convincing build and resolution; 90+: exceptional located payoff; limited: weak development or payoff; measured peak is not climax"],
  vocalPocketing:["MIXED","85: effective rhythmic fit; 88: expressive pocket; 90+: distinctive phrasing/control; limited: consequential phrasing weakness"],
  poeticBrevity:["ACHIEVEMENT","85: effective lyrical economy; 88: expressive density; 90+: distinctive concision; limited: redundant language that impairs expression"]
 },
 3:{
  structuralBuild:["ACHIEVEMENT","85: competent pacing with meaningful progression; 88: purposeful preparation; 90+: distinctive development; limited: ineffective preparation"],
  melodicTension:["ACHIEVEMENT","85: effective melodic direction with audible tension/release; 88: purposeful anticipation and release; 90+: distinctive musical effect; limited: undifferentiated or ineffective development"],
  hookPlacement:["ACHIEVEMENT","85: effective recurring motif placed to serve the musical arc; 88: identifiable placement merit; 90+: distinctive reinforcement with located musical effect; limited: weakly established hook function"],
  sectionalContrast:["ACHIEVEMENT","85: effective differentiation serving sectional roles; 88: purposeful contrasts; 90+: distinctive sectional relationship; limited: inadequate contrast or transition effect"],
  pitchAccuracy:["CONTROL","85: competent note targeting; 88: strong intentional intonation; 90+: distinguished control; limited: consequential instability"],
  dynamicDelivery:["MIXED","85: competent expressive vocal delivery; 88: expressive control; 90+: distinguished phrasing; limited: ineffective expression or control"],
  vocalLayerFit:["CONTROL","85: genuine layers fit; 88: coordinated intelligible layering; 90+: distinguished interaction; limited: audible interference; N/A absent layers"],
  timelineGridCohesion:["CONTROL","85: competent timing; 88: strong pocket and coordination; 90+: distinguished intentional rhythmic control; limited: consequential timing errors"],
  transientPunch:["CONTROL","85: competent audible articulation serving the material; 88: effective controlled impact; 90+: distinguished articulation; limited: audible loss of impact; PLR alone is not a defect"],
  melodicStaging:["CONTROL","85: principal melody intelligible; 88: purposeful placement; 90+: distinguished staging; limited: audible obscuring"],
  instrumentalWarmth:["MIXED","85: effective tonal body serving instrumental roles; 88: purposeful expressive timbre; 90+: distinguished timbral effectiveness; limited: tonal body undermines musical effect"],
  meaningClarity:["ACHIEVEMENT","85: understandable themes; 88: expressive communication; 90+: distinctive clarity; limited: ineffective communication"],
  clicheAvoidance:["ACHIEVEMENT","85: competent lyrical language communicating intent; 88: expressive specificity; 90+: distinctive lyric craft; limited: generic language limits expression"],
  chordDynamics:["ACHIEVEMENT","85: effective harmonic movement serving the composition; 88: identifiable voice-leading merit; 90+: distinguished harmonic contribution; limited: ineffective harmonic motion"],
  harmonicVariety:["ACHIEVEMENT","85: competent breadth for the actual writing; 88: purposeful varied vocabulary; 90+: distinguished breadth; limited: restricted vocabulary constrains this metric, not overall quality"],
  formAndStructure:["ACHIEVEMENT","85: coherent, effectively developed musical form; 88: purposeful pacing/development; 90+: distinguished formal achievement; limited: consequential formal weakness"]
 }
};
export const NORMAL_METRIC_DEFINITIONS:Record<number,string>=Object.fromEntries(Object.entries(METRIC_DEFINITION_TEXT).map(([call,definition])=>[call,definition+"\nMetric-specific calibration: "+Object.entries(CALIBRATION_METRIC_ANCHORS[Number(call)]).map(([name,[kind,anchors]])=>name+" ["+kind+"]: "+anchors).join("; ")+"."]));
type Evidence = { observation: string; location: string; consequence: string; confidence: string; sourceNames: string[]; lyricPhrase: string; severity?: string; recurrence?: string; impact?: string };
const present = (v: unknown, max=800): v is string => typeof v==="string" && v.trim().length>0 && v.length<=max;
const located = (v: unknown): v is string => present(v,160) && !/^(?:unknown|none|n\/?a|unspecified|somewhere|not established|not applicable|this song|the track|the recording|various|multiple sections)$/i.test(v.trim());
function validEvidence(value: unknown, weakness: boolean): value is Evidence {
  if (!value || typeof value!=="object") return false;
  const e=value as Evidence;
  return present(e.observation) && located(e.location) && present(e.consequence) &&
    ["CLEAR","PROBABLE","UNCERTAIN"].includes(e.confidence) &&
    Array.isArray(e.sourceNames) && e.sourceNames.length<=12 && e.sourceNames.every(n=>present(n,100)) &&
    typeof e.lyricPhrase==="string" && e.lyricPhrase.length<=300 &&
    (!weakness || (["MINOR_ISOLATED","NOTICEABLE_LIMITED","RECURRING","STRUCTURAL"].includes(e.severity??"") &&
      ["ISOLATED","REPEATED","THROUGHOUT"].includes(e.recurrence??"") &&
      ["MINOR","NOTICEABLE","MATERIAL","SEVERE"].includes(e.impact??"")));
}
export function checkMetricEvidence(metric:any, eligible:(e:Evidence)=>boolean=()=>true, preserveEstimate=false) {
  const score=numeric(metric?.score);
  if(score===null||metric?.applicable===false||metric?.scoringStatus==="DIAGNOSTIC_ONLY")return {score,reasons:[] as string[],strengths:[] as Evidence[],weaknesses:[] as Evidence[]};
  const strengths=(Array.isArray(metric.strengths)?metric.strengths.slice(0,12):[]).filter((v:unknown)=>validEvidence(v,false)).filter((e:Evidence)=>e.confidence==="CLEAR"&&eligible(e)) as Evidence[];
  const weaknesses=(Array.isArray(metric.weaknesses)?metric.weaknesses.slice(0,12):[]).filter((v:unknown)=>validEvidence(v,true)).filter((e:Evidence)=>e.confidence==="CLEAR"&&eligible(e)) as Evidence[];
  let result=score;const reasons:string[]=[];
  if(score>=90&&!strengths.length){if(!preserveEstimate)result=88;reasons.push("HIGH_TIER_WITHOUT_LOCATED_ELIGIBLE_STRENGTH");}
  const meaningful=weaknesses.filter(e=>e.impact!=="MINOR");
  if(new Set(weaknesses.filter(e=>e.severity==="MINOR_ISOLATED").map(e=>normalized(e.observation))).size < weaknesses.filter(e=>e.severity==="MINOR_ISOLATED").length) reasons.push("REPEATED_ISOLATED_OBSERVATION_REQUIRES_REVIEW; no recurrence-only penalty");
  if(score<85&&!meaningful.length){if(!preserveEstimate)result=85;reasons.push("LOW_TIER_WITHOUT_ELIGIBLE_CONSEQUENTIAL_WEAKNESS");}
  const isolatedNoticeableLocations=new Set(weaknesses.filter(e=>e.impact==="NOTICEABLE"&&e.recurrence==="ISOLATED").map(e=>normalized(e.location)));
  if(isolatedNoticeableLocations.size>=2&&result>79){result=79;reasons.push("CONSEQUENTIAL_WEAKNESS_NOTICEABLE_DISTINCT_LOCATIONS; ceiling=79");}
  for(const e of weaknesses){
    if(e.severity==="MINOR_ISOLATED"&&(e.recurrence!=="ISOLATED"||e.impact!=="MINOR"))reasons.push("SEVERITY_RECURRENCE_INCONSISTENT; consequence and recurrence assessed separately");
    if(e.severity==="STRUCTURAL"&&e.recurrence!=="THROUGHOUT")reasons.push("STRUCTURAL_RECURRENCE_INCONSISTENT; consequence assessed separately");
    const cap=e.impact==="SEVERE"&&e.recurrence==="THROUGHOUT"?58:e.impact==="MATERIAL"||e.impact==="SEVERE"?71:e.impact==="NOTICEABLE"&&e.recurrence!=="ISOLATED"?79:e.impact==="NOTICEABLE"?88:null;
    if(cap!==null&&result>cap){result=cap;reasons.push("CONSEQUENTIAL_WEAKNESS_"+e.impact+"_"+e.recurrence+"; ceiling="+cap);}
  }
  return {score:result,reasons,strengths,weaknesses};
}
type AssessmentStatus = "MEASURED"|"SUPPORTED"|"LIMITED_EVIDENCE"|"UNAVAILABLE"|"NOT_APPLICABLE"|"DIAGNOSTIC_ONLY";
type FindingDisposition = "STRUCTURE"|"LOCATION"|"CONSEQUENCE"|"CONFIDENCE"|"DEPENDENCY"|"DUPLICATE"|"EXCESS"|"ACCEPTED";
type ConfidenceCounts=Record<"CLEAR"|"PROBABLE"|"UNCERTAIN"|"INVALID_OR_MISSING",number>;
type FunnelPart = { confidenceCounts?:ConfidenceCounts; arrayStatus:"PRESENT"|"EMPTY"|"MISSING_OR_MALFORMED"; received:number; counts:Record<FindingDisposition,number> };
type EvidenceFunnel = {strengths:FunnelPart;weaknesses:FunnelPart};
function evidenceDisposition(v:unknown,weakness:boolean):FindingDisposition|"VALID" {
  if(!v||typeof v!=="object")return "STRUCTURE";
  const e=v as Evidence;
  if(!present(e.observation)||!["CLEAR","PROBABLE","UNCERTAIN"].includes(e.confidence)||
    !Array.isArray(e.sourceNames)||e.sourceNames.length>12||!e.sourceNames.every(n=>present(n,100))||
    typeof e.lyricPhrase!=="string"||e.lyricPhrase.length>300||
    (weakness&&(!["MINOR_ISOLATED","NOTICEABLE_LIMITED","RECURRING","STRUCTURAL"].includes(e.severity??"")||
    !["ISOLATED","REPEATED","THROUGHOUT"].includes(e.recurrence??"")||
    !["MINOR","NOTICEABLE","MATERIAL","SEVERE"].includes(e.impact??""))))return "STRUCTURE";
  if(!located(e.location))return "LOCATION";
  if(!present(e.consequence))return "CONSEQUENCE";
  if(e.confidence!=="CLEAR")return "CONFIDENCE";
  return "VALID";
}
function funnelPart(raw:unknown,weakness:boolean,eligible:(e:Evidence)=>boolean,scopeEligible?:(e:Evidence)=>boolean,recordConfidence=false){
  const counts:Record<FindingDisposition,number>={STRUCTURE:0,LOCATION:0,CONSEQUENCE:0,CONFIDENCE:0,DEPENDENCY:0,DUPLICATE:0,EXCESS:0,ACCEPTED:0};
  const values=Array.isArray(raw)?raw:[], accepted:Evidence[]=[],seen=new Set<string>();
  for(let i=0;i<values.length;i++){
    const e=values[i] as Evidence;
    let disposition=i>=12?"EXCESS":evidenceDisposition(e,weakness);
    if(disposition==="VALID"){
      if(scopeEligible&&!scopeEligible(e))disposition="LOCATION";
      else if(!eligible(e))disposition="DEPENDENCY";
      else{
        // Count the same observation at the same location once, regardless of
        // variation in phrasing of the consequence or confidence.
        const key=normalized(e.location)+"|"+normalized(e.observation);
        if(seen.has(key))disposition="DUPLICATE";
        else{seen.add(key);accepted.push(e);disposition="ACCEPTED";}
      }
    }
    counts[disposition]++;
  }
  const confidenceCounts:ConfidenceCounts={CLEAR:0,PROBABLE:0,UNCERTAIN:0,INVALID_OR_MISSING:0};
  if(recordConfidence)for(const e of values){
    const confidence=e?.confidence;
    confidenceCounts[confidence==="CLEAR"||confidence==="PROBABLE"||confidence==="UNCERTAIN"?confidence:"INVALID_OR_MISSING"]++;
  }
  const part:FunnelPart={...(recordConfidence?{confidenceCounts}:{}),arrayStatus:!Array.isArray(raw)?"MISSING_OR_MALFORMED":values.length?"PRESENT":"EMPTY",received:values.length,counts};
  return {part,accepted};
}
export function evaluateCalibrationV2(metric:any,eligible:(e:Evidence)=>boolean=()=>true){
  const st=funnelPart(metric?.strengths,false,eligible),wk=funnelPart(metric?.weaknesses,true,eligible);
  const funnel:EvidenceFunnel={strengths:st.part,weaknesses:wk.part};
  const original=numeric(metric?.score);
  const result=checkMetricEvidence({...metric,strengths:st.accepted,weaknesses:wk.accepted});
  let status:AssessmentStatus=metric?.scoringStatus==="DIAGNOSTIC_ONLY"?"DIAGNOSTIC_ONLY":metric?.applicable===false?"NOT_APPLICABLE":original===null?"UNAVAILABLE":"SUPPORTED";
  if(status==="SUPPORTED"){
    const hasStrength=st.accepted.length>0;
    const meaningful=wk.accepted.filter(e=>e.impact!=="MINOR");
    // A severe proposed tier needs evidence of corresponding consequence.
    const supportsLow=original!>=85?true:original!<=58?meaningful.some(e=>e.impact==="SEVERE"&&e.recurrence==="THROUGHOUT"):original!<=71?meaningful.some(e=>e.impact==="MATERIAL"||e.impact==="SEVERE"):meaningful.length>0;
    const insufficient=(!hasStrength&&!meaningful.length&&wk.accepted.length===0)||(original!>=90&&!hasStrength)||!supportsLow;
    if(insufficient)status="LIMITED_EVIDENCE";
    // A genuinely consequential accepted weakness can still constrain the
    // bounded contribution, even when the original estimate is unsupported.
    if(status==="LIMITED_EVIDENCE"){
      const bounded=Math.max(85,Math.min(88,original!));
      const constrained=checkMetricEvidence({...metric,score:bounded,strengths:st.accepted,weaknesses:wk.accepted});
      result.score=constrained.score;
      // A supported consequential ceiling may establish an adverse tier even if the proposed high tier did not have a strength. Retain provisional status when the original low estimate is more extreme than the evidence.
      if(original!>=85&&result.score!==null&&result.score<85&&meaningful.length>0)status="SUPPORTED";
      result.reasons=[...new Set([...result.reasons,...constrained.reasons,...(status==="LIMITED_EVIDENCE"?["LIMITED_EVIDENCE_BOUNDED_CONTRIBUTION"]:[])])];
    }
  }
  return {...result,status,proposedScore:original,funnel};
}
// New normal analyses preserve an unsupported estimate at every tier. Accepted
// consequential weaknesses may establish a lower supported tier, never raise one.
// Historical V2 retains its original evaluator and reporting semantics.
// Whole-track observations may establish sustained control, not a located event.
const episodicPaths=/\.(?:hookPlacement|sectionalContrast|structuralBuild|melodicTension|dynamicModulation|climaxTrajectory|intervalMemory|dynamicVariety)$/;
// Match complete broad-scope phrases only; do not reject a real section or time
// merely because it contains words such as "throughout" or "entire".
const broadScope=/^(?:(?:(?:across|over|throughout) )?(?:the )?(?:(?:entire|whole) (?:track|song|recording)|all sections)|(?:across|over|throughout) (?:the )?(?:track|song|recording)|throughout|song-wide|track-wide)$/i;
const isBroadScope=(location:string)=>broadScope.test(location.trim().replace(/\s+/g," ").replace(/\.$/,""));
export function evaluateListeningCalibration(metric:any,eligible:(e:Evidence)=>boolean=()=>true,technicalPath?:string){
  const st=funnelPart(metric?.strengths,false,eligible,technicalPath&&episodicPaths.test(technicalPath)?e=>!isBroadScope(e.location):undefined,!!technicalPath),wk=funnelPart(metric?.weaknesses,true,eligible,undefined,!!technicalPath);
  const funnel:EvidenceFunnel={strengths:st.part,weaknesses:wk.part};
  const original=numeric(metric?.score);
  const result=checkMetricEvidence({...metric,strengths:st.accepted,weaknesses:wk.accepted},()=>true,true);
  let status:AssessmentStatus=metric?.scoringStatus==="DIAGNOSTIC_ONLY"?"DIAGNOSTIC_ONLY":metric?.applicable===false?"NOT_APPLICABLE":original===null?"UNAVAILABLE":"SUPPORTED";
  if(status==="SUPPORTED"){
    const hasStrength=st.accepted.length>0;
    const meaningful=wk.accepted.filter(e=>e.impact!=="MINOR");
    const supportsLow=original!>=85?true:original!<=58?meaningful.some(e=>e.impact==="SEVERE"&&e.recurrence==="THROUGHOUT"):original!<=71?meaningful.some(e=>e.impact==="MATERIAL"||e.impact==="SEVERE"):meaningful.length>0;
    const insufficient=(!hasStrength&&!wk.accepted.length)||(original!>=(technicalPath?85:90)&&!hasStrength)||!supportsLow;
    if(insufficient){
      // A valid consequential weakness may independently support an adverse tier.
      if(original!>=85&&result.score!==null&&result.score<85&&meaningful.length>0){
        status="SUPPORTED";
      }else{
        status="LIMITED_EVIDENCE";
        result.score=original;
        // No cap was applied to this provisional estimate; do not claim one.
        result.reasons=result.reasons.filter(r=>!r.startsWith("CONSEQUENTIAL_WEAKNESS"));
        result.reasons.push("LIMITED_EVIDENCE_RAW_ESTIMATE");
      }
    }
  }
  return {...result,status,proposedScore:original,funnel};
}
function evidenceReviewExplanation(reasons:string[]):string {
  const notes:string[]=[];
  if(reasons.some(r=>r.startsWith("HIGH_TIER_WITHOUT")))notes.push("The proposed high estimate lacks an eligible located strength.");
  if(reasons.some(r=>r.startsWith("LOW_TIER_WITHOUT")))notes.push("The proposed adverse estimate lacks eligible consequential evidence. The original criticism is not an accepted finding.");
  if(reasons.includes("LIMITED_EVIDENCE_BOUNDED_CONTRIBUTION"))notes.push("Limited evidence: the original estimate is provisional. The bounded contribution used in totals is not a confirmed quality judgment.");
  if(reasons.includes("LIMITED_EVIDENCE_RAW_ESTIMATE"))notes.push("Limited evidence: Estimate only. The original numeric estimate contributes unchanged; it is not a confirmed quality judgment.");
  if(reasons.some(r=>r.startsWith("CONSEQUENTIAL_WEAKNESS")))notes.push("The final score reflects the musical consequence and recurrence of retained weaknesses, including distinct affected locations where relevant.");
  return notes.join(" ");
}
export function applyCalibrationEvidence(c:any,eligible:(e:Evidence,path:string)=>boolean=()=>true) {
  if(!usesEvidenceCalibration(c))return;
  for(const row of Object.values(c.calibrationAudit.metrics) as MetricAudit[]){
    if(!row.originalTier||row.path.endsWith(".mudPrevention"))continue;
    const metric=at(c,row.path);
    if(!metric)continue;
    // Applicability may have changed during independent role reconciliation. An originally N/A placeholder is not a quality estimate.
    if(metric.applicable!==false&&!row.originalApplicable){metric.score=null;}
    const result=usesListeningEstimatePolicy(c)
      ? evaluateListeningCalibration(metric,e=>eligible(e,row.path),usesTechnicalAuthorityV2(c)?row.path:undefined)
      : evaluateCalibrationV2(metric,e=>eligible(e,row.path));
    row.evidenceFunnel=result.funnel;row.assessmentStatus=result.status;row.proposedScore=result.proposedScore;row.contribution=result.score;
    metric.calibrationAssessmentStatus=result.status;metric.calibrationProposedScore=result.proposedScore;
    if(result.score!==null&&(result.score!==metric.score||result.status==="LIMITED_EVIDENCE")){
      metric.score=result.score;
      metric.commentary=(metric.commentary??"")+" Evidence review: "+evidenceReviewExplanation(result.reasons)+(result.status==="LIMITED_EVIDENCE"?" Proposed estimate "+result.proposedScore+(usesListeningEstimatePolicy(c)?"; unchanged aggregate contribution ":"; bounded aggregate contribution ")+result.score+".":"");
      row.stages.push({stage:"SERVER_EVIDENCE",score:result.score,applicable:metric.applicable!==false,reason:result.reasons.join("; ")});
    }else if(result.reasons.length){
      row.stages.push({stage:"SERVER_EVIDENCE",score:result.score,applicable:metric.applicable!==false,reason:result.reasons.join("; ")});
    }
    metric.acceptedStrengths=result.strengths;
    metric.acceptedWeaknesses=result.weaknesses;
  }
}

type SourceObservation = {name:string;confidence:string;decision:string};
type AgreementResult = { sources: {name:string;status:string;calls:number[]}[]; lyricStatus:string; lyricPhrase:string|null };
const normalized = (s:string)=>s.trim().toLowerCase().replace(/\s+/g," ");
const phraseKey = (s:string)=>normalized(s.normalize("NFKC")).replace(/[“”‘’"'.!?;,]/g,"").trim();
export function calibrationSourceContext(c:any):string {
  const names=Array.isArray(c?.audibleSources)?c.audibleSources.slice(0,24).map((s:any)=>s?.name).filter((v:unknown)=>present(v,100)):[];
  return "\nSource reconciliation only: earlier candidate names (not facts): "+JSON.stringify(names)+". Independently listen; return CONFIRM, QUESTION or REJECT per candidate and add genuinely audible alternatives. Do not anchor quality judgments to these candidates. Do not inherit any lyric phrase.";
}
export function reconcileCalibrationAgreement(c:any):AgreementResult {
  const inputs=[c,c?.subMetricsCall1Failed?null:c?.subMetricsCall1,c?.subMetricsCall2Failed?null:c?.subMetricsCall2,c?.subMetricsCall3Failed?null:c?.subMetricsCall3];
  const map=new Map<string,{name:string;clear:Set<number>;contested:boolean}>();
  inputs.forEach((input,call)=>{
    if(!Array.isArray(input?.audibleSources))return;
    for(const v of input.audibleSources.slice(0,24) as SourceObservation[]){
      if(!v||!present(v.name,100)||!["CLEAR","PROBABLE","UNCERTAIN"].includes(v.confidence)||!["CONFIRM","QUESTION","REJECT"].includes(v.decision))continue;
      const key=normalized(v.name),item=map.get(key)??{name:v.name,clear:new Set<number>(),contested:false};
      if(v.decision!=="CONFIRM")item.contested=true;
      if(v.decision==="CONFIRM"&&v.confidence==="CLEAR")item.clear.add(call);
      map.set(key,item);
    }
  });
  const sources=[...map.values()].map(v=>({name:v.name,status:v.contested?"CONTESTED":v.clear.size>=2?"MODEL_AGREEMENT":"UNCONFIRMED",calls:[...v.clear]}));
  const first=inputs[0]?.hookPhrase,last=inputs[3]?.hookPhrase;
  const haveBoth=first?.confidence==="CLEAR"&&last?.confidence==="CLEAR"&&present(first.text,300)&&present(last.text,300);
  const agreed=haveBoth&&phraseKey(first.text)!==""&&phraseKey(first.text)===phraseKey(last.text);
  return {sources,lyricStatus:agreed?"MODEL_AGREEMENT":haveBoth?"DISAGREEMENT":"NOT_ESTABLISHED",lyricPhrase:agreed?first.text:null};
}
export const MAIN_FINDING_PATHS = Object.freeze([
 "subMetricsCall1.spectralMatch","subMetricsCall1.midrangeSpacing","subMetricsCall1.stereoWidth",
 "subMetricsCall1.sibilanceShaving","subMetricsCall1.dynamicVariety","subMetricsCall1.spaceAndDensity",
 "subMetricsCall1.paletteCohesion","subMetricsCall1.aestheticDesign","subMetricsCall1.lowEndDivision",
 "subMetricsCall3.instrumentalStagingSubs.transientPunch","subMetricsCall3.instrumentalStagingSubs.instrumentalWarmth",
 "subMetricsCall3.vocalTrackingSubs.pitchAccuracy","subMetricsCall3.vocalTrackingSubs.dynamicDelivery",
 "subMetricsCall3.compositionFlowSubs.structuralBuild","subMetricsCall3.compositionFlowSubs.sectionalContrast",
 "subMetricsCall2.acousticTension.dynamicModulation","subMetricsCall2.acousticTension.climaxTrajectory"
]);
export const MAIN_FINDINGS_PROMPT = "\nIn mainFindingsJson, return a JSON STRING encoding an array of {path,weaknesses} entries for actual CLEAR consequential listening concerns only, with fields observation, location, consequence, confidence (CLEAR), sourceNames (array), lyricPhrase (string), severity (MINOR_ISOLATED / NOTICEABLE_LIMITED / RECURRING / STRUCTURAL), recurrence (ISOLATED / REPEATED / THROUGHOUT), impact (MINOR / NOTICEABLE / MATERIAL / SEVERE). Use [] if none. No inferred defects from a spectrum or filename. No duplicate paths. Allowed paths: "+JSON.stringify(MAIN_FINDING_PATHS);
export const TECHNICAL_MAIN_COMPLETENESS_PROMPT=" Every consequential clear concern asserted in your main narrative must also be represented in mainFindingsJson with the corresponding allowed metric, affected section and audible consequence. If only an uncertain hypothesis, explicitly label it uncertain in prose; do not invent evidence to fill the array. An empty array means no clear consequential structured concern, not verification of every prose claim.";
export const TECHNICAL_CALL3_EVIDENCE_PROMPT=" Call 3 specifically: for each applicable composition-flow, vocal, instrumental-staging, lyric and theory metric, listen independently for a concrete audible observation and its musical consequence. CLEAR means confidence that this particular observation is audible at the stated section, not certainty of artistic merit, source identity, intent, or professional excellence. Ordinary control can be clearly audible; confidently heard limitations can also support lower tiers. If the observation is only probable or uncertain, use PROBABLE or UNCERTAIN honestly; never upgrade confidence to obtain a numerical result. A clearly located strength does not cancel a distinct consequential weakness. Assess each metric independently; use an empty evidence array when no defensible finding is heard. Select the tier from the actual evidence, not a routine 85 or a previous score. Do not invent lyric text, instrument identities, event locations, or evidence to complete fields.";
export const TECHNICAL_DETAIL_EVIDENCE_PROMPT=" Assess each metric on its own merit: distinguish sustained competent control from specific achievement and meaningful limitations. At 85/88 include a concrete positive audible result for THIS metric; a minor imperfection alone is not positive evidence. For event-dependent strengths (hook, sectional contrast, build, melodic tension, dynamic modulation, climax, interval memory, dynamic variety), give the actual relevant section(s) or time spans; do not use entire track or song-wide as the location. For a recurring motif give at least two actual occurrences if audible, describing placement and effect, without quoting words or naming uncertain sources. Only declare lyricPhrase when the observation genuinely depends on exact transcribed words. For cliché avoidance assess concrete lyrical imagery or conventional phrasing and its expressive consequence at a real section; if uncertain leave evidence empty, not a fabricated quotation or generic criticism. Independently report weaknesses and strengths; do not anchor to the main-pass tier.";
export function captureTechnicalMainFindings(c:any) {
 if(!usesTechnicalAuthority(c))return;
 const raw=c.mainFindingsJson;delete c.mainFindingsJson;
 const audit:CalibrationAudit=c.calibrationAudit;
 if(usesTechnicalAuthorityV2(c)){
  // Original prose is not a validated finding. Retain it even with a valid
  // empty or invalid structured envelope; no keyword-based score inference.
  const contexts:Record<string,string>={};
  for(const [path,value] of Object.entries({
   "mixQuality.score":c.mixQuality?.dominanceIssues,
   "mixQuality.frequencyBalance.lowEnd":c.mixQuality?.frequencyBalance?.lowEnd,
   "mixQuality.frequencyBalance.midrange":c.mixQuality?.frequencyBalance?.midrange,
   "mixQuality.frequencyBalance.highEnd":c.mixQuality?.frequencyBalance?.highEnd,
   "mixQuality.stereoField":c.mixQuality?.stereoField,
   "scores.overallProduction":c.scores?.productionFeedback,
   "scores.commercialReadiness":c.scores?.commercialFeedback,
   "arrangement.flowScore":c.arrangement?.transitionsAndArc,
   "performance.vocalScore":c.performance?.vocalsCritique,
   "performance.instrumentalScore":c.performance?.instrumentationCritique
  }))if(present(value,4000))contexts[path]=value;
  audit.mainNarrativeContext=contexts;
 }
 const invalid=(reason:NonNullable<CalibrationAudit["mainFindingsInvalidReason"]>)=>{
  audit.mainFindings={};audit.mainFindingsStatus="MAIN_FINDINGS_INVALID";audit.mainFindingsInvalidReason=reason;
 };
 if(raw===undefined||raw===null){invalid("MISSING");return;}
 if(typeof raw!=="string"||raw.length>24000){invalid("TYPE_OR_LENGTH");return;}
 let items:unknown;
 try{items=JSON.parse(raw);}catch{invalid("JSON");return;}
 if(!Array.isArray(items)||items.length>MAIN_FINDING_PATHS.length){invalid("SHAPE");return;}
 const findings:Record<string,Evidence[]>={},seen=new Set<string>();
 for(const item of items){
  if(!item||!MAIN_FINDING_PATHS.includes(item.path)||seen.has(item.path)||!Array.isArray(item.weaknesses)||item.weaknesses.length>3||
     !item.weaknesses.every((e:unknown)=>validEvidence(e,true))){invalid("ITEM");return;}
  seen.add(item.path);
  findings[item.path]=funnelPart(item.weaknesses,true,()=>true).accepted.filter(e=>e.impact!=="MINOR");
 }
 audit.mainFindings=findings;audit.mainFindingsStatus="MAIN_FINDINGS_VALID";
 delete audit.mainFindingsInvalidReason;
}
/** Disclose independent main-pass concerns separately from accepted detail
 * evidence. A same-metric weakness supports direction, not specific identity.
 * Missing confirmation or a co-located strength is not proof of contradiction. */
export function technicalMainNarrativeRows(c:any):{path:string;commentary:string}[]{
 if(!usesTechnicalAuthority(c))return [];
 const a=c.calibrationAudit;
 const stored=a.mainNarrativeContext??{};
 // Read-only v1 view uses original listening context already retained in report
 // and main audit. Never assume the structured array was exhaustive.
 const f=c.technicalAuthorityFindings?.listeningContext;
 const legacy={"mixQuality.score":f?.dominanceIssues,"mixQuality.frequencyBalance.lowEnd":f?.frequencyBalance?.lowEnd,
  "mixQuality.frequencyBalance.midrange":f?.frequencyBalance?.midrange,"mixQuality.frequencyBalance.highEnd":f?.frequencyBalance?.highEnd,
  "mixQuality.stereoField":f?.stereoField};
 const combined:Record<string,unknown>={...legacy,...stored};
 for(const path of Object.keys(parentFields))if(!combined[path]&&a.metrics?.[path]?.originalCommentary)combined[path]=a.metrics[path].originalCommentary;
 return Object.entries(combined).filter(([,value])=>present(value,4000)).map(([path,value])=>({path,commentary:value as string}));
}
export function describeTechnicalMainConcerns(c:any,path:string):string {
 if(!usesTechnicalAuthority(c))return "";
 const raw=c.calibrationAudit.metrics?.[path]?.mainConcernReviews;
 if(!Array.isArray(raw)){
  const node=at(c,path),prior=node?.technicalListeningConflict?node.technicalMainConcerns?.[0]:null;
  return prior&&validEvidence(prior,true)?"Unresolved main-pass concern ("+prior.location+"): "+prior.observation+".":"";
 }
 const reviews:MainConcernReview[]=raw;
 return reviews.map(({concern,disposition})=>{
  if(disposition==="DEPENDENCY_UNCONFIRMED")return "Main-pass concern not accepted: source or lyric dependency unconfirmed; original concern retained in audit.";
  const label=disposition==="DETAIL_WORDING_MATCH"?"Main-pass concern also reported in detail":
    disposition==="METRIC_DIRECTION_SUPPORTED"?"Main-pass concern (detail supports adverse direction in this metric; specific defect not independently matched)":
    disposition==="POTENTIAL_DISAGREEMENT"?"Unconfirmed main-pass concern (detail also reports a strength at this location; possible disagreement, review advised)":
    "Unconfirmed main-pass concern";
  return label+" ("+concern.location+"): "+concern.observation+".";
 }).join(" ");
}
export function applyCalibrationReconciledEvidence(c:any) {
  if(!usesEvidenceCalibration(c))return;
  const agreement=reconcileCalibrationAgreement(c);
  c.calibrationAudit.agreement=agreement;
  const allowed=new Set(agreement.sources.filter(x=>x.status==="MODEL_AGREEMENT").map(x=>normalized(x.name)));
  // Derive dependencies only from the run's own inventory, not a global keyword list.
  const inventory=agreement.sources.map(x=>({key:normalized(x.name),status:x.status,pattern:new RegExp("(?<![\\p{L}\\p{N}_])"+normalized(x.name).replace(/[.*+?^$(){}|[\]\\]/g,"\\$&")+"(?![\\p{L}\\p{N}_])","u")}));
  const lyricDependent=(path:string)=>/\.(?:hookPlacement|syllabicPlacement|poeticBrevity|vocalPocketing|meaningClarity|clicheAvoidance)$/.test(path);
  const eligible=(e:Evidence,path:string)=>{
    const prose=[e.observation,e.consequence];
    const dependencies=new Set(e.sourceNames.map(normalized));
    for(const source of inventory)if(source.status==="CONTESTED"&&prose.some(value=>source.pattern.test(normalized(value))))dependencies.add(source.key);
    const phrases=e.lyricPhrase?[e.lyricPhrase]:[];
    if(lyricDependent(path))for(const value of prose){
      // Apostrophes inside words are not quotation delimiters.
      for(const match of value.matchAll(/"([^"\n]+)"|“([^”\n]+)”|(?<![\p{L}\p{N}])'(.+?)'(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])‘(.+?)’(?![\p{L}\p{N}])/gu)){
        phrases.push(match[1]??match[2]??match[3]??match[4]);
      }
    }
    return [...dependencies].every(name=>allowed.has(name))&&phrases.every(phrase=>!!agreement.lyricPhrase&&phraseKey(phrase)!==""&&phraseKey(phrase)===phraseKey(agreement.lyricPhrase));
  };
  applyCalibrationEvidence(c,eligible);
 if(usesTechnicalAuthority(c)){
  for(const row of Object.values(c.calibrationAudit.metrics) as MetricAudit[]){
   if(!row.originalTier||row.path.endsWith(".mudPrevention"))continue;
   const m=at(c,row.path);
   if(!m||m.applicable===false||m.scoringStatus==="DIAGNOSTIC_ONLY")continue;
   const concerns:Evidence[]=c.calibrationAudit.mainFindings?.[row.path]??[];
   if(concerns.length){
    const nonMinor:Evidence[]=(m.acceptedWeaknesses??[]).filter((e:Evidence)=>e.impact!=="MINOR");
    const sameLocation=(a:Evidence,b:Evidence)=>normalized(a.location)===normalized(b.location);
    row.mainConcernReviews=concerns.map(concern=>{
     const disposition:MainConcernDisposition=!eligible(concern,row.path)?"DEPENDENCY_UNCONFIRMED":
      nonMinor.some(e=>sameLocation(e,concern)&&normalized(e.observation)===normalized(concern.observation))?"DETAIL_WORDING_MATCH":
      nonMinor.length?"METRIC_DIRECTION_SUPPORTED":
      row.assessmentStatus==="SUPPORTED"&&(usesTechnicalAuthorityV2(c)||(numeric(m.score)??0)>=90)&&(m.acceptedStrengths??[]).some((e:Evidence)=>sameLocation(e,concern))?"POTENTIAL_DISAGREEMENT":"UNCONFIRMED";
     return {concern,disposition};
    });
    m.technicalMainConcerns=concerns.filter(e=>eligible(e,row.path));
    // Noncorroboration is not contradiction. Neither the wording nor an
    // unrelated weakness/strength changes the reviewed detail contribution.
    for(const review of row.mainConcernReviews)
     row.stages.push({stage:"TECHNICAL_MAIN_CONCERN_REVIEW",score:numeric(m.score),applicable:true,reason:review.disposition});
   }
   if(row.assessmentStatus==="LIMITED_EVIDENCE"){
    m.score=null;row.contribution=null;
    m.commentary="Provisional listening proposal "+(row.proposedScore??"unavailable")+"; no confirmed numeric listening contribution.";
    row.stages.push({stage:"TECHNICAL_EVIDENCE",score:null,applicable:true,reason:"UNSUPPORTED_PROPOSAL_AUDIT_ONLY"});
   }
   const note=describeTechnicalMainConcerns(c,row.path);
   if(note)m.commentary=(m.commentary??"")+" "+note;
  }
 }
  for(const row of Object.values(c.calibrationAudit.metrics) as MetricAudit[]){
    if(!row.originalTier)continue;
    const metric=at(c,row.path);
    if(!metric)continue;
    const contested=[...(Array.isArray(metric.strengths)?metric.strengths.slice(0,12).filter((e:unknown)=>validEvidence(e,false)):[]),...(Array.isArray(metric.weaknesses)?metric.weaknesses.slice(0,12).filter((e:unknown)=>validEvidence(e,true)):[])].filter((e:Evidence)=>!eligible(e,row.path));
    const unconfirmed=inventory.filter(source=>source.status==="UNCONFIRMED"&&[...(metric.acceptedStrengths??[]),...(metric.acceptedWeaknesses??[])].some((e:Evidence)=>[e.observation,e.consequence].some(value=>source.pattern.test(normalized(value))))).map(source=>source.key);
    if(unconfirmed.length){metric.calibrationUnconfirmedMentions=unconfirmed;metric.commentary=(metric.commentary??"")+" Source names mentioned incidentally are unconfirmed; only the musical observation is accepted, not the source identity.";}
    if(contested.length){
      metric.commentary=(metric.commentary??"")+" Source/lyric evidence not corroborated across passes; related claims remain uncertain and are not accepted findings.";
      row.stages.push({stage:"MODEL_RECONCILIATION",score:numeric(metric.score),applicable:metric.applicable!==false,reason:"SOURCE_OR_LYRIC_DEPENDENCY_NOT_CORROBORATED; excluded evidence="+contested.length});
    }
  }
}

// Use accepted evidence and final child assessments, not the main pass's discarded parent judgment.
const summaryGroups: Record<string,string[]> = {
 "scores.overallProduction":["1.aestheticDesign","1.spaceAndDensity","1.paletteCohesion"],
 "scores.commercialReadiness":["3.compositionFlowSubs.hookPlacement","1.dynamicVariety","1.spectralMatch","3.compositionFlowSubs.sectionalContrast"],
 "mixQuality.score":["1.midrangeSpacing","1.lowEndDivision","1.sibilanceShaving","1.stereoWidth"],
 "performance.vocalScore":["3.vocalTrackingSubs.pitchAccuracy","3.vocalTrackingSubs.dynamicDelivery","3.vocalTrackingSubs.vocalLayerFit"],
 "performance.instrumentalScore":["3.instrumentalStagingSubs.timelineGridCohesion","3.instrumentalStagingSubs.transientPunch","3.instrumentalStagingSubs.melodicStaging","3.instrumentalStagingSubs.instrumentalWarmth"],
 "arrangement.flowScore":["3.compositionFlowSubs.structuralBuild","3.compositionFlowSubs.melodicTension","3.compositionFlowSubs.hookPlacement","3.compositionFlowSubs.sectionalContrast"],
 "lyricalImpact.score":["3.lyricalImpactSubs.meaningClarity","3.lyricalImpactSubs.clicheAvoidance"],
 "musicTheory.score":["3.musicTheorySubs.chordDynamics","3.musicTheorySubs.harmonicVariety","3.musicTheorySubs.formAndStructure"],
 "subMetricsCall2.artisticAnalysis":["2.artisticAnalysis.artisticAlignment","2.artisticAnalysis.harmonicIntrigue","2.artisticAnalysis.atmosphericDepth","2.artisticAnalysis.paletteSynergy"],
 "subMetricsCall2.melodicHooks":["2.melodicHooks.intervalMemory","2.melodicHooks.syllabicPlacement"],
 "subMetricsCall2.acousticTension":["2.acousticTension.dynamicModulation","2.acousticTension.climaxTrajectory"],
 "subMetricsCall2.songwritingDensity":["2.songwritingDensity.vocalPocketing","2.songwritingDensity.poeticBrevity"]
};
const metricPath = (key:string) => "subMetricsCall"+key;
// Mirror the existing server weights exactly. No policy-specific redistribution.
const summaryWeights:Record<string,number[]>={
 "scores.overallProduction":[40,35,25],
 "scores.commercialReadiness":[60,20,10,10],
 "mixQuality.score":[25,20,15,15],
 "performance.vocalScore":[40,35,25],
 "performance.instrumentalScore":[25,25,25,25],
 "arrangement.flowScore":[25,25,25,25],
 "lyricalImpact.score":[50,50],
 "musicTheory.score":[40,30,30],
 "subMetricsCall2.artisticAnalysis":[30,30,20,20],
 "subMetricsCall2.melodicHooks":[50,50],
 "subMetricsCall2.acousticTension":[50,50],
 "subMetricsCall2.songwritingDensity":[50,50]
};
export type CalibrationParentResult={score:number|null;status:"SUPPORTED"|"PROVISIONAL"|"UNAVAILABLE"|"NOT_APPLICABLE";applicableCount:number;provisionalCount:number;unavailableCount:number;applicableWeight:number;uncertainWeight:number;mainScore:number|null;delta:number|null;discrepancy:"NOT_MATERIAL"|"DIRECTION_SUPPORTED"|"EVIDENCE_LIMITED"|"UNRESOLVED";prominent:boolean; provisionalDetailEstimate?:number|null};
export function getCalibrationParentResults(c:any):Record<string,CalibrationParentResult>{
 if(!usesEvidenceCalibration(c))return {};
 const result:Record<string,CalibrationParentResult>={};
 for(const [parent,keys] of Object.entries(summaryGroups)){
   const all=keys.map((key,i)=>({key,weight:summaryWeights[parent][i],metric:at(c,metricPath(key)),failed:c?.["subMetricsCall"+key[0]+"Failed"]===true}));
   const applicable=all.filter(v=>v.failed?failedMetricApplicability(c,metricPath(v.key))!==false:v.metric?.applicable!==false);
   const available=applicable.filter(v=>!v.failed&&numeric(v.metric?.score)!==null);
   const technical=usesTechnicalAuthority(c);
   const provisional=applicable.filter(v=>!v.failed&&(numeric(v.metric?.score)!==null||technical&&v.metric?.calibrationAssessmentStatus==="LIMITED_EVIDENCE")&&v.metric?.calibrationAssessmentStatus!=="SUPPORTED"&&v.metric?.calibrationAssessmentStatus!=="MEASURED");
   const unavailable=applicable.filter(v=>(v.failed||numeric(v.metric?.score)===null)&&!provisional.includes(v));
   const total=applicable.reduce((s,v)=>s+v.weight,0);
   const uncertain=provisional.concat(unavailable).reduce((s,v)=>s+v.weight,0);
   const availableWeight=available.reduce((s,v)=>s+v.weight,0);
   const detailScore=availableWeight?Math.round(available.reduce((s,v)=>s+v.metric.score*v.weight,0)/availableWeight):null;
    const conflict=technical&&applicable.some(v=>v.metric?.technicalListeningConflict===true);
    const proposed=applicable.map(v=>({weight:v.weight,score:usesTechnicalAuthorityV2(c)?(v.failed||v.metric?.technicalListeningConflict===true?null:numeric(v.metric?.score)??savedProvisionalEstimate(c,metricPath(v.key))):numeric(v.metric?.score)??numeric(v.metric?.calibrationProposedScore)}));
    const provisionalDetailEstimate=technical&&total>0&&proposed.every(v=>v.score!==null)?Math.round(proposed.reduce((s,v)=>s+v.score!*v.weight,0)/total):null;
    const score=technical&&(conflict||(total>0&&uncertain/total>=.25))?null:detailScore;
   const status=total===0?"NOT_APPLICABLE":technical&&score===null&&provisionalDetailEstimate!==null?"PROVISIONAL":score===null?"UNAVAILABLE":uncertain/total>=.25?"PROVISIONAL":"SUPPORTED";
   const mainScore=numeric(c.calibrationAudit?.metrics?.[parent]?.mappedScore);
   const comparison=technical?(score??provisionalDetailEstimate):score;
    const delta=mainScore===null||comparison===null?null:comparison-mainScore;
   const directional=available.some(v=>delta!==null&&((technical?delta<0:delta>0)?(v.metric.acceptedWeaknesses??[]).some((e:Evidence)=>e.impact!=="MINOR"):(v.metric.acceptedStrengths??[]).length>0));
   const discrepancy=delta===null||Math.abs(delta)<8?"NOT_MATERIAL":status==="PROVISIONAL"||status==="UNAVAILABLE"?"EVIDENCE_LIMITED":directional?"DIRECTION_SUPPORTED":"UNRESOLVED";
   result[parent]={score,status,applicableCount:applicable.length,provisionalCount:provisional.length,unavailableCount:unavailable.length,applicableWeight:total,uncertainWeight:uncertain,mainScore,delta,discrepancy,prominent:delta!==null&&Math.abs(delta)>=15,...(technical?{provisionalDetailEstimate}:{})};
 }
 return result;
}
export function refreshCalibrationParents(c:any){
 if(!usesEvidenceCalibration(c))return;
 for(const row of Object.values(c.calibrationAudit.metrics) as MetricAudit[]){
  if(!row.originalTier)continue;
  const m=at(c,row.path);
  if(m?.applicable===false){row.assessmentStatus="NOT_APPLICABLE";row.contribution=null;}
  else if(m?.scoringStatus==="DIAGNOSTIC_ONLY"){row.assessmentStatus="DIAGNOSTIC_ONLY";row.contribution=null;}
  else if(m){row.contribution=numeric(m.score);if(row.contribution===null&&!(usesTechnicalAuthority(c)&&row.assessmentStatus==="LIMITED_EVIDENCE"))row.assessmentStatus="UNAVAILABLE";}
 }
 const results=getCalibrationParentResults(c);
 c.calibrationAudit.parentResults=results;
 for(const [parent,r] of Object.entries(results)){
  const parts=parent.split("."),field=parts.pop()!,node=at(c,parts.join("."));
  if(!node||(r.score===null&&!usesTechnicalAuthority(c)))continue;
  if(parent.startsWith("subMetricsCall2.")){if(node[field])node[field].score=r.score;}
  else node[field]=r.score;
 }
}
export function calibrationParentNote(r:CalibrationParentResult|undefined):string{
 if(!r)return "";
 const counts=r.provisionalCount+" of "+r.applicableCount+" applicable assessments provisional; "+r.unavailableCount+" unavailable";
 const discrepancy=r.discrepancy==="NOT_MATERIAL"?"": " Main-pass "+r.mainScore+" vs weighted detail "+(r.score??r.provisionalDetailEstimate??"unavailable")+"; "+(r.discrepancy==="DIRECTION_SUPPORTED"?"accepted child evidence supports the direction of the difference, but does not resolve the discrepancy.":r.discrepancy==="EVIDENCE_LIMITED"?"discrepancy evidence-limited.":"discrepancy unresolved.")+(r.prominent?" Large difference requires review.":"");
 return (r.status==="PROVISIONAL"?"Provisional parent. ":r.status==="UNAVAILABLE"?"Detailed assessment unavailable; any retained main-pass estimate is provisional. ":r.status==="NOT_APPLICABLE"?"Not applicable. ":"")+counts+(r.unavailableCount&&r.score!==null?"; unavailable weights renormalized where numeric detail exists":"")+"."+discrepancy+(r.provisionalDetailEstimate!=null&&r.score===null?" Detailed proposal "+r.provisionalDetailEstimate+" retained for review only; no confirmed parent score.":"");
}
// Use the canonical scored paths, not the transport's auxiliary/diagnostic fields.
const scoredMetricPaths = (call:number) => (metricGroups[call]??[]).filter(key=>
 Object.prototype.hasOwnProperty.call(CALIBRATION_METRIC_ANCHORS[call]??{},key.split(".").pop()!));
function failedMetricApplicability(c:any,path:string):boolean|undefined{
 const key=path.split(".").pop()!;
 const vocal=c?.performance?.vocalApplicable, lyrics=c?.lyricalImpact?.applicable;
 const vocalDependent=["sibilanceShaving","pitchAccuracy","dynamicDelivery","vocalLayerFit","vocalPocketing"].includes(key);
 const lyricDependent=["syllabicPlacement","poeticBrevity","meaningClarity","clicheAvoidance"].includes(key);
 if(vocal===false&&(vocalDependent||lyricDependent))return false;
 if(lyricDependent&&lyrics===false)return false;
 // Do not infer independent bass/percussion or backing layers from lead vocals.
 if(key==="lowEndDivision"||key==="vocalLayerFit")return undefined;
 if(vocalDependent)return vocal===true?true:undefined;
 if(lyricDependent)return lyrics===true?true:undefined;
 return true;
}
export function getCalibrationAssessmentCounts(c:any){
 type Counts={supported:number;provisional:number;unavailable:number;notApplicable:number;accepted:number;unknownApplicability:number};
 const out:Record<number,Counts>= {};
 const empty=():Counts=>({supported:0,provisional:0,unavailable:0,notApplicable:0,accepted:0,unknownApplicability:0});
 for(const row of Object.values(c?.calibrationAudit?.metrics??{}) as MetricAudit[]){
  if(!row.originalTier||row.path.endsWith(".mudPrevention")||c?.["subMetricsCall"+row.call+"Failed"]===true)continue;
  const bucket=out[row.call]??=empty();
  const status=row.assessmentStatus;
  if(status!=="NOT_APPLICABLE"&&status!=="DIAGNOSTIC_ONLY"&&((row.evidenceFunnel?.strengths.counts.ACCEPTED??0)+(row.evidenceFunnel?.weaknesses.counts.ACCEPTED??0)>0))bucket.accepted++;
  if(status==="SUPPORTED"||status==="MEASURED")bucket.supported++;
  else if(status==="LIMITED_EVIDENCE")bucket.provisional++;
  else if(status==="NOT_APPLICABLE"||status==="DIAGNOSTIC_ONLY")bucket.notApplicable++;
  else bucket.unavailable++;
 }
 for(const n of [1,2,3])if(c?.["subMetricsCall"+n+"Failed"]===true){
  const bucket=out[n]=empty();
  for(const key of scoredMetricPaths(n)){
   const applies=failedMetricApplicability(c,"subMetricsCall"+n+"."+key);
   if(applies===false)bucket.notApplicable++;
   else if(applies===true)bucket.unavailable++;
   else bucket.unknownApplicability++;
  }
 }
 return out;
}
// Report only: do not assign a numerical estimate when the detailed assessment is
// unavailable. Existing v1/no-audit presentation remains the caller's legacy path.
export function getCalibrationReportScore(c:any,path:string):number|null{
 if(!usesEvidenceCalibration(c))return null;
 if(Object.prototype.hasOwnProperty.call(summaryGroups,path))return getCalibrationParentResults(c)[path]?.score??null;
 const call=path.match(/^subMetricsCall([123])\./)?.[1];
 if(call&&c?.["subMetricsCall"+call+"Failed"]===true)return null;
 const node=at(c,path);
 if(node?.applicable===false||node?.scoringStatus==="DIAGNOSTIC_ONLY"||node?.calibrationAssessmentStatus==="UNAVAILABLE")return null;
 return numeric(node?.score);
}
export type ScorePresentation={score:number|null;estimate:number|null;status:"SUPPORTED"|"PROVISIONAL"|"UNAVAILABLE"|"NOT_APPLICABLE";uncertainWeight?:number};
export function scorePresentation(score:unknown,estimate:unknown=null,status?:ScorePresentation["status"],uncertainWeight?:number):ScorePresentation {
 const valid=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=100?v:null;
 const confirmed=valid(score),proposal=valid(estimate);
 if(status==="NOT_APPLICABLE")return {score:null,estimate:null,status,...(uncertainWeight===undefined?{}:{uncertainWeight})};
 return {score:confirmed,estimate:confirmed===null?proposal:null,status:confirmed!==null?(status==="PROVISIONAL"?"PROVISIONAL":"SUPPORTED"):proposal!==null?"PROVISIONAL":"UNAVAILABLE",...(uncertainWeight===undefined?{}:{uncertainWeight})};
}
export function scorePresentationValue(view:ScorePresentation):number|null{return view.score??view.estimate;}
export function scorePresentationText(view:ScorePresentation):string|number {
 const value=scorePresentationValue(view);
 return view.status==="NOT_APPLICABLE"?"N/A":value===null?"Unavailable":view.status==="PROVISIONAL"?value+" (provisional)":value;
}
const canonicalProposal=(value:unknown):number|null=>[96,93,90,88,85,79,71,58].includes(value as number)?value as number:null;
function savedProvisionalEstimate(c:any,path:string):number|null {
 const call=path.match(/^subMetricsCall([123])\./)?.[1],m=at(c,path),audit=c.calibrationAudit?.metrics?.[path];
 if(!m||m.applicable===false||m.scoringStatus==="DIAGNOSTIC_ONLY"||m.technicalListeningConflict===true||call&&c?.["subMetricsCall"+call+"Failed"]===true)return null;
 if(m.calibrationAssessmentStatus!=="LIMITED_EVIDENCE"||audit?.assessmentStatus!=="LIMITED_EVIDENCE"||audit.originalApplicable!==true||audit.proposedScore!==m.calibrationProposedScore)return null;
 return canonicalProposal(m.calibrationProposedScore);
}
// Pure reporting lane: no new score contribution, no missing-call/default
// estimates, no conflicts, and no promotion of unsupported findings.
export function getCalibrationProposal(c:any,path:string):number|null {
 if(!usesTechnicalAuthority(c))return null;
 const confirmed=getCalibrationReportScore(c,path);
 const keys=summaryGroups[path];
 if(keys){
  const parents=getCalibrationParentResults(c),p=parents[path];
  if(!p||p.status==="NOT_APPLICABLE")return null;
  const parts:Array<[number|null,number]>=[];
  for(const [i,key] of keys.entries()){
   const child=metricPath(key),m=at(c,child),failed=c?.["subMetricsCall"+key[0]+"Failed"]===true;
   if(failed){if(failedMetricApplicability(c,child)===false)continue;return null;}
   if(m?.applicable===false)continue;
   if(!m||m.technicalListeningConflict===true)return null;
   parts.push([getCalibrationReportScore(c,child)??getCalibrationProposal(c,child),summaryWeights[path][i]]);
  }
  if(confirmed!==null)return confirmed;
  return weightedAvailableReportScore(parts);
 }
 const call=path.match(/^subMetricsCall([123])\./)?.[1],m=at(c,path),audit=c.calibrationAudit?.metrics?.[path];
 if(!m||m.applicable===false||m.scoringStatus==="DIAGNOSTIC_ONLY"||m.technicalListeningConflict===true||call&&c?.["subMetricsCall"+call+"Failed"]===true)return null;
 if(confirmed!==null)return confirmed;
 // Audit and saved node must agree on the original numeric estimate.
 return savedProvisionalEstimate(c,path);
}
export function getCalibrationMetricPresentation(c:any,path:string,legacy:unknown=null):ScorePresentation {
 if(!usesEvidenceCalibration(c))return scorePresentation(legacy);
 const parent=summaryGroups[path]?getCalibrationParentResults(c)[path]:null,m=at(c,path);
 const status=parent?.status??(m?.applicable===false?"NOT_APPLICABLE":m?.calibrationAssessmentStatus==="LIMITED_EVIDENCE"?"PROVISIONAL":undefined);
 const official=getCalibrationReportScore(c,path);
 return scorePresentation(official,official===null?getCalibrationProposal(c,path):null,status,parent&&parent.applicableWeight>0?100*parent.uncertainWeight/parent.applicableWeight:undefined);
}
export function weightedAvailableReportScore(parts:Array<[number|null,number]>):number|null{
 if(!parts.length||parts.some(([score])=>score===null||!Number.isFinite(score)))return null;
 const weight=parts.reduce((sum,[,w])=>sum+w,0);
 return weight>0?Math.round(parts.reduce((sum,[v,w])=>sum+v!*w,0)/weight):null;
}
export function getCalibrationCompositeStatuses(c:any):Record<string,{status:"SUPPORTED"|"PROVISIONAL"|"UNAVAILABLE";uncertainWeight:number}>{
 if(!usesEvidenceCalibration(c))return {};
 const parents=getCalibrationParentResults(c);
 const share=(p:string)=>{
  const v=parents[p];
  return !v?1:v.applicableWeight===0?0:v.uncertainWeight/v.applicableWeight;
 };
 const childShare=(path:string)=>["SUPPORTED","MEASURED"].includes(at(c,path)?.calibrationAssessmentStatus)&&getCalibrationReportScore(c,path)!==null?0:1;
 const flow=share("arrangement.flowScore"),production=share("scores.overallProduction"),engagement=share("scores.commercialReadiness");
 // Report share of uncertain tiered inputs, not confidence in the heuristic.
 // Completion's 70:20 input relationship is normalized only for this coverage calculation.
 const completion=(70*engagement+20*production)/90;
 const vocal=c?.performance?.vocalApplicable!==false;
 const sonicWeight=50*share("mixQuality.score")+(vocal?30*share("performance.vocalScore"):0)+20*share("performance.instrumentalScore");
 const dynamicPath="subMetricsCall2.acousticTension.dynamicModulation",climaxPath="subMetricsCall2.acousticTension.climaxTrajectory";
 const absent=(...keys:string[])=>keys.some(k=>parents[k]?.score==null);
 const values:Record<string,[number,boolean]>={
  streamingReadiness:[40*completion+30*engagement,absent("scores.commercialReadiness","scores.overallProduction")],
  commercialImpact:[80*engagement+20*production,absent("scores.commercialReadiness","scores.overallProduction")],
  sonicSoundprint:[100*sonicWeight/(vocal?100:70),absent("mixQuality.score","performance.instrumentalScore",...(vocal?["performance.vocalScore"]:[]))],
  structuralEngagement:[40*flow+30*childShare(dynamicPath)+30*childShare(climaxPath),absent("arrangement.flowScore")||getCalibrationReportScore(c,dynamicPath)===null||getCalibrationReportScore(c,climaxPath)===null],
  compositionalDepth:[100*share("musicTheory.score"),absent("musicTheory.score")]
 };
 return Object.fromEntries(Object.entries(values).map(([key,[weight,unavailable]])=>[key,{status:unavailable?"UNAVAILABLE":weight>=25-1e-9?"PROVISIONAL":"SUPPORTED",uncertainWeight:weight}]));
}
export function getCalibrationScoreViews(c:any){
 const views={proposed:{} as Record<string,number>,supported:{} as Record<string,number>,contribution:{} as Record<string,number>};
 if(!usesEvidenceCalibration(c))return views;
 for(const row of getCalibrationAuditRows(c)){
  if(!row.applicable||row.originalTier==="NOT_CAPTURED"||!scoredMetricPaths(row.call).some(k=>row.path==="subMetricsCall"+row.call+"."+k)||c?.["subMetricsCall"+row.call+"Failed"]===true)continue;
  const add=(target:Record<string,number>,v:unknown)=>{if(typeof v==="number"&&Number.isFinite(v))target[String(v)]=(target[String(v)]??0)+1;};
  add(views.proposed,row.proposedScore);
  add(views.contribution,row.contribution);
  if(row.assessmentStatus==="SUPPORTED"||row.assessmentStatus==="MEASURED")add(views.supported,row.finalScore);
 }
 return views;
}
export function getProvisionalCalibrationDistribution(c:any){
 if(!usesEvidenceCalibration(c))return {};
 return getCalibrationAuditRows(c).filter(r=>r.originalTier!=="NOT_CAPTURED"&&r.applicable&&r.assessmentStatus==="LIMITED_EVIDENCE"&&typeof r.proposedScore==="number").reduce((out,r)=>{const k=String(r.proposedScore);out[k]=(out[k]??0)+1;return out;},{} as Record<string,number>);
}
export function titleSearchabilityDisplay(c:any):{raw:number|null;display:number|null;applicable:boolean;note:string}{
 const raw=numeric(c?.titleSearchability?.score),applicable=c?.titleSearchability?.applicable!==false&&raw!==null&&raw>=0&&raw<=100;
 if(!applicable)return {raw:null,display:null,applicable:false,note:"Title assessment unavailable."};
 const display=usesEvidenceCalibration(c)?Math.max(63,raw!):raw!;
 return {raw,display,applicable:true,note:display!==raw?"Raw "+raw+" · displayed "+display+" (display minimum).":"Raw "+raw+" · displayed "+display+"."};
}
export function validatedTitleForAssessment(title:unknown,source:unknown):string{
 return (source==="USER"||source==="EMBEDDED"||source==="PLATFORM")&&typeof title==="string"?title.trim():"";
}
export function inactiveV2Ceiling(c:any,key:string,value:number|null):number|null{
 if(!usesEvidenceCalibration(c))return value;
 c.calibrationAudit.hypotheticalCaps[key]=value;
 return null;
}
const displayName=(path:string)=>path.split(".").pop()!.replace(/([a-z])([A-Z])/g,"$1 $2").replace(/^./,v=>v.toUpperCase());
export function summarizeCalibrationParents(c:any) {
 if(!usesEvidenceCalibration(c))return;
 refreshCalibrationParents(c);
 c.calibrationParentSummaries={};
 for(const [parent,keys] of Object.entries(summaryGroups)){
   const children=keys.map(k=>({key:k,metric:at(c,metricPath(k))})).filter(v=>v.metric&&v.metric.applicable!==false&&(numeric(v.metric.score)!==null||usesTechnicalAuthority(c)&&(v.metric.calibrationAssessmentStatus==="LIMITED_EVIDENCE"||c.calibrationAudit.metrics[metricPath(v.key)]?.mainConcernReviews?.length)));
   if(!children.length){c.calibrationParentSummaries[parent]=calibrationParentNote(c.calibrationAudit.parentResults?.[parent])+" No applicable saved child assessments.";continue;}
   const fragments=children.map(({key,metric})=>{
     if(isMeasuredScoringPolicy(c)&&["MEASURED","MEASURED_CONFIRMED","LISTENING_ESTIMATE","LISTENING_PRESERVED","LISTENING_ONLY"].includes(metric.measurementAuthority))return displayName(key)+": "+metric.commentary;
     const strength=metric.acceptedStrengths?.[0], weakness=metric.acceptedWeaknesses?.[0];
     const mainConcern=describeTechnicalMainConcerns(c,metricPath(key));
     const fact=usesTechnicalAuthority(c)?metric.technicalFact:null;
     const observed=[strength?"Strength ("+strength.location+"): "+strength.observation:null,weakness?"Weakness ("+weakness.location+"): "+weakness.observation:null,mainConcern||null].filter(Boolean);
     const audit=c.calibrationAudit.metrics[metricPath(key)] as MetricAudit|undefined;
     const changed=audit?.stages.some(v=>v.score!==audit.mappedScore);
     return displayName(key)+": "+(fact?"Auralis: "+fact+" ":"")+(usesIndependentTechnicalReference(c)?"Gemini listening assessment: ":"")+(observed.length?observed.join("; "):"No corroborated specific finding retained")+(metric.calibrationUnconfirmedMentions?.length?"; incidental source identity unconfirmed":"")+(metric.calibrationAssessmentStatus==="LIMITED_EVIDENCE"?"; provisional estimate "+metric.calibrationProposedScore+", aggregate contribution "+(metric.score??"withheld"):"")+(changed?"; scoring adjustment recorded in provenance":"")+".";
   });
   c.calibrationParentSummaries[parent]=calibrationParentNote(c.calibrationAudit.parentResults?.[parent])+" "+fragments.join(" ");
 }
}
export function getCalibrationDistribution(c:any) {
 return getCalibrationAuditRows(c).filter(row=>row.originalTier!=="NOT_CAPTURED"&&row.applicable&&typeof row.finalScore==="number"&&!row.path.endsWith(".mudPrevention")&&(!usesEvidenceCalibration(c)||row.assessmentStatus==="SUPPORTED"||row.assessmentStatus==="MEASURED")).reduce((out,row)=>{
   const score=String(row.finalScore);out[score]=(out[score]??0)+1;return out;
 },{} as Record<string,number>);
}

// Nominal measured-input share, not a marginal score change (rounding and clamps remain).
export function getMeasuredCompositeShares(c:any):Record<string,number|null>{
 if(!isMeasuredScoringPolicy(c)||!c.measuredScores)return {};
 const out:Record<string,number|null>={};
 const applicableParents=usesTechnicalAuthorityV2(c)?getCalibrationParentResults(c):null;
 for(const [parent,keys] of Object.entries(summaryGroups)){
   const available=keys.map((key,i)=>({key,weight:summaryWeights[parent][i],metric:at(c,metricPath(key))})).filter(v=>c?.["subMetricsCall"+v.key[0]+"Failed"]!==true&&v.metric?.applicable!==false&&numeric(v.metric?.score)!==null);
   const total=applicableParents?applicableParents[parent]?.applicableWeight??0:available.reduce((s,v)=>s+v.weight,0);
   out[parent]=total?100*available.filter(v=>["MEASURED","MEASURED_CONFIRMED"].includes(v.metric.measurementAuthority)).reduce((s,v)=>s+v.weight,0)/total:null;
 }
 const e=out["scores.commercialReadiness"],p=out["scores.overallProduction"],m=out["mixQuality.score"],v=out["performance.vocalScore"],i=out["performance.instrumentalScore"],vocal=c?.performance?.vocalApplicable!==false;
 out.streamingReadiness=e===null||p===null?null:40*(70*e+20*p)/9000+.3*e;
 out.commercialImpact=e===null||p===null?null:.8*e+.2*p;
 out.sonicSoundprint=m===null||i===null||(vocal&&v===null)?null:(50*m+(vocal?30*v!:0)+20*i)/(vocal?100:70);
 return out;
}

/** Actual rounded direct-parent change, with non-target final contributions held fixed.
 * If any affected listening baseline is unavailable, no counterfactual is claimed.
 * Not a marginal change in a downstream heuristic/composite. */
export function getMeasuredParentChanges(c:any):Record<string,{listening:number|null;final:number|null;delta:number|null}>{
 if(!isMeasuredScoringV2(c)||!c.measuredScores)return {};
 const audit=Object.values(c.measuredScores.metrics??{}) as any[];
 const out:Record<string,{listening:number|null;final:number|null;delta:number|null}>={};
 for(const [parent,keys] of Object.entries(summaryGroups)){
  const values=keys.map((key,i)=>({path:metricPath(key),weight:summaryWeights[parent][i],metric:at(c,metricPath(key)),failed:c?.["subMetricsCall"+key[0]+"Failed"]===true}));
  if(!values.some(v=>audit.some(a=>a.path===v.path)))continue;
  if(usesTechnicalAuthorityV2(c)&&getCalibrationReportScore(c,parent)===null){out[parent]={listening:null,final:null,delta:null};continue;}
  const available=values.filter(v=>!v.failed&&v.metric?.applicable!==false&&numeric(v.metric?.score)!==null);
  const weight=available.reduce((s,v)=>s+v.weight,0);
  const final=weight?Math.round(available.reduce((s,v)=>s+v.weight*v.metric.score,0)/weight):null;
  const before=available.map(v=>({weight:v.weight,value:audit.find(a=>a.path===v.path)?.geminiEvidenceScore??(audit.some(a=>a.path===v.path)?null:v.metric.score)}));
  const comparable=!values.some(v=>audit.some(a=>a.path===v.path&&a.finalContribution===null&&a.geminiEvidenceScore!==null))&&
    available.every(v=>{const a=audit.find(a=>a.path===v.path);return !a||a.actualContributionChange!==null;});
  const listening=weight&&comparable&&before.every(v=>numeric(v.value)!==null)?Math.round(before.reduce((s,v)=>s+v.weight*v.value,0)/weight):null;
  out[parent]={listening,final,delta:listening===null||final===null?null:final-listening};
 }
 return out;
}

// Evidence-policy Excel aggregate uses the same explicitly labelled lane as
// the user-facing Commercial Impact score. It never applies a legacy ceiling.
export function describeEvidenceCommercialImpact(c:any,view:ScorePresentation):string {
 const input=(path:string)=>scorePresentationText(getCalibrationMetricPresentation(c,path));
 return "Weighted aggregate: Engagement Power "+input("scores.commercialReadiness")+" (80%) + Production Index "+
   input("scores.overallProduction")+" (20%). Result: "+scorePresentationText(view)+".";
}


// Report-only Artist Locker presentation. The legacy storage field
// compositionalDepth contains the Structural Engagement calculation.
// Evidence-policy reports must use the report's own lanes, not stale metrics.
type LockerStoredMetrics={overall?:unknown;streamingReadiness?:unknown;sonicSoundprint?:unknown;compositionalDepth?:unknown};
type LockerCategoryViews={streamingReadiness:ScorePresentation;sonicSoundprint:ScorePresentation;structuralEngagement:ScorePresentation};
export function getLockerScorePresentations(c:any,stored:LockerStoredMetrics|undefined,views?:LockerCategoryViews) {
 const evidence=usesEvidenceCalibration(c);
 const unavailable=()=>scorePresentation(null);
 return {
  // A missing report cannot establish confirmed production provenance.
  production:c?getCalibrationMetricPresentation(c,"scores.overallProduction",c.scores?.overallProduction):unavailable(),
  streamingReadiness:evidence?views?.streamingReadiness??unavailable():scorePresentation(stored?.streamingReadiness),
  sonicSoundprint:evidence?views?.sonicSoundprint??unavailable():scorePresentation(stored?.sonicSoundprint),
  structuralEngagement:evidence?views?.structuralEngagement??unavailable():scorePresentation(stored?.compositionalDepth)
 };
}
export function lockerScoreText(view:ScorePresentation):string {
 const value=scorePresentationValue(view);
 return view.status==="NOT_APPLICABLE"?"N/A":value===null?"—":value+"%"+(view.status==="PROVISIONAL"?" (provisional)":"");
}
export function confirmedProductionAverage(views:ReadonlyArray<ScorePresentation>):number|null {
 const values=views.flatMap(v=>v.status==="SUPPORTED"&&v.score!==null&&Number.isFinite(v.score)&&v.score>=0&&v.score<=100?[v.score]:[]);
 return values.length?Math.round(values.reduce((sum,score)=>sum+score,0)/values.length):null;
}

// Existing metadata-tag heuristic, not a measured mood/energy classifier.
// Do not emit unlabeled score-derived tags from provisional, withheld,
// inapplicable or missing inputs. Unaffected genre/aesthetic tags are separate.
export function getConfirmedMoodTags(c:any):string[] {
 const paths=["musicTheory.score","lyricalImpact.score","scores.overallProduction","scores.commercialReadiness"];
 if(c?.lyricalImpact?.applicable===false||c?.musicTheory?.applicable===false)return [];
 const views=paths.map(path=>getCalibrationMetricPresentation(c,path,at(c,path)));
 if(views.some(v=>v.status!=="SUPPORTED"||v.score===null))return [];
 const [theory,lyrics,production,engagement]=views.map(v=>v.score!);
 const val=Math.min(0.95,Math.max(0.12,Math.round(theory*.45+lyrics*.45+10)/100));
 const nrg=Math.min(0.95,Math.max(0.15,Math.round(production*.70+engagement*.30)/100));
 if(val>=.5&&nrg>=.5)return ["Euphoric Cheer","Uplifting Vibe","Vibrant Energetic Mood","Bright Chord Sequence"];
 if(val<.5&&nrg>=.5)return ["Intense / Aggressive Sentiment","High-Energy Tension","Moody Drive","Edge & Passion"];
 if(val<.5&&nrg<.5)return ["Lyrical Melancholy","Introspective & Somber","Nocturnal Nostalgia","Bittersweet Tone"];
 return ["Serene / Chill Mood","Dreamy Relaxed Atmosphere","Acoustic Warmth","Calm Resonance"];
}
