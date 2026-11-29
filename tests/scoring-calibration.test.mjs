import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { initializeCalibrationAudit,captureCalibrationCall,captureCalibrationStage,recordCalibrationCap,getCalibrationAuditRows,getCalibrationDynamicsCaps,checkMetricEvidence,reconcileCalibrationAgreement,applyCalibrationReconciledEvidence,summarizeCalibrationParents,getCalibrationDistribution,NORMAL_CALIBRATION_PROMPT } from "../src/lib/scoringCalibration.ts";
const strength={observation:"Stable lead contour through exposed sustained notes",location:"opening statement",consequence:"Intonation supports melodic resolution",confidence:"CLEAR",sourceNames:[],lyricPhrase:""};
const weakness={...strength,observation:"Pitch drifts briefly",consequence:"Minor isolated instability",severity:"MINOR_ISOLATED",recurrence:"ISOLATED",impact:"MINOR"};
const metric=(score=93,extra={})=>({score,qualityTier:"EXCEPTIONAL",commentary:"Original assessment",strengths:[strength],weaknesses:[],...extra});
test("conventional excellence supported by located evidence; recurrent minor is not major",()=>{
 assert.equal(checkMetricEvidence(metric(93,{weaknesses:[weakness]})).score,93);
 const result=checkMetricEvidence(metric(93,{weaknesses:[{...weakness,recurrence:"REPEATED"}]}));
 assert.equal(result.score,93);assert.match(result.reasons.join(" "),/INCONSISTENT/);
 assert.equal(checkMetricEvidence(metric(96,{strengths:[]})).score,88);
 assert.equal(checkMetricEvidence(metric(93,{strengths:[{...strength,location:"unknown"}]})).score,88);
 assert.equal(checkMetricEvidence(metric(93,{strengths:[{...strength,confidence:"UNCERTAIN"}]})).score,88);
 assert.equal(checkMetricEvidence(metric(93,{weaknesses:[{...weakness,impact:"MATERIAL",recurrence:"REPEATED"}]})).score,71);
 assert.equal(checkMetricEvidence(metric(71,{weaknesses:[]})).score,85);
 assert.equal(checkMetricEvidence(metric(0,{applicable:false})).score,0);
});
test("LRA caps apply only to variety for validated Auralis source; former caps logged",()=>{
 assert.equal(getCalibrationDynamicsCaps(5.961,5,"AURALIS").activeVarietyCap,null);
 assert.equal(getCalibrationDynamicsCaps(5.961,5,"AURALIS").formerLraCap,86);
 assert.equal(getCalibrationDynamicsCaps(4.9,3.2,"AURALIS").formerModulationCap,83);
 assert.equal(getCalibrationDynamicsCaps(2,1,"AURALIS").activeVarietyCap,72);
 assert.equal(getCalibrationDynamicsCaps(3,1,"AURALIS").activeVarietyCap,78);
 assert.equal(getCalibrationDynamicsCaps(2,1,"LEGACY_ESTIMATE").activeVarietyCap,null);
 assert.equal(getCalibrationDynamicsCaps(undefined,undefined,"UNAVAILABLE").activeVarietyCap,null);
});
test("contested source, duplicate vote and lyric mismatch cannot support a tier",()=>{
 const c={audibleSources:[{name:"Harmonica",decision:"CONFIRM",confidence:"CLEAR"}],hookPhrase:{text:"stage hammer",confidence:"CLEAR"},subMetricsCall1:{lowEndDivision:metric(93,{strengths:[{...strength,sourceNames:["harmonica"]}]})},subMetricsCall2:{audibleSources:[{name:"harmonica",decision:"CONFIRM",confidence:"CLEAR"},{name:"harmonica",decision:"CONFIRM",confidence:"CLEAR"}]},subMetricsCall3:{audibleSources:[{name:"Harmonica",decision:"REJECT",confidence:"CLEAR"}],hookPhrase:{text:"sledgehammer",confidence:"CLEAR"}}};
 initializeCalibrationAudit(c);captureCalibrationCall(c,1);
 const agreement=reconcileCalibrationAgreement(c);
 assert.equal(agreement.sources[0].status,"CONTESTED");assert.equal(agreement.lyricStatus,"DISAGREEMENT");
 applyCalibrationReconciledEvidence(c);assert.equal(c.subMetricsCall1.lowEndDivision.score,88);
 assert.equal(getCalibrationAuditRows(c).find(r=>r.path.endsWith("lowEndDivision")).mappedScore,93);
 assert.match(getCalibrationAuditRows(c)[0].originalCommentary,/Original assessment/);
});
test("provenance preserves original text and unique child count, historical audit stays absent",()=>{
 const c={subMetricsCall2:{acousticTension:{score:93,dynamicModulation:metric(),climaxTrajectory:metric()}}};
 initializeCalibrationAudit(c);captureCalibrationCall(c,2);
 c.subMetricsCall2.acousticTension.dynamicModulation.score=86;
 recordCalibrationCap(c,"subMetricsCall2.acousticTension.dynamicModulation","BROWSER","test ceiling",86);
 captureCalibrationStage(c,"FINAL","test");
 const row=getCalibrationAuditRows(c).find(r=>r.path.endsWith("dynamicModulation"));
 assert.equal(row.mappedScore,93);assert.equal(row.preCapScore,93);assert.equal(row.finalScore,86);
 assert.equal(row.originalCommentary,"Original assessment");assert.match(row.changes,/ceiling=86/);
 assert.deepEqual(getCalibrationDistribution(c),{"86":1,"93":1});
 summarizeCalibrationParents(c);assert.match(c.calibrationParentSummaries["subMetricsCall2.acousticTension"],/scoring adjustment recorded/);
 const historic={subMetricsCall2:c.subMetricsCall2};applyCalibrationReconciledEvidence(historic);assert.deepEqual(getCalibrationAuditRows(historic),[]);
});
test("normal prompts avoid numeric anchoring; A2 original schema selection remains explicit",async()=>{
 assert.match(NORMAL_CALIBRATION_PROMPT,/Conventional execution can be exceptional/);
 assert.doesNotMatch(NORMAL_CALIBRATION_PROMPT,/82.?88|correct default|95.?100/);
 const s=await readFile("server.ts","utf8");
 assert.match(s,/isA2PilotRequest\(\) \? SUBMETRICS_SCHEMA_1 : normalEvidenceSchema/);
 assert.match(s,/if \(!isA2PilotRequest\(\)\) initializeCalibrationAudit/);
});
