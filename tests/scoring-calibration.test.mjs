import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { getCalibrationReportScore, weightedAvailableReportScore, getCalibrationScoreViews, isCalibrationV2, isCalibrationV1, isListeningCalibrationV1, usesEvidenceCalibration, hasEvidenceAudit, isFrozenCalibrationReport, evaluateListeningCalibration, evaluateCalibrationV2, getCalibrationParentResults, getCalibrationAssessmentCounts, getCalibrationCompositeStatuses, getProvisionalCalibrationDistribution, titleSearchabilityDisplay, validatedTitleForAssessment, inactiveV2Ceiling, CALIBRATION_METRIC_ANCHORS, NORMAL_METRIC_DEFINITIONS, initializeCalibrationAudit as initializeCurrentCalibrationAudit,captureCalibrationCall,captureCalibrationStage,recordCalibrationCap,getCalibrationAuditRows,getCalibrationDynamicsCaps,checkMetricEvidence,reconcileCalibrationAgreement,applyCalibrationReconciledEvidence,summarizeCalibrationParents,getCalibrationDistribution,NORMAL_CALIBRATION_PROMPT,calibrationTierPaths,addCompactCalibrationEvidenceSchema,compactCalibrationEvidencePrompt,decodeCompactCalibrationResponse,classifyCalibrationCallFailure,recordCalibrationCallFailure,calibrationFallbackWarning } from "../src/lib/scoringCalibration.ts";
// Explicit V2 test fixture; historical numeric regression expectations remain intact.
const initializeCalibrationAudit=(c)=>{if(!c.calibrationAudit){c.calibrationAudit={version:"evidence-calibration-v2",metrics:{},hypotheticalCaps:{}};captureCalibrationCall(c,0);}};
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
 initializeCalibrationAudit(c);captureCalibrationCall(c,2);applyCalibrationReconciledEvidence(c);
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
 assert.match(c.subMetricsCall1.midrangeSpacing.commentary,/bounded aggregate contribution 88/);
 assert.equal(c.subMetricsCall1.midrangeSpacing.calibrationAssessmentStatus,"LIMITED_EVIDENCE");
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

test("actual three provider schemas add one evidence string and preserve the legacy tier and role fields",async()=>{
 const {runInNewContext}=await import("node:vm");
 const source=await readFile("server.ts","utf8");
 const block=(name)=>{const start=source.indexOf("const "+name+" ="),end=source.indexOf("\n};",start)+3;assert.ok(start>=0&&end>start);return source.slice(start,end);};
 const tiers=source.match(/const PRODUCTION_QUALITY_TIER_VALUES(?:\s*:[^=\n]+)?\s*=\s*\[[\s\S]*?\];/);
 assert.ok(tiers);
 const preamble=tiers[0]+"\n"+block("tierMetricProperties");
 const Type=Object.fromEntries(["OBJECT","STRING","INTEGER","BOOLEAN","ARRAY","NUMBER"].map(v=>[v,v]));
 for(const [call,count] of [[1,10],[2,10],[3,16]]){
  const name="SUBMETRICS_SCHEMA_"+call;
  const raw=runInNewContext(preamble+"\n"+block(name)+"\nJSON.stringify("+name+")",{Type});
  const legacy=JSON.parse(raw);
  const frozen=JSON.stringify(legacy);
  const compact=addCompactCalibrationEvidenceSchema(structuredClone(legacy));
  assert.equal(JSON.stringify(legacy),frozen);
  assert.deepEqual(compact.properties.evidenceJson,{type:"STRING"});
  assert.equal(compact.required.filter(x=>x==="evidenceJson").length,1);
  assert.equal(calibrationTierPaths(compact).length,count);
  assert.deepEqual(Object.fromEntries(Object.entries(compact.properties).filter(([k])=>k!=="evidenceJson")),legacy.properties);
  assert.ok(JSON.stringify(compact).length-frozen.length<100);
  assert.match(compactCalibrationEvidencePrompt(legacy),/evidenceJson as a STRING/);
 }
});
const transportSchema={properties:{group:{properties:{pitchAccuracy:{properties:{qualityTier:{},commentary:{}}}}},spectralMatch:{properties:{qualityTier:{},commentary:{}}}}};
const transportRows=[{path:"group.pitchAccuracy",strengths:[strength],weaknesses:[weakness]},{path:"spectralMatch",strengths:[],weaknesses:[]}];
const transportResult=(rows=transportRows)=>({group:{pitchAccuracy:metric()},spectralMatch:metric(),audibleSources:[],hookPhrase:{text:"",confidence:"UNCERTAIN"},evidenceJson:JSON.stringify(rows)});
const response=(value=transportResult(),finishReason="STOP")=>({text:JSON.stringify(value),candidates:[{finishReason}]});
test("compact evidence decodes losslessly before the original evidence gate",()=>{
 const parsed=decodeCompactCalibrationResponse(response(),transportSchema);
 assert.deepEqual(parsed.group.pitchAccuracy.strengths,[strength]);
 assert.deepEqual(parsed.group.pitchAccuracy.weaknesses,[weakness]);
 assert.deepEqual(parsed.spectralMatch.strengths,[]);
 assert.equal(parsed.group.pitchAccuracy.commentary,"Original assessment");
 assert.equal(parsed.evidenceJson,undefined);
 assert.equal(checkMetricEvidence(parsed.group.pitchAccuracy).score,93);
 assert.equal(checkMetricEvidence(parsed.spectralMatch).score,88);
 const rejected=decodeCompactCalibrationResponse(response(transportResult([{...transportRows[0],strengths:[{...strength,location:"unknown"}]},transportRows[1]])),transportSchema);
 assert.equal(checkMetricEvidence(rejected.group.pitchAccuracy).score,88);
});
test("compact transport fails whole call on missing duplicate unknown or malformed evidence envelopes",()=>{
 for(const rows of [[],[transportRows[0],transportRows[0]],[transportRows[0],{...transportRows[1],path:"__proto__"}],[transportRows[0],{...transportRows[1],weaknesses:null}],[transportRows[0],{...transportRows[1],strengths:Array(13).fill(strength)}]]){
  assert.throws(()=>decodeCompactCalibrationResponse(response(transportResult(rows)),transportSchema),/did not match/);
 }
 for(const val of [{...transportResult(),evidenceJson:"{"},{...transportResult(),evidenceJson:undefined},{...transportResult(),group:null}]){
  assert.throws(()=>decodeCompactCalibrationResponse(response(val),transportSchema),/did not match/);
 }
 assert.throws(()=>decodeCompactCalibrationResponse({text:"{"},transportSchema),/did not match/);
 assert.throws(()=>decodeCompactCalibrationResponse(response(transportResult(),"MAX_TOKENS"),transportSchema),/incomplete/);
});
test("failure classification differentiates observed HTTP 400 from transient and historic failures",()=>{
 const rejected=new Error('{"error":{"code":400,"message":"The specified schema produces a constraint that has too many states for serving.","status":"INVALID_ARGUMENT"}}');
 assert.deepEqual(classifyCalibrationCallFailure(rejected),{kind:"SCHEMA_COMPLEXITY",status:400});
 assert.deepEqual(classifyCalibrationCallFailure({status:400,message:"bad audio"}),{kind:"INVALID_REQUEST",status:400});
 assert.deepEqual(classifyCalibrationCallFailure({status:503},true),{kind:"TRANSIENT_PROVIDER",status:503});
 assert.deepEqual(classifyCalibrationCallFailure({status:429},false),{kind:"PROVIDER_REJECTED",status:429});
 const c={subMetricsCall1Failed:true,subMetricsCall2Failed:true};
 assert.match(calibrationFallbackWarning(c,[1]),/cause was not established/);
 initializeCalibrationAudit(c);recordCalibrationCallFailure(c,1,rejected);recordCalibrationCallFailure(c,2,{status:503},true);
 const warning=calibrationFallbackWarning(c,[1,2]);
 assert.match(warning,/schema as too complex/);assert.match(warning,/transient failure/);assert.doesNotMatch(warning,/service was busy/);
 assert.equal(calibrationFallbackWarning(c,[3]),"");
 assert.deepEqual(c.calibrationAudit.callFailures[1],{kind:"SCHEMA_COMPLEXITY",status:400});
 const historic={};recordCalibrationCallFailure(historic,1,rejected);assert.deepEqual(historic,{});
 try{decodeCompactCalibrationResponse(response(transportResult(),"MAX_TOKENS"),transportSchema);}catch(err){assert.equal(classifyCalibrationCallFailure(err).kind,"TRUNCATED_RESPONSE");}
 try{decodeCompactCalibrationResponse({text:"{"},transportSchema);}catch(err){assert.equal(classifyCalibrationCallFailure(err).kind,"INVALID_RESPONSE");}
});
test("all three normal provider routes decode before mapping and record failure; A2 uses original schema",async()=>{
 const s=await readFile("server.ts","utf8"),d=await readFile("src/components/CritiqueDisplay.tsx","utf8");
 for(const n of [1,2,3]){
  assert.ok(s.includes("responseSchema: isA2PilotRequest() ? SUBMETRICS_SCHEMA_"+n+" : normalEvidenceSchema(SUBMETRICS_SCHEMA_"+n+")"));
  assert.ok(s.includes("isA2PilotRequest() ? JSON.parse(response.text) : decodeCompactCalibrationResponse(response,SUBMETRICS_SCHEMA_"+n+")"));
  assert.equal((s.match(new RegExp("recordCalibrationCallFailure\\((?:parsedCritique|critique),"+n+",subErr","g"))??[]).length,3);
 }
 assert.match(s,/return main \? copy : addCompactCalibrationEvidenceSchema\(copy\)/);
 assert.doesNotMatch(s,/node\.properties\.(?:strengths|weaknesses)=/);
 assert.doesNotMatch(d,/AI service was busy/);
 assert.match(d,/calibrationAudit\?\.callFailures/);
});


test("v2 evidence funnel classifies each received finding once without weakening the gate",()=>{
 const duplicate={...strength};
 const values=[strength,duplicate,{...strength,location:"the track"},{...strength,consequence:""},{...strength,confidence:"PROBABLE"},{...strength,sourceNames:["unknown"]},{...strength,confidence:"invalid"},null];
 const r=evaluateCalibrationV2(metric(93,{strengths:values}),e=>e.sourceNames.length===0);
 assert.equal(r.status,"SUPPORTED");assert.equal(r.score,93);
 assert.equal(r.funnel.strengths.received,8);
 assert.deepEqual(r.funnel.strengths.counts,{STRUCTURE:2,LOCATION:1,CONSEQUENCE:1,CONFIDENCE:1,DEPENDENCY:1,DUPLICATE:1,EXCESS:0,ACCEPTED:1});
 assert.equal(Object.values(r.funnel.strengths.counts).reduce((a,b)=>a+b,0),8);
 assert.equal(r.funnel.weaknesses.arrayStatus,"EMPTY");
 assert.equal(evaluateCalibrationV2(metric(90,{strengths:undefined})).funnel.strengths.arrayStatus,"MISSING_OR_MALFORMED");
});
test("v2 supported extremes survive while unsupported estimates are bounded only in arithmetic",()=>{
 const material={...weakness,severity:"STRUCTURAL",recurrence:"THROUGHOUT",impact:"MATERIAL"};
 const severe={...material,impact:"SEVERE"};
 const limited={...weakness,severity:"NOTICEABLE_LIMITED",recurrence:"REPEATED",impact:"NOTICEABLE"};
 for(const [score,extra] of [[96,{}],[93,{}],[79,{strengths:[],weaknesses:[limited]}],[71,{strengths:[],weaknesses:[material]}],[58,{strengths:[],weaknesses:[severe]}]]){
  const r=evaluateCalibrationV2(metric(score,extra));
  assert.equal(r.status,"SUPPORTED");assert.equal(r.score,score);assert.equal(r.proposedScore,score);
 }
 for(const [score,contribution] of [[96,88],[93,88],[90,88],[88,88],[85,85],[79,85],[71,85],[58,85]]){
  const r=evaluateCalibrationV2(metric(score,{strengths:[],weaknesses:[]}));
  assert.equal(r.status,"LIMITED_EVIDENCE");assert.equal(r.score,contribution);assert.equal(r.proposedScore,score);
 }
 const minor=evaluateCalibrationV2(metric(93,{weaknesses:[{...weakness,recurrence:"REPEATED"}]}));
 assert.equal(minor.score,93);assert.equal(minor.status,"SUPPORTED");
 const unsupportedSeverity=evaluateCalibrationV2(metric(58,{strengths:[],weaknesses:[limited]}));
 assert.equal(unsupportedSeverity.status,"LIMITED_EVIDENCE");assert.equal(unsupportedSeverity.score,79);
});
test("v2 source rule keeps incidental unconfirmed names uncertain, not declared or contested dependencies",()=>{
 const src={name:"Guitar",confidence:"CLEAR",decision:"CONFIRM"};
 const c={audibleSources:[src],subMetricsCall2:{artisticAnalysis:{
  artisticAlignment:metric(93,{strengths:[{...strength,observation:"Guitar contour develops between sections"}]}),
  atmosphericDepth:metric(93,{strengths:[{...strength,observation:"Guitar contour develops between sections",sourceNames:["Guitar"]}]}),
  harmonicIntrigue:metric(93,{strengths:[{...strength,observation:"Foreground melodic layer develops between sections"}]})
 }}};
 initializeCalibrationAudit(c);captureCalibrationCall(c,2);applyCalibrationReconciledEvidence(c);
 assert.equal(c.subMetricsCall2.artisticAnalysis.artisticAlignment.score,93);
 assert.deepEqual(c.subMetricsCall2.artisticAnalysis.artisticAlignment.calibrationUnconfirmedMentions,["guitar"]);
 assert.match(c.subMetricsCall2.artisticAnalysis.artisticAlignment.commentary,/not the source identity/);
 assert.equal(c.subMetricsCall2.artisticAnalysis.atmosphericDepth.score,88);
 assert.equal(c.subMetricsCall2.artisticAnalysis.harmonicIntrigue.score,93);
});
test("v2 parent arithmetic preserves original weights, marks uncertainty and records material discrepancies",()=>{
 const c={scores:{overallProduction:71},mixQuality:{score:65},performance:{vocalApplicable:false},subMetricsCall1:{aestheticDesign:metric(93,{strengths:[]}),spaceAndDensity:metric(90),paletteCohesion:metric(85),midrangeSpacing:metric(90,{strengths:[]}),lowEndDivision:metric(88,{applicable:false}),sibilanceShaving:metric(88,{applicable:false}),stereoWidth:metric(88)}};
 initializeCalibrationAudit(c);captureCalibrationCall(c,1);applyCalibrationReconciledEvidence(c);summarizeCalibrationParents(c);
 assert.equal(c.scores.overallProduction,88);
 const p=getCalibrationParentResults(c)["scores.overallProduction"];
 assert.equal(p.status,"PROVISIONAL");assert.equal(p.uncertainWeight,40);assert.equal(p.applicableWeight,100);assert.equal(p.delta,17);assert.equal(p.discrepancy,"EVIDENCE_LIMITED");assert.equal(p.prominent,true);
 assert.equal(getCalibrationParentResults(c)["mixQuality.score"].applicableWeight,40);
 assert.equal(c.mixQuality.score,88);
 assert.match(c.calibrationParentSummaries["scores.overallProduction"],/provisional/i);
 assert.equal(getProvisionalCalibrationDistribution(c)["93"],1);
 assert.equal(getCalibrationAssessmentCounts(c)[1].provisional,2);
 assert.equal(getCalibrationCompositeStatuses(c).sonicSoundprint.status,"UNAVAILABLE"); // required instrumental detail is absent
});
test("v2 parent discrepancy does not declare agreement or alter supported weighted result",()=>{
 const c={musicTheory:{score:60},subMetricsCall3:{musicTheorySubs:{chordDynamics:metric(90),harmonicVariety:metric(85),formAndStructure:metric(88)}}};
 initializeCalibrationAudit(c);captureCalibrationCall(c,3);applyCalibrationReconciledEvidence(c);summarizeCalibrationParents(c);
 const r=getCalibrationParentResults(c)["musicTheory.score"];
 assert.equal(r.score,88);assert.equal(r.delta,28);assert.equal(r.discrepancy,"UNRESOLVED");assert.equal(r.status,"SUPPORTED");
 assert.equal(c.musicTheory.score,88);
});
test("v2 metric classifications cover all scored canonical children, without changing tier map or schema",()=>{
 const names=Object.values(CALIBRATION_METRIC_ANCHORS).flatMap(v=>Object.keys(v));
 assert.equal(names.length,35);assert.equal(new Set(names).size,35);
 for(const [call,defs] of Object.entries(CALIBRATION_METRIC_ANCHORS))for(const [name,[kind,anchor]] of Object.entries(defs)){
  assert.ok(["CONTROL","ACHIEVEMENT","MIXED"].includes(kind));assert.ok(NORMAL_METRIC_DEFINITIONS[call].includes(name+" ["+kind+"]"));assert.match(anchor,/85:.*88:.*90\+:/);
 }
 assert.match(NORMAL_CALIBRATION_PROMPT,/Mere functional effectiveness/);
});
test("v2 title minimum is presentation only; absent and unconfirmed filename titles are N/A",()=>{
 const c={titleSearchability:{score:45,applicable:true}};initializeCalibrationAudit(c);
 assert.equal(titleSearchabilityDisplay(c).display,63);assert.equal(titleSearchabilityDisplay(c).raw,45);assert.equal(c.titleSearchability.score,45);
 for(const [raw,display] of [[50,63],[63,63],[95,95]]){c.titleSearchability.score=raw;assert.equal(titleSearchabilityDisplay(c).display,display);}
 c.titleSearchability.applicable=false;assert.equal(titleSearchabilityDisplay(c).display,null);
 assert.equal(titleSearchabilityDisplay({}).display,null);
 assert.equal(validatedTitleForAssessment("Auralis_Modern_Rock_Problem_EQ_320","FILENAME"),"");
 assert.equal(validatedTitleForAssessment("02 BR","USER"),"02 BR");
 assert.equal(validatedTitleForAssessment("Title","EMBEDDED"),"Title");
 assert.equal(validatedTitleForAssessment("Unverified old label",undefined),"");
 assert.equal(titleSearchabilityDisplay({titleSearchability:{score:45,applicable:true},calibrationAudit:{version:"evidence-calibration-v1"}}).display,45);
});
test("v2 historical reports remain frozen and legacy ceiling candidates are diagnostic only",()=>{
 const old={calibrationAudit:{version:"evidence-calibration-v1",metrics:{},hypotheticalCaps:{}},subMetricsCall1:{spectralMatch:metric(86)}};
 const before=JSON.stringify(old);applyCalibrationReconciledEvidence(old);summarizeCalibrationParents(old);
 assert.equal(JSON.stringify(old),before);assert.equal(inactiveV2Ceiling(old,"old",86),86);
 const c={};initializeCalibrationAudit(c);
 // Frozen reports: Teardrop spectral 86, Braden spectral 82/midrange 76,
 // and Pristine/Problem EQ midrange 72/76. The old candidate survives as a
 // diagnostic, not a numerical verdict. No rejected raw arrays were recovered.
 for(const [key,value] of [["teardrop",86],["bradenSpectral",82],["bradenMidrange",76],["pristineMidrange",72],["problemMidrange",76]]){
  assert.equal(inactiveV2Ceiling(c,key,value),null);assert.equal(c.calibrationAudit.hypotheticalCaps[key],value);
 }
 assert.equal(inactiveV2Ceiling({},"A2",82),82);
});
test("v2 deterministic timestamp formatting including minute rollover",async()=>{
 const {formatAuralisTimestamp}=await import("../src/lib/mudPreventionDiagnostic.ts");
 for(const [sec,label] of [[117.3,"1:57.3"],[0,"0:00.0"],[59.96,"1:00.0"],[3600.12,"60:00.1"],[null,"unavailable"],[NaN,"unavailable"],[-1,"unavailable"]])assert.equal(formatAuralisTimestamp(sec),label);
});
test("v2 frozen workbook coverage arithmetic does not fabricate rejected evidence",()=>{
 const reports=[[34,25,31],[34,28,22],[35,24,30],[34,27,20],[35,23,31],[25,9,24],[26,22,9],[25,21,7]];
 assert.equal(reports.reduce((s,r)=>s+r[0],0),248);
 assert.equal(reports.reduce((s,r)=>s+r[1],0),179);
 assert.equal(reports.reduce((s,r)=>s+r[2],0),174);
});

test("v2 supported adverse consequence does not carry a provisional contribution label",()=>{
 const material={...weakness,severity:"STRUCTURAL",recurrence:"THROUGHOUT",impact:"MATERIAL"};
 const r=evaluateCalibrationV2(metric(93,{strengths:[],weaknesses:[material]}));
 assert.equal(r.status,"SUPPORTED");assert.equal(r.score,71);
 assert.ok(!r.reasons.includes("LIMITED_EVIDENCE_BOUNDED_CONTRIBUTION"));
});
test("v2 failed Call 1 count excludes diagnostic-only mud",()=>{
 const c={subMetricsCall1Failed:true};initializeCalibrationAudit(c);
 assert.equal(getCalibrationAssessmentCounts(c)[1].unavailable,7);
 assert.equal(getCalibrationAssessmentCounts(c)[1].unknownApplicability,2);
});

test("F1 fractional uncertainty propagates actual child weight, not parent status",()=>{
 const c={performance:{vocalApplicable:false},subMetricsCall2:{acousticTension:{dynamicModulation:metric(90),climaxTrajectory:metric(90)}},subMetricsCall3:{compositionFlowSubs:{structuralBuild:metric(93,{strengths:[]}),melodicTension:metric(90),hookPlacement:metric(90),sectionalContrast:metric(90)}}};
 initializeCalibrationAudit(c);captureCalibrationCall(c,2);captureCalibrationCall(c,3);applyCalibrationReconciledEvidence(c);summarizeCalibrationParents(c);
 const p=getCalibrationParentResults(c)["arrangement.flowScore"];
 assert.equal(p.status,"PROVISIONAL");assert.equal(p.uncertainWeight,25);
 const category=getCalibrationCompositeStatuses(c).structuralEngagement;
 assert.equal(category.uncertainWeight,10);assert.equal(category.status,"SUPPORTED");
 c.subMetricsCall2.acousticTension.dynamicModulation.calibrationAssessmentStatus="LIMITED_EVIDENCE";
 assert.equal(getCalibrationCompositeStatuses(c).structuralEngagement.uncertainWeight,40);
 assert.equal(getCalibrationCompositeStatuses(c).structuralEngagement.status,"PROVISIONAL");
});
test("F4 Streaming and Commercial Impact use their own fractional dependencies",()=>{
 const c={subMetricsCall1:{aestheticDesign:metric(93,{strengths:[]}),spaceAndDensity:metric(90),paletteCohesion:metric(90),dynamicVariety:metric(90),spectralMatch:metric(90)},subMetricsCall3:{compositionFlowSubs:{hookPlacement:metric(90),sectionalContrast:metric(90)}}};
 initializeCalibrationAudit(c);captureCalibrationCall(c,1);captureCalibrationCall(c,3);applyCalibrationReconciledEvidence(c);
 const a=getCalibrationCompositeStatuses(c);
 assert.equal(a.commercialImpact.uncertainWeight,8);
 assert.ok(Math.abs(a.streamingReadiness.uncertainWeight-40*20*.4/90)<1e-9);
 assert.equal(a.commercialImpact.status,"SUPPORTED");
 c.subMetricsCall3.compositionFlowSubs.hookPlacement.calibrationAssessmentStatus="LIMITED_EVIDENCE";
 const b=getCalibrationCompositeStatuses(c);
 assert.equal(b.commercialImpact.uncertainWeight,56);
 assert.ok(Math.abs(b.streamingReadiness.uncertainWeight-(40*(70*.6+20*.4)/90+30*.6))<1e-9);
});
test("F3 failed calls use canonical metric paths and known applicability, not fixed totals",()=>{
 const c={performance:{vocalApplicable:false},lyricalImpact:{applicable:false},subMetricsCall1Failed:true,subMetricsCall2Failed:true,subMetricsCall3Failed:true};
 initializeCalibrationAudit(c);
 const a=getCalibrationAssessmentCounts(c);
 assert.deepEqual([a[1].unavailable,a[1].notApplicable,a[1].unknownApplicability],[7,1,1]);
 assert.deepEqual([a[2].unavailable,a[2].notApplicable,a[2].unknownApplicability],[7,3,0]);
 assert.deepEqual([a[3].unavailable,a[3].notApplicable,a[3].unknownApplicability],[11,5,0]);
 c.performance.vocalApplicable=true;c.lyricalImpact.applicable=false;
 const b=getCalibrationAssessmentCounts(c);
 assert.deepEqual([b[3].unavailable,b[3].notApplicable,b[3].unknownApplicability],[13,2,1]);
 assert.equal(b[2].notApplicable,2);
});
test("F2 unavailable detailed judgments cannot become numerical fallback report scores",()=>{
 const c={scores:{overallProduction:75},arrangement:{flowScore:75},subMetricsCall1Failed:true,subMetricsCall3Failed:true,subMetricsCall2Failed:true,liveMetrics:{calculatedDynamicModulationScore:99}};
 initializeCalibrationAudit(c);
 assert.equal(getCalibrationReportScore(c,"scores.overallProduction"),null);
 assert.equal(getCalibrationReportScore(c,"arrangement.flowScore"),null);
 assert.equal(getCalibrationReportScore(c,"subMetricsCall2.acousticTension.dynamicModulation"),null);
 assert.equal(weightedAvailableReportScore([[90,40],[null,60]]),null);
 assert.equal(weightedAvailableReportScore([[75,40],[75,60]]),75);
 assert.equal(weightedAvailableReportScore([[88,50],[91,20]]),89);
 assert.equal(getCalibrationCompositeStatuses(c).structuralEngagement.status,"UNAVAILABLE");
});
test("F5 platform title provenance and three separate score views",()=>{
 assert.equal(validatedTitleForAssessment("Actual title","PLATFORM"),"Actual title");
 const c={subMetricsCall1:{aestheticDesign:metric(93,{strengths:[]}),spaceAndDensity:metric(90),paletteCohesion:metric(85,{strengths:[]}),mudPrevention:metric(79),sibilanceShaving:metric(88,{applicable:false})}};
 initializeCalibrationAudit(c);captureCalibrationCall(c,1);applyCalibrationReconciledEvidence(c);summarizeCalibrationParents(c);
 const v=getCalibrationScoreViews(c);
 assert.deepEqual(v.proposed,{"85":1,"90":1,"93":1});
 assert.deepEqual(v.supported,{"90":1});
 assert.deepEqual(v.contribution,{"85":1,"88":1,"90":1});
});

test("Part A literal version routing: current writer and frozen historical policies",()=>{
 const c={};initializeCurrentCalibrationAudit(c);
 assert.equal(c.calibrationAudit.version,"listening-calibration-v1");
 assert.equal(isListeningCalibrationV1(c),true);assert.equal(isCalibrationV2(c),false);
 for(const [version,v1,v2,current,frozen,shared,audit] of [
  ["evidence-calibration-v1",true,false,false,true,false,true],
  ["evidence-calibration-v2",false,true,false,true,true,true],
  ["listening-calibration-v1",false,false,true,false,true,true],
  ["future-unknown",false,false,false,false,false,false],
  [undefined,false,false,false,false,false,false]]){
  const x=version?{calibrationAudit:{version,metrics:{},hypotheticalCaps:{}}}:{};
  assert.deepEqual([isCalibrationV1(x),isCalibrationV2(x),isListeningCalibrationV1(x),isFrozenCalibrationReport(x),usesEvidenceCalibration(x),hasEvidenceAudit(x)],[v1,v2,current,frozen,shared,audit]);
  if(version){const before=JSON.stringify(x);initializeCurrentCalibrationAudit(x);assert.equal(JSON.stringify(x),before);}
 }
});
test("Part A unsupported estimates preserve all eight tiers in both directions",()=>{
 for(const score of [96,93,90,88,85,79,71,58]){
  const x=metric(score,{strengths:[],weaknesses:[]});
  const r=evaluateListeningCalibration(x);
  assert.equal(r.status,"LIMITED_EVIDENCE");assert.equal(r.proposedScore,score);assert.equal(r.score,score);
  assert.ok(r.reasons.includes("LIMITED_EVIDENCE_RAW_ESTIMATE"));
  assert.ok(!r.reasons.includes("LIMITED_EVIDENCE_BOUNDED_CONTRIBUTION"));
 }
 const weak={...weakness,severity:"NOTICEABLE_LIMITED",impact:"NOTICEABLE",recurrence:"REPEATED"};
 const unsupported=evaluateListeningCalibration(metric(58,{strengths:[],weaknesses:[weak]}));
 assert.equal(unsupported.status,"LIMITED_EVIDENCE");assert.equal(unsupported.score,58);
 const material={...weak,severity:"STRUCTURAL",impact:"MATERIAL",recurrence:"THROUGHOUT"};
 const supported=evaluateListeningCalibration(metric(93,{strengths:[],weaknesses:[material]}));
 assert.equal(supported.status,"SUPPORTED");assert.equal(supported.score,71);
 assert.equal(evaluateListeningCalibration(metric(93)).score,93);
 assert.equal(evaluateListeningCalibration(metric(79,{strengths:[],weaknesses:[weak]})).status,"SUPPORTED");
 assert.equal(evaluateListeningCalibration(metric(85,{strengths:[{...strength,location:"intro; verse 1; final chorus"}]})).status,"SUPPORTED");
 assert.equal(evaluateListeningCalibration(metric(85,{strengths:[{...strength,location:"0:15–1:20"}]})).status,"SUPPORTED");
 assert.equal(evaluateListeningCalibration(metric(85,{strengths:[{...strength,location:"the track"}]})).status,"LIMITED_EVIDENCE");
 assert.equal(evaluateListeningCalibration(metric(79,{strengths:[],weaknesses:[weak]}),()=>false).score,79);
 assert.equal(evaluateListeningCalibration(metric(0,{applicable:false})).status,"NOT_APPLICABLE");
 assert.equal(evaluateListeningCalibration(metric(85,{scoringStatus:"DIAGNOSTIC_ONLY"})).status,"DIAGNOSTIC_ONLY");
 assert.equal(evaluateListeningCalibration(metric(null)).status,"UNAVAILABLE");
});
test("Part A current route reconciles raw estimates with original weights and uncertainty; V2 keeps legacy results",()=>{
 const fixture=()=>({scores:{overallProduction:70},subMetricsCall1:{aestheticDesign:metric(79,{strengths:[],weaknesses:[]}),spaceAndDensity:metric(90),paletteCohesion:metric(58,{strengths:[],weaknesses:[]})}});
 const current=fixture();initializeCurrentCalibrationAudit(current);captureCalibrationCall(current,1);applyCalibrationReconciledEvidence(current);summarizeCalibrationParents(current);
 assert.equal(current.scores.overallProduction,78);
 const p=getCalibrationParentResults(current)["scores.overallProduction"];
 assert.equal(p.uncertainWeight,65);assert.equal(p.status,"PROVISIONAL");assert.equal(p.mainScore,70);
 assert.deepEqual(getCalibrationScoreViews(current).contribution,{"58":1,"79":1,"90":1});
 assert.match(current.subMetricsCall1.aestheticDesign.commentary,/unchanged aggregate contribution 79/);
 const historical=fixture();initializeCalibrationAudit(historical);captureCalibrationCall(historical,1);applyCalibrationReconciledEvidence(historical);summarizeCalibrationParents(historical);
 assert.equal(historical.scores.overallProduction,87);
 const frozen=JSON.stringify(historical);assert.equal(isFrozenCalibrationReport(historical),true);getCalibrationAuditRows(historical);getCalibrationParentResults(historical);getCalibrationScoreViews(historical);assert.equal(JSON.stringify(historical),frozen);
 assert.equal(inactiveV2Ceiling(current,"legacy",79),null);
 current.titleSearchability={score:45,applicable:true};assert.equal(titleSearchabilityDisplay(current).display,63);assert.equal(current.titleSearchability.score,45);
});
test("Part A normal prompt is symmetric, metric anchors distinct, historical UI gate and panel deletion retained",async()=>{
 assert.match(NORMAL_CALIBRATION_PROMPT,/EVERY applicable tiered metric, at every tier/);
 assert.match(NORMAL_CALIBRATION_PROMPT,/no established finding/);
 for(const defs of Object.values(CALIBRATION_METRIC_ANCHORS))for(const [,anchor] of Object.values(defs)){
  assert.doesNotMatch(anchor.split(";")[0],/\bfunctional\b/i);
 }
 const a=await readFile("src/App.tsx","utf8"),d=await readFile("src/components/CritiqueDisplay.tsx","utf8");
 assert.match(a,/if\(isFrozenCalibrationReport\(critique\)\)return critique;/);
 assert.match(d,/statusLabel=isListeningCalibrationV1\(critique\)\?"ESTIMATE":"PROVISIONAL ESTIMATE"/);
 assert.match(d,/addWorksheet\("Scoring Provenance"/);
 assert.doesNotMatch(d,/aria-label="Scoring evidence status"/);
});

// Phase 1C: immutable measured reference population; numerical fixtures only, no song runs.
import { AURALIS_REFERENCE_V1, AURALIS_REFERENCE_VERSION, AURALIS_REFERENCE_METHODS } from "../src/data/auralisReferenceV1.ts";
import { buildReferenceModel, calculateMeasuredScores, calculateMeasuredScoresV2, scoreDirectional, reconcileMeasuredAuthority, scoreDistance, scoreScalar, referenceCorridor, quantile7, validShares, resolveMeasuredFamily, buildMeasuredCandidate, finalizeMeasuredScoring, hasMeasuredMp3FrameSequence, readMeasuredMp3FrameSampleRate, isMeasuredScoringEnabled, buildEncodingDisclosure, describeEncodingDisclosure } from "../src/lib/measuredScoring.ts";
import { isMeasuredScoringV1, isMeasuredScoringV2, getMeasuredCompositeShares, getMeasuredParentChanges } from "../src/lib/scoringCalibration.ts";
const refRows=(family)=>AURALIS_REFERENCE_V1.filter(r=>r.family===family);
const scores3=(s)=>[s.spectralMatch?.score,s.dynamicVariety?.score,s.transientPunch?.score];
const nestedExpected=[[1,93,90,93],[5,88,88,93],[7,88,88,93],[14,88,93,93],[15,93,85,85],[20,93,93,93],[21,88,93,93],[26,93,85,85],[33,93,90,90],[35,93,93,88],[36,93,93,85],[37,90,90,90],[38,93,90,90],[39,93,90,93],[40,90,85,90],[41,85,90,88],[42,90,93,85],[43,85,93,85],[44,79,93,85],[45,93,85,93],[46,90,85,93],[47,93,90,93],[48,93,88,90],[49,93,93,90],[50,93,93,93],[51,93,85,90],[52,93,93,90],[53,93,90,93],[54,90,90,85],[55,90,93,93]];
test("Phase 1C immutable exact 30 reference population and provenance",()=>{
 assert.equal(AURALIS_REFERENCE_VERSION,"auralis-reference-v1");
 assert.equal(AURALIS_REFERENCE_V1.length,30);
 assert.deepEqual(AURALIS_REFERENCE_V1.map(r=>r.id),nestedExpected.map(r=>r[0]));
 assert.equal(refRows("ROCK").length,15);assert.equal(refRows("COUNTRY").length,15);
 assert.equal(Object.isFrozen(AURALIS_REFERENCE_V1),true);
 assert.equal(AURALIS_REFERENCE_METHODS.peakBasis,"SAMPLE_PEAK_NOT_TRUE_PEAK");
 for(const r of AURALIS_REFERENCE_V1){
   assert.ok(Object.isFrozen(r)&&Object.isFrozen(r.bandPowerSharePct));
   assert.ok(validShares(r.bandPowerSharePct));
   assert.ok(Math.abs(r.samplePeakDbfs-r.integratedLufs-r.samplePeakToLoudnessDb)<1e-10);
   assert.ok(Math.abs(r.estimatedEncodedBitrateBps-r.encodedBytes*8/(r.sampleCount/r.sampleRate))<1e-8);
   assert.deepEqual(Object.keys(r).sort(),["id","family","artist","title","releaseYear","masteringEdition","bandPowerSharePct","loudnessRangeLu","crestFactorDb","integratedLufs","samplePeakDbfs","samplePeakToLoudnessDb","encodedBytes","sampleRate","sampleCount","channelCount","estimatedEncodedBitrateBps"].sort());
 }
 assert.equal(AURALIS_REFERENCE_V1[0].bandPowerSharePct[0],4.041052478419613);
});
test("Phase 1C full reference limits and amended nested leave-one-out 90-score regression",()=>{
 for(const [family,limits] of [["ROCK",[1.0635894341173076,1.956671006856456,2.1857584843441695,2.889060236103503,3.8588741143580716,4.82868799261264]],["COUNTRY",[0.9292537413339711,1.4143092463742615,1.721643121615937,3.3763397126613532,3.9809015835849086,4.585463454508464]]]){
   const full=buildReferenceModel(refRows(family));assert.equal(full.referenceCount,15);assert.equal(full.distanceFoldCount,14);
   scoreDistance(0,full.distance).thresholds.slice(0,6).forEach((t,i)=>assert.ok(Math.abs(t.max-limits[i])<1e-10));
 }
 const actual=AURALIS_REFERENCE_V1.map(r=>[r.id,...scores3(calculateMeasuredScores(r,buildReferenceModel(refRows(r.family).filter(x=>x.id!==r.id),true)))]);
 assert.deepEqual(actual,nestedExpected);
 assert.equal(actual.flatMap(r=>r.slice(1)).filter(v=>v>=85).length,89);
 assert.deepEqual([1,2,3].map(i=>actual.filter(r=>r[i]>=88).length),[27,24,23]);
});
test("Phase 1C band EQ, codec-air, scalar and gain sensitivity baselines",()=>{
 const perturb=(r,band,ratio)=>{const a=r.bandPowerSharePct.map((v,i)=>i===band?v*ratio:v);const total=a.reduce((s,v)=>s+v,0);return {...r,bandPowerSharePct:a.map(v=>100*v/total)}};
 const count=(a)=>[a.filter(x=>x<=85).length,a.filter(x=>x<=79).length];
 const eq=Object.fromEntries([-9,-6,-3,3,6,9].map(db=>[db,[]]));
 const plr2=[],plr4=[],lraLow=[],lraHigh=[],codecFull=[[],[]],codecNested=[[],[]];
 for(const r of AURALIS_REFERENCE_V1){
   const full=buildReferenceModel(refRows(r.family)),fold=buildReferenceModel(refRows(r.family).filter(x=>x.id!==r.id),true);
   const original=calculateMeasuredScores(r,fold);
   for(const db of [-9,-6,-3,3,6,9])for(let band=0;band<7;band++)eq[db].push(calculateMeasuredScores(perturb(r,band,10**(db/10)),fold).spectralMatch.score);
   plr2.push(calculateMeasuredScores({...r,samplePeakDbfs:r.samplePeakDbfs-2},fold).transientPunch.score);
   plr4.push(calculateMeasuredScores({...r,samplePeakDbfs:r.samplePeakDbfs-4},fold).transientPunch.score);
   lraLow.push(calculateMeasuredScores({...r,loudnessRangeLu:r.loudnessRangeLu*.5},fold).dynamicVariety.score);
   lraHigh.push(calculateMeasuredScores({...r,loudnessRangeLu:r.loudnessRangeLu*1.5},fold).dynamicVariety.score);
   [.7,.4].forEach((ratio,j)=>{
     for(const [model,target] of [[full,codecFull],[fold,codecNested]]){
       const before=calculateMeasuredScores(r,model).spectralMatch.score,after=calculateMeasuredScores(perturb(r,6,ratio),model).spectralMatch.score;
       if(before!==after)target[j].push([r.id,before,after]);
     }
   });
   assert.deepEqual(scores3(calculateMeasuredScores({...r,integratedLufs:r.integratedLufs-6,samplePeakDbfs:r.samplePeakDbfs-6},fold)),scores3(original));
 }
 assert.deepEqual(Object.fromEntries(Object.entries(eq).map(([db,v])=>[db,count(v)])),{"-9":[63,16],"-6":[47,9],"-3":[31,6],"3":[30,6],"6":[101,28],"9":[170,90]});
 assert.deepEqual([count(plr2),count(plr4),count(lraLow),count(lraHigh)],[[14,5],[19,12],[16,4],[12,0]]);
 // Codec loss is a sensitivity measurement, not a claim of absolute invariance.
 assert.deepEqual(codecFull,[[[43,88,90]],[[43,88,90]]]);
 assert.deepEqual(codecNested,[[[5,88,90],[43,85,90],[44,79,85]],[[5,88,90],[43,85,93],[44,79,85]]]);
});
test("Phase 1C small-sample gates, exact inclusive thresholds, ties and upper-tail protection",()=>{
 const rows=refRows("ROCK");
 assert.equal(buildReferenceModel(rows.slice(0,11)),null);assert.ok(buildReferenceModel(rows.slice(0,12)));assert.ok(buildReferenceModel(rows.slice(0,11),true));
 assert.equal(buildReferenceModel([...rows.slice(0,11),rows[0]]),null);
 assert.equal(buildReferenceModel([...rows.slice(0,11),refRows("COUNTRY")[0]]),null);
 assert.equal(referenceCorridor([1,1,1,1]),null);assert.equal(referenceCorridor([1,1+1e-12,1+2e-12]),null);
 assert.equal(quantile7([3,1,2,4],.25),1.75);assert.equal(quantile7([3,3,3],.5),3);assert.equal(quantile7([1,NaN],.5),null);
 assert.equal(validShares([0,20,20,20,20,10,10]),true);assert.equal(validShares([0,20,20,20,20,10,11]),false);
 const c=referenceCorridor([1,2,3,4,5,6,7,8,9]);const d=scoreDistance(0,c);
 d.thresholds.slice(0,6).forEach((t,i)=>{assert.equal(scoreDistance(t.max,c).score,t.score);assert.equal(scoreDistance(t.max+1e-10,c).score,d.thresholds[i+1].score);});
 const scalar=scoreScalar(c.median,c);
 scalar.thresholds.slice(0,6).forEach((t,i)=>{assert.equal(scoreScalar(t.min,c).score,t.score);assert.equal(scoreScalar(t.min-1e-10,c).score,scalar.thresholds[i+1].score);});
 assert.equal(scoreScalar(c.max+100,c).score,85);
 assert.equal(scoreScalar(c.max+100,c).upperTailProtected,true);
 assert.equal(scoreDistance(NaN,c),null);assert.equal(scoreScalar(null,c),null);
 const model=buildReferenceModel(rows);
 const control={bandPowerSharePct:[6.378409059459267,37.49688646309882,14.465750287350135,18.87891417391457,18.694966141127505,3.3424483332576425,.7426255417920774],loudnessRangeLu:5.32006317591039,crestFactorDb:14.973793484320721,integratedLufs:-11.43973673096995,samplePeakDbfs:-.0006746145317229914};
 assert.deepEqual(scores3(calculateMeasuredScores(control,model)),[90,93,93]);
 assert.deepEqual(scores3(calculateMeasuredScores(control,buildReferenceModel(refRows("COUNTRY")))),[71,93,93]);
 assert.equal(calculateMeasuredScores({...control,crestFactorDb:0},model).transientPunch.score,calculateMeasuredScores(control,model).transientPunch.score);
 assert.equal(calculateMeasuredScores({...control,samplePeakDbfs:null},model).transientPunch,null);
});
const measuredFixture=()=>{
 const r=AURALIS_REFERENCE_V1[0], b=[...r.bandPowerSharePct];
 const raw={version:"auralis-narrative-v1",sampleRate:r.sampleRate,sampleCount:r.sampleCount,channelCount:r.channelCount,bandPowerSharePct:b,lowToUpperDb:10*Math.log10(b[1]/b.slice(3).reduce((a,v)=>a+v,0)),integratedLufs:r.integratedLufs,loudnessRangeLu:r.loudnessRangeLu,crestFactorDb:r.crestFactorDb,samplePeakDbfs:r.samplePeakDbfs,peakTimeSec:null,peakLufs:null,openingRiseLu:null};
 const m=()=>metric(85,{qualityTier:"PROFESSIONAL"});
 const c={vibe:{genre:"Rock",subgenre:"Heritage Rock / Mainstream Rock"},scores:{commercialReadiness:85,overallProduction:85},performance:{instrumentalScore:85},subMetricsCall1:{spectralMatch:m(),dynamicVariety:m()},subMetricsCall3:{instrumentalStagingSubs:{transientPunch:m(),timelineGridCohesion:m(),melodicStaging:m(),instrumentalWarmth:m()},compositionFlowSubs:{hookPlacement:m(),sectionalContrast:m()}},auralisNarrativeMeasurements:raw};
 initializeCurrentCalibrationAudit(c,"measured-scoring-v1");captureCalibrationCall(c,1);captureCalibrationCall(c,3);applyCalibrationReconciledEvidence(c);
 const file={name:"fixture.mp3",size:r.encodedBytes},packet={encodedSha256:"a".repeat(64),measurements:raw},lineage={status:"VERIFIED",pcmIdentityStatus:"VERIFIED",encodedSha256Status:"CAPTURED_PRIVATE",sourceFormat:"UNVERIFIED",decodedSampleRate:raw.sampleRate,workerSampleRate:raw.sampleRate,decodedSamples:raw.sampleCount,workerSamples:raw.sampleCount,decodedChannels:raw.channelCount,workerChannels:raw.channelCount};
 c.measuredScoringCandidate=buildMeasuredCandidate(c.vibe,raw,file.size,true);
 return {c,file,packet,lineage};
};
test("Phase 1C measured finalization once, audit, existing parent weights and default OFF",()=>{
 const {c,file,packet,lineage}=measuredFixture();
 assert.equal(resolveMeasuredFamily(c.vibe),"ROCK");assert.equal(isMeasuredScoringV1(c),true);
 const proposed=c.measuredScoringCandidate;
 assert.equal(finalizeMeasuredScoring(c,file,packet,lineage),true);
 assert.equal(c.measuredScoringCandidate,undefined);
 const a=c.measuredScores;assert.equal(a.referenceCount,15);assert.equal(a.distanceFoldCount,14);
 assert.equal(a.identity,"BROWSER_PCM_AND_SERVER_ENCODED_BINDING");
 for(const k of ["spectralMatch","dynamicVariety","transientPunch"]){
   assert.equal(a.metrics[k].authority,"MEASURED");assert.equal(a.metrics[k].finalContribution,proposed.results[k].score);
   assert.equal(a.metrics[k].geminiMappedScore,85);
 }
 assert.equal(a.loudness.scoringImpact,"NONE");assert.ok(a.crestDiagnostic);
 assert.equal(JSON.stringify(a).includes(packet.encodedSha256),false);
 summarizeCalibrationParents(c);
 const parents=getCalibrationParentResults(c);
 const call1=c.subMetricsCall1,call3=c.subMetricsCall3;
 assert.equal(parents["scores.commercialReadiness"].score,Math.round((60*call3.compositionFlowSubs.hookPlacement.score+20*call1.dynamicVariety.score+10*call1.spectralMatch.score+10*call3.compositionFlowSubs.sectionalContrast.score)/100));
 assert.equal(getMeasuredCompositeShares(c)["scores.commercialReadiness"],30);
 assert.equal(getMeasuredCompositeShares(c)["performance.instrumentalScore"],25);
 const saved=JSON.stringify(c);assert.equal(isFrozenCalibrationReport(c),true);assert.equal(finalizeMeasuredScoring(c,file,packet,lineage),false);assert.equal(JSON.stringify(c),saved);
 const legacy={};initializeCurrentCalibrationAudit(legacy);assert.equal(isListeningCalibrationV1(legacy),true);assert.equal(finalizeMeasuredScoring(legacy,file,packet,lineage),false);
});
test("Phase 1C fail closed for unsupported source, identity, family, stale proposal and missing evidence",()=>{
 for(const change of [
  f=>{f.lineage.pcmIdentityStatus="UNVERIFIED"},
  f=>{f.file.name="fixture.wav"},
  f=>{f.file.size++},
  f=>{f.packet={...f.packet,measurements:{...f.packet.measurements,integratedLufs:-20}}},
  f=>{f.c.measuredScoringCandidate.referenceVersion="wrong"},
  f=>{f.c.vibe={genre:"Country",subgenre:"wrong"}},
  f=>{f.c.measuredScoringCandidate=buildMeasuredCandidate(f.c.vibe,null,null,false)},
 ]){
  const f=measuredFixture();change(f);assert.equal(finalizeMeasuredScoring(f.c,f.file,f.packet,f.lineage),true);
  for(const x of Object.values(f.c.measuredScores.metrics)){assert.equal(x.authority,"LISTENING_ESTIMATE");assert.equal(x.finalContribution,85);}
 }
 const f=measuredFixture();f.c.subMetricsCall1.dynamicVariety.applicable=false;f.c.subMetricsCall3Failed=true;
 finalizeMeasuredScoring(f.c,f.file,f.packet,f.lineage);
 assert.equal(f.c.measuredScores.metrics.dynamicVariety.authority,"NOT_APPLICABLE");assert.equal(f.c.measuredScores.metrics.transientPunch.authority,"UNAVAILABLE");
 assert.equal(f.c.measuredScores.metrics.spectralMatch.authority,"MEASURED");
 const g=measuredFixture();g.c.auralisNarrativeMeasurements={...g.packet.measurements,bandPowerSharePct:null,lowToUpperDb:null};g.packet.measurements=g.c.auralisNarrativeMeasurements;
 g.c.measuredScoringCandidate=buildMeasuredCandidate(g.c.vibe,g.packet.measurements,g.file.size,true);
 finalizeMeasuredScoring(g.c,g.file,g.packet,g.lineage);
 assert.equal(g.c.measuredScores.metrics.spectralMatch.authority,"LISTENING_ESTIMATE");assert.equal(g.c.measuredScores.metrics.dynamicVariety.authority,"MEASURED");
});
test("Phase 1C conservative MP3 format eligibility and server/browser integration",async()=>{
 const b=new Uint8Array(834);b.set([255,251,144,0],0);b.set([255,251,144,0],417);
 assert.equal(hasMeasuredMp3FrameSequence(b),true);assert.equal(hasMeasuredMp3FrameSequence(b.slice(0,420)),false);assert.equal(hasMeasuredMp3FrameSequence(new Uint8Array(834)),false);
 const server=await readFile(new URL("../server.ts",import.meta.url),"utf8"),app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
 assert.ok(server.includes("const measuredScoringEnabled=()=>isMeasuredScoringEnabled(process.env);"));
 assert.equal((server.match(/if \(!isA2PilotRequest\(\)\) initializeCalibrationAudit\([^\n]+measuredScoringEnabled\(\),technicalAuthorityEnabled\(\),independentTechnicalReferenceEnabled\(\)\)/g)||[]).length,3);
 assert.ok(server.includes("readMeasuredMp3FrameSampleRate(req.file.buffer)"));
 assert.ok(server.includes("req.file.size,frameRate!==null,frameRate"));
 assert.ok(app.includes("isMeasuredScoringPolicy(critique)?null:revised"));
 assert.ok(app.includes("completeMeasuredScoring(overriddenCritique,selectedFile,narrativeEvidence?.narrativePacket,auralisEvidence?.sourceLineage,savedMasterEq)"));
 assert.ok(app.includes("completeMeasuredScoring(overriddenFinalCritique,queuedEvidenceFile,queuedEvidence?.narrativePacket,queuedEvidence?.sourceLineage,queuedMasterEq)"));
 assert.ok(app.includes("completeMeasuredScoring(critique,file,batchPacket,batchLineage)"));
});

test("Phase 1C N1 fallback retains the actual listening-calibration result and evidence status",()=>{
 const material={...weakness,severity:"STRUCTURAL",impact:"MATERIAL",recurrence:"THROUGHOUT"};
 for(const [original,weaknesses,expected,status] of [[93,[material],71,"SUPPORTED"],[93,[],93,"LIMITED_EVIDENCE"],[58,[],58,"LIMITED_EVIDENCE"],[79,[],79,"LIMITED_EVIDENCE"]]){
   const f=measuredFixture();
   const fixture=structuredClone(f.c);
   delete fixture.calibrationAudit;
   delete fixture.measuredScoringCandidate;
   fixture.subMetricsCall1.spectralMatch=metric(original,{strengths:[],weaknesses});
   const normal=structuredClone(fixture),measured=structuredClone(fixture);
   for(const [c,policy] of [[normal,false],[measured,"measured-scoring-v1"]]){
     initializeCurrentCalibrationAudit(c,policy);
     captureCalibrationCall(c,1);captureCalibrationCall(c,3);
     applyCalibrationReconciledEvidence(c);
   }
   const metricPath="subMetricsCall1.spectralMatch";
   const before=structuredClone(normal.subMetricsCall1.spectralMatch),beforeRow=structuredClone(normal.calibrationAudit.metrics[metricPath]);
   assert.equal(before.score,expected);assert.equal(before.calibrationAssessmentStatus,status);
   measured.measuredScoringCandidate=buildMeasuredCandidate(measured.vibe,null,null,false);
   assert.equal(finalizeMeasuredScoring(measured,f.file,f.packet,f.lineage),true);
   const after=measured.subMetricsCall1.spectralMatch,row=measured.calibrationAudit.metrics[metricPath],a=measured.measuredScores.metrics.spectralMatch;
   assert.equal(a.authority,"LISTENING_ESTIMATE");assert.equal(a.geminiMappedScore,original);
   assert.equal(a.finalContribution,expected);assert.equal(a.geminiEvidenceScore,expected);assert.equal(a.geminiEvidenceStatus,status);
   assert.equal(after.score,before.score);assert.equal(after.calibrationAssessmentStatus,before.calibrationAssessmentStatus);
   assert.equal(after.calibrationProposedScore,before.calibrationProposedScore);
   assert.equal(row.assessmentStatus,beforeRow.assessmentStatus);assert.equal(row.contribution,beforeRow.contribution);
   assert.equal(row.proposedScore,beforeRow.proposedScore);
   assert.deepEqual(after.acceptedWeaknesses,before.acceptedWeaknesses);
   assert.ok(after.commentary.includes(before.commentary));
   summarizeCalibrationParents(measured);summarizeCalibrationParents(normal);
   assert.deepEqual(getCalibrationParentResults(measured),getCalibrationParentResults(normal));
   assert.deepEqual(getCalibrationScoreViews(measured),getCalibrationScoreViews(normal));
 }
 const f=measuredFixture();
 f.c.measuredScoringCandidate=buildMeasuredCandidate(f.c.vibe,null,null,false);
 f.c.subMetricsCall1.spectralMatch.score=null;
 f.c.subMetricsCall1.spectralMatch.calibrationAssessmentStatus="UNAVAILABLE";
 f.c.calibrationAudit.metrics["subMetricsCall1.spectralMatch"].assessmentStatus="UNAVAILABLE";
 finalizeMeasuredScoring(f.c,f.file,f.packet,f.lineage);
 assert.equal(f.c.measuredScores.metrics.spectralMatch.authority,"UNAVAILABLE");
 assert.equal(f.c.measuredScores.metrics.spectralMatch.finalContribution,null);
 assert.equal(f.c.subMetricsCall1.spectralMatch.score,null);
});
test("Phase 1C N3 encoding disclosure distinguishes checked header rate, unknown source rate and decoded rate; no scoring impact",()=>{
 const b=new Uint8Array(834);b.set([255,251,144,0],0);b.set([255,251,144,0],417);
 assert.equal(readMeasuredMp3FrameSampleRate(b),44100);
 // MPEG-2 Layer III, 64 kbps, 22050 Hz: floor(72000*64/22050)=208 bytes.
 const low=new Uint8Array(416);low.set([255,243,128,0],0);low.set([255,243,128,0],208);
 assert.equal(readMeasuredMp3FrameSampleRate(low),22050);
 assert.equal(hasMeasuredMp3FrameSequence(low),true);
 assert.equal(readMeasuredMp3FrameSampleRate(low.slice(0,210)),null);
 const leading=new Uint8Array(4096+b.length);leading.set(b,4096);
 assert.equal(readMeasuredMp3FrameSampleRate(leading),null);
 const f=measuredFixture(),raw=f.packet.measurements;
 const full=buildMeasuredCandidate(f.c.vibe,raw,f.file.size,true,44100);
 const bytes=Math.floor(128000*(raw.sampleCount/raw.sampleRate)/8);
 const small=buildMeasuredCandidate(f.c.vibe,raw,bytes,true,22050);
 assert.deepEqual(small.results,full.results);
 const e=buildEncodingDisclosure(small,raw.sampleRate);
 assert.equal(e.sourceSampleRateHz,null);assert.equal(e.sourceRateStatus,"UNVERIFIED");
 assert.equal(e.referenceSourceRateStatus,"UNVERIFIED");assert.equal(e.verifiedMp3FrameHeaderSampleRateHz,22050);
 assert.equal(e.decodedSampleRateHz,48000);assert.equal(e.scoringImpact,"NONE");
 assert.ok(e.estimatedEncodedBitrateBps<200000);assert.ok(e.referenceEstimatedBitrateRangeBps.min>200000);
 assert.deepEqual(e.flags,["ESTIMATED_BITRATE_OUTSIDE_REFERENCE_RANGE","ESTIMATED_BITRATE_BELOW_200_KBPS","MP3_FRAME_HEADER_RATE_BELOW_44100_HZ"]);
 assert.match(describeEncodingDisclosure(e),/Outside observed reference encoding range/);
 assert.match(describeEncodingDisclosure(e),/Full-file MP3 source sample rate unverified/);
 assert.match(describeEncodingDisclosure(e),/No scoring adjustment/);
 const unknown=buildEncodingDisclosure(buildMeasuredCandidate(f.c.vibe,raw,f.file.size,true),48000);
 assert.equal(unknown.verifiedMp3FrameHeaderSampleRateHz,null);assert.equal(unknown.sourceSampleRateHz,null);
 assert.ok(!unknown.flags.includes("MP3_FRAME_HEADER_RATE_BELOW_44100_HZ"));
 f.file.size=bytes;f.c.measuredScoringCandidate=small;
 assert.equal(finalizeMeasuredScoring(f.c,f.file,f.packet,f.lineage),true);
 assert.deepEqual(f.c.measuredScores.encodingDisclosure,e);
 assert.equal(f.c.measuredScores.metrics.spectralMatch.authority,"MEASURED");
 const g=measuredFixture();g.lineage.sourceFormat="VERIFIED_MP3";
 finalizeMeasuredScoring(g.c,g.file,g.packet,g.lineage);
 assert.equal(g.c.measuredScores.metrics.spectralMatch.authority,"LISTENING_ESTIMATE");
 assert.equal(g.c.measuredScores.encodingDisclosure.verifiedMp3FrameHeaderSampleRateHz,null);
});
test("Phase 1C N5 runtime activation policy requires exact server opt-in",()=>{
 for(const value of [undefined,null,false,true,0,1,"","false","TRUE","True","1"," true","true ","true\n"]){
   const env=value===undefined?{}:{YSS_AURALIS_MEASURED_SCORING:value};
   assert.equal(isMeasuredScoringEnabled(env),false);
   const c={};initializeCurrentCalibrationAudit(c,isMeasuredScoringEnabled(env));
   assert.equal(c.calibrationAudit.version,"listening-calibration-v1");
 }
 const c={};assert.equal(isMeasuredScoringEnabled({YSS_AURALIS_MEASURED_SCORING:"true"}),true);
 initializeCurrentCalibrationAudit(c,isMeasuredScoringEnabled({YSS_AURALIS_MEASURED_SCORING:"true"}));
 assert.equal(c.calibrationAudit.version,"measured-scoring-v2");
 assert.equal(isMeasuredScoringV2(c),true);
 const prior=JSON.stringify(c);initializeCurrentCalibrationAudit(c,isMeasuredScoringEnabled({}));
 assert.equal(JSON.stringify(c),prior);
});


test("Phase 1D local harness uses actual candidate math only after MP3 and identity gates; separate redacted output",async()=>{
 const html=await readFile(new URL("./auralis-stage2g1-browser-harness.html",import.meta.url),"utf8");
 const core=html.split("// BEGIN REFERENCE_COLLECTOR_CORE")[1].split("// END REFERENCE_COLLECTOR_CORE")[0];
 const {collectReferenceBatch}=new Function(core.slice(core.indexOf("\n"))+"\nreturn {collectReferenceBatch};")();
 const raw=measuredFixture().packet.measurements;
 const hash=n=>n.toString(16).padStart(64,"0");
 const header=new Uint8Array(834);header.set([255,251,144,0],0);header.set([255,251,144,0],417);
 const file=(n,good=true)=>({name:"fixture-"+n+".mp3",size:834,n,bytes:good?header:new Uint8Array(834),
  measurement:n===2?{...raw,integratedLufs:raw.integratedLufs-6,samplePeakDbfs:raw.samplePeakDbfs-6}:raw});
 const source=f=>({status:"VERIFIED",format:"UNVERIFIED",encodedSha256:hash(f.n),encodedBytes:f.size});
 let decoded=0,scored=0,badIdentity=false;
 const deps={
  decode:async(f,cb)=>{decoded++;cb(Promise.resolve(source(f)));return {length:raw.sampleCount,numberOfChannels:raw.channelCount,sampleRate:raw.sampleRate,f};},
  analyze:async(a,signal,cap,timeout,meters,p)=>{assert.equal(cap,128*1024*1024);assert.equal(timeout,30000);assert.equal(meters,true);
   const id=await p;return {status:"AVAILABLE",identity:{...id,decodedChannelSha256:[hash(100+a.f.n),hash(200+a.f.n)]},
    evidence:{scoringImpact:"NONE"},spectralProfile:{channelBandPower:Array.from({length:raw.channelCount},()=>raw.bandPowerSharePct),bandEdgesHz:[20,60,250,500,2000,6000,11000,20000]},
    referenceMeters:{lraAvailability:"AVAILABLE"},measurement:a.f.measurement};},
  engineering:()=>({}),lineage:()=>({status:"VERIFIED",pcmIdentityStatus:badIdentity?"UNVERIFIED":"VERIFIED",sourceRateStatus:"UNVERIFIED",sourceSampleRate:null,rateRelationship:"SOURCE_RATE_UNVERIFIED"}),
  execution:()=>({status:"AVAILABLE"}),packet:d=>({encodedSha256:d.identity.encodedSha256,measurements:d.measurement})
 };
 const validation={headerRate:async f=>readMeasuredMp3FrameSampleRate(f.bytes),
  candidate:(family,m,bytes,rate)=>{scored++;return buildMeasuredCandidate(family==="ROCK"?{genre:"Rock",subgenre:"Heritage Rock / Mainstream Rock"}:{genre:"Country",subgenre:"Country Airplay"},m,bytes,true,rate);},
  encoding:buildEncodingDisclosure};
 const signal=new AbortController().signal;
 const run=(files,family="ROCK",mode=validation)=>collectReferenceBatch(files,family,signal,deps,()=>{},mode);
 let r=await run([file(1),file(2),file(3,false)]);
 assert.equal(r.schemaVersion,"auralis-measured-validation-v1");
 assert.equal(r.policy.ownerAttestation,"LOCAL_VALIDATION_CONTROLS_NOT_REFERENCE_MASTERS");
 assert.equal(r.policy.scoringImpact,"NONE");assert.equal(r.policy.maxFiles,8);
 assert.equal(r.status,"COMPLETE_WITH_REJECTIONS");assert.equal(decoded,2);assert.equal(scored,2);
 const [a,b,rejected]=r.records;
 assert.equal(rejected.reason,"MP3_FRAME_SEQUENCE_REJECTED");
 assert.equal(a.measuredValidation.familySelection,"MANUAL_NOT_GENRE_CLASSIFICATION");
 assert.equal(a.measuredValidation.identity,"LOCAL_BROWSER_ONLY_NOT_SERVER_BOUND");
 assert.equal(a.measuredValidation.interpretation,"REFERENCE_CONFORMANCE_NOT_DEFECT_OR_ARTISTIC_QUALITY");
 assert.equal(a.measuredValidation.referenceCount,15);
 assert.deepEqual(scores3(a.measuredValidation.results),scores3(calculateMeasuredScores(raw,buildReferenceModel(refRows("ROCK")))));
 assert.deepEqual(scores3(a.measuredValidation.results),scores3(b.measuredValidation.results));
 assert.ok(Math.abs(a.measuredValidation.results.transientPunch.value-b.measuredValidation.results.transientPunch.value)<1e-10);
 assert.equal(a.measuredValidation.encodingDisclosure.verifiedMp3FrameHeaderSampleRateHz,44100);
 assert.equal(a.measuredValidation.encodingDisclosure.sourceSampleRateHz,null);
 assert.doesNotMatch(JSON.stringify(r),/encodedSha256|decodedChannelSha256|[a-f0-9]{64}/);
 const country=await run([file(4)],"COUNTRY");
 assert.deepEqual(scores3(country.records[0].measuredValidation.results),scores3(calculateMeasuredScores(raw,buildReferenceModel(refRows("COUNTRY")))));
 badIdentity=true;const before=scored;r=await run([file(5)]);
 assert.equal(r.status,"FAILED");assert.equal(scored,before);assert.equal(r.records[0].reason,"IDENTITY_OR_MEASUREMENT_REJECTED");
 badIdentity=false;r=await run(Array.from({length:9},(_,i)=>file(i+6)));assert.equal(r.status,"INVALID_SELECTION");assert.equal(scored,before);
 r=await run([file(20)],"ROCK",null);assert.equal(r.schemaVersion,"auralis-reference-collection-v1");assert.equal(r.records[0].measuredValidation,undefined);assert.equal(scored,before);
 assert.match(html,/const validationMode=new URLSearchParams\(location.search\).get\("phase1d"\)==="1"/);
 assert.match(html,/if \(validationMode\) \{ \/\* Phase 1D never autoruns/);
 assert.match(html,/referenceRun.disabled=!allowedHost\|\|referenceAttempted\|\|!referenceConsent.checked/);
 assert.match(html,/validationMode\?"auralis-validation-":"auralis-reference-"/);
});


// Phase 1E: replay saved Phase 1D numeric measurements only, not audio or production packets.
// Frozen JSON-derived inputs, including positive/negative sample peaks without clamping.
const phase1eControls=[
 ["Pristine","ROCK",[6.400453174554602,35.54552549593415,16.60380043882136,32.09153602103889,8.136166968069759,0.8777855400773776,0.3447323615038698],6.307943641240408,16.067347237740023,-15.010487164588799,-1.703661228174902,[93,93,88],[93,93,93]],
 ["Problem EQ","ROCK",[5.404765978388058,31.627771128922593,13.549757065029308,37.76354873394403,10.668043415375832,0.6961305697414844,0.28998310859868603],7.149964229749926,15.552892526733478,-13.93343512375226,-1.4989491331734697,[93,90,90],[93,93,93]],
 ["Gain","ROCK",[6.401201853468185,35.547418535668726,16.607407083325693,32.09068417784128,8.130706960378252,0.8758072218259156,0.34677416749193823],6.306312598965235,16.052742971096624,-21.016765385573972,-7.724184922859791,[93,93,88],[93,93,93]],
 ["Reduced Dynamics","ROCK",[6.629813374129546,36.70825835621319,17.601124619874064,30.326858775280733,7.416590264064247,0.9235436348616137,0.3938109755766079],1.0770055866348613,18.410476822273672,-18.79173582293479,-3.085303178339347,[93,79,85],[93,79,93]],
 ["Reduced Transients","ROCK",[4.400216969130477,25.001694675288423,19.079380751914517,40.43424935222957,10.16091039985575,0.6821832378316077,0.24136461374967014],4.8415225906108486,10.61025274202856,-10.530748034698224,-2.9792795207878084,[90,93,90],[90,93,90]],
 ["Country","COUNTRY",[6.378409059459267,37.49688646309882,14.465750287350135,18.87891417391457,18.694966141127505,3.3424483332576425,0.7426255417920774],5.32006317591039,14.973793484320721,-11.43973673096995,-.0006746145317229914,[71,93,93],[71,93,93]]
];
test("Phase 1E C1-C2 revised nested held-out reference distributions, v1 preserved",()=>{
 const hist=(scores)=>scores.reduce((o,v)=>(o[v]=(o[v]??0)+1,o),{});
 const ds=[],ps=[];
 for(const r of AURALIS_REFERENCE_V1){
  const model=buildReferenceModel(refRows(r.family).filter(x=>x.id!==r.id),true);
  const old=calculateMeasuredScores(r,model),next=calculateMeasuredScoresV2(r,model);
  assert.deepEqual(next.spectralMatch,old.spectralMatch);
  assert.deepEqual(next.crestDiagnostic,old.crestDiagnostic);
  assert.ok(next.dynamicVariety.score>=old.dynamicVariety.score);
  assert.ok(next.transientPunch.score>=old.transientPunch.score);
  assert.equal(next.transientPunch.value,r.samplePeakDbfs-r.integratedLufs);
  ds.push(next.dynamicVariety.score);ps.push(next.transientPunch.score);
  assert.deepEqual(scores3(calculateMeasuredScoresV2({...r,integratedLufs:r.integratedLufs-6,samplePeakDbfs:r.samplePeakDbfs-6},model)),scores3(next));
 }
 assert.deepEqual(hist(ds),{93:21,90:4,88:3,85:2});
 assert.deepEqual(hist(ps),{93:21,90:5,88:2,85:2});
});
test("Phase 1E directional threshold inclusivity, monotonicity, reachable LRA tiers, malformed input",()=>{
 for(const family of ["ROCK","COUNTRY"]){
  const m=buildReferenceModel(refRows(family));
  for(const [kind,c] of [["LRA",m.lra],["PLR",m.plr]]){
   const r=scoreDirectional(c.median,c,kind);
   for(const t of r.thresholds.slice(0,6)){
    assert.equal(scoreDirectional(t.min,c,kind).score,t.score);
    assert.ok(scoreDirectional(t.min-1e-8,c,kind).score<t.score);
   }
   let prev=58;const visited=new Set();
   for(let x=0;x<=40;x+=.001){const tier=scoreDirectional(x,c,kind).score;assert.ok(tier>=prev);prev=tier;visited.add(tier);}
   if(kind==="LRA")assert.equal(visited.size,7);
   assert.equal(scoreDirectional(NaN,c,kind),null);
   assert.equal(scoreDirectional(1,null,kind),null);
   assert.equal(scoreDirectional(1,{...c,iqr:0},kind),null);
   assert.equal(scoreDirectional(c.max+100,c,kind).score,93);
  }
  assert.equal(scoreDirectional(-1,m.lra,"LRA"),null);
 }
});
test("Phase 1E six frozen local measurement controls replay: directions and gain invariance",()=>{
 const results=phase1eControls.map(([label,family,bandPowerSharePct,loudnessRangeLu,crestFactorDb,integratedLufs,samplePeakDbfs,expectedOld,expected])=>{
  const m={bandPowerSharePct,loudnessRangeLu,crestFactorDb,integratedLufs,samplePeakDbfs};
  const model=buildReferenceModel(refRows(family)),old=calculateMeasuredScores(m,model),next=calculateMeasuredScoresV2(m,model);
  assert.deepEqual(scores3(old),expectedOld,label);assert.deepEqual(scores3(next),expected,label);
  assert.deepEqual(next.spectralMatch,old.spectralMatch,label);
  return next;
 });
 assert.deepEqual(scores3(results[0]),scores3(results[2]));
 assert.ok(results[1].spectralMatch.value>results[0].spectralMatch.value);
 assert.ok(results[3].dynamicVariety.score<results[0].dynamicVariety.score);
 assert.ok(results[4].transientPunch.score<results[0].transientPunch.score);
 assert.equal(reconcileMeasuredAuthority("spectralMatch",results[5].spectralMatch.score,93,"LIMITED_EVIDENCE",[]).final,85);
});
test("Phase 1E authority truth table: floors, conflict, 96 agreement, listening fallback and severity",()=>{
 const material={...weakness,severity:"STRUCTURAL",impact:"MATERIAL",recurrence:"THROUGHOUT"};
 const severe={...material,impact:"SEVERE"};
 const repeated={...weakness,severity:"RECURRING",impact:"NOTICEABLE",recurrence:"REPEATED"};
 const check=(k,measured,prior,status,ws,final,authority,assessment)=>{
  const r=reconcileMeasuredAuthority(k,measured,prior,status,ws);
  assert.equal(r.final,final);assert.equal(r.authority,authority);assert.equal(r.status,assessment);
  return r;
 };
 check("spectralMatch",null,71,"SUPPORTED",[material],71,"LISTENING_ONLY","SUPPORTED");
 check("spectralMatch",null,58,"LIMITED_EVIDENCE",[],58,"LISTENING_ONLY","LIMITED_EVIDENCE");
 check("spectralMatch",null,null,null,[],null,"UNAVAILABLE","UNAVAILABLE");
 assert.equal(check("spectralMatch",93,71,"SUPPORTED",[material],71,"LISTENING_PRESERVED","SUPPORTED").conflict,true);
 check("spectralMatch",58,79,"SUPPORTED",[repeated],79,"LISTENING_PRESERVED","SUPPORTED");
 check("spectralMatch",93,79,"LIMITED_EVIDENCE",[],93,"MEASURED","MEASURED");
 check("spectralMatch",88,93,"SUPPORTED",[],88,"MEASURED","MEASURED");
 check("spectralMatch",93,96,"SUPPORTED",[],96,"MEASURED_CONFIRMED","MEASURED");
 check("spectralMatch",90,96,"SUPPORTED",[],90,"MEASURED","MEASURED");
 check("spectralMatch",71,96,"SUPPORTED",[],85,"MEASURED","LIMITED_EVIDENCE");
 check("spectralMatch",93,96,"LIMITED_EVIDENCE",[],93,"MEASURED","MEASURED");
 for(const k of ["dynamicVariety","transientPunch"]){
  for(const s of [79,71,58])assert.equal(check(k,s,93,"SUPPORTED",[],79,"MEASURED","LIMITED_EVIDENCE").audibleWeaknessCorroborated,false);
  check(k,58,93,"LIMITED_EVIDENCE",[material],71,"MEASURED_CONFIRMED","MEASURED");
  check(k,58,93,"LIMITED_EVIDENCE",[severe],58,"MEASURED_CONFIRMED","MEASURED");
  check(k,58,93,"LIMITED_EVIDENCE",[repeated],79,"MEASURED_CONFIRMED","MEASURED");
 }
 check("spectralMatch",58,93,"LIMITED_EVIDENCE",[weakness],85,"MEASURED","LIMITED_EVIDENCE");
 check("spectralMatch",58,93,"LIMITED_EVIDENCE",[material],71,"MEASURED_CONFIRMED","MEASURED");
 check("spectralMatch",93,88,"SUPPORTED",[{...weakness,severity:"NOTICEABLE_LIMITED",impact:"NOTICEABLE"}],93,"MEASURED","MEASURED");
 assert.equal(check("spectralMatch",71,85,"SUPPORTED",[],85,"MEASURED","LIMITED_EVIDENCE").conflict,true);
});
const phase1eFixture=()=>{
 const f=measuredFixture();f.c.calibrationAudit.version="measured-scoring-v2";
 f.c.measuredScoringCandidate=buildMeasuredCandidate(f.c.vibe,f.packet.measurements,f.file.size,true,null,"measured-scoring-v2");
 return f;
};
test("Phase 1E versioned candidate, finalization and parent change; frozen v1 preserved",()=>{
 const f=phase1eFixture();
 const proposed=f.c.measuredScoringCandidate;
 assert.equal(proposed.version,"measured-scoring-v2");assert.ok(proposed.referenceResults);
 assert.equal(finalizeMeasuredScoring(f.c,f.file,f.packet,f.lineage),true);
 const a=f.c.measuredScores;
 assert.equal(a.version,"measured-scoring-v2");
 assert.deepEqual(a.referenceReleaseYears,{min:1970,max:2025});
 for(const k of ["spectralMatch","dynamicVariety","transientPunch"]){
  const x=a.metrics[k];assert.equal(x.authority,"MEASURED");
  assert.equal(x.actualContributionChange,x.finalContribution-85);
  assert.deepEqual(x.referenceResult,proposed.referenceResults[k]);
  assert.equal(x.measurementConfidence,"VALIDATED");
  assert.equal(x.audibleWeaknessCorroborated,false);
 }
 summarizeCalibrationParents(f.c);
 assert.equal(getMeasuredCompositeShares(f.c)["scores.commercialReadiness"],30);
 assert.equal(getMeasuredCompositeShares(f.c)["performance.instrumentalScore"],25);
 for(const change of Object.values(getMeasuredParentChanges(f.c)))assert.equal(change.delta,change.final-change.listening);
 const before=JSON.stringify(f.c);assert.equal(isFrozenCalibrationReport(f.c),true);
 assert.equal(finalizeMeasuredScoring(f.c,f.file,f.packet,f.lineage),false);assert.equal(JSON.stringify(f.c),before);
});
test("Phase 1E fail-closed v2 packet/version/applicability/family and evidence-preserving fallback",()=>{
 for(const change of [
  f=>{f.lineage.pcmIdentityStatus="UNVERIFIED"},
  f=>{f.file.size++},
  f=>{f.c.vibe={genre:"Country",subgenre:"wrong"}},
  f=>{f.c.measuredScoringCandidate=buildMeasuredCandidate(f.c.vibe,f.packet.measurements,f.file.size,true)},
  f=>{f.c.measuredScoringCandidate.referenceResults=null},
  f=>{f.c.measuredScoringCandidate=buildMeasuredCandidate(f.c.vibe,null,null,false,null,"measured-scoring-v2")}
 ]){
  const f=phase1eFixture();change(f);
  const node=f.c.subMetricsCall1.spectralMatch,row=f.c.calibrationAudit.metrics["subMetricsCall1.spectralMatch"];
  node.score=71;node.calibrationAssessmentStatus="SUPPORTED";row.assessmentStatus="SUPPORTED";row.contribution=71;
  finalizeMeasuredScoring(f.c,f.file,f.packet,f.lineage);
  assert.equal(f.c.measuredScores.metrics.spectralMatch.authority,"LISTENING_ONLY");
  assert.equal(node.score,71);assert.equal(node.calibrationAssessmentStatus,"SUPPORTED");
  assert.equal(f.c.measuredScores.metrics.spectralMatch.actualContributionChange,0);
 }
 const f=phase1eFixture();f.c.subMetricsCall1.spectralMatch.applicable=false;f.c.subMetricsCall3Failed=true;
 finalizeMeasuredScoring(f.c,f.file,f.packet,f.lineage);
 assert.equal(f.c.measuredScores.metrics.spectralMatch.authority,"NOT_APPLICABLE");
 assert.equal(f.c.measuredScores.metrics.transientPunch.authority,"UNAVAILABLE");
});

test("Phase 1E authority exhaustive uncorroborated combinations obey canonical tiers and precedence",()=>{
 const ts=[96,93,90,88,85,79,71,58], candidates=ts.slice(1);
 for(const key of ["spectralMatch","dynamicVariety","transientPunch"]){
  for(const status of ["SUPPORTED","LIMITED_EVIDENCE"]){
   for(const prior of ts)for(const candidate of [...candidates,null]){
    const r=reconcileMeasuredAuthority(key,candidate,prior,status,[]);
    assert.ok(ts.includes(r.final));
    if(candidate===null){assert.equal(r.final,prior);assert.equal(r.status,status);continue;}
    if(status==="SUPPORTED"&&prior<85){assert.equal(r.final,prior);assert.equal(r.authority,"LISTENING_PRESERVED");continue;}
    if(status==="SUPPORTED"&&prior===96&&candidate===93){assert.equal(r.final,96);assert.equal(r.authority,"MEASURED_CONFIRMED");continue;}
    assert.equal(r.final,Math.max(candidate,key==="spectralMatch"?85:79));
    assert.equal(r.status,candidate<85?"LIMITED_EVIDENCE":"MEASURED");
   }
  }
 }
});
test("Phase 1E Country outlier and reduced dynamics: validated physical measurement retains perceptual uncertainty",()=>{
 const make=(index,genre,subgenre)=>{
  const f=phase1eFixture(),[,family,shares,lra,crest,lufs,peak]=phase1eControls[index];
  const m={...f.packet.measurements,bandPowerSharePct:shares,lowToUpperDb:10*Math.log10(shares[1]/shares.slice(3).reduce((a,v)=>a+v,0)),
    loudnessRangeLu:lra,crestFactorDb:crest,integratedLufs:lufs,samplePeakDbfs:peak};
  f.c.vibe={genre,subgenre};f.c.auralisNarrativeMeasurements=m;f.packet.measurements=m;
  f.c.measuredScoringCandidate=buildMeasuredCandidate(f.c.vibe,m,f.file.size,true,null,"measured-scoring-v2");
  assert.equal(f.c.measuredScoringCandidate.family,family);
  assert.equal(finalizeMeasuredScoring(f.c,f.file,f.packet,f.lineage),true);
  summarizeCalibrationParents(f.c);return f.c;
 };
 const country=make(5,"Country","Country Airplay"),s=country.measuredScores.metrics.spectralMatch;
 assert.equal(s.rawMeasuredTier,71);assert.equal(s.finalContribution,85);
 assert.equal(s.authority,"MEASURED");assert.equal(s.measurementConfidence,"VALIDATED");assert.equal(s.audibleWeaknessCorroborated,false);
 assert.equal(country.subMetricsCall1.spectralMatch.calibrationAssessmentStatus,"LIMITED_EVIDENCE");
 assert.deepEqual(country.measuredScores.referenceReleaseYears,{min:1977,max:2026});
 assert.match(s.measuredCommentary,/Relative shares are not absolute band powers/);
 assert.match(s.measuredCommentary,/audible weakness not confirmed by listening/);
 assert.equal(getCalibrationParentResults(country)["scores.commercialReadiness"].uncertainWeight,10);
 const rock=make(3,"Rock","Heritage Rock / Mainstream Rock"),d=rock.measuredScores.metrics.dynamicVariety;
 assert.equal(d.rawMeasuredTier,79);assert.equal(d.finalContribution,79);
 assert.equal(d.measurementConfidence,"VALIDATED");assert.equal(d.audibleWeaknessCorroborated,false);
 assert.equal(getCalibrationParentResults(rock)["scores.commercialReadiness"].uncertainWeight,20);
 assert.equal(rock.subMetricsCall1.dynamicVariety.calibrationAssessmentStatus,"LIMITED_EVIDENCE");
});

import { TECHNICAL_AUTHORITY_VERSION, isTechnicalAuthorityEnabled, usesTechnicalAuthority, captureTechnicalMainFindings, describeTechnicalMainConcerns } from "../src/lib/scoringCalibration.ts";
import { selectTechnicalReference, describeTechnicalReferenceSelection, buildTechnicalAuthorityFindings, applyTechnicalAuthorityNarratives } from "../src/lib/measuredScoring.ts";
import { computeStreamingReadinessTrace } from "../src/lib/sourceVerificationDiagnostics.ts";

test("expanded authority is default OFF, exact flags only, historical audit immutable",()=>{
 for(const env of [{},{YSS_AURALIS_MEASURED_SCORING:"true"},{YSS_AURALIS_TECHNICAL_AUTHORITY:"true"},{YSS_AURALIS_MEASURED_SCORING:"true",YSS_AURALIS_TECHNICAL_AUTHORITY:"TRUE"}])assert.equal(isTechnicalAuthorityEnabled(env),false);
 assert.equal(isTechnicalAuthorityEnabled({YSS_AURALIS_MEASURED_SCORING:"true",YSS_AURALIS_TECHNICAL_AUTHORITY:"true"}),true);
 const c={};initializeCurrentCalibrationAudit(c,true,true);assert.equal(usesTechnicalAuthority(c),true);
 const d={};initializeCurrentCalibrationAudit(d,true);const old=JSON.stringify(d);initializeCurrentCalibrationAudit(d,true,true);assert.equal(JSON.stringify(d),old);assert.equal(usesTechnicalAuthority(d),false);
});

test("empty listening proposal stays withheld, unconfirmed main concern remains visible without a false conflict",()=>{
 const concern={...weakness,observation:"Persistent upper-mid congestion",location:"chorus",consequence:"Lead contour becomes obscured",severity:"STRUCTURAL",impact:"MATERIAL",recurrence:"THROUGHOUT"};
 const c={mixQuality:{score:75},subMetricsCall1:{midrangeSpacing:metric(85,{strengths:[],weaknesses:[]}),spectralMatch:metric(85),stereoWidth:metric(85,{strengths:[],weaknesses:[]})},mainFindingsJson:JSON.stringify([{path:"subMetricsCall1.spectralMatch",weaknesses:[concern]}])};
 initializeCurrentCalibrationAudit(c,true,true);captureTechnicalMainFindings(c);captureCalibrationCall(c,1);applyCalibrationReconciledEvidence(c);summarizeCalibrationParents(c);
 assert.equal(c.subMetricsCall1.midrangeSpacing.score,null);
 assert.equal(c.subMetricsCall1.midrangeSpacing.calibrationProposedScore,85);
 assert.notEqual(c.subMetricsCall1.spectralMatch.technicalListeningConflict,true);
 assert.equal(c.subMetricsCall1.spectralMatch.score,85);
 assert.equal(c.calibrationAudit.metrics["subMetricsCall1.spectralMatch"].mainConcernReviews[0].disposition,"UNCONFIRMED");
 assert.equal(c.mixQuality.score,null);
 assert.match(c.calibrationParentSummaries["scores.commercialReadiness"],/Unconfirmed main-pass concern/);
 assert.match(c.calibrationAudit.metrics["subMetricsCall1.spectralMatch"].originalCommentary,/Original assessment/);
 assert.equal(c.mainFindingsJson,undefined);
});

test("validated explicit genre routing, shadow comparisons and deterministic factual narrative",()=>{
 const f=phase1eFixture();f.c.calibrationAudit.technicalAuthorityVersion=TECHNICAL_AUTHORITY_VERSION;
 f.c.technicalReferenceSelection=selectTechnicalReference(f.c.vibe,null);
 assert.equal(f.c.technicalReferenceSelection.family,"ROCK");
 assert.equal(selectTechnicalReference(f.c.vibe,{genre:"Country",subgenre:"NOT REAL"}).source,"DETECTED");
 assert.equal(finalizeMeasuredScoring(f.c,f.file,f.packet,f.lineage),true);
 const findings=buildTechnicalAuthorityFindings(f.c,"Sampled local spectral observation");
 assert.equal(findings.source,"BOUND_WORKER_MEASUREMENTS");assert.equal(findings.localizedDepartures.length,7);
 assert.match(findings.dynamics,/not true peak/);assert.match(findings.midrange,/audible harshness require listening/);
 f.c.mixQuality={score:85,frequencyBalance:{lowEnd:"Original listening"},stereoField:"Original stereo",dominanceIssues:"Original dominance"};
 applyTechnicalAuthorityNarratives(f.c,findings);
 assert.equal(findings.listeningContext.stereoField,"Original stereo");
 assert.equal(f.c.mixQuality.stereoField,findings.stereo);
 assert.match(f.c.mixQuality.dominanceIssues,/Sampled local spectral observation/);
 assert.equal(f.c.mixQuality.score,85);
 const g=phase1eFixture();g.c.calibrationAudit.technicalAuthorityVersion=TECHNICAL_AUTHORITY_VERSION;g.c.technicalReferenceSelection=selectTechnicalReference(g.c.vibe,null);
 finalizeMeasuredScoring(g.c,g.file,g.packet,{...g.lineage,pcmIdentityStatus:"UNVERIFIED"});
 const unavailable=buildTechnicalAuthorityFindings(g.c,"untrusted profile");
 assert.equal(unavailable.source,"UNAVAILABLE");assert.doesNotMatch(unavailable.localSpectrum,/untrusted profile/);
});

test("shared Streaming Readiness trace reproduces archived Drake counterfactual and cap",()=>{
 const c={scores:{commercialReadiness:87,overallProduction:89}};
 assert.equal(computeStreamingReadinessTrace(c,[{matchPercent:100}],null).final,91);
 const altered={scores:{commercialReadiness:86,overallProduction:88}};
 const trace=computeStreamingReadinessTrace(altered,[{matchPercent:89}],null);
 assert.equal(trace.final,87);assert.equal(trace.skip+trace.completion,100);
 assert.equal(computeStreamingReadinessTrace(altered,[{matchPercent:100}],null).final,91);
 assert.equal(computeStreamingReadinessTrace(altered,[{matchPercent:100}],84).final,84);
 const g={};initializeCurrentCalibrationAudit(g,true,true);
 assert.equal(computeStreamingReadinessTrace(g,[{matchPercent:100}],null).final,null);
});

test("technical parent direction uses child weakness for downward changes and strength for upward changes",()=>{
 const paths=["aestheticDesign","spaceAndDensity","paletteCohesion"];
 const material={...weakness,impact:"MATERIAL",severity:"STRUCTURAL",recurrence:"THROUGHOUT"};
 const fixture=(main,score,strengths,weaknesses)=>{
  const c={scores:{overallProduction:main},subMetricsCall1:Object.fromEntries(paths.map(k=>[k,metric(score,{strengths,weaknesses})]))};
  initializeCurrentCalibrationAudit(c,true,true);captureCalibrationCall(c,1);applyCalibrationReconciledEvidence(c);
  return getCalibrationParentResults(c)["scores.overallProduction"];
 };
 const down=fixture(93,71,[],[material]);assert.equal(down.discrepancy,"DIRECTION_SUPPORTED");assert.ok(down.delta<0);
 const up=fixture(71,93,[strength],[]);assert.equal(up.discrepancy,"DIRECTION_SUPPORTED");assert.ok(up.delta>0);
});

test("Folk is not silently scored by Country, alternate corridors remain descriptive",()=>{
 const f=phase1eFixture();
 f.c.calibrationAudit.technicalAuthorityVersion=TECHNICAL_AUTHORITY_VERSION;
 const folk={genre:"Folk / Singer-Songwriter",subgenre:"Traditional Folk"};
 f.c.technicalReferenceSelection=selectTechnicalReference(folk,null);
 assert.equal(f.c.technicalReferenceSelection.family,"FOLK_ACOUSTIC");
 f.c.measuredScoringCandidate=buildMeasuredCandidate(folk,f.packet.measurements,f.file.size,true,null,"measured-scoring-v2");
 assert.equal(finalizeMeasuredScoring(f.c,f.file,f.packet,f.lineage),true);
 const findings=buildTechnicalAuthorityFindings(f.c);
 assert.equal(findings.source,"BOUND_WORKER_MEASUREMENTS");
 assert.equal(f.c.measuredScores.metrics.spectralMatch.rawMeasuredTier,null);
 assert.equal(findings.alternativeComparisons.length,2);
 assert.ok(findings.alternativeComparisons.every(a=>a.scoringImpact==="NONE"&&a.bandComparisons.length===7));
});

// Claude B1/B2: complete synthetic report, all 12 applicable parents. No
// provider or song/audio analysis. Each scenario starts with an independent audit.
const mainSpectralConcern={...weakness,observation:"Upper-mid congestion obscures the lead vocal",location:"chorus",
 consequence:"Lead becomes obscured",severity:"STRUCTURAL",recurrence:"THROUGHOUT",impact:"MATERIAL"};
const spectralPath="subMetricsCall1.spectralMatch";
const pitchPath="subMetricsCall3.vocalTrackingSubs.pitchAccuracy";
const structurePath="subMetricsCall3.compositionFlowSubs.structuralBuild";
const concernPaths=[spectralPath,pitchPath,structurePath];
function fullTechnicalFixture(mainFindings=[],{unsupported=false,custom={}}={}){
 const score=unsupported?88:93;
 const node=path=>metric(score,{strengths:unsupported?[]:[strength],weaknesses:[],...custom[path]});
 const c={scores:{overallProduction:score,commercialReadiness:score},mixQuality:{score},performance:{vocalScore:score,instrumentalScore:score},
  arrangement:{flowScore:score},lyricalImpact:{score},musicTheory:{score},
  subMetricsCall1:{},subMetricsCall2:{},subMetricsCall3:{},mainFindingsJson:JSON.stringify(mainFindings)};
 const groups={
  subMetricsCall1:["aestheticDesign","spaceAndDensity","paletteCohesion","dynamicVariety","spectralMatch","midrangeSpacing","lowEndDivision","sibilanceShaving","stereoWidth"],
  subMetricsCall2:["artisticAnalysis.artisticAlignment","artisticAnalysis.atmosphericDepth","artisticAnalysis.harmonicIntrigue","artisticAnalysis.paletteSynergy","melodicHooks.intervalMemory","melodicHooks.syllabicPlacement","acousticTension.dynamicModulation","acousticTension.climaxTrajectory","songwritingDensity.vocalPocketing","songwritingDensity.poeticBrevity"],
  subMetricsCall3:["compositionFlowSubs.hookPlacement","compositionFlowSubs.sectionalContrast","compositionFlowSubs.structuralBuild","compositionFlowSubs.melodicTension","vocalTrackingSubs.pitchAccuracy","vocalTrackingSubs.dynamicDelivery","vocalTrackingSubs.vocalLayerFit","instrumentalStagingSubs.timelineGridCohesion","instrumentalStagingSubs.transientPunch","instrumentalStagingSubs.melodicStaging","instrumentalStagingSubs.instrumentalWarmth","lyricalImpactSubs.meaningClarity","lyricalImpactSubs.clicheAvoidance","musicTheorySubs.chordDynamics","musicTheorySubs.harmonicVariety","musicTheorySubs.formAndStructure"]
 };
 for(const [call,paths] of Object.entries(groups))for(const path of paths){
  const parts=path.split(".");let parent=c[call];
  for(const part of parts.slice(0,-1))parent=parent[part]??=( {score} );
  parent[parts.at(-1)]=node(call+"."+path);
 }
 initializeCurrentCalibrationAudit(c,true,true);captureTechnicalMainFindings(c);
 for(const call of [1,2,3])captureCalibrationCall(c,call);
 applyCalibrationReconciledEvidence(c);summarizeCalibrationParents(c);
 return c;
}
const withheldParents=c=>Object.values(getCalibrationParentResults(c)).filter(x=>x.score===null).length;
const reviewAt=(c,path)=>c.calibrationAudit.metrics[path].mainConcernReviews;
const mainConcernItem=(path,concern=mainSpectralConcern)=>({path,weaknesses:[concern]});
test("Claude scenarios A–E: no artificial withholding for independent main-pass concerns; 12 unsupported parents still withheld",()=>{
 const a=fullTechnicalFixture();
 assert.equal(Object.keys(getCalibrationParentResults(a)).length,12);
 assert.equal(withheldParents(a),0);
 const b=fullTechnicalFixture([mainConcernItem(spectralPath)]);
 assert.equal(withheldParents(b),0);
 assert.equal(b.subMetricsCall1.spectralMatch.score,93);
 assert.equal(reviewAt(b,spectralPath)[0].disposition,"UNCONFIRMED");
 assert.match(b.calibrationParentSummaries["scores.commercialReadiness"],/Unconfirmed main-pass concern/);
 const detail={...mainSpectralConcern,location:"choruses",observation:"Upper-midrange congestion masks the lead vocal"};
 const c=fullTechnicalFixture([mainConcernItem(spectralPath)],{custom:{[spectralPath]:{weaknesses:[detail]}}});
 assert.equal(withheldParents(c),0);
 assert.equal(c.subMetricsCall1.spectralMatch.score,71);
 assert.equal(reviewAt(c,spectralPath)[0].disposition,"METRIC_DIRECTION_SUPPORTED");
 assert.match(c.calibrationParentSummaries["scores.commercialReadiness"],/specific defect not independently matched/);
 const d=fullTechnicalFixture(concernPaths.map((path,i)=>mainConcernItem(path,{...mainSpectralConcern,observation:["Upper-mid congestion obscures lead","Pitch wanders","Transitions lack contrast"][i]})));
 assert.equal(withheldParents(d),0);
 for(const path of concernPaths)assert.equal(reviewAt(d,path)[0].disposition,"UNCONFIRMED");
 const e=fullTechnicalFixture([],{unsupported:true});
 assert.equal(withheldParents(e),12);
 assert.equal(e.subMetricsCall1.spectralMatch.score,null);
 assert.equal(e.subMetricsCall1.spectralMatch.calibrationProposedScore,88);
 assert.equal(getCalibrationParentResults(e)["scores.overallProduction"].uncertainWeight,100);
 const threshold=fullTechnicalFixture([],{custom:{"subMetricsCall1.paletteCohesion":{strengths:[]}}});
 assert.equal(getCalibrationParentResults(threshold)["scores.overallProduction"].uncertainWeight,25);
 assert.equal(getCalibrationParentResults(threshold)["scores.overallProduction"].score,null);
});
test("B1 preserves multiple concerns, distinguishes exact wording, unrelated weakness and possible disagreement",()=>{
 const related={...mainSpectralConcern,observation:"Different upper-mid issue at outro",location:"outro"};
 const a=fullTechnicalFixture([{path:spectralPath,weaknesses:[mainSpectralConcern,related]}],{custom:{[spectralPath]:{weaknesses:[mainSpectralConcern]}}});
 assert.deepEqual(reviewAt(a,spectralPath).map(x=>x.disposition),["DETAIL_WORDING_MATCH","METRIC_DIRECTION_SUPPORTED"]);
 assert.equal(a.subMetricsCall1.spectralMatch.score,71);
 assert.match(describeTechnicalMainConcerns(a,spectralPath),/specific defect not independently matched/);
 assert.match(describeTechnicalMainConcerns(a,spectralPath),/Different upper-mid issue at outro/);
 const b=fullTechnicalFixture([mainConcernItem(spectralPath)],{custom:{[spectralPath]:{strengths:[{...strength,location:"chorus"}]}}});
 assert.equal(reviewAt(b,spectralPath)[0].disposition,"POTENTIAL_DISAGREEMENT");
 assert.equal(b.subMetricsCall1.spectralMatch.score,93);
 assert.equal(withheldParents(b),0);
 assert.match(b.subMetricsCall1.spectralMatch.commentary,/possible disagreement, review advised/);
 // Independently unconfirmed source dependency cannot establish a valid finding.
 const dependent=fullTechnicalFixture([mainConcernItem(spectralPath,{...mainSpectralConcern,sourceNames:["violin"]})]);
 assert.equal(reviewAt(dependent,spectralPath)[0].disposition,"DEPENDENCY_UNCONFIRMED");
 assert.match(describeTechnicalMainConcerns(dependent,spectralPath),/source or lyric dependency unconfirmed/);
 assert.equal(withheldParents(dependent),0);
});
test("main findings validation audits valid emptiness and malformed envelopes atomically",()=>{
 const malformed=[
  [undefined,"MISSING"],["not JSON","JSON"],[{},"TYPE_OR_LENGTH"],[" ".repeat(24001),"TYPE_OR_LENGTH"],
  ["{}","SHAPE"],[JSON.stringify([mainConcernItem(spectralPath),mainConcernItem(spectralPath)]),"ITEM"],
  [JSON.stringify([mainConcernItem(spectralPath),mainConcernItem("fake.metric")]),"ITEM"],
  [JSON.stringify([mainConcernItem(spectralPath),mainConcernItem(pitchPath,{...mainSpectralConcern,severity:"INVALID"})]),"ITEM"]
 ];
 for(const [raw,reason] of malformed){
  const c={mainFindingsJson:raw};initializeCurrentCalibrationAudit(c,true,true);captureTechnicalMainFindings(c);
  assert.equal(c.calibrationAudit.mainFindingsStatus,"MAIN_FINDINGS_INVALID");
  assert.equal(c.calibrationAudit.mainFindingsInvalidReason,reason);
  assert.deepEqual(c.calibrationAudit.mainFindings,{});
  assert.equal(c.mainFindingsJson,undefined);
 }
 const c={mainFindingsJson:"[]"};initializeCurrentCalibrationAudit(c,true,true);captureTechnicalMainFindings(c);
 assert.equal(c.calibrationAudit.mainFindingsStatus,"MAIN_FINDINGS_VALID");
 assert.equal(c.calibrationAudit.mainFindingsInvalidReason,undefined);
 const old={mainFindingsJson:"bad"};initializeCurrentCalibrationAudit(old,true);captureTechnicalMainFindings(old);
 assert.equal(old.calibrationAudit.mainFindingsStatus,undefined);
 assert.equal(old.mainFindingsJson,"bad");
});
test("main concern disclosure survives measured finalization and engineering narrative replacement without changing authority",()=>{
 const baseline=phase1eFixture(),reviewed=phase1eFixture();
 for(const f of [baseline,reviewed]){
  f.c.calibrationAudit.technicalAuthorityVersion=TECHNICAL_AUTHORITY_VERSION;
  f.c.technicalReferenceSelection=selectTechnicalReference(f.c.vibe,null);
 }
 reviewed.c.mainFindingsJson=JSON.stringify([mainConcernItem(spectralPath),mainConcernItem("subMetricsCall1.midrangeSpacing")]);
 reviewed.c.subMetricsCall1.midrangeSpacing=metric();
 captureTechnicalMainFindings(reviewed.c);captureCalibrationCall(reviewed.c,1);
 applyCalibrationReconciledEvidence(reviewed.c);
 assert.equal(reviewAt(reviewed.c,spectralPath)[0].disposition,"UNCONFIRMED");
 for(const f of [baseline,reviewed])assert.equal(finalizeMeasuredScoring(f.c,f.file,f.packet,f.lineage),true);
 const a=baseline.c.measuredScores.metrics.spectralMatch,b=reviewed.c.measuredScores.metrics.spectralMatch;
 assert.equal(b.finalContribution,a.finalContribution);
 assert.equal(b.authority,a.authority);
 assert.equal(b.decisionAssessmentStatus,a.decisionAssessmentStatus);
 assert.equal(b.conflict,a.conflict);
 assert.match(reviewed.c.subMetricsCall1.spectralMatch.commentary,/Unconfirmed main-pass concern/);
 reviewed.c.mixQuality={score:85,frequencyBalance:{},stereoField:"",dominanceIssues:""};
 const findings=buildTechnicalAuthorityFindings(reviewed.c,null);
 applyTechnicalAuthorityNarratives(reviewed.c,findings);
 assert.match(reviewed.c.subMetricsCall1.midrangeSpacing.commentary,/Unconfirmed main-pass concern/);
 summarizeCalibrationParents(reviewed.c);
 assert.match(reviewed.c.calibrationParentSummaries["scores.commercialReadiness"],/Unconfirmed main-pass concern/);
 assert.match(reviewed.c.calibrationParentSummaries["mixQuality.score"],/Unconfirmed main-pass concern/);
});
test("valid user reference is disclosed in both report views, missing or detected selections are not misrepresented",async()=>{
 const c={};initializeCurrentCalibrationAudit(c,true,true);
 const detected={genre:"Rock",subgenre:"Heritage Rock / Mainstream Rock"},country={genre:"Country",subgenre:"Outlaw Country / Classic Country Catalog"};
 c.technicalReferenceSelection=selectTechnicalReference(detected,country);
 assert.match(describeTechnicalReferenceSelection(c),/Reference family selected by user: COUNTRY/);
 c.technicalReferenceSelection=selectTechnicalReference(detected,{genre:"Folk / Singer-Songwriter",subgenre:"Traditional Folk"});
 assert.match(describeTechnicalReferenceSelection(c),/No approved measured scoring corridor/);
 c.technicalReferenceSelection=selectTechnicalReference(detected,null);
 assert.match(describeTechnicalReferenceSelection(c),/Automatic reference family: ROCK/);
 c.calibrationAudit.technicalAuthorityVersion="auralis-technical-authority-v1";
 assert.equal(describeTechnicalReferenceSelection(c),null);
 c.calibrationAudit.technicalAuthorityVersion=TECHNICAL_AUTHORITY_VERSION;
 c.technicalReferenceSelection={...selectTechnicalReference(detected,country),family:"ROCK"};
 assert.equal(describeTechnicalReferenceSelection(c),null);
 for(const file of ["CritiqueDisplay","CritiqueSummary"]){
  assert.match(await readFile(new URL("../src/components/"+file+".tsx",import.meta.url),"utf8"),/\{describeTechnicalReferenceSelection\(critique\)&&<p/);
 }
 const display=await readFile(new URL("../src/components/CritiqueDisplay.tsx",import.meta.url),"utf8");
 assert.match(display,/Main listening findings validation/);
 assert.match(display,/mainFindingsInvalidReason/);
});


// B2: exact compact transcription of the archived XLSX Scoring Provenance
// rows (final/contribution, applicability, status, saved proposal). The original
// provider responses are NOT available; do not synthesize findings or replay them.
import { TECHNICAL_AUTHORITY_V1, usesTechnicalAuthorityV2, getCalibrationProposal, getCalibrationMetricPresentation, scorePresentation, scorePresentationValue, scorePresentationText, technicalMainNarrativeRows } from "../src/lib/scoringCalibration.ts";
import { directTechnicalReferencePair, technicalSpectralObservationRows } from "../src/lib/measuredScoring.ts";
import { computeTechnicalCategoryPresentations } from "../src/lib/sourceVerificationDiagnostics.ts";
const archivedB2Controls={
"Auralis_Modern_Rock_Pristine_Master_320_YSS_Report":{rows:[
["subMetricsCall1.spectralMatch",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall1.dynamicVariety",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall1.paletteCohesion",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall1.aestheticDesign",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall1.spaceAndDensity",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall1.mudPrevention",null,false,"DIAGNOSTIC_ONLY",null],
["subMetricsCall1.sibilanceShaving",null,false,"NOT_APPLICABLE",0],
["subMetricsCall1.lowEndDivision",null,false,"NOT_APPLICABLE",0],
["subMetricsCall1.midrangeSpacing",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall1.stereoWidth",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall2.artisticAnalysis.artisticAlignment",85,true,"SUPPORTED",85],
["subMetricsCall2.artisticAnalysis.atmosphericDepth",85,true,"SUPPORTED",85],
["subMetricsCall2.artisticAnalysis.harmonicIntrigue",85,true,"SUPPORTED",85],
["subMetricsCall2.artisticAnalysis.paletteSynergy",85,true,"SUPPORTED",85],
["subMetricsCall2.melodicHooks.intervalMemory",85,true,"SUPPORTED",85],
["subMetricsCall2.melodicHooks.syllabicPlacement",null,false,"NOT_APPLICABLE",0],
["subMetricsCall2.acousticTension.dynamicModulation",85,true,"SUPPORTED",85],
["subMetricsCall2.acousticTension.climaxTrajectory",85,true,"SUPPORTED",85],
["subMetricsCall2.songwritingDensity.vocalPocketing",null,false,"NOT_APPLICABLE",0],
["subMetricsCall2.songwritingDensity.poeticBrevity",null,false,"NOT_APPLICABLE",0],
["subMetricsCall3.compositionFlowSubs.structuralBuild",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.compositionFlowSubs.melodicTension",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.compositionFlowSubs.hookPlacement",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.compositionFlowSubs.sectionalContrast",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.vocalTrackingSubs.pitchAccuracy",null,false,"NOT_APPLICABLE",0],
["subMetricsCall3.vocalTrackingSubs.dynamicDelivery",null,false,"NOT_APPLICABLE",0],
["subMetricsCall3.vocalTrackingSubs.vocalLayerFit",null,false,"NOT_APPLICABLE",0],
["subMetricsCall3.instrumentalStagingSubs.timelineGridCohesion",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.instrumentalStagingSubs.transientPunch",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.instrumentalStagingSubs.melodicStaging",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.instrumentalStagingSubs.instrumentalWarmth",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.lyricalImpactSubs.meaningClarity",null,false,"NOT_APPLICABLE",0],
["subMetricsCall3.lyricalImpactSubs.clicheAvoidance",null,false,"NOT_APPLICABLE",0],
["subMetricsCall3.musicTheorySubs.chordDynamics",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.musicTheorySubs.harmonicVariety",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.musicTheorySubs.formAndStructure",85,true,"LIMITED_EVIDENCE",85]
],parents:{"scores.overallProduction":[85,"PROVISIONAL"],"scores.commercialReadiness":[85,"PROVISIONAL"],"mixQuality.score":[85,"PROVISIONAL"],"performance.vocalScore":[null,"NOT_APPLICABLE"],"performance.instrumentalScore":[85,"PROVISIONAL"],"arrangement.flowScore":[85,"PROVISIONAL"],"lyricalImpact.score":[null,"NOT_APPLICABLE"],"musicTheory.score":[85,"PROVISIONAL"],"subMetricsCall2.artisticAnalysis":[85,"SUPPORTED"],"subMetricsCall2.melodicHooks":[85,"SUPPORTED"],"subMetricsCall2.acousticTension":[85,"SUPPORTED"],"subMetricsCall2.songwritingDensity":[null,"NOT_APPLICABLE"]},card:[100, 100, 100, 74, 94, 100, 100]},
"Just_Me_and_You_YSS_Report":{rows:[
["subMetricsCall1.spectralMatch",85,true,"LIMITED_EVIDENCE",88],
["subMetricsCall1.dynamicVariety",93,true,"MEASURED",85],
["subMetricsCall1.paletteCohesion",88,true,"SUPPORTED",88],
["subMetricsCall1.aestheticDesign",90,true,"SUPPORTED",90],
["subMetricsCall1.spaceAndDensity",85,true,"SUPPORTED",85],
["subMetricsCall1.mudPrevention",null,false,"DIAGNOSTIC_ONLY",null],
["subMetricsCall1.sibilanceShaving",85,true,"SUPPORTED",85],
["subMetricsCall1.lowEndDivision",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall1.midrangeSpacing",88,true,"SUPPORTED",88],
["subMetricsCall1.stereoWidth",85,true,"SUPPORTED",85],
["subMetricsCall2.artisticAnalysis.artisticAlignment",85,true,"SUPPORTED",85],
["subMetricsCall2.artisticAnalysis.atmosphericDepth",85,true,"SUPPORTED",85],
["subMetricsCall2.artisticAnalysis.harmonicIntrigue",85,true,"SUPPORTED",85],
["subMetricsCall2.artisticAnalysis.paletteSynergy",85,true,"SUPPORTED",85],
["subMetricsCall2.melodicHooks.intervalMemory",85,true,"SUPPORTED",85],
["subMetricsCall2.melodicHooks.syllabicPlacement",85,true,"SUPPORTED",85],
["subMetricsCall2.acousticTension.dynamicModulation",85,true,"SUPPORTED",85],
["subMetricsCall2.acousticTension.climaxTrajectory",85,true,"SUPPORTED",85],
["subMetricsCall2.songwritingDensity.vocalPocketing",85,true,"SUPPORTED",85],
["subMetricsCall2.songwritingDensity.poeticBrevity",85,true,"SUPPORTED",85],
["subMetricsCall3.compositionFlowSubs.structuralBuild",90,true,"LIMITED_EVIDENCE",90],
["subMetricsCall3.compositionFlowSubs.melodicTension",90,true,"LIMITED_EVIDENCE",90],
["subMetricsCall3.compositionFlowSubs.hookPlacement",88,true,"LIMITED_EVIDENCE",88],
["subMetricsCall3.compositionFlowSubs.sectionalContrast",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.vocalTrackingSubs.pitchAccuracy",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.vocalTrackingSubs.dynamicDelivery",88,true,"LIMITED_EVIDENCE",88],
["subMetricsCall3.vocalTrackingSubs.vocalLayerFit",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.instrumentalStagingSubs.timelineGridCohesion",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.instrumentalStagingSubs.transientPunch",93,true,"MEASURED",85],
["subMetricsCall3.instrumentalStagingSubs.melodicStaging",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.instrumentalStagingSubs.instrumentalWarmth",88,true,"LIMITED_EVIDENCE",88],
["subMetricsCall3.lyricalImpactSubs.meaningClarity",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.lyricalImpactSubs.clicheAvoidance",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.musicTheorySubs.chordDynamics",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.musicTheorySubs.harmonicVariety",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.musicTheorySubs.formAndStructure",90,true,"LIMITED_EVIDENCE",90]
],parents:{"scores.overallProduction":[88,"SUPPORTED"],"scores.commercialReadiness":[88,"PROVISIONAL"],"mixQuality.score":[86,"PROVISIONAL"],"performance.vocalScore":[86,"PROVISIONAL"],"performance.instrumentalScore":[88,"PROVISIONAL"],"arrangement.flowScore":[88,"PROVISIONAL"],"lyricalImpact.score":[85,"PROVISIONAL"],"musicTheory.score":[87,"PROVISIONAL"],"subMetricsCall2.artisticAnalysis":[85,"SUPPORTED"],"subMetricsCall2.melodicHooks":[85,"SUPPORTED"],"subMetricsCall2.acousticTension":[85,"SUPPORTED"],"subMetricsCall2.songwritingDensity":[85,"SUPPORTED"]},card:[100, 100, 68, 100, 90, 100, 100]},
"Two_Lonely_Dogs_MASTER7_YSS_Report (1)":{rows:[
["subMetricsCall1.spectralMatch",85,true,"SUPPORTED",85],
["subMetricsCall1.dynamicVariety",85,true,"SUPPORTED",85],
["subMetricsCall1.paletteCohesion",85,true,"SUPPORTED",85],
["subMetricsCall1.aestheticDesign",85,true,"SUPPORTED",85],
["subMetricsCall1.spaceAndDensity",85,true,"SUPPORTED",85],
["subMetricsCall1.mudPrevention",null,false,"DIAGNOSTIC_ONLY",null],
["subMetricsCall1.sibilanceShaving",85,true,"SUPPORTED",85],
["subMetricsCall1.lowEndDivision",null,false,"NOT_APPLICABLE",0],
["subMetricsCall1.midrangeSpacing",85,true,"SUPPORTED",85],
["subMetricsCall1.stereoWidth",85,true,"SUPPORTED",85],
["subMetricsCall2.artisticAnalysis.artisticAlignment",85,true,"SUPPORTED",85],
["subMetricsCall2.artisticAnalysis.atmosphericDepth",85,true,"SUPPORTED",85],
["subMetricsCall2.artisticAnalysis.harmonicIntrigue",85,true,"SUPPORTED",85],
["subMetricsCall2.artisticAnalysis.paletteSynergy",85,true,"SUPPORTED",85],
["subMetricsCall2.melodicHooks.intervalMemory",85,true,"SUPPORTED",85],
["subMetricsCall2.melodicHooks.syllabicPlacement",85,true,"SUPPORTED",85],
["subMetricsCall2.acousticTension.dynamicModulation",85,true,"SUPPORTED",85],
["subMetricsCall2.acousticTension.climaxTrajectory",85,true,"SUPPORTED",85],
["subMetricsCall2.songwritingDensity.vocalPocketing",85,true,"SUPPORTED",85],
["subMetricsCall2.songwritingDensity.poeticBrevity",85,true,"SUPPORTED",85],
["subMetricsCall3.compositionFlowSubs.structuralBuild",85,true,"SUPPORTED",85],
["subMetricsCall3.compositionFlowSubs.melodicTension",85,true,"SUPPORTED",85],
["subMetricsCall3.compositionFlowSubs.hookPlacement",null,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.compositionFlowSubs.sectionalContrast",79,true,"SUPPORTED",79],
["subMetricsCall3.vocalTrackingSubs.pitchAccuracy",85,true,"SUPPORTED",85],
["subMetricsCall3.vocalTrackingSubs.dynamicDelivery",85,true,"SUPPORTED",85],
["subMetricsCall3.vocalTrackingSubs.vocalLayerFit",null,false,"NOT_APPLICABLE",0],
["subMetricsCall3.instrumentalStagingSubs.timelineGridCohesion",85,true,"SUPPORTED",85],
["subMetricsCall3.instrumentalStagingSubs.transientPunch",85,true,"SUPPORTED",85],
["subMetricsCall3.instrumentalStagingSubs.melodicStaging",85,true,"SUPPORTED",85],
["subMetricsCall3.instrumentalStagingSubs.instrumentalWarmth",85,true,"SUPPORTED",85],
["subMetricsCall3.lyricalImpactSubs.meaningClarity",85,true,"SUPPORTED",85],
["subMetricsCall3.lyricalImpactSubs.clicheAvoidance",null,true,"LIMITED_EVIDENCE",79],
["subMetricsCall3.musicTheorySubs.chordDynamics",85,true,"SUPPORTED",85],
["subMetricsCall3.musicTheorySubs.harmonicVariety",79,true,"SUPPORTED",79],
["subMetricsCall3.musicTheorySubs.formAndStructure",85,true,"SUPPORTED",85]
],parents:{"scores.overallProduction":[85,"SUPPORTED"],"scores.commercialReadiness":[null,"PROVISIONAL"],"mixQuality.score":[85,"SUPPORTED"],"performance.vocalScore":[85,"SUPPORTED"],"performance.instrumentalScore":[85,"SUPPORTED"],"arrangement.flowScore":[null,"PROVISIONAL"],"lyricalImpact.score":[null,"PROVISIONAL"],"musicTheory.score":[83,"SUPPORTED"],"subMetricsCall2.artisticAnalysis":[85,"SUPPORTED"],"subMetricsCall2.melodicHooks":[85,"SUPPORTED"],"subMetricsCall2.acousticTension":[85,"SUPPORTED"],"subMetricsCall2.songwritingDensity":[85,"SUPPORTED"]},card:[100, 100, 100, 100, 90, 100, 88]},
"Two_Lonely_Dogs_MASTER7_YSS_Report":{rows:[
["subMetricsCall1.spectralMatch",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall1.dynamicVariety",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall1.paletteCohesion",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall1.aestheticDesign",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall1.spaceAndDensity",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall1.mudPrevention",null,false,"DIAGNOSTIC_ONLY",null],
["subMetricsCall1.sibilanceShaving",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall1.lowEndDivision",null,false,"NOT_APPLICABLE",0],
["subMetricsCall1.midrangeSpacing",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall1.stereoWidth",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall2.artisticAnalysis.artisticAlignment",85,true,"SUPPORTED",85],
["subMetricsCall2.artisticAnalysis.atmosphericDepth",85,true,"SUPPORTED",85],
["subMetricsCall2.artisticAnalysis.harmonicIntrigue",85,true,"SUPPORTED",85],
["subMetricsCall2.artisticAnalysis.paletteSynergy",85,true,"SUPPORTED",85],
["subMetricsCall2.melodicHooks.intervalMemory",85,true,"SUPPORTED",85],
["subMetricsCall2.melodicHooks.syllabicPlacement",85,true,"SUPPORTED",85],
["subMetricsCall2.acousticTension.dynamicModulation",85,true,"SUPPORTED",85],
["subMetricsCall2.acousticTension.climaxTrajectory",85,true,"SUPPORTED",85],
["subMetricsCall2.songwritingDensity.vocalPocketing",85,true,"SUPPORTED",85],
["subMetricsCall2.songwritingDensity.poeticBrevity",85,true,"SUPPORTED",85],
["subMetricsCall3.compositionFlowSubs.structuralBuild",85,true,"SUPPORTED",85],
["subMetricsCall3.compositionFlowSubs.melodicTension",85,true,"SUPPORTED",85],
["subMetricsCall3.compositionFlowSubs.hookPlacement",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.compositionFlowSubs.sectionalContrast",85,true,"SUPPORTED",85],
["subMetricsCall3.vocalTrackingSubs.pitchAccuracy",85,true,"SUPPORTED",85],
["subMetricsCall3.vocalTrackingSubs.dynamicDelivery",85,true,"SUPPORTED",85],
["subMetricsCall3.vocalTrackingSubs.vocalLayerFit",85,true,"SUPPORTED",85],
["subMetricsCall3.instrumentalStagingSubs.timelineGridCohesion",85,true,"SUPPORTED",85],
["subMetricsCall3.instrumentalStagingSubs.transientPunch",85,true,"SUPPORTED",85],
["subMetricsCall3.instrumentalStagingSubs.melodicStaging",85,true,"SUPPORTED",85],
["subMetricsCall3.instrumentalStagingSubs.instrumentalWarmth",85,true,"SUPPORTED",85],
["subMetricsCall3.lyricalImpactSubs.meaningClarity",85,true,"LIMITED_EVIDENCE",85],
["subMetricsCall3.lyricalImpactSubs.clicheAvoidance",85,true,"SUPPORTED",85],
["subMetricsCall3.musicTheorySubs.chordDynamics",85,true,"SUPPORTED",85],
["subMetricsCall3.musicTheorySubs.harmonicVariety",85,true,"SUPPORTED",85],
["subMetricsCall3.musicTheorySubs.formAndStructure",85,true,"SUPPORTED",85]
],parents:{"scores.overallProduction":[85,"PROVISIONAL"],"scores.commercialReadiness":[85,"PROVISIONAL"],"mixQuality.score":[85,"PROVISIONAL"],"performance.vocalScore":[85,"SUPPORTED"],"performance.instrumentalScore":[85,"SUPPORTED"],"arrangement.flowScore":[85,"PROVISIONAL"],"lyricalImpact.score":[85,"PROVISIONAL"],"musicTheory.score":[85,"SUPPORTED"],"subMetricsCall2.artisticAnalysis":[85,"SUPPORTED"],"subMetricsCall2.melodicHooks":[85,"SUPPORTED"],"subMetricsCall2.acousticTension":[85,"SUPPORTED"],"subMetricsCall2.songwritingDensity":[85,"SUPPORTED"]},card:[100, 100, 100, 100, 90, 100, 88]},
};
function archivedB2Report(name,version){
 const record=archivedB2Controls[name],c={calibrationAudit:{version:"measured-scoring-v2",metrics:{},hypotheticalCaps:{}}};
 if(version)c.calibrationAudit.technicalAuthorityVersion=version;
 for(const [path,score,applicable,status,proposal] of record.rows){
  const keys=path.split(".");let node=c;
  for(const k of keys.slice(0,-1))node=node[k]??={};
  node[keys.at(-1)]={score,applicable,calibrationAssessmentStatus:status,calibrationProposedScore:proposal};
  c.calibrationAudit.metrics[path]={originalApplicable:applicable,assessmentStatus:status,proposedScore:proposal};
 }
 return c;
}
test("all four archived controls retain saved parent scores and availability without reconstructed provider evidence",()=>{
 for(const [name,record] of Object.entries(archivedB2Controls)){
  const c=archivedB2Report(name,name.includes("(1)")?TECHNICAL_AUTHORITY_V1:null);
  const frozen=JSON.stringify(c),parents=getCalibrationParentResults(c);
  for(const [path,[score,status]] of Object.entries(record.parents)){
   assert.equal(parents[path].score,score,name+" "+path);
   assert.equal(parents[path].status,status,name+" "+path);
  }
  assert.equal(JSON.stringify(c),frozen);
 }
});
test("archived Two Lonely Dogs B2: 9 of 12 confirmed, 84/84/82 estimates, and separate 88/85/84 headline proposals",()=>{
 const name="Two_Lonely_Dogs_MASTER7_YSS_Report (1)",record=archivedB2Controls[name];
 const c=archivedB2Report(name,TECHNICAL_AUTHORITY_V1),frozen=JSON.stringify(c);
 const parents=getCalibrationParentResults(c);
 assert.equal(Object.values(parents).filter(p=>p.score!==null).length,9);
 for(const [path,share,estimate] of [["scores.commercialReadiness",60,84],["arrangement.flowScore",25,84],["lyricalImpact.score",50,82]]){
  assert.equal(parents[path].score,null);assert.equal(parents[path].uncertainWeight,share);
  assert.equal(getCalibrationProposal(c,path),estimate);
  assert.equal(scorePresentationText(getCalibrationMetricPresentation(c,path)),estimate+" (provisional)");
 }
 const official={streamingReadiness:null,estimatedSkipRate:null,estimatedCompletionRate:null,sonicSoundprint:85,compositionalDepth:null};
 const views=computeTechnicalCategoryPresentations(c,official,null,(copy)=>{
  assert.equal(copy.scores.commercialReadiness,84);assert.equal(copy.lyricalImpact.score,82);
  return record.card.map(matchPercent=>({matchPercent}));
 },null);
 assert.equal(views.streamingReadiness.score,null);assert.equal(views.streamingReadiness.estimate,88);
 assert.equal(views.structuralEngagement.estimate,85);assert.equal(views.commercialImpact.estimate,84);
 assert.equal(views.sonicSoundprint.score,85);assert.equal(views.compositionalDepth.score,83);
 assert.equal(scorePresentationText(views.streamingReadiness),"88 (provisional)");
 assert.equal(views.estimatedSkipRate.estimate+views.estimatedCompletionRate.estimate,100);
 assert.equal(JSON.stringify(c),frozen);
 // The same saved statuses replay through the replacement policy without invented evidence.
 c.calibrationAudit.technicalAuthorityVersion=TECHNICAL_AUTHORITY_VERSION;
 assert.equal(Object.values(getCalibrationParentResults(c)).filter(p=>p.score!==null).length,9);
 assert.equal(getCalibrationProposal(c,"scores.commercialReadiness"),84);
});
test("score presentation distinguishes true zero, unavailable, N/A, and explicitly provisional estimate",()=>{
 assert.equal(scorePresentationText(scorePresentation(0)),0);
 assert.equal(scorePresentationValue(scorePresentation(null)),null);
 assert.equal(scorePresentationText(scorePresentation(null,85)),"85 (provisional)");
 assert.equal(scorePresentationText(scorePresentation(null,85,"NOT_APPLICABLE")),"N/A");
 for(const invalid of [NaN,Infinity,-1,101,"85"])assert.equal(scorePresentationValue(scorePresentation(null,invalid)),null);
});
test("B2 proposals fail closed on failed calls, mismatched provenance and unresolved conflicts",()=>{
 const name="Two_Lonely_Dogs_MASTER7_YSS_Report (1)";
 const path="subMetricsCall3.compositionFlowSubs.hookPlacement";
 const make=()=>archivedB2Report(name,TECHNICAL_AUTHORITY_VERSION);
 const c=make();c.subMetricsCall3Failed=true;
 assert.equal(getCalibrationProposal(c,path),null);assert.equal(getCalibrationProposal(c,"scores.commercialReadiness"),null);
 const d=make();d.calibrationAudit.metrics[path].proposedScore=93;
 assert.equal(getCalibrationProposal(d,path),null);assert.equal(getCalibrationParentResults(d)["scores.commercialReadiness"].provisionalDetailEstimate,null);
 const e=make();e.subMetricsCall3.compositionFlowSubs.hookPlacement.technicalListeningConflict=true;
 assert.equal(getCalibrationProposal(e,path),null);assert.equal(getCalibrationProposal(e,"arrangement.flowScore"),null);
 assert.equal(getCalibrationParentResults(e)["arrangement.flowScore"].score,null);
 assert.equal(getCalibrationParentResults(e)["arrangement.flowScore"].provisionalDetailEstimate,null);
});
test("B2 v2 located event evidence and positive 85-level evidence; v1 evidence treatment remains literal",()=>{
 const path="subMetricsCall3.compositionFlowSubs.hookPlacement";
 const broad={...strength,location:"entire track"};
 assert.equal(evaluateListeningCalibration(metric(85,{strengths:[broad]}),()=>true,path).status,"LIMITED_EVIDENCE");
 assert.equal(evaluateListeningCalibration(metric(85,{strengths:[broad]})).status,"SUPPORTED");
 assert.equal(evaluateListeningCalibration(metric(85,{strengths:[strength]}),()=>true,path).status,"SUPPORTED");
 assert.equal(evaluateListeningCalibration(metric(85,{strengths:[],weaknesses:[weakness]}),()=>true,path).status,"LIMITED_EVIDENCE");
 const c={};initializeCurrentCalibrationAudit(c,true,true);assert.equal(c.calibrationAudit.technicalAuthorityVersion,"auralis-technical-authority-v2");
 c.calibrationAudit.technicalAuthorityVersion=TECHNICAL_AUTHORITY_V1;assert.equal(usesTechnicalAuthority(c),true);assert.equal(usesTechnicalAuthorityV2(c),false);
 c.calibrationAudit.technicalAuthorityVersion="auralis-technical-authority-v99";assert.equal(usesTechnicalAuthority(c),false);
});
test("B2 M1 rejects equivalent whole-track locations only for v2 event strengths",()=>{
 const episodic="subMetricsCall3.compositionFlowSubs.hookPlacement";
 const sustained="subMetricsCall1.spectralMatch";
 for(const location of [
  "entire track","the entire song","the whole recording","across the entire track",
  "over the whole song","throughout the entire recording","throughout the track",
  "throughout","across all sections","over the track","song-wide","track-wide",
  "  Across   THE entire song.  "
 ]){
  const m=metric(85,{strengths:[{...strength,location}]});
  const v2=evaluateListeningCalibration(m,()=>true,episodic);
  assert.equal(v2.status,"LIMITED_EVIDENCE",location);
  assert.equal(v2.funnel.strengths.counts.LOCATION,1,location);
  assert.equal(v2.proposedScore,85,location);
  assert.equal(evaluateListeningCalibration(m).status,"SUPPORTED",location+" v1");
  assert.equal(evaluateListeningCalibration(m,()=>true,sustained).status,"SUPPORTED",location+" sustained");
 }
 for(const location of [
  "throughout the second chorus","across the entire first verse","over the last 16 bars",
  "the whole bridge","00:42–00:58","across the whole song, especially the final chorus"
 ]){
  const result=evaluateListeningCalibration(metric(85,{strengths:[{...strength,location}]}),()=>true,episodic);
  assert.equal(result.status,"SUPPORTED",location);
  assert.equal(result.funnel.strengths.counts.LOCATION,0,location);
 }
});
test("original technical listening prose remains visible with empty structured findings, not promoted to fact",()=>{
 const c={mixQuality:{score:85,dominanceIssues:"Boxy low mids and masking in the chorus."},mainFindingsJson:"[]"};
 initializeCurrentCalibrationAudit(c,true,true);captureTechnicalMainFindings(c);
 c.mixQuality.dominanceIssues="Measured spectrum facts only";
 assert.equal(c.calibrationAudit.mainFindingsStatus,"MAIN_FINDINGS_VALID");
 assert.match(technicalMainNarrativeRows(c).find(x=>x.path==="mixQuality.score").commentary,/Boxy low mids/);
 assert.deepEqual(c.calibrationAudit.mainFindings,{});
});
test("explicit direct-upload routing and localized diagnostic comparisons do not silently substitute genre or score",()=>{
 const country=directTechnicalReferencePair("COUNTRY"),rock=directTechnicalReferencePair("ROCK");
 assert.equal(directTechnicalReferencePair("AUTO"),null);assert.equal(directTechnicalReferencePair("country"),null);
 const folk={genre:"Folk / Singer-Songwriter",subgenre:"Traditional Folk"};
 assert.equal(selectTechnicalReference(folk,country).family,"COUNTRY");
 assert.deepEqual(selectTechnicalReference(folk,country).detected,folk);
 assert.equal(selectTechnicalReference(folk,rock).family,"ROCK");
 assert.equal(selectTechnicalReference(folk,null).family,"FOLK_ACOUSTIC");
 const f=phase1eFixture();f.c.calibrationAudit.technicalAuthorityVersion=TECHNICAL_AUTHORITY_VERSION;
 f.c.technicalReferenceSelection=selectTechnicalReference(f.c.vibe,null);
 assert.equal(finalizeMeasuredScoring(f.c,f.file,f.packet,f.lineage),true);
 f.c.technicalAuthorityFindings=buildTechnicalAuthorityFindings(f.c,"Localized prominence, not a defect.");
 const before=JSON.stringify(f.c.measuredScores);
 assert.ok(technicalSpectralObservationRows(f.c).some(r=>r.includes("vs median")));
 assert.ok(technicalSpectralObservationRows(f.c).some(r=>r.includes("Localized prominence")));
 assert.equal(JSON.stringify(f.c.measuredScores),before);
 f.c.technicalAuthorityFindings.identity="UNAVAILABLE";assert.deepEqual(technicalSpectralObservationRows(f.c),[]);
});

test("B2 confirmed streaming trace excludes missing scorecard inputs, but separately validated proposal uses the same formula",()=>{
 const c=archivedB2Report("Two_Lonely_Dogs_MASTER7_YSS_Report (1)",TECHNICAL_AUTHORITY_VERSION);
 const card=[100,100,100,100,90,100,88].map(matchPercent=>({matchPercent}));
 const orig=computeStreamingReadinessTrace(c,card,null);
 assert.equal(orig.final,null);assert.equal(orig.scorecardAvailable,false);
 const projected=computeTechnicalCategoryPresentations(c,{streamingReadiness:null,estimatedSkipRate:null,estimatedCompletionRate:null,sonicSoundprint:85,compositionalDepth:null},null,()=>card,null);
 assert.equal(projected.streamingReadiness.estimate,88);
 c.subMetricsCall3.lyricalImpactSubs.clicheAvoidance.technicalListeningConflict=true;
 const missing=computeTechnicalCategoryPresentations(c,{streamingReadiness:null,estimatedSkipRate:null,estimatedCompletionRate:null,sonicSoundprint:85,compositionalDepth:null},null,()=>card,null);
 assert.equal(missing.streamingReadiness.estimate,null);
 assert.equal(missing.streamingReadiness.status,"UNAVAILABLE");
});

// The latest retry workbook (no space before "(1)") contains 34 scored
// proposals, all 85, and 16 Call 3 confidence rejections. No raw confidence
// enum or original provider audio is recoverable; do not reconstruct it.
import { completeMeasuredReport, applyReportGenreSelection, completeLockerUrlReport } from "../src/lib/measuredScoring.ts";
import { computeTechnicalStreamingView, computeEchoNestScorecard, getStreamingReadinessLineageRows } from "../src/lib/sourceVerificationDiagnostics.ts";
import { getSubgenreProfile } from "../src/data/musicData.ts";
import { TECHNICAL_CALL3_EVIDENCE_PROMPT } from "../src/lib/scoringCalibration.ts";

function retryB2Fixture(){
 const c=archivedB2Report("Two_Lonely_Dogs_MASTER7_YSS_Report (1)",TECHNICAL_AUTHORITY_VERSION);
 c.vibe={genre:"Country",subgenre:"Outlaw Country / Classic Country Catalog"};
 c.scores={overallProduction:85,commercialReadiness:null};
 c.performance={vocalApplicable:true,vocalScore:null,instrumentalScore:null};
 c.arrangement={flowScore:null};c.lyricalImpact={score:null,applicable:true};c.musicTheory={score:null};
 c.mixQuality={score:85,frequencyBalance:{midrange:"Original listening midrange"},stereoField:"Original listening stereo",dominanceIssues:"Original listening concern"};
 c.liveMetrics={calculatedStereoCorrelation:.71};
 Object.assign(c.subMetricsCall2,{acousticness:{score:90},moodValence:{score:45},speechiness:{score:15}});
 for(const [path,row] of Object.entries(c.calibrationAudit.metrics)){
  const node=path.split(".").reduce((o,k)=>o[k],c);
  const call=Number(path.match(/^subMetricsCall([123])/)[1]);
  Object.assign(row,{path,call,mappedScore:row.originalApplicable?85:null,originalTier:row.originalApplicable?"PROFESSIONAL":null,originalCommentary:"",stages:[]});
  // Unlike the earlier B2 archive, the retry marked Vocal Layer Fit applicable.
  if(path.endsWith(".vocalLayerFit")){node.applicable=row.originalApplicable=true;row.mappedScore=85;row.originalTier="PROFESSIONAL";}
  if(path.endsWith(".mudPrevention")||!row.originalApplicable)continue;
  node.score=call===3?null:85;
  node.calibrationAssessmentStatus=row.assessmentStatus=call===3?"LIMITED_EVIDENCE":"SUPPORTED";
  node.calibrationProposedScore=row.proposedScore=85;
 }
 const b=[1.1626904315828859,45.81571566115239,17.22165180245199,20.553413502453342,13.341974973032974,1.6396321823527114,.26492144697370107];
 const m={version:"auralis-narrative-v1",sampleRate:48000,sampleCount:9310040,channelCount:2,bandPowerSharePct:b,lowToUpperDb:10*Math.log10(b[1]/b.slice(3).reduce((a,v)=>a+v,0)),integratedLufs:-12.156630984309443,loudnessRangeLu:5.892930699699058,crestFactorDb:15.688830792285646,samplePeakDbfs:-.012108573095953824,peakTimeSec:null,peakLufs:null,openingRiseLu:null};
 c.auralisNarrativeMeasurements=m;
 // Synthetic identity envelope around archived numeric inputs; not the
 // original MP3, digest, PCM, provider response or an additional analysis.
 const file={name:"synthetic-binding.mp3",size:Math.round(319730.30749599356*m.sampleCount/m.sampleRate/8)};
 const packet={encodedSha256:"b".repeat(64),measurements:m};
 const lineage={status:"VERIFIED",pcmIdentityStatus:"VERIFIED",encodedSha256Status:"CAPTURED_PRIVATE",sourceFormat:"UNVERIFIED",decodedSampleRate:m.sampleRate,workerSampleRate:m.sampleRate,decodedSamples:m.sampleCount,workerSamples:m.sampleCount,decodedChannels:m.channelCount,workerChannels:m.channelCount};
 c.technicalReferenceSelection=selectTechnicalReference(c.vibe,directTechnicalReferencePair("COUNTRY"));
 c.measuredScoringCandidate=buildMeasuredCandidate(c.technicalReferenceSelection.selected,m,file.size,true,44100,"measured-scoring-v2");
 return {c,file,packet,lineage};
}

test("B2 retry: actual production finalization restores bound facts, parents and provenance without promoting 15 unsupported tiers",()=>{
 const f=retryB2Fixture(),c=f.c;
 const rawBefore=structuredClone(c.mixQuality);
 let localCalls=0;
 assert.equal(completeMeasuredReport(c,f.file,f.packet,f.lineage,geometry=>{
  localCalls++;assert.equal(geometry.sampleCount,9310040);
  // A synthetic diagnostic string, not a reconstructed archive spectrum.
  return "Synthetic local prominence; no audible defect established.";
 }),true);
 assert.equal(localCalls,1);
 assert.equal(c.calibrationAudit.technicalFinalization,"COMPLETE_R1");
 assert.equal(c.measuredScores.identity,"BROWSER_PCM_AND_SERVER_ENCODED_BINDING");
 assert.deepEqual(Object.values(c.measuredScores.metrics).map(x=>x.finalContribution),[88,93,93]);
 assert.equal(c.technicalAuthorityFindings.source,"BOUND_WORKER_MEASUREMENTS");
 assert.equal(c.technicalAuthorityFindings.localizedDepartures.length,7);
 assert.equal(c.technicalAuthorityFindings.alternativeComparisons[0].family,"ROCK");
 assert.equal(c.technicalAuthorityFindings.alternativeComparisons[0].scoringImpact,"NONE");
 assert.equal(c.technicalAuthorityFindings.listeningContext.stereoField,rawBefore.stereoField);
 assert.match(c.mixQuality.frequencyBalance.midrange,/Masking and audible harshness require listening/);
 assert.match(c.mixQuality.dominanceIssues,/Synthetic local prominence/);
 assert.match(c.calibrationParentSummaries["mixQuality.score"],/Auralis:/);
 assert.match(c.calibrationParentSummaries["scores.commercialReadiness"],/Detailed proposal 87/);
 assert.equal(c.calibrationAudit.parentResults["scores.commercialReadiness"].uncertainWeight,70);
 assert.equal(c.calibrationAudit.parentResults["performance.instrumentalScore"].uncertainWeight,75);
 assert.equal(Object.values(c.calibrationAudit.parentResults).filter(p=>p.score!==null).length,6);
 assert.equal(c.scores.commercialReadiness,null);assert.equal(c.performance.instrumentalScore,null);
 assert.equal(getMeasuredCompositeShares(c)["scores.commercialReadiness"],30);
 assert.equal(getMeasuredCompositeShares(c)["performance.instrumentalScore"],25);
 assert.deepEqual(getMeasuredParentChanges(c)["scores.commercialReadiness"],{listening:null,final:null,delta:null});
 const distribution=Object.values(c.calibrationAudit.metrics).filter(r=>r.originalApplicable);
 assert.equal(distribution.length,34);assert.equal(distribution.filter(r=>r.assessmentStatus==="LIMITED_EVIDENCE").length,15);
 assert.equal(distribution.filter(r=>["SUPPORTED","MEASURED"].includes(r.assessmentStatus)).length,19);
 const before=JSON.stringify(c);
 assert.equal(completeMeasuredReport(c,f.file,f.packet,f.lineage,()=>{throw Error("historical replay");}),false);
 assert.equal(JSON.stringify(c),before);
});

test("B2 explicit reference affects measured family only; actual finalization preserves detected vibe and artistic streaming profile",()=>{
 const f=retryB2Fixture();const c=f.c;
 const detected={genre:"Folk / Singer-Songwriter",subgenre:"Traditional Folk",commercialViability:"Original artistic narrative"};
 c.vibe=detected;c.technicalReferenceSelection=selectTechnicalReference(detected,directTechnicalReferencePair("COUNTRY"));
 const routed=applyReportGenreSelection(c,null);
 assert.equal(routed,c);
 const before=JSON.stringify(detected);
 assert.equal(completeMeasuredReport(routed,f.file,f.packet,f.lineage),true);
 assert.equal(JSON.stringify(c.vibe),before);
 assert.equal(c.measuredScores.family,"COUNTRY");
 assert.equal(c.technicalReferenceSelection.detected.genre,detected.genre);
 const view=computeTechnicalStreamingView(c,computeEchoNestScorecard,null,true);
 assert.equal(view.status,"PROVISIONAL");
 assert.equal(view.copy.vibe.genre,detected.genre);
 const folk=getSubgenreProfile(detected.genre,detected.subgenre);
 assert.equal(view.rows[0].min,Math.round(folk.danceMin*100));
 const legacy={vibe:detected};
 assert.equal(applyReportGenreSelection(legacy,directTechnicalReferencePair("COUNTRY")).vibe.genre,"Country");
});

test("B2 actual finalizer rejects corrupt binding, and never asks for local spectrum or creates bound facts",()=>{
 const f=retryB2Fixture();f.lineage.decodedSamples++;
 assert.equal(completeMeasuredReport(f.c,f.file,f.packet,f.lineage,()=>{throw Error("unbound profile must not be consulted");}),true);
 assert.equal(f.c.measuredScores.identity,"UNAVAILABLE");
 assert.equal(f.c.technicalAuthorityFindings.source,"UNAVAILABLE");
 assert.deepEqual(f.c.technicalAuthorityFindings.localizedDepartures,[]);
 assert.deepEqual(f.c.technicalAuthorityFindings.alternativeComparisons,[]);
 assert.equal(f.c.measuredScores.metrics.transientPunch.finalContribution,null);
 assert.equal(f.c.performance.instrumentalScore,null);
});

test("B2 retry actual report lane replays the archived Country scorecard and Excel lineage exactly, withholding confirmed readiness",()=>{
 const f=retryB2Fixture();completeMeasuredReport(f.c,f.file,f.packet,f.lineage);
 const c=f.c,before=JSON.stringify(c),ceiling=null;
 const confirmed=computeTechnicalStreamingView(c,computeEchoNestScorecard,ceiling,false);
 assert.equal(confirmed.status,"UNAVAILABLE");assert.equal(confirmed.trace.final,null);
 const report=computeTechnicalStreamingView(c,computeEchoNestScorecard,ceiling,true);
 assert.equal(report.status,"PROVISIONAL");
 assert.deepEqual(report.rows.map(r=>r.value),[64,65,90,45,15,2,29]);
 assert.deepEqual(report.rows.map(r=>r.matchPercent),[100,100,54,83,90,100,85]);
 assert.equal(report.trace.final,87);assert.equal(report.trace.skip,13);assert.equal(report.trace.completion,87);
 const official={streamingReadiness:null,estimatedSkipRate:null,estimatedCompletionRate:null,sonicSoundprint:null,compositionalDepth:null};
 const views=computeTechnicalCategoryPresentations(c,official,null,computeEchoNestScorecard,ceiling);
 assert.equal(views.streamingReadiness.score,null);assert.equal(views.streamingReadiness.estimate,87);
 assert.equal(views.sonicSoundprint.estimate,85);assert.equal(views.structuralEngagement.estimate,85);assert.equal(views.commercialImpact.estimate,87);
 const profile=getSubgenreProfile(c.vibe.genre,c.vibe.subgenre);
 const diagnostics=getStreamingReadinessLineageRows(c,profile,report.rows,{streamingReadiness:views.streamingReadiness.estimate},ceiling,report);
 const get=(section,field)=>diagnostics.find(row=>row.section===section&&row.field===field)?.value;
 assert.equal(get("Streaming Readiness Lineage","Report lane"),"PROVISIONAL");
 assert.equal(get("Streaming Profile: Danceability","Final feature value from existing scorecard"),"64");
 assert.equal(get("Streaming Readiness Lineage","Diagnostic arithmetic parity"),"MATCH");
 assert.equal(get("Streaming Readiness Lineage","Original input Engagement Power"),"NOT_CAPTURED");
 assert.equal(get("Streaming Readiness Lineage","Effective input Engagement Power (report lane)"),"87");
 assert.equal(JSON.stringify(c),before);
});

test("B2 runtime report lane fail-closed: malformed descriptors, failed detail, conflicts, missing input and manual zero",()=>{
 const make=()=>{const f=retryB2Fixture();completeMeasuredReport(f.c,f.file,f.packet,f.lineage);return f.c;};
 for(const corrupt of [
  c=>{c.subMetricsCall3Failed=true;},
  c=>{c.subMetricsCall3.compositionFlowSubs.hookPlacement.technicalListeningConflict=true;},
  c=>{c.subMetricsCall3.compositionFlowSubs.hookPlacement.calibrationProposedScore=null;},
  c=>{c.subMetricsCall2.acousticness.score=Infinity;},
  c=>{c.spotifyOverrides={danceability:200};},
 ]){
  const c=make();corrupt(c);
  const report=computeTechnicalStreamingView(c,computeEchoNestScorecard,null,true);
  assert.equal(report.status,"UNAVAILABLE");assert.deepEqual(report.rows,[]);
  const diagnostic=getStreamingReadinessLineageRows(c,getSubgenreProfile(c.vibe.genre,c.vibe.subgenre),[],{streamingReadiness:null},null,report);
  assert.equal(diagnostic.find(x=>x.field==="Diagnostic arithmetic parity").value,"WITHHELD");
  assert.ok(!diagnostic.some(x=>x.section.startsWith("Streaming Profile:")));
 }
 const c=make();c.spotifyOverrides={danceability:0};
 const report=computeTechnicalStreamingView(c,computeEchoNestScorecard,null,true);
 assert.equal(report.rows[0].value,0);
 const rows=getStreamingReadinessLineageRows(c,getSubgenreProfile(c.vibe.genre,c.vibe.subgenre),report.rows,{streamingReadiness:report.trace.final},null,report);
 assert.equal(rows.find(x=>x.section==="Streaming Profile: Danceability"&&x.field==="Selected source branch (current export)").value,"MANUAL_OVERRIDE");
});

test("B2 targeted Call 3 confidence is honest, audit records pre-gate labels, and no promotion or provider request is added",async()=>{
 const path="subMetricsCall3.compositionFlowSubs.hookPlacement";
 const result=evaluateListeningCalibration(metric(85,{strengths:[
  {...strength,confidence:"CLEAR"},{...strength,confidence:"PROBABLE"},{...strength,confidence:"UNCERTAIN"},{...strength,confidence:"UNKNOWN"},null
 ]}),()=>true,path);
 assert.deepEqual(result.funnel.strengths.confidenceCounts,{CLEAR:1,PROBABLE:1,UNCERTAIN:1,INVALID_OR_MISSING:2});
 assert.equal(result.funnel.strengths.counts.CONFIDENCE,2);
 assert.equal(result.funnel.strengths.counts.ACCEPTED,1);
 for(const confidence of ["PROBABLE","UNCERTAIN"]){
  const r=evaluateListeningCalibration(metric(85,{strengths:[{...strength,confidence}]}),()=>true,path);
  assert.equal(r.status,"LIMITED_EVIDENCE");assert.equal(r.funnel.strengths.counts.ACCEPTED,0);
 }
 assert.equal(evaluateListeningCalibration(metric(85)).funnel.strengths.confidenceCounts,undefined);
 assert.match(TECHNICAL_CALL3_EVIDENCE_PROMPT,/never upgrade confidence/);
 assert.match(TECHNICAL_CALL3_EVIDENCE_PROMPT,/empty evidence array/);
 const server=await readFile("server.ts","utf8");
 assert.match(server,/call===3\?TECHNICAL_CALL3_EVIDENCE_PROMPT:""/);
 const app=await readFile("src/App.tsx","utf8");
 assert.match(app,/completeMeasuredReport\(critique,file,packet,lineage,profile\?/);
 assert.match(app,/applyReportGenreSelection\(critique,genreMode/);
});

import { describeEvidenceCommercialImpact } from "../src/lib/scoringCalibration.ts";
test("B2 confirmed report lane and commercial aggregate use the actual same input lane, with legacy history untouched",()=>{
 const f=retryB2Fixture();completeMeasuredReport(f.c,f.file,f.packet,f.lineage);
 const c=f.c;const official={streamingReadiness:null,estimatedSkipRate:null,estimatedCompletionRate:null,sonicSoundprint:null,compositionalDepth:null};
 const views=computeTechnicalCategoryPresentations(c,official,null,computeEchoNestScorecard,null);
 assert.equal(describeEvidenceCommercialImpact(c,views.commercialImpact),"Weighted aggregate: Engagement Power 87 (provisional) (80%) + Production Index 85 (20%). Result: 87 (provisional).");
 // Synthetic independently supported detail (not a claim about the retry).
 for(const [path,row] of Object.entries(c.calibrationAudit.metrics)){
  if(row.assessmentStatus!=="LIMITED_EVIDENCE")continue;
  const metric=path.split(".").reduce((o,k)=>o[k],c);
  metric.score=85;metric.calibrationAssessmentStatus=row.assessmentStatus="SUPPORTED";
 }
 const card=computeTechnicalStreamingView(c,computeEchoNestScorecard,null,true);
 assert.equal(card.status,"SUPPORTED");
 assert.equal(card.trace.final,87);
 assert.deepEqual(card.rows.map(x=>x.value),[64,65,90,45,15,2,29]);
 const exported=getStreamingReadinessLineageRows(c,getSubgenreProfile(c.vibe.genre,c.vibe.subgenre),card.rows,{streamingReadiness:card.trace.final},null,card);
 assert.equal(exported.find(x=>x.field==="Diagnostic arithmetic parity").value,"MATCH");
 assert.equal(exported.find(x=>x.field==="Confirmed Streaming Readiness").value,"87");
});


// PR #151 independent-review corrections: exercise the production helpers
// with archived assessed data and synthetic identity only (no audio/provider).
import { getLockerScorePresentations, lockerScoreText, confirmedProductionAverage, getConfirmedMoodTags } from "../src/lib/scoringCalibration.ts";
test("PR151 fresh explicit artistic genre is independent of selected measured family and saved genre never changes",async()=>{
 const f=retryB2Fixture(),c=f.c;
 const detected={genre:"Folk / Singer-Songwriter",subgenre:"Traditional Folk",commercialViability:"Original artistic narrative"};
 c.vibe=detected;c.technicalReferenceSelection=selectTechnicalReference(detected,directTechnicalReferencePair("COUNTRY"));
 const original=JSON.stringify(c);
 const manual={genre:"Rock",subgenre:"Heritage Rock / Mainstream Rock"};
 const routed=applyReportGenreSelection(c,manual);
 assert.notEqual(routed,c);
 assert.equal(JSON.stringify(c),original);
 assert.deepEqual(routed.vibe,{...detected,...manual});
 assert.deepEqual(routed.technicalReferenceSelection,c.technicalReferenceSelection);
 assert.equal(completeMeasuredReport(routed,f.file,f.packet,f.lineage),true);
 assert.equal(routed.measuredScores.family,"COUNTRY");
 assert.deepEqual(Object.values(routed.measuredScores.metrics).map(x=>x.finalContribution),[88,93,93]);
 assert.equal(routed.technicalReferenceSelection.detected.genre,detected.genre);
 const card=computeTechnicalStreamingView(routed,computeEchoNestScorecard,null,true);
 assert.equal(card.status,"PROVISIONAL");
 assert.equal(card.copy.vibe.genre,manual.genre);
 assert.equal(card.rows[0].min,Math.round(getSubgenreProfile(manual.genre,manual.subgenre).danceMin*100));
 const saved=JSON.stringify(routed);
 assert.equal(applyReportGenreSelection(routed,directTechnicalReferencePair("COUNTRY")),routed);
 assert.equal(JSON.stringify(routed),saved);
 // Earlier technical policy keeps its original fresh routing.
 const old=structuredClone(c);old.calibrationAudit.technicalAuthorityVersion=TECHNICAL_AUTHORITY_V1;
 assert.equal(applyReportGenreSelection(old,manual).vibe.genre,"Country");
 const app=await readFile("src/App.tsx","utf8");
 assert.match(app,/onLoadCritique=\{\(crit, tInfo, destination\)[\s\S]*?setCritiqueResult\(\{ critique: crit, trackInfo: tInfo \}\)/);
 assert.doesNotMatch(app,/applyGenreOverride\(crit\)/);
});

test("PR151 Locker uses actual provisional and withheld report lanes, not stale stored headline scores",()=>{
 const f=retryB2Fixture();completeMeasuredReport(f.c,f.file,f.packet,f.lineage);
 const c=f.c,before=JSON.stringify(c);
 const official={streamingReadiness:null,estimatedSkipRate:null,estimatedCompletionRate:null,sonicSoundprint:null,compositionalDepth:null};
 const views=computeTechnicalCategoryPresentations(c,official,null,computeEchoNestScorecard,null);
 const stored={overall:99,streamingReadiness:91,sonicSoundprint:92,compositionalDepth:93};
 const locker=getLockerScorePresentations(c,stored,views);
 assert.equal(lockerScoreText(locker.streamingReadiness),"87% (provisional)");
 assert.equal(lockerScoreText(locker.sonicSoundprint),"85% (provisional)");
 assert.equal(lockerScoreText(locker.structuralEngagement),"85% (provisional)");
 assert.equal(lockerScoreText(locker.production),"85%");
 assert.equal(lockerScoreText(getLockerScorePresentations(c,stored).streamingReadiness),"—");
 const conflicted=structuredClone(c);conflicted.subMetricsCall3.compositionFlowSubs.hookPlacement.technicalListeningConflict=true;
 const invalidViews=computeTechnicalCategoryPresentations(conflicted,official,null,computeEchoNestScorecard,null);
 assert.equal(lockerScoreText(getLockerScorePresentations(conflicted,stored,invalidViews).streamingReadiness),"—");
 assert.equal(JSON.stringify(c),before);
 const old=getLockerScorePresentations({vibe:{genre:"Rock"},scores:{overallProduction:0}},{overall:0,streamingReadiness:0,sonicSoundprint:null,compositionalDepth:NaN});
 assert.equal(lockerScoreText(old.streamingReadiness),"0%");
 assert.equal(lockerScoreText(old.sonicSoundprint),"—");
 assert.equal(lockerScoreText(old.structuralEngagement),"—");
 const missing=getLockerScorePresentations(null,stored);
 assert.equal(lockerScoreText(missing.streamingReadiness),"91%");
 assert.equal(missing.production.score,null);
});

test("PR151 confirmed-only Locker production average includes real zero, excludes provisional or unavailable and no-report rows",()=>{
 const f=retryB2Fixture();completeMeasuredReport(f.c,f.file,f.packet,f.lineage);
 const c=f.c;
 const supported=getLockerScorePresentations(c,{overall:99}).production;
 assert.equal(supported.score,85);assert.equal(supported.status,"SUPPORTED");
 const provisional=structuredClone(c);provisional.subMetricsCall1.aestheticDesign.score=null;provisional.subMetricsCall1.aestheticDesign.calibrationAssessmentStatus="LIMITED_EVIDENCE";provisional.calibrationAudit.metrics["subMetricsCall1.aestheticDesign"].assessmentStatus="LIMITED_EVIDENCE";
 const weak=getLockerScorePresentations(provisional,{overall:99}).production;
 // Explicitly uncertain weight is 40% for this production parent.
 assert.equal(weak.score,null);assert.equal(weak.estimate,85);assert.equal(weak.status,"PROVISIONAL");
 const unreported=getLockerScorePresentations(null,{overall:95}).production;
 const zero=getLockerScorePresentations({vibe:{},scores:{overallProduction:0}},{overall:0}).production;
 const missingLegacy=getLockerScorePresentations({vibe:{}},{overall:75}).production;
 assert.equal(missingLegacy.score,null);
 assert.equal(confirmedProductionAverage([supported,weak,zero,unreported,missingLegacy,scorePresentation(null),scorePresentation(98,null,"PROVISIONAL")]),43);
 assert.equal(confirmedProductionAverage([weak,unreported,scorePresentation(null)]),null);
 assert.equal(confirmedProductionAverage([zero]),0);
});

test("PR151 mood-tag heuristic uses only actual confirmed inputs, never defaults or provisional labels copied as tags",async()=>{
 const f=retryB2Fixture();completeMeasuredReport(f.c,f.file,f.packet,f.lineage);
 const c=f.c,before=JSON.stringify(c);
 assert.deepEqual(getConfirmedMoodTags(c),[]);
 assert.equal(JSON.stringify(c),before);
 // Synthetic supported details, not a reconstruction of the actual retry.
 const supported=structuredClone(c);
 for(const [path,row] of Object.entries(supported.calibrationAudit.metrics)){
  if(row.assessmentStatus!=="LIMITED_EVIDENCE")continue;
  const metric=path.split(".").reduce((o,k)=>o[k],supported);
  metric.score=85;metric.calibrationAssessmentStatus=row.assessmentStatus="SUPPORTED";
 }
 assert.deepEqual(getConfirmedMoodTags(supported),["Euphoric Cheer","Uplifting Vibe","Vibrant Energetic Mood","Bright Chord Sequence"]);
 const legacy={musicTheory:{score:90},lyricalImpact:{score:90},scores:{overallProduction:90,commercialReadiness:90}};
 assert.deepEqual(getConfirmedMoodTags(legacy),["Euphoric Cheer","Uplifting Vibe","Vibrant Energetic Mood","Bright Chord Sequence"]);
 for(const key of ["overallProduction","commercialReadiness"]){
  const missing=structuredClone(legacy);missing.scores[key]=null;assert.deepEqual(getConfirmedMoodTags(missing),[]);
 }
 assert.deepEqual(getConfirmedMoodTags({...legacy,lyricalImpact:{score:90,applicable:false}}),[]);
 assert.deepEqual(getConfirmedMoodTags({...legacy,musicTheory:{score:Infinity}}),[]);
 assert.deepEqual(getConfirmedMoodTags({musicTheory:{score:0},lyricalImpact:{score:0},scores:{overallProduction:0,commercialReadiness:0}}),["Lyrical Melancholy","Introspective & Somber","Nocturnal Nostalgia","Bittersweet Tone"]);
 for(const [file,report] of [["CritiqueDisplay","critique"],["MetaDataGenerator","localCritique"],["UsefulToolsPage","critique"]]){
  const source=await readFile("src/components/"+file+".tsx","utf8");
  const tags=source.slice(source.indexOf("const getGeneratedKeywords ="),source.indexOf("const getGeneratedKeywords =")+6000);
  assert.ok(tags.includes("getConfirmedMoodTags("+report+")"));
  assert.doesNotMatch(tags,/const overallProductionVal = .*\?\? 75/);
 }
});

test("PR151 legacy Locker URL fallback completes only fresh expanded reports, without source identity or additional provider work",async()=>{
 const f=retryB2Fixture(),c=f.c;
 delete c.auralisNarrativeMeasurements;
 c.technicalReferenceSelection=selectTechnicalReference(c.vibe,null);
 c.measuredScoringCandidate=buildMeasuredCandidate(c.vibe,null,null,false,null,"measured-scoring-v2");
 const live={calculatedStereoCorrelation:.42};
 assert.equal(completeLockerUrlReport(c,live),true);
 assert.equal(c.liveMetrics,live);
 assert.equal(c.calibrationAudit.technicalFinalization,"COMPLETE_R1");
 assert.equal(c.measuredScoringCandidate,undefined);
 assert.equal(c.measuredScores.identity,"UNAVAILABLE");
 assert.equal(c.technicalAuthorityFindings.source,"UNAVAILABLE");
 assert.deepEqual(c.technicalAuthorityFindings.localizedDepartures,[]);
 assert.equal(c.measuredScores.metrics.transientPunch.finalContribution,null);
 assert.equal(c.scores.commercialReadiness,null);
 assert.equal(c.calibrationAudit.parentResults["scores.commercialReadiness"].score,null);
 const frozen=JSON.stringify(c);
 assert.equal(completeLockerUrlReport(c,{calculatedStereoCorrelation:.95}),false);
 assert.equal(JSON.stringify(c),frozen);
 const off=retryB2Fixture().c;delete off.calibrationAudit.technicalAuthorityVersion;
 const old=JSON.stringify(off);assert.equal(completeLockerUrlReport(off,live),false);assert.equal(JSON.stringify(off),old);
 const source=await readFile("src/components/Dashboard.tsx","utf8");
 assert.match(source,/completeLockerUrlReport\(finalCritique,liveMetrics\);[\s\S]*?metrics: computeCategoryScores\(finalCritique\)[\s\S]*?await saveUserTrack\(updatedTrack\)/);
 assert.match(source,/computeCategoryPresentations\(critique\)/);
 assert.match(source,/getLockerScorePresentations\(critique,track.metrics,presentations\)/);
 assert.match(source,/confirmedProductionAverage\(Array.from\(lockerViews.values\(\),view=>view.production\)\)/);
 for(const key of ["streamingReadiness","sonicSoundprint","structuralEngagement"])assert.ok(source.includes("lockerScoreText(lockerViews.get(track.id)!."+key+")"));
 assert.doesNotMatch(source,/metrics\?\.overall \|\| 0/);
 assert.match(source,/if \(!critiqueToUse && track.status === "analyzed"\) \{[\s\S]*?setErrorMsg\("The saved detailed report is unavailable\.[^]*?return;/);
 const doc=await readFile("README.md","utf8");
 assert.match(doc,/MANUAL_OVERRIDE.*SCORE_DERIVED_FLOW.*lineage-label correction/);
});

// Independent Auralis reference reporting is deliberately not a new official
// score policy. All of these tests use synthetic bindings and archived numeric
// controls only; no audio, provider SDK, API key or network request is needed.
import { TECHNICAL_REFERENCE_VERSION, usesIndependentTechnicalReference, isIndependentTechnicalReferenceEnabled } from "../src/lib/scoringCalibration.ts";
import { technicalReferenceReportRows, appendTechnicalReferenceProvenance, TECHNICAL_REFERENCE_TITLE, officialMeasurementBadge, reportCorrections, reportPlainText, technicalMetricDisplayLabels } from "../src/lib/measuredScoring.ts";
import ExcelJS from "exceljs";
import { build as bundleForRender } from "esbuild";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const enableIndependent=(f)=>{f.c.calibrationAudit.technicalReferenceVersion=TECHNICAL_REFERENCE_VERSION;return f;};
const referenceValues=c=>technicalReferenceReportRows(c).filter(r=>r.kind==="summary"||r.kind==="component").map(r=>r.value);
function rebound(f,measurements=f.packet.measurements,selected=directTechnicalReferencePair("COUNTRY")){
 f.packet.measurements=measurements;
 f.c.auralisNarrativeMeasurements=measurements;
 f.c.technicalReferenceSelection=selectTechnicalReference(f.c.vibe,selected);
 f.c.measuredScoringCandidate=buildMeasuredCandidate(f.c.technicalReferenceSelection.selected,measurements,f.file.size,true,44100,"measured-scoring-v2");
 return f;
}

test("independent reference policy is literal default OFF, requires both predecessor flags and never retrofits existing audits",async()=>{
 const measured={YSS_AURALIS_MEASURED_SCORING:"true"},technical={...measured,YSS_AURALIS_TECHNICAL_AUTHORITY:"true"};
 const enabled={...technical,YSS_AURALIS_INDEPENDENT_TECHNICAL_REFERENCE:"true"};
 for(const env of [{},measured,technical,{...enabled,YSS_AURALIS_MEASURED_SCORING:"false"},{...enabled,YSS_AURALIS_TECHNICAL_AUTHORITY:"false"},{...enabled,YSS_AURALIS_INDEPENDENT_TECHNICAL_REFERENCE:"TRUE"},{...enabled,YSS_AURALIS_INDEPENDENT_TECHNICAL_REFERENCE:true}])assert.equal(isIndependentTechnicalReferenceEnabled(env),false);
 assert.equal(isIndependentTechnicalReferenceEnabled(enabled),true);
 const historical={};initializeCurrentCalibrationAudit(historical,true,true,false);
 const frozen=JSON.stringify(historical);initializeCurrentCalibrationAudit(historical,true,true,true);
 assert.equal(JSON.stringify(historical),frozen);
 assert.equal(usesIndependentTechnicalReference(historical),false);
 for(const [m,t,i,expected] of [[true,true,true,true],[true,false,true,false],[false,true,true,false],["measured-scoring-v1",true,true,false],[true,true,false,false]]){
  const c={};initializeCurrentCalibrationAudit(c,m,t,i);assert.equal(usesIndependentTechnicalReference(c),expected);
 }
 const server=await readFile("server.ts","utf8");
 assert.match(server,/independentTechnicalReferenceEnabled=\(\)=>isIndependentTechnicalReferenceEnabled\(process.env\)&&!isA2PilotRequest\(\)/);
 assert.equal((server.match(/if \(!isA2PilotRequest\(\)\) initializeCalibrationAudit\([^\n]+independentTechnicalReferenceEnabled\(\)\)/g)||[]).length,3);
 assert.match(server,/independentTechnicalReference: independentTechnicalReferenceEnabled\(\)/);
});

test("independent authority: archived Country measurement replay returns 91 independently of model tiers, missing nodes, and failed detailed calls",()=>{
 const f=enableIndependent(retryB2Fixture());
 const baseline=retryB2Fixture();
 completeMeasuredReport(baseline.c,baseline.file,baseline.packet,baseline.lineage);
 completeMeasuredReport(f.c,f.file,f.packet,f.lineage,()=>"Synthetic local prominence; no audible defect established.");
 assert.deepEqual(referenceValues(f.c),[91,88,93,93]);
 assert.equal(f.c.technicalReferenceAssessment.summary,91);
 assert.equal(f.c.technicalReferenceAssessment.scoringImpact,"NONE");
 assert.equal(f.c.technicalReferenceAssessment.family,"COUNTRY");
 assert.equal(f.c.technicalReferenceAssessment.referenceCount,15);
 assert.deepEqual(f.c.technicalReferenceAssessment.releaseYears,{min:1977,max:2026});
 assert.deepEqual(getCalibrationParentResults(f.c),getCalibrationParentResults(baseline.c));
 assert.deepEqual(getCalibrationScoreViews(f.c),getCalibrationScoreViews(baseline.c));
 assert.deepEqual(getMeasuredCompositeShares(f.c),getMeasuredCompositeShares(baseline.c));
 for(const k of ["spectralMatch","dynamicVariety","transientPunch"])assert.equal(f.c.measuredScores.metrics[k].finalContribution,baseline.c.measuredScores.metrics[k].finalContribution);
 assert.match(f.c.subMetricsCall1.spaceAndDensity.commentary,/Auralis: .*Gemini listening assessment:/);
 assert.match(f.c.subMetricsCall1.paletteCohesion.technicalFact,/Relative shares/);
 assert.equal(baseline.c.technicalReferenceAssessment,undefined);
 assert.deepEqual(technicalReferenceReportRows(baseline.c),[]);
 const variants=[
  c=>{delete c.subMetricsCall1;delete c.subMetricsCall2;delete c.subMetricsCall3;c.subMetricsCall1Failed=c.subMetricsCall2Failed=c.subMetricsCall3Failed=true;},
  c=>{for(const key of Object.keys(c.calibrationAudit.metrics))if(key.startsWith("subMetricsCall"))delete c.calibrationAudit.metrics[key];},
  c=>{c.subMetricsCall1.spectralMatch.applicable=false;c.calibrationAudit.metrics["subMetricsCall1.spectralMatch"].originalApplicable=false;},
  c=>{c.subMetricsCall1.spectralMatch.technicalListeningConflict=true;c.subMetricsCall1.spectralMatch.acceptedWeaknesses=[{...weakness,severity:"STRUCTURAL",impact:"SEVERE",recurrence:"THROUGHOUT"}];},
  c=>{for(const row of Object.values(c.calibrationAudit.metrics)){row.mappedScore=96;row.originalTier="EXCEPTIONAL";}},
 ];
 for(const mutate of variants){
  const a=enableIndependent(retryB2Fixture()),b=retryB2Fixture();mutate(a.c);mutate(b.c);
  completeMeasuredReport(a.c,a.file,a.packet,a.lineage);completeMeasuredReport(b.c,b.file,b.packet,b.lineage);
  assert.deepEqual(referenceValues(a.c),[91,88,93,93]);
  assert.deepEqual(getCalibrationParentResults(a.c),getCalibrationParentResults(b.c));
  assert.deepEqual(getCalibrationScoreViews(a.c),getCalibrationScoreViews(b.c));
  for(const k of ["spectralMatch","dynamicVariety","transientPunch"])assert.equal(a.c.measuredScores.metrics[k].finalContribution,b.c.measuredScores.metrics[k].finalContribution);
 }
});

test("independent reference reporting rejects invalid identity, selection, policy, candidate and malformed packet; never invents zero",()=>{
 const invalid=[
  f=>{f.lineage.pcmIdentityStatus="UNVERIFIED";},f=>{f.lineage.workerSamples++;},f=>{f.packet.encodedSha256="bad";},
  f=>{f.file.name="synthetic.wav";},f=>{f.file.size++;},f=>{f.c.measuredScoringCandidate.referenceVersion="forged";},
  f=>{f.c.measuredScoringCandidate.results.spectralMatch.score=96;},
  f=>{f.c.technicalReferenceSelection.family="ROCK";},
  f=>{f.packet.measurements={...f.packet.measurements,loudnessRangeLu:99};},
  f=>{f.c.auralisNarrativeMeasurements={...f.c.auralisNarrativeMeasurements,bandPowerSharePct:[NaN]};},
  f=>{delete f.c.measuredScoringCandidate;},
 ];
 for(const mutate of invalid){
  const f=enableIndependent(retryB2Fixture());mutate(f);let localCalls=0;
  completeMeasuredReport(f.c,f.file,f.packet,f.lineage,()=>{localCalls++;return "UNBOUND FACT";});
  assert.deepEqual(referenceValues(f.c),["Unavailable","Unavailable","Unavailable","Unavailable"]);
  assert.equal(f.c.technicalReferenceAssessment.identity,"UNAVAILABLE");
  assert.equal(localCalls,0);
  assert.doesNotMatch(JSON.stringify(technicalReferenceReportRows(f.c)),/UNBOUND FACT/);
 }
 const legacy=enableIndependent(retryB2Fixture());legacy.c.calibrationAudit.technicalReferenceVersion="unknown";
 completeMeasuredReport(legacy.c,legacy.file,legacy.packet,legacy.lineage);
 assert.deepEqual(technicalReferenceReportRows(legacy.c),[]);
 const url=enableIndependent(retryB2Fixture());delete url.c.auralisNarrativeMeasurements;
 assert.equal(completeLockerUrlReport(url.c,{}),true);
 assert.deepEqual(referenceValues(url.c),["Unavailable","Unavailable","Unavailable","Unavailable"]);
});

test("partial measurement and unsupported families remain explicit; no alternate family substitution, no partial denominator",()=>{
 const partial=enableIndependent(retryB2Fixture());
 rebound(partial,{...partial.packet.measurements,loudnessRangeLu:null});
 completeMeasuredReport(partial.c,partial.file,partial.packet,partial.lineage);
 assert.deepEqual(referenceValues(partial.c),["Unavailable",88,"Unavailable",93]);
 const folk=enableIndependent(retryB2Fixture());
 rebound(folk,folk.packet.measurements,{genre:"Folk / Singer-Songwriter",subgenre:"Traditional Folk"});
 completeMeasuredReport(folk.c,folk.file,folk.packet,folk.lineage);
 assert.deepEqual(referenceValues(folk.c),["Unavailable","Unavailable","Unavailable","Unavailable"]);
 assert.equal(folk.c.technicalReferenceAssessment.identity,"BROWSER_PCM_AND_SERVER_ENCODED_BINDING");
 assert.equal(folk.c.technicalReferenceAssessment.family,"FOLK_ACOUSTIC");
 assert.equal(folk.c.technicalReferenceAssessment.referenceCount,0);
 assert.ok(technicalReferenceReportRows(folk.c).some(r=>r.label==="Signal and dynamics"&&r.detail.includes("-12.16 LUFS")));
 assert.ok(technicalReferenceReportRows(folk.c).some(r=>r.detail.includes("shadow only (no scoring impact)")));
});

test("six archived controls replay through actual independent finalization; raw Tier 71 remains a deviation, not a quality deduction",()=>{
 for(const [label,family,b,lra,crest,lufs,peak,,expected] of phase1eControls){
  const f=enableIndependent(retryB2Fixture());
  rebound(f,{...f.packet.measurements,bandPowerSharePct:b,lowToUpperDb:10*Math.log10(b[1]/b.slice(3).reduce((a,v)=>a+v,0)),loudnessRangeLu:lra,crestFactorDb:crest,integratedLufs:lufs,samplePeakDbfs:peak},directTechnicalReferencePair(family));
  completeMeasuredReport(f.c,f.file,f.packet,f.lineage);
  assert.deepEqual(referenceValues(f.c),[Math.round(expected.reduce((a,b)=>a+b,0)/3),...expected],label);
  if(label==="Country"){
   assert.equal(f.c.measuredScores.metrics.spectralMatch.finalContribution,85);
   assert.equal(f.c.measuredScores.metrics.spectralMatch.decisionAssessmentStatus,"LIMITED_EVIDENCE");
   assert.match(technicalReferenceReportRows(f.c)[1].detail,/not an audible defect or artistic-quality verdict/);
  }
 }
});

test("saved independent report is immutable, fails closed on inconsistent summary and preserves listening concerns",()=>{
 const f=enableIndependent(retryB2Fixture());
 completeMeasuredReport(f.c,f.file,f.packet,f.lineage,()=>"Synthetic linked local prominence");
 const serialized=JSON.stringify(f.c),saved=JSON.parse(serialized);
 assert.deepEqual(referenceValues(saved),[91,88,93,93]);
 assert.equal(completeMeasuredReport(saved,null,null,null),false);
 assert.equal(JSON.stringify(saved),serialized);
 const rows=technicalReferenceReportRows(saved);
 assert.ok(rows.some(r=>r.kind==="listening"&&r.label.startsWith("Gemini main-pass listening:")&&r.detail==="Original listening concern"));
 assert.ok(rows.some(r=>r.kind==="fact"&&r.detail==="Synthetic linked local prominence"));
 assert.equal(JSON.stringify(saved),serialized);
 saved.technicalReferenceAssessment.summary=100;
 assert.deepEqual(referenceValues(saved),["Unavailable",88,93,93]);
 saved.technicalReferenceAssessment.metrics.spectralMatch.tier=93;
 assert.deepEqual(referenceValues(saved),["Unavailable","Unavailable",93,93]);
 saved.technicalReferenceAssessment.identity="UNAVAILABLE";
 assert.deepEqual(referenceValues(saved),["Unavailable","Unavailable","Unavailable","Unavailable"]);
});

test("independent reference panel SSR and real Excel provenance round-trip have identical scores, disclosures and missing-state presentation",async()=>{
 const bundle=await bundleForRender({stdin:{contents:'export {AuralisTechnicalReferencePanel} from "./src/components/EngineeringStudioPage.tsx";',resolveDir:process.cwd()},bundle:true,write:false,platform:"node",format:"cjs",packages:"external",logLevel:"silent"});
 const mod={exports:{}};
 new Function("require","module","exports",bundle.outputFiles[0].text)(createRequire(import.meta.url),mod,mod.exports);
 const Panel=mod.exports.AuralisTechnicalReferencePanel;
 for(const available of [true,false]){
  const f=enableIndependent(retryB2Fixture());
  if(!available)f.lineage.status="UNVERIFIED";
  completeMeasuredReport(f.c,f.file,f.packet,f.lineage);
  const rows=technicalReferenceReportRows(f.c);
  const html=renderToStaticMarkup(React.createElement(Panel,{critique:f.c}));
  assert.ok(html.includes(TECHNICAL_REFERENCE_TITLE));assert.ok(html.includes(available?"91/100":"Unavailable"));
  const compact=renderToStaticMarkup(React.createElement(Panel,{critique:f.c,compact:true}));
  assert.ok(compact.includes(available?"91":"Unavailable"));assert.doesNotMatch(compact,/Details &amp; provenance|Tonal balance vs/);
  const wb=new ExcelJS.Workbook(),sheet=wb.addWorksheet("Scoring Provenance");
  sheet.columns=["path","finalScore","assessmentStatus","changes"].map(key=>({header:key,key}));
  appendTechnicalReferenceProvenance(f.c,sheet);
  const saved=new ExcelJS.Workbook();await saved.xlsx.load(await wb.xlsx.writeBuffer());
  const actual=saved.getWorksheet("Scoring Provenance");
  for(const [i,row] of rows.entries()){
   assert.deepEqual(actual.getRow(i+3).values.slice(1),[row.label,row.value,row.kind,row.detail]);
   if(row.kind==="component") assert.ok(html.includes(technicalMetricDisplayLabels[row.label]),row.label);
   if(row.kind==="fact") assert.ok(html.includes(row.label),row.label);
  }
  const country=enableIndependent(retryB2Fixture());
 const [,family,b,lra,crest,lufs,peak]=phase1eControls.find(x=>x[0]==="Country");
 rebound(country,{...country.packet.measurements,bandPowerSharePct:b,lowToUpperDb:10*Math.log10(b[1]/b.slice(3).reduce((a,v)=>a+v,0)),loudnessRangeLu:lra,crestFactorDb:crest,integratedLufs:lufs,samplePeakDbfs:peak},directTechnicalReferencePair(family));
 completeMeasuredReport(country.c,country.file,country.packet,country.lineage);
 const countryHtml=renderToStaticMarkup(React.createElement(Panel,{critique:country.c}));
 assert.match(countryHtml,/Raw reference departure; the official Spectral Match is governed by listening corroboration/);
 assert.match(countryHtml,/Tonal balance vs\. professional references: 71/);
 assert.equal(renderToStaticMarkup(React.createElement(Panel,{critique:retryB2Fixture().c})),"");
 }
 assert.match(await readFile("src/components/EngineeringStudioPage.tsx","utf8"),/<AuralisTechnicalReferencePanel critique=\{critique\}/);
 for(const component of ["CritiqueSummary","CritiqueDisplay"])assert.doesNotMatch(await readFile("src/components/"+component+".tsx","utf8"),/<AuralisTechnicalReferencePanel/);
 const display=await readFile("src/components/CritiqueDisplay.tsx","utf8");
 assert.match(display,/appendTechnicalReferenceProvenance\(critique,wsCalibration\)/);
 assert.match(display,/const technicalReferenceRows = technicalReferenceReportRows\(critique\)/);
 assert.match(display,/wsEngineering.getCell\(engRow,3\).value=row.value/);
 assert.match(display,/addAggRow\(colors,row.label, row.value,row.detail,true\)/);
});

test("independent low-band stereo facts reject mismatched adapter evidence, while valid archived counts remain diagnostic",()=>{
 const make=()=>{
  const f=enableIndependent(retryB2Fixture());
  const m=f.packet.measurements;
  const totalFrames=Math.max(1,Math.floor((m.sampleCount-4096)/2048)+1);
  f.c.auralisExecution={status:"AVAILABLE",reason:"VALIDATED_ENGINEERING_EVIDENCE",scoringImpact:"NONE"};
  f.c.auralisEngineering={schemaVersion:"auralis-stage3d1-evidence-v1",scoringImpact:"NONE",scoringAdapter:{status:"DISABLED_PENDING_STAGE_3D_2",adjustments:[]},metrics:{
   lowToUpperDb:m.lowToUpperDb,bandPowerSharePct:m.bandPowerSharePct,
   stereoObservations:[{label:"20–60 Hz",totalFrames,validFrames:4488,negativeFrames:55,cancellationFrames:0,minMonoChangeDb:-13.10,maxAbsAsymmetryDb:14.64},
    {label:"60–250 Hz",totalFrames,validFrames:4489,negativeFrames:353,cancellationFrames:0,minMonoChangeDb:-19.33,maxAbsAsymmetryDb:10.21}]
  }};
  return f;
 };
 const good=make();completeMeasuredReport(good.c,good.file,good.packet,good.lineage);
 assert.match(good.c.technicalAuthorityFindings.stereo,/55 negative correlation frames/);
 assert.match(good.c.technicalAuthorityFindings.stereo,/353 negative correlation frames/);
 assert.match(good.c.technicalAuthorityFindings.stereo,/not a verdict about width or defect/);
 for(const mutate of [
  c=>{c.auralisExecution.status="UNAVAILABLE";},
  c=>{c.auralisEngineering.metrics.bandPowerSharePct=[1,2,3,4,5,6,79];},
  c=>{c.auralisEngineering.metrics.stereoObservations[0].totalFrames++;},
  c=>{c.auralisEngineering.metrics.stereoObservations[0].minMonoChangeDb=1;},
  c=>{c.auralisEngineering.metrics.stereoObservations[0].negativeFrames=9999;},
 ]){
  const f=make();mutate(f.c);completeMeasuredReport(f.c,f.file,f.packet,f.lineage);
  assert.equal(f.c.technicalAuthorityFindings.stereo,"Validated low-band stereo observations unavailable.");
  assert.deepEqual(referenceValues(f.c),[91,88,93,93]);
 }
 const mono=make();const m={...mono.packet.measurements,channelCount:1};
 rebound(mono,m);mono.lineage.workerChannels=mono.lineage.decodedChannels=1;
 completeMeasuredReport(mono.c,mono.file,mono.packet,mono.lineage);
 assert.equal(mono.c.technicalAuthorityFindings.stereo,"Mono recording; stereo fold-down not applicable.");
 assert.deepEqual(referenceValues(mono.c),[91,88,93,93]);
});

test("M4 summary corrections rank only accepted confirmed applicable located weaknesses and fail closed",()=>{
 const f=enableIndependent(retryB2Fixture());completeMeasuredReport(f.c,f.file,f.packet,f.lineage);
 const c=f.c;
 const make=(observation,impact,location="Verse 2",confidence="CLEAR")=>({observation,location,consequence:"The phrase loses definition.",confidence,sourceNames:[],lyricPhrase:"",severity:impact==="SEVERE"?"STRUCTURAL":"NOTICEABLE_LIMITED",recurrence:impact==="SEVERE"?"THROUGHOUT":"ISOLATED",impact});
 const first=c.subMetricsCall1.paletteCohesion,second=c.subMetricsCall1.aestheticDesign;
 // Use the real finalized assessment and inject accepted synthetic fixtures only.
 first.acceptedWeaknesses=[make("Small phrase issue","MINOR"),make("Strong mask","SEVERE","Chorus"),make("Unsupported","SEVERE","Chorus","PROBABLE"),make("No location","SEVERE","unknown")];
 second.acceptedWeaknesses=[make("Strong mask","SEVERE","Chorus"),make("Material loss","MATERIAL","Bridge"),make("Noticeable phrase","NOTICEABLE","Verse 1")];
 first.weaknesses=[make("RAW NOT ACCEPTED","SEVERE","Intro")];
 const before=JSON.stringify(c);
 assert.deepEqual(reportCorrections(c).map(v=>v.observation),["Strong mask","Material loss","Noticeable phrase"]);
 assert.equal(JSON.stringify(c),before);
 second.technicalListeningConflict=true;
 assert.deepEqual(reportCorrections(c).map(v=>v.observation),["Strong mask","Small phrase issue"]);
 first.calibrationUnconfirmedMentions=["Source unconfirmed"];
 assert.deepEqual(reportCorrections(c),[]);
 c.subMetricsCall1Failed=true;
 assert.deepEqual(reportCorrections(c),[]);
});

test("M4 measured badges require bound validated official authority and do not mark listening fallback, conflicts or unconfirmed proposals",()=>{
 const f=enableIndependent(retryB2Fixture());completeMeasuredReport(f.c,f.file,f.packet,f.lineage);
 const c=f.c,p="subMetricsCall1.dynamicVariety";
 assert.match(officialMeasurementBadge(c,p)??"",/Measured by Auralis/);
 for(const change of [
  d=>{d.measuredScores.identity="UNAVAILABLE";},
  d=>{d.measuredScores.metrics.dynamicVariety.authority="LISTENING_PRESERVED";},
  d=>{d.measuredScores.metrics.dynamicVariety.finalContribution=71;},
  d=>{d.measuredScores.metrics.dynamicVariety.measurementConfidence="UNAVAILABLE";},
  d=>{d.subMetricsCall1.dynamicVariety.technicalListeningConflict=true;},
  d=>{d.subMetricsCall1.dynamicVariety.calibrationAssessmentStatus="LIMITED_EVIDENCE";d.calibrationAudit.metrics[p].assessmentStatus="LIMITED_EVIDENCE";},
  d=>{d.subMetricsCall1Failed=true;},
  d=>{d.calibrationAudit.technicalReferenceVersion=undefined;}
 ]){const altered=structuredClone(c);change(altered);assert.equal(officialMeasurementBadge(altered,p),null);}
 assert.equal(officialMeasurementBadge(c,"subMetricsCall1.paletteCohesion"),null);
 assert.doesNotMatch(reportPlainText("LIMITED_EVIDENCE MEASURED_CONFIRMED scoringImpact: NONE NOT_APPLICABLE PROVISIONAL"),/LIMITED_EVIDENCE|MEASURED_CONFIRMED|scoringImpact|NOT_APPLICABLE|PROVISIONAL/);
});

async function renderM4ReportFixture(){
 const bundle=await bundleForRender({stdin:{contents:'export {default as Summary} from "./src/components/CritiqueSummary.tsx"; export {default as FullReport} from "./src/components/CritiqueDisplay.tsx"; export {AuralisTechnicalReferencePanel as Studio} from "./src/components/EngineeringStudioPage.tsx";',resolveDir:process.cwd()},bundle:true,write:false,platform:"node",format:"cjs",packages:"external",logLevel:"silent",
  plugins:[{name:"no-live-firebase",setup(build){build.onResolve({filter:/^\.\.\/firebase$/},()=>({path:"no-network",namespace:"m4-test"}));build.onLoad({filter:/.*/,namespace:"m4-test"},()=>({contents:"export const updateTrackFields=()=>{throw Error('No live services in M4 test')}",loader:"js"}));}}]});
 const mod={exports:{}};
 new Function("require","module","exports",bundle.outputFiles[0].text)(createRequire(import.meta.url),mod,mod.exports);
 const f=enableIndependent(retryB2Fixture());completeMeasuredReport(f.c,f.file,f.packet,f.lineage);
 const c=f.c;
 c.subMetricsCall1.paletteCohesion.acceptedWeaknesses=[
  {observation:"Lead phrase is obscured.",location:"Chorus",consequence:"Words lose definition.",confidence:"CLEAR",sourceNames:[],lyricPhrase:"",severity:"RECURRING",recurrence:"REPEATED",impact:"MATERIAL"},
  {observation:"A transition is abrupt.",location:"Bridge",consequence:"The change interrupts the flow.",confidence:"CLEAR",sourceNames:[],lyricPhrase:"",severity:"NOTICEABLE_LIMITED",recurrence:"ISOLATED",impact:"NOTICEABLE"},
  {observation:"An entry is uneven.",location:"Verse 2",consequence:"Phrasing is less clear.",confidence:"CLEAR",sourceNames:[],lyricPhrase:"",severity:"MINOR_ISOLATED",recurrence:"ISOLATED",impact:"MINOR"}
 ];
 const props={critique:c,trackInfo:{name:"M4 Synthetic report",artist:"Test Artist"},onViewFullAudit:()=>{},onClear:()=>{}};
 const priorAudio=globalThis.Audio;
 globalThis.Audio=class {};
 try{
  return {summary:renderToStaticMarkup(React.createElement(mod.exports.Summary,props)),full:renderToStaticMarkup(React.createElement(mod.exports.FullReport,props)),studio:renderToStaticMarkup(React.createElement(mod.exports.Studio,props))};
 }finally{if(priorAudio===undefined)delete globalThis.Audio;else globalThis.Audio=priorAudio;}
}

test("M4 real report render: concise summary, four headlines, one reading key, closed provenance, separate Studio tier and full detail",async()=>{
 const {summary,full,studio}=await renderM4ReportFixture();
 assert.match(summary,/data-report-summary/);
 assert.equal((summary.match(/<article/g)||[]).length,4);
 assert.equal((summary.match(/How to read this report<\/h2>/g)||[]).length,1);
 assert.equal((summary.match(/<li>/g)||[]).length,3);
 assert.ok(summary.indexOf("Chorus")<summary.indexOf("Bridge"));
 assert.ok(summary.indexOf("Bridge")<summary.indexOf("Verse 2"));
 assert.match(summary,/Technical conformance:.*91/);
 assert.match(summary,/86–93 across 30 held-out professional reference recordings/);
 assert.doesNotMatch(summary,/Tonal balance vs|Details &amp; provenance|PROVISIONAL|LIMITED_EVIDENCE/);
 assert.equal((full.match(/How to read this report<\/h2>/g)||[]).length,1);
 assert.equal((full.match(/data-report-provenance/g)||[]).length,1);
 assert.doesNotMatch(full,/<details[^>]*open=""[^>]*data-report-provenance|Tonal balance vs\. professional references|PROVISIONAL|LIMITED_EVIDENCE|MEASURED_CONFIRMED/);
 assert.equal((studio.match(/data-report-provenance/g)||[]).length,1);
 assert.doesNotMatch(studio,/<details[^>]*open=""/);
 assert.match(studio,/Official Spectral Match/);
 assert.match(studio,/Tonal balance vs\. professional references/);
});

import { readdir, mkdtemp, writeFile, rm, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
test("M4 real Chromium report presentation at 390px mobile and 1280px desktop", {timeout:60000},async t=>{
 let chrome;
 for(const bin of [process.env.CHROME_BIN,"/usr/bin/google-chrome","/usr/bin/chromium","/usr/bin/chromium-browser"].filter(Boolean)){
  try{await access(bin);await promisify(execFile)(bin,["--version"],{timeout:5000});chrome=bin;break;}catch{}
 }
 if(!chrome){if(process.env.CI)assert.fail("CI requires working Chromium");return t.skip("Working Chromium executable unavailable");}
 const cssNames=(await readdir("dist/assets")).filter(n=>n.endsWith(".css"));
 assert.ok(cssNames.length,"Run the production build before responsive checks");
 const css=(await Promise.all(cssNames.map(name=>readFile(join("dist/assets",name),"utf8")))).join("\n");
 const pages=await renderM4ReportFixture(),dir=await mkdtemp(join(tmpdir(),"yss-m4-view-"));
 try{
  for(const [key,markup] of Object.entries(pages))await writeFile(join(dir,key+".html"),'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style><body style="margin:0;background:#0d0e12;color:white">'+markup+'</body>');
  const frames=Object.keys(pages).flatMap(k=>[390,1280].map(w=>'<iframe title="'+k+'-'+w+'" src="'+k+'.html" width="'+w+'" height="844" style="border:0"></iframe>')).join("");
  await writeFile(join(dir,"index.html"),'<!doctype html><body>'+frames+'<pre id="result">NOT READY</pre><script>window.addEventListener("load",()=>{const results=Array.from(document.querySelectorAll("iframe"),f=>{const d=f.contentDocument,win=f.contentWindow,root=d.querySelector("[data-report-summary]"),fixes=d.querySelector("[aria-label=\\\"What to address first\\\"]"),details=d.querySelector("[data-report-provenance]");return {name:f.title,width:win.innerWidth,overflow:d.documentElement.scrollWidth>win.innerWidth,summaryBottom:root?Math.round(root.getBoundingClientRect().bottom):null,fixBottom:fixes?Math.round(fixes.getBoundingClientRect().bottom):null,detailsClosed:details?!details.open:null,text:root?root.innerText:d.body.innerText}});document.getElementById("result").textContent=JSON.stringify(results);});</script></body>');
  const {stdout}=await promisify(execFile)(chrome,["--headless=new","--no-sandbox","--disable-gpu","--disable-dev-shm-usage","--disable-background-networking","--allow-file-access-from-files","--user-data-dir="+join(dir,"chrome"),"--virtual-time-budget=5000","--dump-dom","file://"+join(dir,"index.html")],{timeout:40000,maxBuffer:8*1024*1024});
  const raw=stdout.match(/<pre id="result">([^<]+)<\/pre>/)?.[1];
  assert.ok(raw&&raw!=="NOT READY","Browser layout checks ran");
  const results=JSON.parse(raw.replaceAll("&amp;","&").replaceAll("&lt;","<").replaceAll("&gt;",">"));
  for(const r of results){
   assert.equal(r.width,Number(r.name.split("-").pop()),r.name);
   if(r.name.startsWith("summary")||r.name.startsWith("studio"))assert.equal(r.overflow,false,r.name+" no horizontal overflow");
   if(r.detailsClosed!==null)assert.equal(r.detailsClosed,true,r.name);
   if(r.name==="summary-390")assert.ok(r.fixBottom<=844,"Top three concise fixes fit on phone screen: "+r.fixBottom);
  }
  const normalize=v=>v.replace(/\s+/g," ").trim();
  for(const name of ["summary","studio"])assert.equal(normalize(results.find(r=>r.name===name+"-390").text),normalize(results.find(r=>r.name===name+"-1280").text),name+" same visible text");
  for(const r of results.filter(r=>r.name.startsWith("full")))for(const label of ["How to read this report","Streaming Readiness","Sonic Soundprint","Structural Engagement","Compositional Depth"])assert.ok(normalize(r.text).toLowerCase().includes(label.toLowerCase()),r.name+" "+label);
 }finally{await rm(dir,{recursive:true,force:true});}
});
