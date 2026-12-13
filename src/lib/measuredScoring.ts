// Auralis Phase 1C: deterministic reference conformance, not a defect or artistic-quality detector.
import { GENRE_MAP } from "../data/musicData.ts";
import { AURALIS_REFERENCE_V1, AURALIS_REFERENCE_VERSION, AURALIS_REFERENCE_METHODS } from "../data/auralisReferenceV1.ts";
import type { ReferenceRecord } from "../data/auralisReferenceV1.ts";
import { validateAuralisNarrativeMeasurements } from "./mudPreventionDiagnostic.ts";

export const MEASURED_SCORING_VERSION = "measured-scoring-v1" as const;
export const GUARD_IQR = 0.5;
export const MIN_REFERENCE_COUNT = 12;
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
  score:MeasuredTier; value:number; corridor:Corridor; rule:"LINEAR_RMS_ONE_SIDED"|"SCALAR_UPPER_TAIL_PROTECTED";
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
// File format eligibility is conservative: extension alone is not proof of MP3.
// Check consecutive MPEG Layer III frames after an optional ID3v2 tag.
// Free-format or malformed inputs remain listening estimates. No PCM/DSP change.
export function hasMeasuredMp3FrameSequence(bytes:Uint8Array):boolean {
  if(bytes.length<8||bytes.length>24*1024*1024)return false;
  let start=0;
  if(bytes[0]===73&&bytes[1]===68&&bytes[2]===51){
    if(bytes.length<10||bytes[3]<2||bytes[3]>4||Array.from(bytes.slice(6,10)).some(b=>b>127))return false;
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
    if(b&&a.version===b.version&&a.rate===b.rate&&i+a.length+b.length<=bytes.length)return true;
  }
  return false;
}
const emptyScores=():CalculatedScores=>({spectralMatch:null,dynamicVariety:null,transientPunch:null,crestDiagnostic:null});
export type MeasuredCandidate={
  version:typeof MEASURED_SCORING_VERSION; referenceVersion:typeof AURALIS_REFERENCE_VERSION;
  family:ReferenceFamily|null; referenceCount:number; distanceFoldCount:number;
  formatEligible:boolean; encodedBytes:number|null; estimatedEncodedBitrateBps:number|null;
  reason:string; results:CalculatedScores; loudness:{integratedLufs:number|null;samplePeakDbfs:number|null;corridor:Corridor|null;scoringImpact:"NONE"}|null;
};
export function buildMeasuredCandidate(vibe:unknown,raw:unknown,encodedBytes:unknown,formatEligible:boolean):MeasuredCandidate {
  const family=resolveMeasuredFamily(vibe), rows=AURALIS_REFERENCE_V1.filter(r=>r.family===family);
  const m=validateAuralisNarrativeMeasurements(raw);
  const bytes=Number.isSafeInteger(encodedBytes)&&Number(encodedBytes)>0&&Number(encodedBytes)<=24*1024*1024?Number(encodedBytes):null;
  const eligible=formatEligible===true&&bytes!==null;
  const model=buildReferenceModel(rows);
  const reason=!eligible?"UNSUPPORTED_OR_UNBOUND_MP3":!family?"UNRESOLVED_REFERENCE_FAMILY":!model?"REFERENCE_DATA_LIMITED":
    !m?"MEASUREMENT_UNAVAILABLE":"REFERENCE_COMPARISON";
  return {version:MEASURED_SCORING_VERSION,referenceVersion:AURALIS_REFERENCE_VERSION,
    family,referenceCount:rows.length,distanceFoldCount:model?.distanceFoldCount??0,
    formatEligible:eligible,encodedBytes:bytes,estimatedEncodedBitrateBps:eligible&&m?bytes!*8/(m.sampleCount/m.sampleRate):null,
    reason,results:eligible&&m&&model?calculateMeasuredScores(m,model):emptyScores(),
    loudness:eligible&&m?{integratedLufs:m.integratedLufs,samplePeakDbfs:m.samplePeakDbfs,corridor:model?.loudness??null,scoringImpact:"NONE"}:null};
}
const paths={
  spectralMatch:"subMetricsCall1.spectralMatch",
  dynamicVariety:"subMetricsCall1.dynamicVariety",
  transientPunch:"subMetricsCall3.instrumentalStagingSubs.transientPunch"
} as const;
type MetricKey=keyof typeof paths;
export type MeasuredMetricAudit={path:string;authority:"MEASURED"|"LISTENING_ESTIMATE"|"NOT_APPLICABLE"|"UNAVAILABLE";reason:string;
  rawMeasuredTier:MeasuredTier|null;finalContribution:number|null;result:MetricResult|null;
  geminiTier:string|null;geminiMappedScore:number|null;geminiEvidenceScore:number|null;
  geminiEvidenceStatus:string|null;geminiCommentary:string;measuredCommentary:string|null};
export type MeasuredScoringReport={version:typeof MEASURED_SCORING_VERSION;referenceVersion:typeof AURALIS_REFERENCE_VERSION;
  family:ReferenceFamily|null;referenceCount:number;distanceFoldCount:number;reason:string;
  estimatedEncodedBitrateBps:number|null;measurementMethods:typeof AURALIS_REFERENCE_METHODS;
  guardIqr:number;metrics:Record<MetricKey,MeasuredMetricAudit>;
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
const at=(c:any,path:string)=>path.split(".").reduce((v,k)=>v?.[k],c);
/** Finalize once, only on a fresh normal response selected by the server's default-OFF policy.
 * The server hashes the upload and validates the numeric packet; it cannot independently
 * attest browser PCM. The actual browser Worker packet and lineage must match before
 * a proposal becomes a score. This is not server-side independent DSP or anti-tampering. */
export function finalizeMeasuredScoring(c:any,file:{name:string;size:number}|null,localPacket:unknown,lineage:unknown):boolean {
  if(c?.calibrationAudit?.version!==MEASURED_SCORING_VERSION||c.measuredScores)return false;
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
  const candidate=bound?buildMeasuredCandidate(c.vibe,m,file!.size,true):null;
  const accepted=!!(candidate&&server?.version===MEASURED_SCORING_VERSION&&server.referenceVersion===AURALIS_REFERENCE_VERSION&&
    JSON.stringify(candidate)===JSON.stringify(server));
  const reason=accepted?candidate!.reason:server?.referenceVersion!==AURALIS_REFERENCE_VERSION?"REFERENCE_VERSION_OR_SERVER_POLICY_UNAVAILABLE":
    bound?"SERVER_BROWSER_OR_GENRE_MISMATCH":server?.formatEligible?"VERIFIED_LOCAL_PACKET_UNAVAILABLE":"UNSUPPORTED_OR_UNBOUND_MP3";
  const family=resolveMeasuredFamily(c.vibe), n=AURALIS_REFERENCE_V1.filter(r=>r.family===family).length;
  const audit={} as Record<MetricKey,MeasuredMetricAudit>;
  for(const key of Object.keys(paths) as MetricKey[]){
    const path=paths[key],node=at(c,path),row=c.calibrationAudit.metrics?.[path],call=key==="transientPunch"?3:1;
    const mapped=finite(row?.mappedScore)&&canonical.has(row.mappedScore)?row.mappedScore:null;
    const prior=finite(node?.score)?node.score:null;
    const result=accepted?candidate!.results[key]:null;
    const applicable=node?.applicable!==false&&row?.originalApplicable!==false;
    const available=!!(node&&row&&row.originalApplicable===true&&mapped!==null&&c["subMetricsCall"+call+"Failed"]!==true&&applicable);
    const authority=!applicable?"NOT_APPLICABLE":!available?"UNAVAILABLE":result?"MEASURED":"LISTENING_ESTIMATE";
    const final=authority==="MEASURED"?result!.score:authority==="LISTENING_ESTIMATE"?mapped:null;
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
    }else{
      // The original canonical Gemini tier is the explicit fallback, not an invented or capped number.
      if(prior!==mapped){node.calibrationAssessmentStatus="LIMITED_EVIDENCE";row.assessmentStatus="LIMITED_EVIDENCE";}
      node.calibrationProposedScore=mapped;
      node.commentary="Listening estimate ("+why+"). "+(prior===mapped?saved.geminiCommentary:row.originalCommentary??"");
    }
    row.contribution=final;
    row.stages.push({stage:"MEASURED_AUTHORITY_FINAL",score:final,applicable:true,reason:why});
  }
  c.measuredScores={version:MEASURED_SCORING_VERSION,referenceVersion:AURALIS_REFERENCE_VERSION,
    family,referenceCount:n,distanceFoldCount:accepted?candidate!.distanceFoldCount:0,reason,
    estimatedEncodedBitrateBps:accepted?candidate!.estimatedEncodedBitrateBps:null,
    measurementMethods:AURALIS_REFERENCE_METHODS,guardIqr:GUARD_IQR,metrics:audit,
    crestDiagnostic:accepted?candidate!.results.crestDiagnostic:null,loudness:accepted?candidate!.loudness:null,
    identity:accepted?"BROWSER_PCM_AND_SERVER_ENCODED_BINDING":"UNAVAILABLE"} satisfies MeasuredScoringReport;
  return true;
}
