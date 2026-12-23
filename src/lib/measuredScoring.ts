// Auralis Phase 1C: deterministic reference conformance, not a defect or artistic-quality detector.
import { GENRE_MAP } from "../data/musicData.ts";
import { AURALIS_REFERENCE_V1, AURALIS_REFERENCE_VERSION, AURALIS_REFERENCE_METHODS } from "../data/auralisReferenceV1.ts";
import type { Worksheet } from "exceljs";
import type { ReferenceRecord } from "../data/auralisReferenceV1.ts";
import { validateAuralisNarrativeMeasurements, classifyAuralisExecution } from "./mudPreventionDiagnostic.ts";
import { checkMetricEvidence, usesTechnicalAuthority, usesTechnicalAuthorityV2, usesIndependentTechnicalReference, TECHNICAL_REFERENCE_VERSION, technicalMainNarrativeRows, type TechnicalAuthorityVersion, describeTechnicalMainConcerns, summarizeCalibrationParents, captureCalibrationStage, getCalibrationMetricPresentation, type MetricAudit } from "./scoringCalibration.ts";

export const MEASURED_SCORING_VERSION = "measured-scoring-v1" as const;
export const MEASURED_SCORING_V2 = "measured-scoring-v2" as const;
export type MeasuredPolicyVersion = typeof MEASURED_SCORING_VERSION | typeof MEASURED_SCORING_V2;
export const GUARD_IQR = 0.5;
export const MIN_REFERENCE_COUNT = 12;
// Runtime policy used by the server; browser inputs never select this policy.
export function isMeasuredScoringEnabled(env:Readonly<Record<string,unknown>>):boolean {
  return env.YSS_AURALIS_MEASURED_SCORING==="true";
}
export type ReferenceFamily = "ROCK"|"COUNTRY"|"POP"|"FOLK_ACOUSTIC"|"ELECTRONIC"|"HIP_HOP_RNB";
const families: Readonly<Record<string,ReferenceFamily>> = Object.freeze({
  Rock:"ROCK",Alternative:"ROCK",Country:"COUNTRY",Pop:"POP",
  "Folk / Singer-Songwriter":"FOLK_ACOUSTIC","Dance / Electronic":"ELECTRONIC",
  "Rap / Hip-Hop":"HIP_HOP_RNB","R&B":"HIP_HOP_RNB"
});
export function resolveMeasuredFamily(vibe:unknown):ReferenceFamily|null {
  const v=vibe as any;
  if(typeof v?.genre!=="string"||typeof v?.subgenre!=="string"||
     !Object.prototype.hasOwnProperty.call(GENRE_MAP,v.genre)||
     !GENRE_MAP[v.genre].includes(v.subgenre))return null;
  // Latin, Jazz, Blues, Classical and World Music do not have approved corridors.
  return Object.prototype.hasOwnProperty.call(families,v.genre)?families[v.genre]:null;
}
export type TechnicalReferenceSelection={detected:{genre:string;subgenre:string}|null;selected:{genre:string;subgenre:string}|null;source:"DETECTED"|"USER";family:ReferenceFamily|null};
function validatedGenrePair(v:unknown):{genre:string;subgenre:string}|null {
 const x=v as any;
 return typeof x?.genre==="string"&&typeof x?.subgenre==="string"&&Object.prototype.hasOwnProperty.call(GENRE_MAP,x.genre)&&GENRE_MAP[x.genre].includes(x.subgenre)?{genre:x.genre,subgenre:x.subgenre}:null;
}
export function selectTechnicalReference(detected:unknown,manual:unknown):TechnicalReferenceSelection {
 const original=validatedGenrePair(detected),selected=validatedGenrePair(manual);
 const pair=selected??original;
 return {detected:original,selected:pair,source:selected?"USER":"DETECTED",family:resolveMeasuredFamily(pair)};
}
export function directTechnicalReferencePair(choice:unknown) {
 return validatedGenrePair(choice==="ROCK"?{genre:"Rock",subgenre:"Heritage Rock / Mainstream Rock"}:choice==="COUNTRY"?{genre:"Country",subgenre:"Outlaw Country / Classic Country Catalog"}:null);
}
export function describeTechnicalReferenceSelection(c:any):string|null {
 if(!usesTechnicalAuthority(c)||!c.technicalReferenceSelection)return null;
 if(c.technicalReferenceSelection.source==="DETECTED"&&usesTechnicalAuthorityV2(c)){
  const selection=c.technicalReferenceSelection as TechnicalReferenceSelection;
  if(JSON.stringify(selectTechnicalReference(selection.detected,null))!==JSON.stringify(selection))return null;
  const family=selection.family;
  return "Automatic reference family: "+(family??"unresolved")+". "+(family&&AURALIS_REFERENCE_V1.some(r=>r.family===family)?"Approved reference comparison; not a quality verdict.":"No approved reference population; measured family scores unavailable. Alternate comparisons are diagnostic only.");
 }
 if(c.technicalReferenceSelection.source!=="USER")return null;
 const selection=c.technicalReferenceSelection as TechnicalReferenceSelection;
 const pair=validatedGenrePair(selection.selected);
 if(!pair||resolveMeasuredFamily(pair)!==selection.family)return null;
 const family=selection.family;
 return "Reference family selected by user: "+(family??"no approved family")+" ("+pair.genre+" / "+pair.subgenre+"). "+
  (family&&AURALIS_REFERENCE_V1.some(r=>r.family===family)?"This is the requested comparison family, not a detected genre or quality verdict.":"No approved measured scoring corridor for this selection.");
}
export type MeasuredTier=93|90|88|85|79|71|58;
const tiers:readonly MeasuredTier[]=[93,90,88,85,79,71,58];
const canonical=new Set<number>([96,...tiers]);
const finite=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x);
export function quantile7(values:readonly number[],p:number):number|null {
  if(!values.length||!finite(p)||p<0||p>1||!Array.from(values).every(finite))return null;
  const s=[...values].sort((a,b)=>a-b), i=(s.length-1)*p, lo=Math.floor(i), hi=Math.ceil(i);
  return s[lo]+(s[hi]-s[lo])*(i-lo);
}
export type Corridor={min:number;q05:number;q10:number;q25:number;median:number;q75:number;q80:number;q90:number;q95:number;max:number;iqr:number};
export function referenceCorridor(values:readonly number[]):Corridor|null {
  if(values.length<2||!Array.from(values).every(finite))return null;
  const [min,q05,q10,q25,median,q75,q80,q90,q95,max]=[0,.05,.1,.25,.5,.75,.8,.9,.95,1].map(p=>quantile7(values,p)!);
  const iqr=q75-q25;
  // Scale-aware numerical floor, not an audio quality threshold.
  if(!finite(iqr)||iqr<=1e-9*Math.max(1,Math.abs(q25),Math.abs(q75)))return null;
  return {min,q05,q10,q25,median,q75,q80,q90,q95,max,iqr};
}
export function validShares(x:unknown):x is readonly number[]{
  return Array.isArray(x)&&x.length===7&&Array.from(x).every(v=>finite(v)&&v>=0&&v<=100)&&
    Math.abs(x.reduce((a,b)=>a+b,0)-100)<=1e-6;
}
function bandCorridors(rows:readonly ReferenceRecord[]):Corridor[]|null {
  if(!rows.length||!rows.every(r=>validShares(r.bandPowerSharePct)))return null;
  const result=Array.from({length:7},(_,i)=>referenceCorridor(rows.map(r=>r.bandPowerSharePct[i])));
  return result.every((x):x is Corridor=>x!==null)?result:null;
}
export function spectralDistance(shares:unknown,bands:readonly Corridor[]|null):{distance:number;z:number[]}|null {
  if(!validShares(shares)||!bands||bands.length!==7)return null;
  const z=shares.map((x,i)=>(x-bands[i].median)/bands[i].iqr);
  const distance=Math.sqrt(z.reduce((s,v)=>s+v*v,0)/7);
  return finite(distance)&&z.every(finite)?{distance,z}:null;
}
export type ReferenceModel={
  referenceCount:number; distanceFoldCount:number; bands:Corridor[]|null; distance:Corridor|null;
  lra:Corridor|null; plr:Corridor|null; crest:Corridor|null; loudness:Corridor|null;
};
export function buildReferenceModel(rows:readonly ReferenceRecord[],validationFold=false):ReferenceModel|null {
  if(rows.length<MIN_REFERENCE_COUNT-(validationFold?1:0)||new Set(rows.map(r=>r.id)).size!==rows.length||
     rows.some(r=>r.family!==rows[0].family))return null;
  const bands=bandCorridors(rows);
  // Each reference's calibration distance is measured against every OTHER row.
  // For external held-out validation the outer held-out row is absent from both levels.
  const ds=rows.map((r,i)=>spectralDistance(r.bandPowerSharePct,bandCorridors(rows.filter((_,j)=>j!==i)))?.distance??null);
  return {referenceCount:rows.length,distanceFoldCount:rows.length-1,bands,
    distance:ds.every((x):x is number=>x!==null)?referenceCorridor(ds):null,
    lra:referenceCorridor(rows.map(r=>r.loudnessRangeLu)),
    plr:referenceCorridor(rows.map(r=>r.samplePeakToLoudnessDb)),
    crest:referenceCorridor(rows.map(r=>r.crestFactorDb)),
    loudness:referenceCorridor(rows.map(r=>r.integratedLufs))};
}
export type MetricResult={
  score:MeasuredTier; value:number; corridor:Corridor; rule:"LINEAR_RMS_ONE_SIDED"|"SCALAR_UPPER_TAIL_PROTECTED"|"LRA_DIRECTIONAL_V2"|"PLR_DIRECTIONAL_V2";
  departureIqr:number; upperTailProtected:boolean;
  thresholds:{score:MeasuredTier;min:number|null;max:number|null}[];
  bandShares?:number[]; bandZ?:number[]; bandCorridors?:Corridor[];
};
function choose(value:number,thresholds:MetricResult["thresholds"]):MeasuredTier {
  return thresholds.find(t=>(t.min===null||value>=t.min)&&(t.max===null||value<=t.max))?.score??58;
}
export function scoreDistance(value:unknown,c:Corridor|null):MetricResult|null {
  if(!finite(value)||value<0||!c)return null;
  const thresholds:MetricResult["thresholds"]=[
    {score:93,min:null,max:c.median},{score:90,min:null,max:c.q80},{score:88,min:null,max:c.q90},
    {score:85,min:null,max:c.max+GUARD_IQR*c.iqr},{score:79,min:null,max:c.max+(GUARD_IQR+1)*c.iqr},
    {score:71,min:null,max:c.max+(GUARD_IQR+2)*c.iqr},{score:58,min:null,max:null}];
  return {score:choose(value,thresholds),value,corridor:c,rule:"LINEAR_RMS_ONE_SIDED",
    departureIqr:Math.max(0,(value-c.max)/c.iqr),upperTailProtected:false,thresholds};
}
export function scoreScalar(value:unknown,c:Corridor|null):MetricResult|null {
  if(!finite(value)||!c)return null;
  const thresholds:MetricResult["thresholds"]=[
    {score:93,min:c.q25,max:c.q75},{score:90,min:c.q10,max:c.q90},{score:88,min:c.q05,max:c.q95},
    {score:85,min:c.min-GUARD_IQR*c.iqr,max:null},{score:79,min:c.min-(GUARD_IQR+1)*c.iqr,max:null},
    {score:71,min:c.min-(GUARD_IQR+2)*c.iqr,max:null},{score:58,min:null,max:null}];
  return {score:choose(value,thresholds),value,corridor:c,rule:"SCALAR_UPPER_TAIL_PROTECTED",
    departureIqr:value<c.min?(c.min-value)/c.iqr:value>c.max?(value-c.max)/c.iqr:0,
    upperTailProtected:value>c.max,thresholds};
}
// C1/C2: directional engineering candidates, not perceptual quality boundaries.
export function scoreDirectional(value:unknown,c:Corridor|null,kind:"LRA"|"PLR"):MetricResult|null {
  if(!finite(value)||!c||!finite(c.iqr)||c.iqr<=1e-9*Math.max(1,Math.abs(c.q25),Math.abs(c.q75))||
     !finite(c.min)||!finite(c.q10)||!finite(c.q25)||c.min>c.q10||c.q10>c.q25||
     (kind==="LRA"&&(value<0||c.min<=0)))return null;
  const b=Math.max(c.min/2,c.min-GUARD_IQR*c.iqr);
  const low=kind==="LRA"?[b,b/2,b/4]:[c.min-1.5,c.min-3,c.min-4.5];
  const limits=[c.q25,c.q10,c.min,...low];
  if(limits.some((v,i)=>!finite(v)||(i>0&&v>limits[i-1])))return null;
  const thresholds:MetricResult["thresholds"]=limits.map((min,i)=>({score:tiers[i],min,max:null}));
  thresholds.push({score:58,min:null,max:null});
  return {score:choose(value,thresholds),value,corridor:c,rule:kind==="LRA"?"LRA_DIRECTIONAL_V2":"PLR_DIRECTIONAL_V2",
    departureIqr:Math.max(0,(c.min-value)/c.iqr),upperTailProtected:value>c.max,thresholds};
}
export type MeasurementInput={bandPowerSharePct:readonly number[]|null;loudnessRangeLu:number|null;crestFactorDb:number|null;integratedLufs:number|null;samplePeakDbfs:number|null};
export type CalculatedScores={spectralMatch:MetricResult|null;dynamicVariety:MetricResult|null;transientPunch:MetricResult|null;crestDiagnostic:MetricResult|null};
export function calculateMeasuredScores(m:MeasurementInput,model:ReferenceModel):CalculatedScores {
  const d=spectralDistance(m.bandPowerSharePct,model.bands);
  const s=d?scoreDistance(d.distance,model.distance):null;
  const plr=finite(m.samplePeakDbfs)&&finite(m.integratedLufs)?m.samplePeakDbfs-m.integratedLufs:null;
  return {spectralMatch:s&&d?{...s,bandShares:[...m.bandPowerSharePct!],bandZ:d.z,bandCorridors:model.bands!}:null,
    dynamicVariety:finite(m.loudnessRangeLu)&&m.loudnessRangeLu>=0?scoreScalar(m.loudnessRangeLu,model.lra):null,
    transientPunch:scoreScalar(plr,model.plr),
    crestDiagnostic:finite(m.crestFactorDb)&&m.crestFactorDb>=0?scoreScalar(m.crestFactorDb,model.crest):null};
}
export function calculateMeasuredScoresV2(m:MeasurementInput,model:ReferenceModel):CalculatedScores {
  const historical=calculateMeasuredScores(m,model);
  const plr=finite(m.samplePeakDbfs)&&finite(m.integratedLufs)?m.samplePeakDbfs-m.integratedLufs:null;
  return {...historical,dynamicVariety:scoreDirectional(m.loudnessRangeLu,model.lra,"LRA"),
    transientPunch:scoreDirectional(plr,model.plr,"PLR")};
}
// File format eligibility is conservative: extension alone is not proof of MP3.
// Check consecutive MPEG Layer III frames after an optional ID3v2 tag.
// Free-format or malformed inputs remain listening estimates. No PCM/DSP change.
// N4: search at most 4 KiB after the optional ID3v2 tag. The rate is observed
// in two consecutive consistent headers, not verified for the entire file.
export function readMeasuredMp3FrameSampleRate(bytes:Uint8Array):number|null {
  if(bytes.length<8||bytes.length>24*1024*1024)return null;
  let start=0;
  if(bytes[0]===73&&bytes[1]===68&&bytes[2]===51){
    if(bytes.length<10||bytes[3]<2||bytes[3]>4||Array.from(bytes.slice(6,10)).some(b=>b>127))return null;
    start=10+bytes[6]*2097152+bytes[7]*16384+bytes[8]*128+bytes[9]+(bytes[3]===4&&(bytes[5]&16)?10:0);
  }
  const header=(i:number)=>{
    if(i+4>bytes.length||bytes[i]!==255||(bytes[i+1]&224)!==224)return null;
    const version=(bytes[i+1]>>3)&3,layer=(bytes[i+1]>>1)&3,rateIndex=(bytes[i+2]>>2)&3,bitrateIndex=bytes[i+2]>>4;
    if(version===1||layer!==1||rateIndex===3||bitrateIndex===0||bitrateIndex===15)return null;
    const rate=[44100,48000,32000][rateIndex]/(version===3?1:version===2?2:4);
    const kb=(version===3?[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320]:[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160])[bitrateIndex];
    return {version,rate,length:Math.floor((version===3?144000:72000)*kb/rate)+((bytes[i+2]>>1)&1)};
  };
  for(let i=start;i<Math.min(start+4096,bytes.length-4);i++){
    const a=header(i);if(!a)continue;
    const b=header(i+a.length);
    if(b&&a.version===b.version&&a.rate===b.rate&&i+a.length+b.length<=bytes.length)return a.rate;
  }
  return null;
}
export function hasMeasuredMp3FrameSequence(bytes:Uint8Array):boolean {
  return readMeasuredMp3FrameSampleRate(bytes)!==null;
}
const emptyScores=():CalculatedScores=>({spectralMatch:null,dynamicVariety:null,transientPunch:null,crestDiagnostic:null});
export type MeasuredCandidate={
  version:MeasuredPolicyVersion; referenceVersion:typeof AURALIS_REFERENCE_VERSION;
  family:ReferenceFamily|null; referenceCount:number; distanceFoldCount:number;
  formatEligible:boolean; encodedBytes:number|null; estimatedEncodedBitrateBps:number|null;
  mp3FrameHeaderSampleRateHz:number|null;
  reason:string; results:CalculatedScores; referenceResults?:CalculatedScores; loudness:{integratedLufs:number|null;samplePeakDbfs:number|null;corridor:Corridor|null;scoringImpact:"NONE"}|null;
};
export function buildMeasuredCandidate(vibe:unknown,raw:unknown,encodedBytes:unknown,formatEligible:boolean,frameHeaderRate:unknown=null,version:MeasuredPolicyVersion=MEASURED_SCORING_VERSION):MeasuredCandidate {
  const family=resolveMeasuredFamily(vibe), rows=AURALIS_REFERENCE_V1.filter(r=>r.family===family);
  const m=validateAuralisNarrativeMeasurements(raw);
  const bytes=Number.isSafeInteger(encodedBytes)&&Number(encodedBytes)>0&&Number(encodedBytes)<=24*1024*1024?Number(encodedBytes):null;
  const eligible=formatEligible===true&&bytes!==null;
  const model=buildReferenceModel(rows);
  const reason=!eligible?"UNSUPPORTED_OR_UNBOUND_MP3":!family?"UNRESOLVED_REFERENCE_FAMILY":!model?"REFERENCE_DATA_LIMITED":
    !m?"MEASUREMENT_UNAVAILABLE":"REFERENCE_COMPARISON";
  const historical=eligible&&m&&model?calculateMeasuredScores(m,model):emptyScores();
  return {version,referenceVersion:AURALIS_REFERENCE_VERSION,
    family,referenceCount:rows.length,distanceFoldCount:model?.distanceFoldCount??0,
    formatEligible:eligible,encodedBytes:bytes,estimatedEncodedBitrateBps:eligible&&m?bytes!*8/(m.sampleCount/m.sampleRate):null,
    mp3FrameHeaderSampleRateHz:eligible&&finite(frameHeaderRate)&&[8000,11025,12000,16000,22050,24000,32000,44100,48000].includes(frameHeaderRate)?frameHeaderRate:null,
    reason,results:version===MEASURED_SCORING_V2&&eligible&&m&&model?calculateMeasuredScoresV2(m,model):historical,
    ...(version===MEASURED_SCORING_V2?{referenceResults:historical}:{}),
    loudness:eligible&&m?{integratedLufs:m.integratedLufs,samplePeakDbfs:m.samplePeakDbfs,corridor:model?.loudness??null,scoringImpact:"NONE"}:null};
}
const paths={
  spectralMatch:"subMetricsCall1.spectralMatch",
  dynamicVariety:"subMetricsCall1.dynamicVariety",
  transientPunch:"subMetricsCall3.instrumentalStagingSubs.transientPunch"
} as const;
export type MetricKey=keyof typeof paths;
export type MeasuredMetricAudit={path:string;authority:"MEASURED"|"MEASURED_CONFIRMED"|"LISTENING_ESTIMATE"|"LISTENING_PRESERVED"|"LISTENING_ONLY"|"NOT_APPLICABLE"|"UNAVAILABLE";reason:string;
  rawMeasuredTier:MeasuredTier|null;finalContribution:number|null;result:MetricResult|null;
  geminiTier:string|null;geminiMappedScore:number|null;geminiEvidenceScore:number|null;
  geminiEvidenceStatus:string|null;geminiCommentary:string;measuredCommentary:string|null;
  referenceResult?:MetricResult|null; actualContributionChange?:number|null;
  measurementConfidence?:"VALIDATED"|"UNAVAILABLE"; audibleWeaknessCorroborated?:boolean;
  decisionAssessmentStatus?:string; measurementAloneFloor?:number; conflict?:boolean;
};
type AuthorityDecision={authority:MeasuredMetricAudit["authority"];final:number|null;reason:string;status:string;
  audibleWeaknessCorroborated:boolean;conflict:boolean};
// C3/C4: accepted findings have already passed source/lyric dependency review.
// Reuse the listening severity ceilings rather than infer semantics from words or reparse raw provider evidence.
export function reconcileMeasuredAuthority(key:MetricKey,measured:MeasuredTier|null,prior:number|null,priorStatus:string|null,
  acceptedWeaknesses:unknown):AuthorityDecision {
  const listening=finite(prior)&&canonical.has(prior)&&["SUPPORTED","LIMITED_EVIDENCE"].includes(priorStatus??"");
  const supported=listening&&priorStatus==="SUPPORTED";
  const weaknessReview=checkMetricEvidence({score:96,weaknesses:acceptedWeaknesses},()=>true,true);
  const severity=weaknessReview.score??96;
  const corroborated=severity<85;
  const decision=(authority:AuthorityDecision["authority"],final:number|null,reason:string,status:string,confirmed=false,conflict=false):AuthorityDecision=>
    ({authority,final,reason,status,audibleWeaknessCorroborated:confirmed,conflict});
  if(measured===null||!tiers.includes(measured))return listening?decision("LISTENING_ONLY",prior,"MEASUREMENT_UNAVAILABLE",priorStatus!,corroborated):
    decision("UNAVAILABLE",null,"LISTENING_AND_MEASUREMENT_UNAVAILABLE","UNAVAILABLE");
  if(supported&&prior!<85)return decision("LISTENING_PRESERVED",prior,"SUPPORTED_ADVERSE_LISTENING_PRESERVED","SUPPORTED",measured<85&&corroborated,measured!==prior);
  if(supported&&prior===96&&measured===93&&severity>=93)
    return decision("MEASURED_CONFIRMED",96,"REFERENCE_TIER_AGREEMENT","MEASURED");
  const floor=key==="spectralMatch"?85:79;
  let final:number=measured, reason="MEASURED_PROFESSIONAL_RANGE", confirmed=false, status="MEASURED";
  if(measured<85){
    if(corroborated){
      final=Math.max(measured,severity);
      reason="MEASURED_ADVERSE_SEVERITY_CORROBORATED";
      confirmed=true;
    }else{
      final=Math.max(measured,floor);
      reason=key==="spectralMatch"?"SPECTRAL_DEPARTURE_NOT_CONFIRMED_BY_LISTENING":"MEASURED_ADVERSE_NOT_CONFIRMED_BY_LISTENING";
      status="LIMITED_EVIDENCE"; // confident meter, not confirmed audible defect
    }
  }
  // Professional-range measurement is authoritative unless the supported adverse
  // listening branch above applies. All accepted listening findings remain in the audit.
  if(supported&&prior===96&&measured!==93){
    final=Math.min(final,93);reason="REFERENCE_TIER_DISAGREEMENT; "+reason;
  }
  const conflict=!!(supported&&prior!==measured);
  return decision(confirmed?"MEASURED_CONFIRMED":"MEASURED",final,reason,status,corroborated&&confirmed,conflict);
}
export type EncodingDisclosure={
  estimatedEncodedBitrateBps:number|null;
  referenceEstimatedBitrateRangeBps:{min:number;max:number}|null;
  referenceSourceRateStatus:"UNVERIFIED";
  sourceRateStatus:"UNVERIFIED";
  sourceSampleRateHz:null;
  verifiedMp3FrameHeaderSampleRateHz:number|null;
  decodedSampleRateHz:number|null;
  flags:("ESTIMATED_BITRATE_OUTSIDE_REFERENCE_RANGE"|"ESTIMATED_BITRATE_BELOW_200_KBPS"|"MP3_FRAME_HEADER_RATE_BELOW_44100_HZ")[];
  scoringImpact:"NONE";
};
// N3: informational only. Neither bitrate nor either rate field changes a tier.
// The current lineage adapter verifies WAV source rates only, not MP3. A rate
// observed in two validated MP3 frame headers is not a full-file lineage proof.
export function buildEncodingDisclosure(candidate:MeasuredCandidate|null,decodedRate:unknown):EncodingDisclosure {
  const rows=AURALIS_REFERENCE_V1.filter(r=>r.family===candidate?.family);
  const rates=rows.map(r=>r.estimatedEncodedBitrateBps);
  const range=rates.length?{min:Math.min(...rates),max:Math.max(...rates)}:null;
  const bitrate=candidate?.estimatedEncodedBitrateBps??null;
  const headerRate=candidate?.mp3FrameHeaderSampleRateHz??null;
  const flags:EncodingDisclosure["flags"]=[];
  if(bitrate!==null&&range&&(bitrate<range.min||bitrate>range.max))flags.push("ESTIMATED_BITRATE_OUTSIDE_REFERENCE_RANGE");
  if(bitrate!==null&&bitrate<200000)flags.push("ESTIMATED_BITRATE_BELOW_200_KBPS");
  if(headerRate!==null&&headerRate<44100)flags.push("MP3_FRAME_HEADER_RATE_BELOW_44100_HZ");
  return {estimatedEncodedBitrateBps:bitrate,referenceEstimatedBitrateRangeBps:range,
    referenceSourceRateStatus:"UNVERIFIED",sourceRateStatus:"UNVERIFIED",sourceSampleRateHz:null,
    verifiedMp3FrameHeaderSampleRateHz:headerRate,
    decodedSampleRateHz:candidate&&finite(decodedRate)?decodedRate:null,flags,scoringImpact:"NONE"};
}
export function describeEncodingDisclosure(e:EncodingDisclosure):string {
  const bitrate=e.estimatedEncodedBitrateBps===null?"unavailable":(e.estimatedEncodedBitrateBps/1000).toFixed(1)+" kbps (estimated from encoded bytes and decoded duration; includes metadata)";
  const range=e.referenceEstimatedBitrateRangeBps;
  const notes=[
    "Encoding (informational only): "+bitrate+".",
    range?"Reference family estimated bitrate range "+(range.min/1000).toFixed(1)+"–"+(range.max/1000).toFixed(1)+" kbps.":"",
    "Full-file MP3 source sample rate unverified; reference source rates also unverified.",
    e.verifiedMp3FrameHeaderSampleRateHz===null?"Validated MP3 header rate unavailable.":"Rate declared in two validated consecutive MP3 frame headers: "+e.verifiedMp3FrameHeaderSampleRateHz+" Hz (not full-file verification).",
    e.decodedSampleRateHz===null?"Decoded PCM rate unavailable.":"Decoded PCM rate: "+e.decodedSampleRateHz+" Hz (not the source rate).",
    e.flags.includes("ESTIMATED_BITRATE_OUTSIDE_REFERENCE_RANGE")?"Outside observed reference encoding range.":"",
    e.flags.includes("ESTIMATED_BITRATE_BELOW_200_KBPS")?"Estimated bitrate below 200 kbps.":"",
    e.flags.includes("MP3_FRAME_HEADER_RATE_BELOW_44100_HZ")?"Observed MP3 header rate below 44.1 kHz.":"",
    "No scoring adjustment."
  ];
  return notes.filter(Boolean).join(" ");
}
export type MeasuredScoringReport={version:MeasuredPolicyVersion;referenceVersion:typeof AURALIS_REFERENCE_VERSION;
  family:ReferenceFamily|null;referenceCount:number;distanceFoldCount:number;reason:string;
  estimatedEncodedBitrateBps:number|null;measurementMethods:typeof AURALIS_REFERENCE_METHODS;
  encodingDisclosure?:EncodingDisclosure;
  guardIqr:number;metrics:Record<MetricKey,MeasuredMetricAudit>;
  referenceReleaseYears?:{min:number;max:number}|null;
  crestDiagnostic:MetricResult|null;loudness:MeasuredCandidate["loudness"];identity:"BROWSER_PCM_AND_SERVER_ENCODED_BINDING"|"UNAVAILABLE"};
const bandLabels=["20–60 Hz","60–250 Hz","250–500 Hz","500 Hz–2 kHz","2–6 kHz","6–11 kHz","11–20 kHz"];
function describe(key:MetricKey,result:MetricResult,family:ReferenceFamily,n:number):string {
  const label=family==="ROCK"?"Rock":family==="COUNTRY"?"Country":family;
  const match=result.score===93?"matches the core of the professional reference distribution":
    result.score>=85?"falls within the broad reference corridor or its protective margin":"departs from the observed professional reference corridor";
  const prefix="Measured — "+label+" ("+n+" professional references): ";
  let detail="";
  if(key==="spectralMatch"){
    const z=result.bandZ!,i=z.reduce((best,v,j)=>Math.abs(v)>Math.abs(z[best])?j:best,0);
    detail="Seven-band distance "+result.value.toFixed(3)+" "+match+". Largest standardized difference: "+bandLabels[i]+
      " share "+result.bandShares![i].toFixed(2)+"% versus reference median "+result.bandCorridors![i].median.toFixed(2)+"%.";
  }else{
    detail=(key==="dynamicVariety"?"Gated loudness range ":"Peak-to-loudness (transient headroom) ")+result.value.toFixed(2)+
      (key==="dynamicVariety"?" LU":" dB")+"; reference observed range "+result.corridor.min.toFixed(2)+"–"+result.corridor.max.toFixed(2)+". "+
      (result.upperTailProtected?"The upper-tail protection applies.": "This "+match+".");
    if(key==="transientPunch")detail+=" Sample peak minus integrated LUFS, not true peak or perceived punch.";
  }
  return prefix+detail+" Reference conformance is not an audible defect or artistic-quality verdict.";
}
function referenceReleaseYears(family:ReferenceFamily|null):{min:number;max:number}|null {
  const years=AURALIS_REFERENCE_V1.filter(r=>r.family===family).map(r=>r.releaseYear);
  return years.length?{min:Math.min(...years),max:Math.max(...years)}:null;
}
function describeV2(key:MetricKey,result:MetricResult,reference:MetricResult|null,family:ReferenceFamily,n:number,decision:AuthorityDecision,prior:number|null):string {
  const era=referenceReleaseYears(family);
  const measured=key==="spectralMatch"?"Seven-band distance "+result.value.toFixed(3)+
    "; signed standardized relative power-share departures: "+result.bandZ!.map((z,i)=>bandLabels[i]+" "+(z>=0?"+":"")+z.toFixed(2)).join(", ")+". Relative shares are not absolute band powers.":
    (key==="dynamicVariety"?"Gated loudness range "+result.value.toFixed(2)+" LU":"Sample peak minus integrated loudness "+result.value.toFixed(2)+" dB (PLR; not true peak or perceived punch)")+
    ". Directional lower-tail engineering candidate; greater values are not automatically penalized.";
  return "Auralis measured — "+family+" ("+n+" professional recordings"+(era?", release years "+era.min+"–"+era.max+"; not mastering dates":"")+"): "+measured+
    " Historical reference-conformance tier "+(reference?.score??"unavailable")+"; v2 measured candidate "+result.score+
    "; evidence-reviewed listening "+(prior??"unavailable")+"; final "+(decision.final??"unavailable")+
    "; authority "+decision.authority+"; "+decision.reason.replaceAll("_"," ")+". "+
    (decision.conflict?"Measured candidate and supported listening assessment disagree; retained listening evidence is shown separately. ":"")+
    (decision.status==="LIMITED_EVIDENCE"?"Measured departure; audible weakness not confirmed by listening. ":"")+
    "Engineering policy thresholds are not perceptual quality boundaries.";
}

// Report-only numerical lane: reference conformance, not musical quality.
// No listening evidence, tiers, applicability of a source-specific listening
// metric, or provider call success is used to establish whole-master measurements.
// Existing official quality contributions and their safeguards are untouched.
const technicalLabels:Record<MetricKey,string>={
 spectralMatch:"Spectral reference alignment",
 dynamicVariety:"Delivered dynamic range (gated LRA)",
 transientPunch:"Peak-to-loudness relationship (PLR)"
};
const technicalKeys=Object.keys(technicalLabels) as MetricKey[];
export const TECHNICAL_REFERENCE_TITLE="Auralis technical reference conformance";
export const TECHNICAL_REFERENCE_DISCLOSURE="Equal-weight mean of the three raw reference tiers, rounded once. All three are required. Observed held-out results across the 30 professional reference recordings range from 86 to 93. Not an overall mix-quality, audible-defect or streaming-readiness score; no contribution to existing YSS scores.";
export type TechnicalReferenceAssessment={
 version:typeof TECHNICAL_REFERENCE_VERSION; measuredPolicy:typeof MEASURED_SCORING_V2;
 referenceVersion:typeof AURALIS_REFERENCE_VERSION; identity:MeasuredScoringReport["identity"];
 family:ReferenceFamily|null; referenceCount:number; releaseYears:{min:number;max:number}|null;
 reason:string; summary:number|null; scoringImpact:"NONE";
 metrics:Record<MetricKey,{tier:MeasuredTier|null;value:number|null;detail:string}>;
};
function buildTechnicalReferenceAssessment(candidate:MeasuredCandidate|null,family:ReferenceFamily|null,reason:string):TechnicalReferenceAssessment {
 const count=AURALIS_REFERENCE_V1.filter(r=>r.family===family).length;
 const metrics={} as TechnicalReferenceAssessment["metrics"];
 for(const key of technicalKeys){
  const r=candidate?.results[key];
  const valid=!!(r&&family&&tiers.includes(r.score)&&finite(r.value));
  metrics[key]=valid?{tier:r!.score,value:r!.value,detail:describe(key,r!,family!,count)}:
    {tier:null,value:null,detail:"Verified reference comparison unavailable."};
 }
 const scores=technicalKeys.map(k=>metrics[k].tier);
 return {version:TECHNICAL_REFERENCE_VERSION,measuredPolicy:MEASURED_SCORING_V2,referenceVersion:AURALIS_REFERENCE_VERSION,
  identity:candidate?"BROWSER_PCM_AND_SERVER_ENCODED_BINDING":"UNAVAILABLE",family,referenceCount:count,releaseYears:referenceReleaseYears(family),
  reason,summary:scores.every(finite)?Math.round(scores.reduce<number>((sum,n)=>sum+n!,0)/3):null,scoringImpact:"NONE",metrics};
}

// Shared saved-report view for both screens and Excel. Never reconstruct a
// historical report with today's references or manufacture a missing score.
export type TechnicalReferenceRow={label:string;value:number|string;detail:string;kind:"summary"|"component"|"fact"|"listening"};
export function technicalReferenceReportRows(c:any):TechnicalReferenceRow[] {
 if(!usesIndependentTechnicalReference(c)||c.calibrationAudit.technicalFinalization!=="COMPLETE_R1")return [];
 const r=c.technicalReferenceAssessment as TechnicalReferenceAssessment|undefined;
 const saved=c.measuredScores as MeasuredScoringReport|undefined;
 const supported=r?.version===TECHNICAL_REFERENCE_VERSION&&r.measuredPolicy===MEASURED_SCORING_V2&&r.referenceVersion===AURALIS_REFERENCE_VERSION&&
  r.scoringImpact==="NONE"&&saved?.version===r.measuredPolicy&&saved.referenceVersion===r.referenceVersion&&
  r.identity===saved.identity&&r.family===saved.family&&r.referenceCount===saved.referenceCount;
 const bound=supported&&r!.identity==="BROWSER_PCM_AND_SERVER_ENCODED_BINDING"&&!!validateAuralisNarrativeMeasurements(c.auralisNarrativeMeasurements);
 const values=technicalKeys.map(k=>{
  const m=r?.metrics?.[k],raw=saved?.metrics?.[k]?.result;
  return bound&&m&&raw&&tiers.includes(m.tier as MeasuredTier)&&m.tier===raw.score&&m.value===raw.value&&finite(m.value)&&typeof m.detail==="string"?m:null;
 });
 const computed=values.every(Boolean)?Math.round(values.reduce((sum,m)=>sum+m!.tier!,0)/3):null;
 const summary=computed!==null&&r?.summary===computed?computed:null;
 const rows:TechnicalReferenceRow[]=[
  {label:TECHNICAL_REFERENCE_TITLE,value:summary??"Unavailable",kind:"summary",
   detail:TECHNICAL_REFERENCE_DISCLOSURE+" "+(supported?(r!.family??"Unresolved family")+" · "+r!.referenceCount+" reference recordings"+(r!.releaseYears?"; release years "+r!.releaseYears.min+"–"+r!.releaseYears.max+" (not mastering dates)":"")+". "+(bound?"Bound browser PCM and encoded upload; not independent server DSP.":"Verified source binding unavailable.")+" "+(describeTechnicalReferenceSelection(c)??"Reference selection unavailable.")+" "+r!.reason:"Saved reference assessment missing or inconsistent.")},
  ...technicalKeys.map((k,i):TechnicalReferenceRow=>({label:technicalLabels[k],value:values[i]?.tier??"Unavailable",detail:values[i]?.detail??"Verified reference comparison unavailable.",kind:"component"}))
 ];
 const f=c.technicalAuthorityFindings as TechnicalAuthorityFindings|undefined;
 // Numeric reference availability and factual measurement availability are
 // distinct (e.g. a verified Folk master has no approved reference population).
 if(bound&&f?.identity===r!.identity&&f.source==="BOUND_WORKER_MEASUREMENTS"){
  for(const [label,detail] of [["Localized tonal observations",f.localSpectrum],["Spectral distribution",f.spectral],["Low-band stereo compatibility",f.stereo],["Signal and dynamics",f.dynamics],["Temporal intensity",f.trajectory]]){
   if(typeof detail==="string")rows.push({label,value:"Measured observation",detail,kind:"fact"});
  }
  for(const detail of technicalSpectralObservationRows(c).slice(1))rows.push({label:"Reference band comparison",value:"Diagnostic only",detail,kind:"fact"});
  if(saved?.encodingDisclosure)rows.push({label:"Encoding",value:"Informational only",detail:describeEncodingDisclosure(saved.encodingDisclosure),kind:"fact"});
 }else rows.push({label:"Engineering observations",value:"Unavailable",detail:"No verified, bound technical facts for this report.",kind:"fact"});
 // Preserve main concerns without granting them measured authority. Even a high
 // reference-conformance score must not hide an unresolved perceptual concern.
 for(const row of technicalMainNarrativeRows(c).filter(x=>x.path.startsWith("mixQuality")||x.path.startsWith("performance")||x.path==="scores.overallProduction"))
  rows.push({label:"Gemini main-pass listening: "+row.path,value:"Unreconciled listening context",detail:row.commentary,kind:"listening"});
 return rows;
}

// Presentation-only helpers. The range is the observed held-out result of the
// frozen 30-recording reference study, not a universal quality target.
export const TECHNICAL_REFERENCE_OBSERVED_RANGE="86–93 across 30 held-out professional reference recordings";
export const technicalMetricDisplayLabels:Record<string,string>={
 "Spectral reference alignment":"Tonal balance vs. professional references",
 "Delivered dynamic range (gated LRA)":"Loud-to-soft range (LRA)",
 "Peak-to-loudness relationship (PLR)":"Punch headroom (PLR)"
};
export function reportPlainText(value:string):string {
 return value.replace(/\b(?:LIMITED_EVIDENCE|PROVISIONAL(?: ESTIMATE)?|provisional(?: estimate)?)\b/gi,"Estimated")
  .replace(/\bMEASURED_CONFIRMED\b/g,"Measured with listening corroboration")
  .replace(/\bLISTENING_PRESERVED\b/g,"Listening result retained")
  .replace(/\bLISTENING_(?:ONLY|ESTIMATE)\b/g,"Listening assessment")
  .replace(/\bNOT_APPLICABLE\b/g,"Not applicable").replace(/\bDIAGNOSTIC_ONLY\b/g,"Diagnostic only")
  .replace(/\bUNAVAILABLE\b/g,"Unavailable").replace(/\bSUPPORTED\b/g,"Confirmed")
  .replace(/\bMEASURED\b/g,"Measured").replace(/\bscoringImpact\s*[:=]?\s*NONE\b/g,"No score adjustment")
  .replace(/\bBROWSER_PCM_AND_SERVER_ENCODED_BINDING\b/g,"Verified browser audio and uploaded file")
  .replace(/\bBOUND_WORKER_MEASUREMENTS\b/g,"Verified audio measurements")
  .replace(/\b([A-Z]+(?:_[A-Z0-9]+)+)\b/g,word=>word.toLowerCase().replaceAll("_"," "));
}
const displayAt=(c:any,path:string)=>path.split(".").reduce((v,k)=>v?.[k],c);
export function officialMeasurementBadge(c:any,path:string):string|null {
 if(!technicalReferenceReportRows(c).length)return null;
 const key=technicalKeys.find(k=>paths[k]===path);
 if(!key)return null;
 const saved=c.measuredScores as MeasuredScoringReport|undefined,a=saved?.metrics?.[key],m=displayAt(c,path);
 const row=c.calibrationAudit?.metrics?.[path];
 const view=getCalibrationMetricPresentation(c,path,m?.score);
 if(saved?.version!==MEASURED_SCORING_V2||saved.referenceVersion!==AURALIS_REFERENCE_VERSION||saved.identity!=="BROWSER_PCM_AND_SERVER_ENCODED_BINDING"||!validateAuralisNarrativeMeasurements(c.auralisNarrativeMeasurements)||
    !a||a.path!==path||!a.result||a.rawMeasuredTier!==a.result.score||!finite(a.result.value)||a.measurementConfidence!=="VALIDATED"||
    m?.technicalListeningConflict||row?.originalApplicable!==true||m?.applicable===false||
    m?.measurementAuthority!==a.authority||a.decisionAssessmentStatus!==row?.assessmentStatus||row?.contribution!==a.finalContribution||!tiers.includes(a.rawMeasuredTier as MeasuredTier)||view.status!=="SUPPORTED"||view.score===null||view.score!==a.finalContribution)return null;
 return a.authority==="MEASURED"?"Measured by Auralis"+(a.conflict?" (listening differed)":""):a.authority==="MEASURED_CONFIRMED"?"Measured by Auralis + listening":null;
}
export function reportMetricPathForLabel(label:string):string|undefined {
 const key=technicalKeys.find(k=>label.split(" (")[0]===({spectralMatch:"Spectral Match",dynamicVariety:"Dynamic Variety",transientPunch:"Transient Punch"}[k]));
 return key?paths[key]:undefined;
}
export function reportCorrections(c:any):{observation:string;location:string;consequence:string;impact:string}[] {
 if(!technicalReferenceReportRows(c).length)return [];
 const order=["MINOR","NOTICEABLE","MATERIAL","SEVERE"],severity=["MINOR_ISOLATED","NOTICEABLE_LIMITED","RECURRING","STRUCTURAL"],recurrence=["ISOLATED","REPEATED","THROUGHOUT"];
 const findings:{observation:string;location:string;consequence:string;impact:string;severity:string;recurrence:string}[]=[];
 for(const row of Object.values(c.calibrationAudit.metrics??{}) as MetricAudit[]){
  if(!row||typeof row.path!=="string")continue;
  const match=row.path.match(/^subMetricsCall([123])\./),m=displayAt(c,row.path);
  if(!match||row.call!==Number(match[1])||row.originalApplicable!==true||!(["MEASURED","SUPPORTED"].includes(row.assessmentStatus??""))||
    c["subMetricsCall"+row.call+"Failed"]||c.calibrationAudit.callFailures?.[row.call]||!m||m.applicable===false||
    m.scoringStatus==="DIAGNOSTIC_ONLY"||m.technicalListeningConflict||m.calibrationUnconfirmedMentions?.length||
    m.calibrationAssessmentStatus!==row.assessmentStatus||Object.values(c.measuredScores?.metrics??{}).some((a:any)=>a?.path===row.path&&a.conflict)||getCalibrationMetricPresentation(c,row.path,m.score).status!=="SUPPORTED")continue;
  // Revalidate only previously accepted evidence; no raw prose/diagnostics can create a correction.
  const checked=checkMetricEvidence({...m,strengths:[],weaknesses:m.acceptedWeaknesses},()=>true,true);
  for(const e of checked.weaknesses)if(e.impact&&e.severity&&e.recurrence) findings.push({...e,impact:e.impact,severity:e.severity,recurrence:e.recurrence});
 }
 const key=(v:string)=>v.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
 const seen=new Set<string>();
 return findings.sort((a,b)=>order.indexOf(b.impact)-order.indexOf(a.impact)||severity.indexOf(b.severity)-severity.indexOf(a.severity)||recurrence.indexOf(b.recurrence)-recurrence.indexOf(a.recurrence)||key(a.location+a.observation).localeCompare(key(b.location+b.observation)))
  .filter(f=>{const k=key(f.observation)+"|"+key(f.location);if(seen.has(k))return false;seen.add(k);return true;}).slice(0,3);
}
// Full measured commentary is preserved in the closed provenance section;
// the official subscore row does not repeat its raw reference tier.
export function reportMeasuredListening(c:any,path:string):string {
 const m=displayAt(c,path);
 if(getCalibrationMetricPresentation(c,path,m?.score).status!=="SUPPORTED"||m?.technicalListeningConflict)return "Listening assessment not confirmed; see Details & provenance.";
 const observations=[...(m?.acceptedWeaknesses??[]),...(m?.acceptedStrengths??[])].filter(e=>e&&typeof e.location==="string"&&typeof e.observation==="string");
 return observations.length?"Listening observations: "+observations.map(e=>e.location+": "+e.observation).join("; "):"No corroborated specific listening observation retained.";
}

// Production Excel provenance export uses the exact same row contract as the UI.
export function appendTechnicalReferenceProvenance(c:any,worksheet:Worksheet):void {
 const rows=technicalReferenceReportRows(c);
 if(!rows.length)return;
 worksheet.addRow({path:"Independent technical reference policy",changes:JSON.stringify(c.technicalReferenceAssessment??null)});
 for(const row of rows)worksheet.addRow({path:row.label,finalScore:row.value,assessmentStatus:row.kind,changes:row.detail}).alignment={wrapText:true,vertical:"top"};
}

const at=(c:any,path:string)=>path.split(".").reduce((v,k)=>v?.[k],c);
/** Finalize once, only on a fresh normal response selected by the server's default-OFF policy.
 * The server hashes the upload and validates the numeric packet; it cannot independently
 * attest browser PCM. The actual browser Worker packet and lineage must match before
 * a proposal becomes a score. This is not server-side independent DSP or anti-tampering. */
export function finalizeMeasuredScoring(c:any,file:{name:string;size:number}|null,localPacket:unknown,lineage:unknown):boolean {
  const version=c?.calibrationAudit?.version;
  if((version!==MEASURED_SCORING_VERSION&&version!==MEASURED_SCORING_V2)||c.measuredScores)return false;
  const v2=version===MEASURED_SCORING_V2;
  const server=c.measuredScoringCandidate as MeasuredCandidate|undefined;
  delete c.measuredScoringCandidate;
  const m=validateAuralisNarrativeMeasurements(c.auralisNarrativeMeasurements);
  const p=localPacket as any,l=lineage as any;
  const local=validateAuralisNarrativeMeasurements(p?.measurements);
  const bound=!!(file&&/\.mp3$/i.test(file.name)&&server?.formatEligible===true&&server.encodedBytes===file.size&&
    m&&local&&JSON.stringify(m)===JSON.stringify(local)&&/^[a-f0-9]{64}$/.test(p?.encodedSha256??"")&&
    l?.status==="VERIFIED"&&l.pcmIdentityStatus==="VERIFIED"&&l.encodedSha256Status==="CAPTURED_PRIVATE"&&l.sourceFormat==="UNVERIFIED"&&
    l.workerSampleRate===m.sampleRate&&l.workerSamples===m.sampleCount&&l.workerChannels===m.channelCount&&
    l.decodedSampleRate===m.sampleRate&&l.decodedSamples===m.sampleCount&&l.decodedChannels===m.channelCount);
  // N2: retain the existing MP3 lineage contract. Any future verified MP3
  // source format must be reviewed explicitly; do not silently loosen identity.
  // Server-observed frame rate is informational; it is not a PCM identity gate.
  const technical=usesTechnicalAuthority(c);
  const selection=technical?c.technicalReferenceSelection:null;
  const validSelection=technical&&selection&&JSON.stringify(selectTechnicalReference(selection.detected,selection.source==="USER"?selection.selected:null))===JSON.stringify(selection);
  const referenceVibe=technical?(validSelection?selection.selected:null):c.vibe;
  const candidate=bound?buildMeasuredCandidate(referenceVibe,m,file!.size,true,server?.mp3FrameHeaderSampleRateHz,version):null;
  const accepted=!!(candidate&&(!technical||validSelection)&&server?.version===version&&server.referenceVersion===AURALIS_REFERENCE_VERSION&&
    JSON.stringify(candidate)===JSON.stringify(server));
  const reason=accepted?candidate!.reason:server?.referenceVersion!==AURALIS_REFERENCE_VERSION?"REFERENCE_VERSION_OR_SERVER_POLICY_UNAVAILABLE":
    bound?"SERVER_BROWSER_OR_GENRE_MISMATCH":server?.formatEligible?"VERIFIED_LOCAL_PACKET_UNAVAILABLE":"UNSUPPORTED_OR_UNBOUND_MP3";
  const family=resolveMeasuredFamily(referenceVibe), n=AURALIS_REFERENCE_V1.filter(r=>r.family===family).length;
  if(usesIndependentTechnicalReference(c)){
    c.technicalReferenceAssessment=buildTechnicalReferenceAssessment(accepted?candidate:null,family,reason);
  }
  const audit={} as Record<MetricKey,MeasuredMetricAudit>;
  for(const key of Object.keys(paths) as MetricKey[]){
    const path=paths[key],node=at(c,path),row=c.calibrationAudit.metrics?.[path],call=key==="transientPunch"?3:1;
    const mapped=finite(row?.mappedScore)&&canonical.has(row.mappedScore)?row.mappedScore:null;
    const prior=finite(node?.score)?node.score:null;
    const result=accepted?candidate!.results[key]:null;
    const applicable=node?.applicable!==false&&row?.originalApplicable!==false;
    const available=!!(node&&row&&row.originalApplicable===true&&mapped!==null&&c["subMetricsCall"+call+"Failed"]!==true&&applicable&&node.scoringStatus!=="DIAGNOSTIC_ONLY");
    // N1: use the already reconciled listening-calibration result, not the raw
    // Gemini tier. Preserve both supported adverse adjustments and unchanged
    // provisional estimates, including their evidence status and proposed tier.
    const listeningAvailable=available&&prior!==null&&canonical.has(prior)&&
      ["SUPPORTED","LIMITED_EVIDENCE"].includes(row.assessmentStatus)&&
      node.calibrationAssessmentStatus===row.assessmentStatus;
    if(v2){
      const referenceResult=accepted?candidate!.referenceResults?.[key]??null:null;
      const decision:AuthorityDecision=!applicable?{authority:"NOT_APPLICABLE",final:null,reason:"NOT_APPLICABLE",status:"NOT_APPLICABLE",audibleWeaknessCorroborated:false,conflict:false}:
        !available?{authority:"UNAVAILABLE",final:null,reason:"ASSESSMENT_UNAVAILABLE",status:"UNAVAILABLE",audibleWeaknessCorroborated:false,conflict:false}:
        reconcileMeasuredAuthority(key,result?.score??null,listeningAvailable?prior:null,listeningAvailable?row.assessmentStatus:null,node.acceptedWeaknesses);
      if(decision.authority==="LISTENING_ONLY")decision.reason=reason==="REFERENCE_COMPARISON"?"METRIC_OR_CORRIDOR_UNAVAILABLE":reason;
      if(technical&&node?.technicalListeningConflict&&decision.final!==null){
        if(decision.authority!=="LISTENING_PRESERVED")decision.status="LIMITED_EVIDENCE";
        decision.conflict=true;
        decision.reason+="; UNRESOLVED_MAIN_LISTENING_CONCERN";
      }
      const measuredCommentary=result&&family?describeV2(key,result,referenceResult,family,n,decision,listeningAvailable?prior:null):null;
      const originalCommentary=technical?(row?.originalCommentary??""):(typeof node?.commentary==="string"?node.commentary:"");
      audit[key]={path,authority:decision.authority,reason:decision.reason,rawMeasuredTier:result?.score??null,finalContribution:decision.final,
        result,referenceResult,geminiTier:typeof row?.originalTier==="string"?row.originalTier:null,geminiMappedScore:mapped,
        geminiEvidenceScore:prior,geminiEvidenceStatus:typeof row?.assessmentStatus==="string"?row.assessmentStatus:null,
        geminiCommentary:originalCommentary,measuredCommentary,
        actualContributionChange:listeningAvailable&&decision.final!==null?decision.final-prior!:null,
        measurementConfidence:result?"VALIDATED":"UNAVAILABLE",audibleWeaknessCorroborated:decision.audibleWeaknessCorroborated,
        decisionAssessmentStatus:decision.status,measurementAloneFloor:key==="spectralMatch"?85:79,conflict:decision.conflict};
      if(!available)continue;
      node.measurementAuthority=decision.authority;
      node.measuredReferenceFamily=result?family:null;
      node.score=decision.final;
      node.calibrationAssessmentStatus=decision.status;row.assessmentStatus=decision.status;
      node.commentary=technical?(measuredCommentary??(decision.final===null?"No confirmed spectral/dynamics listening or reference assessment is available.":"Evidence-reviewed listening assessment; measured reference unavailable."))+
        (node.technicalListeningConflict?" Main-pass listening concern remains unresolved.":"")+(describeTechnicalMainConcerns(c,path)?" "+describeTechnicalMainConcerns(c,path):"")+
        ([...(node.acceptedStrengths??[]),...(node.acceptedWeaknesses??[])].length?(usesIndependentTechnicalReference(c)?" Accepted Gemini listening observations: ":" Accepted listening observations: ")+[...(node.acceptedStrengths??[]),...(node.acceptedWeaknesses??[])].map((e:any)=>e.location+": "+e.observation).join("; "):""):
        measuredCommentary?measuredCommentary+" Evidence-reviewed listening: "+originalCommentary:
        decision.authority==="LISTENING_ONLY"?"Listening estimate ("+decision.reason+"); evidence-reviewed contribution "+decision.final+". "+originalCommentary:
          "Listening assessment unavailable; no numeric fallback contribution.";
      row.contribution=decision.final;
      row.stages.push({stage:"MEASURED_V2_AUTHORITY_FINAL",score:decision.final,applicable:true,reason:decision.reason});
      continue;
    }
    const authority=!applicable?"NOT_APPLICABLE":!available?"UNAVAILABLE":result?"MEASURED":listeningAvailable?"LISTENING_ESTIMATE":"UNAVAILABLE";
    const final=authority==="MEASURED"?result!.score:authority==="LISTENING_ESTIMATE"?prior:null;
    const measuredCommentary=authority==="MEASURED"?describe(key,result!,family!,n):null;
    const why=authority==="MEASURED"?"VALIDATED_REFERENCE_CONFORMANCE":
      authority==="LISTENING_ESTIMATE"?(reason==="REFERENCE_COMPARISON"?"METRIC_OR_CORRIDOR_UNAVAILABLE":reason):authority;
    const saved:MeasuredMetricAudit={path,authority,reason:why,rawMeasuredTier:result?.score??null,finalContribution:final,result,
      geminiTier:typeof row?.originalTier==="string"?row.originalTier:null,geminiMappedScore:mapped,
      geminiEvidenceScore:prior,geminiEvidenceStatus:typeof row?.assessmentStatus==="string"?row.assessmentStatus:null,
      geminiCommentary:typeof node?.commentary==="string"?node.commentary:"",measuredCommentary};
    audit[key]=saved;
    if(!available)continue;
    node.measurementAuthority=authority;node.measuredReferenceFamily=authority==="MEASURED"?family:null;
    node.score=final;
    if(authority==="MEASURED"){
      node.calibrationAssessmentStatus="MEASURED";row.assessmentStatus="MEASURED";
      node.commentary=measuredCommentary;
    }else if(authority==="LISTENING_ESTIMATE"){
      node.commentary="Listening estimate ("+why+"); evidence-reviewed contribution "+final+". "+saved.geminiCommentary;
    }else{
      node.calibrationAssessmentStatus="UNAVAILABLE";row.assessmentStatus="UNAVAILABLE";
      node.commentary="Listening assessment unavailable; no numeric fallback contribution.";
    }
    row.contribution=final;
    row.stages.push({stage:"MEASURED_AUTHORITY_FINAL",score:final,applicable:true,reason:why});
  }
  c.measuredScores={version,referenceVersion:AURALIS_REFERENCE_VERSION,
    ...(v2?{referenceReleaseYears:referenceReleaseYears(family)}:{}),
    family,referenceCount:n,distanceFoldCount:accepted?candidate!.distanceFoldCount:0,reason,
    estimatedEncodedBitrateBps:accepted?candidate!.estimatedEncodedBitrateBps:null,
    encodingDisclosure:buildEncodingDisclosure(accepted?candidate:null,accepted?m?.sampleRate:null),
    measurementMethods:AURALIS_REFERENCE_METHODS,guardIqr:GUARD_IQR,metrics:audit,
    crestDiagnostic:accepted?candidate!.results.crestDiagnostic:null,loudness:accepted?candidate!.loudness:null,
    identity:accepted?"BROWSER_PCM_AND_SERVER_ENCODED_BINDING":"UNAVAILABLE"} satisfies MeasuredScoringReport;
  return true;
}


// Versioned, score-inert technical facts. Only a fresh finalized bound measurement may
// create these fields; a display-only spectrum never becomes a score credential.
export type TechnicalAuthorityFindings={
 version:TechnicalAuthorityVersion; identity:MeasuredScoringReport["identity"];
 source:"BOUND_WORKER_MEASUREMENTS"|"UNAVAILABLE"; spectral:string; lowEnd:string; midrange:string; highEnd:string;
 dynamics:string; trajectory:string; stereo:string; localSpectrum:string;
 localizedDepartures:{band:string;share:number;median:number;q05?:number;q95:number;z:number;aboveQ95:boolean;belowQ05:boolean}[];
 alternativeComparisons:{family:ReferenceFamily;referenceCount:number;distance:number;rawTier:MeasuredTier;scoringImpact:"NONE";bandComparisons:{band:string;share:number;median:number;q05:number;q95:number;z:number}[]}[];
 listeningContext?:{frequencyBalance:unknown;stereoField:unknown;dominanceIssues:unknown};
};
export function buildTechnicalAuthorityFindings(c:any,localSpectrum:string|null=null):TechnicalAuthorityFindings|null {
 if(!usesTechnicalAuthority(c)||!c.measuredScores)return null;
 const identity=c.measuredScores.identity==="BROWSER_PCM_AND_SERVER_ENCODED_BINDING"?"BROWSER_PCM_AND_SERVER_ENCODED_BINDING":"UNAVAILABLE";
 const m=identity==="BROWSER_PCM_AND_SERVER_ENCODED_BINDING"?validateAuralisNarrativeMeasurements(c.auralisNarrativeMeasurements):null;
 const shares=m?.bandPowerSharePct;
 const v=(x:number|null|undefined,unit:string)=>finite(x)?x.toFixed(2)+" "+unit:"unavailable";
 const group=(indices:number[])=>shares?indices.map(i=>bandLabels[i]+": "+shares[i].toFixed(2)+"%").join("; ")+" of represented 20–20,000 Hz power.":"Measured band shares unavailable.";
 const family=c.measuredScores.family as ReferenceFamily|null;
 const result=c.measuredScores.metrics?.spectralMatch?.result as MetricResult|null;
 const localizedDepartures=m&&result?.bandShares&&result.bandCorridors&&result.bandZ?result.bandShares.map((share,i)=>({
   band:bandLabels[i],share,median:result.bandCorridors![i].median,q05:result.bandCorridors![i].q05,q95:result.bandCorridors![i].q95,z:result.bandZ![i],
   aboveQ95:share>result.bandCorridors![i].q95,belowQ05:share<result.bandCorridors![i].q05
 })): [];
 const altFamilies:ReferenceFamily[]=family==="FOLK_ACOUSTIC"?["COUNTRY","ROCK"]:family==="COUNTRY"?["ROCK"]:[];
 const alternativeComparisons:TechnicalAuthorityFindings["alternativeComparisons"]=[];
 if(shares)for(const f of altFamilies){
   const model=buildReferenceModel(AURALIS_REFERENCE_V1.filter(r=>r.family===f));
   const d=model?spectralDistance(shares,model.bands):null;
   const r=d&&model?scoreDistance(d.distance,model.distance):null;
   if(r&&model&&d)alternativeComparisons.push({family:f,referenceCount:model.referenceCount,distance:r.value,rawTier:r.score,scoringImpact:"NONE",bandComparisons:shares.map((share,i)=>({band:bandLabels[i],share,median:model.bands[i].median,q05:model.bands[i].q05,q95:model.bands[i].q95,z:d.z[i]}))});
 }
 const engineering=c.auralisEngineering;
 const stereo=m&&engineering?.metrics?.stereoObservations;
 const linkedStereo=!usesIndependentTechnicalReference(c)||!!(m?.channelCount===2&&shares&&
  c.auralisExecution?.status==="AVAILABLE"&&c.auralisExecution?.reason==="VALIDATED_ENGINEERING_EVIDENCE"&&
  classifyAuralisExecution("AVAILABLE",engineering).status==="AVAILABLE"&&
  JSON.stringify(engineering.metrics.bandPowerSharePct)===JSON.stringify(shares)&&
  Array.isArray(stereo)&&stereo.every((b:any)=>b?.totalFrames===Math.max(1,Math.floor((m.sampleCount-4096)/2048)+1)&&
    (b.validFrames===0?b.minMonoChangeDb===null&&b.maxAbsAsymmetryDb===null:
      finite(b.minMonoChangeDb)&&b.minMonoChangeDb<=1e-8&&finite(b.maxAbsAsymmetryDb)&&b.maxAbsAsymmetryDb>=0)));
 const validStereo=linkedStereo&&Array.isArray(stereo)&&stereo.length===2&&stereo.every((b:any,i:number)=>b?.label===(i===0?"20–60 Hz":"60–250 Hz")&&[b.totalFrames,b.validFrames,b.negativeFrames,b.cancellationFrames].every(n=>Number.isSafeInteger(n)&&n>=0)&&b.negativeFrames<=b.validFrames&&b.validFrames+b.cancellationFrames<=b.totalFrames);
 const stereoText=validStereo?stereo.map((b:any)=>b.label+": "+b.validFrames+" normalized stereo frames, "+b.negativeFrames+" negative correlation frames, "+b.cancellationFrames+" complete cancellation frames of "+b.totalFrames+" measured frames"+(finite(b.minMonoChangeDb)?"; minimum measured mono change "+b.minMonoChangeDb.toFixed(2)+" dB":"")+(finite(b.maxAbsAsymmetryDb)?"; maximum absolute L/R imbalance "+b.maxAbsAsymmetryDb.toFixed(2)+" dB":"")).join("; ")+". Dependent stereo measurements, not a verdict about width or defect.":m?.channelCount===1?"Mono recording; stereo fold-down not applicable.":"Validated low-band stereo observations unavailable.";
 const departures=localizedDepartures.filter(b=>b.aboveQ95||b.belowQ05).map(b=>b.band+" "+(b.aboveQ95?"above the 95th":"below the 5th")+" reference percentile ("+b.share.toFixed(2)+"% vs median "+b.median.toFixed(2)+"%)");
 return {version:c.calibrationAudit.technicalAuthorityVersion,identity,source:m?"BOUND_WORKER_MEASUREMENTS":"UNAVAILABLE",
   spectral:group([0,1,2,3,4,5,6])+(departures.length?" Localized reference departures: "+departures.join("; ")+".":"")+" Relative shares and percentile observations do not establish audible defects.",
   lowEnd:group([0,1,2])+" Source separation not established by mix measurements.",
   midrange:group([2,3,4])+" Masking and audible harshness require listening corroboration.",
   highEnd:group([4,5,6])+" Not isolated vocal-consonant evidence.",
   dynamics:"Gated LRA "+v(m?.loudnessRangeLu,"LU")+"; integrated loudness "+v(m?.integratedLufs,"LUFS")+"; sample peak "+v(m?.samplePeakDbfs,"dBFS")+" (not true peak); crest factor "+v(m?.crestFactorDb,"dB")+"; PLR "+v(finite(m?.samplePeakDbfs)&&finite(m?.integratedLufs)?m!.samplePeakDbfs!-m!.integratedLufs!:null,"dB")+". Not a perceptual quality verdict.",
   trajectory:"Peak 3-second programme window centre "+v(m?.peakTimeSec,"s")+"; peak "+v(m?.peakLufs,"LUFS")+"; opening-to-peak rise "+v(m?.openingRiseLu,"LU")+". Not evidence of artistic climax or payoff.",
   stereo:stereoText,localSpectrum:m&&localSpectrum?localSpectrum:"Detailed local spectrum unavailable or not linked to the fresh analysis.",
   localizedDepartures,alternativeComparisons};
}

// Localized measurements are reporting observations, never an additional penalty.
export function technicalSpectralObservationRows(c:any):string[] {
 const f=c?.technicalAuthorityFindings;
 if(!usesTechnicalAuthority(c)||f?.identity!=="BROWSER_PCM_AND_SERVER_ENCODED_BINDING"||f.source!=="BOUND_WORKER_MEASUREMENTS"||!validateAuralisNarrativeMeasurements(c.auralisNarrativeMeasurements))return [];
 const rows:string[]=[];
 if(typeof f.localSpectrum==="string")rows.push(f.localSpectrum);
 const format=(b:any)=>bandLabels.includes(b?.band)&&[b.share,b.median,b.q95].every(v=>finite(v)&&v>=0&&v<=100)?
  b.band+": "+b.share.toFixed(2)+"% vs median "+b.median.toFixed(2)+"% (reference "+(finite(b.q05)?b.q05.toFixed(2)+"–":"95th percentile ")+b.q95.toFixed(2)+"%).":null;
 if(Array.isArray(f.localizedDepartures))for(const b of f.localizedDepartures){const row=format(b);if(row)rows.push("Selected reference: "+row);}
 if(Array.isArray(f.alternativeComparisons))for(const a of f.alternativeComparisons){
  if(!["ROCK","COUNTRY"].includes(a?.family)||a.scoringImpact!=="NONE"||!Array.isArray(a.bandComparisons))continue;
  for(const b of a.bandComparisons){const row=format(b);if(row)rows.push(a.family+" shadow only (no scoring impact): "+row);}
 }
 return rows;
}

// Fresh reports only: move full-mix factual engineering prose to deterministic
// authority. Retain previous listening narrative as provenance, not as fact.
export function applyTechnicalAuthorityNarratives(c:any,f:TechnicalAuthorityFindings) {
 if(!usesTechnicalAuthority(c)||(!c.mixQuality&&!usesIndependentTechnicalReference(c)))return;
 if(c.mixQuality){
 f.listeningContext={frequencyBalance:c.mixQuality.frequencyBalance,stereoField:c.mixQuality.stereoField,dominanceIssues:c.mixQuality.dominanceIssues};
 c.mixQuality.frequencyBalance={lowEnd:f.lowEnd,midrange:f.midrange,highEnd:f.highEnd};
 c.mixQuality.stereoField=f.stereo;
 const alternate=f.alternativeComparisons.map(a=>a.family+" shadow comparison only (no scoring impact): "+a.bandComparisons.map(b=>b.band+" "+b.share.toFixed(2)+"% vs median "+b.median.toFixed(2)+"%").join("; ")).join(". ");
 c.mixQuality.dominanceIssues=f.spectral+" "+f.localSpectrum+(alternate?" "+alternate+".":"");
 }
 const facts:Record<string,string>={
  "subMetricsCall1.midrangeSpacing":f.midrange,
  "subMetricsCall1.lowEndDivision":f.lowEnd,
  "subMetricsCall1.stereoWidth":f.stereo,
  "subMetricsCall1.sibilanceShaving":f.highEnd,
  "subMetricsCall3.instrumentalStagingSubs.instrumentalWarmth":f.midrange,
  "subMetricsCall2.acousticTension.dynamicModulation":f.dynamics,
  "subMetricsCall2.acousticTension.climaxTrajectory":f.trajectory
 };
 if(usesIndependentTechnicalReference(c))Object.assign(facts,{
  "subMetricsCall1.spaceAndDensity":f.spectral+" "+f.dynamics,
  "subMetricsCall1.paletteCohesion":f.spectral,
  "subMetricsCall3.instrumentalStagingSubs.melodicStaging":f.midrange+" "+f.stereo
 });
 for(const [path,fact] of Object.entries(facts)){
  const m=at(c,path);
  if(!m||m.applicable===false||m.scoringStatus==="DIAGNOSTIC_ONLY")continue;
  m.technicalFact=fact;
  const accepted=[...(m.acceptedStrengths??[]),...(m.acceptedWeaknesses??[])].map((e:any)=>e.location+": "+e.observation);
  m.commentary="Auralis: "+fact+(usesIndependentTechnicalReference(c)?" Gemini listening assessment: ":" Listening assessment: ")+(accepted.length?accepted.join("; "):"No corroborated specific listening finding retained.")+(m.technicalListeningConflict?" Main-pass concern unresolved.":"")+(describeTechnicalMainConcerns(c,path)?" "+describeTechnicalMainConcerns(c,path):"");
 }
}

// Production finalization transaction, shared by direct, queued, batch and
// unsupported-source completion. Geometry is passed only after identity binds.
// Already finalized / historical reports do not re-run or acquire new facts.
export function completeMeasuredReport(c:any,file:{name:string;size:number}|null,packet:unknown,lineage:unknown,localSpectrum?:(geometry:NonNullable<ReturnType<typeof validateAuralisNarrativeMeasurements>>)=>string|null):boolean {
 if(!finalizeMeasuredScoring(c,file,packet,lineage))return false;
 if(usesTechnicalAuthority(c)){
  const geometry=c.measuredScores.identity==="BROWSER_PCM_AND_SERVER_ENCODED_BINDING"?validateAuralisNarrativeMeasurements(c.auralisNarrativeMeasurements):null;
  const findings=buildTechnicalAuthorityFindings(c,geometry&&localSpectrum?localSpectrum(geometry):null);
  if(findings){applyTechnicalAuthorityNarratives(c,findings);c.technicalAuthorityFindings=findings;}
 }
 summarizeCalibrationParents(c);
 captureCalibrationStage(c,"MEASURED_FINAL","Final measured/listening authority and existing weighted parents");
 if(usesTechnicalAuthorityV2(c))c.calibrationAudit.technicalFinalization="COMPLETE_R1";
 return true;
}

// A reference selection is an engineering comparison request, not permission
// to replace artistic classification. The distinct, explicit manual artistic
// choice may override the fresh vibe. Saved reports never pass through routing.
export function applyReportGenreSelection<T>(c:T,manual:{genre:string;subgenre:string}|null):T {
 const report=c as any;
 if(usesTechnicalAuthorityV2(report)&&(report.measuredScores||report.calibrationAudit?.technicalFinalization))return c;
 const pair=usesTechnicalAuthorityV2(report)?manual:usesTechnicalAuthority(report)?report.technicalReferenceSelection?.selected:manual;
 return pair?{...report,vibe:{...report.vibe,...pair}}:c;
}

// The legacy Locker remote-URL fallback has no encoded-upload / worker-PCM
// binding. Complete fresh expanded authority with the same unsupported-source
// finalizer as the main URL path, never with fabricated measurement credentials.
export function completeLockerUrlReport(c:any,liveMetrics:unknown):boolean {
 if(!usesTechnicalAuthorityV2(c)||c.measuredScores||c.calibrationAudit?.technicalFinalization)return false;
 c.liveMetrics=liveMetrics;
 return completeMeasuredReport(c,null,null,null);
}
