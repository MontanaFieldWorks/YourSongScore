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

test("B2 omitted source and lyric dependencies cannot support high or adverse tiers or parent findings",()=>{
 const source=(name,decision="CONFIRM")=>({name,decision,confidence:"CLEAR"});
 const c={audibleSources:[source("Harmonica"),source("Bass (synth)")],hookPhrase:{text:"carry on",confidence:"CLEAR"},
  subMetricsCall1:{audibleSources:[source("Harmonica","REJECT"),source("Bass (synth)")],
   midrangeSpacing:metric(93,{strengths:[{...strength,observation:"Harmonica lead carries the hook"}]}),
   spectralMatch:metric(93,{strengths:[{...strength,consequence:"BASS (SYNTH) supports the lead"}]}),
   paletteCohesion:metric(93,{strengths:[{...strength,observation:"Harmonic articulation remains clear"}],weaknesses:[{...weakness,impact:"MATERIAL",observation:"Harmonica obscures the lead"}]}),
   spaceAndDensity:metric(71,{strengths:[],weaknesses:[{...weakness,impact:"MATERIAL",consequence:"Harmonica masks the lead"}]})},
  subMetricsCall3:{hookPhrase:{text:"different words",confidence:"CLEAR"},compositionFlowSubs:{
   hookPlacement:metric(93,{strengths:[{...strength,observation:"The ‘carry on’ phrase resolves the hook"}]})},
   lyricalImpactSubs:{meaningClarity:metric(71,{strengths:[],weaknesses:[{...weakness,impact:"MATERIAL",consequence:'The "carry on" phrase obscures the meaning'}]})}}};
 initializeCalibrationAudit(c);captureCalibrationCall(c,1);captureCalibrationCall(c,3);
 applyCalibrationReconciledEvidence(c);summarizeCalibrationParents(c);
 assert.equal(c.subMetricsCall1.midrangeSpacing.score,88);
 assert.equal(c.subMetricsCall1.spectralMatch.score,93);
 assert.equal(c.subMetricsCall1.paletteCohesion.score,93);
 assert.equal(c.subMetricsCall1.spaceAndDensity.score,85);
 assert.equal(c.subMetricsCall3.compositionFlowSubs.hookPlacement.score,88);
 assert.equal(c.subMetricsCall3.lyricalImpactSubs.meaningClarity.score,85);
 assert.equal(c.calibrationAudit.agreement.sources.find(s=>s.name==="Bass (synth)").status,"MODEL_AGREEMENT");
 assert.equal(c.subMetricsCall1.midrangeSpacing.acceptedStrengths.length,0);
 assert.equal(c.subMetricsCall1.paletteCohesion.acceptedWeaknesses.length,0);
 assert.doesNotMatch(c.calibrationParentSummaries["mixQuality.score"],/Harmonica/);
 assert.doesNotMatch(c.calibrationParentSummaries["arrangement.flowScore"],/carry on/);
 assert.match(c.subMetricsCall1.midrangeSpacing.commentary,/related claims remain uncertain/);
 assert.doesNotMatch(c.subMetricsCall1.midrangeSpacing.commentary,/HIGH_TIER_WITHOUT/);
 assert.match(c.subMetricsCall1.midrangeSpacing.commentary,/nearest supported professional tier/);
 assert.match(c.subMetricsCall1.spaceAndDensity.commentary,/original criticism is not an accepted finding/);
 const rows=getCalibrationAuditRows(c);
 assert.match(rows.find(r=>r.path.endsWith("midrangeSpacing")).changes,/HIGH_TIER_WITHOUT/);
 assert.equal(rows.find(r=>r.path.endsWith("midrangeSpacing")).originalCommentary,"Original assessment");
});
test("B2 multiple quoted spans, agreed phrase, explicit dependency, and non-lyric apostrophe",()=>{
 const source={name:"Harmonica",decision:"CONFIRM",confidence:"CLEAR"};
 const c={audibleSources:[source],hookPhrase:{text:"don't stop",confidence:"CLEAR"},subMetricsCall3:{
  audibleSources:[source],hookPhrase:{text:"don’t stop",confidence:"CLEAR"},
  compositionFlowSubs:{hookPlacement:metric(93,{strengths:[{...strength,observation:"The ‘don’t stop’ hook resolves the motif"}]})},
  lyricalImpactSubs:{
    meaningClarity:metric(93,{strengths:[{...strength,observation:'"don’t stop" and "invented words" convey resolve'}]}),
    clicheAvoidance:metric(93,{strengths:[{...strength,observation:"The writer's theme isn't generic",sourceNames:["Unknown instrument"]}]})},
  vocalTrackingSubs:{pitchAccuracy:metric(93,{strengths:[{...strength,observation:"The singer's notes don't drift"}]})}
 }};
 initializeCalibrationAudit(c);captureCalibrationCall(c,3);applyCalibrationReconciledEvidence(c);
 assert.equal(c.subMetricsCall3.compositionFlowSubs.hookPlacement.score,93);
 assert.equal(c.subMetricsCall3.lyricalImpactSubs.meaningClarity.score,88);
 assert.equal(c.subMetricsCall3.lyricalImpactSubs.clicheAvoidance.score,88);
 assert.equal(c.subMetricsCall3.vocalTrackingSubs.pitchAccuracy.score,93);
});
test("R1 distinct eligible noticeable locations cap at 79; duplicates and minor impact do not",()=>{
 const a={...weakness,impact:"NOTICEABLE",severity:"NOTICEABLE_LIMITED",location:"Verse 1"};
 const b={...a,location:"Chorus 2"};
 assert.equal(checkMetricEvidence(metric(93,{weaknesses:[a,b]})).score,79);
 assert.equal(checkMetricEvidence(metric(93,{weaknesses:[a,{...b,location:" verse  1 "}]})).score,88);
 assert.equal(checkMetricEvidence(metric(93,{weaknesses:[a,{...b,confidence:"PROBABLE"}]})).score,88);
 assert.equal(checkMetricEvidence(metric(93,{weaknesses:[a,b]}),e=>e.location!=="Chorus 2").score,88);
 assert.equal(checkMetricEvidence(metric(93,{weaknesses:[weakness,{...weakness,location:"Chorus 2"},{...weakness,location:"Bridge"}]})).score,93);
});
test("R2 provisional parent and mapped child provenance are separated",()=>{
 const c={scores:{overallProduction:91,productionFeedback:"Original parent"},subMetricsCall1:{aestheticDesign:metric()}};
 initializeCalibrationAudit(c);captureCalibrationCall(c,1);
 c.scores.overallProduction=88;captureCalibrationStage(c,"FINAL","Recomputed children");
 const rows=getCalibrationAuditRows(c),parent=rows.find(r=>r.path==="scores.overallProduction");
 assert.equal(parent.mainPassProvisionalScore,91);assert.equal(parent.mappedScore,"");assert.equal(parent.preCapScore,"");assert.equal(parent.finalScore,88);
 assert.match(parent.changes,/recomputed children/);
 assert.equal(rows.find(r=>r.path.endsWith("aestheticDesign")).mappedScore,93);
});
test("B1 normal prompts retain applicability, timbre and lyric safety; R3/R4 export and context",async()=>{
 const s=await readFile("server.ts","utf8"),d=await readFile("src/components/CritiqueDisplay.tsx","utf8");
 const rules=s.match(/const NORMAL_APPLICABILITY_AND_SAFETY_PROMPT = (".*");/);
 assert.ok(rules);const prompt=JSON.parse(rules[1]);
 for(const key of ["pitchAccuracy","dynamicDelivery","vocalLayerFit","syllabicPlacement","vocalPocketing","poeticBrevity","meaningClarity","clicheAvoidance","lyricalImpact.applicable","performance.vocalApplicable"])assert.ok(prompt.includes(key),key);
 assert.match(prompt,/instrumental passage within a track/);
 assert.match(prompt,/raspy, gritty, distorted, or aggressive/);
 assert.match(prompt,/LYRIC TRANSCRIPTION HONESTY/);
 assert.doesNotMatch(prompt,/95-100|82-88|90-100/);
 assert.match(s,/NORMAL_METRIC_DEFINITIONS\[call\]\+NORMAL_APPLICABILITY_AND_SAFETY_PROMPT\+SOURCE_AGREEMENT_PROMPT/);
 assert.match(s,/NORMAL_CALIBRATION_PROMPT\+NORMAL_APPLICABILITY_AND_SAFETY_PROMPT\+SOURCE_AGREEMENT_PROMPT/);
 assert.match(s,/systemInstruction: isA2PilotRequest\(\) \? SUBMETRIC_SYSTEM_PROMPT_3 : normalSubmetricPrompt\(3\)/);
 assert.match(s,/Timeline Grid Cohesion\|Transient Punch\|Melodic Staging\|Instrumental Warmth\|Vocal Dynamics/);
 assert.match(d,/Main-pass provisional score/);
 assert.match(d,/not acoustic verification/);
});
