// Normal-analysis scoring audit. No dependency on A2, audio or provider APIs.
export const CALIBRATION_VERSION = "evidence-calibration-v1";
type AuditValue = number | null;
type Stage = { stage: string; score: AuditValue; applicable: boolean; reason: string };
export type MetricAudit = { path: string; call: number; originalTier: string | null; mappedScore: AuditValue; originalCommentary: string; originalApplicable: boolean; stages: Stage[] };
export type CalibrationAudit = { version: typeof CALIBRATION_VERSION; metrics: Record<string, MetricAudit>; hypotheticalCaps: Record<string, number | null> };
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
export function initializeCalibrationAudit(c: any) {
  if (!c || c.calibrationAudit) return;
  c.calibrationAudit = {version:CALIBRATION_VERSION,metrics:{},hypotheticalCaps:{}};
  captureCalibrationCall(c,0);
}
export function captureCalibrationCall(c: any, call: number) {
  const audit: CalibrationAudit | undefined = c?.calibrationAudit;
  if (audit?.version !== CALIBRATION_VERSION) return;
  const paths = call === 0 ? Object.keys(parentFields) : (metricGroups[call] ?? []).map(p => "subMetricsCall"+call+"."+p);
  for (const path of paths) {
    const v = snapshot(c,path);
    if (!v || audit.metrics[path]) continue;
    audit.metrics[path] = {path,call,originalTier:v.tier,mappedScore:v.score,originalCommentary:v.commentary,originalApplicable:v.applicable,stages:[]};
  }
}
export function captureCalibrationStage(c: any, stage: string, reason: string) {
  const audit: CalibrationAudit | undefined = c?.calibrationAudit;
  if (audit?.version !== CALIBRATION_VERSION) return;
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
  const row: MetricAudit | undefined = c?.calibrationAudit?.metrics?.[path];
  const v = snapshot(c,path);
  if (row && v) row.stages.push({stage,score:v.score,applicable:v.applicable,reason:reason+"; ceiling="+cap});
}
export function getCalibrationAuditRows(c: any) {
  const audit: CalibrationAudit | undefined = c?.calibrationAudit;
  if (audit?.version !== CALIBRATION_VERSION) return [];
  return Object.values(audit.metrics).map(row => {
    const v = snapshot(c,row.path);
    const first = row.stages[0];
    return {path:row.path,call:row.call,originalTier:row.originalTier ?? "NOT_CAPTURED",mappedScore:row.mappedScore ?? "N/A",
      preCapScore:row.mappedScore ?? "N/A",finalScore:v?.score ?? "N/A",applicable:v?.applicable ?? false,
      changes:row.stages.map(s=>s.stage+": "+(s.score??"N/A")+" ("+s.reason+")").join("\n") || "NONE",
      originalCommentary:row.originalCommentary,finalCommentary:v?.commentary ?? "",
      firstChange:first?.stage ?? "NONE"};
  });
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
