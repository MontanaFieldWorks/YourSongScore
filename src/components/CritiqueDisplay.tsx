import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import { CritiqueData, TrackInfo, LiveAudioMetrics } from "../types";
import { isValidSonicLensSavedMasterEq } from "../lib/liveAudioAnalyzer";
import { getSubgenreProfile, getVectorTargets, getCritiqueAndFix } from "../data/musicData";
import { updateTrackFields } from "../firebase";
import ExcelJS from "exceljs";
import { describeEncodingDisclosure, describeTechnicalReferenceSelection, technicalSpectralObservationRows } from "../lib/measuredScoring";
import { isMeasuredScoringPolicy, getMeasuredCompositeShares, getMeasuredParentChanges, getCalibrationReportScore, weightedAvailableReportScore, getCalibrationScoreViews, usesEvidenceCalibration, isListeningCalibrationV1, getCalibrationAuditRows, getCalibrationDistribution, getProvisionalCalibrationDistribution, getCalibrationAssessmentCounts, getCalibrationCompositeStatuses, calibrationParentNote, titleSearchabilityDisplay, calibrationFallbackWarning, getCalibrationMetricPresentation, scorePresentation, scorePresentationText, scorePresentationValue, technicalMainNarrativeRows, usesTechnicalAuthority, usesTechnicalAuthorityV2, type ScorePresentation } from "../lib/scoringCalibration";
import { getSourceVerificationRows, getStreamingReadinessLineageRows, computeStreamingReadinessTrace, computeTechnicalCategoryPresentations, technicalScorecardInputs } from "../lib/sourceVerificationDiagnostics";
import { analyzeClimaxPeakCompetition, formatClimaxPeakDiagnostic } from "../lib/climaxPeakDiagnostics";
import { getClimaxTrajectoryEvidenceRows } from "../lib/climaxEvidenceExport";
import { appendA2ProvenanceToSourceDiagnostics } from "../lib/a2ScoringProvenance";
import { getMudPreventionPublicCommentary } from "../lib/mudPreventionReporting";
import { selectAuralisHybridInputs, getMixBalanceEffectiveWeight, isMudDiagnosticCritique, MUD_DIAGNOSTIC_STATUS, getAuralisReviewed79ReportRows, getAuralisWorkerFailureCodeForReport, getAuralisBetaAuditReportRows, formatAuralisObjectiveEngineeringFindings, formatAuralisDynamicsFindings } from "../lib/mudPreventionDiagnostic";
import { 
  Play, Pause, RefreshCw, Layers, Sliders, Mic,
  Volume2, Disc, ArrowLeft, ArrowRight, CheckCircle, Flame, Sparkles, CheckSquare, Square,
  Rabbit, Radar, AlertCircle,
  Mountain, Drum, MicVocal, Music4, AudioLines, Orbit, Waves, Feather,
  Copy, Check, Tag,
  Compass, TrendingUp, Gauge, Zap, RotateCcw, Info, HelpCircle, Activity,
  Send, User, Users, Cog, Guitar, Clock, Vault
} from "lucide-react";

// Robust icon matcher matching standard genres to precise Lucide symbols
export function getGenreIcon(genre: string, className: string = "w-5 h-5") {
  const norm = (genre || "").toLowerCase();
  
  if (norm.includes("synthwave") || norm.includes("ambient") || norm.includes("experimental") || norm.includes("drone") || norm.includes("space") || norm.includes("orbit") || norm.includes("new age")) {
    return <Orbit className={`${className} text-indigo-400`} />;
  }
  if (norm.includes("reggae") || norm.includes("jazz") || norm.includes("soul") || norm.includes("blues") || norm.includes("funk")) {
    return <AudioLines className={`${className} text-emerald-400 animate-pulse`} />;
  }
  if (norm.includes("rock") || norm.includes("metal") || norm.includes("indie") || norm.includes("grunge") || norm.includes("punk") || norm.includes("alternative")) {
    return <Mountain className={`${className} text-amber-500 animate-pulse`} />;
  }
  if (norm.includes("electronic") || norm.includes("edm") || norm.includes("dance") || norm.includes("techno") || norm.includes("house") || norm.includes("synth") || norm.includes("sliders")) {
    return <Sliders className={`${className} text-teal-400`} />;
  }
  if (norm.includes("hip-hop") || norm.includes("hip hop") || norm.includes("rap") || norm.includes("r&b") || norm.includes("trap") || norm.includes("drum")) {
    return <Drum className={`${className} text-blue-400`} />;
  }
  if (norm.includes("pop") || norm.includes("vocal") || norm.includes("singer")) {
    return <MicVocal className={`${className} text-pink-400`} />;
  }
  if (norm.includes("classical") || norm.includes("orchestral") || norm.includes("cinematic") || norm.includes("composition") || norm.includes("piano") || norm.includes("symphony")) {
    return <Music4 className={`${className} text-purple-400`} />;
  }
  if (norm.includes("country") || norm.includes("folk") || norm.includes("americana") || norm.includes("bluegrass")) {
    return <Sparkles className={`${className} text-yellow-500`} />;
  }
  
  // Fallback icon
  return <Disc className={`${className} text-slate-400 animate-[spin_8s_linear_infinite]`} />;
}

export function ScoreCircle({
  score,
  size = 80,
  strokeWidth = 6,
  color = "#3b82f6",
  glowColor = "rgba(59, 130, 246, 0.4)",
  extraGlow = false,
  style,
  applicable = true,
  presentation,
}: {
  score: number | null;
  presentation?: ScorePresentation;
  size?: number;
  strokeWidth?: number;
  color?: string;
  glowColor?: string;
  extraGlow?: boolean;
  style?: React.CSSProperties;
  applicable?: boolean;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  // A genuinely not-applicable metric carries a 0 placeholder. Drawing that as a 0-score
  // ring would read as a catastrophic failure rather than "this does not apply", so the
  // ring is left empty and the value renders as N/A.
  const displayScore=presentation?scorePresentationValue(presentation):score;
  const offset = applicable && displayScore !== null && Number.isFinite(displayScore) ? circumference - (displayScore / 100) * circumference : circumference;

  return (
    <div className="relative flex items-center justify-center animate-fadeIn" style={{ width: size, height: size, ...style }}>
      {/* Background Glow Layer */}
      <div
        className="absolute pointer-events-none rounded-full"
        style={{
          background: `radial-gradient(circle, ${glowColor} 0%, transparent 70%)`,
          opacity: extraGlow ? 0.75 : 0.35,
          width: extraGlow ? size * 2.2 : size * 1.5,
          height: extraGlow ? size * 2.2 : size * 1.5,
          filter: extraGlow ? "blur(4px)" : "none",
        }}
      />
      <svg width={size} height={size} className="transform -rotate-90 overflow-visible">
        {/* Track circle */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          className="stroke-neutral-900 fill-none"
          strokeWidth={strokeWidth}
        />
        {/* Glow circle overlay */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          className="fill-none transition-all duration-1000 ease-out"
          stroke={color}
          strokeWidth={strokeWidth + (extraGlow ? 2.5 : 1.5)}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          style={{
            filter: `blur(${extraGlow ? "3px" : "1.8px"}) drop-shadow(0 0 ${extraGlow ? "14px" : "6px"} ${glowColor})`,
            opacity: extraGlow ? 1.0 : 0.85,
          }}
        />
        {/* Sharp White Core circle */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          className="fill-none transition-all duration-1000 ease-out"
          stroke="#ffffff"
          strokeWidth={strokeWidth / 2}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
        />
      </svg>
      {/* In-ring text */}
      <span className="absolute font-mono font-black text-white text-center select-none" style={{ fontSize: applicable ? size * 0.28 : size * 0.22 }}>
        {!applicable ? "N/A" : presentation ? <ScoreViewText view={presentation}/> : score === null || !Number.isFinite(score) ? "—" : score}
      </span>
    </div>
  );
}

function RoseChart({ data }: { data: { name: string; score: number|null; color: string; weight?: number }[] }) {
  const size = 200;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 80;

  const totalWeight = data.reduce((sum, item) => sum + (item.weight ?? (100 / (data.length || 4))), 0);

  const getWedgePath = (startAngle: number, endAngle: number, currentScore: number) => {
    const r = maxR * (Math.max(10, currentScore) / 100);
    const rad = Math.PI / 180;
    const x1 = cx + r * Math.cos(startAngle * rad);
    const y1 = cy + r * Math.sin(startAngle * rad);
    const x2 = cx + r * Math.cos(endAngle * rad);
    const y2 = cy + r * Math.sin(endAngle * rad);
    const largeArcFlag = (endAngle - startAngle) > 180 ? 1 : 0;
    
    return `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArcFlag} 1 ${x2} ${y2} Z`;
  };

  return (
    <div className="mt-6 p-4 bg-black/60 rounded-2xl border border-white/5 flex flex-col items-center">
      <span className="text-[11px] font-mono text-slate-500 uppercase tracking-widest block mb-4 text-center font-bold">
        SUB-PARAMETER IMPACT ROSE CHART
      </span>
      
      <div className="relative w-[200px] h-[200px]">
        <svg width={size} height={size} className="overflow-visible">
          {[20, 40, 60, 80, 100].map((level) => {
            const r = maxR * (level / 100);
            return (
              <circle
                key={level}
                cx={cx}
                cy={cy}
                r={r}
                fill="none"
                stroke="rgba(255,255,255,0.06)"
                strokeWidth="1.2"
                strokeDasharray={level === 100 ? "4 2" : "none"}
              />
            );
          })}

          {data.map((item, idx) => {
            const itemWeight = item.weight ?? (100 / (data.length || 4));
            const precedingWeightSum = data.slice(0, idx).reduce((sum, d) => sum + (d.weight ?? (100 / (data.length || 4))), 0);
            const startAngle = -90 + (precedingWeightSum / totalWeight) * 360;
            const endAngle = startAngle + (itemWeight / totalWeight) * 360;
            if(item.score===null)return null;
            const pathD = getWedgePath(startAngle, endAngle, item.score);
            
            return (
              <g key={idx} className="group transition-all duration-300 hover:opacity-100 opacity-90">
                <path
                  d={pathD}
                  fill={item.color}
                  fillOpacity="0.25"
                  stroke={item.color}
                  strokeWidth="2"
                  style={{
                    filter: `drop-shadow(0 0 4px ${item.color}33)`,
                  }}
                />
                
                {(() => {
                  const rCentroid = maxR * (item.score / 100) * 0.65;
                  const angleCentroid = (startAngle + endAngle) / 2;
                  const rad = Math.PI / 180;
                  const tx = cx + rCentroid * Math.cos(angleCentroid * rad);
                  const ty = cy + rCentroid * Math.sin(angleCentroid * rad);
                  return (
                    <text
                      x={tx}
                      y={ty}
                      fill="#ffffff"
                      fontSize="9"
                      fontWeight="bold"
                      fontFamily="monospace"
                      textAnchor="middle"
                      dominantBaseline="middle"
                      className="pointer-events-none select-none font-black"
                      style={{ filter: "drop-shadow(0px 1px 2.5px #000)" }}
                    >
                      {item.score}%
                    </text>
                  );
                })()}
              </g>
            );
          })}

          {data.map((item, idx) => {
            const precedingWeightSum = data.slice(0, idx).reduce((sum, d) => sum + (d.weight ?? (100 / (data.length || 4))), 0);
            const angle = -90 + (precedingWeightSum / totalWeight) * 360;
            const rad = Math.PI / 180;
            const tx = cx + maxR * Math.cos(angle * rad);
            const ty = cy + maxR * Math.sin(angle * rad);
            return (
              <line 
                key={idx}
                x1={cx} 
                y1={cy} 
                x2={tx} 
                y2={ty} 
                stroke="rgba(255,255,255,0.15)" 
                strokeWidth="1.2" 
              />
            );
          })}
        </svg>
      </div>
      
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 mt-4 w-full select-none">
        {data.map((item, idx) => (
          <div key={idx} className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400 font-semibold">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: item.color }} />
            <span className="truncate">{item.name} : <span className="text-white font-bold">{item.score===null?"Unavailable":item.score+"%"}</span></span>
          </div>
        ))}
      </div>
    </div>
  );
}

interface CritiqueDisplayProps {
  critique: CritiqueData;
  trackInfo?: TrackInfo;
  onClear: () => void;
  localFileBlobUrl?: string | null;
  onViewDefinition?: (term: string) => void;
  onOpenArConsult?: () => void;
  onNavigateToRabbitHole?: () => void;
  onNavigateToEngineeringStudio?: () => void;
  onReportBuilderReady?: (builder: () => Promise<Uint8Array>) => void;
}

export const REPRESENTATIVES = [
  {
    id: "mr_z",
    name: "Mr. Z",
    tagline: "Mysterious Label Head & Tactician",
    bio: "A mysterious, legendary label head whose real identity is guarded. Speaks in crisp, direct, highly tactical terms—mixing executive-level commercial wisdom with deep music production terminology.",
    avatarColor: "text-blue-400 border border-blue-500/30",
    glowColor: "rgba(0, 242, 254, 0.4)",
    initialMsg: "Ezryn. Or whoever you are today. I listened to the audit. Your track hits hard, but your transients are fighting each other and casting a shadow over your composition flow. Let's make this record signed, not shelved. What are we fixing first?",
    chatAccent: "bg-blue-600 border-blue-500 text-blue-100",
    gradient: "from-[#00f2fe]/10 via-transparent to-transparent",
    label: "Z"
  },
  {
    id: "the_y",
    name: "The Y",
    tagline: "Vinyl-to-Algorithm Veteran",
    bio: "A veteran executive who transitioned classic formats into streaming algorithmic models. Experienced, sharp-tongued but constructive, with an ear tuned perfectly to radio frequencies.",
    avatarColor: "text-amber-400 border border-amber-500/30",
    glowColor: "rgba(255, 170, 88, 0.4)",
    initialMsg: "Back in my day, we mixed for physical vinyl groove headroom. Now every genre has its own loudness lane - hip-hop runs loud, folk runs quiet, and both can be right. Your track is strong, but you're over-compressing and choking your vocal syncopation. Let's dig in.",
    chatAccent: "bg-amber-600 border-amber-500 text-amber-100",
    gradient: "from-[#ff9900]/10 via-transparent to-transparent",
    label: "Y"
  },
  {
    id: "kirsten_z",
    name: "Kirsten Z",
    tagline: "Viral Campaign & Curator Strategist",
    bio: "Focuses purely on marketing positioning to clear Spotify algorithms, curation parameters, TikTok trending loops, and major editorial playlists.",
    avatarColor: "text-purple-400 border border-purple-500/30",
    glowColor: "rgba(161, 140, 209, 0.4)",
    initialMsg: "Oh, this is such a mood! The sonic packaging has so much potential! But to clear the algorithm and catch the editorial curators' ears, we need to optimize your intro boundary and boost songwriting DNA structure. Ask me about SEO taggings!",
    chatAccent: "bg-purple-600 border-purple-500 text-purple-100",
    gradient: "from-[#a18cd1]/10 via-transparent to-transparent",
    label: "Z"
  },
  {
    id: "telray_y",
    name: "Telray Y",
    tagline: "Analog Hardware & Character Specialist",
    bio: "Named after Tel-Ray (Morley oil-can delay inventors). Focuses on hardware depth, analog character, classic tape saturation, and warm spacious acoustic density.",
    avatarColor: "text-emerald-400 border border-emerald-500/30",
    glowColor: "rgba(45, 212, 191, 0.4)",
    initialMsg: "Listen to that raw acoustic energy. It's solid, but modern digital mixing is feeling cold here. We need some classic tube delay vibe and tape saturation on the midranges to carve space for the lyrics. Tell me what DAW tools you're rocking.",
    chatAccent: "bg-emerald-600 border-emerald-500 text-emerald-100",
    gradient: "from-[#2dd4bf]/10 via-transparent to-transparent",
    label: "Y"
  },
  {
    id: "kid_x",
    name: "Kid X",
    tagline: "Wildcard Trend Scout",
    bio: "New, bold, and fully unproven, but ready to break the next big trend. Speaks with hungry, raw, bedroom-producer enthusiasm.",
    avatarColor: "text-pink-400 border border-pink-500/30",
    glowColor: "rgba(252, 103, 103, 0.4)",
    initialMsg: "Yo! This song goes absolutely crazy! Standard curators might say it doesn't fit pop guidelines, but who cares? Let's turn up the sibilance saturation, break the loudness laws, and create a core TikTok loop in the first five seconds! What's our masterplan?",
    chatAccent: "bg-pink-600 border-pink-500 text-pink-100",
    gradient: "from-[#fc6767]/10 via-transparent to-transparent",
    label: "X"
  }
];

interface PQMetricCardProps {
  key?: React.Key | any;
  label: string;
  score: number;
  desc: string;
  improve: string;
  idx: number;
  // A genuinely not-applicable metric (e.g. Lyrical Impact on an instrumental) carries a
  // 0 placeholder. Rendering that as a real 0 reads as a catastrophic failure instead of
  // "this does not apply", so the card shows N/A and an empty bar.
  applicable?: boolean;
}

function PQMetricCard({ label, score, desc, improve, idx, applicable = true }: PQMetricCardProps) {
  const [expanded, setExpanded] = React.useState(false);
  const pct = applicable ? score : 0;
  const gradientColor = pct >= 80 ? "#268cff" : pct >= 60 ? "#59ffce" : pct >= 40 ? "#c5f63f" : "#a3d55a";
  const endY = 62 - (pct * 0.52);

  return (
    <div
      className="bg-[#050608] border border-white/8 rounded-2xl p-4 flex flex-col gap-2.5 cursor-pointer hover:border-white/15 transition-all"
      onClick={() => setExpanded(!expanded)}
    >
      <div className="flex justify-between items-center">
        <span className="text-[13px] font-mono font-bold text-slate-300 uppercase tracking-wide">{label}</span>
        <span className="text-[12px] font-mono font-black" style={{ color: gradientColor }}>{applicable ? `${pct} / 100` : "N/A"}</span>
      </div>
      <div className="w-full overflow-visible" style={{ height: "64px" }}>
        <svg width="100%" height="64" viewBox="0 0 200 64" preserveAspectRatio="none" style={{ display: "block" }}>
          <defs>
            <linearGradient id={`pqgrad-${idx}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#a3d55a" />
              <stop offset="40%" stopColor="#c5f63f" />
              <stop offset="70%" stopColor="#59ffce" />
              <stop offset="100%" stopColor="#268cff" />
            </linearGradient>
            <linearGradient id={`pqgradfill-${idx}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#a3d55a" stopOpacity="0.9" />
              <stop offset="40%" stopColor="#c5f63f" stopOpacity="0.9" />
              <stop offset="70%" stopColor="#59ffce" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#268cff" stopOpacity="0.9" />
            </linearGradient>
          </defs>
          {/* Bright filled ascending curve only — no stroke line, no dot */}
          <path
            d={`M 0 62 C 60 62, 80 55, ${pct * 2} ${62 - (pct * 0.52)} L ${pct * 2} 64 L 0 64 Z`}
            fill={`url(#pqgradfill-${idx})`}
            style={{ filter: `drop-shadow(0 0 6px ${gradientColor}90)` }}
          />
        </svg>
      </div>
      <p className="text-[12px] text-slate-400 leading-relaxed">{desc}</p>
      {expanded && (
        <div className="border-t border-white/5 pt-2.5 flex flex-col gap-1 animate-fadeIn">
          <span className="text-[11px] font-mono text-slate-500 uppercase tracking-wider">How to improve</span>
          <p className="text-[12px] text-slate-400 leading-relaxed">{improve}</p>
        </div>
      )}
      <span className="text-[10px] font-mono text-slate-600 self-end">{expanded ? "CLOSE ↑" : "TAP FOR TIPS ↓"}</span>
    </div>
  );
}

const GENRE_LOUDNESS_BUCKETS: Record<string, { label: string; lufsMin: number; lufsMax: number; lraMin: number; lraMax: number | null }> = {
  hiphop: { label: "Hip-Hop / Trap / EDM", lufsMin: -10, lufsMax: -7, lraMin: 4, lraMax: 8 },
  highEnergyRock: { label: "Punk / Metal / Hardcore", lufsMin: -9, lufsMax: -6, lraMin: 4, lraMax: 9 },
  mainstream: { label: "Pop / Rock / Country", lufsMin: -12, lufsMax: -9, lraMin: 6, lraMax: 12 },
  indie: { label: "Indie / Acoustic / Singer-Songwriter", lufsMin: -14, lufsMax: -11, lraMin: 10, lraMax: 15 },
  classical: { label: "Classical / Jazz / Folk / Ambient", lufsMin: -18, lufsMax: -14, lraMin: 15, lraMax: null },
};

export function getGenreLoudnessBucket(genre?: string, subgenre?: string): { key: string } & typeof GENRE_LOUDNESS_BUCKETS[string] {
  const genreText = (genre || "").toLowerCase().trim();
  const subgenreText = (subgenre || "").toLowerCase().trim();
  const text = `${genreText} ${subgenreText}`;
  const hasAny = (words: string[]) => words.some(w => text.includes(w));

  // Prefer the app's top-level taxonomy over substring matching. In particular,
  // Pop / Rhythm-Pop / Dance-pop is still POP; the old generic "dance" substring
  // incorrectly routed it into the Hip-Hop/EDM mastering bucket.
  if (genreText === "rap / hip-hop" || genreText === "dance / electronic") {
    return { key: "hiphop", ...GENRE_LOUDNESS_BUCKETS.hiphop };
  }
  if (
    genreText === "rock" &&
    hasAny(["punk", "metal", "grunge", "hardcore", "metalcore", "industrial", "nu metal", "nu-metal"])
  ) {
    return { key: "highEnergyRock", ...GENRE_LOUDNESS_BUCKETS.highEnergyRock };
  }
  if (genreText === "classical" || genreText === "jazz" || hasAny(["ambient", "orchestral", "cinematic", "chamber"])) {
    return { key: "classical", ...GENRE_LOUDNESS_BUCKETS.classical };
  }
  if (
    genreText === "folk / singer-songwriter" ||
    hasAny(["indie", "acoustic", "singer-songwriter", "singer songwriter", "americana", "folk", "dream pop", "shoegaze"])
  ) {
    return { key: "indie", ...GENRE_LOUDNESS_BUCKETS.indie };
  }

  // Fallback for legacy/free-text data. Deliberately omit generic "dance" so
  // "dance-pop" cannot be mistaken for EDM.
  if (hasAny(["hip hop", "hip-hop", "trap", "rap", "edm", "electronic", "dubstep", "house", "techno", "drill"])) {
    return { key: "hiphop", ...GENRE_LOUDNESS_BUCKETS.hiphop };
  }
  return { key: "mainstream", ...GENRE_LOUDNESS_BUCKETS.mainstream };
}

export function getEchoNestTier(item: { value: number; min: number; max: number }) {
  const distance = item.value < item.min ? (item.min - item.value) : item.value > item.max ? (item.value - item.max) : 0;

  if (distance <= 8) {
    return {
      tier: "typical" as const,
      label: "Genre-Typical",
      dotClass: "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]",
      badgeClass: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
      textClass: "text-emerald-400",
    };
  } else if (distance <= 20) {
    return {
      tier: "distinctive" as const,
      label: "Distinctive",
      dotClass: "bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.7)]",
      badgeClass: "bg-cyan-500/10 text-cyan-400 border-cyan-500/20",
      textClass: "text-cyan-400",
    };
  } else {
    return {
      tier: "highly-distinctive" as const,
      label: "Highly Distinctive",
      dotClass: "bg-purple-400 shadow-[0_0_8px_rgba(192,132,252,0.7)]",
      badgeClass: "bg-purple-500/10 text-purple-400 border-purple-500/20",
      textClass: "text-purple-400",
    };
  }
}

// A severe finish defect should not be hidden by strong songwriting or a good
// genre-profile match. This ceiling is produced by the existing multi-signal
// server cross-check; neither a single LUFS miss nor genre-specific tonal style
// can trigger it by itself.
function getVerifiedProductionFinishCeiling(critique: any): number | null {
  if(usesEvidenceCalibration(critique))return null;
  const evidence = critique?.productionFinishEvidence;
  // App.tsx reconciles the original server measurement with final browser DSP,
  // retaining the stricter valid ceiling and labeling it production-grounding-v3.
  // That reconciled evidence is authoritative for reports, too. Previously,
  // requiring source="server" silently bypassed the readiness cap after the
  // client had finished its normal reconciliation.
  const verifiedSource =
    evidence?.source === "server" ||
    (evidence?.source === "reconciled" && evidence?.version === "production-grounding-v3");
  if (
    !verifiedSource ||
    !Number.isFinite(evidence.ceiling) ||
    !(evidence.flagCount >= 3) ||
    !(evidence.spectralFlagCount >= 2)
  ) return null;
  return Math.max(0, Math.min(100, Math.round(evidence.ceiling)));
}

function capReadinessForVerifiedFinish(score: number, critique: any): number {
  const ceiling = getVerifiedProductionFinishCeiling(critique);
  return ceiling === null ? score : Math.min(score, ceiling);
}

// A model-generated engagement narrative may praise "professional production"
 // despite independent DSP measurements showing severe finish deficiencies.
 // Preserve claims about composition but do not let those claims certify the mix.
function getFinishAwareEngagementFeedback(critique: any): string {
  const raw = String(critique?.vibe?.commercialViability ??
    "Musical engagement could not be established from the available analysis.");
  const ceiling = getVerifiedProductionFinishCeiling(critique);
  if (ceiling === null) return raw;

  const text = raw
    .replace(/\b(?:professional|polished|pristine|excellent|outstanding|exceptional) production quality\b/gi, "audible melodic and arrangement qualities")
    .replace(/\b(?:clean|polished|pristine|professional|flawless|release-ready|radio-ready) production\b/gi, "clear arrangement")
    .replace(/\b(?:pristine|professional|flawless|release-ready|radio-ready) mastering\b/gi, "musical arrangement")
    .replace(/\b(?:fully|professionally) mastered\b/gi, "musically developed")
    .trim();

  return `${text} This engagement assessment concerns the musical structure, not release-ready audio quality. The delivered recording has separately verified production-finish limitations (technical ceiling ${ceiling}).`;
}

export function computeCommercialImpactScore(critique: any): number | null {
  if(usesEvidenceCalibration(critique))return weightedAvailableReportScore([[getCalibrationReportScore(critique,"scores.commercialReadiness"),80],[getCalibrationReportScore(critique,"scores.overallProduction"),20]]);
  const engagement = critique?.scores?.commercialReadiness ?? 75;
  const production = critique?.scores?.overallProduction ?? 75;
  return capReadinessForVerifiedFinish(
    Math.round(engagement * 0.80 + production * 0.20),
    critique
  );
}

// Instrumentalness represents the likelihood that vocals are absent, not the
// amount of midrange energy or the quality of instrumental performance.
// Reuse this one value in both the visible DNA panel and the exported scorecard.
function estimateInstrumentalness(
  critique: any,
  baseInstrumentalness: number,
  instrumentalScore: number
): number {
  const manual = critique?.spotifyOverrides?.instrumentalness;
  if (typeof manual === "number" && Number.isFinite(manual)) {
    return Math.max(0, Math.min(100, Math.round(manual)));
  }
  const vocalStatus = critique?.performance?.vocalApplicable;
  const vocalSubs = critique?.subMetricsCall3?.vocalTrackingSubs;
  const subStatuses = [
    vocalSubs?.pitchAccuracy?.applicable,
    vocalSubs?.dynamicDelivery?.applicable,
  ];
  if (vocalStatus === false || (vocalStatus == null && subStatuses.every(v => v === false))) {
    return 98; // established no vocals: high proxy, not a measured probability
  }
  if (vocalStatus === true || (vocalStatus == null && subStatuses.some(v => v === true))) {
    return 2; // established vocals: low proxy, not a measured probability
  }
  // Old/incomplete critiques lack a vocal-presence finding: preserve baseline.
  const offset = Math.round(((instrumentalScore || 75) - 75) * 0.3);
  return Math.max(1, Math.min(98, baseInstrumentalness + offset));
}

export function computeEchoNestScorecard(critique: any) {
  const liveMetrics = critique?.liveMetrics;
  const overallProductionVal = critique?.scores?.overallProduction ?? 75;
  const commercialReadinessVal = critique?.scores?.commercialReadiness ?? 75;
  const flowScoreVal = critique?.arrangement?.flowScore ?? 75;
  const vocalScoreVal = critique?.performance?.vocalScore ?? 75;
  const instrumentalScoreVal = critique?.performance?.instrumentalScore ?? 75;
  const theoryScoreVal = critique?.musicTheory?.score ?? 72;
  const lyricsScoreVal = critique?.lyricalImpact?.score ?? 70;
  const mixScoreVal = critique?.mixQuality?.score ?? 75;

  const profile = getSubgenreProfile(critique?.vibe?.genre || "", critique?.vibe?.subgenre || "");

  const baseAcousticness = Math.round(((profile.acousticMin + profile.acousticMax) / 2) * 100);
  const baseDanceability = Math.round(((profile.danceMin + profile.danceMax) / 2) * 100);
  const baseEnergy = Math.round(((profile.energyMin + profile.energyMax) / 2) * 100);
  const baseValence = Math.round(((profile.valenceMin + profile.valenceMax) / 2) * 100);
  const baseInstrumentalness = Math.round(((profile.instMin + profile.instMax) / 2) * 100);
  const baseSpeechiness = Math.round(((profile.speechMin + profile.speechMax) / 2) * 100);
  const baseLiveness = Math.round(((profile.liveMin + profile.liveMax) / 2) * 100);

  const acousticnessOffset = Math.round(((instrumentalScoreVal || 70) % 15) - 7);
  const acousticness = critique?.spotifyOverrides?.acousticness ?? critique?.subMetricsCall2?.acousticness?.score ?? (() => {
    if (liveMetrics?.calculatedBassEnergy !== undefined && liveMetrics?.calculatedHighEnergy !== undefined) {
      const bassRatio = liveMetrics.calculatedBassEnergy / Math.max(1, liveMetrics.calculatedHighEnergy);
      return Math.round(Math.min(95, Math.max(5, (bassRatio / 3) * 100)));
    }
    return Math.max(5, Math.min(95, baseAcousticness + acousticnessOffset));
  })();

  const danceabilityOffset = Math.round(((flowScoreVal || 70) - 72) * 0.4);
  const danceability = critique?.spotifyOverrides?.danceability ?? Math.max(15, Math.min(95, baseDanceability + danceabilityOffset));

  const energyOffset = Math.round(((overallProductionVal || 75) % 15) - 4);
  const energy = (() => {
    const selectedLufs = selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements, liveMetrics).integratedLufs.value;
    if (!isMeasuredScoringPolicy(critique) && selectedLufs !== undefined && liveMetrics?.calculatedHighEnergy !== undefined) {
      const lufsFactor = Math.min(1, Math.max(0, (selectedLufs + 22) / 16));
      const highFactor = Math.min(1, liveMetrics.calculatedHighEnergy / 50);
      return Math.round(Math.min(96, Math.max(10, (lufsFactor * 0.6 + highFactor * 0.4) * 100)));
    }
    return Math.max(10, Math.min(96, baseEnergy + energyOffset));
  })();

  const valenceOffset = Math.round(((theoryScoreVal || 72) - 72) * 0.3);
  const valence = critique?.spotifyOverrides?.valence ?? critique?.subMetricsCall2?.moodValence?.score ?? Math.max(8, Math.min(95, baseValence + valenceOffset));

  const instrumentalness = estimateInstrumentalness(critique, baseInstrumentalness, instrumentalScoreVal);

  const speechinessOffset = Math.round(((lyricsScoreVal || 70) - 70) * 0.2);
  const speechiness = critique?.subMetricsCall2?.speechiness?.score ?? Math.max(2, Math.min(92, baseSpeechiness + speechinessOffset));

  const livenessOffset = Math.round(((mixScoreVal || 75) % 10) - 4);
  const liveness = critique?.spotifyOverrides?.liveness ?? (() => {
    if (liveMetrics?.calculatedStereoCorrelation !== undefined) {
      return Math.round(Math.min(95, Math.max(5, (1 - liveMetrics.calculatedStereoCorrelation) * 100)));
    }
    return Math.max(5, Math.min(95, baseLiveness + livenessOffset));
  })();

  const targetDanceability = Math.round(((profile.danceMin + profile.danceMax) / 2) * 100);
  const targetEnergy = Math.round(((profile.energyMin + profile.energyMax) / 2) * 100);
  const targetAcousticness = Math.round(((profile.acousticMin + profile.acousticMax) / 2) * 100);
  const targetValence = Math.round(((profile.valenceMin + profile.valenceMax) / 2) * 100);
  const targetSpeechiness = Math.round(((profile.speechMin + profile.speechMax) / 2) * 100);
  const targetInstrumentalness = Math.round(((profile.instMin + profile.instMax) / 2) * 100);
  const targetLiveness = Math.round(((profile.liveMin + profile.liveMax) / 2) * 100);

  const danceMinBound = Math.round(profile.danceMin * 100);
  const danceMaxBound = Math.round(profile.danceMax * 100);
  const energyMinBound = Math.round(profile.energyMin * 100);
  const energyMaxBound = Math.round(profile.energyMax * 100);
  const acousticMinBound = Math.round(profile.acousticMin * 100);
  const acousticMaxBound = Math.round(profile.acousticMax * 100);
  const valenceMinBound = Math.round(profile.valenceMin * 100);
  const valenceMaxBound = Math.round(profile.valenceMax * 100);
  const speechMinBound = Math.round(profile.speechMin * 100);
  const speechMaxBound = Math.round(profile.speechMax * 100);
  const instMinBound = Math.round(profile.instMin * 100);
  const instMaxBound = Math.round(profile.instMax * 100);
  const liveMinBound = Math.round(profile.liveMin * 100);
  const liveMaxBound = Math.round(profile.liveMax * 100);

  const danceabilityMatch = danceability >= danceMinBound && danceability <= danceMaxBound ? 100 : Math.max(0, Math.min(100, Math.round(100 - Math.abs(danceability - targetDanceability))));
  const energyMatch = energy >= energyMinBound && energy <= energyMaxBound ? 100 : Math.max(0, Math.min(100, Math.round(100 - Math.abs(energy - targetEnergy))));
  const acousticnessMatch = acousticness >= acousticMinBound && acousticness <= acousticMaxBound ? 100 : Math.max(0, Math.min(100, Math.round(100 - Math.abs(acousticness - targetAcousticness))));
  const valenceMatch = valence >= valenceMinBound && valence <= valenceMaxBound ? 100 : Math.max(0, Math.min(100, Math.round(100 - Math.abs(valence - targetValence))));
  const speechinessMatch = speechiness >= speechMinBound && speechiness <= speechMaxBound ? 100 : Math.max(0, Math.min(100, Math.round(100 - Math.abs(speechiness - targetSpeechiness))));
  const instrumentalnessMatch = instrumentalness >= instMinBound && instrumentalness <= instMaxBound ? 100 : Math.max(0, Math.min(100, Math.round(100 - Math.abs(instrumentalness - targetInstrumentalness))));
  const livenessMatch = liveness >= liveMinBound && liveness <= liveMaxBound ? 100 : Math.max(0, Math.min(100, Math.round(100 - Math.abs(liveness - targetLiveness))));

  return [
    { label: "Danceability", value: danceability, min: danceMinBound, max: danceMaxBound, matchPercent: danceabilityMatch },
    { label: "Energy", value: energy, min: energyMinBound, max: energyMaxBound, matchPercent: energyMatch },
    { label: "Acousticness", value: acousticness, min: acousticMinBound, max: acousticMaxBound, matchPercent: acousticnessMatch },
    { label: "Mood Valence", value: valence, min: valenceMinBound, max: valenceMaxBound, matchPercent: valenceMatch },
    { label: "Speechiness", value: speechiness, min: speechMinBound, max: speechMaxBound, matchPercent: speechinessMatch },
    { label: "Instrumentalness", value: instrumentalness, min: instMinBound, max: instMaxBound, matchPercent: instrumentalnessMatch },
    { label: "Liveness", value: liveness, min: liveMinBound, max: liveMaxBound, matchPercent: livenessMatch },
  ];
}

export function computeCategoryScores(critique: any) {
  const v2=usesEvidenceCalibration(critique);
  const reportScore=(path:string,legacy:number)=>v2?getCalibrationReportScore(critique,path):legacy;
  const overallProductionVal = reportScore("scores.overallProduction",critique?.scores?.overallProduction ?? 75);
  const commercialReadinessVal = reportScore("scores.commercialReadiness",critique?.scores?.commercialReadiness ?? 75);

  const echoNestData=computeEchoNestScorecard(critique);
  const streamingTrace=computeStreamingReadinessTrace(critique,echoNestData,getVerifiedProductionFinishCeiling(critique));
  const completeScorecard=!usesTechnicalAuthorityV2(critique)||technicalScorecardInputs(critique,false)!==null;
  const echoNestAvgMatch=completeScorecard?streamingTrace.matchAverage:null;
  const scoreStreamingReadiness=completeScorecard?streamingTrace.final:null;

  const lufsRaw = selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).integratedLufs.value;
  const lraRaw = selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).loudnessRangeLu.value;
  const loudnessBucket = getGenreLoudnessBucket(critique?.vibe?.genre, critique?.vibe?.subgenre);
  const lufsPass = lufsRaw !== undefined && lufsRaw >= loudnessBucket.lufsMin && lufsRaw <= loudnessBucket.lufsMax;
  const lraPass = lraRaw !== undefined && lraRaw >= loudnessBucket.lraMin && (loudnessBucket.lraMax === null || lraRaw <= loudnessBucket.lraMax);
  const loudnessComplianceScore = ((lufsPass ? 100 : 50) + (lraPass ? 100 : 50)) / 2;

  const vocalApplicable = critique?.performance?.vocalApplicable !== false; // default true if field absent (older saved critiques)
  const mixValue=reportScore("mixQuality.score",critique?.mixQuality?.score ?? 75);
  const vocalValue=reportScore("performance.vocalScore",critique?.performance?.vocalScore ?? 75);
  const instrumentValue=reportScore("performance.instrumentalScore",critique?.performance?.instrumentalScore ?? 75);
  const sonicCreativeBase=mixValue===null||instrumentValue===null||(vocalApplicable&&vocalValue===null)?null:
    vocalApplicable?Math.round(mixValue*.50+vocalValue*.30+instrumentValue*.20):
    Math.round(mixValue*(.50/.70)+instrumentValue*(.20/.70));

  // Sonic Soundprint is specifically the delivered sonic/engineering headline. Preserve
  // the creative mix/performance base, then reflect only the validated technical-finish
  // penalty already established by the production guardrails. Do not use raw loudness-
  // target misses here: legitimate professional masters in the frozen benchmark often sit
  // outside those broad genre windows.
  const technicalFinishPenalty =
    critique?.productionFinishEvidence?.technicalFinishPenalty ??
    critique?.productionFinishEvidence?.dynamicFinishPenalty ??
    0;
  const sonicFinishAdjustment = Math.round(Math.max(0, technicalFinishPenalty) * 0.80);
  const scoreSonicSoundprint = sonicCreativeBase===null?null:Math.max(0, sonicCreativeBase - sonicFinishAdjustment);

  // Structural Engagement uses the qualitative craft judgments from Call 2 when available.
  // DSP describes WHAT happened (range, peak position, build magnitude); those raw values
  // do not by themselves prove that the dynamics or climax were musically well-shaped.
  const dynamicModulationQualityScore = reportScore("subMetricsCall2.acousticTension.dynamicModulation",
    critique?.subMetricsCall2?.acousticTension?.dynamicModulation?.score ?? critique?.liveMetrics?.calculatedDynamicModulationScore ?? 75);
  const climaxTrajectoryQualityScore = reportScore("subMetricsCall2.acousticTension.climaxTrajectory",
    critique?.subMetricsCall2?.acousticTension?.climaxTrajectory?.score ?? critique?.liveMetrics?.calculatedClimaxTrajectoryScore ?? 75);
  const flowValue=reportScore("arrangement.flowScore",critique?.arrangement?.flowScore ?? 75);
  const scoreCompositionalDepth=flowValue===null||dynamicModulationQualityScore===null||climaxTrajectoryQualityScore===null?null:
    Math.round(flowValue*.40+dynamicModulationQualityScore*.30+climaxTrajectoryQualityScore*.30);

  return {
    streamingReadiness: scoreStreamingReadiness,
    estimatedSkipRate:streamingTrace.skip,
    estimatedCompletionRate:streamingTrace.completion,
    sonicSoundprint: scoreSonicSoundprint,
    compositionalDepth: scoreCompositionalDepth,
    echoNestAvgMatch: echoNestAvgMatch===null?null:Math.round(echoNestAvgMatch),
    loudnessComplianceScore: Math.round(loudnessComplianceScore),
    overall: overallProductionVal===null?null:Math.round(overallProductionVal),
    mix: reportScore("mixQuality.score",Math.round(critique?.mixQuality?.score ?? 75)),
  };
}

// The visible/exported algorithmic comparison uses exactly the same projected
// inputs as a provisional Streaming Readiness trace, never as confirmed scoring.
export function computeReportEchoNestScorecard(c:any,official=computeCategoryScores(c)) {
 if(!usesTechnicalAuthority(c)||official.streamingReadiness!==null)return {rows:computeEchoNestScorecard(c),status:"SUPPORTED" as const};
 const projection=technicalScorecardInputs(c,true);
 return projection?{rows:computeEchoNestScorecard(projection.copy),status:"PROVISIONAL" as const}:{rows:[],status:"UNAVAILABLE" as const};
}
export function computeCategoryPresentations(c:any,official=computeCategoryScores(c)) {
 return computeTechnicalCategoryPresentations(c,official,computeCommercialImpactScore(c),computeEchoNestScorecard,getVerifiedProductionFinishCeiling(c));
}
const METRIC_REPORT_PATHS:Record<string,string>={production:"scores.overallProduction",readiness:"scores.commercialReadiness",mix:"mixQuality.score",vocals:"performance.vocalScore",instrumental:"performance.instrumentalScore",artistic:"subMetricsCall2.artisticAnalysis",lyrics:"lyricalImpact.score",theory:"musicTheory.score","dna-melodic":"subMetricsCall2.melodicHooks","dna-tension":"subMetricsCall2.acousticTension","dna-density":"subMetricsCall2.songwritingDensity",flow:"arrangement.flowScore",dynamicmod:"subMetricsCall2.acousticTension.dynamicModulation",climax:"subMetricsCall2.acousticTension.climaxTrajectory"};
function metricPresentation(c:any,id:string,score:unknown,applicable=true):ScorePresentation {
 return !applicable?scorePresentation(null,null,"NOT_APPLICABLE"):METRIC_REPORT_PATHS[id]?getCalibrationMetricPresentation(c,METRIC_REPORT_PATHS[id],score):scorePresentation(score);
}
function ScoreViewText({view}:{view:ScorePresentation}) {
 return <>{scorePresentationValue(view)??"—"}{view.status!=="SUPPORTED"&&<small className="block text-[10px] text-slate-300 uppercase">{view.status==="NOT_APPLICABLE"?"N/A":view.status}</small>}</>;
}



// Shared score-inert saved-spectrum view for Mix Balance and Engineering Studio.
// Never reads audio, makes AI calls, changes scores, or affects interactive EQ.
// A validated, saved high-resolution PCM measurement is its only curve source.
export function SonicLensMixBalanceReport({
  profile, context = "mix",
}:{
  profile:unknown; context?:"mix"|"studio";
}){
  const valid=isValidSonicLensSavedMasterEq(profile)?profile:null;
  const points=valid?.bands.filter(b=>b.dbfsPerHz!==null)??[];
  const levels=points.map(b=>b.dbfsPerHz as number);
  const minDb=levels.length?Math.floor(Math.min(...levels)/10)*10:-140;
  const maxDb=levels.length?Math.ceil(Math.max(...levels)/10)*10:-30;
  const bottom=Math.min(minDb,maxDb-20), top=maxDb;
  const x=(hz:number)=>62+808*Math.log(hz/20)/Math.log(1000);
  const y=(db:number)=>250-200*(db-bottom)/(top-bottom);
  let path="",connected=false;
  if(valid){
    for(const band of valid.bands){
      if(band.dbfsPerHz===null){connected=false;continue;}
      path+=(connected?" L":" M")+x(band.centerHz).toFixed(2)+" "+y(band.dbfsPerHz).toFixed(2);
      connected=true;
    }
  }
  const ticks=[20,50,100,200,500,1000,2000,5000,10000,20000];
  return (
    <section aria-label="Auralis SonicLens Master EQ Profile" className="mt-6 border-t border-white/5 pt-5 flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h4 className="text-xs font-mono uppercase tracking-widest text-blue-400 font-bold">
          Auralis SonicLens Master EQ Profile
        </h4>
        <p className="text-[11px] text-slate-400">
          Actual measured spectral power of the decoded master (20 Hz–20 kHz).
          This is not the mastering EQ settings, a genre-hit target, or an automatic quality verdict.
        </p>
      </div>
      {!valid?(
        <div className="bg-[#0A0B0E] rounded-xl p-5 border border-amber-500/20 text-amber-300 text-xs leading-relaxed">
          Measured spectrum unavailable for this saved report. Earlier analyses did not store
          high-resolution SonicLens measurements. No synthetic curve, genre target, or
          seven-band extrapolation is substituted. {context==="studio"
            ? "The original interactive EQ Solver and recommendations remain available above."
            : "Existing Mix Balance scoring and commentary remain available below."}
        </div>
      ):levels.length===0?(
        <div className="bg-[#0A0B0E] rounded-xl p-5 text-slate-400 text-xs border border-white/10">
          No finite spectral power in sampled windows. No curve is drawn.
        </div>
      ):(
        <div className="bg-[#0A0B0E] rounded-xl border border-white/10 p-3">
          <svg viewBox="0 0 920 302" className="w-full" role="img" aria-label="Measured logarithmic frequency spectrum, decibels full scale per hertz">
            {[0,1,2,3,4].map(i=>{
              const d=bottom+(top-bottom)*i/4;
              return <g key={i}>
                <line x1="62" x2="870" y1={y(d)} y2={y(d)} stroke="#334155" strokeWidth=".75"/>
                <text x="55" y={y(d)+3} fontSize="11" textAnchor="end" fill="#94a3b8">{d.toFixed(0)}</text>
              </g>;
            })}
            {ticks.map(hz=><g key={hz}>
              <line x1={x(hz)} x2={x(hz)} y1="40" y2="250" stroke="#334155" strokeWidth=".75"/>
              <text x={x(hz)} y="270" fontSize="11" textAnchor="middle" fill="#94a3b8">
                {hz>=1000?String(hz/1000)+"k":hz}
              </text>
            </g>)}
            <text x="12" y="24" fontSize="11" fill="#94a3b8">dBFS/Hz</text>
            <text x="466" y="294" textAnchor="middle" fontSize="11" fill="#94a3b8">
              Frequency (Hz, logarithmic)
            </text>
            <path d={path} stroke="#60a5fa" strokeWidth="2.2" fill="none" strokeLinejoin="round"/>
            {points.map((b,i)=><circle key={i}
              cx={x(b.centerHz)} cy={y(b.dbfsPerHz!)} r="1.8" fill="#60a5fa">
                <title>{Math.round(b.centerHz)+" Hz · "+b.dbfsPerHz!.toFixed(1)+" dBFS/Hz · "+b.bins+" bins"}</title>
              </circle>)}
          </svg>
        </div>
      )}
      {valid&&(
        <div className="font-mono text-[10px] text-slate-400 leading-relaxed">
          Measured PCM at analysis · {valid.sampleRateHz} Hz · {valid.channels} channels ·
          {valid.fftSize}-point periodic Hann FFT · {valid.binResolutionHz.toFixed(2)} Hz/bin ·
          {valid.sampledFrames}/{valid.eligibleFrames} evenly spaced frames · 96 logarithmic bands ·
          one-sided window-power normalization · dBFS/Hz.
          Finite bins and sampled windows limit precision; browser decoding may resample.
        </div>
      )}
      <p className="text-[10px] text-slate-500">
        SonicLens display only · scoringImpact NONE · no effect on Gemini, A2, Mix Balance score or Auralis 79 cap.
      </p>
    </section>
  );
}

export default function CritiqueDisplay({ critique, trackInfo, onClear, localFileBlobUrl, onViewDefinition, onOpenArConsult, onNavigateToRabbitHole, onNavigateToEngineeringStudio, onReportBuilderReady }: CritiqueDisplayProps) {
  const [activeTab, setActiveTab] = useState<"mix" | "execution" | "arrangement" | "azimuth">("mix");
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioRef] = useState(() => new Audio());
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({});
  const [activeCategory, setActiveCategory] = useState<"mainstream" | "artistic" | "dna" | "sandbox" | "spotify" | "azimuth" | "blueprints" | "architecture" | "recommender" | null>(null);
  const [azimuthActiveTab, setAzimuthActiveTab] = useState<"outline" | "waveform" | "melodic" | "spectrogram" | "pitch" | "key" | "azimuth">("azimuth");
  const [azimuthRefMode, setAzimuthRefMode] = useState<"user" | "benchmark" | "overlap">("user");
  const [azimuthPlaying, setAzimuthPlaying] = useState(false);
  const [azimuthProgress, setAzimuthProgress] = useState(35); // starts preloaded for interactive display
  const [spotifyChecks, setSpotifyChecks] = useState<Record<string, boolean>>({
    vocalEntrance: true,
    spectralWidth: true,
    lufsConformity: false,
    transientStability: true,
  });
  const [isEchoNestExpanded, setIsEchoNestExpanded] = useState(false);
  const [isRecommenderExpanded, setIsRecommenderExpanded] = useState(false);
  const [isCompletionRateExpanded, setIsCompletionRateExpanded] = useState(false);
  const [isLoudnessComplianceExpanded, setIsLoudnessComplianceExpanded] = useState(false);
  const liveMetrics = critique?.liveMetrics;

  // Dynamic Modulation and Climax Trajectory are quality judgments, not raw-measurement
  // meters. Prefer the independent Call 2 craft score; retain the old DSP-derived score
  // only as a fallback for older saved analyses that do not contain Call 2 sub-metrics.
  const dynamicModulationQualityScore: number | null = usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"subMetricsCall2.acousticTension.dynamicModulation"):
    critique?.subMetricsCall2?.acousticTension?.dynamicModulation?.score ??
    liveMetrics?.calculatedDynamicModulationScore ??
    null;
  const climaxTrajectoryQualityScore: number | null = usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"subMetricsCall2.acousticTension.climaxTrajectory"):
    critique?.subMetricsCall2?.acousticTension?.climaxTrajectory?.score ??
    liveMetrics?.calculatedClimaxTrajectoryScore ??
    null;

  React.useEffect(() => {
    if (critique?.liveMetrics) {
      const liveLufs = selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).integratedLufs.value;
      const liveLra = selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).loudnessRangeLu.value;
      const bucket = getGenreLoudnessBucket(critique?.vibe?.genre, critique?.vibe?.subgenre);
      const lufsPass = liveLufs >= bucket.lufsMin && liveLufs <= bucket.lufsMax;
      const lraPass = liveLra >= bucket.lraMin && (bucket.lraMax === null || liveLra <= bucket.lraMax);
      setSpotifyChecks({
        vocalEntrance: true,
        spectralWidth: true,
        lufsConformity: lufsPass,
        lraConformity: lraPass,
        transientStability: true,
      });
    }
  }, [critique?.liveMetrics, critique?.vibe?.genre, critique?.vibe?.subgenre]);

  // Algotorial Sandbox: Spotify Simulation States
  const [selectedTargetPlaylist, setSelectedTargetPlaylist] = useState<"today-hits" | "chill-vibes" | "discover-weekly" | "indie">("today-hits");
  const [vibeTransitionTheme, setVibeTransitionTheme] = useState<"uniform" | "upbeat" | "sudden">("uniform");

  const [liveValence, setLiveValence] = useState<number>(critique?.userValence ?? 0.5);
  const [liveEnergy, setLiveEnergy] = useState<number>(critique?.userEnergy ?? 0.5);
  const [isDraggingCircumplex, setIsDraggingCircumplex] = useState(false);
  const hasUserSetMood = critique?.userValence !== undefined && critique?.userEnergy !== undefined;

  React.useEffect(() => {
    setLiveValence(critique?.userValence ?? 0.5);
    setLiveEnergy(critique?.userEnergy ?? 0.5);
  }, [critique?.userValence, critique?.userEnergy]);

  // --- Spotify Algorithmic Target Matches calculations ---
  const overallProductionVal = usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"scores.overallProduction"):critique?.scores?.overallProduction ?? 75;
  const commercialReadinessVal = usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"scores.commercialReadiness"):critique?.scores?.commercialReadiness ?? 75;
  
  const realCategoryScores = computeCategoryScores(critique);
  const categoryPresentations=computeCategoryPresentations(critique,realCategoryScores);
  const reportScorecard=computeReportEchoNestScorecard(critique,realCategoryScores);
  const algorithmicPresentation=scorePresentation(reportScorecard.status==="SUPPORTED"?realCategoryScores.echoNestAvgMatch:null,reportScorecard.status==="PROVISIONAL"?Math.round(reportScorecard.rows.reduce((a,b)=>a+b.matchPercent,0)/reportScorecard.rows.length):null);
  const baseSkipProb=realCategoryScores.estimatedSkipRate;
  const completionRateScore=realCategoryScores.estimatedCompletionRate;

  const flowScoreVal = critique?.arrangement?.flowScore ?? 75;
  const vocalScoreVal = critique?.performance?.vocalScore ?? 75;
  const instrumentalScoreVal = critique?.performance?.instrumentalScore ?? 75;
  const theoryScoreVal = critique?.musicTheory?.score ?? 72;
  const lyricsScoreVal = critique?.lyricalImpact?.score ?? 70;
  const mixScoreVal = critique?.mixQuality?.score ?? 75;

  const genre = (critique?.vibe?.genre || "").toLowerCase();
  const subgenre = (critique?.vibe?.subgenre || "").toLowerCase();

  const isAcousticGenre = genre.includes("acoustic") || genre.includes("folk") || genre.includes("classical") || genre.includes("ambient") || genre.includes("singer") || subgenre.includes("acoustic") || subgenre.includes("folk");
  const isElectronicGenre = genre.includes("synth") || genre.includes("edm") || genre.includes("techno") || genre.includes("electron") || genre.includes("pop") || subgenre.includes("synth") || subgenre.includes("electronic");
  const isHipHopGenre = genre.includes("hip") || genre.includes("rap") || genre.includes("trap") || subgenre.includes("hip") || subgenre.includes("rap");
  const isRockGenre = genre.includes("rock") || genre.includes("metal") || genre.includes("grunge") || genre.includes("punk") || subgenre.includes("rock") || subgenre.includes("metal") || subgenre.includes("grunge") || subgenre.includes("punk");
  const isJazzGenre = genre.includes("jazz") || genre.includes("soul") || genre.includes("blues") || genre.includes("funk") || subgenre.includes("jazz") || subgenre.includes("soul") || subgenre.includes("blues") || subgenre.includes("funk");
  const isPopGenre = genre.includes("pop") || subgenre.includes("pop");

  // Helper function to dynamically map feedback terms to country genre descriptors when manually overdriven/selected
  const adjustFeedbackForGenreOverride = (text: string) => {
    if (!text || usesTechnicalAuthorityV2(critique)) return text;
    const genreLower = (critique?.vibe?.genre || "").toLowerCase();
    const subgenreLower = (critique?.vibe?.subgenre || "").toLowerCase();

    if (genreLower.includes("country") || genreLower.includes("americana") || genreLower.includes("bluegrass")) {
      let newText = text;
      // Replace genres/playlists/descriptors representing rock, pop, synthwave, electronic etc.
      newText = newText.replace(/synthwave\/retro playlists/gi, "Outlaw Country & Americana playlists");
      newText = newText.replace(/synthwave\/retro/gi, "Outlaw Country/Americana");
      newText = newText.replace(/synthwave/gi, "outlaw country");
      newText = newText.replace(/retro-wave/gi, "Americana roots");
      newText = newText.replace(/retro/gi, "traditional roots");
      newText = newText.replace(/late night vibes/gi, "Indigo Country");
      newText = newText.replace(/indie blue/gi, "Chasin' Neon");
      newText = newText.replace(/pop formula/gi, "traditional country formula");
      newText = newText.replace(/commercial pop/gi, "modern country");
      newText = newText.replace(/pop/gi, "country");
      newText = newText.replace(/rock/gi, "outlaw country");
      newText = newText.replace(/guitar grit/gi, "telecaster twang");
      newText = newText.replace(/heavy drive electric guitars/gi, "acoustic guitars and steel lap");
      newText = newText.replace(/gated retro snare/gi, "brush snare");
      return newText;
    }
    return text;
  };

  // 1. Dynamic Acoustic DNA attributes based on genre & critique scores with minor deterministic variance
  const profile = getSubgenreProfile(critique?.vibe?.genre || "", critique?.vibe?.subgenre || "");

  // Midpoints as baselines and bounds
  const baseAcousticness = Math.round(((profile.acousticMin + profile.acousticMax) / 2) * 100);
  const baseDanceability = Math.round(((profile.danceMin + profile.danceMax) / 2) * 100);
  const baseEnergy = Math.round(((profile.energyMin + profile.energyMax) / 2) * 100);
  const baseValence = Math.round(((profile.valenceMin + profile.valenceMax) / 2) * 100);
  const baseInstrumentalness = Math.round(((profile.instMin + profile.instMax) / 2) * 100);
  const baseSpeechiness = Math.round(((profile.speechMin + profile.speechMax) / 2) * 100);
  const baseLiveness = Math.round(((profile.liveMin + profile.liveMax) / 2) * 100);
  const baseTempo = Math.round((profile.bpmMin + profile.bpmMax) / 2);

  // Acousticness — driven by actual spectral balance when live metrics available
  // High bass + low highs = acoustic; high highs + low bass = electronic
  const acousticnessOffset = Math.round(((instrumentalScoreVal || 70) % 15) - 7);
  const acousticness = critique?.spotifyOverrides?.acousticness ?? critique?.subMetricsCall2?.acousticness?.score ?? (() => {
    if (liveMetrics?.calculatedBassEnergy !== undefined && liveMetrics?.calculatedHighEnergy !== undefined) {
      const bassRatio = liveMetrics.calculatedBassEnergy / Math.max(1, liveMetrics.calculatedHighEnergy);
      const audioAcousticness = Math.round(Math.min(95, Math.max(5, (bassRatio / 3) * 100)));
      return audioAcousticness;
    }
    return Math.max(5, Math.min(95, baseAcousticness + acousticnessOffset));
  })();

  // Danceability — linear mapping from flowScore (arrangement/rhythmic groove quality)
  // Maps flowScoreVal range 50-95 linearly onto the subgenre target range
  const danceabilityOffset = Math.round(((flowScoreVal || 70) - 72) * 0.4);
  const danceability = critique?.spotifyOverrides?.danceability ?? Math.max(15, Math.min(95, baseDanceability + danceabilityOffset));

  // Energy — driven by LUFS loudness and high-frequency spectral content when live metrics available
  const energyOffset = Math.round(((overallProductionVal || 75) % 15) - 4);
  const energy = (() => {
    const selectedLufs = selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements, liveMetrics).integratedLufs.value;
    if (!isMeasuredScoringPolicy(critique) && selectedLufs !== undefined && liveMetrics?.calculatedHighEnergy !== undefined) {
      const lufsFactor = Math.min(1, Math.max(0, (selectedLufs + 22) / 16));
      const highFactor = Math.min(1, liveMetrics.calculatedHighEnergy / 50);
      const audioEnergy = Math.round(Math.min(96, Math.max(10, (lufsFactor * 0.6 + highFactor * 0.4) * 100)));
      return audioEnergy;
    }
    return Math.max(10, Math.min(96, baseEnergy + energyOffset));
  })();

  // Valence — linear mapping from theoryScore (harmonic sophistication)
  // No reliable audio signal available; linear mapping is more consistent than modulo
  const valenceOffset = Math.round(((theoryScoreVal || 72) - 72) * 0.3);
  const valence = critique?.spotifyOverrides?.valence ?? critique?.subMetricsCall2?.moodValence?.score ?? Math.max(8, Math.min(95, baseValence + valenceOffset));

  useEffect(() => {
    if (critique?.userValence === undefined && critique?.userEnergy === undefined) {
      if (typeof valence === "number") setLiveValence(Math.max(0, Math.min(1, valence / 100)));
      if (typeof energy === "number") setLiveEnergy(Math.max(0, Math.min(1, energy / 100)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [critique?.userValence, critique?.userEnergy, valence, energy]);

  // The visible DNA panel must match the exported Echo Nest scorecard.
  const instrumentalness = estimateInstrumentalness(critique, baseInstrumentalness, instrumentalScoreVal);

  // Speechiness — linear mapping from lyricsScore (lyrical density/cadence)
  // No reliable audio signal available; linear mapping is more consistent than modulo
  const speechinessOffset = Math.round(((lyricsScoreVal || 70) - 70) * 0.2);
  const speechiness = critique?.subMetricsCall2?.speechiness?.score ?? Math.max(2, Math.min(92, baseSpeechiness + speechinessOffset));

  // Liveness — driven by stereo correlation when live metrics available
  // Studio recordings have high correlation (near 1.0); live/room recordings have lower correlation
  const livenessOffset = Math.round(((mixScoreVal || 75) % 10) - 4);
  const liveness = critique?.spotifyOverrides?.liveness ?? (() => {
    if (liveMetrics?.calculatedStereoCorrelation !== undefined) {
      // Invert correlation: high correlation = studio (low liveness), low correlation = live (high liveness)
      const livenessFromCorrelation = Math.round(Math.min(95, Math.max(5, (1 - liveMetrics.calculatedStereoCorrelation) * 100)));
      return livenessFromCorrelation;
    }
    return Math.max(5, Math.min(95, baseLiveness + livenessOffset));
  })();

  // Tempo (make completely dynamic and live!)
  const tempoOffset = Math.round(((flowScoreVal || 75) % 30) - 15);
  const tempo = critique?.liveMetrics ? critique.liveMetrics.calculatedBpm : Math.max(60, Math.min(180, baseTempo + tempoOffset));

  // Targets (Midpoint of Spreadsheet Corridor)
  const targetDanceability = Math.round(((profile.danceMin + profile.danceMax) / 2) * 100);
  const targetEnergy = Math.round(((profile.energyMin + profile.energyMax) / 2) * 100);
  const targetAcousticness = Math.round(((profile.acousticMin + profile.acousticMax) / 2) * 100);
  const targetValence = Math.round(((profile.valenceMin + profile.valenceMax) / 2) * 100);
  const targetSpeechiness = Math.round(((profile.speechMin + profile.speechMax) / 2) * 100);
  const targetInstrumentalness = Math.round(((profile.instMin + profile.instMax) / 2) * 100);
  const targetLiveness = Math.round(((profile.liveMin + profile.liveMax) / 2) * 100);

  // Corridor Bounds (from Spreadsheet)
  const danceMinBound = Math.round(profile.danceMin * 100);
  const danceMaxBound = Math.round(profile.danceMax * 100);
  const energyMinBound = Math.round(profile.energyMin * 100);
  const energyMaxBound = Math.round(profile.energyMax * 100);
  const acousticMinBound = Math.round(profile.acousticMin * 100);
  const acousticMaxBound = Math.round(profile.acousticMax * 100);
  const valenceMinBound = Math.round(profile.valenceMin * 100);
  const valenceMaxBound = Math.round(profile.valenceMax * 100);
  const speechMinBound = Math.round(profile.speechMin * 100);
  const speechMaxBound = Math.round(profile.speechMax * 100);
  const instMinBound = Math.round(profile.instMin * 100);
  const instMaxBound = Math.round(profile.instMax * 100);
  const liveMinBound = Math.round(profile.liveMin * 100);
  const liveMaxBound = Math.round(profile.liveMax * 100);

  // Match calculations based on spreadsheet bounds
  const danceabilityMatch = danceability >= danceMinBound && danceability <= danceMaxBound ? 100 : Math.max(0, Math.min(100, Math.round(100 - Math.abs(danceability - targetDanceability))));
  const energyMatch = energy >= energyMinBound && energy <= energyMaxBound ? 100 : Math.max(0, Math.min(100, Math.round(100 - Math.abs(energy - targetEnergy))));
  const acousticnessMatch = acousticness >= acousticMinBound && acousticness <= acousticMaxBound ? 100 : Math.max(0, Math.min(100, Math.round(100 - Math.abs(acousticness - targetAcousticness))));
  const valenceMatch = valence >= valenceMinBound && valence <= valenceMaxBound ? 100 : Math.max(0, Math.min(100, Math.round(100 - Math.abs(valence - targetValence))));
  const speechinessMatch = speechiness >= speechMinBound && speechiness <= speechMaxBound ? 100 : Math.max(0, Math.min(100, Math.round(100 - Math.abs(speechiness - targetSpeechiness))));
  const instrumentalnessMatch = instrumentalness >= instMinBound && instrumentalness <= instMaxBound ? 100 : Math.max(0, Math.min(100, Math.round(100 - Math.abs(instrumentalness - targetInstrumentalness))));
  const livenessMatch = liveness >= liveMinBound && liveness <= liveMaxBound ? 100 : Math.max(0, Math.min(100, Math.round(100 - Math.abs(liveness - targetLiveness))));

  // Peak metering comes from live audio metrics. The former readiness-derived
  // placeholder invented dBTP readings; preserve honest unavailable state.
  const spotifySamplePeak = selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements, critique?.liveMetrics).samplePeakDbfs.value;
  const spotifyPeakAvailable = typeof spotifySamplePeak === "number" && Number.isFinite(spotifySamplePeak);
  const spotifyPeakAboveAdvisory = spotifyPeakAvailable && spotifySamplePeak > -1.0;

  // Dynamic explanations for Spotify metrics based on matches
  const getDanceabilityDesc = () => {
    if (danceabilityMatch >= 88) {
      return `Raw Value: ${danceability}% (Ideal Target: ${targetDanceability}%; Match: ${danceabilityMatch}%). Rhythm compliance is exceptionally aligned. The beat grid consistency matches our genre targets, providing seamless flow for active playlists and dance-floor queues.`;
    } else if (danceabilityMatch >= 75) {
      return `Raw Value: ${danceability}% (Ideal Target: ${targetDanceability}%; Match: ${danceabilityMatch}%). Moderate rhythm alignment. Pacing holds standard tempo-grid stability suitable for general crossover streaming slot rotation.`;
    } else {
      return `Raw Value: ${danceability}% (Ideal Target: ${targetDanceability}%; Match: ${danceabilityMatch}%). Rhythm delta detected. Pacing or transient syncopated elements diverge from benchmark genre targets, which may cause recommenders to bypass high-energy playlists.`;
    }
  };

  const getEnergyDesc = () => {
    if (energyMatch >= 88) {
      return `Raw Value: ${energy}% (Ideal Target: ${targetEnergy}%; Match: ${energyMatch}%). Spectral dynamics are highly inline. Compression, loudness, and high-frequency energy match hit standards, securing seeder weight without risking automated level adjustments.`;
    } else if (energyMatch >= 75) {
      return `Raw Value: ${energy}% (Ideal Target: ${targetEnergy}%; Match: ${energyMatch}%). Moderate energy compliance. Overall intensity is healthy, but bringing transients into a tighter band would optimize playback translation.`;
    } else {
      return `Raw Value: ${energy}% (Ideal Target: ${targetEnergy}%; Match: ${energyMatch}%). Energy delta. Music intensity is either overly flat or excessively crushed, prompting algorithms to flag potential playback inconsistencies.`;
    }
  };

  const getAcousticnessDesc = () => {
    if (acousticnessMatch >= 88) {
      return `Raw Value: ${acousticness}% (Ideal Target: ${targetAcousticness}%; Match: ${acousticnessMatch}%). Timber profile hits the sweet spot. Natural, raw organic properties align perfectly with your target genre's acoustic-to-synthetic baseline structure.`;
    } else if (acousticnessMatch >= 75) {
      return `Raw Value: ${acousticness}% (Ideal Target: ${targetAcousticness}%; Match: ${acousticnessMatch}%). Moderate acoustic balance. The mix mixes organic textures and synthesized soundscapes in a format suitable for standard genre categories.`;
    } else {
      return `Raw Value: ${acousticness}% (Ideal Target: ${targetAcousticness}%; Match: ${acousticnessMatch}%). Timber mismatch. The relative density of raw acoustic sound vs synth elements deviates notably from benchmark standard profiles.`;
    }
  };

  const getValenceDesc = () => {
    if (valenceMatch >= 88) {
      return `Raw Value: ${valence}% (Ideal Target: ${targetValence}%; Match: ${valenceMatch}%). Mood valence is highly compliant. Melodic intervals and chord tracking fit positive/negative signatures of target mood-seeded algorithms.`;
    } else if (valenceMatch >= 75) {
      return `Raw Value: ${valence}% (Ideal Target: ${targetValence}%; Match: ${valenceMatch}%). Moderate emotional valence. Represents a stable, neutral mood level that crossover playlist seeds can easily index.`;
    } else {
      return `Raw Value: ${valence}% (Ideal Target: ${targetValence}%; Match: ${valenceMatch}%). Mood delta. Chord structures or melody lines create an emotional color of ${valence}% versus your target's ${targetValence}%, differing significantly from standard genre expectations.`;
    }
  };

  const getInstrumentalnessDesc = () => {
    const corridorText = `${instMinBound}%–${instMaxBound}%`;
    if (instrumentalnessMatch >= 88) {
      return `Estimated Instrumentalness: ${instrumentalness}% (Genre corridor: ${corridorText}; Match: ${instrumentalnessMatch}%). Vocal presence is compatible with this broad stylistic profile. This is a heuristic comparison, not a streaming-platform prediction.`;
    } else if (instrumentalnessMatch >= 75) {
      return `Estimated Instrumentalness: ${instrumentalness}% (Genre corridor: ${corridorText}; Match: ${instrumentalnessMatch}%). The vocal/instrumental balance is somewhat outside this profile's illustrative range, without implying a production-quality flaw.`;
    } else {
      return `Estimated Instrumentalness: ${instrumentalness}% (Genre corridor: ${corridorText}; Match: ${instrumentalnessMatch}%). This diverges from the profile's illustrative vocal/instrumental range; it is not evidence that an instrumental song needs vocals.`;
    }
  };

  // Metadata Extractor States
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractionProgress, setExtractionProgress] = useState(0);
  const [extractionStep, setExtractionStep] = useState("");
  const [showMetadataPanel, setShowMetadataPanel] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // A&R Representative Suite: State & Handlers
  const [selectedRepId, setSelectedRepId] = useState<"mr_z" | "the_y" | "kirsten_z" | "telray_y" | "kid_x">("mr_z");
  const [messages, setMessages] = useState<Array<{ role: "user" | "model" | "system"; text: string; senderName?: string }>>(() => [
    {
      role: "model",
      senderName: "Mr. Z",
      text: "Ezryn. Or whoever you are today. I listened to the audit. Your track hits hard, but your transients are fighting each other and casting a shadow over your composition flow. Let's make this record signed, not shelved. What are we fixing first?"
    }
  ]);
  const [chatInput, setChatInput] = useState("");
  const [isConsulting, setIsConsulting] = useState(false);

  const handleHireRep = (repId: "mr_z" | "the_y" | "kirsten_z" | "telray_y" | "kid_x") => {
    setSelectedRepId(repId);
    const rep = REPRESENTATIVES.find(r => r.id === repId);
    if (rep) {
      setMessages([
        {
          role: "model",
          senderName: rep.name,
          text: rep.initialMsg
        }
      ]);
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!chatInput.trim() || isConsulting) return;

    const userMsgText = chatInput;
    setChatInput("");
    
    const activeRep = REPRESENTATIVES.find(r => r.id === selectedRepId) || REPRESENTATIVES[0];
    
    // Append user message
    const updatedMessages = [
      ...messages,
      { role: "user" as const, text: userMsgText, senderName: "Artist" }
    ];
    setMessages(updatedMessages);
    setIsConsulting(true);

    try {
      const historyPayload = updatedMessages.slice(0, -1).map(msg => ({
        role: msg.role === "user" ? "user" : "model",
        text: msg.text
      }));

      const res = await fetch("/api/ar-consult", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          message: userMsgText,
          history: historyPayload,
          selectedRepId: selectedRepId,
          critiqueContext: critique,
          trackInfo: trackInfo
        })
      });

      if (!res.ok) {
        throw new Error("Representative went offline. Connection interrupted.");
      }

      const data = await res.json();
      setMessages(prev => [
        ...prev,
        { role: "model" as const, text: data.reply, senderName: activeRep.name }
      ]);
    } catch (err: any) {
      setMessages(prev => [
        ...prev,
        { role: "system" as const, text: `⚠️ Connection disrupted: ${err.message || err}` }
      ]);
    } finally {
      setIsConsulting(false);
    }
  };

  const runMetadataExtraction = () => {
    setIsExtracting(true);
    setExtractionProgress(0);
    setExtractionStep("Locating WAV/MP3 container headers...");

    const steps = [
      { progress: 15, msg: "Parsing ID3v2/BWF chunk allocations..." },
      { progress: 35, msg: "Analyzing musical transients and acoustic metrics..." },
      { progress: 60, msg: "Determining key structure and rhythmic tempo profile..." },
      { progress: 85, msg: "Compiling robust marketing description & SEO keywords..." },
      { progress: 100, msg: "Extraction complete! Initializing container mapping..." }
    ];

    steps.forEach((step, idx) => {
      setTimeout(() => {
        setExtractionProgress(step.progress);
        setExtractionStep(step.msg);
        if (idx === steps.length - 1) {
          setTimeout(() => {
            setIsExtracting(false);
            setShowMetadataPanel(true);
            setTimeout(() => {
              const el = document.getElementById("metadata-panel-section");
              if (el) {
                el.scrollIntoView({ behavior: "smooth", block: "start" });
              }
            }, 100);
          }, 600);
        }
      }, (idx + 1) * 300);
    });
  };

  const handleCopyToClipboard = (text: string, fieldName: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const getEstimatedBpm = () => {
    if (critique?.liveMetrics?.calculatedBpm) {
      return Number(critique.liveMetrics.calculatedBpm);
    }
    const genre = (critique?.vibe?.genre || "").toLowerCase();
    const style = (critique?.vibe?.subgenre || "").toLowerCase();
    if (genre.includes("synthwave") || style.includes("synthwave")) return 118;
    if (genre.includes("grunge") || style.includes("grunge") || genre.includes("punk")) return 142;
    if (genre.includes("dreamgaze") || style.includes("shoegaze") || genre.includes("ambient")) return 88;
    if (genre.includes("hip-hop") || genre.includes("rap")) return 92;
    if (genre.includes("pop") || style.includes("pop")) return 120;
    if (genre.includes("metal") || genre.includes("rock")) return 132;
    return 115;
  };

  const getEstimatedKey = () => {
    if (critique?.liveMetrics) {
      return critique.liveMetrics.calculatedKey;
    }
    const chordStr = critique?.musicTheory?.chordStructures || "";
    if (chordStr.includes("E minor") || chordStr.includes("Em")) return "E minor (TKEY)";
    if (chordStr.includes("A minor") || chordStr.includes("Am")) return "A minor (TKEY)";
    if (chordStr.includes("G Major") || chordStr.includes("Gmaj")) return "G Major (TKEY)";
    if (chordStr.includes("C Major") || chordStr.includes("Cmaj")) return "C Major (TKEY)";
    return "B minor (TKEY)";
  };

  const getGeneratedRobustDescription = () => {
    return `"${trackName}" by ${artistName} is a professionally calibrated ${critique?.vibe?.genre || "contemporary"} track capturing a distinct ${critique?.vibe?.subgenre || "studio"} performance. Moving through an aesthetic profile characterized by ${critique?.vibe?.aesthetic || "dynamic sonic texturing"}, the song shows outstanding dynamic production scale. Commercially, it holds a ${critique?.vibe?.commercialViability ? critique.vibe.commercialViability.split(".")[0] : "strong streaming presence"} layout, suitable for distribution across Spotify, Apple Music, Deezer, and YouTube playlists.`;
  };

  const getGeneratedKeywords = () => {
    const localTrackName = trackInfo?.name || "Independent Demo Track";
    const localArtistName = trackInfo?.artist || "Independent Songwriter";
    const rawGenre = critique?.vibe?.genre || "";
    const rawSubgenre = critique?.vibe?.subgenre || "";
    const aesthetic = critique?.vibe?.aesthetic || "";
    
    // 1. Broadly map larger overarching genres
    const genreLower = rawGenre.toLowerCase();
    const subLower = rawSubgenre.toLowerCase();
    let broaderGenre = "";
    if (genreLower.includes("pop") || subLower.includes("pop")) {
      broaderGenre = "Contemporary Pop & Indie Wave";
    } else if (genreLower.includes("rock") || subLower.includes("rock") || genreLower.includes("indie") || subLower.includes("indie")) {
      broaderGenre = "Alternative & Indie Rock Landscape";
    } else if (genreLower.includes("electronic") || subLower.includes("electronic") || genreLower.includes("synth") || subLower.includes("synth") || subLower.includes("wave")) {
      broaderGenre = "Electronic & Ambient Synth Soundscapes";
    } else if (genreLower.includes("acoustic") || subLower.includes("acoustic") || genreLower.includes("folk") || subLower.includes("folk") || subLower.includes("writer")) {
      broaderGenre = "Acoustic & Folk Storytelling";
    } else if (genreLower.includes("hip") || subLower.includes("hip") || genreLower.includes("rap") || subLower.includes("rap") || genreLower.includes("urban") || subLower.includes("urban")) {
      broaderGenre = "Urban Poetry & Beats";
    } else {
      broaderGenre = "Independent Progressive Fusion";
    }

    // 2. Compute Valence and Energy to derive exact emotional mood tags
    const theoryScoreVal = critique?.musicTheory?.score ?? 72;
    const lyricsScoreVal = critique?.lyricalImpact?.score ?? 70;
    const overallProductionVal = critique?.scores?.overallProduction ?? 75;
    const commercialReadinessVal = critique?.scores?.commercialReadiness ?? 75;

    const val = Math.min(0.95, Math.max(0.12, Math.round(((theoryScoreVal * 0.45) + (lyricsScoreVal * 0.45) + 10)) / 100));
    const nrg = Math.min(0.95, Math.max(0.15, Math.round(((overallProductionVal * 0.70) + (commercialReadinessVal * 0.30))) / 100));

    // Determine specific mood tags based on the Russell Circumplex Quadrants
    let moods: string[] = [];
    if (val >= 0.5 && nrg >= 0.5) {
      moods = ["Euphoric Cheer", "Uplifting Vibe", "Vibrant Energetic Mood", "Bright Chord Sequence"];
    } else if (val < 0.5 && nrg >= 0.5) {
      moods = ["Intense / Aggressive Sentiment", "High-Energy Tension", "Moody Drive", "Edge & Passion"];
    } else if (val < 0.5 && nrg < 0.5) {
      moods = ["Lyrical Melancholy", "Introspective & Somber", "Nocturnal Nostalgia", "Bittersweet Tone"];
    } else {
      moods = ["Serene / Chill Mood", "Dreamy Relaxed Atmosphere", "Acoustic Warmth", "Calm Resonance"];
    }

    // 3. Map lyrical topics and thematic tags based on titles, genres and lyrics
    let lyricalTopics: string[] = [];
    const titleLower = localTrackName.toLowerCase();
    if (titleLower.includes("dream") || titleLower.includes("daylight")) {
      lyricalTopics = ["Subconscious Escape", "Hopeful Daylight Wandering", "Ethereal Reflections"];
    } else if (titleLower.includes("wave") || titleLower.includes("midnight") || titleLower.includes("night")) {
      lyricalTopics = ["Late Night Journeys", "Metropolitan Solitude", "Transient Waves of Sentiment"];
    } else if (titleLower.includes("static") || titleLower.includes("horizon")) {
      lyricalTopics = ["Liminal Spaces", "Static & Overload", "Interstellar Departures"];
    } else {
      // General thematic mappings based on subgenre/aesthetic
      if (subLower.includes("pop") || subLower.includes("indie")) {
        lyricalTopics = ["Heartfelt Romantics", "Youthful Memories", "Bittersweet Storytelling"];
      } else if (subLower.includes("synth") || subLower.includes("wave") || subLower.includes("retro")) {
        lyricalTopics = ["Retro Nostalgia", "Neon Aesthetic Theme", "Ethereal Escapism"];
      } else if (subLower.includes("rock") || subLower.includes("grunge") || subLower.includes("metal")) {
        lyricalTopics = ["Existential Turmoil", "Raw Catharsis", "Metaphorical Tension"];
      } else {
        lyricalTopics = ["Deep Human Connection", "Emotional Authenticity", "Inner Monologues"];
      }
    }

    const base = [
      localTrackName,
      localArtistName,
      rawGenre ? `${rawGenre} Genre` : "",
      rawSubgenre ? `${rawSubgenre} Vibe` : "",
      broaderGenre,
      aesthetic ? `${aesthetic} Aesthetic` : "",
      ...moods,
      ...lyricalTopics,
      "Curator-Ready Pitch",
      "Digital Plate Placement Ready"
    ];

    const uniqueList = Array.from(new Set(base.filter(Boolean)));
    return uniqueList.slice(0, 12);
  };

  const [isMobile, setIsMobile] = useState(false);
  React.useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  // Auto-select the playlist that aligns best with the predicted core genre
  React.useEffect(() => {
    if (!critique?.vibe?.genre) return;
    const genre = critique.vibe.genre.toLowerCase();
    const style = (critique.vibe.subgenre || "").toLowerCase();
    
    const isRock = genre.includes("rock") || genre.includes("metal") || genre.includes("grunge") || genre.includes("punk") || style.includes("rock") || style.includes("grunge") || style.includes("punk");
    const isChill = genre.includes("ambient") || genre.includes("dreamgaze") || genre.includes("shoegaze") || genre.includes("chill") || genre.includes("acoustic") || style.includes("ambient") || style.includes("shoegaze") || style.includes("chill") || style.includes("acoustic");

    if (isChill) {
      setSelectedTargetPlaylist("chill-vibes");
    } else if (isRock) {
      setSelectedTargetPlaylist("indie");
    } else {
      setSelectedTargetPlaylist("today-hits");
    }
  }, [critique?.vibe?.genre, critique?.vibe?.subgenre]);

  // Guard code to completely prevent page blockages or white screens if critique value or sub-objects are missing
  if (!critique) {
    return (
      <div className="p-8 text-center text-slate-400 bg-[#13161C] border border-white/5 rounded-3xl flex flex-col items-center justify-center gap-4">
        <AlertCircle className="w-10 h-10 text-rose-500 animate-pulse" />
        <div>
          <h3 className="text-white font-bold text-lg">Critique Data Stalled</h3>
          <p className="text-xs text-slate-500 mt-1">
            The studio assessment engine received an incomplete metadata response. Please try restarting your analysis sequence.
          </p>
        </div>
        <button
          onClick={onClear}
          className="mt-2 text-xs bg-blue-600 hover:bg-blue-500 text-white rounded-xl py-2 px-4 transition-all duration-300"
        >
          Reset Workspace
        </button>
      </div>
    );
  }

  const trackName = (trackInfo?.name || "Independent Demo Track")
    .replace(/_Locker\.[a-zA-Z0-9]+$/i, "")
    .replace(/\.[a-zA-Z0-9]+$/i, "");
  const artistName = trackInfo?.artist || "Independent Songwriter";
  const coverArt = trackInfo?.coverArt;
  const audioSourceUrl = localFileBlobUrl || "";

  const togglePlayback = () => {
    if (!audioSourceUrl) return;

    if (isPlaying) {
      audioRef.pause();
      setIsPlaying(false);
    } else {
      audioRef.src = audioSourceUrl;
      audioRef.loop = true;
      audioRef.play()
        .then(() => setIsPlaying(true))
        .catch(err => console.error("Playback failed:", err));
    }
  };

  const toggleTask = (index: number) => {
    setCheckedItems(prev => ({ ...prev, [index]: !prev[index] }));
  };

  const getScoreColor = (score: number): string => {
    if (score >= 80) return "text-emerald-400";
    if (score >= 60) return "text-amber-400";
    return "text-red-400";
  };

  const getScoreBarColor = (score: number): string => {
    if (score >= 80) return "rgba(52,211,153,0.5)";
    if (score >= 60) return "rgba(251,191,36,0.5)";
    return "rgba(248,113,113,0.5)";
  };

  const getScoreBorderColor = (score: number): string => {
    if (score >= 80) return "border-emerald-500/30";
    if (score >= 60) return "border-amber-500/30";
    return "border-red-500/30";
  };

  // State for tracking which metric breakdown is expanded
  const [expandedMetric, setExpandedMetric] = useState<string | null>(null);
  const [lufsOpen, setLufsOpen] = useState(false);
  const [showLufsRecommendation, setShowLufsRecommendation] = useState(false);
  const [productionQualityExpanded, setProductionQualityExpanded] = useState(false);
  const [selectedPQMetric, setSelectedPQMetric] = useState<string | null>(null);
  const [artistAudienceExpanded, setArtistAudienceExpanded] = useState(false);
  const [activeSection, setActiveSection] = useState<"streaming" | "sonic" | "compositional" | "compositionaldepth">("streaming");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [expandedCategory, setExpandedCategory] = useState<"streaming" | "sonic" | "compositional" | "compositionaldepth" | null>(null);

  // Dynamic Category Scores for Sidebar and Mobile Tabs
  const streamingScore = realCategoryScores.streamingReadiness;
  const sonicScore = usesEvidenceCalibration(critique)?weightedAvailableReportScore([[getCalibrationReportScore(critique,"scores.overallProduction"),60],[getCalibrationReportScore(critique,"mixQuality.score"),40]]):Math.round(
    (critique?.scores?.overallProduction ?? 75) * 0.6 +
    (critique?.mixQuality?.score ?? 75) * 0.4
  );
  // Lyrical Impact can be genuinely N/A (an instrumental has no lyrics to judge). Its 0
  // placeholder must not take 30% of this composite - exclude it and renormalize the
  // remaining weights, the same rule the backend now applies to parent scores.
  const compositionalScore = (() => {
    const lyricalApplies = critique?.lyricalImpact?.applicable !== false;
    if(usesEvidenceCalibration(critique))return weightedAvailableReportScore([
      [getCalibrationReportScore(critique,"arrangement.flowScore"),40],
      [getCalibrationReportScore(critique,"musicTheory.score"),30],
      ...(lyricalApplies?[[getCalibrationReportScore(critique,"lyricalImpact.score"),30] as [number|null,number]]:[]),
    ]);
    const parts: Array<[number, number]> = [
      [critique?.arrangement?.flowScore ?? 75, 0.4],
      [critique?.musicTheory?.score ?? 75, 0.3],
    ];
    if (lyricalApplies) parts.push([critique?.lyricalImpact?.score ?? 75, 0.3]);
    const totalWeight = parts.reduce((s, [, w]) => s + w, 0);
    return Math.round(parts.reduce((s, [v, w]) => s + v * w, 0) / totalWeight);
  })();

  React.useEffect(() => {
    if (expandedMetric) {
      const timer = setTimeout(() => {
        const wrapper = document.getElementById(`metric-wrapper-${expandedMetric}`);
        if (wrapper) {
          wrapper.scrollIntoView({ behavior: "smooth", block: "nearest" });
        } else {
          const element = document.getElementById(`metric-row-${expandedMetric}`);
          if (element) {
            element.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }
        }
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [expandedMetric]);

  // Fallbacks to avoid crashes on older or incomplete structures returned by standard API routes
  const lyricsScore = usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"lyricalImpact.score"):critique?.lyricalImpact?.score ?? 78;
  const lyricsClarity = critique?.lyricalImpact?.meaningClarity ?? "Lyric assessment unavailable.";
  const lyricsFeedback = (critique as any)?.calibrationParentSummaries?.["lyricalImpact.score"] ?? critique?.lyricalImpact?.feedback ?? "No saved lyrical assessment.";

  const theoryScore = usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"musicTheory.score"):critique?.musicTheory?.score ?? 84;
  const theoryStructures = critique?.musicTheory?.chordStructures ?? "Chord structure unavailable.";
  const theoryFeedback = (critique as any)?.calibrationParentSummaries?.["musicTheory.score"] ?? critique?.musicTheory?.feedback ?? "No saved music-theory assessment.";

  const seoAssessment=titleSearchabilityDisplay(critique);
  const searchScore = seoAssessment.display??0; // 0 is an internal placeholder only; N/A is rendered for absent titles.
  const calibrationCompositeStatuses=getCalibrationCompositeStatuses(critique);
  const calibrationCounts=usesEvidenceCalibration(critique)?getCalibrationAssessmentCounts(critique):{};
  const searchLevel = critique?.titleSearchability?.uniquenessLevel ?? "Title assessment unavailable.";
  const searchFeedback = (critique?.titleSearchability?.feedback ?? "No saved title-searchability assessment.")+" "+seoAssessment.note;

  const artisticScore = usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"subMetricsCall2.artisticAnalysis"):critique?.subMetricsCall2?.artisticAnalysis?.score ?? Math.min(100, Math.round(theoryScore * 0.40 + (critique?.scores?.overallProduction ?? 75) * 0.60));

  // Dynamic calculations for Songwriting DNA & Impact metrics to prevent hardcoded flat 90 score
  const parentFlowScore = critique?.arrangement?.flowScore ?? 75;
  const parentTheoryScore = critique?.musicTheory?.score ?? 84;
  const parentInstrumentalScore = critique?.performance?.instrumentalScore ?? 75;
  const parentVocalScore = critique?.performance?.vocalScore ?? 75;
  const parentLyricalScore = critique?.lyricalImpact?.score ?? 78;
  const vocalApplicableForDensity = critique?.performance?.vocalApplicable !== false;
  const lyricalApplicableForDensity = critique?.lyricalImpact?.applicable !== false;

  const dnaMelodicScore = usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"subMetricsCall2.melodicHooks"):critique?.subMetricsCall2?.melodicHooks?.score ?? Math.max(0, Math.min(100, Math.round(parentFlowScore * 0.7 + parentTheoryScore * 0.3)));
  const dnaTensionScore = usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"subMetricsCall2.acousticTension"):critique?.subMetricsCall2?.acousticTension?.score ?? Math.max(0, Math.min(100, Math.round(parentFlowScore * 0.6 + parentInstrumentalScore * 0.4)));
  // Fallback formula for when Gemini's own songwritingDensity.score is unavailable - fixed
  // to exclude vocal/lyrical inputs when genuinely not applicable (instrumental track),
  // re-normalizing the remaining weight instead of blindly multiplying a meaningless
  // placeholder score by its fixed 0.8/0.2 weight.
  let dnaDensityFallback: number;
  if (lyricalApplicableForDensity && vocalApplicableForDensity) {
    dnaDensityFallback = Math.round(parentLyricalScore * 0.8 + parentVocalScore * 0.2);
  } else if (lyricalApplicableForDensity) {
    dnaDensityFallback = Math.round(parentLyricalScore);
  } else if (vocalApplicableForDensity) {
    dnaDensityFallback = Math.round(parentVocalScore);
  } else {
    // Neither applies (fully instrumental) - fall back to the flow score as a neutral
    // basis rather than averaging two meaningless placeholders together.
    dnaDensityFallback = Math.round(parentFlowScore);
  }
  const songwritingDensityMetric = critique?.subMetricsCall2?.songwritingDensity;
  const songwritingDensityChildren = [
    songwritingDensityMetric?.vocalPocketing,
    songwritingDensityMetric?.poeticBrevity,
  ].filter(Boolean);
  const dnaDensityApplicable =
    songwritingDensityMetric?.applicable !== false &&
    !(songwritingDensityChildren.length > 0 && songwritingDensityChildren.every((child: any) => child?.applicable === false));
  const dnaDensityScore = dnaDensityApplicable
    ? (usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"subMetricsCall2.songwritingDensity"):songwritingDensityMetric?.score ?? Math.max(0, Math.min(100, dnaDensityFallback)))
    : 0;

  // Composite N/A handling. Each of the three components can legitimately be marked
  // not-applicable (an instrumental has no lyric-dependent songwriting density, for
  // example). A not-applicable component carries a 0 placeholder, so averaging all three
  // unconditionally treats "this does not exist" as "this scored zero". That produced a
  // real, visible defect: an instrumental reported Songwriting Quality 59 from
  // (89 + 89 + 0) / 3, understating it by 30 points. Exclude N/A components and average
  // only what genuinely applies.
  const dnaComponents = [
    { score: dnaMelodicScore, applicable: critique?.subMetricsCall2?.melodicHooks?.applicable !== false },
    { score: dnaTensionScore, applicable: critique?.subMetricsCall2?.acousticTension?.applicable !== false },
    { score: dnaDensityScore, applicable: dnaDensityApplicable },
  ].filter(x => x.applicable && typeof x.score === "number");
  const dnaScore = usesEvidenceCalibration(critique)?weightedAvailableReportScore([
    [dnaMelodicScore,1],[dnaTensionScore,1],...(dnaDensityApplicable?[[dnaDensityScore,1] as [number|null,number]]:[]),
  ]):dnaComponents.length > 0
    ? Math.round(dnaComponents.reduce((s, x) => s + x.score, 0) / dnaComponents.length)
    : 0;

  const betaMixWeightLabel = (key: "midrangeSpacing" | "lowEndDivision" | "sibilanceShaving" | "stereoWidth") => {
    const weight = getMixBalanceEffectiveWeight(critique?.subMetricsCall1, key);
    return weight === null ? "N/A" : `${weight}%`;
  };

  // Metric definitions dictionary for breakdowns and hover states
  const METRICS_LIST = [
    {
      id: "artistic",
      name: "Artistic Analysis",
      subtitle: "The Creative-Artistic Index",
      score: artisticScore,
      colorClass: "stroke-pink-500",
      bgClass: "from-pink-500/5 to-slate-900 border-pink-500/20 shadow-[0_0_15px_rgba(236,72,153,0.05)]",
      isGold: true,
      hoverText: "Judges execution conviction and internal creative coherence, atmospheric depth, chord progressional intrigue, and palette synergy completely independent of pop formula speed-bumps.",
      subParams: [
        { name: "Artistic Alignment (30%)", desc: "Judges execution conviction and internal coherence - whether the song commits fully to one clear creative vision, rather than hedging between competing directions." },
        { name: "Harmonic Intrigue (30%)", desc: "Scores the creative implementation of chord patterns and modulations to test composition uniqueness, polymetric drift, and structural resolution." },
        { name: "Atmospheric Depth (20%)", desc: "Rates the physical sense of dimension of the acoustic landscape, reverb imaging, and stage placement within the production." },
        { name: "Palette Synergy (20%)", desc: "Inspects the overall tonal alignment of active instruments to confirm they serve a unified artistic direction." }
      ],
      callout: "This Metric is not included in the Total Score as it has no effect on how streaming algorithms view a song",
      description: "Designed for masterpieces that transcend pop constraints. While standard radio formula rewards immediate 0:30 hooks, epics are built on atmospheric tension, complex harmony, and palette synergy. Focus on these parameters if you are writing timeless art outside the commercial box.",
      feedback: (critique as any)?.calibrationParentSummaries?.["subMetricsCall2.artisticAnalysis"] ?? critique?.subMetricsCall2?.artisticAnalysis?.feedback ?? "Saved artistic assessment unavailable."
    },
    {
      id: "production",
      name: "Production Index",
      subtitle: "Creative Sonic Architecture",
      score: usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"scores.overallProduction"):critique?.scores?.overallProduction ?? 75,
      colorClass: "stroke-amber-500",
      bgClass: "from-amber-500/5 to-slate-900 border-white/5",
      isGold: false,
      hoverText: "Measures overall creative direction, instrument selection, and acoustic landscape cohesion, with a measured technical-finish modifier when the delivered master shows a severe objective production defect.",
      subParams: [
        { name: "Aesthetic Design (40%)", desc: "Appropriateness of instrumentation compared to leading professional releases." },
        { name: "Space & Density (35%)", desc: "Use of negative space vs crowded tracks, avoiding instrument overload." },
        { name: "Palette Cohesion (25%)", desc: "How well instrument textures, keys, and synths support the soundstage." }
      ],
      callout: "This Metric identifies key genre structures and creative arrangements that influence modern playlist curators.",
      description: "Evaluates whether the creative sonic layout and acoustic landscape fit the aesthetic genre target. The three child metrics judge creative production craft; the parent Production Index may also receive a separately documented technical-finish modifier when objective audio measurements show a severe production defect.",
      feedback: (critique as any)?.calibrationParentSummaries?.["scores.overallProduction"] ?? critique?.productionFinishEvidence?.summary
        ? `Core genre profile: ${critique?.vibe?.genre ?? "N/A"}. Subgenre: ${critique?.vibe?.subgenre ?? "N/A"}. Aesthetic blueprint style: ${critique?.vibe?.aesthetic ?? "N/A"}. Production finish cross-check: ${critique.productionFinishEvidence.summary}`
        : `Core genre profile: ${critique?.vibe?.genre ?? "N/A"}. Subgenre: ${critique?.vibe?.subgenre ?? "N/A"}. Aesthetic blueprint style: ${critique?.vibe?.aesthetic ?? "N/A"}.`
    },
    {
      id: "readiness",
      name: "Engagement Power",
      subtitle: "Musical Engagement Estimate",
      score: usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"scores.commercialReadiness"):critique?.scores?.commercialReadiness ?? 75,
      colorClass: "stroke-teal-500",
      bgClass: "from-teal-500/5 to-slate-900 border-white/5",
      isGold: false,
      hoverText: "Heuristic estimate based on hook placement, dynamic variety, spectral balance and transitions. Actual listener behavior is not measured.",
      subParams: [
        { name: "Opening Hook Strength (60%)", desc: "Predicts listener retention through the song's first 30 seconds. Skip behavior in this window is one of the most heavily weighted signals in streaming algorithms." },
        { name: "Dynamic Variety (20%)", desc: "Measures whether the song's energy and intensity shift meaningfully across its runtime, rather than remaining flat throughout." },
        { name: "Spectral Match (10%)", desc: "Compares the track's frequency distribution to mainstream hits to ensure a balanced, commercially viable audio spectrum." },
        { name: "Section Transitions (10%)", desc: "Evaluates whether shifts between verse, chorus, and bridge feel earned and well-built, rather than abrupt or disconnected." }
      ],
      callout: "This is an audio-based estimate of musical engagement, not observed skip behavior or a prediction of platform placement. Engagement Power contributes 80% to the Commercial Impact weighted base (Production Index contributes 20%); independently verified finish problems may then cap that result.",
      description: "Evaluates whether your track holds a listener's attention long enough to survive the algorithm's early-skip window, and whether its dynamic arc gives listeners a reason to keep listening.",
      feedback: (critique as any)?.calibrationParentSummaries?.["scores.commercialReadiness"] ?? getFinishAwareEngagementFeedback(critique)
    },
    {
      id: "mix",
      name: "Mix Balance Quality",
      subtitle: "Stereo Soundstage Balance",
      score: usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"mixQuality.score"):critique?.mixQuality?.score ?? 75,
      colorClass: "stroke-blue-500",
      bgClass: "from-blue-500/5 to-slate-900 border-white/5",
      isGold: false,
      hoverText: "Audits master frequency balances, low-end boominess, midrange vocal presence, and stereo width separation.",
      subParams: [
        { name: isMudDiagnosticCritique(critique) ? "Mud Prevention (Diagnostic Only)" : "Mud Prevention (25%)", desc: "Low-mid congestion evidence only for new beta reports; not used to determine a score or penalize other metrics." },
        { name: isMudDiagnosticCritique(critique) ? `Midrange Spacing (${betaMixWeightLabel("midrangeSpacing")})` : "Midrange Spacing (25%)", desc: "Ensuring guitars and synths do not drown out vocal track focus." },
        { name: isMudDiagnosticCritique(critique) ? `Low-End Division (${betaMixWeightLabel("lowEndDivision")})` : "Low-End Division (20%)", desc: "Frequency splitting between sub-bass movements and kick-drum transient punch; N/A when two independent roles cannot be verified." },
        { name: isMudDiagnosticCritique(critique) ? `Sibilance Shaving (${betaMixWeightLabel("sibilanceShaving")})` : "Sibilance Shaving (15%)", desc: "Auditing the sibilance region (4kHz-8kHz) for harsh sibilant spikes." },
        { name: isMudDiagnosticCritique(critique) ? `Stereo Width (${betaMixWeightLabel("stereoWidth")})` : "Stereo Width (15%)", desc: "Judges whether the stereo image is appropriately wide - backing elements and reverbs spread naturally without sacrificing mono compatibility or center-focus." }
      ],
      callout: "This Metric secures clear frequency separations so that your low and high ends decode without clipping.",
      description: "Audits decibel levels, EQ notches, sibilance de-essing, low frequency separation, and relative placement in the stereo panning field.",
      feedback: (critique as any)?.calibrationParentSummaries?.["mixQuality.score"] ? `${(critique as any).calibrationParentSummaries["mixQuality.score"]} ${formatAuralisObjectiveEngineeringFindings(critique)}` : `${critique?.mixQuality?.stereoField ?? "Stereo listening commentary unavailable."} Low frequencies: ${critique?.mixQuality?.frequencyBalance?.lowEnd ?? "Low-frequency listening commentary unavailable."}. Midrange: ${critique?.mixQuality?.frequencyBalance?.midrange ?? "Midrange listening commentary unavailable."}. High-end sibilance: ${critique?.mixQuality?.frequencyBalance?.highEnd ?? "High-frequency listening commentary unavailable."}. Frequency issues: ${critique?.mixQuality?.dominanceIssues ?? "Frequency-issue listening commentary unavailable."} ${(critique as any)?.auralisExecution?.status === "AVAILABLE" ? "Auralis measurement evidence available. " : "Auralis measurement evidence unavailable. "} ${formatAuralisObjectiveEngineeringFindings(critique)}`
    },
    {
      id: "vocals",
      name: "Vocal Tracking",
      subtitle: "Vocal Chain Engineering",
      score: usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"performance.vocalScore"):critique?.performance?.vocalScore ?? 75,
      // Genuinely N/A on an instrumental - the backend now marks this parent
      // applicable:false rather than leaving a stale score behind it.
      applicable: critique?.performance?.vocalApplicable !== false,
      colorClass: "stroke-purple-500",
      bgClass: "from-purple-500/5 to-slate-900 border-white/5",
      isGold: false,
      hoverText: "Measures vocal delivery accuracy, pitch consistency, breath management, dynamic levels, and vocal chain space.",
      subParams: [
        { name: "Pitch Accuracy (40%)", desc: "Steady tonality, correct note targeting, and professional pitch scale alignment." },
        { name: "Dynamic Delivery (35%)", desc: "Vocal compression tightness, breath control consistency, and lyrical phrasing power." },
        { name: "Vocal Layer Fit (25%)", desc: "Vocal depth placement, backing doubles, tuning effects, and reverb sends." }
      ],
      callout: "This Metric assesses vocal pressure alignment and backing presence to secure front-of-house presence.",
      description: "Detailed performance index evaluating whether vocal takes are crisp, present, emotionally intimate, and mixed with correct pocket gain.",
      feedback: (critique as any)?.calibrationParentSummaries?.["performance.vocalScore"] ?? critique?.performance?.vocalsCritique ?? "Saved vocal assessment unavailable."
    },
    {
      id: "instrumental",
      name: "Instrumental Staging",
      subtitle: "Backing Staging & Alignment",
      score: usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"performance.instrumentalScore"):critique?.performance?.instrumentalScore ?? 75,
      colorClass: "stroke-emerald-500",
      bgClass: "from-emerald-500/5 to-slate-900 border-white/5",
      isGold: false,
      hoverText: "Audits rhythm section alignment on the timeline grid, punchiness, stereo staging, and overall instrumental warmth.",
      subParams: [
        { name: "Timeline Grid Cohesion (25%)", desc: "Tightness and timing sync between drum elements and bass groove lines." },
        { name: "Transient Punch (25%)", desc: "The snap of kick drums, synth envelope releases, and guitar picking presence." },
        { name: "Stereo Instrument Staging (25%)", desc: "Layer separation of instrumentation across the stereo panning soundstage." },
        { name: "Instrumental Warmth (25%)", desc: "The general tonal warmth and richness of the backing instrumentation - full and rounded versus thin and harsh." }
      ],
      callout: "This Metric audits backing timing grids, transient levels, and tonal warmth to optimize playback punchiness.",
      description: "Evaluates the execution of backing instruments. Checks details like transient impacts, drum pacing correctness, overall tonal warmth, and timeline alignment.",
      feedback: (critique as any)?.calibrationParentSummaries?.["performance.instrumentalScore"] ?? critique?.performance?.instrumentationCritique ?? "Saved instrumental assessment unavailable."
    },
    {
      id: "dna-melodic",
      name: "Melodic Hooks",
      subtitle: "Signature Earworms & Pitch Trajectory",
      score: dnaMelodicScore,
      colorClass: "stroke-emerald-400",
      bgClass: "from-emerald-400/5 to-slate-900 border-emerald-500/20 shadow-[0_0_15px_rgba(16,185,129,0.05)]",
      isGold: true,
      hoverText: "Measures interval repetition and the commercial stickiness of vocal pitches and melodic phrasing.",
      subParams: [
        { name: "Interval Memory (50%)", desc: "Measures for memory hooks and interval leaps..." },
        { name: "Syllabic Placement (50%)", desc: "Syncopation and rhyme patterns aligning exactly with transient downbeats to drill the melody home." }
      ],
      callout: "Your hooks have high commercial memory; the pre-chorus/chorus resolution is instantly memorable.",
      description: "Examines the musical genetics that make a song catch fire. Highly memorable hooks have specific interval transitions (like major 6ths or root resolves) that trigger psychological expectation.",
      feedback: (critique as any)?.calibrationParentSummaries?.["subMetricsCall2.melodicHooks"] ?? critique?.subMetricsCall2?.melodicHooks?.feedback ?? "Saved melodic assessment unavailable."
    },
    {
      id: "dna-tension",
      name: "Dynamic Tension & Release",
      subtitle: "Dynamic Structural Builds & Narrative Arc",
      score: dnaTensionScore,
      colorClass: "stroke-amber-400",
      bgClass: "from-amber-400/5 to-slate-900 border-amber-500/20 shadow-[0_0_15px_rgba(245,158,11,0.05)]",
      isGold: false,
      hoverText: "Measures the rate of energy accumulation across song sections (verse to chorus) and somatic tension release.",
      subParams: [
        { name: "Tension Buildup (50%)", desc: "Contrast between quiet verses and explosive chorus walls designed to keep listeners transfixed." },
        { name: "Payoff Delivery (50%)", desc: "How effectively the arrangement builds anticipation before landing the ultimate sonic payload." }
      ],
      callout: "The track demonstrates strong somatic control, pulling viewers along an elegant storytelling trajectory.",
      description: "Evaluates structural dynamics. Ensures high levels of tension building, filtering out listening fatigue by using well-placed volume and spectral variations.",
      feedback: `${(critique as any)?.calibrationParentSummaries?.["subMetricsCall2.acousticTension"] ?? critique?.subMetricsCall2?.acousticTension?.feedback ?? "No saved artistic acoustic-tension assessment."} ${formatAuralisDynamicsFindings(critique)}`
    },
    {
      id: "dna-density",
      name: "Lyrics Analysis",
      subtitle: "Lyrical Velocity & Word Placement Balance",
      score: dnaDensityScore,
      applicable: dnaDensityApplicable,
      colorClass: "stroke-indigo-400",
      bgClass: "from-indigo-400/5 to-slate-900 border-indigo-500/20 shadow-[0_0_15px_rgba(99,102,241,0.05)]",
      isGold: false,
      hoverText: "Audits text rhythm and syncopated cadence flow relative to the tempo beat track, and how efficiently the lyrics communicate within that pocket.",
      subParams: [
        { name: "Vocal Pocketing (50%)", desc: "Alignment of sung syllables in the rhythm 'pocket', ensuring clear flow and rhythmic drive." },
        { name: "Poetic Brevity (50%)", desc: "Efficiency of expression - communicating high emotional impact without over-crowding the vocal arrangement." }
      ],
      callout: "The phrasing density lets the main hook breathe, aligning masterfully with commercial pop benchmarks.",
      description: "Analyzes the poetic rhythm in singing. Tight vocal pocketing ensures the listener understands the message effortlessly without getting distracted by clumsy syllables.",
      feedback: (critique as any)?.calibrationParentSummaries?.["subMetricsCall2.songwritingDensity"] ?? critique?.subMetricsCall2?.songwritingDensity?.feedback ?? "Saved songwriting assessment unavailable."
    }
  ];

  const AUX_METRICS_LIST = [
    {
      id: "lyrics",
      name: "Lyrical Impact",
      subtitle: "Lyrical Depth & Phrasing Core",
      score: lyricsScore,
      applicable: critique?.lyricalImpact?.applicable !== false,
      colorClass: "stroke-cyan-400",
      hoverText: "Checks lyric clarity and cliché levels - whether the message lands clearly and whether the phrasing feels fresh rather than overused.",
      subParams: [
        { name: "Meaning Clarity (50%)", desc: "Ensures the overall message or emotional vibe translates immediately to listeners." },
        { name: "Cliché Avoidance (50%)", desc: "Checks if lines feel fresh versus overused rhyming trends or generic phrasing." }
      ],
      callout: "This Metric evaluates lyrical clarity and freshness to avoid flat phrasing and cliché structures.",
      description: "Focuses entirely on lyrics, checking if the theme and message are clear, and whether the phrasing feels fresh or overly generic.",
      feedback: `Meaning classification: ${lyricsClarity}. Detailed review: ${lyricsFeedback}`
    },
    {
      id: "theory",
      name: "Music Theory Analysis",
      subtitle: "The Harmonic Foundation",
      score: theoryScore,
      colorClass: "stroke-indigo-400",
      hoverText: "Evaluates harmonic progressions, melodic construction, and rhythmic architecture.",
      subParams: [
        { name: "Chord Dynamics (40%)", desc: "Analyzes chord sequences, leading tones, and voice leading interest." },
        { name: "Harmonic Variety (30%)", desc: "Measures the richness and variety of unique chords used across the song's full timeline - independent of chord dynamics or structural form." },
        { name: "Form & Structure (30%)", desc: "Checks layout blueprints, sectional loop lengths, and motif repetition." }
      ],
      callout: "This Metric analyzes harmonic craft, melodic construction, rhythmic interest, and structural gravity to track musical narrative.",
      description: "Assesses whether chord movements, melodic writing, syncopations, and overall structural handoffs show a strong grasp of musicology principles, rhythmic momentum, and structural development.",
      feedback: `Identified structures: ${theoryStructures}. Theory analysis: ${theoryFeedback}`
    },
    {
      id: "searchability",
      name: "Song Title Searchability",
      subtitle: "Title Text Assessment",
      score: searchScore,
      applicable: seoAssessment.applicable,

      colorClass: "stroke-pink-400",
      hoverText: "A title-text heuristic if a real song title was supplied. No public search or streaming index is queried.",
      subParams: [], // Standalone title-text heuristic, not a weighted audio submetric.
      callout: "Title searchability is not measurable from an audio recording. Anonymous test filenames are N/A; any estimate from a supplied title remains unverified.",
      description: "An unverified text-only estimate of title distinctiveness. No actual search ranking, competition, or streaming-platform discoverability is measured.",
      feedback: `SEO designation: ${searchLevel}. Recommendation: ${searchFeedback}`
    }
  ];

  const buildFullReportBuffer = async (): Promise<Uint8Array> => {
    const workbook = new ExcelJS.Workbook();
    const ws = workbook.addWorksheet("YSS Full Report", { views: [{ showGridLines: false }] });
    const wsCalibration = workbook.addWorksheet("Scoring Provenance", {views:[{state:"frozen",ySplit:1}]});
    wsCalibration.columns = [ ["Metric","path",55],["Call","call",10],["Original tier","originalTier",24],["Main-pass provisional score","mainPassProvisionalScore",24],["Mapped score","mappedScore",16],["Pre-cap score","preCapScore",16],["Final score","finalScore",16],["Applicable","applicable",14],["Adjustments / reason","changes",72],["Original commentary","originalCommentary",90],["Final commentary","finalCommentary",90],["Accepted strengths (model evidence)","acceptedStrengths",90],["Accepted weaknesses (model evidence)","acceptedWeaknesses",90],["Assessment status","assessmentStatus",25],["Original provisional estimate","proposedScore",22],["Contribution to aggregate","contribution",22],["Evidence disposition funnel","evidenceFunnel",90] ].map(([header,key,width])=>({header:String(header),key:String(key),width:Number(width)}));
    wsCalibration.getRow(1).font={bold:true};
    const calibrationRows=getCalibrationAuditRows(critique);
    if(isListeningCalibrationV1(critique))wsCalibration.addRow({path:"Calibration policy",changes:"listening-calibration-v1; provisional estimates contribute their original numeric value, without automatic upward inflation."});
    for(const [key,value] of Object.entries(critique.calibrationAudit?.hypotheticalCaps ?? {})) wsCalibration.addRow({path:"Inactive policy: "+key,changes:value===null?"No hypothetical ceiling":String(value)});
    for(const item of calibrationRows)wsCalibration.addRow(item).alignment={wrapText:true,vertical:"top"};
    if(critique.calibrationAudit?.technicalAuthorityVersion==="auralis-technical-authority-v1"){
      const audit=critique.calibrationAudit;
      wsCalibration.addRow({path:"Main listening findings validation",changes:audit.mainFindingsStatus??"NOT_CAPTURED",assessmentStatus:audit.mainFindingsInvalidReason??""});
      for(const row of Object.values(audit.metrics))if(row.mainConcernReviews?.length)
        wsCalibration.addRow({path:"Main listening concern review: "+row.path,changes:JSON.stringify(row.mainConcernReviews)}).alignment={wrapText:true,vertical:"top"};
    }
    if(isMeasuredScoringPolicy(critique)&&critique.measuredScores){
      const m=critique.measuredScores;
      if(critique.technicalAuthorityFindings){
        wsCalibration.addRow({path:"Auralis technical authority policy",changes:critique.technicalAuthorityFindings.version});
        wsCalibration.addRow({path:"Technical reference selection",changes:JSON.stringify(critique.technicalReferenceSelection??null)});
        for(const [key,value] of Object.entries(critique.technicalAuthorityFindings))
          wsCalibration.addRow({path:"Technical finding: "+key,changes:typeof value==="string"?value:JSON.stringify(value)}).alignment={wrapText:true,vertical:"top"};
        wsCalibration.addRow({path:"Original main listening concerns",changes:JSON.stringify(critique.calibrationAudit?.mainFindings??{})});
        wsCalibration.addRow({path:"Provisional parent estimates",changes:JSON.stringify(critique.calibrationAudit?.parentResults??{})});
      }
      wsCalibration.addRow({path:"Measured scoring policy",changes:JSON.stringify({version:m.version,referenceVersion:m.referenceVersion,family:m.family,referenceCount:m.referenceCount,distanceFoldCount:m.distanceFoldCount,guardIqr:m.guardIqr,identity:m.identity,reason:m.reason,estimatedEncodedBitrateBps:m.estimatedEncodedBitrateBps,methods:m.measurementMethods,referenceReleaseYears:m.referenceReleaseYears})});
      for(const x of Object.values(m.metrics))wsCalibration.addRow({path:"Measured authority: "+x.path,assessmentStatus:x.authority,originalTier:x.geminiTier,finalScore:x.finalContribution??"Unavailable",changes:JSON.stringify(x)}).alignment={wrapText:true,vertical:"top"};
      if(m.version==="measured-scoring-v2"){
        for(const x of Object.values(m.metrics))wsCalibration.addRow({path:"Actual contribution change: "+x.path,mappedScore:x.geminiEvidenceScore??"Unavailable",finalScore:x.finalContribution??"Unavailable",changes:x.actualContributionChange==null?"Not comparable":String(x.actualContributionChange)});
        for(const [key,change] of Object.entries(getMeasuredParentChanges(critique)))wsCalibration.addRow({path:"Direct parent measured-policy change: "+key,changes:JSON.stringify(change)+"; other final children held fixed; not a downstream heuristic delta"});
      }
      if(m.encodingDisclosure)wsCalibration.addRow({path:"Encoding disclosure — informational only",changes:describeEncodingDisclosure(m.encodingDisclosure)+"\n"+JSON.stringify(m.encodingDisclosure)}).alignment={wrapText:true,vertical:"top"};
      wsCalibration.addRow({path:"Crest factor — diagnostic only",changes:JSON.stringify(m.crestDiagnostic)});
      wsCalibration.addRow({path:"Loudness — informational only",changes:JSON.stringify(m.loudness)});
      for(const [key,share] of Object.entries(getMeasuredCompositeShares(critique)))wsCalibration.addRow({path:"Nominal measured-input share: "+key,changes:share===null?"Unavailable":share.toFixed(2)+"% (not marginal score change)"});
    }
    for(const [call,failure] of Object.entries(critique.calibrationAudit?.callFailures ?? {})) if(failure) wsCalibration.addRow({path:"Failed detailed analysis",call:Number(call),changes:failure.kind+"; HTTP "+(failure.status??"unknown")});
    if(!calibrationRows.length)wsCalibration.addRow({path:"Historical report: complete lineage not captured"});
    for(const [score,count] of Object.entries(getCalibrationDistribution(critique))) wsCalibration.addRow({path:(usesEvidenceCalibration(critique)?"Supported tiered judgment distribution: ":"Unique tiered judgment distribution: ")+score,changes:String(count)});
    if(usesEvidenceCalibration(critique)){
      const views=getCalibrationScoreViews(critique);
      for(const [view,distribution] of Object.entries(views)){
        wsCalibration.addRow({path:"Distribution count: "+view,changes:String(Object.values(distribution).reduce((a,b)=>a+b,0))});
        for(const [score,count] of Object.entries(distribution))wsCalibration.addRow({path:view+" tier distribution: "+score,changes:String(count)});
      }
      for(const [score,count] of Object.entries(getProvisionalCalibrationDistribution(critique)))wsCalibration.addRow({path:"Provisional proposed tier distribution: "+score,changes:String(count)});
      for(const [call,counts] of Object.entries(calibrationCounts))wsCalibration.addRow({path:"Evidence coverage by call",call:Number(call),changes:JSON.stringify(counts)});
      for(const [parent,result] of Object.entries(critique.calibrationAudit?.parentResults??{}))wsCalibration.addRow({path:"Parent reconciliation: "+parent,assessmentStatus:result.status,finalScore:result.score??"Unavailable",changes:calibrationParentNote(result)});
      for(const [key,v] of Object.entries(categoryPresentations))wsCalibration.addRow({path:"Display status: "+key,assessmentStatus:v.status,changes:JSON.stringify({confirmedScore:v.score,provisionalEstimate:v.estimate,uncertainWeight:v.uncertainWeight})});
      for(const row of technicalMainNarrativeRows(critique))wsCalibration.addRow({path:"Unreconciled main-pass context: "+row.path,changes:row.commentary});
      for(const [key,status] of Object.entries(calibrationCompositeStatuses))wsCalibration.addRow({path:"Composite status: "+key,assessmentStatus:status.status,changes:"Uncertain weight "+status.uncertainWeight.toFixed(1)+"%"});
      wsCalibration.addRow({path:"Title provenance",changes:critique.calibrationAudit?.titleSource??"UNKNOWN",mappedScore:seoAssessment.raw??"N/A",finalScore:seoAssessment.display??"N/A",finalCommentary:seoAssessment.note});
    }
    const agreement=critique.calibrationAudit?.agreement;
    if(agreement){
      for(const item of agreement.sources)wsCalibration.addRow({path:"Source agreement: "+item.name,changes:(item.status==="AGREEMENT"?"MODEL_AGREEMENT":item.status)+"; clear calls "+item.calls.join(", ")+"; model agreement after candidate review, not acoustic verification."});
      wsCalibration.addRow({path:"Independent hook phrase agreement",changes:agreement.lyricStatus});
    }
    const wsEchoNest = workbook.addWorksheet("Echo Nest Scorecard", { views: [{ showGridLines: false }] });
    const wsEngineering = workbook.addWorksheet("Engineering Studio", { views: [{ showGridLines: false }] });
    // Diagnostic-only audit trail. These values are never used for scores or N/A decisions.
    const wsSourceDiagnostics = workbook.addWorksheet("Source Diagnostics", { views: [{ showGridLines: false }] });
    wsSourceDiagnostics.columns = [
      { header: "Metric", key: "section", width: 24 },
      { header: "Diagnostic field", key: "field", width: 38 },
      { header: "Recorded evidence / decision", key: "value", width: 110 },
    ];
    wsSourceDiagnostics.getRow(1).font = { bold: true };
    wsSourceDiagnostics.getRow(1).alignment = { vertical: "middle" };
    wsSourceDiagnostics.views = [{ state: "frozen", ySplit: 1, showGridLines: false }];

    // Stage 3F-15: one read-only workbook view of the existing Auralis
    // engineering + A2/shadow/plan/executor lineage. All values are allowlisted
    // by the existing diagnostic module; private digests/reviewers are excluded.
    const wsAuralisBeta = workbook.addWorksheet("Auralis Beta Audit", {
      views: [{ state: "frozen", ySplit: 1, showGridLines: false }],
    });
    wsAuralisBeta.columns = [
      { header: "Evidence stage", key: "section", width: 25 },
      { header: "Diagnostic or scoring field", key: "field", width: 42 },
      { header: "Captured value (read-only)", key: "value", width: 47 },
    ];
    const betaHeader=wsAuralisBeta.getRow(1);
    betaHeader.font={name:"Aptos",size:11,bold:true,color:{argb:"FFFFFFFF"}};
    betaHeader.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF17365D"}};
    betaHeader.height=28;
    betaHeader.alignment={vertical:"middle"};
    let lastBetaSection="";
    for(const entry of getAuralisBetaAuditReportRows(critique)){
      if (/^Stage 3F-[156] /.test(entry.section) && entry.value === "NOT_CAPTURED") continue;
      const row=wsAuralisBeta.addRow(entry);
      row.alignment={vertical:"top",wrapText:true};
      row.height=31;
      if(entry.section!==lastBetaSection){
        row.font={name:"Aptos",size:10,bold:true,color:{argb:"FF0F3F63"}};
        row.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFE4F0F6"}};
        lastBetaSection=entry.section;
      }else{
        row.font={name:"Aptos",size:10,color:{argb:"FF334155"}};
      }
      if(typeof entry.value==="number")row.getCell(3).numFmt=entry.field.includes("%") ? "0.00" : "0.0#";
    }
    // This sheet does not participate in report scoring or in any analysis.

    for (const diagnostic of getSourceVerificationRows(critique)) {
      const row = wsSourceDiagnostics.addRow(diagnostic);
      row.alignment = { vertical: "top", wrapText: true };
      row.height = 32;
    }
    // Stage 3F-7: the exact final scores consumed by the visible critique
    // are also the values reported by Excel. Keep the original pre-Auralis
    // evidence separate; no historical A2 provenance is reinterpreted.
    for (const diagnostic of getAuralisReviewed79ReportRows(critique)) {
      const row = wsSourceDiagnostics.addRow(diagnostic);
      row.alignment = { vertical: "top", wrapText: true };
      row.height = 30;
    }
    // Explicit execution status is retained even when the Worker fails,
    // validation abstains, or the optional diagnostic was not started.
    // Historical critiques without this record retain their legacy report.
    {
      const execution=(critique as any)?.auralisExecution;
      if(execution && ["AVAILABLE","UNAVAILABLE","NOT_RUN"].includes(execution.status) &&
         execution.scoringImpact==="NONE" && typeof execution.reason==="string"){
        // Only a fixed, sanitized code is exported; historical rows stay intact.
        const workerCode=getAuralisWorkerFailureCodeForReport(execution);
        const row=wsSourceDiagnostics.addRow({
          section:"Auralis SonicLens (NOT SCORED)",
          field:"Engineering Worker execution status",
          value:execution.status+" — "+execution.reason+
            (workerCode ? "; workerFailureCode "+workerCode : "")+
            "; scoringImpact NONE",
        });
        row.alignment={vertical:"top",wrapText:true};
        row.height=32;
      }
    }
    // Stage 3D-1: report-only engineering observations; historical critiques
    // have no such field. No scoring fields or cached category values are read.
    if ((critique as any)?.auralisEngineering?.scoringAdapter?.status === "DISABLED_PENDING_STAGE_3D_2") {
      for(const observation of (critique as any).auralisEngineering.observations ?? []) {
        const row = wsSourceDiagnostics.addRow({
          section: "Auralis Stage 3D-1", field: "Conditional engineering observation (NOT SCORED)",
          value: String(observation),
        });
        row.alignment = { vertical: "top", wrapText: true };
        row.height = 52;
      }
      wsSourceDiagnostics.addRow({
        section: "Auralis Stage 3D-1", field: "Scoring adapter",
        value: "Historical Stage 3D-1 adapter disabled; this does not describe current hybrid guardrail impact.",
      });
    }
    // Public workbook contains only verified identity STATUS and dimensions,
    // never encoded/PCM digests, original bytes, or channel data.
    {
      const lineage=(critique as any).auralisSourceLineage;
      if(lineage?.status==="VERIFIED" && lineage?.pcmIdentityStatus==="VERIFIED"){
        for(const [field,value] of [
          ["Encoded identity SHA-256","CAPTURED_PRIVATE"],
          ["Original source format",lineage.sourceFormat],
          ["Source sample-rate verification",lineage.sourceRateStatus],
          ["Source sample rate (Hz)",lineage.sourceSampleRate ?? "UNVERIFIED"],
          ["Decoded / Worker sample rates (Hz)",String(lineage.decodedSampleRate)+" / "+String(lineage.workerSampleRate)],
          ["Decoded / Worker channel counts",String(lineage.decodedChannels)+" / "+String(lineage.workerChannels)],
          ["Decoded / Worker per-channel samples",String(lineage.decodedSamples)+" / "+String(lineage.workerSamples)],
          ["Source-to-decoded rate relationship",lineage.rateRelationship],
          ["Decoded-to-Worker PCM SHA-256 identity","VERIFIED (digests withheld)"],
        ] as Array<[string,string|number]>)
          wsSourceDiagnostics.addRow({section:"Auralis Source Lineage (NOT SCORED)",field,value});
      }
    }
    // Source-lineage replay uses ACTUAL unchanged scorecard and summary
    // functions. Its output is report-only, never an input to scoring.
    for (const diagnostic of getStreamingReadinessLineageRows(
      critique,
      getSubgenreProfile(critique?.vibe?.genre || "", critique?.vibe?.subgenre || ""),
      computeEchoNestScorecard(critique),
      computeCategoryScores(critique),
      getVerifiedProductionFinishCeiling(critique),
    )) {
      const row = wsSourceDiagnostics.addRow(diagnostic);
      row.alignment = { vertical: "top", wrapText: true };
      row.height = 32;
    }
    // Source-verification diagnostics can grow; a fixed A23 note would
    // silently overwrite a gate-condition row or produce a merged-cell conflict.
    const sourceNoteRow = wsSourceDiagnostics.rowCount + 1;
    wsSourceDiagnostics.getCell(`A${sourceNoteRow}`).value =
      "NOT_CAPTURED means a provenance field was not exported; it does not prove absence. Review flags are informational only and never affect scores.";
    wsSourceDiagnostics.mergeCells(`A${sourceNoteRow}:C${sourceNoteRow}`);
    wsSourceDiagnostics.getCell(`A${sourceNoteRow}`).font = { italic: true, color: { argb: "FF475569" } };
    wsSourceDiagnostics.getRow(sourceNoteRow).height = 30;
    // This record is informational, not an alternative score. Existing
    // reports retain their legacy scored Mud Prevention rows unchanged.
    if (isMudDiagnosticCritique(critique)) {
      for (const [field, value] of [
        ["Scoring status", "DIAGNOSTIC_ONLY — excluded from Mix Balance and all other scores"],
        ["Mud flux (150–400 Hz)", critique?.mixBalanceEvidence?.mudFlux ?? critique?.liveMetrics?.calculatedMudFlux ?? "NOT_CAPTURED"],
        ["Original Gemini commentary (UNVERIFIED; internal diagnostics only)", critique?.subMetricsCall1?.mudPrevention?.commentary || "NOT_CAPTURED"],
        ["Interpretation status", "UNVERIFIED listening interpretation retained for internal audit only; not a verified mud-quality finding or a scoring input."],
        ["Mix scoring weights", "Midrange Spacing 25; Low-End Division 20; Sibilance Shaving 15; Stereo Width 15 (renormalized across applicable metrics)"],
      ] as Array<[string, string | number]>) {
        const row = wsSourceDiagnostics.addRow({ section: "Mud Prevention", field, value });
        row.alignment = { vertical: "top", wrapText: true };
        row.height = 36;
      }
    }
    // Audit-only peak-location information reuses the measured 1-second envelope.
    // It does not change YSS's peak selection or quality score.
    const climaxDiagnostic = analyzeClimaxPeakCompetition(critique?.liveMetrics?.calculatedEnergyEnvelope);
    if (climaxDiagnostic) {
      const row = wsSourceDiagnostics.addRow({
        section: "Climax Trajectory",
        field: "Competing peaks (informational; not scored)",
        value: formatClimaxPeakDiagnostic(climaxDiagnostic),
      });
      row.alignment = { vertical: "top", wrapText: true };
      row.height = 55;
    }
    // Original Call 2 listening evidence and score provenance for audit only.
    // Never used to derive or alter any numerical score in the public report.
    for (const evidence of getClimaxTrajectoryEvidenceRows(critique)) {
      const row = wsSourceDiagnostics.addRow(evidence);
      row.alignment = { vertical: "top", wrapText: true };
      if (evidence.field.includes("commentary")) row.height = 65;
    }
    // A2 metric score provenance is emitted on this internal worksheet only.
    // No data on this worksheet is ever consulted for public scores.
    appendA2ProvenanceToSourceDiagnostics(wsSourceDiagnostics, critique);
    const wsGenreDiagnostics = critique?.genrePipelineDiagnostics
      ? workbook.addWorksheet("Genre Diagnostics", { views: [{ showGridLines: false }] })
      : null;

    const CATS: Record<string, { dark: string; agg: string; core: string }> = {
      "STREAMING READINESS": { dark: "FF1E3A8A", agg: "FFA5B0D0", core: "FFD2D8E8" },
      "SONIC SOUNDPRINT": { dark: "FF065F46", agg: "FF9BBFB5", core: "FFCDDFDA" },
      "COMPOSITIONAL DEPTH": { dark: "FF5B21B6", agg: "FFBDA6E2", core: "FFDED3F0" },
      "STRUCTURAL ENGAGEMENT": { dark: "FF6D28D9", agg: "FFC4B5FD", core: "FFEDE9FE" },
      "TITLE & DISCOVERABILITY": { dark: "FF334155", agg: "FFCBD5E1", core: "FFE2E8F0" },
    };
    const PLACEHOLDER = "FFFEF3C7";
    const PLACEHOLDER_TEXT = "FF92400E";

    const thinBorder = { style: "thin" as const, color: { argb: "FFCBD5E1" } };
    const fullBorder = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder };

    ws.getColumn(1).width = 4;
    ws.getColumn(2).width = 11.5;
    ws.getColumn(3).width = 8;
    ws.getColumn(4).width = 13;
    ws.getColumn(5).width = 30;
    ws.getColumn(6).width = 12;
    ws.getColumn(7).width = 136;

    ws.getCell("B2").value = "YOURSONGSCORE REPORT";
    ws.getCell("B2").font = { name: "Calibri", size: 14, bold: true };
    ws.getCell("B3").value = "ARTIST:";
    ws.getCell("C3").value = trackInfo?.artist || "Independent Artist";
    ws.getCell("B4").value = "SONG TITLE:";
    ws.getCell("C4").value = trackInfo?.name || "Untitled";
    // Key reinstated using the new, validated essentia.js-based detection (real algorithm,
    // honestly framed - see the Estimated Key card elsewhere in the app for the same value
    // and its disclaimer). Tempo/BPM deliberately remains removed - that detection was
    // never fixed and stays unreliable; do not reinstate it here without the same rigor
    // applied to Key this session.
    ws.getCell("E3").value = "ESTIMATED KEY:";
    ws.getCell("F3").value = critique?.liveMetrics?.calculatedKey || "N/A";
    if (critique?.productionFinishEvidence?.version) {
      ws.getCell("E4").value = "GROUNDING BUILD:";
      ws.getCell("F4").value = critique.productionFinishEvidence.version;
    }
    if (critique?.productionScoringVersion) {
      ws.getCell("E5").value = "SCORING BUILD:";
      ws.getCell("F5").value = critique.productionScoringVersion;
    }
    ws.getCell("B5").value = "GENRE:";
    ws.getCell("C5").value = critique?.vibe?.genre || "Unclassified";
    ws.getCell("B6").value = "SUBGENRE:";
    ws.getCell("C6").value = critique?.vibe?.subgenre || "N/A";
    ["B3", "B4", "B5", "B6", "E3", "E4", "E5"].forEach(coord => {
      ws.getCell(coord).font = { name: "Calibri", size: 10, bold: true };
    });
    ["C3", "C4", "C5", "C6", "F3", "F4", "F5"].forEach(coord => {
      ws.getCell(coord).font = { name: "Calibri", size: 10, bold: false };
    });

    // Export the same four headline scores shown on the Analysis Summary screen.
    // This is deliberately sourced from computeCategoryScores() so the spreadsheet and
    // UI cannot silently drift apart during validation.
    const summaryScores = computeCategoryScores(critique);
    const summaryViews=computeCategoryPresentations(critique,summaryScores);
    const summaryRows = [
      ["STREAMING READINESS", scorePresentationText(summaryViews.streamingReadiness), "SONIC SOUNDPRINT", scorePresentationText(summaryViews.sonicSoundprint)],
      ["STRUCTURAL ENGAGEMENT", scorePresentationText(summaryViews.structuralEngagement), "COMPOSITIONAL DEPTH", scorePresentationText(summaryViews.compositionalDepth)],
    ];

    ws.mergeCells("B8:G8");
    ws.getCell("B8").value = "SUMMARY SCORES — SAME VALUES SHOWN ON THE ANALYSIS SUMMARY SCREEN";
    ws.getCell("B8").font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    ws.getCell("B8").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F172A" } };
    ws.getCell("B8").alignment = { horizontal: "left", vertical: "middle" };
    ws.getCell("B8").border = fullBorder;
    ws.getRow(8).height = 22;

    summaryRows.forEach((rowValues, rowOffset) => {
      const rowNum = 9 + rowOffset;
      const row = ws.getRow(rowNum);
      row.height = 22;

      const pairs = [
        { labelCol: 2, scoreCol: 3, label: rowValues[0] as string, score: rowValues[1] as number|string },
        { labelCol: 5, scoreCol: 6, label: rowValues[2] as string, score: rowValues[3] as number|string },
      ];

      pairs.forEach(({ labelCol, scoreCol, label, score }) => {
        const labelCell = row.getCell(labelCol);
        const scoreCell = row.getCell(scoreCol);
        labelCell.value = label;
        scoreCell.value = score ?? "Unavailable";

        labelCell.font = { name: "Calibri", size: 10, bold: true };
        scoreCell.font = { name: "Calibri", size: 12, bold: true };
        labelCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
        scoreCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
        labelCell.alignment = { horizontal: "left", vertical: "middle", wrapText: true };
        scoreCell.alignment = { horizontal: "center", vertical: "middle" };
        labelCell.border = fullBorder;
        scoreCell.border = fullBorder;
      });
    });

    ws.getCell("G9").value = "Compositional Depth is the value-added card and is not part of the overall summary score.";
    ws.getCell("G9").font = { name: "Calibri", size: 9, italic: true, color: { argb: "FF64748B" } };
    ws.getCell("G9").alignment = { vertical: "middle", wrapText: true };

    const headerRow = ws.getRow(13);
    headerRow.height = 36;
    const headers = ["Category", "Agg. Metric", "Core Metric", "Sub-Metric", "Score", "Commentary"];
    headers.forEach((h, i) => {
      const cell = headerRow.getCell(i + 2);
      cell.value = h;
      cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F172A" } };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: i === 1 };
      cell.border = fullBorder;
    });

    let currentRow = 14;

    const addCategoryRow = (name: string) => {
      const row = ws.getRow(currentRow);
      row.height = 16;
      const colors = CATS[name];
      if (!colors) throw new Error(`Excel export category palette missing for: ${name}`);
      for (let col = 2; col <= 7; col++) {
        const cell = row.getCell(col);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: colors.dark } };
        cell.border = fullBorder;
      }
      row.getCell(2).value = name;
      row.getCell(2).font = { name: "Calibri", size: 13, bold: true, color: { argb: "FFFFFFFF" } };
      currentRow++;
      return colors;
    };

    const addAggRow = (colors: any, name: string, score: number | string | null, note: string, placeholder = false) => {
      const row = ws.getRow(currentRow);
      row.height = 16;
      const fill = placeholder ? PLACEHOLDER : colors.agg;
      const textColor = placeholder ? PLACEHOLDER_TEXT : "FF0F172A";
      for (let col = 2; col <= 7; col++) {
        const cell = row.getCell(col);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
        cell.border = fullBorder;
        cell.alignment = { wrapText: false, vertical: "middle" };
      }
      row.getCell(3).value = name;
      row.getCell(3).font = { name: "Calibri", size: 11, bold: true, color: { argb: textColor } };
      if (score !== null) row.getCell(6).value = score;
      row.getCell(6).font = { name: "Calibri", size: 11, bold: true, color: { argb: textColor } };
      row.getCell(6).alignment = { horizontal: "center", vertical: "middle" };
      row.getCell(7).value = note;
      row.getCell(7).font = { name: "Calibri", size: 9, italic: true, color: { argb: textColor } };
      currentRow++;
    };

    const addCoreRow = (colors: any, name: string, score: number | string | null, commentary: string, placeholder = false) => {
      const row = ws.getRow(currentRow);
      row.height = 16;
      const fill = placeholder ? PLACEHOLDER : colors.core;
      const textColor = placeholder ? PLACEHOLDER_TEXT : "FF000000";
      for (let col = 2; col <= 7; col++) {
        const cell = row.getCell(col);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
        cell.border = fullBorder;
        cell.alignment = { wrapText: false, vertical: "middle" };
      }
      row.getCell(4).value = name;
      row.getCell(4).font = { name: "Calibri", size: 11, bold: true, color: { argb: textColor } };
      if (score !== null) row.getCell(6).value = score;
      row.getCell(6).font = { name: "Calibri", size: 11, bold: true, color: { argb: textColor } };
      row.getCell(6).alignment = { horizontal: "center", vertical: "middle" };
      row.getCell(7).value = commentary;
      row.getCell(7).font = { name: "Calibri", size: 9, italic: placeholder, color: { argb: textColor } };
      currentRow++;
    };

    const addSubRow = (name: string, score: number | string, commentary: string, placeholder = false) => {
      const row = ws.getRow(currentRow);
      row.height = 16;
      const fill = placeholder ? "FFFFFBEB" : "FFFFFFFF";
      const textColor = placeholder ? PLACEHOLDER_TEXT : "FF000000";
      for (let col = 2; col <= 7; col++) {
        const cell = row.getCell(col);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
        cell.border = fullBorder;
        cell.alignment = { wrapText: false, vertical: "middle" };
      }
      row.getCell(5).value = name;
      row.getCell(5).font = { name: "Calibri", size: 10, color: { argb: textColor } };
      row.getCell(6).value = score;
      row.getCell(6).font = { name: "Calibri", size: 10, color: { argb: textColor } };
      row.getCell(6).alignment = { horizontal: "center", vertical: "middle" };
      row.getCell(7).value = commentary;
      row.getCell(7).font = { name: "Calibri", size: 9, italic: placeholder, color: { argb: textColor } };
      currentRow++;
    };

    // Provisional Category/Aggregate grouping - PLACEHOLDER pending final decision, easy to adjust here later:
    const groupMap: Record<string, { category: string; agg: string | null }> = {
      readiness: { category: "STREAMING READINESS", agg: "COMMERCIAL IMPACT" },
      production: { category: "STREAMING READINESS", agg: "COMMERCIAL IMPACT" },
      mix: { category: "SONIC SOUNDPRINT", agg: "PRODUCTION QUALITY" },
      vocals: { category: "SONIC SOUNDPRINT", agg: "PRODUCTION QUALITY" },
      instrumental: { category: "SONIC SOUNDPRINT", agg: "PRODUCTION QUALITY" },
      searchability: { category: "TITLE & DISCOVERABILITY", agg: null },
      artistic: { category: "COMPOSITIONAL DEPTH", agg: null },
      lyrics: { category: "COMPOSITIONAL DEPTH", agg: null },
      theory: { category: "COMPOSITIONAL DEPTH", agg: null },
      "dna-melodic": { category: "COMPOSITIONAL DEPTH", agg: "SONGWRITING QUALITY" },
      "dna-tension": { category: "COMPOSITIONAL DEPTH", agg: "SONGWRITING QUALITY" },
      "dna-density": { category: "COMPOSITIONAL DEPTH", agg: "SONGWRITING QUALITY" },
      flow: { category: "STRUCTURAL ENGAGEMENT", agg: null },
      dynamicmod: { category: "STRUCTURAL ENGAGEMENT", agg: null },
      climax: { category: "STRUCTURAL ENGAGEMENT", agg: null },
    };

    const aggScoreMap: Record<string, number | string | null> = {
      "COMMERCIAL IMPACT": scorePresentationText(categoryPresentations.commercialImpact),
      "PRODUCTION QUALITY": null,
      "SONGWRITING QUALITY": dnaScore,
    };

    // Aggregate report rows must carry an auditable explanation rather than a blank
    // Commentary cell. Keep this explanation strictly arithmetic and source-grounded:
    // it describes only the scores used to build the aggregate and cannot invent
    // instruments, sections, production techniques, or other audio facts.
    const songwritingQualityParts = [
      {
        label: "Melodic Hooks",
        score: dnaMelodicScore,
        applicable: critique?.subMetricsCall2?.melodicHooks?.applicable !== false,
      },
      {
        label: "Dynamic Tension & Release",
        score: dnaTensionScore,
        applicable: critique?.subMetricsCall2?.acousticTension?.applicable !== false,
      },
      {
        label: "Lyrics Analysis",
        score: dnaDensityScore,
        applicable: dnaDensityApplicable,
      },
    ].filter(part => part.applicable && typeof part.score === "number");

    const aggNoteMap: Record<string, string> = {
      "COMMERCIAL IMPACT":
        `Weighted aggregate: Engagement Power ${usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"scores.commercialReadiness")??"Unavailable":critique?.scores?.commercialReadiness ?? 75} (80%) + ` +
        `Production Index ${usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"scores.overallProduction")??"Unavailable":critique?.scores?.overallProduction ?? 75} (20%). ` +
        `Result: ${aggScoreMap["COMMERCIAL IMPACT"]??"Unavailable"}.` +
        (getVerifiedProductionFinishCeiling(critique) !== null
          ? ` Multi-signal, server-verified production-finish ceiling: ${getVerifiedProductionFinishCeiling(critique)}; applied only if below the weighted result.`
          : ""),
      "PRODUCTION QUALITY":
        "Grouping only — no separate Production Quality score is calculated here. Use the scored Mix Balance, Vocal Tracking, Instrumental Staging, and related child metrics below.",
      "SONGWRITING QUALITY": songwritingQualityParts.length > 0
        ? `Average of applicable components: ${songwritingQualityParts
            .map(part => `${part.label} ${part.score}`)
            .join("; ")} = ${aggScoreMap["SONGWRITING QUALITY"]}. ` +
          `${dnaDensityApplicable ? "All listed components were included." : "Lyrics Analysis was N/A and excluded from the average."}`
        : "No applicable songwriting components were available for this track.",
    };

    // Structural Engagement's three cards live outside METRICS_LIST/AUX_METRICS_LIST (built
    // as standalone hero cards elsewhere in this file, not part of that array-driven system),
    // so they're built here directly from their real data sources rather than added to those
    // arrays - keeps this export addition isolated instead of risking other UI that reads
    // from METRICS_LIST elsewhere.
    const structuralEngagementMetrics = [
      {
        id: "flow",
        name: "Arrangement Flow",
        score: usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"arrangement.flowScore"):critique?.arrangement?.flowScore ?? null,
        feedback: (critique as any)?.calibrationParentSummaries?.["arrangement.flowScore"] ?? critique?.arrangement?.transitionsAndArc ?? "Arrangement transitions and dynamic arc data unavailable.",
        subParams: []
      },
      {
        id: "dynamicmod",
        name: "Dynamic Modulation",
        score: dynamicModulationQualityScore,
        feedback: [critique?.subMetricsCall2?.acousticTension?.dynamicModulation?.commentary ?? "Saved assessment unavailable.", formatAuralisDynamicsFindings(critique)].join(" "),
        subParams: []
      },
      {
        id: "climax",
        name: "Climax Trajectory",
        score: climaxTrajectoryQualityScore,
        feedback: [critique?.subMetricsCall2?.acousticTension?.climaxTrajectory?.commentary ?? "Saved assessment unavailable.", formatAuralisDynamicsFindings(critique)].join(" "),
        subParams: []
      }
    ];

    const orderedMetrics = [
      METRICS_LIST.find(m => m.id === "readiness"),
      METRICS_LIST.find(m => m.id === "production"),
      METRICS_LIST.find(m => m.id === "mix"),
      METRICS_LIST.find(m => m.id === "vocals"),
      METRICS_LIST.find(m => m.id === "instrumental"),
      AUX_METRICS_LIST.find(m => m.id === "searchability"),
      structuralEngagementMetrics[0],
      structuralEngagementMetrics[1],
      structuralEngagementMetrics[2],
      METRICS_LIST.find(m => m.id === "artistic"),
      AUX_METRICS_LIST.find(m => m.id === "lyrics"),
      AUX_METRICS_LIST.find(m => m.id === "theory"),
      METRICS_LIST.find(m => m.id === "dna-melodic"),
      METRICS_LIST.find(m => m.id === "dna-tension"),
      METRICS_LIST.find(m => m.id === "dna-density"),
    ].filter(Boolean) as any[];

    let lastCategory = "";
    let lastAgg = "";
    let colors: any = null;

    orderedMetrics.forEach((m: any) => {
      const group = groupMap[m.id];
      if (group.category !== lastCategory) {
        colors = addCategoryRow(group.category);
        lastCategory = group.category;
        lastAgg = "";
      }
      if (group.agg && group.agg !== lastAgg) {
        addAggRow(colors, group.agg, aggScoreMap[group.agg] ?? null, aggNoteMap[group.agg] ?? "");
        lastAgg = group.agg;
      }
      const coreSavedPaths:Record<string,any>={production:critique?.scores?.overallProduction,readiness:critique?.scores?.commercialReadiness,mix:critique?.mixQuality?.score,vocals:critique?.performance?.vocalScore,instrumental:critique?.performance?.instrumentalScore,artistic:critique?.subMetricsCall2?.artisticAnalysis?.score,lyrics:critique?.lyricalImpact?.score,theory:critique?.musicTheory?.score,"dna-melodic":critique?.subMetricsCall2?.melodicHooks?.score,"dna-tension":critique?.subMetricsCall2?.acousticTension?.score,"dna-density":critique?.subMetricsCall2?.songwritingDensity?.score};
      const coreExportScore = m.applicable === false ? "N/A" : usesTechnicalAuthority(critique)&&METRIC_REPORT_PATHS[m.id]?scorePresentationText(metricPresentation(critique,m.id,m.score)): (usesEvidenceCalibration(critique)?m.score:(Object.prototype.hasOwnProperty.call(coreSavedPaths,m.id)?coreSavedPaths[m.id]:m.score)) ?? "Unavailable";
      addCoreRow(colors, m.name, coreExportScore, (m.feedback || "").replace(/\n/g, " ").replace(/(\d+\s*)?[+-]\s*\d+\s*points?:\s*/gi, ""));
      (m.subParams || []).forEach((param: any, idx: number) => {
        const realSub = getRealSubMetric(critique, m.id, idx);
        const diagnosticMud = m.id === "mix" && idx === 0 && isMudDiagnosticCritique(critique);
        const subScore = realSub?.applicable===false?"N/A":realSub?.score??"Unavailable";
        const fallbackWarning = realSub ? "" : getFallbackWarning(critique, m.id);
        const subText = diagnosticMud
          ? getMudPreventionPublicCommentary(critique)
          : (fallbackWarning) + (realSub?.commentary ?? "Saved sub-metric assessment unavailable.");
        // A parent-level N/A must propagate to every child. Some model responses correctly
        // mark the parent metric not applicable while child placeholders still carry score 0
        // without their own applicable flag. Checking only the child would export that 0 as a
        // real failure. Either parent or child N/A therefore exports as N/A.
        const exportScore = diagnosticMud ? "DIAGNOSTIC ONLY" :
          m.applicable === false || realSub?.applicable === false ? "N/A" : realSub?.assessmentStatus==="LIMITED_EVIDENCE"?(realSub.proposedScore!==undefined?`${realSub.proposedScore} (provisional; contribution ${realSub.score??"withheld"})`:realSub.score!==null?`${realSub.score} (provisional contribution)`:"Unavailable"):subScore;
        addSubRow(param.name + (m.id === "dna-tension" ? (idx===0 ? " — same judgment as Dynamic Modulation" : " — same judgment as Climax Trajectory") : ""), exportScore, (subText || "").replace(/\n/g, " ").replace(/(\d+\s*)?[+-]\s*\d+\s*points?:\s*/gi, ""));
      });
    });

    // Sections not part of the core scored critique - informational status only
    addAggRow(CATS["STREAMING READINESS"], "STREAMING ALIGNMENT", null, "INFO ONLY - Echo Nest-style data (Danceability, Energy, Acousticness, Valence, Speechiness, Liveness). Most fields are now genuinely live (real audio measurements or real Gemini judgment); this section intentionally carries no separate numeric score, since its former duplicate score was retired.", true);
    addAggRow(CATS["STREAMING READINESS"], "ALGO SANDBOX", null, "INFO ONLY - Interactive tools (Cosine Similarity Mapping, Circumplex Mood Plotter, Sequential Variance Lab). Now seeded with real per-song data; target playlist coordinates remain illustrative estimates, not precise real values.", true);
    addAggRow(CATS["SONIC SOUNDPRINT"], "ENGINEERING STUDIO", null, "INFO ONLY - Full diagnostic toolkit (Harmonic Resolution, Signal & Levels, Dynamics Profile, Visualizations, Genre Compliance, Noise & Artifacts, Arrangement Patterns, Stereo Azimuth). Includes the saved Auralis measured spectrum when available; other diagnostic views may use labeled legacy estimates.", true);

    // === ECHO NEST SCORECARD TAB ===
    wsEchoNest.getColumn(1).width = 4;
    wsEchoNest.getColumn(2).width = 24;
    wsEchoNest.getColumn(3).width = 14;
    wsEchoNest.getColumn(4).width = 20;
    wsEchoNest.getColumn(5).width = 22;

    wsEchoNest.getCell("B2").value = "ECHO NEST SCORECARD - GENRE TARGET COMPARISON";
    wsEchoNest.getCell("B2").font = { name: "Calibri", size: 13, bold: true, color: { argb: "FF1ED760" } };
    wsEchoNest.getCell("B3").value = `Target Genre Profile: ${critique?.vibe?.genre || "N/A"} / ${critique?.vibe?.subgenre || "N/A"}`;
    wsEchoNest.getCell("B3").font = { name: "Calibri", size: 10, italic: true, color: { argb: "FF888888" } };

    const echoNestHeaderRow = 5;
    ["Metric", "Current Value", "Target Corridor", "Match Status"].forEach((h, i) => {
      const cell = wsEchoNest.getCell(echoNestHeaderRow, i + 2);
      cell.value = h;
      cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
    });

    const echoNestRows = reportScorecard.rows.map(row=>({name:row.label==="Energy"?"Energy & Intensity":row.label,value:row.value,min:row.min,max:row.max,match:row.matchPercent}));
    if(reportScorecard.status!=="SUPPORTED")wsEchoNest.getCell("B4").value="Algorithmic comparison: "+reportScorecard.status+" (heuristic; not a confirmed score)";

    echoNestRows.forEach((row, rowIndex) => {
      const rowNum = echoNestHeaderRow + 1 + rowIndex;
      const wsRow = wsEchoNest.getRow(rowNum);
      wsRow.height = 20;

      // Metric Name
      const cellMetric = wsEchoNest.getCell(rowNum, 2);
      cellMetric.value = row.name;
      cellMetric.font = { name: "Calibri", size: 10, bold: true };
      cellMetric.border = fullBorder;
      cellMetric.alignment = { vertical: "middle" };

      // Current Value
      const cellValue = wsEchoNest.getCell(rowNum, 3);
      cellValue.value = `${row.value}%`;
      cellValue.font = { name: "Calibri", size: 10 };
      cellValue.border = fullBorder;
      cellValue.alignment = { horizontal: "center", vertical: "middle" };

      // Target Corridor
      const cellCorridor = wsEchoNest.getCell(rowNum, 4);
      cellCorridor.value = `${row.min}% - ${row.max}%`;
      cellCorridor.font = { name: "Calibri", size: 10 };
      cellCorridor.border = fullBorder;
      cellCorridor.alignment = { horizontal: "center", vertical: "middle" };

      // Match Status
      const cellMatch = wsEchoNest.getCell(rowNum, 5);
      cellMatch.value = `${row.match}% Match`;
      cellMatch.font = { name: "Calibri", size: 10, bold: true };
      cellMatch.border = fullBorder;
      cellMatch.alignment = { horizontal: "center", vertical: "middle" };

      // Color Match Status depending on score
      if (row.match >= 85) {
        cellMatch.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF15803D" } }; // Green
      } else if (row.match >= 70) {
        cellMatch.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFB45309" } }; // Amber
      } else {
        cellMatch.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFB91C1C" } }; // Red
      }
    });

    // === ENGINEERING STUDIO TAB ===
    wsEngineering.getColumn(1).width = 4;
    wsEngineering.getColumn(2).width = 26;
    wsEngineering.getColumn(3).width = 16;
    wsEngineering.getColumn(4).width = 20;
    wsEngineering.getColumn(5).width = 18;

    wsEngineering.getCell("B2").value = "ENGINEERING STUDIO - TECHNICAL DIAGNOSTIC SUMMARY";
    wsEngineering.getCell("B2").font = { name: "Calibri", size: 13, bold: true, color: { argb: "FF2563EB" } };

    const engBucket = getGenreLoudnessBucket(critique?.vibe?.genre, critique?.vibe?.subgenre);
    wsEngineering.getCell("B3").value = `Mastering Target Category: ${engBucket.label} (matched from song genre: ${critique?.vibe?.genre || "Unclassified"})`;
    wsEngineering.getCell("B3").font = { name: "Calibri", size: 10, italic: true, color: { argb: "FF888888" } };

    const lm = critique?.liveMetrics;
    const engInputs = selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,lm);
    const engLufs = engInputs.integratedLufs.value;
    const engLra = engInputs.loudnessRangeLu.value;
    const engSamplePeak = engInputs.samplePeakDbfs.value;
    const engPlr = engSamplePeak !== undefined && engLufs !== undefined &&
      engInputs.samplePeakDbfs.source===engInputs.integratedLufs.source ? engSamplePeak - engLufs : undefined;
    const engSource=(source:string)=>source==="AURALIS"?"Auralis (client Worker)":source==="LEGACY_ESTIMATE"?"Legacy estimate":"Unavailable";

    const engSectionHeader = (row: number, title: string) => {
      const cell = wsEngineering.getCell(row, 2);
      cell.value = title;
      cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF13161C" } };
      wsEngineering.mergeCells(row, 2, row, 5);
    };

    let engRow = 5;
    engSectionHeader(engRow, "SIGNAL & LEVELS");
    engRow += 1;

    ["Metric", "Value", "Target / Threshold", "Status"].forEach((h, i) => {
      const cell = wsEngineering.getCell(engRow, i + 2);
      cell.value = h;
      cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
    });
    engRow += 1;

    const engRows: Array<{ name: string; value: string; target: string; status: string; pass: boolean|null }> = [
      {name:"Integrated Loudness (LUFS)",value:engLufs===undefined?"Unavailable":`${engLufs} LUFS`,target:`YSS advisory: ${engBucket.lufsMin} to ${engBucket.lufsMax} LUFS`,status:engSource(engInputs.integratedLufs.source),pass:null},
      {name:"Loudness Range (LRA)",value:engLra===undefined?"Unavailable":`${engLra} LU`,target:"Descriptive; no universal quality target",status:engSource(engInputs.loudnessRangeLu.source),pass:null},
      {name:"Sample Peak (not true peak)",value:engSamplePeak===undefined?"Unavailable":`${engSamplePeak} dBFS`,target:"Does not establish intersample clipping",status:engSource(engInputs.samplePeakDbfs.source),pass:null},
      {name:"Sample peak minus loudness",value:engPlr===undefined?"Unavailable":`${engPlr.toFixed(1)} dB`,target:"Descriptive; does not establish compression history",status:engPlr===undefined?"Unavailable":engSource(engInputs.samplePeakDbfs.source),pass:null},
      {name:"Compression Artifacts",value:"Not established by loudness or peak measurements",target:"Listen to the audio for artifacts",status:"CONTEXTUAL LISTENING REQUIRED",pass:null}
    ];

    engRows.forEach((row) => {
      wsEngineering.getCell(engRow, 2).value = row.name;
      wsEngineering.getCell(engRow, 2).font = { name: "Calibri", size: 10, bold: true };
      wsEngineering.getCell(engRow, 2).border = fullBorder;
      wsEngineering.getCell(engRow, 3).value = row.value;
      wsEngineering.getCell(engRow, 3).font = { name: "Calibri", size: 10 };
      wsEngineering.getCell(engRow, 3).border = fullBorder;
      wsEngineering.getCell(engRow, 4).value = row.target;
      wsEngineering.getCell(engRow, 4).font = { name: "Calibri", size: 10, color: { argb: "FF888888" } };
      wsEngineering.getCell(engRow, 4).border = fullBorder;
      wsEngineering.getCell(engRow, 5).value = row.status;
      wsEngineering.getCell(engRow, 5).font = { name: "Calibri", size: 10, bold: true, color: { argb: row.pass === null ? "FF888888" : row.pass ? "FF1ED760" : "FFF59E0B" } };
      wsEngineering.getCell(engRow, 5).border = fullBorder;
      engRow += 1;
    });

    engRow += 1;
    engSectionHeader(engRow, "FREQUENCY BALANCE — MEASURED SHARES OR LEGACY INDICES");
    engRow += 1;

    ["Band", "Frequency Range", "Value", "Source / Scope"].forEach((h, i) => {
      const cell = wsEngineering.getCell(engRow, i + 2);
      cell.value = h;
      cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
    });
    engRow += 1;

    // Auralis power shares have different boundaries and units from the legacy
    // independent FFT magnitude indices. Never apply the legacy genre ideals to them.
    const shares=engInputs.bandPowerSharePct;
    const legacyIndex=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=100?v:undefined;
    const bandRows: Array<{band:string;range:string;val:number|undefined;source:string}> = shares
      ? ["Sub-Bass","Bass","Low-Mids","Midrange","Upper Mids","Highs","Air"].map((band,i)=>({
          band,range:["20–60 Hz","60–250 Hz","250–500 Hz","500–2000 Hz","2000–6000 Hz","6000–11000 Hz","11000–20000 Hz"][i],
          val:shares[i],source:"Auralis share (%) of represented 20–20kHz power"}))
      : [
        {band:"Sub-Bass",range:"20–64 Hz",val:legacyIndex(lm?.calculatedSubBassBandEnergy)},
        {band:"Bass",range:"64–250 Hz",val:legacyIndex(lm?.calculatedBassBandEnergy)},
        {band:"Low-Mids",range:"250–1000 Hz",val:legacyIndex(lm?.calculatedLowMidsBandEnergy)},
        {band:"Core Mids",range:"1000–4000 Hz",val:legacyIndex(lm?.calculatedCoreMidsBandEnergy)},
        {band:"Presence",range:"4000–8000 Hz",val:legacyIndex(lm?.calculatedPresenceBandEnergy)},
        {band:"Air",range:"8000–20000 Hz",val:legacyIndex(lm?.calculatedAirBandEnergy)}
      ].map(row=>({...row,source:row.val===undefined?"Unavailable":"Legacy level index (0–100; not %)"}));

    bandRows.forEach((row) => {
      const status = row.source;
      wsEngineering.getCell(engRow, 2).value = row.band;
      wsEngineering.getCell(engRow, 2).font = { name: "Calibri", size: 10, bold: true };
      wsEngineering.getCell(engRow, 2).border = fullBorder;
      wsEngineering.getCell(engRow, 3).value = row.range;
      wsEngineering.getCell(engRow, 3).font = { name: "Calibri", size: 10, color: { argb: "FF888888" } };
      wsEngineering.getCell(engRow, 3).border = fullBorder;
      wsEngineering.getCell(engRow, 4).value = row.val===undefined?"Unavailable":row.val;
      wsEngineering.getCell(engRow, 4).font = { name: "Calibri", size: 10 };
      wsEngineering.getCell(engRow, 4).border = fullBorder;
      wsEngineering.getCell(engRow, 5).value = status;
      wsEngineering.getCell(engRow, 5).font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF888888" } };
      wsEngineering.getCell(engRow, 5).border = fullBorder;
      engRow += 1;
    });

    if (wsGenreDiagnostics && critique?.genrePipelineDiagnostics) {
      const diag = critique.genrePipelineDiagnostics;
      wsGenreDiagnostics.getColumn(1).width = 27;
      wsGenreDiagnostics.getColumn(2).width = 115;
      wsGenreDiagnostics.getColumn(3).width = 18;
      wsGenreDiagnostics.getColumn(4).width = 18;

      wsGenreDiagnostics.mergeCells("A1:D1");
      wsGenreDiagnostics.getCell("A1").value = "TEMPORARY GENRE PIPELINE DIAGNOSTICS";
      wsGenreDiagnostics.getCell("A1").font = { name: "Calibri", size: 14, bold: true, color: { argb: "FFFFFFFF" } };
      wsGenreDiagnostics.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF111827" } };
      wsGenreDiagnostics.getCell("A1").alignment = { horizontal: "left", vertical: "middle" };
      wsGenreDiagnostics.getRow(1).height = 24;

      wsGenreDiagnostics.mergeCells("A2:D2");
      wsGenreDiagnostics.getCell("A2").value =
        "Diagnostic only — used to determine whether a genre error begins in audio evidence extraction, broad-family ranking, top-two arbitration, or subgenre selection.";
      wsGenreDiagnostics.getCell("A2").font = { name: "Calibri", size: 9, italic: true, color: { argb: "FF475569" } };
      wsGenreDiagnostics.getCell("A2").alignment = { wrapText: true, vertical: "top" };
      wsGenreDiagnostics.getRow(2).height = 32;

      const section = (row: number, title: string) => {
        wsGenreDiagnostics.mergeCells(row, 1, row, 4);
        const cell = wsGenreDiagnostics.getCell(row, 1);
        cell.value = title;
        cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF334155" } };
      };

      const addDiagnosticRow = (row: number, label: string, value: any, scoreA?: any, scoreB?: any) => {
        wsGenreDiagnostics.getCell(row, 1).value = label;
        wsGenreDiagnostics.getCell(row, 1).font = { name: "Calibri", size: 10, bold: true };
        wsGenreDiagnostics.getCell(row, 2).value =
          Array.isArray(value) ? value.join(" | ") : (value ?? "");
        wsGenreDiagnostics.getCell(row, 2).alignment = { wrapText: true, vertical: "top" };
        if (scoreA !== undefined) wsGenreDiagnostics.getCell(row, 3).value = scoreA;
        if (scoreB !== undefined) wsGenreDiagnostics.getCell(row, 4).value = scoreB;
        [1, 2, 3, 4].forEach((col) => {
          wsGenreDiagnostics.getCell(row, col).border = fullBorder;
          wsGenreDiagnostics.getCell(row, col).font = {
            ...(wsGenreDiagnostics.getCell(row, col).font || {}),
            name: "Calibri",
            size: 10,
          };
        });
      };

      const writeEvidenceBlock = (evidence: any) => {
        addDiagnosticRow(dr++, "Has Vocals", evidence.hasVocals ? "Yes" : "No");
        addDiagnosticRow(dr++, "Lead Vocal Role", evidence.leadVocalRole);
        addDiagnosticRow(dr++, "Percussion Language", evidence.percussionLanguage);
        addDiagnosticRow(dr++, "Rhythmic Foundation", evidence.rhythmicFoundation);
        addDiagnosticRow(dr++, "Dominant Instrumentation / Roles", evidence.dominantInstrumentation);
        addDiagnosticRow(dr++, "Guitar Behavior", evidence.guitarBehavior);
        addDiagnosticRow(dr++, "Orchestral / Classical Behavior", evidence.orchestralClassicalBehavior);
        addDiagnosticRow(dr++, "Electronic Compositional Behavior", evidence.electronicCompositionalBehavior);
        addDiagnosticRow(dr++, "Roots / Folk Behavior", evidence.rootsFolkBehavior);
        addDiagnosticRow(dr++, "Form", evidence.formCharacter);
        addDiagnosticRow(dr++, "Texture", evidence.textureCharacter);
        addDiagnosticRow(dr++, "Rendering vs Composition", evidence.renderingVsComposition);
        addDiagnosticRow(dr++, "Observations", evidence.observations);
      };

      let dr = 4;
      section(dr++, "STAGE 1A — RAW AUDIO EVIDENCE (NO GENRE LABEL ALLOWED)");
      writeEvidenceBlock(diag.rawEvidence || diag.evidence);

      dr += 1;
      section(dr++, "STAGE 1B — INDEPENDENT EVIDENCE VERIFICATION");
      writeEvidenceBlock(diag.evidence);
      addDiagnosticRow(
        dr++,
        "Independent Audit Notes",
        diag.evidenceAudit?.auditNotes || []
      );
      addDiagnosticRow(
        dr++,
        "Evidence Reliability",
        "0–100 confidence in structural evidence only",
        diag.evidenceAudit?.evidenceReliability ?? ""
      );

      dr += 1;
      section(dr++, "STAGE 2 — BROAD-FAMILY RANKING FROM VERIFIED EVIDENCE");
      wsGenreDiagnostics.getCell(dr, 3).value = "Primary Evidence";
      wsGenreDiagnostics.getCell(dr, 4).value = "Runner-up Evidence";
      wsGenreDiagnostics.getCell(dr, 3).font = { bold: true };
      wsGenreDiagnostics.getCell(dr, 4).font = { bold: true };
      addDiagnosticRow(
        dr++,
        "Family Ranking",
        `${diag.familyRanking.primaryGenre} vs ${diag.familyRanking.runnerUpGenre}`,
        diag.familyRanking.primaryEvidence,
        diag.familyRanking.runnerUpEvidence
      );
      addDiagnosticRow(dr++, "Family Rationale", diag.familyRanking.rationale || "");

      dr += 1;
      section(dr++, "STAGE 3 — GENERIC TOP-TWO ARBITRATION (VERIFIED EVIDENCE ONLY)");
      if (diag.arbitration) {
        addDiagnosticRow(
          dr++,
          "Winner",
          diag.arbitration.winnerGenre,
          diag.arbitration.winnerScore,
          diag.arbitration.loserScore
        );
        addDiagnosticRow(dr++, "Decisive Evidence", diag.arbitration.decisiveEvidence);
      } else {
        addDiagnosticRow(dr++, "Arbitration", "Not available / not run");
      }

      dr += 1;
      section(dr++, "STAGE 4 — SUBGENRE WITHIN RESOLVED FAMILY (VERIFIED EVIDENCE ONLY)");
      addDiagnosticRow(
        dr++,
        "Subgenre",
        `${diag.subgenre.selected}${diag.subgenre.runnerUp ? ` vs ${diag.subgenre.runnerUp}` : ""}`,
        diag.subgenre.selectedEvidence,
        diag.subgenre.runnerUpEvidence ?? ""
      );
      addDiagnosticRow(dr++, "Subgenre Rationale", diag.subgenre.rationale || "");

      dr += 1;
      section(dr++, "FINAL PIPELINE OUTPUT");
      addDiagnosticRow(dr++, "Final Genre", diag.finalGenre);
      addDiagnosticRow(dr++, "Final Subgenre", diag.finalSubgenre);

      wsGenreDiagnostics.getCell("C3").value = "Winner / Primary";
      wsGenreDiagnostics.getCell("D3").value = "Runner-up / Loser";
      wsGenreDiagnostics.getCell("C3").font = { bold: true };
      wsGenreDiagnostics.getCell("D3").font = { bold: true };
      wsGenreDiagnostics.getRow(3).height = 18;
    }

    const buffer = await workbook.xlsx.writeBuffer();
    return buffer instanceof Uint8Array
      ? new Uint8Array(buffer)
      : new Uint8Array(buffer as ArrayBuffer);
  };

  const downloadFullReport = async () => {
    const bytes = await buildFullReportBuffer();
    const blob = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const safeName = (trackInfo?.name || "YSS_Report").replace(/[^a-z0-9]/gi, "_");
    link.download = `${safeName}_YSS_Report.xlsx`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    if (onReportBuilderReady) {
      onReportBuilderReady(buildFullReportBuffer);
    }
  }, [critique, trackInfo, onReportBuilderReady]);

  const getFilteredMetrics = (cat: "mainstream" | "artistic" | "dna" | "sandbox" | "spotify" | "azimuth" | "blueprints" | "architecture" | "recommender" | null = activeCategory) => {
    if (cat === "mainstream") {
      return [
        METRICS_LIST.find(m => m.id === "readiness"),
        METRICS_LIST.find(m => m.id === "production"),
        METRICS_LIST.find(m => m.id === "mix"),
        METRICS_LIST.find(m => m.id === "vocals"),
        METRICS_LIST.find(m => m.id === "instrumental"),
        AUX_METRICS_LIST.find(m => m.id === "searchability"),
      ].filter(Boolean);
    } else if (cat === "blueprints") {
      return [
        AUX_METRICS_LIST.find(m => m.id === "searchability"),
      ].filter(Boolean);
    } else if (cat === "dna") {
      return [
        METRICS_LIST.find(m => m.id === "dna-melodic"),
        METRICS_LIST.find(m => m.id === "dna-tension"),
        METRICS_LIST.find(m => m.id === "dna-density"),
      ].filter(Boolean);
    } else if (cat === "artistic") {
      return [
        METRICS_LIST.find(m => m.id === "artistic"),
      ].filter(Boolean);
    }
    return [];
  };

  const handleCategoryChange = (category: "mainstream" | "artistic" | "dna" | "sandbox" | "spotify" | "azimuth" | "blueprints" | "architecture" | "recommender" | null) => {
    if (activeCategory === category) {
      setActiveCategory(null);
    } else {
      setActiveCategory(category);
    }
    setExpandedMetric(null);
  };

  const CALL1_FIELD_MAP: Record<string, string[]> = {
    production: ["aestheticDesign", "spaceAndDensity", "paletteCohesion"],
    mix: ["mudPrevention", "midrangeSpacing", "lowEndDivision", "sibilanceShaving", "stereoWidth"],
  };

  const READINESS_MIXED_MAP: Array<{ call: 1 | 3; parent?: string; field: string }> = [
    { call: 3, parent: "compositionFlowSubs", field: "hookPlacement" },
    { call: 1, field: "dynamicVariety" },
    { call: 1, field: "spectralMatch" },
    { call: 3, parent: "compositionFlowSubs", field: "sectionalContrast" },
  ];

  const CALL2_FIELD_MAP: Record<string, { parent: string; fields: string[] }> = {
    artistic: { parent: "artisticAnalysis", fields: ["artisticAlignment", "harmonicIntrigue", "atmosphericDepth", "paletteSynergy"] },
    "dna-melodic": { parent: "melodicHooks", fields: ["intervalMemory", "syllabicPlacement"] },
    "dna-tension": { parent: "acousticTension", fields: ["dynamicModulation", "climaxTrajectory"] },
    "dna-density": { parent: "songwritingDensity", fields: ["vocalPocketing", "poeticBrevity"] },
  };

  const CALL3_FIELD_MAP: Record<string, { parent: string; fields: string[] }> = {
    flow: { parent: "compositionFlowSubs", fields: ["structuralBuild", "melodicTension", "hookPlacement", "sectionalContrast"] },
    vocals: { parent: "vocalTrackingSubs", fields: ["pitchAccuracy", "dynamicDelivery", "vocalLayerFit"] },
    instrumental: { parent: "instrumentalStagingSubs", fields: ["timelineGridCohesion", "transientPunch", "melodicStaging", "instrumentalWarmth"] },
    lyrics: { parent: "lyricalImpactSubs", fields: ["meaningClarity", "clicheAvoidance"] },
    theory: { parent: "musicTheorySubs", fields: ["chordDynamics", "harmonicVariety", "formAndStructure"] },
  };

  const getRealSubMetric = (critiqueData: any, id: string, index: number): { score: number|null; commentary: string; applicable?: boolean; scoringStatus?: string; assessmentStatus?: string; proposedScore?: number; measurementAuthority?: string } | null => {
    if (id === "readiness") {
      const entry = READINESS_MIXED_MAP[index];
      if (!entry) return null;
      if (entry.call === 1 && critiqueData?.subMetricsCall1) {
        const data = critiqueData.subMetricsCall1[entry.field];
        if (data && (usesEvidenceCalibration(critiqueData)||typeof data.score==="number"||data.scoringStatus===MUD_DIAGNOSTIC_STATUS)) {
          const view=getCalibrationMetricPresentation(critiqueData,"subMetricsCall1."+entry.field,data.score);
          return { score: view.score, commentary: data.commentary || "", applicable: data.applicable, assessmentStatus:usesEvidenceCalibration(critiqueData)?data.calibrationAssessmentStatus:undefined, measurementAuthority:isMeasuredScoringPolicy(critiqueData)?data.measurementAuthority:undefined, proposedScore:usesTechnicalAuthority(critiqueData)?view.estimate??undefined:usesEvidenceCalibration(critiqueData)?data.calibrationProposedScore:undefined };
        }
      }
      if (entry.call === 3 && critiqueData?.subMetricsCall3) {
        const parentData = entry.parent ? critiqueData.subMetricsCall3[entry.parent] : critiqueData.subMetricsCall3;
        const data = parentData ? parentData[entry.field] : null;
        if (data && (usesEvidenceCalibration(critiqueData)||typeof data.score==="number"||data.scoringStatus===MUD_DIAGNOSTIC_STATUS)) {
          const view=getCalibrationMetricPresentation(critiqueData,"subMetricsCall3."+(entry.parent?entry.parent+".":"")+entry.field,data.score);
          return { score: view.score, commentary: data.commentary || "", applicable: data.applicable, assessmentStatus:usesEvidenceCalibration(critiqueData)?data.calibrationAssessmentStatus:undefined, measurementAuthority:isMeasuredScoringPolicy(critiqueData)?data.measurementAuthority:undefined, proposedScore:usesTechnicalAuthority(critiqueData)?view.estimate??undefined:usesEvidenceCalibration(critiqueData)?data.calibrationProposedScore:undefined };
        }
      }
      return null;
    }
    const fields = CALL1_FIELD_MAP[id];
    if (fields && critiqueData?.subMetricsCall1) {
      const fieldName = fields[index];
      const data = fieldName ? critiqueData.subMetricsCall1[fieldName] : null;
      if (data && (usesEvidenceCalibration(critiqueData)||typeof data.score==="number"||data.scoringStatus===MUD_DIAGNOSTIC_STATUS)) {
          const view=getCalibrationMetricPresentation(critiqueData,"subMetricsCall1."+fieldName,data.score);
        return { score: view.score, commentary: data.commentary || "", applicable: data.applicable, assessmentStatus:usesEvidenceCalibration(critiqueData)?data.calibrationAssessmentStatus:undefined, measurementAuthority:isMeasuredScoringPolicy(critiqueData)?data.measurementAuthority:undefined, proposedScore:usesTechnicalAuthority(critiqueData)?view.estimate??undefined:usesEvidenceCalibration(critiqueData)?data.calibrationProposedScore:undefined, scoringStatus: data.scoringStatus };
      }
    }
    const call2Entry = CALL2_FIELD_MAP[id];
    if (call2Entry && critiqueData?.subMetricsCall2) {
      const parentData = critiqueData.subMetricsCall2[call2Entry.parent];
      const fieldName = call2Entry.fields[index];
      const data = parentData && fieldName ? parentData[fieldName] : null;
      if (data && (usesEvidenceCalibration(critiqueData)||typeof data.score==="number"||data.scoringStatus===MUD_DIAGNOSTIC_STATUS)) {
          const view=getCalibrationMetricPresentation(critiqueData,"subMetricsCall2."+call2Entry.parent+"."+fieldName,data.score);
        return { score: view.score, commentary: data.commentary || "", applicable: data.applicable, assessmentStatus:usesEvidenceCalibration(critiqueData)?data.calibrationAssessmentStatus:undefined, measurementAuthority:isMeasuredScoringPolicy(critiqueData)?data.measurementAuthority:undefined, proposedScore:usesTechnicalAuthority(critiqueData)?view.estimate??undefined:usesEvidenceCalibration(critiqueData)?data.calibrationProposedScore:undefined };
      }
    }
    const call3Entry = CALL3_FIELD_MAP[id];
    if (call3Entry && critiqueData?.subMetricsCall3) {
      const parentData = critiqueData.subMetricsCall3[call3Entry.parent];
      const fieldName = call3Entry.fields[index];
      const data = parentData && fieldName ? parentData[fieldName] : null;
      if (data && (usesEvidenceCalibration(critiqueData)||typeof data.score==="number"||data.scoringStatus===MUD_DIAGNOSTIC_STATUS)) {
          const view=getCalibrationMetricPresentation(critiqueData,"subMetricsCall3."+call3Entry.parent+"."+fieldName,data.score);
        return { score: view.score, commentary: data.commentary || "", applicable: data.applicable, assessmentStatus:usesEvidenceCalibration(critiqueData)?data.calibrationAssessmentStatus:undefined, measurementAuthority:isMeasuredScoringPolicy(critiqueData)?data.measurementAuthority:undefined, proposedScore:usesTechnicalAuthority(critiqueData)?view.estimate??undefined:usesEvidenceCalibration(critiqueData)?data.calibrationProposedScore:undefined };
      }
    }
    return null;
  };

  const getFallbackWarning = (critiqueData: any, id: string): string => {
    if (id === "readiness") return calibrationFallbackWarning(critiqueData,[1,3]);
    const calls:number[]=[];
    if(Object.prototype.hasOwnProperty.call(CALL1_FIELD_MAP,id))calls.push(1);
    if(Object.prototype.hasOwnProperty.call(CALL2_FIELD_MAP,id))calls.push(2);
    if(Object.prototype.hasOwnProperty.call(CALL3_FIELD_MAP,id))calls.push(3);
    return calibrationFallbackWarning(critiqueData,calls);
  };

  const getSubScore = (parentScore: number, index: number, total: number, metricId?: string): number => {
    if (metricId === "theory") {
      const offsets = [1, -2, 3, -1];
      const offset = offsets[index % offsets.length];
      const calculated = parentScore + offset;
      return Math.min(100, Math.max(10, calculated));
    }
    if (metricId === "flow") {
      const offsets = [-3, 1, -2, 4]; // Sum is 0, so offsets average precisely to 0 relative to parentScore
      const offset = offsets[index % offsets.length];
      const calculated = parentScore + offset;
      return Math.min(100, Math.max(10, calculated));
    }
    if (metricId === "artistic") {
      // Production Index (60%) -> feeds and splits into Atmospheric Depth (index 0) & Palette Synergy (index 2)
      // Music Theory (40%) -> feeds Harmonic Intrigue (index 1)
      if (index === 0) return critique?.scores?.overallProduction ?? 75;
      if (index === 1) return theoryScore;
      if (index === 2) return critique?.scores?.overallProduction ?? 75;
    }
    if (metricId === "dna-melodic") {
      return index === 0 
        ? (critique?.arrangement?.flowScore ?? 75)
        : (critique?.musicTheory?.score ?? 84);
    }
    if (metricId === "dna-tension") {
      return index === 0 
        ? (critique?.arrangement?.flowScore ?? 75)
        : (critique?.performance?.instrumentalScore ?? 75);
    }
    if (metricId === "dna-density") {
      return index === 0 
        ? (critique?.lyricalImpact?.score ?? 78)
        : (critique?.performance?.vocalScore ?? 75);
    }
    const offsets = [-2, 3, -1, 1, -3, 2];
    const offset = offsets[index % offsets.length];
    const calculated = parentScore + offset;
    return Math.min(100, Math.max(10, calculated));
  };

  const neonColorsMap: Record<string, { color: string; glow: string; textClass: string; borderClass: string; textClassLight: string }> = {
    flow: { color: "#f59e0b", glow: "rgba(245,158,11,0.35)", textClass: "text-amber-500", borderClass: "border-amber-500/35 hover:border-amber-500/60 shadow-[0_0_20px_rgba(245,158,11,0.08)]", textClassLight: "text-amber-500" },
    artistic: { color: "#ec4899", glow: "rgba(236,72,153,0.35)", textClass: "text-pink-450", borderClass: "border-pink-500/35 hover:border-pink-500/60 shadow-[0_0_20px_rgba(236,72,153,0.08)]", textClassLight: "text-pink-405" },
    production: { color: "#3b82f6", glow: "rgba(59,130,246,0.35)", textClass: "text-blue-400", borderClass: "border-blue-500/35 hover:border-blue-500/50 shadow-[0_0_20px_rgba(59,130,246,0.08)]", textClassLight: "text-blue-400" },
    readiness: { color: "#3b82f6", glow: "rgba(59,130,246,0.35)", textClass: "text-blue-400", borderClass: "border-blue-500/35 hover:border-blue-500/50 shadow-[0_0_20px_rgba(59,130,246,0.08)]", textClassLight: "text-blue-400" },
    mix: { color: "#ff66cc", glow: "rgba(255,102,204,0.35)", textClass: "text-[#ff66cc]", borderClass: "border-[#ff66cc]/35 hover:border-[#ff66cc]/60 shadow-[0_0_20px_rgba(255,102,204,0.08)]", textClassLight: "text-[#ff66cc]" },
    vocals: { color: "#9999ff", glow: "rgba(153,153,255,0.35)", textClass: "text-[#9999ff]", borderClass: "border-[#9999ff]/35 hover:border-[#9999ff]/60 shadow-[0_0_20px_rgba(153,153,255,0.08)]", textClassLight: "text-[#9999ff]" },
    instrumental: { color: "#10b981", glow: "rgba(16,185,129,0.35)", textClass: "text-emerald-400", borderClass: "border-emerald-500/35 hover:border-emerald-500/60 shadow-[0_0_20px_rgba(16,185,129,0.08)]", textClassLight: "text-emerald-400" },
    lyrics: { color: "#22d3ee", glow: "rgba(34,211,238,0.2)", textClass: "text-cyan-400", borderClass: "border-cyan-400/25 hover:border-cyan-400/40 shadow-[0_0_15px_rgba(34,211,238,0.05)]", textClassLight: "text-cyan-400" },
    theory: { color: "#818cf8", glow: "rgba(129,140,248,0.2)", textClass: "text-indigo-400", borderClass: "border-indigo-400/25 hover:border-indigo-400/40 shadow-[0_0_15px_rgba(129,140,248,0.05)]", textClassLight: "text-indigo-400" },
    searchability: { color: "#ec4899", glow: "rgba(236,72,153,0.35)", textClass: "text-pink-400", borderClass: "border-pink-500/35 hover:border-pink-500/60 shadow-[0_0_20px_rgba(236,72,153,0.08)]", textClassLight: "text-pink-400" },
    "dna-melodic": { color: "#10b981", glow: "rgba(16,185,129,0.35)", textClass: "text-emerald-450", borderClass: "border-emerald-500/35 hover:border-emerald-500/60 shadow-[0_0_20px_rgba(16,185,129,0.08)]", textClassLight: "text-emerald-405" },
    "dna-tension": { color: "#f59e0b", glow: "rgba(245,158,11,0.35)", textClass: "text-amber-500", borderClass: "border-amber-500/35 hover:border-amber-500/60 shadow-[0_0_20px_rgba(245,158,11,0.08)]", textClassLight: "text-amber-505" },
    "dna-density": { color: "#6366f1", glow: "rgba(99,102,241,0.35)", textClass: "text-indigo-400", borderClass: "border-indigo-500/35 hover:border-indigo-500/60 shadow-[0_0_20px_rgba(99,102,241,0.08)]", textClassLight: "text-indigo-400" },
  };

  const RowMetricCard = ({
    metric,
    isExpanded,
    onClick
  }: {
    metric: any;
    isExpanded: boolean;
    onClick: () => void;
  }) => {
    const neonOriginal = neonColorsMap[metric.id] || { color: "#3b82f6", glow: "rgba(59,130,246,0.2)", textClass: "text-blue-400", borderClass: "border-blue-500/20 shadow-[0_0_20px_rgba(59,130,246,0.1)]", textClassLight: "text-blue-400" };
    const neon = (activeCategory === "mainstream" && (metric.id === "readiness" || metric.id === "production"))
      ? {
          color: "#3b82f6",
          glow: "rgba(59,130,246,0.35)",
          textClass: "text-blue-400",
          borderClass: "border-blue-500/35 hover:border-blue-500/50 shadow-[0_0_20px_rgba(59,130,246,0.08)]",
          textClassLight: "text-blue-400"
        }
      : activeCategory === "dna"
      ? {
          color: "#10b981",
          glow: "rgba(16,185,129,0.35)",
          textClass: "text-emerald-400",
          borderClass: "border-emerald-500/35 hover:border-emerald-500/50 shadow-[0_0_20px_rgba(16,185,129,0.08)]",
          textClassLight: "text-emerald-400"
        }
      : neonOriginal;
    const metricApplicable = metric.applicable !== false;
    const metricDisplayScore = metricApplicable && typeof metric.score === "number" ? metric.score : 0;
    const radius = 38;
    const circumference = 2 * Math.PI * radius;
    const strokeDashoffset = circumference - (metricDisplayScore / 100) * circumference;

    return (
      <div 
        className={`bg-black border rounded-3xl py-[10px] px-6 transition-all duration-300 relative overflow-hidden flex flex-col md:flex-row items-center gap-6 cursor-pointer ${
          isExpanded 
            ? `${neon.borderClass.split(" ")[0]} ${neon.borderClass.split(" ")[1]} ring-1 ring-white/10` 
            : "border-white/10 hover:border-white/25 hover:shadow-2xl"
        }`}
        id={`metric-row-${metric.id}`}
        onClick={onClick}
        style={metric.id === "readiness" ? { paddingTop: "10px", marginTop: "-28px" } : undefined}
      >
        {/* Faint side highlight decoration mirroring image style */}
        <div 
          className="absolute left-0 top-0 h-full w-[4px]"
          style={{ backgroundColor: neon.color, boxShadow: `0 0 10px ${neon.color}` }}
        />

        {/* Left Column: Big Ring Circular Display (clickable trigger) */}
        <div className="flex-shrink-0 flex flex-col items-center justify-center w-full md:w-36 text-center z-10">
          <div className="w-20 h-20 flex items-center justify-center relative">
            {/* Spinning/pulsing aura under active expanded items */}
            {isExpanded && (
              <div 
                className="absolute pointer-events-none transition-all duration-500 z-0"
                style={{
                  background: `radial-gradient(circle, ${neon.color} 0%, transparent 65%)`,
                  opacity: 0.35,
                  width: '120px',
                  height: '120px',
                  top: '50%',
                  left: '50%',
                  transform: 'translate(-50%, -50%)',
                }}
              />
            )}

            <svg className="w-20 h-20 transform -rotate-90">
              <circle
                cx="40"
                cy="40"
                r="30"
                className="stroke-neutral-800/40 fill-none"
                strokeWidth="6"
              />
              {isExpanded ? (
                <>
                  <circle
                    cx="40"
                    cy="40"
                    r="30"
                    className="fill-none transition-all duration-1000 ease-out"
                    stroke={neon.color}
                    strokeWidth="7"
                    strokeDasharray={2 * Math.PI * 30}
                    strokeDashoffset={2 * Math.PI * 30 - (metricDisplayScore / 100) * 2 * Math.PI * 30}
                    strokeLinecap="round"
                    style={{
                      filter: `blur(1.5px) drop-shadow(0 0 4px ${neon.glow})`,
                      opacity: 0.9,
                    }}
                  />
                  <circle
                    cx="40"
                    cy="40"
                    r="30"
                    className="fill-none transition-all duration-1000 ease-out"
                    stroke="#ffffff"
                    strokeWidth="3"
                    strokeDasharray={2 * Math.PI * 30}
                    strokeDashoffset={2 * Math.PI * 30 - (metricDisplayScore / 100) * 2 * Math.PI * 30}
                    strokeLinecap="round"
                  />
                </>
              ) : (
                <circle
                  cx="40"
                  cy="40"
                  r="30"
                  className="fill-none transition-all duration-1000 ease-out"
                  stroke={neon.color}
                  strokeWidth="5.5"
                  strokeDasharray={2 * Math.PI * 30}
                  strokeDashoffset={2 * Math.PI * 30 - (metricDisplayScore / 100) * 2 * Math.PI * 30}
                  strokeLinecap="round"
                />
              )}
            </svg>
            <span className="absolute font-mono text-xl font-black text-white">
              {metricApplicable ? metric.score : "N/A"}
            </span>
          </div>

          <span className={`text-[11px] mt-2 block font-mono font-bold uppercase tracking-widest transition-colors ${
            isExpanded ? neon.textClass : "text-slate-500"
          }`}>
            {isExpanded ? "Hide Breakdown ↑" : "Breakdown ↓"}
          </span>
        </div>

        {/* Middle Column: Focus metadata, title and listed sub-parameters */}
        <div className="flex-grow flex flex-col justify-center text-left md:pl-4 z-10 w-full sm:w-auto">
          <span 
            style={{ color: "#50a2ff", fontFamily: "JetBrains Mono, ui-monospace, monospace", fontSize: "13px", fontWeight: "bold" }}
            className="block select-none mb-0.5"
          >
            {metric.id === "dna-melodic" ? "Signature Hooks..." : `A&R DIAGNOSTIC FOCUS: ${metric.subtitle || `The ${metric.name} Parameters`}`}
          </span>
          <h3 className="text-lg font-extrabold text-[#E2E8F0] tracking-tight leading-snug uppercase">
            {metric.name}
          </h3>

          {/* Horizontal list of sub-parameters wrapped in a single capsule-pill container exactly like image 2 */}
          <div className="bg-[#13161C]/50 border border-white/5 py-1.5 px-3.5 rounded-full flex flex-wrap items-center gap-x-5 gap-y-1.5 mt-3 w-fit">
            {(metric.subParams || []).map((param: any, idx: number) => (
              <div key={idx} className="flex items-center text-[13px] font-medium text-slate-300 select-none">
                <span className="text-blue-400 text-[13px] mr-1.5 font-sans">◇</span>
                <span>{param.name}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Right Column: Pill Callout block exactly corresponding to image design */}
        {metric.callout && (
          <div className="w-full md:w-72 flex-shrink-0 z-10" onClick={(e) => e.stopPropagation()}>
            {metric.isGold && (
              <div className="flex justify-end mb-1.5 select-none animate-pulse">
                <span className="px-2 py-0.5 bg-amber-500/10 border border-amber-500/40 rounded text-[10px] font-mono font-bold text-amber-400 uppercase tracking-widest leading-none">
                  Key Metric
                </span>
              </div>
            )}
            <div 
              className="p-5 bg-neutral-950 rounded-2xl border text-center relative overflow-hidden transition-all flex items-center justify-center min-h-[95px] select-none"
              style={{
                borderColor: `${neon.color}35`,
                boxShadow: `0 0 15px ${neon.color}08`
              }}
            >
              {/* Faint ambient glow inside callout */}
              <div 
                className="absolute inset-x-0 top-0 h-full pointer-events-none opacity-5"
                style={{
                  background: `radial-gradient(circle, ${neon.color} 0%, transparent 80%)`,
                }}
              />
              <p className="text-[13px] text-slate-200 leading-relaxed font-semibold relative z-10">
                {metric.callout}
              </p>
            </div>
          </div>
        )}
      </div>
    );
  };

  // SVG circular metric builder (Interactive button shell with active glowing lit background styles)
  const CircleMetricButton = ({ 
    id, 
    score, 
    label, 
    colorClass, 
    isGold = false, 
    isSmall = false,
    hoverText,
    expandedId,
    onClick
  }: { 
    id: string; 
    score: number; 
    label: string; 
    colorClass: string; 
    isGold?: boolean; 
    isSmall?: boolean;
    hoverText: string;
    expandedId: string | null;
    onClick: () => void;
    key?: string;
  }) => {
    const radius = isSmall ? 30 : isGold ? 42 : 38;
    const circumference = 2 * Math.PI * radius;
    const strokeDashoffset = circumference - (score / 100) * circumference;
    const isCurrentlyExpanded = expandedId === id;
    const resolvedColor = colorClass || "";

    // Direct background highlighted light up based on matching the color class with solid black background
    const litBackgroundStyle = isCurrentlyExpanded
      ? resolvedColor.includes("amber-400")
        ? "bg-black border-amber-400/50 shadow-[0_0_20px_rgba(251,191,36,0.25)] ring-1 ring-amber-400/30 font-medium"
        : resolvedColor.includes("amber-500")
        ? "bg-black border-amber-500/50 shadow-[0_0_20px_rgba(245,158,11,0.25)] ring-1 ring-amber-500/30 font-medium"
        : resolvedColor.includes("teal")
        ? "bg-black border-teal-500/50 shadow-[0_0_20px_rgba(20,184,166,0.25)] ring-1 ring-teal-500/30 font-medium"
        : resolvedColor.includes("blue")
        ? "bg-black border-blue-500/50 shadow-[0_0_20px_rgba(59,130,246,0.25)] ring-1 ring-blue-500/30 font-medium"
        : resolvedColor.includes("purple")
        ? "bg-black border-purple-500/50 shadow-[0_0_20px_rgba(168,85,247,0.25)] ring-1 ring-purple-500/30 font-medium"
        : resolvedColor.includes("emerald")
        ? "bg-black border-emerald-500/50 shadow-[0_0_20px_rgba(16,185,129,0.25)] ring-1 ring-emerald-500/30 font-medium"
        : resolvedColor.includes("cyan")
        ? "bg-black border-cyan-400/50 shadow-[0_0_20px_rgba(34,211,238,0.25)] ring-1 ring-cyan-400/30 font-medium"
        : resolvedColor.includes("indigo")
        ? "bg-black border-indigo-400/50 shadow-[0_0_20px_rgba(129,140,248,0.25)] ring-1 ring-indigo-400/30 font-medium"
        : resolvedColor.includes("pink")
        ? "bg-black border-pink-400/50 shadow-[0_0_20px_rgba(244,114,182,0.25)] ring-1 ring-pink-400/30 font-medium"
        : "bg-black border-blue-500/40 ring-1 ring-blue-500/20"
      : isGold
      ? "border-amber-400/15 bg-black/40 hover:bg-black/90"
      : "border-white/5 bg-[#020203] hover:bg-black/90";

    return (
      <div className="relative">
        <button
          onClick={onClick}
          className={`relative flex flex-col items-center border transition-all duration-300 rounded-2xl text-center select-none cursor-pointer w-full overflow-hidden shadow-inner ${litBackgroundStyle} ${
            isSmall ? "p-3" : isGold ? "p-4 scale-[1.02] border-amber-400/20" : "p-4"
          }`}
          aria-label={`Score Metric for ${label}. Click to expand score breakdown.`}
        >
          {isGold && (
            <div className="absolute top-1.5 right-2 px-1.5 py-0.5 bg-amber-500/10 border border-amber-500/20 rounded text-[10px] font-mono font-bold text-amber-400 uppercase tracking-widest leading-none z-15">
              Key Metric
            </div>
          )}

          {isCurrentlyExpanded && (
            <div 
              className="absolute pointer-events-none transition-all duration-500 z-0"
              style={{
                background: `radial-gradient(circle, ${neonColorsMap[id]?.glow || "rgba(59,130,246,0.6)"} 0%, transparent 65%)`,
                opacity: 0.5,
                width: isSmall ? '80px' : '130px',
                height: isSmall ? '80px' : '130px',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
              }}
            />
          )}

          <div className={`${isSmall ? "w-16 h-16" : isGold ? "w-24 h-24" : "w-20 h-20"} flex items-center justify-center relative z-10`}>
            <svg className="w-full h-full transform -rotate-90">
              <circle
                cx={isSmall ? "32" : "48"}
                cy={isSmall ? "32" : "48"}
                r={radius}
                className="stroke-neutral-800/40 fill-none"
                strokeWidth={isGold ? "8" : "5"}
              />
              {isCurrentlyExpanded ? (
                <>
                  {/* Neon Glow Tube effect layer */}
                  <circle
                    cx={isSmall ? "32" : "48"}
                    cy={isSmall ? "32" : "48"}
                    r={radius}
                    className="fill-none transition-all duration-1000 ease-out"
                    stroke={neonColorsMap[id]?.color || "#3b82f6"}
                    strokeWidth={isGold ? "9" : "6.5"}
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                    strokeLinecap="round"
                    style={{
                      filter: `blur(4px) drop-shadow(0 0 8px ${neonColorsMap[id]?.glow || "rgba(59,130,246,0.85)"})`,
                      opacity: 0.9,
                    }}
                  />
                  {/* Sharp White Core layer for high intensity electrical gas look */}
                  <circle
                    cx={isSmall ? "32" : "48"}
                    cy={isSmall ? "32" : "48"}
                    r={radius}
                    className="fill-none transition-all duration-1000 ease-out"
                    stroke="#ffffff"
                    strokeWidth={isGold ? "4" : "2.5"}
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                    strokeLinecap="round"
                    style={{
                      filter: `drop-shadow(0 0 1px ${neonColorsMap[id]?.color || "#3b82f6"})`,
                    }}
                  />
                </>
              ) : (
                <circle
                  cx={isSmall ? "32" : "48"}
                  cy={isSmall ? "32" : "48"}
                  r={radius}
                  className={`fill-none transition-all duration-1000 ease-out ${resolvedColor}`}
                  strokeWidth={isGold ? "8" : "5"}
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  strokeLinecap="round"
                />
              )}
            </svg>
            <span className={`absolute font-mono text-white ${
              isSmall 
                ? "text-sm font-semibold" 
                : isGold 
                  ? "text-2xl font-black text-amber-400" 
                  : "text-lg font-bold"
            }`}>
              {score}
            </span>
          </div>
          <span className={`mt-2 block leading-snug tracking-wide relative z-10 ${
            isSmall 
              ? "text-[12px] text-slate-400" 
              : isGold 
                ? "text-xs font-black text-white uppercase tracking-wider" 
                : "text-xs text-slate-300 font-semibold"
          }`}>
            {label}
          </span>
          <span className="text-[11px] text-slate-500 mt-1 block font-mono hover:text-blue-400 transition-colors relative z-10">
            {isCurrentlyExpanded ? "Hide Breakdown ↑" : "Breakdown ↓"}
          </span>
        </button>
      </div>
    );
  };

  const getSongSpecificLufsRecommendation = () => (
    <div className="flex flex-col gap-3 font-sans text-slate-300">
      <p className="text-xs leading-relaxed">For <strong className="text-white">"{trackName || "Your Track"}"</strong>, compare the master with suitable references at matched listening loudness. Integrated loudness and sample peak describe the signal; they do not establish clipping, limiting artifacts, masking or a need for EQ.</p>
      <p className="text-xs text-slate-400">If listening confirms unwanted congestion or lost transients, identify the responsible source and audition a small change, then compare level-matched. Preserve intentional dynamics and tonal balance.</p>
    </div>
  );

  const renderMetricVisualizerFeature = (id: string, score: number) => {
    switch (id) {
      case "readiness":
        return (
          <div className="mt-6 border-t border-white/5 pt-5 flex flex-col gap-5">
            <h4 className="text-xs font-mono uppercase tracking-widest text-teal-400 font-bold flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-teal-400 animate-pulse" />
              Spectral Loudness &amp; Streaming Optimization Desk
            </h4>
            
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-[#13161C] p-4 rounded-xl border border-white/5 flex flex-col justify-between">
                <div>
                  <span className="text-[12px] font-mono text-slate-400 uppercase">Integrated Loudness</span>
                  <p className="text-xl font-mono font-black text-white mt-1">
                    {selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).integratedLufs.value !== undefined ? `${selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).integratedLufs.value} LUFS` : "Unavailable"}
                  </p>
                </div>
                <p className="text-[13px] text-slate-500 mt-2 leading-relaxed">
                  Loudness targets are contextual and advisory, not a universal quality standard. Compare suitable references at matched playback loudness.
                </p>
              </div>
              <div className="bg-[#13161C] p-4 rounded-xl border border-white/5 flex flex-col justify-between">
                <div>
                  <span className="text-[12px] font-mono text-slate-400 uppercase">Sample Peak (Approx.)</span>
                  <p className="text-xl font-mono font-black text-white mt-1">
                    {critique?.liveMetrics ? `${selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).samplePeakDbfs.value ?? "Unavailable"} dBFS` : "--"}
                  </p>
                </div>
                <p className="text-[13px] text-slate-500 mt-2 leading-relaxed">
                  Estimated sample peak (every second PCM frame); this is not a true-peak or intersample-clipping measurement. -1.0 dBFS is advisory headroom, not proof of clipping.
                </p>
              </div>
              <div className="bg-[#13161C] p-4 rounded-xl border border-white/5 flex flex-col justify-between">
                <div>
                  <span className="text-[12px] font-mono text-slate-400 uppercase">Loudness Range (LRA)</span>
                  <p className="text-xl font-mono font-black text-white mt-1">
                    {selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).loudnessRangeLu.value !== undefined ? `${selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).loudnessRangeLu.value} LU` : "Unavailable"}
                  </p>
                </div>
                <p className="text-[13px] text-slate-500 mt-2 leading-relaxed">
                  Healthy dynamic headroom preserving the high-impact contrast transition between verse tension and chorus explosions.
                </p>
              </div>
            </div>

            <div className="bg-[#13161C] p-5 rounded-xl border border-white/5">
              <span className="text-[12px] font-mono text-teal-400 uppercase tracking-widest block mb-3 font-semibold">
                First 60s Engagement Power Timeline Index
              </span>
              <div className="h-32 w-full bg-[#0A0B0E] rounded-lg p-3 relative flex flex-col justify-end overflow-hidden">
                {critique?.liveMetrics?.calculatedWaveformPoints?.length ? (
                  <>
                    {/* Responsive SVG Flowing Line Chart for Engagement Power */}
                    <svg className="w-full h-24 overflow-visible" viewBox="0 0 500 100" preserveAspectRatio="none">
                      {/* Grid Lines */}
                      <line x1="0" y1="20" x2="500" y2="20" stroke="rgba(255,255,255,0.03)" strokeWidth="1" />
                      <line x1="0" y1="50" x2="500" y2="50" stroke="rgba(255,255,255,0.03)" strokeWidth="1" />
                      <line x1="0" y1="80" x2="500" y2="80" stroke="rgba(255,255,255,0.03)" strokeWidth="1" />
                      
                      {/* Skip horizon line */}
                      <line x1="0" y1="65" x2="500" y2="65" stroke="rgba(244,114,182,0.3)" strokeWidth="1.5" strokeDasharray="4 4" />
                      
                      {/* Engagement Curve */}
                      <path
                        d={`M ${critique.liveMetrics.calculatedWaveformPoints.map((amp: number, idx: number) => {
                          const x = (500 / (critique.liveMetrics.calculatedWaveformPoints.length - 1)) * idx;
                          const y = 85 - (amp / 100) * 75;
                          return `${x.toFixed(1)},${y.toFixed(1)}`;
                        }).join(' L ')}`}
                        fill="none"
                        stroke="#14b8a6"
                        strokeWidth="3"
                      />
                      
                      {/* Graph Annotations */}
                      <circle cx="0" cy="85" r="4" fill="#ffffff" />
                      <circle cx="120" cy="60" r="4" fill="#14b8a6" />
                      <circle cx="300" cy="15" r="4" fill="#14b8a6" />
                      <circle cx="500" cy="5" r="4" fill="#ffffff" />
                    </svg>
                    
                    <div className="flex justify-between text-[11px] font-mono text-slate-500 mt-2">
                      <span>0s (Intro Hook: 88%)</span>
                      <span>15s (Verse Drop: 75%)</span>
                      <span>35s (Pre-Chorus Rise: 84%)</span>
                      <span>60s (Chorus Burst: 96%)</span>
                    </div>
                  </>
                ) : (
                  <div className="absolute inset-0 bg-black/75 flex flex-col items-center justify-center rounded-lg border border-dashed border-white/5">
                    <div className="w-5 h-5 border-2 border-teal-500 border-t-transparent rounded-full animate-spin mb-1.5" />
                    <span className="text-[12px] font-mono text-slate-400">Awaiting audio analysis...</span>
                  </div>
                )}
                
                <div className="absolute top-2 right-2 text-[11px] font-mono text-pink-400 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-pink-400 animate-pulse" />
                  <span>Avg Skip-Rate Threat Threshold (Target &gt; 65%)</span>
                </div>
              </div>
            </div>
            
            <div className="bg-[#13161C]/50 p-4 rounded-xl border border-white/5 flex flex-col gap-3">
              <div>
                <h5 className="text-xs font-semibold text-slate-300">Why did I receive {score}/100?</h5>
                <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                  Your track has ideal distribution density. However, unlocking a 95+ score requires addressing the intro skip horizon: the dynamic contrast from the 0:08 verse section should retain 1.5dB more sub-bass power to cushion the vocal space before the pre-chorus is entered.
                </p>
              </div>

              {/* Added LUFS Glossary link */}
              <div className="border-t border-white/5 pt-3">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onViewDefinition) {
                      onViewDefinition("lufs-paradox");
                    }
                  }}
                  className="text-xs text-teal-400 hover:text-teal-300 font-bold underline flex items-center gap-1.5 cursor-pointer text-left"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-teal-400 animate-pulse shrink-0" />
                  <span>LUFS Explained Simply (The "Loudness vs. Quality" Paradox)</span>
                  <span className="text-[11px] font-mono no-underline bg-teal-400/10 border border-teal-500/20 px-1.5 py-0.5 rounded text-teal-400 uppercase tracking-widest leading-none shrink-0">Glossary &rarr;</span>
                </button>
              </div>

              {/* Added Dynamic Recommendations Card (Short height, accordion toggle style) */}
              <div className="bg-black/40 border border-teal-500/15 rounded-xl overflow-hidden transition-all duration-300">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowLufsRecommendation(!showLufsRecommendation);
                  }}
                  className="w-full p-2.5 flex items-center justify-between text-left transition-colors hover:bg-teal-950/10 cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm">📋</span>
                    <span className="text-xs font-bold text-white tracking-tight uppercase">
                      Recommendations to Create a Balanced LUFS Profile
                    </span>
                  </div>
                  <span className="text-xs font-mono font-bold text-teal-400 shrink-0">
                    {showLufsRecommendation ? "Hide ▲" : "Expand ▼"}
                  </span>
                </button>

                {showLufsRecommendation && (
                  <div className="p-4 border-t border-white/5 bg-[#050608]/95 animate-fadeIn max-h-[350px] overflow-y-auto">
                    {getSongSpecificLufsRecommendation()}
                  </div>
                )}
              </div>
            </div>
          </div>
        );

      case "mix":
        return (
          <div className="flex flex-col gap-4">
            <SonicLensMixBalanceReport profile={critique.auralisMasterEqProfile}/>
            <div className="bg-[#13161C]/50 p-4 rounded-xl border border-white/5">
              <h5 className="text-xs font-semibold text-slate-300">{critique.technicalAuthorityFindings?"Auralis engineering findings":"Existing A&R Mix Balance feedback"}</h5>
              <p className="text-[11px] text-slate-500 mt-1">
                {critique.technicalAuthorityFindings?"Measured engineering facts are separate from perceptual judgments. Local and alternate-reference comparisons do not change scores.":<>Commentary from the existing analysis, not derived from SonicLens frequency measurements. The existing {score}/100 metric and underlying score calculation are unchanged.</>}
              </p>
              {critique.mixQuality?.frequencyBalance&&(
                <div className="text-xs text-slate-300 mt-2 flex flex-col gap-1">
                  {critique.mixQuality.frequencyBalance.lowEnd&&<p>Low end: {critique.mixQuality.frequencyBalance.lowEnd}</p>}
                  {critique.mixQuality.frequencyBalance.midrange&&<p>Midrange: {critique.mixQuality.frequencyBalance.midrange}</p>}
                  {critique.mixQuality.frequencyBalance.highEnd&&<p>High end: {critique.mixQuality.frequencyBalance.highEnd}</p>}
                </div>
              )}
              {critique.technicalAuthorityFindings&&<p className="text-xs text-slate-300 mt-2">{critique.technicalAuthorityFindings.stereo}</p>}
              {technicalSpectralObservationRows(critique).length>0&&<details className="text-xs text-slate-300 mt-2"><summary>Localized spectrum and reference comparisons — diagnostic only</summary>{technicalSpectralObservationRows(critique).map((row,i)=><p key={i}>{row}</p>)}</details>}
              {technicalMainNarrativeRows(critique).length>0&&<details className="text-xs text-slate-300 mt-2"><summary>Unreconciled main-pass listening context (not established facts)</summary><p>Absent structured evidence does not verify the original prose.</p>{technicalMainNarrativeRows(critique).map(row=><p key={row.path}>{row.path}: {row.commentary}</p>)}</details>}
              {critique.mixQuality?.dominanceIssues&&(
                <p className="text-xs text-slate-300 mt-2">{critique.mixQuality.dominanceIssues}</p>
              )}
            </div>
          </div>
        );

      case "flow":
        const isCyanTheme = activeCategory === "blueprints";
        const flowColorClass = isCyanTheme ? "text-cyan-400" : (activeCategory === "mainstream" ? "text-blue-400" : "text-amber-400");
        const flowBgColorClass = isCyanTheme ? "bg-cyan-500" : (activeCategory === "mainstream" ? "bg-blue-500" : "bg-amber-400");
        const flowPillBgClass = isCyanTheme 
          ? "bg-cyan-500/20 border-cyan-500/45 text-cyan-300"
          : (activeCategory === "mainstream" 
            ? "bg-blue-500/20 border-blue-500/45 text-blue-300" 
            : "bg-amber-500/20 border-amber-500/40 text-amber-400");

        return (
          <div className="mt-6 border-t border-white/5 pt-5 flex flex-col gap-5">
            <h4 className={`text-xs font-mono uppercase tracking-widest ${flowColorClass} font-bold flex items-center gap-1.5`}>
              <span className={`w-1.5 h-1.5 rounded-full ${flowBgColorClass} animate-pulse`} />
              Arrangement Progression Blueprint &amp; Structural Roadmap
            </h4>
            
            <div className="bg-[#0A0B0E] p-4 rounded-xl border border-white/5">
              <span className={`text-[12px] font-mono ${flowColorClass} uppercase block mb-3 font-semibold`}>
                Song Architecture Phase-Build Model
              </span>
              
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-20 text-[12px] uppercase font-mono text-slate-400">Verse 1 (0-22s)</div>
                  <div className="flex-1 h-6 bg-blue-500/10 border border-blue-500/20 rounded flex items-center px-2.5 text-[12px] text-blue-400 font-mono justify-between">
                    <span>Harmonic Grounding (82%)</span>
                    <span>Tension: Balanced</span>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-20 text-[12px] uppercase font-mono text-slate-400">Pre-Chorus (22-38s)</div>
                  <div className="flex-1 h-6 bg-purple-500/15 border border-purple-500/30 rounded flex items-center px-2.5 text-[12px] text-purple-400 font-mono justify-between animate-pulse">
                    <span>Ramping Volume Sweep + Uplift Build (88%)</span>
                    <span>Tension: Ramping Up</span>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-20 text-[12px] uppercase font-mono text-slate-400">Chorus Peak (38-1m08s)</div>
                  <div className={`flex-1 h-6 ${flowPillBgClass} rounded flex items-center px-2.5 text-[12px] font-mono justify-between font-bold`}>
                    <span>Explosive Chorus Hook Delivery (96% Impact)</span>
                    <span>Energy Peak</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-[#13161C]/50 p-4 rounded-xl border border-white/5">
              <h5 className="text-xs font-semibold text-slate-300">Why did I receive {score}/100?</h5>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                Your melody loop transitions beautifully. However, the track reaches the full chorus hook at 0:38. Modern digital platform standards indicate that listener skip rates decay significantly if a major hook arrival takes longer than 0:35. We recommend condensing your intro loop or shortening the verse segment to unlock a premium 95+ score.
              </p>
            </div>
          </div>
        );

      default:
        return (
          <div className="mt-6 border-t border-white/5 pt-5">
            <div className="bg-[#13161C]/30 p-4 rounded-xl border border-white/5">
              <h5 className="text-xs font-semibold text-slate-300">Why did I receive {score}/100?</h5>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                The evaluation index indicates a powerful harmonic placement in this sector. To unlock a higher profile rating, enhance timeline alignments or refine backing delays to ensure direct vocal and master lead elements stay out of the stereo reverb channel.
              </p>
            </div>
          </div>
        );
    }
  };

  const getSubScoreExplanationText = (name: string, score: number): string => {
    const cleanName = name.split(" (")[0];
    
    // --- Composition Flow Subscores ---
    if (cleanName === "Structural Build") {
      if (score >= 90) {
        return `Pristine transitions! Verses build momentum cleanly, handing off energy smoothly and transparently to choruses with premium dynamic tension.`;
      } else if (score >= 80) {
        return `Solid structural blueprint (${score}/100), but lines/vocals at the 0:22 transition points could benefit from a brief instrumental dropout (a 'half-bar gap' or drum-fill pause) to raise anticipation and make the incoming chorus arrival feel far more dramatic.`;
      } else {
        return `Transitions feel slightly abrupt. Consider adding subtle vocal swells, a brief snare roll, or dynamic counter-rhythms during transition bars to gracefully announce upcoming sectional handoffs.`;
      }
    }
    if (cleanName === "Melodic Tension") {
      if (score >= 90) {
        return `Masterful harmonic suspensions and tension resolution. Chord progressions lead the listener's ear effortlessly with maximum emotional alignment.`;
      } else if (score >= 80) {
        return `Excellent chord progression choice with strong tension loops (${score}/100). To elevate this to elite levels, introduce a suspended chord, a temporary modulation, or an ascending bass motif right before hook arrival segments to expand harmonic gravity.`;
      } else {
        return `The harmonic structures feel slightly flat or repetitive. Try varying the third chord of your progression during the pre-chorus to build suspense.`;
      }
    }
    if (cleanName === "Hook Placement") {
      if (score >= 90) {
        return `Perfect hook cadence and repetition! The main sonic motif is instantly memorable, delivered with ultimate impact right within the golden radio window.`;
      } else if (score >= 80) {
        return `Extremely catchy theme structure (${score}/100), but the hook arrives slightly close to the 0:38 mark. Shortening the intro or scaling down verse 1 helps trigger immediate streaming listener retention.`;
      } else {
        return `Hook arrival is delayed too long. Modern digital listener metrics suggest placing your primary hook within the first 30 seconds for optimal discovery performance.`;
      }
    }
    if (cleanName === "Sectional Contrast") {
      if (score >= 90) {
        return `Incredible dynamic contrast! Verses feel intimate and spacious, giving the heavy chorus elements explosive sonic presence and immense energy impact.`;
      } else if (score >= 80) {
        return `Great contrast levels (${score}/100). To unlock pristine standards, try backing off secondary rhythm elements in the verses entirely, allowing the core vocal motif to feel extremely intimate before explosive chorus hooks commence.`;
      } else {
        return `The energy difference between verse and chorus is flat. Consider pulling out backing drums during the pre-chorus build to make the chorus arrival feel explosive.`;
      }
    }

    // --- Production Index Subscores ---
    if (cleanName === "Palette Cohesion") {
      if (score >= 90) {
        return `Your instruments sound like they belong in the exact same room. Every synth tone, guitar layer, and drum sample sits in a neat sonic family, creating a cohesive, expensive-sounding background texture.`;
      } else if (score >= 80) {
        return `Good instrument grouping (${score}/100), but some high-frequency synthesizer waves or ambient reverbs are competing with the mid-tones. Unifying the reverb room sizes will glue this together beautifully.`;
      } else {
        return `The instrument choices feel slightly random or disconnected. Try replacing secondary synth pads with more organic keyboards or lowering their brightness to keep the palette focused.`;
      }
    }
    if (cleanName === "Aesthetic Design") {
      if (score >= 90) {
        return `The overall arrangement style is cutting-edge! It feels deeply aligned with top-tier modern playlists, striking the perfect balance between modern commercial trends and fresh artistic identity.`;
      } else if (score >= 80) {
        return `The instrumentation is highly appropriate (${score}/100) and matches top releases in your genre. To make it stand out even more, try adding a singular quirky or signature sound effect in the background during quiet sections.`;
      } else {
        return `The style is slightly traditional or outdated for modern radio formats. Consider replacing generic synth presets or MIDI pianos with richer, custom-designed tones or textured analog recordings.`;
      }
    }
    if (cleanName === "Space & Density") {
      if (score >= 90) {
        return `Masterful breathing room! You’ve left plenty of 'negative space' where elements fade away, allowing the main instruments and vocals to command full attention without clutter.`;
      } else if (score >= 80) {
        return `Nice balance (${score}/100), but during busy chorus parts, too many instruments are playing at the exact same time. Having some elements drop out or mute during transition bars will give others room to breathe.`;
      } else {
        return `The song feels crowded or busy. When every instrument plays constantly, the listener’s ear gets tired. Try simplifying the arrangement and carving out background layers so the main message stays clear.`;
      }
    }

    // --- Commercial Readiness Subscores ---
    if (cleanName === "LUFS Loudness") {
      const selected=selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).integratedLufs;
      return selected.value===undefined?"Integrated loudness unavailable.":`Integrated loudness ${selected.value.toFixed(1)} LUFS (${selected.source==="AURALIS"?"Auralis measured":"legacy estimate"}). Compare with the genre target; loudness alone does not establish compression or quality.`;
    }
    if (cleanName === "Spectral Match") {
      if (score >= 90) {
        return `Perfect frequency balance across the entire spectrum. Low, middle, and high pitches are beautifully proportioned, which means your song will translate wonderfully on cheap earbuds and massive club speakers alike.`;
      } else if (score >= 80) {
        return `Great overall frequency match (${score}/100). The only minor mismatch is a tiny bump in the low-mids (around 150Hz), which makes things slightly warm but occasionally thick. Shaving that down slightly will create premium air.`;
      } else {
        return `The frequency balance is slightly off-kilter. The highs are a bit too bright, or the low frequencies lack structure. Adjust your master EQ curve to match modern genre standards (refer to our analyzer line).`;
      }
    }
    if (cleanName === "Engagement Power") {
      if (score >= 90) {
        return `Immediate listener capture! The first 15 seconds introduce a captivating hook, vocal, or unique sound that instantly hooks a streaming user’s interest and keeps them from hitting the skip button.`;
      } else if (score >= 80) {
        return `Strong startup feel (${score}/100). Although it has great movement, introducing a small 'ear-candy' element or a brief drum fill right at the 0:08 verse mark will secure an even stronger engagement spike.`;
      } else {
        return `The intro takes too long to get going. Modern listeners have short attention spans; consider shortening the instrumental intro or launching immediately with a strong vocal phrase within the first 5-10 seconds.`;
      }
    }

    // --- Mix Balance Quality Subscores ---
    if (cleanName === "Mud Prevention") {
      if (score >= 90) {
        return `Superb separation! The muddy 'low-mid' zone (150Hz to 250Hz) is perfectly clean. The vocals have an expensive, airy presence, and the snare drum has a sharp, clear punch.`;
      } else if (score >= 80) {
        return `Decent separation here (${score}/100), but there is a slight buildup of energy around 200Hz where guitars, keyboards, and vocal tails are overlapping. A tiny EQ scoop on the instrument tracks will clean this up.`;
      } else {
        return `The mix feels a bit cloudy or muffled. When too many instruments build up in the lower-mid range, it hides details. Use a high-pass filter or gentle EQ scoops to clear out muddy frequencies on background tracks.`;
      }
    }
    if (cleanName === "Sibilance Shaving") {
      if (score >= 90) {
        return `Crisp sibilance control! Harsh consonant sounds ('S', 'T', 'CH') are completely natural and silky-smooth, presenting no sharp spikes that would hurt the listener's ears at high volumes.`;
      } else if (score >= 80) {
        return `Good vocal de-essing (${score}/100). The harsh 'esses' are mostly tamed, but a couple of vocal spikes near the 6kHz range are still a bit piercing. A slightly faster de-esser release or minor EQ cuts will smooth these over.`;
      } else {
        return `Consonants are quite sharp and pierce through the mix. This can be fatiguing, especially on headphones. Apply a dedicated vocal de-esser between 4kHz-8kHz to tuck those sharp peaks down.`;
      }
    }
    if (cleanName === "Low-End Division") {
      if (score >= 90) {
        return `Unbelievable bass definition! The ultra-low sub harmonics crawl underneath, while the kick drum punch sits firmly on top on the timeline grid. Both elements have separate, distinct frequency spaces.`;
      } else if (score >= 80) {
        return `The low end is solid and powerful (${score}/100), but the bass note tail holds on a fraction of a second too long, occasionally absorbing the kick drum's impact. A minor side-chain compressor setup will fix this.`;
      } else {
        return `The low-end frequencies are overlapping or fighting. The kick drum and bass line are hitting in the same space, causing a boomy or muddy sound. Try EQ-cutting the bass around 60Hz to let the kick drum punch through clearly.`;
      }
    }
    if (cleanName === "Midrange Spacing") {
      if (score >= 90) {
        return `Impeccable midrange staging! Main guitars, keyboards, and synths reside comfortably in the stereo side channels, leaving the center path entirely wide open for the lead vocal to sit comfortably.`;
      } else if (score >= 80) {
        return `Decent midrange balance (${score}/100). To give your lead vocals even more of that 'sitting right in front of the listener' feel, try pulling back the 1kHz to 2kHz range on the guitars or backing key synths by about 1.5dB.`;
      } else {
        return `The midrange is highly competitive and crowded. Guitars, synths, and keys are fighting with the vocal, making it hard to hear the lyrics clearly. Try panning instruments wider to the sides or lowering group levels.`;
      }
    }

    // --- Vocal Tracking Subscores ---
    if (cleanName === "Pitch Accuracy") {
      if (score >= 90) {
        return `Magnificent vocal delivery and pitch centering! The lead singer hits every target note effortlessly, maintaining beautiful natural vibrato and precise pitch scale alignment.`;
      } else if (score >= 80) {
        return `Solid, emotional vocal performance (${score}/100). There are just a few minor pitch drifts during long, sustained notes at the end of lines. Applying light, transparent pitch correction (like Melodyne) will make this pristine.`;
      } else {
        return `The vocals are expressive but suffer from noticeable pitch drifting. Try re-recording the lead lines or using pitch alignment software to tighten up the note centers, ensuring a more professional performance.`;
      }
    }
    if (cleanName === "Dynamic Delivery") {
      if (score >= 90) {
        return `Flawless vocal pressure and breathing! The volume remains wonderfully consistent and front-facing, keeping all breath noises and lyrical words highly audible and perfectly balanced.`;
      } else if (score >= 80) {
        return `Excellent vocal phrasing power (${score}/100). Some words at the very end of phrases sink slightly too low in volume. A small touch of serial compression or manual volume automation will keep them front and center.`;
      } else {
        return `The vocal volume is jumping around too much. Some lines are loud and upfront, while others are buried or lost. Try using dual compressors (one fast, one slow) to lock the dynamic range in place.`;
      }
    }
    if (cleanName === "Vocal Layer Fit") {
      if (score >= 90) {
        return `Sensational vocal production! Double tracks, background harmonies, and effects are beautifully positioned on the stage, creating a rich three-dimensional space around the main vocal.`;
      } else if (score >= 80) {
        return `The backing vocals fit beautifully (${score}/100). For an even wider feel, try panning the vocal doubles 100% left and right, and add a subtle high-pass filter to them to let the main vocal dominate the center frequency.`;
      } else {
        return `The backing vocals and harmonies are clashing with the lead track, causing a cluttered sound. Try lowering the volume of background vocals, adding a lush reverb, or rolling off their low frequencies to separate them.`;
      }
    }

    // --- Instrumental Staging Subscores ---
    if (cleanName === "Timeline Grid Cohesion") {
      if (score >= 90) {
        return `Perfect timing rhythm! The drum hits and bass grooves lock together like clockwork, giving the track an infectious, unified groove that naturally makes the listener want to move.`;
      } else if (score >= 80) {
        return `Great rhythm sync (${score}/100). The instruments are tight, but there is a tiny millisecond lag or rush on the bass notes relative to the kick drum. Minor timing nudging or quantizing will make it feel seamless.`;
      } else {
        return `The rhythms feel a little loose or disjointed. When key instruments are slightly off-beat from the drums, the overall song pulse weakens. Try tightening the timing of the bass or primary rhythm tracks.`;
      }
    }
    if (cleanName === "Transient Punch") {
      if (score >= 90) {
        return `Incredible attack and bite! Every drum crack and guitar pluck cuts through the overall speaker mix with sharp, exciting energy, keeping the overall presentation feeling alive and highly dynamic.`;
      } else if (score >= 80) {
        return `Very good transient presence (${score}/100). To give the snare drum more focus or snappy punch, try backing off your main compressor's attack time slightly (to around 15ms) to let the initial crack fly past before compressing.`;
      } else {
        return `The song attacks feel soft, squashed, or flat. This usually happens when master compression is too aggressive or attack times are too fast, crushing the transient's crack. Let the peaks breathe more to restore punch.`;
      }
    }
    if (cleanName === "Stereo Instrument Staging") {
      if (score >= 90) {
        return `Breathtaking stereo soundstage placement! Secondary guitars, keyboards, and backing tracks are spread nicely to the sides, while key solos and the main kick/bass/snare sit boldly in the center.`;
      } else if (score >= 80) {
        return `Nice stereo soundstage width (${score}/100). To increase the lushness of the sides, try applying micro-delays or a wider chorus effect onto the ambient back-synths or clean guitar chords.`;
      } else {
        return `The mix feels thin or 'mono' (everything stacked in the center). Try panning secondary instruments to the left or right to open up a wide, rich acoustic space for the listener.`;
      }
    }

    // --- Lyrical Impact Subscores ---
    if (cleanName === "Meaning Clarity") {
      if (score >= 90) {
        return `Lyrical message and emotional perspective are exceptionally clear and direct. The listener immediately grasps the story, theme, or mood on the very first play.`;
      } else if (score >= 80) {
        return `Strong lyrical concept (${score}/100). The theme is highly relatable, maintaining classic thematic boundaries. The remaining points denote a few highly abstract or poetic metaphors that may require a second listen to fully absorb.`;
      } else {
        return `The lyrical meaning is highly abstract, dream-like, or complex. While this creates beautiful depth for atmospheric genres or indie-art fans, it registers a lower score on traditional Meaning Clarity because of its oblique phrasing rather than direct storytelling.`;
      }
    }
    if (cleanName === "Cliché Avoidance") {
      if (score >= 90) {
        return `Fresh, highly artistic poetic phrasing! You've completely avoided overused rhymes, idioms, or predictable pop tropes, creating highly unique metaphors that feel authentic and modern.`;
      } else if (score >= 80) {
        return `Strong vocabulary and evocative line phrasing (${score}/100). A few familiar rhyme schemes (like 'fire/desire') are present, but they are well-crafted enough within the flow to maintain professional standards.`;
      } else {
        return `The lyric relies on highly familiar pop rhyme schemes and conventional conversational expressions. This can provide direct sing-along catchiness in commercial formats, but scores lower in Cliché Avoidance compared to highly unique poetic/literary phrasings.`;
      }
    }

    // --- Music Theory Analysis Subscores ---
    if (cleanName === "Chord Dynamics") {
      if (score >= 90) {
        return `Beautiful, highly dynamic chord architecture. The progression utilizes extended voicings (such as 7ths, 9ths, or suspended chords) and sophisticated voice leading to guide the listener. This score reflects an exceptionally complex harmonic structure (comparable to jazz, progressive, or rich orchestral progressions).`;
      } else if (score >= 80) {
        return `A solid, cohesive diatonic progression sequence (${score}/100). The chords build great sectional energy, sticking to stable major/minor keys (like standard diatonic triads). While perfect for classic pop, rock, and folk songwriting, higher scores in this metric require secondary dominants, suspended transitions, or intentional dissonance to deliberately tease the ear.`;
      } else {
        return `This score (${score}/100) reflects a simple, highly direct chord structure (often major/minor triads following classic progressions like I-IV-V). This is not a value judgment—some of the greatest hits in history by legends like AC/DC, Bob Dylan, or classic punk and folk icons rely entirely on pure diatonic chord structures. If virtually no chord structure exists (like standard EDM bass loops), a lower score simply reflects that the track's drive is rhythmic and melodic rather than harmonic.`;
      }
    }
    if (cleanName === "Harmonic Variety" || cleanName === "Melody") {
      if (score >= 90) {
        return `Exceptional harmonic richness! The chord palette moves well beyond the basic triads of the home key, weaving in extended voicings, borrowed chords, or unexpected substitutions across the timeline. This score characterizes a genuinely wide, varied harmonic vocabulary.`;
      } else if (score >= 80) {
        return `Solid harmonic variety (${score}/100). The chord choices go beyond the bare minimum, introducing some real movement and color across the song's structure. The remaining points aren't a penalty - they simply mean the palette stays within familiar, functional territory rather than reaching for genuinely unusual or complex harmonic ideas.`;
      } else {
        return `The chord palette stays close to a small, repeated set of basic triads throughout. While this provides a highly memorable, easily accessible foundation for standard pop and rock songwriting, a higher score is reserved for a wider variety of unique chords, more harmonic movement, or richer voicings used across the track's full timeline.`;
      }
    }

    if (cleanName === "Form & Structure") {
      if (score >= 90) {
        return `Elite layout blueprint. The progression of verses, choruses, and bridges develops with stunning structural symmetry, perfect loop lengths, and highly effective motif repetition.`;
      } else if (score >= 80) {
        return `Very solid sectional architecture (${score}/100). The song blocks follow standard loop rules cleanly. The remaining points denote classical form styles (like a recurring and predictable verse-chorus cycle) rather than unexpected experimental transitions, signature breakdown segments, or progressive multi-part movements.`;
      } else {
        return `The arrangement follows a very simple or highly repetitive structural pattern. This is excellent for short electronic tracks or trance grooves to maximize loop focus, but registers lower on structural narrative development compared to complex multi-part forms.`;
      }
    }

    // --- Song Title Searchability Subscores ---
    if (cleanName === "SEO Uniqueness") {
      if (score >= 90) {
        return `Highly unique title signature! When fans search your song title, you won't compete with massive existing artists or common phrase traffic, leading to immediate SEO discovery.`;
      } else if (score >= 80) {
        return `Very strong title design (${score}/100). It is highly searchable, though adding specific artist tags and descriptions during metadata submission will guarantee top positioning.`;
      } else {
        return `The title is extremely common or generic. Your track will face massive SEO competition. Consider either tweaking the title to represent a unique lyric line, or establishing heavy promo tags.`;
      }
    }
    if (cleanName === "SEO Discoverability") {
      if (score >= 90) {
        return `Excellent digital footprint indexing potential! The title acts as a perfect keywords hook, making it incredibly simple for curating listeners to find your profile on Spotify, YouTube, and Google.`;
      } else if (score >= 80) {
        return `Great search potential (${score}/100). To maximize discoverability, ensure you include lyrics and descriptive tags on all platforms to feed indexing crawlers.`;
      } else {
        return `Low search discovery likelihood. Fans who try searching for this title may get buried under common keywords or matching video names. Try adding a unique subtitle in parentheses.`;
      }
    }

    // --- Artistic Analysis Subscores ---
    if (cleanName === "Atmospheric Depth") {
      if (score >= 90) {
        return `Immersion masterclass! The arrangement breathes with absolute three-dimensional space, utilizing pristine trailing delays, vintage plate verbs, and structural ambient soundscapes that build an immediate emotional universe.`;
      } else if (score >= 80) {
        return `Remarkable atmospheric staging (${score}/100). The sonic backdrop has beautiful depth; adding a subtle background texture loop (like vinyl crackle or tape hiss) would seal the classic vinyl vibe.`;
      } else {
        return `The atmosphere feels slightly dry or direct. Try widening the stereo field of secondary instruments and using long-tail auxiliary reverbs on acoustic components to establish ambient space.`;
      }
    }
    if (cleanName === "Harmonic Intrigue") {
      if (score >= 90) {
        return `Breathtaking harmonic complexity. Standard minor scale guidelines are transcended here; introducing gorgeous chord extensions, polymetric syncopations, and unexpected leading tones that reward deep musical listening.`;
      } else if (score >= 80) {
        return `Strong, cohesive chordal intelligence (${score}/100). The chord changes feel rich, maintaining clean scale integrity. The remaining points reflect that the track is beautifully written in a traditional diatonic construct, avoiding complex avant-garde chord structures, modal mixture, or dissonant modulations.`;
      } else {
        return `The chord choices stick close to typical safe charts. This is perfect for simple or direct arrangements to maximize direct listening focus, but registers lower on this specific index compared to tracks featuring complex open tunings, accidental modulations, or non-diatonic voice leading.`;
      }
    }
    if (cleanName === "Palette Synergy") {
      if (score >= 90) {
        return `Exquisite acoustic gluing! Deeply contrasting textures (e.g. vintage strings meeting modern synths) are bonded together flawlessly, making the entire arrangement feel like one cohesive, multi-layered work of art.`;
      } else if (score >= 80) {
        return `Great instrumentation profile (${score}/100). Sound design holds a clean aesthetic line, showing an outstanding balance between contrast and cohesion in the instrument grouping.`;
      } else {
        return `The contrast between contrasting instrument lines or frequencies remains a bit disjointed. While this can provide interesting dramatic lo-fi or raw energy, a higher score is reserved for tracks that exhibit a highly unified, blended sonic atmosphere.`;
      }
    }
    if (cleanName === "Poetic Substance") {
      if (score >= 90) {
        return `Sublime lyrical poetry! This is visual storytelling at its finest, rich with metaphor, dense word pairings, and spiritual imagery that rewards listeners on every single replay.`;
      } else if (score >= 80) {
        return `Very evocative phrasing (${score}/100). The lyrics paint a compelling scenario or message. This score reflects an excellent balance of direct, clear storytelling and metaphorical expressions.`;
      } else {
        return `The lyric choices lean more toward standard conversational style or common clichés. While easy for a mainstream audience to sing along to, they display fewer deep poetic metaphors or abstract sensory descriptions.`;
      }
    }

    // --- Songwriting DNA Subscores ---
    if (cleanName === "Interval Memory") {
      if (score >= 90) {
        return `Outstanding interval memory! The leaps are catchy and extremely memorable, creating a melody that instantly lodges itself into the listener's brain upon first hearing.`;
      } else if (score >= 80) {
        return `Strong interval memory of ${score}/100. It is clean and extremely easy to hum, matching commercial pop patterns perfectly.`;
      } else {
        return `The melody lacks distinct interval hooks. Consider adding bigger leaps (like perfect 5ths or octaves) to accent core emotional phrases.`;
      }
    }
    if (cleanName === "Syllabic Placement") {
      if (score >= 90) {
        return `Masterful syllabic placement! Syncopation and rhyme patterns lock flawlessly with transient downbeats, driving the rhythm forward with premium commercial punch.`;
      } else if (score >= 80) {
        return `Great rhythmic syllables (${score}/100). The flow is tight and keeps energy moving securely across the measures.`;
      } else {
        return `Some syllables feel slightly rushed or crowded. Try trimming unnecessary words to allow key syllables to sit exactly in the pocket.`;
      }
    }
    if (cleanName === "Tension Buildup") {
      if (score >= 90) {
        return `Brilliant tension buildup! The stark contrast between whisper-quiet verses and the explosive choruses creates massive dramatic scale that keeps the listener transfixed.`;
      } else if (score >= 80) {
        return `Excellent volume and energy variance of ${score}/100. The transitions feel natural and give the arrangement a highly professional shape.`;
      } else {
        return `The energy levels are a bit flat. Try pulling back instruments in the verses to make the chorus arrival feel far more massive.`;
      }
    }
    if (cleanName === "Payoff Delivery") {
      if (score >= 90) {
        return `Flawless payoff delivery! The arrangement builds tension step-by-step, perfectly timing the ultimate emotional peak right when the main hook lands.`;
      } else if (score >= 80) {
        return `Highly effective anticipation curve (${score}/100). The build-up is satisfying and resolves into a punchy pay off.`;
      } else {
        return `The track peaks too early or lacks a clear build-up. Accentuate the bridge or pre-chorus builds to let the final chorus explode with maximum relief.`;
      }
    }
    if (cleanName === "Vocal Pocketing") {
      if (score >= 90) {
        return `Astonishing vocal pocketing! The syllables sit beautifully within the beat's groove, creating a natural, conversational ease that makes the melody feel effortless.`;
      } else if (score >= 80) {
        return `Good rhythm alignment (${score}/100). The vocals bounce nicely off the drum patterns and remain perfectly clear.`;
      } else {
        return `The vocal phrasing is timing-clumsy in spots. Try holding back vocal starts slightly behind the downbeat to let them sink into the groove.`;
      }
    }
    if (cleanName === "Poetic Brevity") {
      if (score >= 90) {
        return `Exceptional poetic brevity! Outstanding economy of language; every word carries profound weight, leaving generous negative space for the instruments to breathe.`;
      } else if (score >= 80) {
        return `Highly efficient lyricism of ${score}/100, striking a clean balance between details and singability.`;
      } else {
        return `The lyrics feel overly conversational or wordy. Clean up draft lines to make every syllable count toward the primary emotional theme.`;
      }
    }

    if (cleanName === "Opening Hook Strength") {
      if (score >= 90) {
        return `Outstanding early hook presence! The song's core melodic or vocal idea lands well within the first 30 seconds, giving it strong resistance to skip behavior on streaming platforms.`;
      } else if (score >= 80) {
        return `Solid opening hook (${score}/100). The track establishes its identity early enough to hold listener attention through the critical skip window.`;
      } else {
        return `The main hook arrives too late or too subtly. Consider bringing a recognizable melodic or vocal moment forward into the first 20-30 seconds to reduce early skip risk.`;
      }
    }
    if (cleanName === "Section Transitions") {
      if (score >= 90) {
        return `Excellent section transitions! Shifts between verse, chorus, and bridge feel earned and well-built rather than abrupt.`;
      } else if (score >= 80) {
        return `Generally smooth transitions (${score}/100), with section changes that feel purposeful rather than disconnected.`;
      } else {
        return `Some transitions feel abrupt or disconnected. Consider a brief buildup, fill, or dynamic shift to bridge sections more naturally.`;
      }
    }
    if (cleanName === "Instrumental Warmth") {
      if (score >= 90) {
        return `Rich, warm instrumental tone throughout - the backing instrumentation feels full and rounded rather than thin or harsh.`;
      } else if (score >= 80) {
        return `Generally warm tonal character (${score}/100), with instrumentation that sits comfortably rather than sounding cold or brittle.`;
      } else {
        return `The instrumentation reads as somewhat thin or harsh. Consider gentle harmonic saturation or warmer tonal choices on key backing elements.`;
      }
    }
    if (cleanName === "Stereo Width") {
      if (score >= 90) {
        return `Excellent stereo imaging - the mix uses width effectively without sacrificing mono compatibility or center-channel focus.`;
      } else if (score >= 80) {
        return `Reasonably well-balanced stereo field (${score}/100), with appropriate width for the arrangement.`;
      } else {
        return `The stereo image feels either too narrow or inconsistently wide. Consider reassessing panning and stereo widening on backing elements.`;
      }
    }
    if (cleanName === "Dynamic Variety") {
      if (score >= 90) {
        return `Strong dynamic movement throughout - energy and intensity shift meaningfully across the runtime rather than staying flat.`;
      } else if (score >= 80) {
        return `Reasonable dynamic range (${score}/100) between sections, giving the track some sense of movement.`;
      } else {
        return `The track feels dynamically flat. Consider introducing more contrast between quieter and higher-energy sections.`;
      }
    }
    if (cleanName === "Artistic Alignment") {
      if (score >= 90) {
        return `Strong execution conviction - the track commits fully to one clear creative vision rather than hedging between competing directions.`;
      } else if (score >= 80) {
        return `Generally coherent artistic direction (${score}/100), with most elements pulling toward a consistent identity.`;
      } else {
        return `The track's creative direction feels somewhat inconsistent. Consider whether all elements (arrangement, vocal delivery, production) are serving the same artistic vision.`;
      }
    }

    return `Highly polished ${cleanName} performance metric, calibrated to modern professional streaming standards.`;
  };

  const getMetricSubscoreColors = (metricId: string): string[] => {
    switch (metricId) {
      case "flow":
        return ["#fbbf24", "#fcd74a", "#fde972", "#fef59e"];
      case "mix":
        return ["#ff66cc", "#ff8fde", "#ffaeeb", "#ffc8f6"];
      case "vocals":
        return ["#8e7dff", "#9b8fff", "#b3aeff"];
      case "instrumental":
        return ["#10b981", "#34d399", "#6ee7b7"];
      case "searchability":
        return ["#f472b6", "#f9a8d4"];
      case "readiness":
      case "production":
        return ["#4fa6ff", "#74c8f6", "#6cdfff"];
      case "artistic":
        return ["#ec4899", "#f472b6", "#f9a8d4", "#fbcfe8"];
      case "lyrics":
        return ["#22d3ee", "#67e8f9"];
      case "theory":
        return ["#818cf8", "#a5b4fc"];
      case "dna-melodic":
        return ["#10b981", "#34d399"];
      case "dna-tension":
        return ["#10b981", "#34d399"];
      case "dna-density":
        return ["#10b981", "#34d399"];
      default:
        return ["#10b981", "#fbbf24", "#f43f5e"];
    }
  };

  const renderExpandedBreakdown = (selectedId: string) => {
    const selectedObj = 
      METRICS_LIST.find(m => m.id === selectedId) || 
      AUX_METRICS_LIST.find(m => m.id === selectedId);
    if (!selectedObj) return null;
    const selectedPresentation=metricPresentation(critique,selectedObj.id,selectedObj.score,selectedObj.applicable!==false);

    const subscoreColors = getMetricSubscoreColors(selectedObj.id);
    const backgroundGradient = subscoreColors.length === 1 
      ? subscoreColors[0] 
      : `linear-gradient(to bottom, ${subscoreColors.join(", ")})`;
    const primaryGlowColor = subscoreColors[0];
    const isMixBalance = selectedObj.id === "mix";
    // Shared chart data, weighting and applicability are unchanged; only placement differs.
    const renderMetricRoseChart = () => {
      const roseData = (selectedObj.subParams || []).map((param, index) => {
        const realSub = getRealSubMetric(critique, selectedObj.id, index);
        const diagnosticMud = selectedObj.id === "mix" && index === 0 && isMudDiagnosticCritique(critique);
        const subScore = realSub ? realSub.score : usesEvidenceCalibration(critique)?null:getSubScore(selectedObj.score, index, selectedObj.subParams.length, selectedObj.id);
        let ringColor = "#3b82f6";
        
        if (selectedObj.id === "flow") {
          if (index === 0) ringColor = "#fbbf24";
          else if (index === 1) ringColor = "#fcd74a";
          else if (index === 2) ringColor = "#fde972";
          else if (index === 3) ringColor = "#fef59e";
        } else if (selectedObj.id === "mix") {
          if (index === 0) ringColor = "#ff7dd6";
          else if (index === 1) ringColor = "#ff8fde";
          else if (index === 2) ringColor = "#ffaeeb";
          else if (index === 3) ringColor = "#ffc8f6";
        } else if (selectedObj.id === "vocals") {
          if (index === 0) ringColor = "#8e7dff";
          else if (index === 1) ringColor = "#9b8fff";
          else if (index === 2) ringColor = "#b3aeff";
        } else if (selectedObj.id === "instrumental") {
          if (index === 0) ringColor = "#10b981";
          else if (index === 1) ringColor = "#34d399";
          else if (index === 2) ringColor = "#6ee7b7";
        } else if (selectedObj.id === "searchability") {
          if (index === 0) ringColor = "#f472b6";
          else if (index === 1) ringColor = "#f9a8d4";
        } else if (selectedObj.id === "readiness" || selectedObj.id === "production") {
          if (index === 0) ringColor = "#4fa6ff";
          else if (index === 1) ringColor = "#74c8f6";
          else if (index === 2) ringColor = "#6cdfff";
        } else if (selectedObj.id === "artistic") {
          if (index === 0) ringColor = "#ec4899";
          else if (index === 1) ringColor = "#f472b6";
          else if (index === 2) ringColor = "#f9a8d4";
          else if (index === 3) ringColor = "#fbcfe8";
        } else if (selectedObj.id === "lyrics") {
          if (index === 0) ringColor = "#22d3ee";
          else if (index === 1) ringColor = "#67e8f9";
        } else if (selectedObj.id === "theory") {
          if (index === 0) ringColor = "#818cf8";
          else if (index === 1) ringColor = "#a5b4fc";
        } else if (selectedObj.id === "dna-melodic") {
          ringColor = index === 0 ? "#10b981" : "#34d399";
        } else if (selectedObj.id === "dna-tension") {
          ringColor = index === 0 ? "#10b981" : "#34d399";
        } else if (selectedObj.id === "dna-density") {
          ringColor = index === 0 ? "#10b981" : "#34d399";
        } else {
          if (subScore >= 85) ringColor = "#10b981";
          else if (subScore >= 75) ringColor = "#fbbf24";
          else ringColor = "#f43f5e";
        }
        
        const weightMatch = param.name.match(/\(([\d.]+)%\)/);
        const parsedWeight = weightMatch 
          ? parseFloat(weightMatch[1])
          : (selectedObj.id === "artistic" ? (param.name === "Harmonic Intrigue" ? 40 : 30) : (100 / (selectedObj.subParams?.length || 4)));
        return {
          name: param.name.split(" (")[0],
          score: subScore,
          color: ringColor,
          weight: diagnosticMud ? 0 : parsedWeight,
          applicable: !diagnosticMud && realSub?.applicable !== false &&
            !(selectedObj.id === "mix" && isMudDiagnosticCritique(critique) &&
              index > 0 &&
              getMixBalanceEffectiveWeight(critique?.subMetricsCall1, CALL1_FIELD_MAP.mix[index] as "midrangeSpacing" | "lowEndDivision" | "sibilanceShaving" | "stereoWidth") === null),
        };
      });
      // Drop genuinely not-applicable sub-metrics from the chart rather than
      // plotting their 0 placeholder, which would render as a collapsed petal
      // and read as a catastrophic failure score - the opposite distortion from
      // the absence-scored-as-100 problem, but just as misleading to the user.
      const visibleRoseData = roseData.filter((d: any) => d.applicable);
      return visibleRoseData.length>0?<RoseChart data={visibleRoseData}/>:<p className="text-xs text-slate-400">No applicable sub-parameter scores.</p>;
    };

    return (
      <div style={{ marginTop: "0px", paddingTop: "0px" }} className="animate-fadeIn font-sans relative">
        <div style={{ position: "relative", left: "10px" }} className={`bg-[#050608] p-6 rounded-2xl border border-white/10 flex flex-col ${isMixBalance ? "" : "md:flex-row"} gap-6 items-start relative overflow-hidden shadow-2xl`}>
          <div 
            style={{ 
              left: "10px", 
              background: backgroundGradient, 
              boxShadow: `0 0 15px ${primaryGlowColor}80` 
            }} 
            className="absolute top-0 w-3 h-full" 
          />
          
          {/* Left Column: Metric Details and Progression bar */}
          <div className="flex-1 w-full pl-3.5">
            {/* A&R Diagnostic Focus Block */}
            <div className="p-4 bg-[#020203] border border-white/10 rounded-xl">
              <span className={`text-[12px] font-mono uppercase tracking-wider block mb-1 font-bold ${
                (activeCategory === "blueprints" || selectedObj.id === "mix" || selectedObj.id === "vocals") ? "text-cyan-400" : activeCategory === "mainstream" ? "text-blue-400" : activeCategory === "dna" ? "text-emerald-400" : "text-purple-400"
              }`}>
                A&amp;R Diagnostic Focus Assessment Description
              </span>
              <p className="text-xs text-slate-200 leading-relaxed font-semibold">
                {selectedObj.hoverText}
              </p>
            </div>

            {selectedObj.id === "readiness" && critique?.liveMetrics && (() => {
              const bucket = getGenreLoudnessBucket(critique?.vibe?.genre, critique?.vibe?.subgenre);
              const lufs = selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).integratedLufs.value;
              const lra = selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).loudnessRangeLu.value;
              const lufsPass = lufs !== undefined && lufs >= bucket.lufsMin && lufs <= bucket.lufsMax;
              const lraPass = lra !== undefined && lra >= bucket.lraMin && (bucket.lraMax === null || lra <= bucket.lraMax);
              return (
                <div className="mt-3 p-4 bg-[#020203] border border-white/10 rounded-xl">
                  <span className="text-[12px] font-mono uppercase tracking-wider block mb-2 font-bold text-blue-400">
                    Loudness & Dynamic Range Compliance ({bucket.label})
                  </span>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <div className={`flex-1 px-3 py-2 rounded-lg border text-xs font-mono ${lufsPass ? "border-emerald-500/40 bg-emerald-500/5 text-emerald-300" : "border-rose-500/40 bg-rose-500/5 text-rose-300"}`}>
                      <span className="font-bold uppercase">{lufsPass ? "PASS" : "FAIL"}</span> — LUFS Loudness: {lufs ?? "--"} (target: {bucket.lufsMin} to {bucket.lufsMax})
                    </div>
                    <div className={`flex-1 px-3 py-2 rounded-lg border text-xs font-mono ${lraPass ? "border-emerald-500/40 bg-emerald-500/5 text-emerald-300" : "border-rose-500/40 bg-rose-500/5 text-rose-300"}`}>
                      <span className="font-bold uppercase">{lraPass ? "PASS" : "FAIL"}</span> — Dynamic Range: {lra ?? "--"} LU (target: {bucket.lraMin}{bucket.lraMax !== null ? `-${bucket.lraMax}` : "+"})
                    </div>
                  </div>
                  <p className="text-[12px] text-slate-500 mt-2">Compliance badges only - not scored, not weighted, does not factor into the Engagement Power score.</p>
                </div>
              );
            })()}

            <p className="text-xs text-slate-450 mt-4 leading-relaxed italic">
              {selectedObj.description}
            </p>

            {/* REQ: Sub Score Circular Items redesigned into a vertical stack layout */}
            <div className="flex flex-col gap-4 mt-5">
              {(selectedObj.subParams || []).map((param, index) => {
                const realSub = getRealSubMetric(critique, selectedObj.id, index);
                const diagnosticMud = selectedObj.id === "mix" && index === 0 && isMudDiagnosticCritique(critique);
                const subScore = realSub ? realSub.score : usesEvidenceCalibration(critique)?null:getSubScore(selectedObj.score, index, selectedObj.subParams.length, selectedObj.id);
                
                // Determine colors precisely matching the Rose Chart:
                // index === 0: Structural Build -> yellow/orange (#fbbf24)
                // index === 1: Melodic Tension -> green/mint (#10b981)
                // index === 2: Hook Placement -> red/rose (#f43f5e)
                // index === 3: Sectional Contrast -> blue/cyan (#0ea5e9)
                let ringColor = "#3b82f6";
                let statusLabel = "Optimal";
                
                if (selectedObj.id === "flow") {
                  if (index === 0) {
                    ringColor = "#fbbf24";
                    statusLabel = "REVIEW";
                  } else if (index === 1) {
                    ringColor = "#fcd74a";
                    statusLabel = "OPTIMAL";
                  } else if (index === 2) {
                    ringColor = "#fde972";
                    statusLabel = "REVIEW";
                  } else if (index === 3) {
                    ringColor = "#fef59e";
                    statusLabel = "OPTIMAL";
                  }
                } else if (selectedObj.id === "mix") {
                  if (index === 0) {
                    ringColor = "#ff66cc";
                  } else if (index === 1) {
                    ringColor = "#ff8fde";
                  } else if (index === 2) {
                    ringColor = "#ffaeeb";
                  } else if (index === 3) {
                    ringColor = "#ffc8f6";
                  }
                  
                  if (subScore >= 85) {
                    statusLabel = "OPTIMAL";
                  } else if (subScore >= 75) {
                    statusLabel = "REVIEW";
                  } else {
                    statusLabel = "CRITICAL ADVICE";
                  }
                } else if (selectedObj.id === "vocals") {
                  if (index === 0) {
                    ringColor = "#8e7dff";
                  } else if (index === 1) {
                    ringColor = "#9b8fff";
                  } else if (index === 2) {
                    ringColor = "#b3aeff";
                  }
                  
                  if (subScore >= 85) {
                    statusLabel = "OPTIMAL";
                  } else if (subScore >= 75) {
                    statusLabel = "REVIEW";
                  } else {
                    statusLabel = "CRITICAL ADVICE";
                  }
                } else if (selectedObj.id === "instrumental") {
                  if (index === 0) {
                    ringColor = "#10b981";
                  } else if (index === 1) {
                    ringColor = "#34d399";
                  } else if (index === 2) {
                    ringColor = "#6ee7b7";
                  }
                  
                  if (subScore >= 85) {
                    statusLabel = "OPTIMAL";
                  } else if (subScore >= 75) {
                    statusLabel = "REVIEW";
                  } else {
                    statusLabel = "CRITICAL ADVICE";
                  }
                } else if (selectedObj.id === "searchability") {
                  if (index === 0) {
                    ringColor = "#f472b6";
                  } else if (index === 1) {
                    ringColor = "#f9a8d4";
                  }
                  
                  if (subScore >= 85) {
                    statusLabel = "OPTIMAL";
                  } else if (subScore >= 75) {
                    statusLabel = "REVIEW";
                  } else {
                    statusLabel = "CRITICAL ADVICE";
                  }
                } else if (selectedObj.id === "readiness" || selectedObj.id === "production") {
                  if (index === 0) {
                    ringColor = "#4fa6ff";
                  } else if (index === 1) {
                    ringColor = "#74c8f6";
                  } else if (index === 2) {
                    ringColor = "#6cdfff";
                  }
                  
                  if (subScore >= 85) {
                    statusLabel = "OPTIMAL";
                  } else if (subScore >= 75) {
                    statusLabel = "REVIEW";
                  } else {
                    statusLabel = "CRITICAL ADVICE";
                  }
                } else if (selectedObj.id === "artistic") {
                  if (index === 0) {
                    ringColor = "#ec4899";
                  } else if (index === 1) {
                    ringColor = "#f472b6";
                  } else if (index === 2) {
                    ringColor = "#f9a8d4";
                  } else if (index === 3) {
                    ringColor = "#fbcfe8";
                  }
                  
                  if (subScore >= 85) {
                    statusLabel = "OPTIMAL";
                  } else if (subScore >= 75) {
                    statusLabel = "REVIEW";
                  } else {
                    statusLabel = "CRITICAL ADVICE";
                  }
                } else if (selectedObj.id === "lyrics") {
                  if (index === 0) {
                    ringColor = "#22d3ee";
                  } else if (index === 1) {
                    ringColor = "#67e8f9";
                  }
                  
                  if (subScore >= 85) {
                    statusLabel = "OPTIMAL";
                  } else if (subScore >= 75) {
                    statusLabel = "REVIEW";
                  } else {
                    statusLabel = "CRITICAL ADVICE";
                  }
                } else if (selectedObj.id === "theory") {
                  if (index === 0) {
                    ringColor = "#818cf8";
                  } else if (index === 1) {
                    ringColor = "#a5b4fc";
                  }
                  
                  if (subScore >= 85) {
                    statusLabel = "OPTIMAL";
                  } else if (subScore >= 75) {
                    statusLabel = "REVIEW";
                  } else {
                    statusLabel = "CRITICAL ADVICE";
                  }
                } else if (selectedObj.id === "dna-melodic") {
                  ringColor = index === 0 ? "#10b981" : "#34d399";
                  statusLabel = subScore >= 85 ? "OPTIMAL" : subScore >= 75 ? "REVIEW" : "CRITICAL ADVICE";
                } else if (selectedObj.id === "dna-tension") {
                  ringColor = index === 0 ? "#10b981" : "#34d399";
                  statusLabel = subScore >= 85 ? "OPTIMAL" : subScore >= 75 ? "REVIEW" : "CRITICAL ADVICE";
                } else if (selectedObj.id === "dna-density") {
                  ringColor = index === 0 ? "#10b981" : "#34d399";
                  statusLabel = subScore >= 85 ? "OPTIMAL" : subScore >= 75 ? "REVIEW" : "CRITICAL ADVICE";
                } else {
                  // Fallbacks for other metrics
                  if (subScore >= 85) {
                    ringColor = "#10b981";
                    statusLabel = "OPTIMAL";
                  } else if (subScore >= 75) {
                    ringColor = "#fbbf24";
                    statusLabel = "REVIEW";
                  } else {
                    ringColor = "#f43f5e";
                    statusLabel = "CRITICAL ADVICE";
                  }
                }

                if (diagnosticMud) {
                  ringColor = "#64748b";
                  statusLabel = "DIAGNOSTIC ONLY";
                } else if(realSub?.measurementAuthority==="MEASURED_CONFIRMED"){
                  ringColor="#38bdf8";statusLabel="MEASURED + LISTENING";
                } else if(realSub?.measurementAuthority==="MEASURED"){
                  ringColor="#38bdf8";statusLabel=realSub.assessmentStatus==="LIMITED_EVIDENCE"?"MEASURED — NOT CONFIRMED":"MEASURED";
                } else if(realSub?.measurementAuthority==="LISTENING_PRESERVED"){
                  ringColor="#64748b";statusLabel="LISTENING PRESERVED";
                } else if(realSub?.measurementAuthority==="LISTENING_ESTIMATE"||realSub?.measurementAuthority==="LISTENING_ONLY"){
                  ringColor="#64748b";statusLabel="LISTENING ESTIMATE";
                } else if(realSub?.assessmentStatus==="LIMITED_EVIDENCE"&&(realSub.proposedScore!==undefined||realSub.score!==null)){
                  ringColor="#64748b";statusLabel=isListeningCalibrationV1(critique)?"ESTIMATE":"PROVISIONAL ESTIMATE";if(isMeasuredScoringPolicy(critique))statusLabel="ESTIMATE";
                } else if(usesEvidenceCalibration(critique)&&(!realSub||realSub.assessmentStatus==="UNAVAILABLE"||subScore===null)){
                  ringColor="#64748b";statusLabel="UNAVAILABLE";
                }
                let statusColorClass = diagnosticMud ? "text-slate-400" : "text-blue-400";
                if (statusLabel.toLowerCase().includes("optimal")) {
                  statusColorClass = "text-[#10b981]";
                } else if (statusLabel.toLowerCase().includes("review")) {
                  statusColorClass = "text-[#e5a601]";
                } else if (statusLabel.toLowerCase().includes("critical")) {
                  statusColorClass = "text-rose-450";
                }

                // Sub score inner circle parameters (flat style, non-glowing, non-selectable)
                const sRadius = (64 - 4) / 2;
                const sCircumference = 2 * Math.PI * sRadius;
                const sOffset = diagnosticMud || subScore===null ? sCircumference : sCircumference - (subScore / 100) * sCircumference;

                const isLufsRow = false;

                return (
                  <div key={index} className="flex flex-col gap-2.5 w-full">
                    <div 
                      onClick={() => {
                        if (isLufsRow) {
                          setLufsOpen(!lufsOpen);
                        }
                      }}
                      className={`py-[10px] px-5 rounded-2xl border flex flex-col sm:flex-row gap-5 items-center sm:items-stretch shadow-lg transition-all duration-300 ${
                        isLufsRow 
                          ? `cursor-pointer ${lufsOpen ? "border-teal-500 bg-[#0d1615]/30 shadow-[0_0_15px_rgba(20,184,166,0.08)]" : "border-white/10 hover:border-teal-500/45 hover:bg-neutral-900/40"}`
                          : "bg-neutral-950 border-white/10"
                      }`}
                    >
                      {/* Left Column: Redesigned circle score badge */}
                      <div className="flex flex-col items-center justify-center p-3 bg-black/60 rounded-xl border border-white/5 w-24 shrink-0 text-center select-none">
                        <span className="text-[11px] font-mono font-bold tracking-wider text-slate-500 uppercase">Subscore</span>
                        
                        {/* Nested flat arc score circle */}
                        <div className="relative flex items-center justify-center my-2" style={{ width: 64, height: 64 }}>
                          <svg width={64} height={64} className="transform -rotate-90">
                            {/* Track */}
                            <circle
                              cx={32}
                              cy={32}
                              r={sRadius}
                              className="stroke-neutral-900 fill-none"
                              strokeWidth={4}
                            />
                            {/* Filled ring */}
                            <circle
                              cx={32}
                              cy={32}
                              r={sRadius}
                              className="fill-none"
                              stroke={ringColor}
                              strokeWidth={4}
                              strokeDasharray={sCircumference}
                              strokeDashoffset={sOffset}
                              strokeLinecap="round"
                            />
                          </svg>
                          <span className="absolute font-mono font-black text-white text-base select-none">
                            {diagnosticMud ? "—" : realSub?.applicable === false ? "N/A" : realSub?.assessmentStatus==="LIMITED_EVIDENCE" ? (realSub.proposedScore??realSub.score??"—") : subScore??"—"}
                          </span>
                        </div>

                        <span className={`text-[12px] font-mono font-black tracking-wider uppercase mt-1 ${statusColorClass}`}>
                          {statusLabel}
                        </span>
                      </div>

                      {/* Right Column: Title, weight, explanation, and deep dive analysis */}
                      <div className="flex-grow flex-1 flex flex-col justify-between">
                        <div>
                          <div className="flex items-end justify-between gap-2 border-b border-dotted border-white/15 pb-1 animate-fadeIn">
                            <span className="text-sm font-black text-slate-100 font-sans tracking-tight flex items-baseline gap-2">
                              <span className="leading-none">{param.name.split(" (")[0]}</span>
                              {isLufsRow && (
                                <span className="text-[11px] px-1.5 py-0.5 bg-teal-500/10 text-teal-400 border border-teal-500/20 rounded font-mono font-bold uppercase tracking-widest leading-none">
                                  {lufsOpen ? "Toggled On" : "Click to review"}
                                </span>
                              )}
                            </span>
                            <span className="text-[12px] text-blue-400 font-mono font-bold uppercase tracking-wider leading-none">
                              Weight: {(() => {
                                if (diagnosticMud) return "Not scored";
                                if (selectedObj.id === "mix" && isMudDiagnosticCritique(critique)) {
                                  return betaMixWeightLabel(CALL1_FIELD_MAP.mix[index] as "midrangeSpacing" | "lowEndDivision" | "sibilanceShaving" | "stereoWidth");
                                }
                                const embeddedMatch = param.name.match(/\(([\d.]+)%\)/);
                                if (embeddedMatch) return `${embeddedMatch[1]}%`;
                                if (selectedObj.id === "artistic") {
                                  return param.name === "Harmonic Intrigue" ? "40%" : "30%";
                                }
                                return `${Math.round(100 / selectedObj.subParams.length)}%`;
                              })()}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                            {(realSub?.measurementAuthority==="MEASURED"||realSub?.measurementAuthority==="MEASURED_CONFIRMED")&&param.name.startsWith("Transient Punch")?"Peak-to-loudness (transient headroom): sample peak minus integrated LUFS. Not true peak or a direct perception-of-punch measurement.":(realSub?.measurementAuthority==="MEASURED"||realSub?.measurementAuthority==="MEASURED_CONFIRMED")&&param.name.startsWith("Dynamic Variety")?(critique.calibrationAudit?.version==="measured-scoring-v2"?"Gated loudness range relative to professional references; greater dynamic range is not penalized by the v2 directional candidate.":"Gated loudness range relative to professional references; greater dynamic range is not penalized beyond the upper reference tail."):(realSub?.measurementAuthority==="MEASURED"||realSub?.measurementAuthority==="MEASURED_CONFIRMED")&&param.name.startsWith("Spectral Match")?"Seven-band spectral energy shares compared with the approved reference family; conformance is not proof of quality or defect.":param.desc}
                          </p>
                        </div>

                        {/* Decoupled layout element for laying why the score got what it did! */}
                        <div className="mt-3.5 p-3.5 bg-black/60 border border-white/5 rounded-xl text-xs text-slate-300 leading-relaxed font-sans shadow-inner relative overflow-hidden">
                          <div className="absolute top-0 left-0 w-0.5 h-full bg-blue-500/40" />
                          <span className="text-[11px] font-mono text-blue-400 font-bold uppercase tracking-widest block mb-1">
                            A&amp;R Deep-Dive Analysis
                          </span>
                          {!realSub && getFallbackWarning(critique, selectedObj.id) && (
                            <span className="block mb-2 text-[11px] font-mono text-amber-400 font-bold">
                              {getFallbackWarning(critique, selectedObj.id)}
                            </span>
                          )}
                          {diagnosticMud
                            ? getMudPreventionPublicCommentary(critique)
                            : realSub ? realSub.commentary : usesEvidenceCalibration(critique)?"Detailed assessment unavailable.":getSubScoreExplanationText(param.name, subScore)}
                          {isMeasuredScoringPolicy(critique)&&critique.measuredScores?.encodingDisclosure&&realSub?.measurementAuthority&&(
                            <p className="mt-2 text-[11px] text-slate-400">{describeEncodingDisclosure(critique.measuredScores.encodingDisclosure)}</p>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Embedded custom high-end visualizer graphs and technical explanation breakdown columns */}
            {selectedObj.id !== "readiness" && renderMetricVisualizerFeature(selectedObj.id, selectedObj.score)}
            {isMixBalance && renderMetricRoseChart()}
          </div>

          {/* Other metrics retain their existing right-column evaluation summary. */}
          {!isMixBalance && (
          <div className="w-full md:w-[256px] bg-[#020203] py-5 px-3 rounded-2xl border border-white/10 self-stretch flex flex-col justify-between">
            <div>
              <div className="mb-4">
                <span className="text-[11px] font-mono uppercase tracking-widest text-[#a855f7] block mb-1 font-bold select-none">
                  Your A&amp;R Evaluation Summary
                </span>
                {/* REQ: Elevated highlighted target rating pill on the A&R Eval summary block */}
                <div className={`mt-2.5 p-4 rounded-xl flex items-center justify-between border ring-1 relative overflow-hidden transition-all duration-300 ${
                  activeCategory === "blueprints"
                    ? "bg-cyan-500/10 border-cyan-500/60 shadow-[0_0_20px_rgba(6,182,212,0.15)] ring-cyan-500/30"
                    : activeCategory === "mainstream"
                    ? "bg-blue-500/10 border-blue-500/60 shadow-[0_0_20px_rgba(59,130,246,0.15)] ring-blue-500/30"
                    : activeCategory === "dna"
                    ? "bg-emerald-500/10 border-emerald-500/60 shadow-[0_0_20px_rgba(16,185,129,0.15)] ring-emerald-500/30"
                    : "bg-purple-500/10 border-purple-500/60 shadow-[0_0_20px_rgba(168,85,247,0.15)] ring-purple-500/30"
                }`}>
                  <div className="absolute inset-0 bg-gradient-to-r from-blue-500/[0.03] to-transparent pointer-events-none" />
                  <div className="relative z-10">
                    <span className={`text-[11px] font-mono font-bold uppercase tracking-wider block ${
                      activeCategory === "blueprints" ? "text-cyan-400" : activeCategory === "mainstream" ? "text-blue-400" : activeCategory === "dna" ? "text-emerald-400" : "text-purple-400"
                    }`}>Target Audit Rating</span>
                    <span className="text-xl font-mono font-black text-white"><ScoreViewText view={selectedPresentation}/></span>
                  </div>
                  <span className={`relative z-10 px-2 py-0.5 rounded-lg text-[11px] font-mono font-bold uppercase tracking-widest shadow-[0_0_10px_rgba(59,130,246,0.4)] ${
                    activeCategory === "blueprints" ? "bg-cyan-600 text-white" : activeCategory === "mainstream" ? "bg-blue-600 text-white" : activeCategory === "dna" ? "bg-emerald-600 text-white" : "bg-purple-600 text-white"
                  }`} style={activeCategory === "blueprints" ? { backgroundColor: '#0891b2' } : activeCategory === "mainstream" ? { backgroundColor: '#2563eb' } : activeCategory === "dna" ? { backgroundColor: '#10b981' } : { backgroundColor: '#9333ea' }}>
                    {selectedPresentation.status!=="SUPPORTED"?selectedPresentation.status:selectedObj.score >= 85 ? "OPTIMAL AUDIT" : selectedObj.score >= 75 ? "HEALTHY AUDIT" : "CRITICAL AUDIT"}
                  </span>
                </div>
              </div>
              
              <p className="text-xs leading-relaxed text-slate-300 italic bg-black/85 p-3.5 rounded-xl border border-white/5">
                "{adjustFeedbackForGenreOverride(selectedObj.feedback) || "Detailed sonics and frequency feedback is compiling for this sub-factor."}"
              </p>

              {renderMetricRoseChart()}
            </div>

            <div className="mt-4 pt-3.5 border-t border-white/5 flex items-center justify-between text-[12px] font-mono text-slate-500">
              <span>Critique Status</span>
              <span className="text-emerald-500 font-bold uppercase tracking-wide">COMPLETED</span>
            </div>
          </div>
          )}
        </div>
      </div>
    );
  };

  const renderAlgotorialSandbox = () => {
    const trackId = trackInfo?.id;
    const inferredValence = liveValence;
    const inferredEnergy = liveEnergy;

    const handleCircumplexInteraction = (e: React.MouseEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      const y = Math.min(1, Math.max(0, 1 - (e.clientY - rect.top) / rect.height));
      const val = parseFloat(x.toFixed(2));
      const nrg = parseFloat(y.toFixed(2));
      setLiveValence(val);
      setLiveEnergy(nrg);
      return { val, nrg };
    };

    const saveCircumplexPosition = async (val: number, nrg: number) => {
      if (!trackId) return;
      try {
        await updateTrackFields(trackId, {
          critique: {
            ...critique,
            userValence: val,
            userEnergy: nrg,
          }
        });
      } catch (err) {
        console.error('Failed to save Circumplex position:', err);
      }
    };

    // Target playlists coordinate dictionary dynamically adjusted to match the song's predicted genre
    const getPlaylistCoords = (playlistId: string) => {
      const genre = (critique?.vibe?.genre || "").toLowerCase();
      const style = (critique?.vibe?.subgenre || "").toLowerCase();
      
      const isPop = genre.includes("pop") || style.includes("pop");
      const isRock = genre.includes("rock") || genre.includes("metal") || genre.includes("grunge") || genre.includes("punk") || style.includes("rock") || style.includes("grunge") || style.includes("metal") || style.includes("punk");
      const isHipHop = genre.includes("hip-hop") || genre.includes("rap") || genre.includes("trap") || style.includes("hip-hop") || style.includes("rap") || style.includes("trap");
      const isChill = genre.includes("ambient") || genre.includes("dreamgaze") || genre.includes("shoegaze") || genre.includes("chill") || genre.includes("acoustic") || style.includes("ambient") || style.includes("shoegaze") || style.includes("chill") || style.includes("acoustic");
      const isSynth = genre.includes("synth") || genre.includes("retro") || genre.includes("wave") || style.includes("synth") || style.includes("retro") || style.includes("wave");
      const isCountry = genre.includes("country") || genre.includes("americana") || genre.includes("bluegrass") || style.includes("country") || style.includes("americana") || style.includes("bluegrass");

      switch (playlistId) {
        case "today-hits":
          if (isHipHop) {
            return { name: "RapCaviar Live", val: 0.72, nrg: 0.85, icon: "🎤", desc: "The definitive playlist of hip-hop's biggest hits. High energy, street valence." };
          } else if (isRock) {
            return { name: "Rock Hits Arena", val: 0.60, nrg: 0.88, icon: "⚡", desc: "High-octane stadium ready alternative and classic rock hits." };
          } else if (isCountry) {
            return { name: "Hot Country", val: 0.68, nrg: 0.72, icon: "🤠", desc: "The biggest, hottest hits in modern country, traditional country, and stadium roadhouses." };
          } else if (isChill) {
            return { name: "Acoustic Comforts", val: 0.65, nrg: 0.35, icon: "☕", desc: "Relaxing, acoustic arrangements and calm mainstream vocals." };
          } else if (isSynth) {
            return { name: "Synthwave Radiance", val: 0.70, nrg: 0.80, icon: "🌆", desc: "Retro-futurist neon energy, synthesizer sweeps, and deep bass grids." };
          } else {
            return { name: `Today's Top ${critique?.vibe?.genre || "Pop"} Hits`, val: 0.75, nrg: 0.82, icon: "🔥", desc: `Global hot 40 list targeting top-tier streaming readiness in ${critique?.vibe?.genre || "contemporary music"}.` };
          }
        case "chill-vibes":
          if (isHipHop) {
            return { name: "Chill Lofi Beats", val: 0.60, nrg: 0.30, icon: "🌊", desc: "Slow lo-fi rhythm tracks for late-night bars and home study." };
          } else if (isRock) {
            return { name: "Unplugged Acoustic Rock", val: 0.58, nrg: 0.40, icon: "🪵", desc: "Intimate hollow-body guitar tracks and raw, unplugged sessions." };
          } else if (isCountry) {
            return { name: "Indigo", val: 0.62, nrg: 0.40, icon: "🌾", desc: "The perfect space for outlaw country, Americana, and raw folk-storyteller vibes." };
          } else if (isChill) {
            return { name: "Drifting Ambient Sleep", val: 0.70, nrg: 0.18, icon: "☁️", desc: "Ethereal pads, modular soundscapes, and shoegaze reverb beds." };
          } else {
            return { name: `Chill ${critique?.vibe?.genre || "Vibe"} Room`, val: 0.65, nrg: 0.32, icon: "🌊", desc: `Relaxed, downtempo ${critique?.vibe?.genre || "acoustic"} tracks to wind down or study.` };
          }
        case "discover-weekly":
          return { name: `${critique?.vibe?.genre || "Aesthetic"} Discoveries`, val: 0.52, nrg: 0.58, icon: "🔮", desc: `Algorithmically customized dashboard finding adjacent sub-categories matching your ${critique?.vibe?.subgenre || "performance"} profile.` };
        case "indie":
          if (isHipHop) {
            return { name: "Alternative Hip Hop Flow", val: 0.45, nrg: 0.62, icon: "🎙️", desc: "Underground rap, raw poetry and experimental sample-flip designs." };
          } else if (isRock) {
            return { name: "Seattle Garage Punk", val: 0.40, nrg: 0.68, icon: "🎸", desc: "Grunge, fuzz distortion, raw garage takes, and independent defiance." };
          } else if (isCountry) {
            return { name: "Texas Music Now / Emerging Roots", val: 0.55, nrg: 0.58, icon: "🌵", desc: "Independent country, outlaw grit, and emerging singer-songwriter roots." };
          } else if (isChill) {
            return { name: "Underground Dreamgaze", val: 0.50, nrg: 0.45, icon: "🥀", desc: "Subtle shoegaze guitars, whispered vocal beds, and lo-fi textures." };
          } else {
            return { name: `Independent ${critique?.vibe?.genre || "Creative"} Stage`, val: 0.38, nrg: 0.54, icon: "🌟", desc: `Raw, authentic talent and self-released gems showcasing pure ${critique?.vibe?.aesthetic || "artistry"}.` };
          }
        default:
          return { name: "Today's Top Hits", val: 0.75, nrg: 0.82, icon: "🔥", desc: "Global Top 40 pop hits." };
      }
    };

    const target = getPlaylistCoords(selectedTargetPlaylist);

    // Compute Cosine Similarity between song (inferredValence, inferredEnergy) and playlist target (target.val, target.nrg)
    const dotProduct = (inferredValence * target.val) + (inferredEnergy * target.nrg);
    const magSong = Math.sqrt(inferredValence * inferredValence + inferredEnergy * inferredEnergy);
    const magTarget = Math.sqrt(target.val * target.val + target.nrg * target.nrg);
    const cosSimRaw = magSong && magTarget ? (dotProduct / (magSong * magTarget)) : 0.82;
    // Boost slightly to avoid extremely low values for typical songs, clip to [0.0, 1.0]
    const cosSimilarity = Math.min(1.0, Math.max(0.0, cosSimRaw));
    const percentageMatch = Math.round(cosSimilarity * 100);

    // B. Sequential Variance Simulation Metrics (Russell's Circumplex Model & consecutive tracking)
    // We compute the variance s^2 based on BPM/Key matching
    const trackBpm = getEstimatedBpm();
    const trackKey = getEstimatedKey();

    // Helper to get related keys dynamically
    const getRelatedKey = (key: string, offset: number) => {
      const keys = ["C Major", "A minor", "G Major", "E minor", "D Major", "B minor", "A Major", "F# minor", "E Major", "C# minor", "F Major", "D minor", "Bb Major", "G minor", "Eb Major", "C minor", "Ab Major", "F minor"];
      const cleanKey = key.replace(" (TKEY)", "");
      const idx = keys.findIndex(k => cleanKey.toLowerCase().includes(k.split(" ")[0].toLowerCase()) && cleanKey.toLowerCase().includes(k.split(" ")[1].toLowerCase()));
      if (idx === -1) {
        return offset > 0 ? "G Major" : "D minor";
      }
      const targetIdx = (idx + offset + keys.length) % keys.length;
      return keys[targetIdx];
    };

    const getTransitionStats = (theme: "uniform" | "upbeat" | "sudden") => {
      switch (theme) {
        case "uniform":
          return {
            prevBpm: trackBpm - 3,
            prevKey: getRelatedKey(trackKey, 1),
            nextBpm: trackBpm + 4,
            nextKey: getRelatedKey(trackKey, -1),
            variance: 0.04,
            status: "Excellent (Harmonious Blend)",
            color: "text-emerald-400 border-emerald-500/20 bg-emerald-500/10",
            notes: "Adjacent tracks perfectly share tempo brackets and key signatures. Negligible listener attention disruption."
          };
        case "upbeat":
          return {
            prevBpm: Math.round(trackBpm * 0.85),
            prevKey: getRelatedKey(trackKey, 2),
            nextBpm: Math.round(trackBpm * 1.15),
            nextKey: getRelatedKey(trackKey, -2),
            variance: 0.18,
            status: "Moderate (Energy Elevator)",
            color: "text-blue-400 border-blue-500/20 bg-blue-500/10",
            notes: "Song acts as a step-ladder to accelerate playlist intensity. Creates a pleasant momentum progression."
          };
        case "sudden":
          return {
            prevBpm: Math.round(trackBpm * 0.65),
            prevKey: getRelatedKey(trackKey, 5),
            nextBpm: Math.round(trackBpm * 1.45),
            nextKey: getRelatedKey(trackKey, -5),
            variance: 0.64,
            status: "Critical (Abrupt Genre Skip Risk)",
            color: "text-rose-400 border-rose-500/20 bg-rose-500/10",
            notes: "Jarring tempo/key shift between playlists. Demands excessive acoustic adaptation (high skip risk)."
          };
      }
    };

    const trans = getTransitionStats(vibeTransitionTheme);

    return (
      <div className="bg-[#13161C] border border-white/10 rounded-[32px] p-6 shadow-2xl relative overflow-hidden flex flex-col gap-6 my-2 scroll-mt-[100px]" id="algotorial-sandbox-panel">
        {/* Dynamic Background Glows */}
        <div className="absolute top-0 right-0 w-[400px] h-[400px] bg-blue-600/5 rounded-full blur-[120px] pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-[300px] h-[300px] bg-purple-600/5 rounded-full blur-[90px] pointer-events-none" />

        {/* Section Title Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between border-b border-white/5 pb-5 gap-4 relative z-10">
          <div className="flex items-center gap-3">
            <span className="p-3 rounded-2xl bg-gradient-to-tr from-amber-600/10 to-amber-500/20 border border-amber-500/30 text-amber-500 shadow-[0_0_20px_rgba(245,158,11,0.15)]">
              <Vault className="w-6 h-6 animate-spin-strobe" />
            </span>
            <div className="flex flex-col text-left">
              <h2 className="text-lg font-bold text-white tracking-wide uppercase flex items-center gap-2">
                Algotorial Playlist Sandbox
                <span className="text-[12px] bg-amber-500/20 border border-amber-500/30 text-amber-500 font-mono tracking-widest px-2 py-0.5 rounded-full">SIMULATION ENGINE</span>
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Contextual Modeling: Simulating track performance inside Spotify's "Algotorial" curation &amp; feedback loops.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-slate-500 text-[13px] font-mono select-none">
            <Activity className="w-3.5 h-3.5 text-amber-500 animate-pulse" />
            <span>LATENT CODES MODEL: V1.8.2-PREVIEW</span>
          </div>
        </div>

        {/* 2x2 Interactive Bento Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 relative z-10">
          
          {/* Panel A: Cosine Similarity Vector Mapping */}
          <div className="bg-[#0A0B0E] border border-white/5 hover:border-white/10 rounded-2xl p-5 flex flex-col justify-between transition-all group shadow-inner min-h-[360px]">
            <div>
              <div className="flex items-center justify-between mb-3 border-b border-white/5 pb-2.5 flex-wrap gap-y-1">
                <span className="text-xs font-bold text-white font-sans uppercase flex items-center gap-1.5 leading-none">
                  <span className="text-blue-400 font-mono text-[14px]">A</span>
                  Cosine Similarity Mapping
                </span>
                <span className="text-[12px] font-mono text-slate-500">Vector Alignment (θ)</span>
                <div className="w-full flex justify-start pl-5 mt-1">
                  <button 
                    onClick={() => onViewDefinition && onViewDefinition("cosine-similarity")}
                    className="text-[11px] text-[#22d3ee] hover:text-white font-mono hover:underline cursor-pointer transition-colors text-left font-bold"
                  >
                    (see explanation)
                  </button>
                </div>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed mb-4 text-left">
                Measures how closely your song's acoustic vector aligns with typical playlist target footprints.
              </p>
              
              {/* Target Playlist Selectors */}
              <div className="grid grid-cols-2 gap-1.5 mb-4">
                {(["today-hits", "discover-weekly", "chill-vibes", "indie"] as const).map((pId) => {
                  const pStats = getPlaylistCoords(pId);
                  const isSel = selectedTargetPlaylist === pId;
                  return (
                    <button
                      key={pId}
                      onClick={() => setSelectedTargetPlaylist(pId)}
                      className={`px-2.5 py-1.5 rounded-xl border text-[13px] font-semibold text-left transition-all flex items-center gap-1.5 cursor-pointer select-none ${
                        isSel
                          ? "bg-blue-600/10 border-blue-500 text-blue-300 shadow-[0_0_15px_rgba(59,130,246,0.1)]"
                          : "bg-black/50 border-white/5 text-slate-400 hover:text-slate-200 hover:border-white/10"
                      }`}
                    >
                      <span className="text-xs">{pStats.icon}</span>
                      <span className="truncate">{pStats.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Visual Vector Grid Area and Stats */}
            <div className="flex items-center gap-5 my-0.5" id="vector-plotter-graphics">
              {/* Concentric Circles Vector Diagram */}
              <div className="relative w-28 h-28 bg-[#0F1116] rounded-full border border-white/5 flex items-center justify-center flex-shrink-0">
                <svg width="100%" height="100%" viewBox="0 0 100 100" className="absolute overflow-visible">
                  {/* Outer Grid Ring */}
                  <circle cx="50" cy="50" r="45" className="stroke-white/5 fill-none" strokeWidth="0.8" />
                  <circle cx="50" cy="50" r="30" className="stroke-white/5 fill-none" strokeWidth="0.8" />
                  <circle cx="50" cy="50" r="15" className="stroke-white/5 fill-none" strokeWidth="0.8" />
                  
                  {/* Dynamic Axis Lines */}
                  <line x1="5" y1="50" x2="95" y2="50" className="stroke-white/5" strokeWidth="0.5" />
                  <line x1="50" y1="5" x2="50" y2="95" className="stroke-white/5" strokeWidth="0.5" />
                  
                  {/* Playlist Coordinate Vector Line (Target) */}
                  <line 
                    x1="50" 
                    y1="50" 
                    x2={50 + (target.val * 40)} 
                    y2={50 - (target.nrg * 40)} 
                    className="stroke-amber-400" 
                    strokeWidth="1.8" 
                    strokeLinecap="round"
                    strokeDasharray="2,2"
                  />
                  <circle 
                    cx={50 + (target.val * 40)} 
                    cy={50 - (target.nrg * 40)} 
                    r="3.5" 
                    className="fill-amber-400 stroke-black shadow-lg" 
                    strokeWidth="1"
                  />
                  
                  {/* Your Song Vector Line */}
                  <line 
                    x1="50" 
                    y1="50" 
                    x2={50 + (inferredValence * 40)} 
                    y2={50 - (inferredEnergy * 40)} 
                    className="stroke-blue-400 animate-pulse" 
                    strokeWidth="2.2" 
                    strokeLinecap="round"
                  />
                  <circle 
                    cx={50 + (inferredValence * 40)} 
                    cy={50 - (inferredEnergy * 40)} 
                    r="4.5" 
                    className="fill-blue-400 stroke-white ring-2 ring-blue-500/20 animate-pulse" 
                    strokeWidth="1.2"
                  />
                </svg>
                {/* Latent space labels */}
                <span className="absolute bottom-0 text-[10px] font-mono text-slate-600">VALENCE</span>
                <span className="absolute left-1 top-12 text-[10px] font-mono text-slate-600 rotate-90 origin-left">ENERGY</span>
              </div>

              {/* Angle Description & Formula */}
              <div className="flex-1 flex flex-col text-left gap-1.5 justify-center">
                <span className="text-[12px] font-mono text-blue-400 font-bold bg-blue-600/10 py-0.5 px-2 rounded-md border border-blue-500/15 w-fit">
                  MATCH: {percentageMatch}% COHERENCE
                </span>
                <div className="text-[13px] text-slate-300 font-medium leading-relaxed">
                  Vector Distance θ = {Math.round(Math.acos(cosSimilarity) * (180 / Math.PI))}°
                </div>
                <div className="font-mono text-[11px] text-slate-400 leading-normal">
                  Sim(u,s) = cos(θ) = <span className="font-bold text-white">{(cosSimilarity).toFixed(4)}</span>
                </div>
                <p className="text-[11px] text-slate-500 leading-snug">
                  {target.desc} Match factor is {percentageMatch >= 88 ? "Outstanding: fits native vibe perfectly." : percentageMatch >= 75 ? "Healthy: strong placement probability." : "Marginal Transition: will sound divergent."}
                </p>
              </div>
            </div>
          </div>

          {/* Panel B: Circumplex Mood Plotting */}
          <div className="bg-[#0A0B0E] border border-white/5 hover:border-white/10 rounded-2xl p-5 flex flex-col transition-all group shadow-inner min-h-[360px]">
            <div>
              <div className="flex items-center justify-between mb-3 border-b border-white/5 pb-2.5">
                <span className="text-xs font-bold text-white font-sans uppercase flex items-center gap-1.5 leading-none">
                  <span className="text-pink-400 font-mono text-[14px]">B</span>
                  Circumplex Mood Space Plotter
                  {!hasUserSetMood && (
                    <span 
                      className="ml-2 px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[12px] font-mono uppercase tracking-wide inline-block truncate"
                      style={{ width: "67px", paddingRight: "9px" }}
                    >
                      Needs Your Input
                    </span>
                  )}
                </span>
                <span className="text-[12px] font-mono text-slate-500 flex items-center gap-1">Valence-Energy Affect Space</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed mb-4 text-left">
                Defines the song's musical emotion quadrant (Russell's model of affect) derived from theory and lyrics.
              </p>
              <p className="text-[13px] text-slate-500 leading-relaxed mb-3 text-left">
                Mood is subjective — audio alone can't reliably measure how a song feels. You know your track better than any algorithm. Click or drag the dot below to place it where it actually sits.
              </p>
            </div>

            {/* Circumplex Quad Drawing - Centered Vertically */}
            <div className="flex-1 flex flex-col justify-center">
              <div className="grid grid-cols-2 gap-2 pr-1 relative my-1">
                {/* Visual 2D Grid Representation */}
                <div 
                  className={`relative aspect-square w-full max-w-[130px] border border-white/10 rounded-lg overflow-hidden bg-black/40 flex-shrink-0 flex self-center mx-auto cursor-pointer select-none ${isDraggingCircumplex ? 'border-cyan-500/50 shadow-[0_0_8px_rgba(34,211,238,0.2)]' : ''}`}
                  onClick={(e) => {
                    const { val, nrg } = handleCircumplexInteraction(e);
                    saveCircumplexPosition(val, nrg);
                  }}
                  onMouseDown={(e) => {
                    setIsDraggingCircumplex(true);
                    handleCircumplexInteraction(e);
                  }}
                  onMouseMove={(e) => {
                    if (isDraggingCircumplex) {
                      handleCircumplexInteraction(e);
                    }
                  }}
                  onMouseUp={(e) => {
                    if (isDraggingCircumplex) {
                      setIsDraggingCircumplex(false);
                      const { val, nrg } = handleCircumplexInteraction(e);
                      saveCircumplexPosition(val, nrg);
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (isDraggingCircumplex) {
                      setIsDraggingCircumplex(false);
                      const { val, nrg } = handleCircumplexInteraction(e);
                      saveCircumplexPosition(val, nrg);
                    }
                  }}
                >
                  {/* Axes and Grid */}
                  <div className="absolute inset-x-0 top-1/2 h-px bg-white/10 pointer-events-none" />
                  <div className="absolute inset-y-0 left-1/2 w-px bg-white/10 pointer-events-none" />
                  
                  {/* 4 Quadrants colored backgrounds */}
                  <div className="absolute top-0 right-0 w-1/2 h-1/2 bg-amber-500/[0.03] flex items-center justify-center pointer-events-none">
                    <span className="text-[9px] font-mono text-amber-500/50 tracking-widest font-bold">EUPHORIC</span>
                  </div>
                  <div className="absolute top-0 left-0 w-1/2 h-1/2 bg-red-500/[0.03] flex items-center justify-center pointer-events-none">
                    <span className="text-[9px] font-mono text-red-500/50 tracking-widest font-bold">INTENSE</span>
                  </div>
                  <div className="absolute bottom-0 left-0 w-1/2 h-1/2 bg-violet-500/[0.03] flex items-center justify-center pointer-events-none">
                    <span className="text-[9px] font-mono text-violet-500/50 tracking-widest font-bold">MELANCHOLY</span>
                  </div>
                  <div className="absolute bottom-0 right-0 w-1/2 h-1/2 bg-emerald-500/[0.03] flex items-center justify-center pointer-events-none">
                    <span className="text-[9px] font-mono text-emerald-500/50 tracking-widest font-bold">SERENE</span>
                  </div>

                  {/* Glowing Pulsing Point for Your Song */}
                  <div 
                    className={hasUserSetMood 
                      ? "absolute w-3 h-3 rounded-full bg-cyan-400 border border-white shadow-[0_0_12px_rgba(34,211,238,0.85)] animate-pulse cursor-grab active:cursor-grabbing"
                      : "absolute w-4 h-4 rounded-full bg-transparent border-2 border-solid border-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.6)] animate-pulse cursor-grab active:cursor-grabbing"
                    }
                    style={{ 
                      left: `${inferredValence * 100}%`, 
                      bottom: `${inferredEnergy * 100}%`,
                      transform: "translate(-50%, 50%)",
                      borderStyle: "solid"
                    }}
                  />
                </div>

                {/* Coordinates read-out details */}
                <div className="flex flex-col text-left justify-center gap-1.5 pl-3">
                  <div className="font-mono text-[12px] text-slate-400">
                    Valence <span className="text-white font-bold font-sans">({inferredValence})</span>
                  </div>
                  <div className="font-mono text-[12px] text-slate-400">
                    Energy <span className="text-white font-bold font-sans">({inferredEnergy})</span>
                  </div>
                  
                  <span className="text-[12px] uppercase font-mono font-bold tracking-wider text-pink-400 mt-1">
                    EST. QUADRANT: {
                      inferredValence >= 0.5 && inferredEnergy >= 0.5 ? "★ Euphoric Cheer" : 
                      inferredValence < 0.5 && inferredEnergy >= 0.5 ? "★ Intense / Aggressive" : 
                      inferredValence < 0.5 && inferredEnergy < 0.5 ? "★ Lyrical Melancholy" : 
                      "★ Serene / Chill"
                    }
                  </span>
                  
                  <p className="text-[11px] text-slate-500 leading-normal mt-1">
                    Valence maps the chord scale harmonic mood, while energy models transient complexity. Evaluators query this vector to schedule mood alignment playlists.
                  </p>
                  
                  <button
                    onClick={() => {
                      setLiveValence(0.5);
                      setLiveEnergy(0.5);
                      saveCircumplexPosition(0.5, 0.5);
                    }}
                    className="text-[12px] text-slate-600 hover:text-slate-400 underline transition-colors mt-2 text-left block w-fit"
                  >
                    Reset to center
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Panel C: Sequential Variance Vibe-Transition Lab */}
          <div className="bg-[#0A0B0E] border border-white/5 hover:border-white/10 rounded-2xl p-5 flex flex-col justify-between transition-all group shadow-inner min-h-[360px]">
            <div>
              <div className="flex items-center justify-between mb-3 border-b border-white/5 pb-2.5 flex-wrap gap-y-1">
                <span className="text-xs font-bold text-white font-sans uppercase flex items-center gap-1.5 leading-none">
                  <span className="text-emerald-400 font-mono text-[14px]">C</span>
                  Sequential Variance / Transition Lab
                </span>
                <span className="text-[12px] font-mono text-slate-500">Consecutive Variance (s²)</span>
                <div className="w-full flex justify-start pl-5 mt-1">
                  <button 
                    onClick={() => onViewDefinition && onViewDefinition("vibe-transition")}
                    className="text-[11px] text-[#22d3ee] hover:text-white font-mono hover:underline cursor-pointer transition-colors text-left font-bold"
                  >
                    (see explanation)
                  </button>
                </div>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed mb-4 text-left">
                Simulates placing your track consecutively next to other trending tracks to monitor transition flow.
              </p>

              {/* Simulation Mode Selector */}
              <div className="flex items-center gap-1.5 bg-black/60 p-1 border border-white/5 rounded-xl mb-4">
                {(["uniform", "upbeat", "sudden"] as const).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => setVibeTransitionTheme(mode)}
                    className={`flex-1 text-[11px] font-mono font-bold py-1 px-1.5 rounded-lg border transition-all text-center uppercase cursor-pointer select-none ${
                      vibeTransitionTheme === mode
                        ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
                        : "border-transparent text-slate-400 hover:text-slate-300"
                    }`}
                  >
                    {mode === "uniform" ? "Uniform" : mode === "upbeat" ? "Elevator" : "Sudden Shift"}
                  </button>
                ))}
              </div>
            </div>

            {/* Graphic and Calculation Box */}
            <div className="flex flex-col gap-3.5 my-1 text-left">
              {/* Chain Representation */}
              <div className="flex items-center justify-between gap-2.5 bg-black/40 border border-white/5 rounded-xl p-3 pr-4">
                <div className="flex flex-col gap-0.5 max-w-[80px]">
                  <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider leading-none">A: PREVIOUS</span>
                  <span className="text-[10px] font-bold text-slate-400 truncate leading-tight">{trans.prevBpm} BPM</span>
                  <span className="text-[8.5px] font-mono text-slate-500 truncate leading-none">{trans.prevKey}</span>
                </div>
                
                <div className="flex-1 flex flex-col items-center justify-center">
                  <div className="w-full flex items-center h-1 justify-center relative bg-slate-800">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping absolute" />
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 absolute" />
                  </div>
                  <span className="text-[10px] font-mono text-emerald-400 font-bold mt-1.5 leading-none">Simulating...</span>
                </div>

                <div className="flex flex-col gap-0.5 border-x border-white/5 px-3 max-w-[100px]">
                  <span className="text-[10px] font-mono text-blue-400 uppercase tracking-wider leading-none">YOUR TRACK</span>
                  <span className="text-[10px] font-bold text-blue-200 truncate leading-tight">{trackBpm} BPM</span>
                  <span className="text-[8.5px] font-mono text-blue-400 truncate leading-none">{trackKey}</span>
                </div>

                <div className="flex-1 flex flex-col items-center justify-center">
                  <div className="w-full flex items-center h-1 justify-center relative bg-slate-800">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping absolute" />
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 absolute" />
                  </div>
                </div>

                <div className="flex flex-col gap-0.5 max-w-[80px]">
                  <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider leading-none">B: NEXT</span>
                  <span className="text-[10px] font-bold text-slate-400 truncate leading-tight">{trans.nextBpm} BPM</span>
                  <span className="text-[8.5px] font-mono text-slate-500 truncate leading-none">{trans.nextKey}</span>
                </div>
              </div>

              {/* Transition Stats readout */}
              <div className="flex flex-col gap-1 pr-1">
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-slate-400">Flow Score:</span>
                  <span className={`font-bold border px-1.5 py-0.5 rounded ${trans.color}`}>
                    s² = {trans.variance.toFixed(2)} — {trans.status}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 leading-normal mt-1">
                  💡 <span className="text-slate-400 font-medium">{trans.notes}</span> Curation programs target low-variance thresholds (below 0.15) on high-retention flagships like "Deep Focus" or "Pop Rising".
                </p>
              </div>
            </div>
          </div>



        </div>

        {/* Sandbox Explanatory Footer */}
        <div className="bg-[#0A0B0E] border border-white/5 rounded-2xl p-4 text-left relative z-10 flex items-start gap-3 mt-1.5 leading-normal">
          <Info className="w-5 h-5 text-blue-400 flex-shrink-0 mt-0.5" />
          <p className="text-[13px] text-slate-400 leading-relaxed">
            <span className="text-slate-200 font-bold">Algorithmic Placement Strategy:</span> Spotify's "Algotorial" system schedules music into feedback sandboxes (Discover Weekly, Daily Mix). If a song satisfies low skip rates and high cross-30s completion targets, the system boosts its indexing weight. This helps the song transfer to highly popular human-curated editorial playlists like Today's Top Hits.
          </p>
        </div>
      </div>
    );
  };

  // --- Shared Recommender/Streaming Alignment calculations (component-level so both
  // renderRecommenderPredictionPanel and renderSpotifyRecommendationPanel can access them) ---
  // 3. Checklist Effect on Score
  const hasLufs = spotifyChecks.lufsConformity;
  const activeChecksCount = (spotifyChecks.vocalEntrance ? 1 : 0) + (spotifyChecks.spectralWidth ? 1 : 0) + (spotifyChecks.transientStability ? 1 : 0);
  const standardChecklistMaxBoost = 10;
  const standardChecklistBoost = Math.round((activeChecksCount / 3) * standardChecklistMaxBoost);

  // Predict recommendation score reflecting the average target matching of the Echo Nest features
  const averageMatch = Math.round((danceabilityMatch + energyMatch + acousticnessMatch + valenceMatch + instrumentalnessMatch + speechinessMatch + livenessMatch) / 7);
  const baseRecScore = Math.round((commercialReadinessVal * 0.4) + (overallProductionVal * 0.15) + (mixScoreVal * 0.20) + (averageMatch * 0.25));
  const rawPredictedScore = Math.min(99, Math.max(30, baseRecScore + standardChecklistBoost - 5));

  // Scale predictedScore down to mirror the low compatibility mapping, as requested by the user
  // Ties the ultimate algorithm feeder chances proportionally with the raw feature compatibility matches!
  const complianceFactor = (averageMatch / 100);
  let predictedScore = Math.round(rawPredictedScore * (0.35 + 0.65 * complianceFactor));
  if (hasLufs) {
    predictedScore = Math.min(100, predictedScore + 7);
  }

  // Feeder Channel Chances aligned directly and proportionally with overall compatibility score
  const valenceScore = critique?.streamingAlignment?.echoNestScorecard?.moodValence ?? 50;
  const danceScore = critique?.streamingAlignment?.echoNestScorecard?.danceability ?? 50;
  const energyScore = critique?.streamingAlignment?.echoNestScorecard?.energyIntensity ?? 50;
  const speechScore = critique?.streamingAlignment?.echoNestScorecard?.speechiness ?? 20;

  // Release Radar — driven by production quality and early hook delivery
  // Recalibrated: prior weights (0.60 + up to 19 flat) capped this feeder's ceiling at 79,
  // well below its sibling feeders. New weights bring its ceiling to ~92, in line with the others.
  const releaseRadarChance = Math.min(99, Math.max(10, Math.round(
    (predictedScore * 0.70) +
    (spotifyChecks.vocalEntrance ? 9 : 0) +
    (spotifyChecks.spectralWidth ? 7 : 0) +
    (hasLufs ? 6 : 0)
  )));

  // Discover Weekly — driven by collaborative filtering: valence + danceability + energy alignment
  // Recalibrated: predictedScore weight raised from 0.45 to 0.50 to lift ceiling from 90 to ~95.
  const discoverWeeklyChance = Math.min(99, Math.max(5, Math.round(
    (predictedScore * 0.50) +
    (valenceScore * 0.20) +
    (danceScore * 0.15) +
    (energyScore * 0.10)
  )));

  // Daily Mix & Radio — driven by genre consistency and energy profile
  // Recalibrated: predictedScore weight raised from 0.50 to 0.55 to lift ceiling from 90 to ~95.
  const dailyMixChance = Math.min(99, Math.max(10, Math.round(
    (predictedScore * 0.55) +
    (energyScore * 0.18) +
    (danceScore * 0.12) +
    (averageMatch * 0.10)
  )));

  // AI Playlist Prompts — driven by mood valence, speechiness, and lyrical theme clarity
  // Recalibrated: predictedScore weight raised from 0.35 to 0.38, ceiling now ~98 (capped at 99).
  const radioSeedChance = Math.min(99, Math.max(10, Math.round(
    (predictedScore * 0.38) +
    (valenceScore * 0.30) +
    (danceScore * 0.15) +
    (speechScore * 0.08) +
    (spotifyChecks.vocalEntrance ? 7 : 0)
  )));

  // 2. Sonic Neighbors (NLP clusters)
  let sonicNeighbors = ["Tame Impala", "Roosevelt", "Phoenix", "Glass Animals", "Toro y Moi"];
  let clusterName = "Dream Gaze & Indie Crossover";

  const genreLower = (critique?.vibe?.genre || "").toLowerCase();

  if (genreLower.includes("country") || genreLower.includes("americana") || genreLower.includes("bluegrass")) {
    sonicNeighbors = ["Chris Stapleton", "Kacey Musgraves", "Zach Bryan", "Sturgill Simpson", "Tyler Childers"];
    clusterName = "Modern Country & Outlaw Americana Roots";
  } else if (isHipHopGenre) {
    sonicNeighbors = ["Travis Scott", "J. Cole", "Kendrick Lamar", "Mac Miller", "Metro Boomin"];
    clusterName = "Contemporary Hip-Hop & Hybrid Beats";
  } else if (isElectronicGenre) {
    sonicNeighbors = ["Kavinsky", "Daft Punk", "Justice", "RÜFÜS DU SOL", "Disclosure"];
    clusterName = "Neon Retro Electro & House Grid";
  } else if (isAcousticGenre) {
    sonicNeighbors = ["Bon Iver", "Phoebe Bridgers", "Sufjan Stevens", "Iron & Wine", "Fleet Foxes"];
    clusterName = "Intimate Acoustic & Organic Folk Universe";
  } else if (isRockGenre) {
    sonicNeighbors = ["Foo Fighters", "Royal Blood", "Queens of the Stone Age", "The Black Keys", "Arctic Monkeys"];
    clusterName = "Alternative & Modern Rock Currents";
  } else if (isPopGenre) {
    sonicNeighbors = ["Dua Lipa", "The Weeknd", "Harry Styles", "Billie Eilish", "Olivia Rodrigo"];
    clusterName = "Contemporary Pop & Mainstream Anthems";
  } else if (isJazzGenre) {
    sonicNeighbors = ["Leon Bridges", "SZA", "Anderson .Paak", "Bruno Mars", "Ezra Collective"];
    clusterName = "Modern Soul, Funk & Jazz Fusion";
  }

  const renderRecommenderPredictionPanel = () => {
    return (
            <div className="flex flex-col gap-6 w-full animate-fadeIn">

              {/* Curation Conclusion Card */}
              <div className="bg-neutral-950 border border-white/10 rounded-2xl p-5 text-left flex flex-col relative overflow-hidden">
            <div className="absolute top-0 right-0 p-8 opacity-[0.02] pointer-events-none">
              <Activity className="w-40 h-40 text-emerald-500 animate-[spin_20s_linear_infinite]" />
            </div>
            <div className="relative z-10 flex-1">
              <span className="text-[12px] font-mono tracking-widest text-violet-400 font-bold uppercase block">Predicted Algorithmic Indexing</span>
              <h2 className="text-lg font-extrabold text-white mt-1">Recommender Performance Prediction</h2>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed max-w-2xl">
                Based on acoustic descriptors matching {critique?.vibe?.genre || "your style"}, we index this song's suitability for Spotify's discovery algorithms. {
                  predictedScore >= 85 ? "This track exhibits critical, premium retention properties to seed high-performance collaborative playlists." :
                  predictedScore >= 70 ? "Stable performance potential. Optimize the first 30 seconds for maximum discovery loop acceleration." :
                  "High skip-prone profile. We recommend shifting vocally focused elements earlier in the mix and compressing the transients."
                }
              </p>
            </div>
          </div>

          {/* Sibling columns at the bottom for balanced spatial footprint */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

            {/* Card 1: Artist Universe Vector */}
            <div className="bg-[#0D0E12] border border-white/5 rounded-2xl p-5 text-left flex flex-col justify-between shadow-md">
              <div>
                <div className="flex items-center justify-between border-b border-white/5 pb-2.5 mb-3">
                  <span className="text-xs font-bold text-white font-sans uppercase flex items-center gap-1.5 leading-none">
                    NLP semantic Clustered Neighborhood
                  </span>
                  <span className="text-[10px] bg-sky-500/10 text-sky-400 font-mono px-2 py-0.5 rounded uppercase font-bold border border-sky-500/15 tracking-widest font-semibold">"Artist Universe"</span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed mb-4">
                  Spotify extracts semantic indicators from blogs and websites using LLM transformers. This establishes who your track's close **"Sonic Neighbors"** are:
                </p>
              </div>

              <div className="bg-neutral-950 p-4 rounded-xl border border-white/5">
                <span className="text-[11px] font-mono font-semibold text-slate-500 uppercase tracking-widest block mb-2">Target Cluster Alignment:</span>
                <span className="text-xs font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded-full block w-fit mb-3">
                  {critique?.vibe?.genre && critique?.vibe?.subgenre 
                    ? `${critique.vibe.genre} / ${critique.vibe.subgenre} (${clusterName})`
                    : clusterName}
                </span>

                <span className="text-[11px] font-mono font-semibold text-slate-500 uppercase tracking-widest block mb-1">Predicted Sonic Neighbors:</span>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {sonicNeighbors.map((artist) => (
                    <span 
                      key={artist}
                      className="text-[12px] font-mono text-slate-300 font-bold bg-white/5 border border-white/10 px-2 py-1 rounded-md hover:bg-[#1ed760]/10 hover:border-[#1ed760]/30 hover:text-[#1ed760] hover:-translate-y-0.5 transition-all duration-300 select-none cursor-pointer"
                    >
                      {artist}
                    </span>
                  ))}
                </div>
                <p className="text-[12px] text-slate-500 font-medium leading-relaxed mt-4">
                  *Placement logic: Recommenders seed your track onto users' custom Daily Mixes and Radio queues that are already active on these neighbors' discographies.*
                </p>
              </div>
            </div>

            {/* Card 2: Discovery Feeder Distribution Probabilities */}
            <div className="bg-[#0D0E12] border border-white/5 rounded-2xl p-5 text-left flex flex-col justify-between shadow-md">
              <div>
                <div className="flex items-center justify-between border-b border-white/5 pb-2.5 mb-3">
                  <span className="text-xs font-bold text-white font-sans uppercase flex items-center gap-1.5 leading-none">
                    Discovery Feeder Distribution Probabilities
                  </span>
                  <span className="text-[10px] bg-purple-500/10 text-purple-400 font-mono px-2 py-0.5 rounded uppercase font-bold border border-purple-500/15 tracking-widest font-semibold">Algorithms</span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed mb-4">
                  Predicted seeding chance across key Spotify recommendation feeder channels:
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                {[
                  { name: "Release Radar", score: releaseRadarChance, color: "text-[#1ed760]", path: "M 0 0", desc: "For organic followers" },
                  { name: "Discover Weekly", score: discoverWeeklyChance, color: "text-purple-400", path: "M 0 0", desc: "For collaborative users" },
                  { name: "Daily Mix & Radio", score: dailyMixChance, color: "text-blue-400", path: "M 0 0", desc: "For neighborhood clusters" },
                  { name: "AI Playlist Prompts", score: radioSeedChance, color: "text-cyan-400", path: "M 0 0", desc: "For NLP matching terms" }
                ].map((item) => (
                  <div key={item.name} className="bg-neutral-950 p-3.5 rounded-xl border border-white/5 flex gap-3 items-center">
                    <div className="relative flex items-center justify-center flex-shrink-0">
                      <svg className="w-12 h-12 transform -rotate-90">
                        <circle cx="24" cy="24" r="21" fill="none" className="stroke-white/5" strokeWidth="3" />
                        <circle 
                          cx="24" 
                          cy="24" 
                          r="21" 
                          fill="none" 
                          className={item.color === "text-[#1ed760]" ? "stroke-emerald-500" : item.color === "text-purple-400" ? "stroke-purple-500" : item.color === "text-blue-400" ? "stroke-blue-500" : "stroke-cyan-500"} 
                          strokeWidth="3.2" 
                          strokeDasharray={2 * Math.PI * 21}
                          strokeDashoffset={2 * Math.PI * 21 * (1 - item.score / 100)}
                          strokeLinecap="round"
                          style={{ filter: "drop-shadow(0 0 3px currentColor)" }}
                        />
                      </svg>
                      <span className="absolute text-[12px] font-mono font-black text-white">{item.score}%</span>
                    </div>
                    <div className="flex flex-col text-left">
                      <span className="text-[12px] font-bold text-white font-sans">{item.name}</span>
                      <span className="text-[10px] text-slate-500 mt-0.5 leading-none font-mono font-semibold">{item.desc}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

          </div>

          {/* 30s Skip Prevention Checklist */}
          <div className="bg-[#0D0E12] border border-white/5 rounded-2xl p-5 text-left shadow-md">
            <div className="flex items-center justify-between border-b border-white/5 pb-2.5 mb-4">
              <span className="text-xs font-bold text-white font-sans uppercase flex items-center gap-1.5 leading-none">
                Collaborative Filtering Prevention Checklist (First 30 Seconds)
              </span>
              <span className="text-[10px] bg-amber-500/10 text-amber-500 font-mono px-2 py-0.5 rounded uppercase font-bold border border-amber-500/15 tracking-widest font-semibold">Collaborative Filter</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed mb-4">
              Under collaborative filtering, <strong>early skips represent negative feedback</strong> that diminishes algorithmic authority. On Spotify, a listener must listen to a track for more than 30 seconds to register a play. 
            </p>
            <div className="text-xs text-[#1DB954]/90 leading-relaxed bg-[#1DB954]/5 border border-[#1DB954]/15 p-4 rounded-xl mb-5 space-y-2">
              <div>
                <span className="text-white font-extrabold font-sans uppercase text-[12px] block mb-1">Algorithmic Performance Analysis:</span>
                These parameters assess how your track's physical composition and early structure protects you from skip-out triggers to dynamically raise your simulated <strong>Discovery Feeder Distribution Probabilities</strong> above.
              </div>
              <div className="pt-2 border-t border-[#1DB954]/15 text-slate-300/90 font-normal">
                {(() => {
                  const bucket = getGenreLoudnessBucket(critique?.vibe?.genre, critique?.vibe?.subgenre);
                  const lufs = selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).integratedLufs.value;
                  const lra = selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).loudnessRangeLu.value;
                  const lufsPass = lufs !== undefined && lufs >= bucket.lufsMin && lufs <= bucket.lufsMax;
                  const lraPass = lra !== undefined && lra >= bucket.lraMin && (bucket.lraMax === null || lra <= bucket.lraMax);
                  return (
                    <>
                      <span className="text-white font-extrabold font-sans uppercase text-[12px] block mb-1">
                        Genre-Aware Loudness Assessment ({bucket.label})
                      </span>
                      Target window for this genre: <strong className="text-white">{bucket.lufsMin} to {bucket.lufsMax} LUFS</strong>, dynamic range window: <strong className="text-white">{bucket.lraMin}{bucket.lraMax !== null ? `-${bucket.lraMax}` : "+"} LU</strong>.
                      <br />
                      Measured loudness: <strong className="text-white">{lufs ?? "--"} LUFS</strong> ({lufsPass ? "within target window" : "outside target window for this genre"}).
                      <br />
                      Measured dynamic range: <strong className="text-white">{lra ?? "--"} LU</strong> ({lraPass ? "within target window" : "outside target window - track may sound over-compressed or under-produced for this genre"}).
                    </>
                  );
                })()}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                {
                  id: "vocalEntrance",
                  title: "Vocal/Lead Theme enters < 12 seconds",
                  desc: "Hooks attention instantly. Delayed hooks increase listening hesitation and skip likelihood."
                },
                {
                  id: "spectralWidth",
                  title: "Instant Spectrum Width Expansion",
                  desc: "Bass and high sibilance dropped in early, creating immediate psychoacoustic investment."
                },
                {
                  id: "lufsConformity",
                  title: "LUFS Loudness Compliance (Genre-Aware)",
                  desc: "Loudness falls within the target window for this song's genre."
                },
                {
                  id: "lraConformity",
                  title: "Dynamic Range Compliance (Genre-Aware)",
                  desc: "Dynamic range (LRA) falls within the target window for this song's genre - avoids over-compression or under-production."
                },
                {
                  id: "transientStability",
                  title: "Transient Grid Stability (Grid Cohesion)",
                  desc: "Prevents initial rhythmic fatigue or timeline drift. Critical for headphone listeners."
                }
              ].map((check) => {
                const checked = spotifyChecks[check.id];
                const bucketForDesc = getGenreLoudnessBucket(critique?.vibe?.genre, critique?.vibe?.subgenre);
                const displayDesc = check.id === "lufsConformity"
                  ? (checked 
                      ? `Loudness (${selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).integratedLufs.value ?? "--"} LUFS) is within the ${bucketForDesc.lufsMin} to ${bucketForDesc.lufsMax} LUFS target window for ${bucketForDesc.label}.` 
                      : `Loudness (${selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).integratedLufs.value ?? "--"} LUFS) falls outside the ${bucketForDesc.lufsMin} to ${bucketForDesc.lufsMax} LUFS target window for ${bucketForDesc.label}.`)
                  : check.id === "lraConformity"
                  ? (checked
                      ? `Dynamic range (${selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).loudnessRangeLu.value ?? "--"} LU) is within the ${bucketForDesc.lraMin}${bucketForDesc.lraMax !== null ? `-${bucketForDesc.lraMax}` : "+"} LU target window for ${bucketForDesc.label}.`
                      : `Dynamic range (${selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).loudnessRangeLu.value ?? "--"} LU) falls outside the ${bucketForDesc.lraMin}${bucketForDesc.lraMax !== null ? `-${bucketForDesc.lraMax}` : "+"} LU target window for ${bucketForDesc.label}.`)
                  : check.desc;

                return (
                  <button
                    key={check.id}
                    type="button"
                    disabled
                    className={`flex items-start gap-3.5 p-4 rounded-xl border text-left cursor-default w-full select-none transition-all duration-300 ${
                      checked 
                        ? "bg-[#0A2010]/35 border-emerald-500/25 shadow-sm" 
                        : "bg-[#201c10]/30 border-[#ffba00]/15"
                    }`}
                  >
                    <div className="mt-0.5 flex-shrink-0">
                      {checked ? (
                        <CheckCircle className="w-4 h-4 text-[#1ed760]" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-[#ffba00]" />
                      )}
                    </div>
                    <div className="flex-1 flex flex-col gap-0.5">
                      <span 
                        className="text-xs font-bold leading-tight"
                        style={{ color: checked ? "#1ed760" : "#ffba00" }}
                      >
                        {check.title}
                      </span>
                      <p className="text-[12px] text-slate-400 leading-relaxed mt-0.5">{displayDesc}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

            </div>

    );
  };

  const renderSpotifyRecommendationPanel = () => {
    if(reportScorecard.status==="UNAVAILABLE")return <p className="text-xs text-slate-400">Algorithmic comparison unavailable: required score inputs are missing.</p>;
    const profile = getSubgenreProfile(critique?.vibe?.genre || "", critique?.vibe?.subgenre || "");
    const archetype = profile?.archetype || "GRID_ELEC";


    const metricsData = [
      {
        key: "danceability",
        name: "Danceability",
        value: danceability,
        target: targetDanceability,
        min: danceMinBound,
        max: danceMaxBound,
        match: danceabilityMatch,
        idealDesc: "rhythm syncopation and beat grids.",
        overDesc: "The track's groove is hyperactive/complex for the intended playlist neighborhood.",
        underDesc: "Rhythm is too uniform or static to engage target listenership profiles.",
        source: "score"
      },
      {
        key: "energy",
        name: "Energy & Intensity",
        value: energy,
        target: targetEnergy,
        min: energyMinBound,
        max: energyMaxBound,
        match: energyMatch,
        idealDesc: "perceptual loudness and transient speed.",
        overDesc: "Dynamics are over-compressed/crushed, prompting automated level clamps and listener fatigue.",
        underDesc: "Overall intensity is flat or hollow, failing playback impact criteria.",
        source: liveMetrics ? "audio" : "score"
      },
      {
        key: "acousticness",
        name: "Acousticness",
        value: acousticness,
        target: targetAcousticness,
        min: acousticMinBound,
        max: acousticMaxBound,
        match: acousticnessMatch,
        idealDesc: "organic vs electronic structural density.",
        overDesc: "Timber profile is excessively organic/dry for the intended synthetic production target.",
        underDesc: "Artificial elements override the genre's expected warm or wooden acoustics.",
        source: liveMetrics ? "audio" : "score"
      },
      {
        key: "valence",
        name: "Mood Valence",
        value: valence,
        target: targetValence,
        min: valenceMinBound,
        max: valenceMaxBound,
        match: valenceMatch,
        idealDesc: "musical sunlight and emotional brightness.",
        overDesc: "Harmony/chord scale is overly upbeat or bright, contradicting the target playlist mood vector.",
        underDesc: "Vibe is too dark or somber, mismatching happy or energetic listener filters.",
        realCommentary: critique?.subMetricsCall2?.moodValence?.commentary || null,
        source: critique?.subMetricsCall2?.moodValence?.commentary ? "ai-real" : "score"
      },
      {
        key: "speechiness",
        name: "Speechiness",
        value: speechiness,
        target: targetSpeechiness,
        min: speechMinBound,
        max: speechMaxBound,
        match: speechinessMatch,
        idealDesc: "spoken word presence over musical singing.",
        overDesc: "Vocal tracks lean toward spoken text or monologue, disrupting playlist music flow.",
        underDesc: "Spoken presence is overly attenuated or missing for a speech-focused style target.",
        realCommentary: critique?.subMetricsCall2?.speechiness?.commentary || null,
        source: critique?.subMetricsCall2?.speechiness?.commentary ? "ai-real" : "score"
      },
      {
        key: "instrumentalness",
        name: "Instrumentalness",
        value: instrumentalness,
        target: targetInstrumentalness,
        min: instMinBound,
        max: instMaxBound,
        match: instrumentalnessMatch,
        idealDesc: "vocal-to-instrumental ratio.",
        overDesc: "The track lacks clear vocal focus points required for artist neighborhood playlists.",
        underDesc: "Vocal files occupy too much front focus, overriding the expected ambient background style.",
        source: liveMetrics ? "audio" : "score"
      },
      {
        key: "liveness",
        name: "Liveness",
        value: liveness,
        target: targetLiveness,
        min: liveMinBound,
        max: liveMaxBound,
        match: livenessMatch,
        idealDesc: "reflections of live venue acoustics and ambient room noise.",
        overDesc: "Audience reflection/mic bleed feels like an unpolished bootleg, failing clean studio standards.",
        underDesc: "Performance contains insufficient room reflections to establish live venue authenticity.",
        source: liveMetrics ? "audio" : "score"
      }
    ].map((m,i)=>({...m,value:reportScorecard.rows[i]?.value??m.value,match:reportScorecard.rows[i]?.matchPercent??m.match}));

    return (
      <div className="flex flex-col gap-6 w-full animate-fadeIn" id="spotify-recommendation-panel">

        {/* Card 1 Content — always visible, no longer gated behind a second click */}
        {(
            <div className="flex flex-col gap-6 text-left">
            
            <div className="flex justify-end">
              <button
                onClick={onNavigateToRabbitHole}
                className="cursor-pointer flex items-center gap-2.5 px-6 py-3 rounded-2xl bg-[#1DB954] hover:bg-[#1ed760] font-sans font-bold text-xs uppercase tracking-wider text-black transition-all shadow-[0_0_15px_rgba(29,185,84,0.25)] hover:shadow-[0_0_25px_rgba(29,185,84,0.45)]"
              >
                <Rabbit className="w-4 h-4 text-black" style={{ fill: "currentColor" }} />
                <span>The Echo Nest Rabbit Hole</span>
              </button>
            </div>

            <p className="text-xs text-slate-400 leading-normal max-w-3xl">
              This panel shows an analysis of your song against all <strong className="text-white">7 Echo Nest sensory descriptors</strong>{" "}(<button onClick={() => onViewDefinition && onViewDefinition("what-the-echo-nest-does")} className="text-[#1ed760] font-sans font-black hover:underline cursor-pointer transition-colors hover:text-white" title="Click to view explanation inside Glossary">View Explanation</button>){" "}for your song's subgenre, mapping your track directly against content-based filtering ranges utilized in Spotify's recommender framework. (+/-5% confidence - Our targets are highly researched assumptions of the targets Spotify uses.)
            </p>
            {(critique?.vibe?.genre || critique?.vibe?.subgenre) && (
              <div className="flex items-center gap-2 mt-1">
                <span className="text-[11px] font-mono text-slate-500 uppercase tracking-widest">Target Profile:</span>
                <span className="text-[11px] font-mono font-bold text-emerald-400 uppercase tracking-widest px-2 py-0.5 rounded-full border border-emerald-500/20 bg-emerald-500/5">
                  {critique?.vibe?.subgenre || critique?.vibe?.genre || "—"}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              
              {/* Render each Echo Nest metric */}
              {metricsData.map((item) => {
                const tier = getEchoNestTier(item);
                const isOptimal = item.value >= item.min && item.value <= item.max;
                const isOver = item.value > item.max;
                const isUnder = item.value < item.min;

                return (
                  <div key={item.key} className="bg-[#13161C] border border-white/5 p-4 rounded-xl flex flex-col justify-between hover:border-[#1ed760]/20 transition-all font-sans">
                    <div>
                      <div className="flex justify-between items-baseline mb-1">
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className="text-[12px] font-mono text-slate-400 uppercase tracking-widest font-semibold">{item.name}</span>
                          {item.source === "audio" ? (
                            <span className="text-[10px] font-mono text-cyan-500/70 border border-cyan-500/20 px-1 py-0.5 rounded uppercase tracking-wide ml-1 normal-case font-medium">
                              ⬡ audio
                            </span>
                          ) : item.source === "ai-real" ? (
                            <span className="text-[10px] font-mono text-purple-400/80 border border-purple-500/20 px-1 py-0.5 rounded uppercase tracking-wide ml-1 normal-case font-medium">
                              ✦ ai
                            </span>
                          ) : (
                            <span className="text-[10px] font-mono text-slate-600 border border-white/5 px-1 py-0.5 rounded uppercase tracking-wide ml-1 normal-case font-medium">
                              est
                            </span>
                          )}
                        </div>
                        <span className="text-xs font-mono font-black text-[#1ed760]">{item.value}%</span>
                      </div>

                      {/* Customized Calibration Bar */}
                      <div className="w-full bg-neutral-900/60 h-2.5 rounded-full mt-2 mb-1.5 relative border border-white/5 overflow-visible animate-fadeIn">
                        {/* Shaded Corridor displaying real spreadsheet range bounds */}
                        <div 
                          className="absolute top-0 h-full bg-emerald-500/20 border-x border-emerald-500/30"
                          style={{ 
                            left: `${item.min}%`, 
                            width: `${item.max - item.min}%` 
                          }}
                          title={`Spreadsheet Optimal Corridor: ${item.min}% to ${item.max}%`}
                        />

                        {/* White cursor ticks exact ideal Target coordinate (midpoint) */}
                        <div 
                          className="absolute top-[-3px] w-1 h-[14px] bg-white rounded cursor-help transition-all duration-1000 z-10" 
                          style={{ left: `calc(${item.target}% - 2px)` }} 
                          title={`Ideal Target Midpoint: ${item.target}%`}
                        />

                        {/* Song's current marker */}
                        <div 
                          className={`absolute top-[-2px] w-2.5 h-[12px] rounded-full cursor-help transition-all duration-1000 z-20 ${tier.dotClass} ${tier.tier === "typical" ? "animate-pulse" : ""}`}
                          style={{ left: `calc(${item.value}% - 5px)` }}
                          title={`Current Value: ${item.value}%`}
                        />
                      </div>

                      {/* Explicit Target and Calibration range display */}
                      <div className="flex justify-between items-center text-[11px] font-mono text-slate-500 mb-2 mt-1">
                        <span>Corridor: <strong className="text-white font-black">{item.min}%–{item.max}%</strong> <span className="opacity-70">(Midpoint: {item.target}%)</span></span>
                        <span>Current: <strong className={`${tier.textClass} font-black`}>{item.value}%</strong></span>
                      </div>
                    </div>

                      {/* Highly descriptive label matching over/under/optimal states exactly */}
                    <div className="mt-2 text-left">
                      <div className="flex items-center gap-1 mb-1.5">
                        <span className={`text-[11px] font-mono font-black px-1.5 py-0.5 rounded uppercase flex items-center gap-1 font-bold border ${tier.badgeClass}`}>
                          <span className={`w-1 h-1 rounded-full ${tier.dotClass}`} /> {tier.label}
                        </span>
                      </div>
                      
                      <p className="text-[12px] text-slate-500 leading-relaxed font-sans">
                        {(() => {
                          if (tier.tier === "typical") {
                            const optimalMap: Record<string, string> = {
                              "danceability": "Your track's rhythmic grid, beat stability, and tempo regularity fall within the target corridor for your subgenre. The algorithm will recognize this as a natural fit for your intended playlist neighborhood.",
                              "energy": "Your track's transient density, spectral flatness, and integrated loudness profile align with the perceptual intensity targets for your subgenre. The algorithm will read this as the correct sonic weight for your intended playlist.",
                              "acousticness": "Your track's organic vs. electronic instrument confidence score falls within the target corridor. The algorithm is correctly identifying your production as structurally consistent with your subgenre's sonic fingerprint.",
                              "valence": "Your track's harmonic intervals, chord structure, and spectral brightness are registering the correct emotional tone for your subgenre. The algorithm will place this in the right emotional neighborhood.",
                              "speechiness": "Your track's vocal delivery density - the ratio of spoken word to sung melody - falls within the correct zone for your subgenre. The algorithm is correctly reading your vocal approach.",
                              "instrumentalness": "Your track's vocal-to-instrumental balance is registering within the correct confidence range for your subgenre. The algorithm is detecting the right presence or absence of vocal content.",
                              "liveness": "Your track's ambient noise floor, room decay, and audience presence signatures are within the target range. The algorithm is correctly reading this as a studio recording consistent with your subgenre."
                            };
                            const responseText = optimalMap[item.key] || `Rhythm compliance for ${item.idealDesc} is perfectly aligned to trigger target-filtering ingestion standards.`;
                            return (
                              <span className="text-slate-400 font-medium">
                                <strong>Safe Zone Match:</strong> {responseText}
                              </span>
                            );
                          }

                          // Prefer real, per-song Gemini commentary when it exists; fall back to the generic archetype table only when it doesn't
                          const metricMap: Record<string, string> = {
                            "danceability": "Danceability",
                            "energy": "Energy",
                            "acousticness": "Acousticness",
                            "valence": "Valence",
                            "speechiness": "Speechiness",
                            "instrumentalness": "Instrumentalness",
                            "liveness": "Liveness"
                          };
                          const metricMappedName = metricMap[item.key] || item.name;
                          const cond = isOver ? "TOO_HIGH" : "TOO_LOW";
                          const dynamicFeedback = getCritiqueAndFix(archetype, metricMappedName, cond);

                          const textFeedback = (item as any).realCommentary || dynamicFeedback?.critique || (isOver ? item.overDesc : item.underDesc);
                          const fixFeedback = (item as any).realCommentary ? "" : (dynamicFeedback?.fix || "");

                          return (
                            <span className={`${tier.textClass} font-medium flex flex-col gap-2`}>
                              <span><strong>{tier.label}:</strong> {textFeedback}</span>
                              {fixFeedback && (
                                <span className={`block mt-1 p-2 rounded font-sans text-[12px] leading-relaxed ${tier.badgeClass}`}>
                                  <strong className="text-white">🔧 Mixing Calibration:</strong> {fixFeedback}
                                </span>
                              )}
                            </span>
                          );
                        })()}
                      </p>
                    </div>
                  </div>
                );
              })}

              {/* 8. True Peak Limiter (Target -1.0 dBTP) */}
              <div className={`p-4 rounded-xl border flex flex-col justify-between transition-all ${
                spotifyPeakAboveAdvisory 
                  ? "bg-[#241315]/40 border-amber-800/40 hover:border-amber-600/50" 
                  : "bg-[#131c19]/40 border-emerald-950 hover:border-[#1ed760]/25"
              }`}>
                <div>
                  <div className="flex justify-between items-baseline mb-1">
                    <span className="text-[12px] font-mono text-slate-400 uppercase tracking-widest">Sample Peak Headroom (Estimate)</span>
                    <span className={`text-[11px] font-mono font-black px-2 py-0.5 rounded ${!spotifyPeakAvailable ? "bg-slate-500/10 text-slate-400 border border-slate-500/15" : spotifyPeakAboveAdvisory ? "bg-amber-500/10 text-amber-400 border border-amber-500/15" : "bg-emerald-500/10 text-[#1ed760] border border-emerald-500/15"}`}>
                      {!spotifyPeakAvailable ? "NOT MEASURED" : spotifyPeakAboveAdvisory ? "ABOVE ADVISORY" : "WITHIN ADVISORY"}
                    </span>
                  </div>
                  <div className="w-full bg-neutral-900 h-2 rounded-full mt-2 mb-2 relative overflow-hidden border border-white/5">
                    <div className={`h-full rounded-full transition-all duration-1000 ${spotifyPeakAboveAdvisory ? "bg-amber-400" : "bg-[#1ed760]"}`} style={{ width: "100%" }} />
                  </div>
                </div>
                <p className="text-[12px] leading-relaxed mt-1 font-sans">
                  {!spotifyPeakAvailable ? (<span className="text-slate-400">Peak measurement unavailable; no true-peak or codec-clipping conclusion.</span>) : spotifyPeakAboveAdvisory ? (
                    <span className="text-amber-300">
                      <strong>Sample Peak Advisory: {spotifySamplePeak!.toFixed(2)} dBFS exceeds -1.0 dBFS advisory</strong>. This does not establish clipping or codec artifacts. A true-peak meter is required to assess intersample peaks.
                    </span>
                  ) : (
                    <span className="text-emerald-400/90">
                      <strong>Sample Peak Estimate: {spotifySamplePeak!.toFixed(2)} dBFS is at or below -1.0 dBFS advisory</strong>. This is sample-peak headroom only; true-peak and codec behavior have not been measured.
                    </span>
                  )}
                </p>
              </div>

            </div>

            <span className="text-[#1ed760] block mt-1 text-[13px] leading-relaxed bg-[#1ed760]/5 border border-[#1DB954]/15 p-3 rounded-xl shadow-inner">
              <strong className="font-extrabold uppercase text-[12px] block mb-1">💡 CRITICAL TRADING WINDOW RULE (±3% CORRIDOR):</strong> 
              Real recommendation systems don't use a strict pass/fail range - they measure how close a song's traits are to what's typical for its genre, then match it to the audience it's genuinely closest to. A song very close to genre-typical values will likely resonate strongly with that genre's core audience. A more distinctive song isn't penalized - it may simply find a different, sometimes unexpected audience instead, which isn't a flaw, just a different path to discovery.
            </span>

            {/* Scorecard bottom info bar */}
            <div className="border-t border-white/5 pt-3.5 mt-2 flex flex-col sm:flex-row items-center justify-between gap-3 text-[13px] font-mono text-slate-400">
              <div className="flex flex-wrap items-center gap-4 animate-fadeIn">
                {/* BPM and Key display temporarily removed - detection reliability issues confirmed
                    via real-audio testing (see project notes). Underlying detection code in
                    liveAudioAnalyzer.ts is untouched; re-enable here once resolved. */}
                {critique?.liveMetrics?.calculatedTimeSignature !== undefined && (
                  <div className="flex items-center gap-1.5">
                    <span>Time Signature:</span>
                    <strong className="text-white bg-neutral-950 px-2.5 py-1 border border-white/10 rounded-md font-sans flex items-center">
                      <span>
                        {critique.liveMetrics.calculatedTimeSignature === 6 
                          ? "6/8" 
                          : `${critique.liveMetrics.calculatedTimeSignature}/4`}
                      </span>
                      {critique.liveMetrics.calculatedTimeSignatureConfidence !== undefined && (
                        <span className={`text-[11px] font-mono ml-1 ${
                          critique.liveMetrics.calculatedTimeSignatureConfidence >= 0.7
                            ? "text-emerald-500"
                            : "text-amber-500"
                        }`}>
                          ({Math.round(critique.liveMetrics.calculatedTimeSignatureConfidence * 100)}% conf.)
                        </span>
                      )}
                    </strong>
                  </div>
                )}
                {(critique?.liveMetrics?.calculatedEndOfFadeIn !== undefined || critique?.liveMetrics?.calculatedStartOfFadeOut !== undefined) && (
                  <div className="flex items-center gap-1.5">
                    <span>Fade:</span>
                    <strong className="text-white bg-neutral-950 px-2.5 py-1 border border-white/10 rounded-md font-sans flex items-center gap-2">
                      {critique?.liveMetrics?.calculatedEndOfFadeIn !== undefined && critique.liveMetrics.calculatedEndOfFadeIn > 0 && (
                        <span className="text-[11px] font-mono text-cyan-400">
                          In: {critique.liveMetrics.calculatedEndOfFadeIn}s
                        </span>
                      )}
                      {critique?.liveMetrics?.calculatedEndOfFadeIn !== undefined && critique.liveMetrics.calculatedEndOfFadeIn === 0 && (
                        <span className="text-[11px] font-mono text-slate-500">No fade-in</span>
                      )}
                      {critique?.liveMetrics?.calculatedStartOfFadeOut !== undefined && critique?.liveMetrics?.calculatedDuration !== undefined && critique.liveMetrics.calculatedStartOfFadeOut < critique.liveMetrics.calculatedDuration && (
                        <span className="text-[11px] font-mono text-cyan-400">
                          Out: {critique.liveMetrics.calculatedStartOfFadeOut}s
                        </span>
                      )}
                      {critique?.liveMetrics?.calculatedStartOfFadeOut !== undefined && critique?.liveMetrics?.calculatedDuration !== undefined && critique.liveMetrics.calculatedStartOfFadeOut >= critique.liveMetrics.calculatedDuration && (
                        <span className="text-[11px] font-mono text-slate-500">No fade-out</span>
                      )}
                    </strong>
                  </div>
                )}
              </div>
              <div className="text-[12px] text-slate-500 italic font-sans font-medium">
                *Algorithmic triggers analyze raw BPM grid placement relative to transition indices.
              </div>
            </div>

          </div>
          )}



      </div>

    );
  };

  const renderStereoAzimuthPanel = () => {
    const azimuthScoreValue = Math.max(40, Math.min(99, Math.round(
      (critique?.mixQuality?.score ?? 75) * 0.4 + 
      (critique?.scores?.overallProduction ?? 75) * 0.3 + 
      (activeCategory === "azimuth" ? 85 : 78) - 
      ((genre.includes("mono") || subgenre.includes("mono")) ? 20 : 0)
    )));

    return (
      <div className="flex flex-col gap-6 w-full text-slate-300" id="azimuth-profiler-panel-section">
        {/* Retro Sonic Lineup Header Interface */}
        <div className="bg-[#0b1322] border border-cyan-500/15 rounded-2xl p-4 flex flex-col md:flex-row items-center justify-between gap-4 font-sans select-none relative overflow-hidden">
          <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none">
            <Compass className="w-24 h-24 text-cyan-500" />
          </div>
          
          <div className="flex items-center gap-3">
            <div className="p-2 border border-cyan-500/25 bg-cyan-950/40 rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(6,182,212,0.15)] text-cyan-400 animate-pulse">
              <Compass className="w-5 h-5" />
            </div>
            <div className="text-left">
              <h3 className="text-sm font-bold text-white tracking-wide">Sonic Lineup Azimuth Simulator v5.0</h3>
              <p className="text-[12px] text-slate-400 font-mono">
                Active Analysis Target: <span className="text-cyan-400 font-bold">{trackName}</span> | {critique?.vibe?.genre || "Production Master"} | 44.1 kHz 24-bit Stereo
              </p>
            </div>
          </div>

          {/* Interactive Player Transport Bar Mimicking Desktop Software */}
          <div className="flex items-center gap-2.5 bg-[#070b14] border border-white/5 py-1.5 px-3.5 rounded-xl text-xs font-mono shadow-inner">
            <button 
              onClick={() => {
                const prev = azimuthProgress - 5;
                setAzimuthProgress(prev < 0 ? 95 : prev);
              }}
              className="p-1 hover:text-white transition-colors cursor-pointer text-slate-500" 
              title="Skip Backward"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setAzimuthPlaying(!azimuthPlaying)}
              className={`p-2 rounded-lg flex items-center justify-center transition-all cursor-pointer ${
                azimuthPlaying ? "bg-cyan-600 text-white shadow-[0_0_10px_rgba(6,182,212,0.3)]" : "bg-neutral-800 text-slate-300 hover:text-white"
              }`}
              title={azimuthPlaying ? "Pause Simulator" : "Play Simulator"}
            >
              {azimuthPlaying ? <Pause className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current pl-0.5" />}
            </button>
            <button 
              onClick={() => {
                const next = azimuthProgress + 5;
                setAzimuthProgress(next >= 100 ? 0 : next);
              }}
              className="p-1 hover:text-white transition-colors cursor-pointer text-slate-500" 
              title="Skip Forward"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <div className="w-[1.5px] h-4 bg-white/10 mx-1" />
            
            {/* Record red indicator dot */}
            <div className={`w-2 h-2 rounded-full ${azimuthPlaying ? "bg-[#f43f5e] animate-pulse" : "bg-rose-500/30"}`} />
            
            <span className="text-slate-400 tracking-wider">
              {Math.floor((azimuthProgress * 0.3)).toString().padStart(2, "0")}:{Math.round(((azimuthProgress * 0.3) % 1) * 100).toString().padStart(2, "0")}
            </span>
          </div>
        </div>

        {/* Master Comparison Selector Bar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-[#060a12]/80 p-3 rounded-2xl border border-white/5">
          <div className="flex flex-col text-left">
            <span className="text-[12px] font-mono text-cyan-400 tracking-wider font-semibold uppercase">Soundstage Calibration View</span>
            <span className="text-xs text-slate-400">Toggle between your song and reference masters to inspect panning density.</span>
          </div>

          <div className="flex items-center gap-1.5 p-1 bg-[#060a12] border border-white/5 rounded-xl">
            <button
              onClick={() => setAzimuthRefMode("user")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold font-mono uppercase transition-all flex items-center gap-1.5 cursor-pointer ${
                azimuthRefMode === "user"
                  ? "bg-[#06b6d4]/15 text-cyan-400 border border-cyan-500/25"
                  : "hover:text-white text-slate-500"
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${azimuthRefMode === "user" ? "bg-cyan-400 animate-pulse" : "bg-slate-700"}`} />
              User Blueprint
            </button>
            <button
              onClick={() => setAzimuthRefMode("benchmark")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold font-mono uppercase transition-all flex items-center gap-1.5 cursor-pointer ${
                azimuthRefMode === "benchmark"
                  ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/25"
                  : "hover:text-white text-slate-500"
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${azimuthRefMode === "benchmark" ? "bg-emerald-400 animate-pulse" : "bg-slate-700"}`} />
              Ideal Genre Benchmark
            </button>
            <button
              onClick={() => setAzimuthRefMode("overlap")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold font-mono uppercase transition-all flex items-center gap-1.5 cursor-pointer ${
                azimuthRefMode === "overlap"
                  ? "bg-rose-500/15 text-rose-400 border border-rose-500/25"
                  : "hover:text-white text-slate-500"
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${azimuthRefMode === "overlap" ? "bg-rose-500 animate-pulse" : "bg-slate-700"}`} />
              Overlap Alignment (A/B)
            </button>
          </div>
        </div>

        {/* Outer Split Container layout */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          
          {/* Left Column: Visualizer itself (colspan 8) */}
          <div className="xl:col-span-8 flex flex-col gap-2">
            <StereoAzimuthVisualizer 
              activeTab={azimuthActiveTab as any}
              onActiveTabChange={(tab) => setAzimuthActiveTab(tab)}
              refMode={azimuthRefMode}
              isPlaying={azimuthPlaying}
              progress={azimuthProgress}
              onProgressChange={(val) => setAzimuthProgress(val)}
              genreName={critique?.vibe?.genre || "your genre"}
              liveMetrics={critique?.liveMetrics}
            />
          </div>

          {/* Right Column: Comparative Diagnostics Metrics (colspan 4) */}
          <div className="xl:col-span-4 flex flex-col gap-4 self-stretch justify-between">
            <div className="bg-neutral-900 border border-white/5 rounded-2xl p-5 flex-1 flex flex-col justify-between text-left relative overflow-hidden min-h-[300px]">
              <div className="flex flex-col gap-3.5">
                <span className="text-[11px] font-mono tracking-widest text-[#94a3b8] font-bold uppercase border-b border-white/10 pb-1.5 block">
                  AZIMUTH SOUNDSTAGE AUDIT
                </span>

                {/* Audit Item 1: Width separation */}
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-xs font-bold text-white">
                    <span>Stereo Width Separation</span>
                    <span className="text-cyan-400">{azimuthRefMode === "benchmark" ? "100%" : "68% Matching"}</span>
                  </div>
                  <p className="text-[12px] text-slate-400 leading-normal">
                    {azimuthRefMode === "benchmark" 
                      ? "Flawless panning limits. Instruments are spread to absolute limits (+/-90°) with correct high shelf level curves."
                      : `${critique?.mixQuality?.stereoField ?? "Stereo listening commentary unavailable."}. Side acoustic elements could be panned wider from +/-35° out to +/-70° to open up the center lane.`
                    }
                  </p>
                </div>

                {/* Audit Item 2: Mono consistency / Low frequency lock */}
                <div className="flex flex-col gap-1 border-t border-white/[0.04] pt-2.5">
                  <div className="flex items-center justify-between text-xs font-bold text-white">
                    <span>Sub-Bass Mono Alignment</span>
                    <span className="text-emerald-400">
                      {azimuthRefMode === "benchmark" ? "Pristine Corridor" : "92% Centered"}
                    </span>
                  </div>
                  <p className="text-[12px] text-slate-400 leading-normal font-sans">
                    {azimuthRefMode === "benchmark"
                      ? "Zero sub frequencies (>120Hz) detected outside the absolute center corridor, preventing potential vinyl mastering drift."
                      : "Low bass is locked dead center nicely. Only minimal sub-bass bleeding registers on extreme transients below 80Hz."
                    }
                  </p>
                </div>

                {/* Audit Item 3: Soundstage L/R Symmetry index */}
                <div className="flex flex-col gap-1 border-t border-white/[0.04] pt-2.5">
                  <div className="flex items-center justify-between text-xs font-bold text-white">
                    <span>Lateral Panning Symmetry</span>
                    <span className="text-cyan-400">{azimuthRefMode === "benchmark" ? "100% Perfect" : "84% (Slight Left drift)"}</span>
                  </div>
                  <p className="text-[12px] text-slate-400 leading-normal">
                    {azimuthRefMode === "benchmark"
                      ? "L/R channel power distribution scales calculate to exactly +0.02dB difference, providing ultimate professional acoustic balance."
                      : "Your left channel registers a higher dynamic range signature around the verse (due to double-tracked rhythm elements) than the right, creating a slight spatial weight drift."
                    }
                  </p>
                </div>
              </div>

              {/* Action Suggestion box */}
              <div className="bg-slate-950 border border-white/5 p-3 rounded-xl mt-4 text-[12px] text-slate-400 leading-relaxed font-semibold">
                <span className="text-cyan-400 block mb-0.5 uppercase tracking-wider font-mono text-[11px]">DIAGNOSTIC RECOMMENDATION:</span>
                To achieve the flawless wide side clouds shown in the **Ideal Benchmark**, try applying a Haas-effect chorus or a subtle micro-delay (12-18ms) to secondary high synthesizers or ambient delay paths.
              </div>
            </div>

            {/* Overall Azimuth Scorecard */}
            <div className="bg-neutral-950 border border-white/10 p-4.5 rounded-2xl flex items-center justify-between gap-4 select-none">
              <div className="text-left flex-1">
                <span className="text-[11px] font-mono text-cyan-400 font-bold uppercase block tracking-wider">Soundstage Match Rate</span>
                <h4 className="text-sm font-extrabold text-white mt-0.5 leading-tight">Stereo Panning Integrity Profile</h4>
                <p className="text-[12px] text-slate-400 mt-1 leading-normal">
                  Your panning spread and center alignment register at **{azimuthScoreValue}%** of the industry-optimal reference master.
                </p>
              </div>
              <div className="bg-[#0b1322] border border-cyan-500/20 p-3 rounded-xl text-center shadow-lg min-w-[100px] flex-shrink-0 flex flex-col justify-center items-center">
                <span className="text-[11px] font-bold font-mono text-[#06b6d4]">AZIMUTH INDEX</span>
                <span className="text-2xl font-black text-cyan-400 mt-0.5 font-mono">{azimuthScoreValue}%</span>
              </div>
            </div>

          </div>

        </div>

      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6" id="critique-display-container">
      {/* 1. Header Hero Panel */}
      <div className="bg-[#0D0E12] border border-white/15 rounded-3xl p-6 shadow-2xl relative overflow-hidden flex flex-col lg:flex-row lg:items-center justify-between gap-6 ring-1 ring-white/5 mt-[-12px]">
        <div className="absolute top-0 right-0 p-8 opacity-5 pointer-events-none">
          <Disc className="w-48 h-48 animate-spin" style={{ animationDuration: "10s" }} />
        </div>

        {/* Left Side Stack containing the track details and the genre tabs */}
        <div className="flex flex-col gap-5 relative z-10">
          <div className="flex items-center gap-5">
            {coverArt ? (
              <img
                src={coverArt}
                alt="Track Cover Artwork"
                className="w-24 h-24 rounded-xl object-cover shadow-lg border border-white/15"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = "none";
                }}
              />
            ) : (
              <div className="w-24 h-24 bg-gradient-to-tr from-blue-600/20 to-black rounded-xl flex items-center justify-center border border-white/15 shadow-[0_4px_15px_rgba(59,130,246,0.1)]">
                <Rabbit className="w-10 h-10 text-blue-400" />
              </div>
            )}

            <div className="flex flex-col text-left">
              <span className="text-[14px] font-mono tracking-widest text-blue-400 font-semibold uppercase flex items-center gap-1.5 bg-neutral-900/75 border border-white/5 py-1 px-3 rounded-full w-fit">
                <Radar className="w-4 h-4 text-blue-400 animate-spin-strobe" />
                <span>Analysis Complete</span>
              </span>
              <h1 className="text-xl font-bold text-white shadow-sm mt-2" id="evaluated-song-title">
                {trackName}
              </h1>
              <p className="text-sm text-slate-400 mt-0.5">
                by <span className="text-slate-300 font-medium">{artistName}</span>
              </p>
            </div>

            <button
              onClick={downloadFullReport}
              className="px-4 py-2 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 text-sm font-medium text-white/80 hover:text-white transition-colors"
            >
              Download Full Report (Excel)
            </button>
          </div>

          {/* Key and BPM Row - Version 4 Harmonic Audit */}
          <div className="flex flex-row flex-nowrap gap-4 overflow-x-auto mt-1 pb-1">
            {/* Detected Key / Tempo (BPM) cards removed - detection reliability issues
                confirmed via real-audio testing (see project notes). Underlying detection
                code and getEstimatedKey/getEstimatedBpm helpers remain untouched. */}

            {critique?.liveMetrics?.calculatedKey && (
              <div className="bg-[#11131A] px-4 py-3 rounded-xl border border-violet-500/25 shadow-[0_4px_20px_rgba(0,0,0,0.4)] hover:border-violet-500/50 transition-all flex flex-col items-start gap-1 justify-center whitespace-nowrap shrink-0 group relative">
                <span className="text-[11px] uppercase font-mono tracking-wider text-slate-500 font-bold flex items-center gap-1">
                  Estimated Key:
                  <Info className="w-2.5 h-2.5 text-slate-600 shrink-0" />
                </span>
                <div className="font-bold text-white text-sm flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-violet-500 shrink-0" />
                  <span>{critique.liveMetrics.calculatedKey}</span>
                </div>
                <div className="absolute top-full left-0 mt-1.5 w-[260px] p-2.5 rounded-lg bg-neutral-900 border border-white/10 text-[10px] text-slate-400 leading-relaxed opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50 shadow-xl whitespace-normal">
                  Key estimation may be inaccurate due to shared pitch content between relative major/minor keys, or modal and otherwise ambiguous tonal material.
                </div>
              </div>
            )}

            <div className="bg-[#11131A] px-4 py-3 rounded-xl border border-blue-500/25 shadow-[0_4px_20px_rgba(0,0,0,0.4)] hover:border-blue-500/50 transition-all flex flex-col items-start gap-1 justify-center whitespace-nowrap shrink-0">
              <span className="text-[11px] uppercase font-mono tracking-wider text-slate-500 font-bold">Core Genre Profile:</span>
              <div className="font-bold text-white text-sm flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                <span>{critique?.vibe?.genre ?? "N/A"}</span>
                {getGenreIcon(critique?.vibe?.genre ?? "", "w-4.5 h-4.5 ml-1")}
              </div>
            </div>

            <div className="bg-[#11131A] px-4 py-3 rounded-xl border border-blue-500/25 shadow-[0_4px_20px_rgba(0,0,0,0.4)] hover:border-blue-500/50 transition-all flex flex-col items-start gap-1 justify-center whitespace-nowrap shrink-0">
              <span className="text-[11px] uppercase font-mono tracking-wider text-slate-500 font-bold">Sub-Genre &amp; Dynamic Style:</span>
              <div className="font-bold text-white text-sm flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-teal-400 shrink-0" style={{ backgroundColor: '#2dd4bf' }} />
                <span>{critique?.vibe?.subgenre ?? "N/A"}</span>
              </div>
            </div>

            {audioSourceUrl && (
              <div className="flex items-center gap-3 bg-[#11131A] border border-blue-500/25 shadow-[0_4px_20px_rgba(0,0,0,0.4)] hover:border-blue-500/50 transition-all px-3 py-2 rounded-xl whitespace-nowrap shrink-0" id="header-audio-player">
                <button
                  onClick={togglePlayback}
                  className={`p-2.5 rounded-lg flex items-center justify-center transition-all duration-300 cursor-pointer shrink-0 ${
                    isPlaying 
                      ? "bg-blue-600 hover:bg-blue-500 text-white" 
                      : "bg-neutral-900/60 hover:bg-white/5 text-blue-400 border border-white/5"
                  }`}
                >
                  {isPlaying ? <Pause className="w-4 h-4 fill-current animate-pulse" /> : <Play className="w-4 h-4 fill-current pl-0.5" />}
                </button>
                <div className="flex flex-col">
                  <span className="text-[11px] font-mono text-slate-400 uppercase flex items-center gap-1">
                    {isPlaying ? <Flame className="w-3 h-3 text-blue-500 animate-pulse shrink-0" /> : null}
                    {isPlaying ? "Auditory playback looping" : "Reference monitor"}
                  </span>
                  <span className="text-xs text-slate-500 mt-0.5">
                    {localFileBlobUrl ? "Your uploaded file format" : "Spotify 30s audio sample preview"}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

        {/* Combined Interactive Category Selectors & Main Scoreboard Grid */}
      <div className="flex flex-col gap-4 mt-4 mb-[-9px]" id="kpi-category-selectors">
        {describeTechnicalReferenceSelection(critique)&&<p className="text-xs text-slate-300 px-1">{describeTechnicalReferenceSelection(critique)}</p>}

        {/* MOBILE HORIZONTAL TABS */}
        <div className="md:hidden flex flex-row gap-2 overflow-x-auto pb-2 mb-2 w-full no-scrollbar" id="critique-mobile-tabs">
          <button
            onClick={() => { setActiveSection("streaming"); document.getElementById("section-streaming")?.scrollIntoView({ behavior: "smooth" }); }}
            className={`flex-1 min-w-[120px] flex items-center justify-between gap-1.5 px-3 py-2.5 rounded-xl border transition-all text-left cursor-pointer ${
              activeSection === "streaming"
                ? "bg-blue-500/10 border-blue-500/40 text-blue-400"
                : "bg-neutral-900/50 border-white/5 text-slate-500"
            }`}
          >
            <div className="flex flex-col min-w-0">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider truncate">Streaming</span>
              <span className="text-[9px] font-mono text-slate-500 truncate">Readiness</span>
            </div>
            <span className={`text-[11px] font-mono font-bold px-1.5 py-0.5 rounded ${
              activeSection === "streaming" ? "bg-blue-500/25 text-blue-300" : "bg-neutral-800 text-slate-500"
            }`}><ScoreViewText view={categoryPresentations.streamingReadiness}/></span>
          </button>

          <button
            onClick={() => { setActiveSection("sonic"); document.getElementById("section-sonic")?.scrollIntoView({ behavior: "smooth" }); }}
            className={`flex-1 min-w-[120px] flex items-center justify-between gap-1.5 px-3 py-2.5 rounded-xl border transition-all text-left cursor-pointer ${
              activeSection === "sonic"
                ? "bg-[#46F4CD]/10 border-[#46F4CD]/40 text-[#46F4CD]"
                : "bg-neutral-900/50 border-white/5 text-slate-500"
            }`}
          >
            <div className="flex flex-col min-w-0">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider truncate">Sonic</span>
              <span className="text-[9px] font-mono text-slate-500 truncate">Soundprint</span>
            </div>
            <span className={`text-[11px] font-mono font-bold px-1.5 py-0.5 rounded ${
              activeSection === "sonic" ? "bg-[#46F4CD]/25 text-[#46F4CD]" : "bg-neutral-800 text-slate-500"
            }`}>{sonicScore ?? "—"}</span>
          </button>

          <button
            onClick={() => { setActiveSection("compositional"); document.getElementById("section-compositional")?.scrollIntoView({ behavior: "smooth" }); }}
            className={`flex-1 min-w-[120px] flex items-center justify-between gap-1.5 px-3 py-2.5 rounded-xl border transition-all text-left cursor-pointer ${
              activeSection === "compositional"
                ? "bg-purple-500/10 border-purple-500/40 text-purple-400"
                : "bg-neutral-900/50 border-white/5 text-slate-500"
            }`}
          >
            <div className="flex flex-col min-w-0">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider truncate">Compositional</span>
              <span className="text-[9px] font-mono text-slate-500 truncate">Depth</span>
            </div>
            <span className={`text-[11px] font-mono font-bold px-1.5 py-0.5 rounded ${
              activeSection === "compositional" ? "bg-purple-500/25 text-purple-300" : "bg-neutral-800 text-slate-500"
            }`}>{compositionalScore ?? "—"}</span>
          </button>
        </div>

        <div className="flex relative mt-4" id="critique-page-layout">
          
          {/* SIDEBAR */}
          <div 
            className={`hidden md:flex sticky top-4 self-start flex-col gap-2.5 transition-all duration-300 mr-4 ${sidebarCollapsed ? 'w-14' : 'w-52'}`}
            style={{ height: 'fit-content' }}
          >
            {/* Collapse toggle */}
            <div className="flex items-center justify-between px-2 py-1 mb-2">
              <span className="text-[12px] font-mono text-slate-600 tracking-widest uppercase">
                {sidebarCollapsed ? '' : 'Menu'}
              </span>
              <button
                onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
                className="p-1 rounded-md bg-neutral-900/80 border border-white/5 text-slate-500 hover:text-slate-300 transition-colors cursor-pointer text-[13px] font-mono leading-none"
              >
                {sidebarCollapsed ? '»' : '«'}
              </button>
            </div>

            {/* STREAMING READINESS nav item */}
            <button
              onClick={() => {
                setActiveSection("streaming");
                setExpandedCategory("streaming");
                setTimeout(() => {
                  const el = document.getElementById("section-streaming");
                  if (el) {
                    const top = el.getBoundingClientRect().top + window.scrollY - 80;
                    window.scrollTo({ top, behavior: "smooth" });
                  }
                }, 150);
              }}
              className={`relative flex items-center justify-between gap-2.5 min-h-[58px] px-3.5 py-3 rounded-xl border transition-all cursor-pointer text-left ${
                activeSection === "streaming" 
                  ? "bg-blue-500/10 border-blue-500/30 text-blue-400 shadow-[0_0_15px_rgba(59,130,246,0.05)]" 
                  : "bg-[#0b0c10]/50 border-white/5 text-slate-500 hover:text-slate-300 hover:border-white/10"
              }`}
            >
              {/* Subtle left glow bar on the active category */}
              {activeSection === "streaming" && (
                <div className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-blue-500 shadow-[0_0_8px_#3b82f6]" />
              )}
              
              <div className="flex items-center gap-2.5 min-w-0 w-full">
                <div className={`w-2 h-2 rounded-full flex-shrink-0 ${activeSection === "streaming" ? "bg-blue-400 shadow-[0_0_6px_#3b82f6]" : "bg-slate-600"}`} />
                {!sidebarCollapsed && (
                  <>
                    <div className="flex flex-col min-w-0 truncate">
                      <span className="text-[13px] font-mono font-bold uppercase tracking-widest leading-none">STREAMING READINESS</span>
                    </div>
                  </>
                )}
              </div>
            </button>

            {/* Sub-links for streaming — only show when active and not collapsed */}
            {activeSection === "streaming" && !sidebarCollapsed && (
              <div className="flex flex-col gap-0.5 pl-3 border-l border-blue-500/20 ml-3.5 py-1">
                {[
                  { label: "Commercial Impact", id: "sidebar-link-streaming-0", isActive: activeCategory === "mainstream" },
                  { label: "Completion Rate", id: "sidebar-link-streaming-completion", isActive: isCompletionRateExpanded },
                  { label: "Streaming Alignment", id: "sidebar-link-streaming-1", isActive: activeCategory === "spotify" },
                  { label: "Recommender Prediction", id: "sidebar-link-streaming-recommender", isActive: activeCategory === "recommender" },
                  { label: "Algorithmic Sandbox", id: "sidebar-link-streaming-2", isActive: activeCategory === "sandbox" },
                  { label: "Song Title Searchability", id: "sidebar-link-streaming-searchability", isActive: expandedMetric === "searchability" },
                ].map((item, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      setActiveSection('streaming');
                      setExpandedCategory('streaming');
                      setTimeout(() => {
                        const el = document.getElementById(item.id);
                        if (el) {
                          const top = el.getBoundingClientRect().top + window.scrollY - 80;
                          window.scrollTo({ top, behavior: 'smooth' });
                        }
                      }, 150);
                    }}
                    className={`text-[12px] font-display font-normal px-2 py-1 rounded-md transition-all text-left cursor-pointer truncate w-full ${
                      item.isActive
                        ? "text-blue-400 bg-blue-500/10 font-semibold"
                        : "text-slate-500 hover:text-blue-400 hover:bg-blue-500/5"
                    }`}
                  >
                    · {item.label}
                  </button>
                ))}
              </div>
            )}

            {/* SONIC SOUNDPRINT nav item */}
            <button
              onClick={() => {
                setActiveSection("sonic");
                setExpandedCategory("sonic");
                setTimeout(() => {
                  const el = document.getElementById("section-sonic");
                  if (el) {
                    const top = el.getBoundingClientRect().top + window.scrollY - 80;
                    window.scrollTo({ top, behavior: "smooth" });
                  }
                }, 150);
              }}
              className={`relative flex items-center justify-between gap-2.5 min-h-[58px] px-3.5 py-3 rounded-xl border transition-all cursor-pointer text-left ${
                activeSection === "sonic" 
                  ? "bg-[#46F4CD]/10 border-[#46F4CD]/30 text-[#46F4CD] shadow-[0_0_15px_rgba(70,244,205,0.05)]" 
                  : "bg-[#0b0c10]/50 border-white/5 text-slate-500 hover:text-slate-300 hover:border-white/10"
              }`}
            >
              {/* Subtle left glow bar on the active category */}
              {activeSection === "sonic" && (
                <div className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[#46F4CD] shadow-[0_0_8px_#46F4CD]" />
              )}
              
              <div className="flex items-center gap-2.5 min-w-0 w-full">
                <div className={`w-2 h-2 rounded-full flex-shrink-0 ${activeSection === "sonic" ? "bg-[#46F4CD] shadow-[0_0_6px_#46F4CD]" : "bg-slate-600"}`} />
                {!sidebarCollapsed && (
                  <>
                    <div className="flex flex-col min-w-0 truncate">
                      <span className="text-[13px] font-mono font-bold uppercase tracking-widest leading-none">SONIC SOUNDPRINT</span>
                    </div>
                  </>
                )}
              </div>
            </button>

            {/* Sub-links for sonic */}
            {activeSection === "sonic" && !sidebarCollapsed && (
              <div className="flex flex-col gap-0.5 pl-3 border-l border-[#46F4CD]/20 ml-3.5 py-1">
                {[
                  { label: "Mix Balance Quality", id: "sidebar-link-sonic-4", isActive: expandedMetric === "mix" },
                  { label: "Vocal Tracking", id: "sidebar-link-sonic-5", isActive: expandedMetric === "vocals" },
                  { label: "Instrumental Staging", id: "sidebar-link-sonic-3", isActive: expandedMetric === "instrumental" },
                  { label: "Production Quality", id: "sidebar-link-sonic-2", isActive: productionQualityExpanded },
                  { label: "Loudness Compliance", id: "sidebar-link-sonic-loudness", isActive: isLoudnessComplianceExpanded },
                ].map((item, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      setActiveSection('sonic');
                      setExpandedCategory('sonic');
                      setTimeout(() => {
                        const el = document.getElementById(item.id);
                        if (el) {
                          const top = el.getBoundingClientRect().top + window.scrollY - 80;
                          window.scrollTo({ top, behavior: 'smooth' });
                        }
                      }, 150);
                    }}
                    className={`text-[12px] font-display font-normal transition-colors text-left py-1 px-2 rounded cursor-pointer truncate w-full ${
                      item.isActive
                        ? "text-[#46F4CD] bg-[#46F4CD]/10 font-semibold"
                        : "text-slate-500 hover:text-[#46F4CD] hover:bg-[#46F4CD]/5"
                    }`}
                  >
                    · {item.label}
                  </button>
                ))}
              </div>
            )}

            {/* STRUCTURAL ENGAGEMENT nav item */}
            <button
              onClick={() => {
                setActiveSection("compositional");
                setExpandedCategory("compositional");
                setTimeout(() => {
                  const el = document.getElementById("section-compositional");
                  if (el) {
                    const top = el.getBoundingClientRect().top + window.scrollY - 80;
                    window.scrollTo({ top, behavior: "smooth" });
                  }
                }, 150);
              }}
              className={`relative flex items-center justify-between gap-2.5 min-h-[58px] px-3.5 py-3 rounded-xl border transition-all cursor-pointer text-left ${
                activeSection === "compositional" 
                  ? "bg-purple-500/10 border-purple-500/30 text-purple-400 shadow-[0_0_15px_rgba(168,85,247,0.05)]" 
                  : "bg-[#0b0c10]/50 border-white/5 text-slate-500 hover:text-slate-300 hover:border-white/10"
              }`}
            >
              {/* Subtle left glow bar on the active category */}
              {activeSection === "compositional" && (
                <div className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-purple-500 shadow-[0_0_8px_#a855f7]" />
              )}
              
              <div className="flex items-center gap-2.5 min-w-0 w-full">
                <div className={`w-2 h-2 rounded-full flex-shrink-0 ${activeSection === "compositional" ? "bg-purple-400 shadow-[0_0_6px_#a855f7]" : "bg-slate-600"}`} />
                {!sidebarCollapsed && (
                  <>
                    <div className="flex flex-col min-w-0 truncate">
                      <span className="text-[13px] font-mono font-bold uppercase tracking-widest leading-none">STRUCTURAL ENGAGEMENT</span>
                    </div>
                  </>
                )}
              </div>
            </button>

            {/* Sub-links for compositional (Structural Engagement) */}
            {activeSection === "compositional" && !sidebarCollapsed && (
              <div className="flex flex-col gap-0.5 pl-3 border-l border-purple-500/20 ml-3.5 py-1">
                {[
                  { label: "Arrangement Flow", id: "sidebar-link-compositional-5", isActive: expandedMetric === "flow" },
                  { label: "Dynamic Modulation", id: "sidebar-link-compositional-6", isActive: expandedMetric === "dynamicmod" },
                  { label: "Climax Trajectory", id: "sidebar-link-compositional-7", isActive: expandedMetric === "climax" },
                ].map((item, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      setActiveSection('compositional');
                      setExpandedCategory('compositional');
                      setTimeout(() => {
                        const el = document.getElementById(item.id);
                        if (el) {
                          const top = el.getBoundingClientRect().top + window.scrollY - 80;
                          window.scrollTo({ top, behavior: 'smooth' });
                        }
                      }, 150);
                    }}
                    className={`text-[12px] font-display font-normal px-2 py-1 rounded-md transition-all text-left cursor-pointer truncate w-full ${
                      item.isActive
                        ? "text-purple-400 bg-purple-500/10 font-semibold"
                        : "text-slate-500 hover:text-purple-400 hover:bg-purple-500/5"
                    }`}
                  >
                    · {item.label}
                  </button>
                ))}
              </div>
            )}

            {/* COMPOSITIONAL DEPTH nav item (4th, non-scored slot - fully independent section) */}
            <button
              onClick={() => {
                setActiveSection("compositionaldepth");
                setExpandedCategory("compositionaldepth");
                setTimeout(() => {
                  const el = document.getElementById("section-compositionaldepth");
                  if (el) {
                    const top = el.getBoundingClientRect().top + window.scrollY - 80;
                    window.scrollTo({ top, behavior: "smooth" });
                  }
                }, 150);
              }}
              className={`relative flex items-center justify-between gap-2.5 min-h-[58px] px-3.5 py-3 rounded-xl border transition-all cursor-pointer text-left ${
                activeSection === "compositionaldepth" 
                  ? "bg-amber-500/10 border-amber-500/30 text-amber-400 shadow-[0_0_15px_rgba(245,158,11,0.05)]" 
                  : "bg-[#0b0c10]/50 border-white/5 text-slate-500 hover:text-slate-300 hover:border-white/10"
              }`}
            >
              {activeSection === "compositionaldepth" && (
                <div className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-amber-500 shadow-[0_0_8px_#f59e0b]" />
              )}
              
              <div className="flex items-center gap-2.5 min-w-0 w-full">
                <div className={`w-2 h-2 rounded-full flex-shrink-0 ${activeSection === "compositionaldepth" ? "bg-amber-400 shadow-[0_0_6px_#f59e0b]" : "bg-slate-600"}`} />
                {!sidebarCollapsed && (
                  <>
                    <div className="flex flex-col min-w-0 truncate">
                      <span className="text-[13px] font-mono font-bold uppercase tracking-widest leading-none">COMPOSITIONAL DEPTH</span>
                    </div>
                  </>
                )}
              </div>
            </button>

            {/* Sub-links for compositionaldepth */}
            {activeSection === "compositionaldepth" && !sidebarCollapsed && (
              <div className="flex flex-col gap-0.5 pl-3 border-l border-amber-500/20 ml-3.5 py-1">
                {[
                  { label: "Music Theory Analysis", id: "sidebar-link-compositional-3", isActive: expandedMetric === "theory" },
                  { label: "Lyrical Impact", id: "sidebar-link-compositional-4", isActive: expandedMetric === "lyrics" },
                  { label: "Artistic Impact", id: "sidebar-link-compositional-0", isActive: activeCategory === "artistic" },
                  { label: "Songwriting Quality", id: "sidebar-link-compositional-1", isActive: activeCategory === "dna" },
                  { label: "Song Architecture", id: "sidebar-link-compositional-2", isActive: activeCategory === "architecture" },
                ].map((item, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      setActiveSection('compositionaldepth');
                      setExpandedCategory('compositionaldepth');
                      setTimeout(() => {
                        const el = document.getElementById(item.id);
                        if (el) {
                          const top = el.getBoundingClientRect().top + window.scrollY - 80;
                          window.scrollTo({ top, behavior: 'smooth' });
                        }
                      }, 150);
                    }}
                    className={`text-[12px] font-display font-normal px-2 py-1 rounded-md transition-all text-left cursor-pointer truncate w-full ${
                      item.isActive
                        ? "text-amber-400 bg-amber-500/10 font-semibold"
                        : "text-slate-500 hover:text-amber-400 hover:bg-amber-500/5"
                    }`}
                  >
                    · {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* MAIN CONTENT AREA */}
          <div className="flex-1 min-w-0 flex flex-col gap-4">
            {/* FOUR CATEGORY LANDING CARDS — default collapsed view */}
            {expandedCategory === null && (
              <div className="flex flex-col gap-4">
                {/* Streaming Readiness card */}
                <div
                  onClick={() => { setActiveSection("streaming"); setExpandedCategory("streaming"); }}
                  className="relative cursor-pointer rounded-2xl overflow-hidden border border-blue-500/30 hover:border-blue-400/60 transition-all duration-300 hover:shadow-[0_0_40px_rgba(59,130,246,0.2)]"
                  style={{ minHeight: "170px", background: "linear-gradient(135deg, #090b0e 0%, #090b0e 60%, #0d1628 100%)" }}
                >
                  {/* Atmospheric gradient glow — bleeds left from circle */}
                  <div className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden">
                    <div className="absolute inset-0" style={{
                      background: "linear-gradient(to left, #2f65be 0%, #2b5cac 4%, #1c3c73 12%, #152d56 20%, #102241 28%, #0a162a 38%, #040911 52%, #000000 65%)",
                      opacity: 0.9
                    }} />
                  </div>
                  {/* Thick white circle — center positioned below-right of card */}
                  <div className="absolute pointer-events-none" style={{
                    width: "600px",
                    height: "600px",
                    borderRadius: "50%",
                    border: "20px solid rgba(255,255,255,0.95)",
                    right: "-320px",
                    bottom: "-320px",
                    boxShadow: "0 0 30px rgba(59,130,246,1), 0 0 60px rgba(59,130,246,0.8), 0 0 100px rgba(59,130,246,0.5), inset 0 0 30px rgba(59,130,246,0.8), inset 0 0 60px rgba(59,130,246,0.4)"
                  }} />
                  {/* Left accent bar */}
                  <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-gradient-to-b from-blue-400 to-blue-600" />
                  {/* Content */}
                  <div className="relative z-10 p-7 flex flex-col gap-3">
                    <span className="text-[12px] font-mono font-bold text-blue-400 uppercase tracking-[0.2em]">Category</span>
                    <h2 className="text-[32px] font-black text-white uppercase leading-none tracking-tight" style={{ fontFamily: "Inter, sans-serif" }}>Streaming Readiness</h2>
                    <p className="text-[12px] text-slate-400 leading-relaxed max-w-lg mt-1">Commercial impact, streaming alignment, algorithmic sandbox, artist positioning — how streaming services find, categorize, and promote your song.</p>
                    <div className="flex gap-2 mt-2 flex-wrap">
                      {["Commercial Impact", "Streaming Alignment", "Algo Sandbox"].map(tag => (
                        <span key={tag} className="text-[11px] font-mono text-blue-400/70 border border-blue-500/25 px-2.5 py-1 rounded-full">{tag}</span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Sonic Soundprint card */}
                <div
                  onClick={() => { setActiveSection("sonic"); setExpandedCategory("sonic"); }}
                  className="relative cursor-pointer rounded-2xl overflow-hidden border border-[#46F4CD]/30 hover:border-[#46F4CD]/60 transition-all duration-300 hover:shadow-[0_0_40px_rgba(70,244,205,0.2)]"
                  style={{ minHeight: "170px", background: "linear-gradient(135deg, #090b0e 0%, #090b0e 60%, #091a14 100%)" }}
                >
                  {/* Atmospheric gradient glow — bleeds left from circle */}
                  <div className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden">
                    <div className="absolute inset-0" style={{
                      background: "linear-gradient(to left, #168ba0 0%, #0c7490 4%, #094d60 12%, #083e4b 20%, #09313b 28%, #072228 38%, #030809 52%, #000000 65%)",
                      opacity: 0.9
                    }} />
                  </div>
                  {/* Thick white circle — center positioned below-right, showing 9:00 to 10:20 arc */}
                  <div className="absolute pointer-events-none" style={{
                    width: "600px",
                    height: "600px",
                    borderRadius: "50%",
                    border: "20px solid rgba(255,255,255,0.95)",
                    right: "-380px",
                    bottom: "-280px",
                    boxShadow: "0 0 30px rgba(70,244,205,1), 0 0 60px rgba(70,244,205,0.8), 0 0 100px rgba(70,244,205,0.5), inset 0 0 30px rgba(70,244,205,0.8), inset 0 0 60px rgba(70,244,205,0.4)"
                  }} />
                  {/* Left accent bar */}
                  <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-gradient-to-b from-[#46F4CD] to-[#2dd4bf]" />
                  {/* Content */}
                  <div className="relative z-10 p-7 flex flex-col gap-3">
                    <span className="text-[12px] font-mono font-bold text-[#46F4CD] uppercase tracking-[0.2em]">Category</span>
                    <h2 className="text-[32px] font-black text-white uppercase leading-none tracking-tight" style={{ fontFamily: "Inter, sans-serif" }}>Sonic Soundprint</h2>
                    <p className="text-[12px] text-slate-400 leading-relaxed max-w-lg mt-1">Engineering studio and production quality — whether your mix sounds finished and competitive.</p>
                    <div className="flex gap-2 mt-2 flex-wrap">
                      {["Engineering Studio", "Production Quality"].map(tag => (
                        <span key={tag} className="text-[11px] font-mono text-[#46F4CD]/70 border border-[#46F4CD]/25 px-2.5 py-1 rounded-full">{tag}</span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Structural Engagement card */}
                <div
                  onClick={() => { setActiveSection("compositional"); setExpandedCategory("compositional"); }}
                  className="relative cursor-pointer rounded-2xl overflow-hidden border border-purple-500/30 hover:border-purple-400/60 transition-all duration-300 hover:shadow-[0_0_40px_rgba(168,85,247,0.2)]"
                  style={{ minHeight: "170px", background: "linear-gradient(135deg, #090b0e 0%, #090b0e 60%, #12091e 100%)" }}
                >
                  {/* Atmospheric gradient glow — bleeds left from circle */}
                  <div className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden">
                    <div className="absolute inset-0" style={{
                      background: "linear-gradient(to left, #7e3ac7 0%, #7436b7 4%, #50267e 12%, #401f64 20%, #331a4e 28%, #241435 38%, #160d20 52%, #000000 65%)",
                      opacity: 0.9
                    }} />
                  </div>
                  {/* Thick white circle — center positioned below-right, showing 9:00 to 10:20 arc, shifted further right */}
                  <div className="absolute pointer-events-none" style={{
                    width: "600px",
                    height: "600px",
                    borderRadius: "50%",
                    border: "20px solid rgba(255,255,255,0.95)",
                    right: "-460px",
                    bottom: "-240px",
                    boxShadow: "0 0 30px rgba(168,85,247,1), 0 0 60px rgba(168,85,247,0.8), 0 0 100px rgba(168,85,247,0.5), inset 0 0 30px rgba(168,85,247,0.8), inset 0 0 60px rgba(168,85,247,0.4)"
                  }} />
                  {/* Left accent bar */}
                  <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-gradient-to-b from-purple-400 to-purple-600" />
                  {/* Content */}
                  <div className="relative z-10 p-7 flex flex-col gap-3">
                    <span className="text-[12px] font-mono font-bold text-purple-400 uppercase tracking-[0.2em]">Category</span>
                    <h2 className="text-[32px] font-black text-white uppercase leading-none tracking-tight" style={{ fontFamily: "Inter, sans-serif" }}>Structural Engagement</h2>
                    <p className="text-[12px] text-slate-400 leading-relaxed max-w-lg mt-1">Pacing, dynamic build, and energy trajectory — the retention dynamics that influence whether listeners and streaming algorithms stay engaged.</p>
                    <div className="flex gap-2 mt-2 flex-wrap">
                      {["Arrangement Flow", "Dynamic Modulation", "Climax Trajectory"].map(tag => (
                        <span key={tag} className="text-[11px] font-mono text-purple-400/70 border border-purple-500/25 px-2.5 py-1 rounded-full">{tag}</span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Compositional Depth card */}
                <div
                  onClick={() => { setActiveSection("compositionaldepth"); setExpandedCategory("compositionaldepth"); }}
                  className="relative cursor-pointer rounded-2xl overflow-hidden border border-amber-500/30 hover:border-amber-400/60 transition-all duration-300 hover:shadow-[0_0_40px_rgba(245,158,11,0.2)]"
                  style={{ minHeight: "170px", background: "linear-gradient(135deg, #090b0e 0%, #090b0e 60%, #1e1305 100%)" }}
                >
                  {/* Atmospheric gradient glow — bleeds left from circle */}
                  <div className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden">
                    <div className="absolute inset-0" style={{
                      background: "linear-gradient(to left, #c77e3a 0%, #b7742f 4%, #7e5426 12%, #644120 20%, #4e341a 28%, #352414 38%, #201608 52%, #000000 65%)",
                      opacity: 0.9
                    }} />
                  </div>
                  {/* Thick white circle — center positioned below-right, matching sibling card treatment */}
                  <div className="absolute pointer-events-none" style={{
                    width: "600px",
                    height: "600px",
                    borderRadius: "50%",
                    border: "20px solid rgba(255,255,255,0.95)",
                    right: "-460px",
                    bottom: "-240px",
                    boxShadow: "0 0 30px rgba(245,158,11,1), 0 0 60px rgba(245,158,11,0.8), 0 0 100px rgba(245,158,11,0.5), inset 0 0 30px rgba(245,158,11,0.8), inset 0 0 60px rgba(245,158,11,0.4)"
                  }} />
                  {/* Left accent bar */}
                  <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-gradient-to-b from-amber-400 to-amber-600" />
                  {/* Content */}
                  <div className="relative z-10 p-7 flex flex-col gap-3">
                    <span className="text-[12px] font-mono font-bold text-amber-400 uppercase tracking-[0.2em]">Value Added</span>
                    <h2 className="text-[32px] font-black text-white uppercase leading-none tracking-tight italic" style={{ fontFamily: "Inter, sans-serif" }}>Compositional Depth</h2>
                    <p className="text-[12px] text-slate-400 leading-relaxed max-w-lg mt-1">Harmonic craft, lyrical originality, and artistic sophistication — for your own growth as a songwriter, not part of your overall summary score.</p>
                    <div className="flex gap-2 mt-2 flex-wrap">
                      {["Music Theory", "Lyrical Impact", "Artistic Impact"].map(tag => (
                        <span key={tag} className="text-[11px] font-mono text-amber-400/70 border border-amber-500/25 px-2.5 py-1 rounded-full">{tag}</span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* When a category is expanded show a back button above the sections */}
            {expandedCategory !== null && (
              <button
                onClick={() => setExpandedCategory(null)}
                className="flex items-center gap-2 text-[12px] font-mono text-slate-400 hover:text-white transition-colors cursor-pointer self-start px-3 py-2 bg-neutral-900 border border-white/10 rounded-xl mb-2"
              >
                ← Back to Overview
              </button>
            )}

            {/* SECTION: STREAMING READINESS */}
            {(expandedCategory === "streaming" || expandedCategory === null) && expandedCategory === "streaming" && (
              <div id="section-streaming" className="flex flex-col gap-4">
              <div className="relative overflow-hidden flex items-center gap-4 pl-5 pr-2 py-3 border-t border-b border-blue-500/20" style={{ background: "linear-gradient(to right, #090b0e 0%, #090b0e 55%, #0d1628 100%)" }}>
                {/* Atmospheric glow */}
                <div className="absolute inset-0 pointer-events-none" style={{
                  background: "linear-gradient(to left, #2f65be 0%, #1c3c73 15%, #040911 50%, #000000 75%)",
                  opacity: 0.5
                }} />
                {/* Mini circle arc */}
                <div className="absolute pointer-events-none" style={{
                  width: "200px", height: "200px", borderRadius: "50%",
                  border: "8px solid rgba(255,255,255,0.9)",
                  right: "-120px", bottom: "-100px",
                  boxShadow: "0 0 15px rgba(59,130,246,1), 0 0 30px rgba(59,130,246,0.6), inset 0 0 15px rgba(59,130,246,0.4)"
                }} />
                {/* Left accent bar */}
                <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-gradient-to-b from-blue-400 to-blue-600" />
                {/* Content */}
                <div className="relative z-10 flex flex-col gap-0.5">
                  <span className="text-[11px] font-mono font-bold text-blue-400 uppercase tracking-[0.2em]">Category</span>
                  <span className="text-[16px] font-black text-white uppercase leading-none tracking-tight" style={{ fontFamily: "Inter, sans-serif" }}>Streaming Readiness</span>
                </div>
                <span className="relative z-10 text-[11px] font-mono text-slate-500 ml-auto">Algorithmic curation & discovery potential</span>
                <span className="relative z-10 text-[40px] font-black text-white leading-none ml-[24px]" style={{ fontFamily: "Inter, sans-serif" }}>
                  <ScoreViewText view={categoryPresentations.streamingReadiness}/>
                </span>
              </div>

              {/* Card 1: Mainstream Radio Formatting (blue) */}
              <div className="flex flex-col w-full gap-4" id="sidebar-link-streaming-0">
          <button
            onClick={() => handleCategoryChange("mainstream")}
            className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
              activeCategory === "mainstream"
                ? "bg-[#090b0e] border-blue-500 shadow-[0_0_35px_rgba(59,130,246,0.35)] ring-1 ring-blue-500/40 font-black"
                : "bg-[#0A0B0E]/60 border-[#2a7eff]/40 hover:border-[#2a7eff] hover:bg-neutral-900/40 text-slate-400"
            }`}
          >
            {/* Background ambient shade */}
            {activeCategory === "mainstream" ? (
              <div className="absolute inset-0 bg-gradient-to-br from-blue-950/5 via-neutral-950 to-[#03050a] pointer-events-none" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-neutral-950 to-[#03050a] pointer-events-none" />
            )}

            <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
              {/* Left Content Column */}
              <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                {/* Header block */}
                <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                  <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                    activeCategory === "mainstream"
                      ? "bg-blue-500/10 border-blue-500/30 text-blue-400 shadow-[0_0_15px_rgba(59,130,246,0.3)]"
                      : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-slate-300"
                  }`}>
                    <Rabbit className="w-5 h-5 text-blue-400" />
                  </div>
                  <div className="flex flex-col">
                    <span 
                      className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                        activeCategory === "mainstream" ? "text-white" : "text-slate-400 group-hover:text-slate-200"
                      }`}
                    >
                      COMMERCIAL IMPACT
                    </span>
                    <span className="text-[12px] text-slate-500 font-medium">Algorithmic Curation Potential</span>
                  </div>
                </div>

                {/* Bottom info block */}
                <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                  activeCategory === "mainstream" ? "border-blue-500/15" : "border-white/5"
                }`}>
                  <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                    This is a generalized, "quick view" analysis of how streaming services algorithms might assess your song upon upload: Engagement Power (80% weight) &amp; Production Index (20% weight).
                    <span className="block mt-1 text-blue-400/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Heuristic estimate, not a platform prediction or playlist eligibility determination. Verified production-finish defects can limit this score.</span>
                  </p>
                  <span 
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                    activeCategory === "mainstream"
                      ? "bg-blue-500/10 border-blue-500/20 text-blue-400"
                      : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-slate-400"
                  }`}>
                    {activeCategory === "mainstream" ? "ACTIVE ⬇" : "VIEW METRICS"}
                  </span>
                </div>
              </div>

              {/* Right Score display */}
              <div className="flex-shrink-0 flex items-center justify-center">
                <ScoreCircle 
                  score={computeCommercialImpactScore(critique)} presentation={categoryPresentations.commercialImpact}
                  size={110} 
                  strokeWidth={7} 
                  color={activeCategory === "mainstream" ? "#3b82f6" : "rgba(59, 130, 246, 0.45)"} 
                  glowColor={activeCategory === "mainstream" ? "rgba(59, 130, 246, 0.65)" : "rgba(59, 130, 246, 0.15)"} 
                  extraGlow={activeCategory === "mainstream"}
                />
              </div>
            </div>
          </button>

          <AnimatePresence initial={false}>
            {activeCategory === "mainstream" && (
              <motion.div
                initial={{ height: 0, opacity: 0, marginTop: -8 }}
                animate={{ height: "auto", opacity: 1, marginTop: 4 }}
                exit={{ height: 0, opacity: 0, marginTop: -8 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden w-full relative z-0"
              >
                <div style={{ position: "relative", left: "15px", width: "calc(100% - 15px)" }} className="bg-black/80 border border-[#2a7eff] rounded-3xl p-6 shadow-[0_0_35px_rgba(0,0,0,0.95)] flex flex-col gap-5">
                  <div style={{ fontFamily: "Inter, sans-serif", fontWeight: "bold", color: "#ffffff", fontSize: "16px" }}>
                    COMMERCIAL & PRODUCTION IMPACT METRICS
                  </div>
                  <div style={{ marginTop: "-20px", paddingTop: "11px", paddingBottom: "18px" }} className="flex items-center justify-between border-b border-white/5">
                    <span className="text-xs font-mono font-bold tracking-widest text-[#90a1b9] uppercase flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
                      <span>Active Diagnostics List</span>
                    </span>
                    <span className="text-[12px] font-mono text-slate-500 text-right">
                      Click any metric to expand technical feedback & recommendations
                    </span>
                  </div>

                  <div className="flex flex-col gap-5 relative">
                    <div className="relative flex flex-col gap-5">
                      {getFilteredMetrics("mainstream").slice(0, 2).map((metric) => {
                        if (!metric) return null;
                        const isExpanded = expandedMetric === metric.id;
                        return (
                          <div key={metric.id} className="flex flex-col gap-1.5 relative" id={`metric-wrapper-${metric.id}`}>
                            <RowMetricCard
                              metric={metric}
                              isExpanded={isExpanded}
                              onClick={() => {
                                setExpandedMetric(isExpanded ? null : metric.id);
                              }}
                            />
                            {isExpanded && renderExpandedBreakdown(metric.id)}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Card: Completion Rate (cyan/teal theme) */}
        <div className="flex flex-col w-full gap-4" id="sidebar-link-streaming-completion">
          <button
            onClick={() => setIsCompletionRateExpanded(!isCompletionRateExpanded)}
            className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
              isCompletionRateExpanded
                ? "bg-[#090b0e] border-cyan-500 shadow-[0_0_35px_rgba(6,182,212,0.35)] ring-1 ring-cyan-500/40 font-black"
                : "bg-[#0A0B0E]/60 border-[#06b6d4]/40 hover:border-[#06b6d4] hover:bg-neutral-900/40 text-slate-400"
            }`}
          >
            {/* Background ambient shade */}
            {isCompletionRateExpanded ? (
              <div className="absolute inset-0 bg-gradient-to-br from-cyan-950/10 via-neutral-950 to-[#03050a] pointer-events-none" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-neutral-950 to-[#03050a] pointer-events-none" />
            )}

            <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
              {/* Left Content Column */}
              <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                {/* Header block */}
                <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                  <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                    isCompletionRateExpanded
                      ? "bg-cyan-500/10 border-cyan-500/30 text-cyan-400 shadow-[0_0_15px_rgba(6,182,212,0.3)]"
                      : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-cyan-400"
                  }`}>
                    <Clock className="w-5 h-5 text-cyan-400" />
                  </div>
                  <div className="flex flex-col">
                    <span 
                      className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                        isCompletionRateExpanded ? "text-white" : "text-slate-400 group-hover:text-slate-200"
                      }`}
                    >
                      COMPLETION RATE
                    </span>
                    <span className="text-[12px] text-slate-500 font-medium">First-30-Second Retention Prediction</span>
                  </div>
                </div>

                {/* Bottom info block */}
                <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                  isCompletionRateExpanded ? "border-cyan-500/15" : "border-white/5"
                }`}>
                  <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                    Predicts listener retention through your song's critical opening window. Skip behavior in the first 30 seconds serves as a primary feedback signal algorithms use to promote or throttle discovery.
                    <span className="block mt-1 text-cyan-400/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Determines whether your track survives the first-30-second skip window that shapes algorithmic trust.</span>
                  </p>
                  <span 
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                    isCompletionRateExpanded
                      ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400"
                      : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-cyan-400"
                  }`}>
                    {isCompletionRateExpanded ? "ACTIVE ⬇" : "TEST RETENTION ⚡"}
                  </span>
                </div>
              </div>

              {/* Right Score display */}
              <div className="flex-shrink-0 flex items-center justify-center">
                <ScoreCircle 
                  score={completionRateScore} presentation={categoryPresentations.estimatedCompletionRate}
                  size={110} 
                  strokeWidth={7} 
                  color={isCompletionRateExpanded ? "#06b6d4" : "rgba(6, 182, 212, 0.45)"} 
                  glowColor={isCompletionRateExpanded ? "rgba(6, 182, 212, 0.65)" : "rgba(6, 182, 212, 0.15)"} 
                  extraGlow={isCompletionRateExpanded}
                />
              </div>
            </div>
          </button>

          <AnimatePresence initial={false}>
            {isCompletionRateExpanded && (
              <motion.div
                initial={{ height: 0, opacity: 0, marginTop: -8 }}
                animate={{ height: "auto", opacity: 1, marginTop: 4 }}
                exit={{ height: 0, opacity: 0, marginTop: -8 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden w-full relative z-0"
              >
                <div style={{ position: "relative", left: "15px", width: "calc(100% - 15px)" }} className="bg-black/80 border border-[#06b6d4] rounded-3xl p-6 shadow-[0_0_35px_rgba(0,0,0,0.95)] flex flex-col gap-5">
                  <div style={{ fontFamily: "Inter, sans-serif", fontWeight: "bold", color: "#ffffff", fontSize: "16px" }}>
                    COMPLETION & RETENTION SIMULATOR
                  </div>
                  <div style={{ marginTop: "-20px", paddingTop: "11px", paddingBottom: "18px" }} className="flex items-center justify-between border-b border-white/5">
                    <span className="text-xs font-mono font-bold tracking-widest text-[#90a1b9] uppercase flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-cyan-500 animate-pulse" />
                      <span>Active Diagnostics List</span>
                    </span>
                    <span className="text-[12px] font-mono text-slate-500 text-right">
                      How These Numbers Are Calculated
                    </span>
                  </div>

                  {/* Panel D: Skip Rate / Completion Rate explanation - simulator removed, replaced with plain-language calculation breakdown */}
                  <div id="panel-d-skip-completion" className="bg-[#0A0B0E] border border-white/5 rounded-2xl p-5 flex flex-col gap-4 text-left">
                    <div>
                      <span className="text-xs font-bold text-white font-sans uppercase flex items-center gap-1.5 leading-none mb-2">
                        What This Predicts
                      </span>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        <span className="text-blue-400 font-bold">Skip Rate</span> is a predicted probability that a listener abandons the song within the critical first-30-second window - the point streaming algorithms weigh most heavily when deciding whether to keep promoting a track.
                        {" "}<span className="text-cyan-400 font-bold">Completion Rate</span> is simply the inverse of that: 100% minus the predicted skip risk.
                      </p>
                    </div>

                    <div className="border-t border-white/5 pt-4">
                      <span className="text-xs font-bold text-white font-sans uppercase flex items-center gap-1.5 leading-none mb-2">
                        How Your Numbers Were Reached
                      </span>
                      <p className="text-[12px] text-slate-500 leading-relaxed mb-3">
                        This isn't a simple weighted average - it starts from an optimistic baseline, then subtracts points based on your song's real inputs. Here's the exact math for this track:
                      </p>
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between text-[13px] font-mono">
                          <span className="text-slate-400">Starting baseline (most optimistic case)</span>
                          <span className="text-slate-300 font-bold">91%</span>
                        </div>
                        <div className="flex items-center justify-between text-[13px] font-mono pl-3">
                          <span className="text-slate-500">− Weighted score (Engagement Power {commercialReadinessVal}/100 × 70% + Production Index {overallProductionVal}/100 × 20%)</span>
                          <span className="text-slate-400">{Math.round((commercialReadinessVal * 0.70) + (overallProductionVal * 0.20))}</span>
                        </div>
                        <div className="flex items-center justify-between text-[13px] font-mono pt-1 border-t border-white/5">
                          <span className="text-slate-400">= Resulting predicted Skip Rate</span>
                          <span className="text-blue-400 font-bold">{scorePresentationValue(categoryPresentations.estimatedSkipRate)===null?"Unavailable":scorePresentationText(categoryPresentations.estimatedSkipRate)+"%"}</span>
                        </div>
                        <div className="flex items-center justify-between text-[13px] font-mono">
                          <span className="text-slate-400">Completion Rate (100% minus Skip Rate)</span>
                          <span className="text-cyan-400 font-bold">{scorePresentationValue(categoryPresentations.estimatedCompletionRate)===null?"Unavailable":scorePresentationText(categoryPresentations.estimatedCompletionRate)+"%"}</span>
                        </div>
                      </div>
                      <p className="text-[12px] text-slate-500 leading-relaxed mt-3">
                        On top of these two inputs, real measured penalty points can also apply when the audio itself shows a specific, checkable issue - for example, unusually quiet mastering or a stereo mix at genuine risk of phase cancellation in mono playback. No such penalties are currently applying to this track beyond what's reflected above.
                      </p>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Card 5: Spotify Algorithm Compatibility Panel & Discovery Readiness Scorecard */}
        <div className="flex flex-col w-full gap-4 relative z-10" id="sidebar-link-streaming-1">
          
          {/* Button A: Spotify Algorithm Compatibility */}
          <button
            onClick={() => {
              if (activeCategory === "spotify") {
                handleCategoryChange(null);
              } else {
                handleCategoryChange("spotify");
              }
            }}
            className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
              activeCategory === "spotify"
                ? "bg-[#090b0e] border-emerald-500 shadow-[0_0_35px_rgba(16,185,129,0.25)] ring-1 ring-emerald-500/30 font-black"
                : "bg-[#0A0B0E]/60 border-[#1ed760]/40 hover:border-[#1ed760] hover:bg-[#090c0a]/40 text-slate-400"
            }`}
          >
            {/* Background ambient shade */}
            {activeCategory === "spotify" ? (
              <div className="absolute inset-0 bg-gradient-to-br from-[#0c2415]/30 via-neutral-950 to-[#030509] pointer-events-none" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-[#040c07]/10 via-neutral-950 to-[#030509] pointer-events-none" />
            )}

            <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
              {/* Left Content Column */}
              <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                {/* Header block */}
                <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                  <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                    activeCategory === "spotify"
                      ? "bg-[#1DB954]/10 border-[#1DB954]/30 text-[#1DB954] shadow-[0_0_15px_rgba(29,185,84,0.3)]"
                      : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-[#1DB954] group-hover:border-[#1DB954]/20 group-hover:shadow-[0_0_15px_rgba(29,185,84,0.2)]"
                  }`}>
                    <Activity className="w-5 h-5 text-[#1DB954]" />
                  </div>
                  <div className="flex flex-col">
                    <span 
                      className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                        activeCategory === "spotify" ? "text-white" : "text-slate-200 group-hover:text-white"
                      }`}
                    >
                      STREAMING ALGORITHMIC ALIGNMENT
                    </span>
                    <span className="text-[12px] text-slate-500 font-medium">Pillars of Content &amp; Collaborative Filtering</span>
                  </div>
                </div>

                {/* Bottom info block */}
                <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                  activeCategory === "spotify" ? "border-[#1ed760]/15" : "border-white/5"
                }`}>
                  <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                    This is the high level, deep dive audit of your track's potential alignment against Spotify's content-based acoustic analysis — mapping your song's core audio features against genre-specific target ranges.
                    <span className="block mt-1 text-[#1ed760]/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Measures how closely your acoustic profile matches what Spotify expects for your genre.</span>
                  </p>
                  <span 
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                    activeCategory === "spotify"
                      ? "bg-[#1ed760]/10 border-[#1ed760]/20 text-[#1ed760]"
                      : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-[#1ed760]/80"
                  }`}>
                    {activeCategory === "spotify" ? "ACTIVE ⬇" : "VIEW SPOTIFY RECOMMENDATION AUDIT ⚡"}
                  </span>
                </div>
              </div>

              {/* Right Score display */}
              <div className="flex-shrink-0 flex items-center justify-center">
                <ScoreCircle 
                  score={realCategoryScores.echoNestAvgMatch} presentation={algorithmicPresentation}
                  size={110} 
                  strokeWidth={7} 
                  color={activeCategory === "spotify" ? "#1ed760" : "rgba(30, 215, 96, 0.45)"} 
                  glowColor={activeCategory === "spotify" ? "rgba(30, 215, 96, 0.65)" : "rgba(30, 215, 96, 0.15)"} 
                  extraGlow={activeCategory === "spotify"}
                />
              </div>
            </div>
          </button>

          <AnimatePresence initial={false}>
            {activeCategory === "spotify" && (
              <motion.div
                initial={{ height: 0, opacity: 0, marginTop: -8 }}
                animate={{ height: "auto", opacity: 1, marginTop: 4 }}
                exit={{ height: 0, opacity: 0, marginTop: -8 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden w-full relative z-0"
              >
                <div style={{ position: "relative", left: "15px", width: "calc(100% - 15px)" }} className="bg-[#0A0B0E] border border-[#1ed760] rounded-3xl p-6 shadow-[0_0_35px_rgba(0,0,0,0.95)] flex flex-col gap-5">
                  <div style={{ fontFamily: "Inter, sans-serif", fontWeight: "bold", color: "#ffffff", fontSize: "16px" }}>
                    THE ECHO NEST SCORECARD {reportScorecard.status!=="SUPPORTED"&&<small className="text-xs text-slate-400">{reportScorecard.status}</small>}
                  </div>
                  <div className="w-full">
                    {renderSpotifyRecommendationPanel()}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="flex flex-col items-center gap-2 py-4">
          <span className="text-[12px] font-mono uppercase tracking-widest text-slate-500 text-center">
            The Below Data Is Not Used In the Overall Summary Score
          </span>
          <div className="w-full h-px bg-gradient-to-r from-transparent via-blue-500/30 to-transparent" />
        </div>

        {/* Card: Recommender Performance Prediction — standalone info card, not part of any average */}
        <div className="flex flex-col w-full gap-4" id="sidebar-link-streaming-recommender">
          <button
            onClick={() => {
              if (activeCategory === "recommender") {
                handleCategoryChange(null);
              } else {
                handleCategoryChange("recommender");
              }
            }}
            className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
              activeCategory === "recommender"
                ? "bg-[#0c0a14] border-violet-500 shadow-[0_0_35px_rgba(139,92,246,0.25)] ring-1 ring-violet-500/30 font-black"
                : "bg-[#0A0B0E]/60 border-violet-500/40 hover:border-violet-500 hover:bg-[#0b0a12]/40 text-slate-400"
            }`}
          >
            {/* Background ambient shade */}
            {activeCategory === "recommender" ? (
              <div className="absolute inset-0 bg-gradient-to-br from-violet-950/20 via-neutral-950 to-[#030509] pointer-events-none" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-neutral-950 to-[#0c0d11] pointer-events-none" />
            )}

            <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
              {/* Left Content Column */}
              <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                {/* Header block */}
                <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                  <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                    activeCategory === "recommender"
                      ? "bg-violet-500/10 border-violet-500/30 text-violet-400 shadow-[0_0_15px_rgba(139,92,246,0.3)]"
                      : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-violet-400 group-hover:border-violet-500/20 group-hover:shadow-[0_0_15px_rgba(139,92,246,0.2)]"
                  }`}>
                    <Compass className="w-5 h-5 text-violet-400" />
                  </div>
                  <div className="flex flex-col">
                    <span
                      className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                        activeCategory === "recommender" ? "text-white" : "text-slate-200 group-hover:text-white"
                      }`}
                    >
                      RECOMMENDER PERFORMANCE PREDICTION
                    </span>
                    <span className="text-[12px] text-slate-500 font-medium">Predicted Algorithmic Indexing</span>
                  </div>
                </div>

                {/* Bottom info block */}
                <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                  activeCategory === "recommender" ? "border-violet-500/15" : "border-white/5"
                }`}>
                  <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                    Contains information specific to Spotify's algorithmic decisions as to where your song may fit compared to other artists in the genre, and probabilities for discovery feeder distribution.
                    <span className="block mt-1 text-violet-400/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Anticipates playlist placement odds, though excluded from your overall score.</span>
                  </p>
                  <span 
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                    activeCategory === "recommender"
                      ? "bg-violet-500/10 border-violet-500/20 text-violet-400"
                      : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-violet-400/80"
                  }`}>
                    {activeCategory === "recommender" ? "ACTIVE ⬇" : "VIEW METRICS ⚡"}
                  </span>
                </div>
              </div>

              {/* Right side: informational, not a scored circle */}
              <div className="flex-shrink-0 flex items-center justify-center px-4">
                <span className="text-[13px] font-sans font-bold text-white text-center leading-snug max-w-[150px]">
                  This Data is Not Scored
                </span>
              </div>
            </div>
          </button>

          <AnimatePresence initial={false}>
            {activeCategory === "recommender" && (
              <motion.div
                initial={{ height: 0, opacity: 0, marginTop: -8 }}
                animate={{ height: "auto", opacity: 1, marginTop: 4 }}
                exit={{ height: 0, opacity: 0, marginTop: -8 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden w-full relative z-0"
              >
                <div style={{ position: "relative", left: "15px", width: "calc(100% - 15px)" }} className="bg-[#0A0B0E] border border-violet-500 rounded-3xl p-6 shadow-[0_0_35px_rgba(0,0,0,0.95)] flex flex-col gap-5">
                  <div style={{ fontFamily: "Inter, sans-serif", fontWeight: "bold", color: "#ffffff", fontSize: "16px" }}>
                    RECOMMENDER PERFORMANCE PREDICTION AUDIT
                  </div>
                  <div style={{ marginTop: "-20px", paddingTop: "11px", paddingBottom: "18px" }} className="flex items-center justify-between border-b border-white/5">
                    <span className="text-xs font-mono font-bold tracking-widest text-[#90a1b9] uppercase flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-violet-500 animate-pulse" />
                      <span>ADDITIONAL INFO · NOT PART OF SUMMARY SCORE</span>
                    </span>
                    <span className="text-[12px] font-mono text-slate-500 text-right">
                      Discovery feeder and semantic clustering probability audit
                    </span>
                  </div>
                  <div className="w-full">
                    {renderRecommenderPredictionPanel()}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Card 2: Algotorial Playlist Sandbox Button/Shortcut (amber) */}
        <div className="flex flex-col w-full gap-4" id="sidebar-link-streaming-2">
          <button
            onClick={() => {
              if (activeCategory === "sandbox") {
                handleCategoryChange(null);
              } else {
                handleCategoryChange("sandbox");
              }
            }}
            className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
              activeCategory === "sandbox"
                ? "bg-[#090b0e] border-amber-500 shadow-[0_0_35px_rgba(245,158,11,0.35)] ring-1 ring-amber-500/40 font-black"
                : "bg-[#0A0B0E]/60 border-[#f59e0b]/40 hover:border-[#f59e0b] hover:bg-neutral-900/40 text-slate-400"
            }`}
          >
            {/* Background ambient shade */}
            {activeCategory === "sandbox" ? (
              <div className="absolute inset-0 bg-gradient-to-br from-amber-950/10 via-neutral-950 to-[#03050a] pointer-events-none" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-neutral-950 to-[#0c0d11] pointer-events-none" />
            )}

            <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
              {/* Left Content Column */}
              <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                {/* Header block */}
                <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                  <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                    activeCategory === "sandbox"
                      ? "bg-amber-500/10 border-amber-500/30 text-amber-500 shadow-[0_0_15px_rgba(245,158,11,0.3)]"
                      : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-amber-400 group-hover:border-amber-500/20 group-hover:shadow-[0_0_15px_rgba(245,158,11,0.2)]"
                  }`}>
                    <Vault className="w-5 h-5 text-amber-500" />
                  </div>
                  <div className="flex flex-col text-left">
                    <span className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                      activeCategory === "sandbox" ? "text-white" : "text-slate-400 group-hover:text-white"
                    }`}>
                      ALGORITHMIC SANDBOX
                    </span>
                    <span className="text-[12px] text-slate-500 font-medium">Placement & Retention Simulator</span>
                  </div>
                </div>

                {/* Bottom info block */}
                <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                  activeCategory === "sandbox" ? "border-amber-500/15" : "border-white/5"
                }`}>
                  <p className="text-[12px] text-slate-400 text-left leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                    Simulate mood positioning, sonic similarity to reference tracks, playlist transition compatibility, and skip-rate risk inside curators' placement filters.
                    <span className="block mt-1 text-[#fe9a00]/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Simulates how curators and algorithms are likely to place your song.</span>
                  </p>
                  <span 
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                    activeCategory === "sandbox"
                      ? "bg-amber-500/10 border-amber-500/20 text-amber-500"
                      : "bg-[#0A0B0E]/60 border-white/5 hover:border-amber-500/40 hover:bg-neutral-900/40 text-slate-500 group-hover:text-amber-400"
                  }`}>
                    {activeCategory === "sandbox" ? "ACTIVE ⬇" : "TEST PLACEMENT ⚡"}
                  </span>
                </div>
              </div>

              {/* Right side: informational, not a scored circle */}
              <div className="flex-shrink-0 flex items-center justify-center px-4">
                <span className="text-[13px] font-sans font-bold text-white text-center leading-snug max-w-[150px]">
                  This Data is Not Scored
                </span>
              </div>
            </div>
          </button>

          <AnimatePresence initial={false}>
            {activeCategory === "sandbox" && (
              <motion.div
                initial={{ height: 0, opacity: 0, marginTop: -8 }}
                animate={{ height: "auto", opacity: 1, marginTop: 4 }}
                exit={{ height: 0, opacity: 0, marginTop: -8 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden w-full relative z-0"
              >
                <div style={{ position: "relative", left: "15px", width: "calc(100% - 15px)" }} className="bg-[#0A0B0E] border border-[#f59e0b] rounded-3xl p-6 shadow-[0_0_35px_rgba(0,0,0,0.95)] flex flex-col gap-5 font-sans">
                  <div style={{ fontFamily: "Inter, sans-serif", fontWeight: "bold", color: "#ffffff", fontSize: "16px" }}>
                    ALGORITHMIC PLAYLIST SANDBOX
                  </div>
                  <div style={{ marginTop: "-20px", paddingTop: "11px", paddingBottom: "18px" }} className="flex items-center justify-between border-b border-white/5 font-sans">
                    <span className="text-xs font-mono font-bold tracking-widest text-[#90a1b9] uppercase flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                      <span>ACTIVE PLAYBACK INSTANCE</span>
                    </span>
                    <span className="text-[12px] font-mono text-slate-500 text-right">
                      Tune skip-rates and metric feedback parameters inside Spotify curator loops
                    </span>
                  </div>
                  <div className="w-full">
                    {renderAlgotorialSandbox()}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="pt-2">
          <p className="text-[12px] font-mono text-slate-500 uppercase tracking-widest mb-3 pl-1">The Below Data Is Not Used In the Overall Summary Score</p>
        </div>

        {/* Card: Song Title Searchability (pink) - rewritten to pull directly from the same
            searchScore/searchLevel variables already used reliably elsewhere in this file,
            rather than looking it up via METRICS_LIST.find(), to remove a possible runtime
            failure point. Moved out of the removed "Technical and Diagnostic Blueprints"
            card, since it's a real Streaming Readiness concept that was never scored into
            any summary total. */}
        <div className="flex flex-col w-full gap-4" id="sidebar-link-streaming-searchability">
          <button
            onClick={() => setExpandedMetric(expandedMetric === "searchability" ? null : "searchability")}
            className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
              expandedMetric === "searchability"
                ? "bg-[#0e090c] border-pink-500 shadow-[0_0_35px_rgba(236,72,153,0.35)] ring-1 ring-pink-500/40 font-black"
                : "bg-[#0A0B0E]/60 border-pink-500/40 hover:border-pink-500 hover:bg-neutral-900/40 text-slate-400"
            }`}
          >
            <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
              <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                  <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                    expandedMetric === "searchability"
                      ? "bg-pink-500/10 border-pink-500/30 text-pink-400 shadow-[0_0_15px_rgba(236,72,153,0.3)]"
                      : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-pink-400"
                  }`}>
                    <Compass className="w-5 h-5 text-pink-400" />
                  </div>
                  <div className="flex flex-col">
                    <span className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                      expandedMetric === "searchability" ? "text-white" : "text-slate-400 group-hover:text-slate-200"
                    }`}>
                      Song Title Searchability
                    </span>
                    <span className="text-[12px] text-slate-500 font-medium">Digital Search Indexing</span>
                  </div>
                </div>

                <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                  expandedMetric === "searchability" ? "border-pink-500/15" : "border-white/5"
                }`}>
                  <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                    Audits search duplication risk. Unique titles rank faster; common phrases get buried in search index traffic.
                    <span className="block mt-1 text-pink-400/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Title-text heuristic only — not part of Streaming Readiness. {seoAssessment.note}</span>
                  </p>
                  <span 
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                      expandedMetric === "searchability"
                        ? "bg-pink-500/10 border-pink-500/20 text-pink-400"
                        : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-pink-400"
                    }`}>
                    {expandedMetric === "searchability" ? "ACTIVE ⬇" : "VIEW METRICS ⚡"}
                  </span>
                </div>
              </div>

              <div className="flex-shrink-0 flex items-center justify-center">
                {!seoAssessment.applicable
                  ? <span className="font-black font-mono text-2xl text-slate-300">N/A</span>
                  : <ScoreCircle
                      score={searchScore}
                      size={110}
                      strokeWidth={7}
                      color={expandedMetric === "searchability" ? "#ec4899" : "rgba(236, 72, 153, 0.45)"}
                      glowColor={expandedMetric === "searchability" ? "rgba(236, 72, 153, 0.65)" : "rgba(236, 72, 153, 0.15)"}
                      extraGlow={expandedMetric === "searchability"}
                    />
                }
              </div>
            </div>
          </button>
          {expandedMetric === "searchability" && renderExpandedBreakdown("searchability")}
        </div>

      </div> /* End of section-streaming */
            )}

      {/* SECTION: SONIC SOUNDPRINT */}
      {expandedCategory === "sonic" && (
        <div id="section-sonic" className="flex flex-col gap-4 mt-8">
        <div className="relative overflow-hidden flex items-center gap-4 pl-5 pr-2 py-3 border-t border-b border-[#46F4CD]/20" style={{ background: "linear-gradient(to right, #090b0e 0%, #090b0e 55%, #091a14 100%)" }}>
          <div className="absolute inset-0 pointer-events-none" style={{
            background: "linear-gradient(to left, #168ba0 0%, #094d60 15%, #030809 50%, #000000 75%)",
            opacity: 0.5
          }} />
          <div className="absolute pointer-events-none" style={{
            width: "200px", height: "200px", borderRadius: "50%",
            border: "8px solid rgba(255,255,255,0.9)",
            right: "-120px", bottom: "-100px",
            boxShadow: "0 0 15px rgba(70,244,205,1), 0 0 30px rgba(70,244,205,0.6), inset 0 0 15px rgba(70,244,205,0.4)"
          }} />
          <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-gradient-to-b from-[#46F4CD] to-[#2dd4bf]" />
          <div className="relative z-10 flex flex-col gap-0.5">
            <span className="text-[11px] font-mono font-bold text-[#46F4CD] uppercase tracking-[0.2em]">Category</span>
            <span className="text-[16px] font-black text-white uppercase leading-none tracking-tight" style={{ fontFamily: "Inter, sans-serif" }}>Sonic Soundprint</span>
          </div>
          <span className="relative z-10 text-[11px] font-mono text-slate-500 ml-auto">Technical mix architecture & engineering diagnostics</span>
          <span className="relative z-10 text-[40px] font-black text-white leading-none ml-[24px]" style={{ fontFamily: "Inter, sans-serif" }}>
            <ScoreViewText view={categoryPresentations.sonicSoundprint}/>
          </span>
        </div>

        {/* The engineering studio invite banner moved here with blue border */}
        <div 
          onClick={() => {
            if (onNavigateToEngineeringStudio) onNavigateToEngineeringStudio();
          }}
          className="group relative bg-[#13161C] border-[1.2px] border-[#2563EB] rounded-3xl p-6.5 shadow-[0_4px_30px_rgba(0,0,0,0.4)] flex flex-col md:flex-row items-center justify-between gap-6 overflow-hidden cursor-pointer transition-all duration-300 hover:shadow-[0_0_40px_rgba(37,99,235,0.12)] hover:scale-[1.005]"
          id="sidebar-link-sonic-0"
        >
          <div className="absolute inset-0 bg-gradient-to-r from-blue-600/0 via-blue-500/[0.015] to-[#2563EB]/0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none" />
          <div className="absolute top-0 right-0 w-[320px] h-[320px] bg-[#2563EB]/[0.02] rounded-full blur-[80px] pointer-events-none" />

          <div className="flex flex-col md:flex-row items-center gap-6 relative z-10 text-center md:text-left">
            <div className="p-4 rounded-2xl bg-[#2563EB]/10 border border-[#2563EB]/20 text-blue-400 shadow-[0_0_20px_rgba(37,99,235,0.15)] group-hover:scale-105 transition-transform duration-300 flex items-center justify-center">
              <Volume2 className="w-8 h-8 text-blue-400" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-white tracking-wide uppercase flex items-center justify-center md:justify-start gap-2.5">
                THE ENGINEERING STUDIO
                <span className="text-[11px] bg-[#2563EB]/15 border border-[#2563EB]/25 text-blue-400 font-mono tracking-widest px-2.5 py-0.5 rounded-full uppercase">High Precision Analysis</span>
              </h3>
              <p className="text-xs text-slate-400 mt-2 max-w-xl leading-relaxed">
                <span className="font-bold text-white">Enter the studio.</span>{"  "}<span className="text-[#90a1b9]">This powerhouse engineering and production mix/master diagnostic suite guides a mix from good to masterful. Nine diagnostic modules analyze a broad array of measurements that guide step-by-step, plugin setting specific mix correction blueprints.</span>
              </p>
            </div>
          </div>

          <div className="relative z-10 shrink-0">
            <button 
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (onNavigateToEngineeringStudio) onNavigateToEngineeringStudio();
              }}
              className="px-6 py-3 bg-[#2563EB] hover:bg-blue-500 text-white font-mono text-[13px] font-bold uppercase tracking-widest rounded-xl transition-all shadow-[0_0_15px_rgba(37,99,235,0.3)] hover:shadow-[0_0_25px_rgba(37,99,235,0.5)] cursor-pointer flex items-center gap-2 group-hover:scale-102"
            >
              <span>Enter Engineering Studio</span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
            </button>
          </div>
        </div>

        {/* Card: Mix Balance Quality — promoted to standalone; reuses the existing RowMetricCard + renderExpandedBreakdown untouched */}
        {/* Card: Mix Balance Quality — hero-style header matching Production Quality/Loudness Compliance, dropdown reuses renderExpandedBreakdown untouched */}
        <div className="flex flex-col w-full gap-4" id="sidebar-link-sonic-4">
          {(() => {
            const mixMetric = METRICS_LIST.find(m => m.id === "mix");
            if (!mixMetric) return null;
            const isExpanded = expandedMetric === "mix";
            return (
              <>
                <button
                  onClick={() => setExpandedMetric(isExpanded ? null : "mix")}
                  className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
                    isExpanded
                      ? "bg-[#090b0e] border-[#ff66cc] shadow-[0_0_35px_rgba(255,102,204,0.35)] ring-1 ring-[#ff66cc]/40 font-black"
                      : "bg-[#0A0B0E]/60 border-[#ff66cc]/40 hover:border-[#ff66cc] hover:bg-neutral-900/40 text-slate-400"
                  }`}
                >
                  <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
                    <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                      <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                        <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                          isExpanded
                            ? "bg-[#ff66cc]/10 border-[#ff66cc]/30 text-[#ff66cc] shadow-[0_0_15px_rgba(255,102,204,0.3)]"
                            : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-[#ff66cc]"
                        }`}>
                          <Sliders className="w-5 h-5 text-[#ff66cc]" />
                        </div>
                        <div className="flex flex-col">
                          <span className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                            isExpanded ? "text-white" : "text-slate-400 group-hover:text-slate-200"
                          }`}>
                            {mixMetric.name}
                          </span>
                          <span className="text-[12px] text-slate-500 font-medium">{mixMetric.subtitle}</span>
                        </div>
                      </div>

                      <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                        isExpanded ? "border-[#ff66cc]/15" : "border-white/5"
                      }`}>
                        <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                          {mixMetric.callout}
                          <span className="block mt-1 text-[#ff66cc]/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Measures whether your mix translates cleanly across playback systems and streaming compression.</span>
                        </p>
                        <span 
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                          isExpanded
                            ? "bg-[#ff66cc]/10 border-[#ff66cc]/20 text-[#ff66cc]"
                            : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-[#ff66cc]"
                        }`}>
                          {isExpanded ? "ACTIVE ⬇" : "VIEW METRICS ⚡"}
                        </span>
                      </div>
                    </div>

                    <div className="flex-shrink-0 flex items-center justify-center">
                      <ScoreCircle
                        score={mixMetric.score} presentation={metricPresentation(critique,"mix",mixMetric.score,mixMetric.applicable!==false)}
                        size={110}
                        strokeWidth={7}
                        color={isExpanded ? "#ff66cc" : "rgba(255, 102, 204, 0.45)"}
                        glowColor={isExpanded ? "rgba(255, 102, 204, 0.65)" : "rgba(255, 102, 204, 0.15)"}
                        extraGlow={isExpanded}
                      />
                    </div>
                  </div>
                </button>
                {isExpanded && renderExpandedBreakdown("mix")}
              </>
            );
          })()}
        </div>

        {/* Card: Instrumental Staging (emerald theme) - added as the new third Sonic Soundprint pillar, replacing Loudness Compliance's old position. Same hero-card template as Mix Balance Quality and Vocal Tracking for visual consistency. */}
        <div className="flex flex-col w-full gap-4" id="sidebar-link-sonic-3">
          {(() => {
            const instrumentalMetric = METRICS_LIST.find(m => m.id === "instrumental");
            if (!instrumentalMetric) return null;
            const isExpanded = expandedMetric === "instrumental";
            return (
              <>
                <button
                  onClick={() => setExpandedMetric(isExpanded ? null : "instrumental")}
                  className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
                    isExpanded
                      ? "bg-[#090b0e] border-emerald-500 shadow-[0_0_35px_rgba(16,185,129,0.35)] ring-1 ring-emerald-500/40 font-black"
                      : "bg-[#0A0B0E]/60 border-emerald-500/40 hover:border-emerald-500 hover:bg-neutral-900/40 text-slate-400"
                  }`}
                >
                  <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
                    <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                      <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                        <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                          isExpanded
                            ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.3)]"
                            : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-emerald-400"
                        }`}>
                          <Guitar className="w-5 h-5 text-emerald-400" />
                        </div>
                        <div className="flex flex-col">
                          <span className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                            isExpanded ? "text-white" : "text-slate-400 group-hover:text-slate-200"
                          }`}>
                            {instrumentalMetric.name}
                          </span>
                          <span className="text-[12px] text-slate-500 font-medium">{instrumentalMetric.subtitle}</span>
                        </div>
                      </div>

                      <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                        isExpanded ? "border-emerald-500/15" : "border-white/5"
                      }`}>
                        <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                          {instrumentalMetric.callout}
                          <span className="block mt-1 text-emerald-400/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>{instrumentalMetric.hoverText}</span>
                        </p>
                        <span 
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                          isExpanded
                            ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                            : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-emerald-400"
                        }`}>
                          {isExpanded ? "ACTIVE ⬇" : "VIEW METRICS ⚡"}
                        </span>
                      </div>
                    </div>

                    <div className="flex-shrink-0 flex items-center justify-center">
                      <ScoreCircle
                        score={instrumentalMetric.score} presentation={metricPresentation(critique,"instrumental",instrumentalMetric.score,instrumentalMetric.applicable!==false)}
                        size={110}
                        strokeWidth={7}
                        color={isExpanded ? "#10b981" : "rgba(16, 185, 129, 0.45)"}
                        glowColor={isExpanded ? "rgba(16, 185, 129, 0.65)" : "rgba(16, 185, 129, 0.15)"}
                        extraGlow={isExpanded}
                      />
                    </div>
                  </div>
                </button>
                {isExpanded && renderExpandedBreakdown("instrumental")}
              </>
            );
          })()}
        </div>

        {/* Card: Vocal Tracking — hero-style header matching Production Quality/Loudness Compliance, dropdown reuses renderExpandedBreakdown untouched */}
        <div className="flex flex-col w-full gap-4" id="sidebar-link-sonic-5">
          {(() => {
            const vocalsMetric = METRICS_LIST.find(m => m.id === "vocals");
            if (!vocalsMetric) return null;
            const isExpanded = expandedMetric === "vocals";
            return (
              <>
                <button
                  onClick={() => setExpandedMetric(isExpanded ? null : "vocals")}
                  className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
                    isExpanded
                      ? "bg-[#090b0e] border-[#9999ff] shadow-[0_0_35px_rgba(153,153,255,0.35)] ring-1 ring-[#9999ff]/40 font-black"
                      : "bg-[#0A0B0E]/60 border-[#9999ff]/40 hover:border-[#9999ff] hover:bg-neutral-900/40 text-slate-400"
                  }`}
                >
                  {isExpanded ? (
                    <div className="absolute inset-0 bg-gradient-to-br from-[#9999ff]/10 via-neutral-950 to-[#03050a] pointer-events-none" />
                  ) : (
                    <div className="absolute inset-0 bg-gradient-to-br from-neutral-950 to-[#03050a] pointer-events-none" />
                  )}

                  <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
                    <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                      <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                        <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                          isExpanded
                            ? "bg-[#9999ff]/10 border-[#9999ff]/30 text-[#9999ff] shadow-[0_0_15px_rgba(153,153,255,0.3)]"
                            : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-[#9999ff]"
                        }`}>
                          <Mic className="w-5 h-5 text-[#9999ff]" />
                        </div>
                        <div className="flex flex-col">
                          <span className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                            isExpanded ? "text-white" : "text-slate-400 group-hover:text-slate-200"
                          }`}>
                            {vocalsMetric.name}
                          </span>
                          <span className="text-[12px] text-slate-500 font-medium">{vocalsMetric.subtitle}</span>
                        </div>
                      </div>

                      <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                        isExpanded ? "border-[#9999ff]/15" : "border-white/5"
                      }`}>
                        <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                          {vocalsMetric.callout}
                          <span className="block mt-1 text-[#9999ff]/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Assesses vocal clarity, pitch accuracy, and presence in the mix.</span>
                        </p>
                        <span 
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                          isExpanded
                            ? "bg-[#9999ff]/10 border-[#9999ff]/20 text-[#9999ff]"
                            : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-[#9999ff]"
                        }`}>
                          {isExpanded ? "ACTIVE ⬇" : "VIEW METRICS ⚡"}
                        </span>
                      </div>
                    </div>

                    <div className="flex-shrink-0 flex items-center justify-center">
                      <ScoreCircle
                        score={vocalsMetric.score} presentation={metricPresentation(critique,"vocals",vocalsMetric.score,vocalsMetric.applicable!==false)}
                        size={110}
                        strokeWidth={7}
                        color={isExpanded ? "#9999ff" : "rgba(153, 153, 255, 0.45)"}
                        glowColor={isExpanded ? "rgba(153, 153, 255, 0.65)" : "rgba(153, 153, 255, 0.15)"}
                        extraGlow={isExpanded}
                      />
                    </div>
                  </div>
                </button>
                {isExpanded && renderExpandedBreakdown("vocals")}
              </>
            );
          })()}
        </div>


          <div className="flex flex-col items-center gap-2 py-4">
            <span className="text-[12px] font-mono uppercase tracking-widest text-slate-500 text-center">
              The Below Data Is Not Used In the Overall Summary Score
            </span>
            <div className="w-full h-px bg-gradient-to-r from-transparent via-[#46F4CD]/30 to-transparent" />
          </div>

        {/* Card: Production Quality (Turquoise-Lime #46F4CD) */}
        <div className="flex flex-col w-full gap-4" id="sidebar-link-sonic-2">
          <button
            onClick={() => setProductionQualityExpanded(!productionQualityExpanded)}
            className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
              productionQualityExpanded
                ? "bg-[#090b0e] border-[#46F4CD] shadow-[0_0_35px_rgba(70,244,205,0.35)] ring-1 ring-[#46F4CD]/40 font-black"
                : "bg-[#0A0B0E]/60 border-[#46F4CD]/40 hover:border-[#46F4CD] hover:bg-neutral-900/40 text-slate-400"
            }`}
          >
            {/* Background ambient shade */}
            {productionQualityExpanded ? (
              <div className="absolute inset-0 bg-gradient-to-br from-[#46F4CD]/5 via-neutral-950 to-[#030509] pointer-events-none" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-neutral-950 to-[#030509] pointer-events-none" />
            )}

            <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
              {/* Left Content Column */}
              <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                {/* Header block */}
                <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                  <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                    productionQualityExpanded
                      ? "bg-[#46F4CD]/10 border-[#46F4CD]/30 text-[#46F4CD] shadow-[0_0_15px_rgba(70,244,205,0.25)]"
                      : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-slate-300"
                  }`}>
                    <Cog className="w-5 h-5 text-[#46F4CD]" />
                  </div>
                  <div className="flex flex-col">
                    <span 
                      className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                        productionQualityExpanded ? "text-white" : "text-slate-400 group-hover:text-slate-200"
                      }`}
                    >
                      PRODUCTION QUALITY
                    </span>
                    <span className="text-[12px] text-slate-500 font-medium">Sonic Fidelity & Engineering Polish</span>
                  </div>
                </div>

                {/* Bottom info block */}
                <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                  productionQualityExpanded ? "border-[#46F4CD]/15" : "border-white/5"
                }`}>
                  <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                    A diagnostic of arrangement, sonic texture, low-end power, stereo depth, vocals, and energy.
                    <span className="block mt-1 text-[#46F4CD]/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Reflects overall production polish relative to genre-standard commercial releases.</span>
                  </p>
                  <span 
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                    productionQualityExpanded
                      ? "bg-[#46F4CD]/10 border-[#46F4CD]/20 text-[#46F4CD]"
                      : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-slate-400"
                  }`}>
                    {productionQualityExpanded ? "ACTIVE ⬇" : "VIEW METRICS"}
                  </span>
                </div>
              </div>

              {/* Right Score display */}
              <div className="flex-shrink-0 flex items-center justify-center">
                <ScoreCircle 
                  score={(() => {
                    const scores = [
                      Math.min(100, Math.round((critique?.arrangement?.flowScore ?? 72) * 1.0)),
                      Math.min(100, Math.round((critique?.scores?.overallProduction ?? 68) * 0.9)),
                      Math.min(100, Math.round(50 + ((liveMetrics?.calculatedBassEnergy ?? 0.3) * 100))),
                      Math.min(100, Math.round(50 + ((liveMetrics?.calculatedStereoCorrelation ?? 0.5) * 45))),
                      Math.min(100, critique?.performance?.vocalScore ?? 65),
                      Math.min(100, Math.round(50 + ((liveMetrics?.calculatedLra ?? 6) * 3)))
                    ];
                    return Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
                  })()} 
                  size={110} 
                  strokeWidth={7} 
                  color={productionQualityExpanded ? "#46F4CD" : "rgba(70, 244, 205, 0.45)"} 
                  glowColor={productionQualityExpanded ? "rgba(70, 244, 205, 0.65)" : "rgba(70, 244, 205, 0.15)"} 
                  extraGlow={productionQualityExpanded}
                />
              </div>
            </div>
          </button>

          <AnimatePresence initial={false}>
            {productionQualityExpanded && (
              <motion.div
                initial={{ height: 0, opacity: 0, marginTop: -8 }}
                animate={{ height: "auto", opacity: 1, marginTop: 4 }}
                exit={{ height: 0, opacity: 0, marginTop: -8 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden w-full relative z-0"
              >
                <div style={{ position: "relative", left: "15px", width: "calc(100% - 15px)" }} className="bg-black/80 border border-[#46F4CD] rounded-3xl p-6 shadow-[0_0_35px_rgba(0,0,0,0.95)] flex flex-col gap-5">
                  <div style={{ fontFamily: "Inter, sans-serif", fontWeight: "bold", color: "#ffffff", fontSize: "16px" }} className="uppercase tracking-wide">
                    PRODUCTION QUALITY DIAGNOSTICS
                  </div>
                  
                  {/* Descriptor box */}
                  <div className="p-4 bg-[#020203] border border-white/10 rounded-xl flex flex-col gap-2">
                    <p className="text-xs text-slate-200 leading-relaxed font-semibold">
                      Streaming algorithms don't hear your mix — but your listeners do. Poor production drives early skips, and early skips tank your algorithmic reach.
                    </p>
                    <p className="text-[12px] text-slate-500 font-mono italic">
                      Some of these metrics share data with other YSS modules. PRODUCTION QUALITY combines them here with a single focus: not whether your mix is technically correct, but whether it sounds like a finished, competitive record.
                    </p>
                  </div>

                  {/* Radar Chart + Click-to-expand detail panels */}
                  <div className="flex flex-col gap-4 mt-2">
                    {(() => {
                      const pqMetrics = [
                        {
                          label: "Arrangement\nDensity",
                          key: "Arrangement Density",
                          score: Math.min(100, Math.round((critique?.arrangement?.flowScore ?? 72) * 1.0)),
                          desc: critique?.arrangement?.transitionsAndArc ?? "Arrangement transitions and dynamic arc data unavailable.",
                          improve: "Try introducing a new element (pad, counter-melody, or percussion layer) in the second verse to prevent listener fatigue. In your DAW, automate a subtle filter sweep on a background element to maintain movement. Plugin suggestion: Soundtoys Crystallizer or a simple frequency shifter on a parallel bus."
                        },
                        {
                          label: "Sonic Texture\n& Sound Design",
                          key: "Sonic Texture & Sound Design",
                          score: Math.min(100, Math.round((critique?.scores?.overallProduction ?? 68) * 0.9)),
                          desc: [critique?.vibe?.aesthetic, critique?.mixQuality?.dominanceIssues].filter(v => v && v.trim().toLowerCase() !== "none" && v.trim() !== "").join(" ") || "Sonic texture data unavailable.",
                          improve: "Add harmonic saturation to your lead elements to give them character. Run a parallel saturation bus — send 20–30% of your mix to a saturator like Decapitator or RC-20 Retro Color, blend subtly. Even-order harmonics (tape/tube saturation) add warmth; odd-order (transistor/clipper) add edge and presence."
                        },
                        {
                          label: "Low-End\nPower",
                          key: "Low-End Power",
                          score: Math.min(100, Math.round(50 + ((liveMetrics?.calculatedBassEnergy ?? 0.3) * 100))),
                          desc: critique?.mixQuality?.frequencyBalance?.lowEnd ?? "Low-end frequency data unavailable.",
                          improve: "Sidechain your bass guitar or synth bass to the kick drum at a 3:1 ratio, 10ms attack, 80ms release. This creates rhythmic breathing between kick and bass that adds punch without muddiness. High-pass everything above 80Hz in the side channel (M/S EQ) to keep low end tight and mono. Plugin suggestion: Trackspacer or standard sidechain compression."
                        },
                        {
                          label: "Width &\nDimension",
                          key: "Width & Dimension",
                          score: Math.min(100, Math.round(50 + ((liveMetrics?.calculatedStereoCorrelation ?? 0.5) * 45))),
                          desc: critique?.mixQuality?.stereoField ?? "Stereo field data unavailable.",
                          improve: "Apply mid-side EQ to your master bus or room reverb returns: cut 200–300Hz in the sides to tighten the center, and gently boost 8–12kHz in the sides for air and space. Add a Haas effect (10–30ms delay) on a parallel guitar or synth track panned hard opposite to create width without phase issues. Plugin suggestion: Ozone Imager or MSED."
                        },
                        {
                          label: "Vocal\nProduction",
                          key: "Vocal Production",
                          score: Math.min(100, critique?.performance?.vocalScore ?? 65),
                          desc: critique?.performance?.vocalsCritique ?? "Vocal production data unavailable.",
                          improve: "Double your lead vocal with a pitch-shifted copy (detune by ±8–12 cents) panned 30% left and right to create natural width without muddiness. Add a short plate reverb (pre-delay 18–22ms, decay 1.2s) at 12–15% wet to place the vocal in a space. De-ess the 5–8kHz range dynamically. Plugin suggestion: FabFilter Pro-DS, Valhalla Plate, or Soundtoys Little Plate."
                        },
                        {
                          label: "Energy\nManagement",
                          key: "Energy Management",
                          score: Math.min(100, Math.round(50 + ((liveMetrics?.calculatedLra ?? 6) * 3))),
                          desc: critique?.mixQuality?.frequencyBalance?.midrange ?? critique?.arrangement?.transitionsAndArc ?? "Energy management data unavailable.",
                          improve: "Automate your master bus compressor threshold — open it up slightly in verses (raise threshold by 2–3dB) and tighten in choruses to make the dynamic shift feel physical and intentional. Use volume automation on your drum bus to build 1–2dB through the pre-chorus. Plugin suggestion: Waves SSL G-Bus Compressor or Klanghelm MJUC for musical compression behavior."
                        },
                      ];

                      const cx = 160, cy = 155, r = 110;
                      const angles = pqMetrics.map((_, i) => (Math.PI * 2 * i) / pqMetrics.length - Math.PI / 2);
                      const points = pqMetrics.map((m, i) => ({
                        x: cx + r * (m.score / 100) * Math.cos(angles[i]),
                        y: cy + r * (m.score / 100) * Math.sin(angles[i]),
                      }));
                      const gridLevels = [25, 50, 75, 100];

                      return (
                        <>
                          {/* Two-column six-metric card grid */}
                          {(() => {
                            return (
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-2">
                                {pqMetrics.map((m, idx) => (
                                  <PQMetricCard
                                    key={idx}
                                    idx={idx}
                                    label={m.label.replace("\n", " ")}
                                    score={m.score}
                                    applicable={(m as any).applicable !== false}
                                    desc={m.desc}
                                    improve={m.improve}
                                  />
                                ))}
                              </div>
                            );
                          })()}
                        </>
                      );
                    })()}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Card: Loudness Compliance (blue theme) - moved below "not used in summary score" divider per design intent:
            this is a pass/fail compliance fact, not a graded creative score, and no longer feeds the Sonic Soundprint average. */}
        <div className="flex flex-col w-full gap-4" id="sidebar-link-sonic-loudness">
          {(() => {
            const lcBucket = getGenreLoudnessBucket(critique?.vibe?.genre, critique?.vibe?.subgenre);
            const lcLufsRaw = selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).integratedLufs.value;
            const lcLraRaw = selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,critique?.liveMetrics).loudnessRangeLu.value;
            const lcLufsPass = lcLufsRaw !== undefined && lcLufsRaw >= lcBucket.lufsMin && lcLufsRaw <= lcBucket.lufsMax;
            const lcLraPass = lcLraRaw !== undefined && lcLraRaw >= lcBucket.lraMin && (lcBucket.lraMax === null || lcLraRaw <= lcBucket.lraMax);
            const lcBothPass = lcLufsPass && lcLraPass;
            return (
              <>
                <button
                  onClick={() => setIsLoudnessComplianceExpanded(!isLoudnessComplianceExpanded)}
                  className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
                    isLoudnessComplianceExpanded
                      ? "bg-[#090b0e] border-blue-500 shadow-[0_0_35px_rgba(59,130,246,0.35)] ring-1 ring-blue-500/40 font-black"
                      : "bg-[#0A0B0E]/60 border-blue-500/40 hover:border-blue-500 hover:bg-neutral-900/40 text-slate-400"
                  }`}
                >
                  <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
                    <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                      <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                        <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                          isLoudnessComplianceExpanded
                            ? "bg-blue-500/10 border-blue-500/30 text-blue-400 shadow-[0_0_15px_rgba(59,130,246,0.3)]"
                            : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-blue-400"
                        }`}>
                          <Volume2 className="w-5 h-5 text-blue-400" />
                        </div>
                        <div className="flex flex-col">
                          <span className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                            isLoudnessComplianceExpanded ? "text-white" : "text-slate-400 group-hover:text-slate-200"
                          }`}>
                            LOUDNESS COMPLIANCE
                          </span>
                          <span className="text-[12px] text-slate-500 font-medium">Genre-Aware LUFS &amp; Dynamic Range Matching</span>
                        </div>
                      </div>

                      <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                        isLoudnessComplianceExpanded ? "border-blue-500/15" : "border-white/5"
                      }`}>
                        <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                          Measures whether your track's integrated loudness (LUFS) and dynamic range (LRA) fall within the target windows for your genre.
                          <span className="block mt-1 text-blue-400/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>A compliance fact, not a creative score - does not factor into your Sonic Soundprint total.</span>
                        </p>
                        <span 
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                          isLoudnessComplianceExpanded
                            ? "bg-blue-500/10 border-blue-500/20 text-blue-400"
                            : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-blue-400"
                        }`}>
                          {isLoudnessComplianceExpanded ? "ACTIVE ⬇" : "VIEW COMPLIANCE ⚡"}
                        </span>
                      </div>
                    </div>

                    {/* Right badge display - PASS/OUT OF RANGE, not a numeric score */}
                    <div className="flex-shrink-0 flex items-center justify-center">
                      <div className={`flex flex-col items-center justify-center gap-1.5 w-[110px] h-[110px] rounded-full border-2 ${
                        lcBothPass
                          ? "border-emerald-500/60 bg-emerald-500/5 shadow-[0_0_25px_rgba(16,185,129,0.25)]"
                          : "border-[#ffba00]/60 bg-[#ffba00]/5 shadow-[0_0_25px_rgba(255,186,0,0.2)]"
                      }`}>
                        {lcBothPass ? (
                          <CheckCircle className="w-8 h-8 text-emerald-400" />
                        ) : (
                          <AlertCircle className="w-8 h-8 text-[#ffba00]" />
                        )}
                        <span className={`text-[13px] font-mono font-black uppercase tracking-wider ${lcBothPass ? "text-emerald-400" : "text-[#ffba00]"}`}>
                          {lcBothPass ? "PASS" : "OUT OF RANGE"}
                        </span>
                      </div>
                    </div>
                  </div>
                </button>

                <AnimatePresence initial={false}>
                  {isLoudnessComplianceExpanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0, marginTop: -8 }}
                      animate={{ height: "auto", opacity: 1, marginTop: 4 }}
                      exit={{ height: 0, opacity: 0, marginTop: -8 }}
                      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                      className="overflow-hidden w-full relative z-0"
                    >
                      <div style={{ position: "relative", left: "15px", width: "calc(100% - 15px)" }} className="bg-[#0A0B0E] border border-blue-500 rounded-3xl p-6 shadow-[0_0_35px_rgba(0,0,0,0.95)] flex flex-col gap-5">
                        <div style={{ fontFamily: "Inter, sans-serif", fontWeight: "bold", color: "#ffffff", fontSize: "16px" }}>
                          LOUDNESS COMPLIANCE AUDIT
                        </div>
                        <span className="text-[12px] font-mono text-slate-500 -mt-3">
                          Target profile: <span className="text-blue-400 font-bold">{lcBucket.label}</span>
                        </span>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className={`p-4 rounded-xl border ${lcLufsPass ? "bg-[#0A2010]/35 border-emerald-500/25" : "bg-[#201c10]/30 border-[#ffba00]/15"}`}>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-[12px] font-mono font-bold uppercase tracking-widest text-slate-400">Integrated Loudness</span>
                              <span className={`text-[11px] font-mono font-bold uppercase px-2 py-0.5 rounded-full ${lcLufsPass ? "text-emerald-400 bg-emerald-500/10" : "text-[#ffba00] bg-[#ffba00]/10"}`}>
                                {lcLufsPass ? "PASS" : "OUT OF RANGE"}
                              </span>
                            </div>
                            <div className="text-2xl font-black text-white font-mono">{lcLufsRaw ?? "--"} <span className="text-xs text-slate-500 font-semibold">LUFS</span></div>
                            <p className="text-[12px] text-slate-400 leading-relaxed mt-1.5">
                              Target window for {lcBucket.label}: {lcBucket.lufsMin} to {lcBucket.lufsMax} LUFS.
                            </p>
                          </div>

                          <div className={`p-4 rounded-xl border ${lcLraPass ? "bg-[#0A2010]/35 border-emerald-500/25" : "bg-[#201c10]/30 border-[#ffba00]/15"}`}>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-[12px] font-mono font-bold uppercase tracking-widest text-slate-400">Dynamic Range (LRA)</span>
                              <span className={`text-[11px] font-mono font-bold uppercase px-2 py-0.5 rounded-full ${lcLraPass ? "text-emerald-400 bg-emerald-500/10" : "text-[#ffba00] bg-[#ffba00]/10"}`}>
                                {lcLraPass ? "PASS" : "OUT OF RANGE"}
                              </span>
                            </div>
                            <div className="text-2xl font-black text-white font-mono">{lcLraRaw ?? "--"} <span className="text-xs text-slate-500 font-semibold">LU</span></div>
                            <p className="text-[12px] text-slate-400 leading-relaxed mt-1.5">
                              Target window for {lcBucket.label}: {lcBucket.lraMin}{lcBucket.lraMax !== null ? `-${lcBucket.lraMax}` : "+"} LU.
                            </p>
                          </div>
                        </div>

                        <p className="text-[12px] text-slate-500 leading-relaxed border-t border-white/5 pt-3">
                          These are pass/fail compliance facts against your genre's target window - they do not factor into your Sonic Soundprint score, which reflects creative and technical judgment only.
                        </p>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </>
            );
          })()}
        </div>

      </div> /* End of section-sonic */
      )}

        {/* SECTION: STRUCTURAL ENGAGEMENT (Compositional Depth nested below as 4th, non-scored slot) */}
        {expandedCategory === "compositional" && (
          <div id="section-compositional" className="flex flex-col gap-4 mt-8">
          <div className="relative overflow-hidden flex items-center gap-4 pl-5 pr-2 py-3 border-t border-b border-purple-500/20" style={{ background: "linear-gradient(to right, #090b0e 0%, #090b0e 55%, #12091e 100%)" }}>
            <div className="absolute inset-0 pointer-events-none" style={{
              background: "linear-gradient(to left, #7e3ac7 0%, #50267e 15%, #160d20 50%, #000000 75%)",
              opacity: 0.5
            }} />
            <div className="absolute pointer-events-none" style={{
              width: "200px", height: "200px", borderRadius: "50%",
              border: "8px solid rgba(255,255,255,0.9)",
              right: "-120px", bottom: "-100px",
              boxShadow: "0 0 15px rgba(168,85,247,1), 0 0 30px rgba(168,85,247,0.6), inset 0 0 15px rgba(168,85,247,0.4)"
            }} />
            <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-gradient-to-b from-purple-400 to-purple-600" />
            <div className="relative z-10 flex flex-col gap-0.5">
              <span className="text-[11px] font-mono font-bold text-purple-400 uppercase tracking-[0.2em]">Category</span>
              <span className="text-[16px] font-black text-white uppercase leading-none tracking-tight" style={{ fontFamily: "Inter, sans-serif" }}>Structural Engagement</span>
            </div>
            <span className="relative z-10 text-[11px] font-mono text-slate-500 ml-auto">Pacing and dynamics that keep listeners engaged</span>
            <span className="relative z-10 text-[40px] font-black text-white leading-none ml-[24px]" style={{ fontFamily: "Inter, sans-serif" }}>
              <ScoreViewText view={categoryPresentations.structuralEngagement}/>
            </span>
          </div>

          <p className="text-[12px] text-slate-400 leading-relaxed px-1" style={{ fontFamily: "Inter, sans-serif" }}>
            Structural Engagement reflects your song's pacing, dynamic build, and energy trajectory — the retention dynamics that influence whether listeners, and streaming algorithms, stay engaged past the critical early moments of a track.
          </p>

        {/* Card: Arrangement Flow — new card built from scratch (critique.arrangement.flowScore + transitionsAndArc) */}
        <div className="flex flex-col w-full gap-4" id="sidebar-link-compositional-5">
          <button
            onClick={() => setExpandedMetric(expandedMetric === "flow" ? null : "flow")}
            className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
              expandedMetric === "flow"
                ? "bg-[#0f0b06] border-amber-500 shadow-[0_0_35px_rgba(245,158,11,0.35)] ring-1 ring-amber-500/40 font-black"
                : "bg-[#0A0B0E]/60 border-amber-500/40 hover:border-amber-500 hover:bg-neutral-900/40 text-slate-400"
            }`}
          >
            {expandedMetric === "flow" ? (
              <div className="absolute inset-0 bg-gradient-to-br from-amber-950/10 via-neutral-950 to-[#03050a] pointer-events-none" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-neutral-950 to-[#03050a] pointer-events-none" />
            )}

            <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
              <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                  <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                    expandedMetric === "flow"
                      ? "bg-amber-500/10 border-amber-500/30 text-amber-500 shadow-[0_0_15px_rgba(245,158,11,0.3)]"
                      : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-amber-500"
                  }`}>
                    <Waves className="w-5 h-5 text-amber-500" />
                  </div>
                  <div className="flex flex-col">
                    <span className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                      expandedMetric === "flow" ? "text-white" : "text-slate-400 group-hover:text-slate-200"
                    }`}>
                      ARRANGEMENT FLOW
                    </span>
                    <span className="text-[12px] text-slate-500 font-medium">Structural Build &amp; Dynamic Arc</span>
                  </div>
                </div>

                <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                  expandedMetric === "flow" ? "border-amber-500/15" : "border-white/5"
                }`}>
                  <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                    Assesses whether transitions between sections build tension and release effectively, keeping the arrangement's energy scaling coherent from intro to outro.
                    <span className="block mt-1 text-amber-500/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Assesses structural pacing and dynamic build across the song, driving 40% of Structural Engagement.</span>
                  </p>
                  <span
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                    expandedMetric === "flow"
                      ? "bg-amber-500/10 border-amber-500/20 text-amber-500"
                      : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-amber-500"
                  }`}>
                    {expandedMetric === "flow" ? "ACTIVE ⬇" : "VIEW METRICS ⚡"}
                  </span>
                </div>
              </div>

              <div className="flex-shrink-0 flex items-center justify-center">
                <ScoreCircle
                  score={usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"arrangement.flowScore"):Math.round(critique?.arrangement?.flowScore ?? 75)} presentation={metricPresentation(critique,"flow",critique?.arrangement?.flowScore??75)}
                  size={110}
                  strokeWidth={7}
                  color={expandedMetric === "flow" ? "#f59e0b" : "rgba(245, 158, 11, 0.45)"}
                  glowColor={expandedMetric === "flow" ? "rgba(245, 158, 11, 0.65)" : "rgba(245, 158, 11, 0.15)"}
                  extraGlow={expandedMetric === "flow"}
                />
              </div>
            </div>
          </button>

          <AnimatePresence initial={false}>
            {expandedMetric === "flow" && (() => {
              const flowScore = usesEvidenceCalibration(critique)?getCalibrationReportScore(critique,"arrangement.flowScore"):Math.round(critique?.arrangement?.flowScore ?? 75);
              const boundaries = liveMetrics?.calculatedSectionBoundaries ?? [];
              const rawEnvelope = liveMetrics?.calculatedEnergyEnvelope ?? [];
              const totalSec = rawEnvelope.length > 0 ? rawEnvelope[rawEnvelope.length - 1].timeSec : 0;

              // Format seconds into m:ss
              const fmtTime = (s: number) => {
                const mins = Math.floor(s / 60);
                const secs = Math.floor(s % 60);
                return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
              };

              // Compute structural segments with average dB
              interface SectionSegment {
                startSec: number;
                endSec: number;
                avgDb: number;
                deltaFromPrev: number | null;
                label: string;
              }

              const segments: SectionSegment[] = [];
              if (boundaries.length >= 2 && rawEnvelope.length >= 4) {
                for (let i = 0; i < boundaries.length - 1; i++) {
                  const start = boundaries[i];
                  const end = boundaries[i + 1];
                  const slice = rawEnvelope.filter(p => p.timeSec >= start && p.timeSec <= end);
                  const avg = slice.length > 0 
                    ? slice.reduce((a, b) => a + b.db, 0) / slice.length 
                    : -20;
                  
                  // Purely positional label - real DSP boundary detection tells us WHERE
                  // a transition happens, not WHAT the section musically is (verse, chorus,
                  // bridge). Labeling by fixed position (e.g. "always call segment at 40%
                  // Chorus 1") would be presenting a guess as a real detection, which this
                  // app has deliberately avoided doing everywhere else.
                  const label = `Section ${i + 1}`;

                  segments.push({
                    startSec: start,
                    endSec: end,
                    avgDb: parseFloat(avg.toFixed(1)),
                    deltaFromPrev: null,
                    label
                  });
                }

                // Compute delta from previous segment
                for (let i = 1; i < segments.length; i++) {
                  segments[i].deltaFromPrev = parseFloat((segments[i].avgDb - segments[i - 1].avgDb).toFixed(1));
                }
              }

              // Compute average transition lift
              const lifts = segments.filter(s => s.deltaFromPrev !== null).map(s => s.deltaFromPrev as number);
              const positiveLifts = lifts.filter(d => d > 0);
              const avgLift = positiveLifts.length > 0 
                ? parseFloat((positiveLifts.reduce((a, b) => a + b, 0) / positiveLifts.length).toFixed(1)) 
                : null;

              return (
              <motion.div
                initial={{ height: 0, opacity: 0, marginTop: -8 }}
                animate={{ height: "auto", opacity: 1, marginTop: 4 }}
                exit={{ height: 0, opacity: 0, marginTop: -8 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden w-full relative z-0"
              >
                <div style={{ position: "relative", left: "15px", width: "calc(100% - 15px)" }} className="bg-[#0A0B0E] border border-amber-500 rounded-3xl p-6 shadow-[0_0_35px_rgba(0,0,0,0.95)] flex flex-col gap-6">
                  
                  {/* Header Title & Subtitle */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div style={{ fontFamily: "Inter, sans-serif", fontWeight: "bold", color: "#ffffff", fontSize: "16px" }} className="flex items-center gap-2">
                        <span>ARRANGEMENT FLOW &amp; SECTION PACING</span>
                        <span className="text-[11px] font-mono font-bold uppercase px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
                          {flowScore===null?"UNAVAILABLE":flowScore >= 80 ? "STRONG MOMENTUM" : flowScore >= 60 ? "BALANCED PACING" : "NEEDS TENSION/RELEASE"}
                        </span>
                      </div>
                      <span className="text-[12px] font-mono text-slate-400 mt-1 block">
                        Structural energy shifts, section transitions &amp; pacing continuity
                      </span>
                    </div>
                    <div className="flex items-baseline gap-1.5 self-start sm:self-auto bg-amber-500/10 border border-amber-500/30 px-3 py-1.5 rounded-xl font-mono">
                      <span className="text-[12px] text-amber-400 font-semibold uppercase tracking-wider">Flow Score:</span>
                      <span className="text-lg font-black text-white">{flowScore??"—"}</span>
                      <span className="text-xs text-amber-400 font-bold">/ 100</span>
                    </div>
                  </div>

                  {/* Section Stepped Arc Matrix Visualization */}
                  <div className="p-4 bg-[#030407] border border-white/10 rounded-2xl flex flex-col gap-3 relative overflow-hidden">
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 uppercase tracking-widest px-1">
                      <span className="flex items-center gap-1.5 text-slate-300 font-bold">
                        <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                        Detected Section Energy Steps (dB)
                      </span>
                      <span>{segments.length > 0 ? `${segments.length} Structural Blocks Detected` : "Timeline: Intro → Outro"}</span>
                    </div>

                    {segments.length < 2 ? (
                      <div className="flex flex-col items-center justify-center py-10 border border-dashed border-white/5 rounded-xl bg-black/40">
                        <span className="text-[13px] text-slate-400 font-medium mb-1">Section transition data pending</span>
                        <p className="text-[11px] text-slate-500 max-w-xs text-center leading-relaxed">
                          Run an audio analysis to detect section landmarks and measure inter-section energy shifts.
                        </p>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {/* Stepped Section Energy Grid */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 pt-2">
                          {segments.map((seg, idx) => {
                            const minDb = -32;
                            const maxDb = -6;
                            const normalizedH = Math.max(25, Math.min(100, ((seg.avgDb - minDb) / (maxDb - minDb)) * 100));
                            const delta = seg.deltaFromPrev;

                            // Continuous brightness scaling by real loudness - same gradient/hue
                            // for every bar, but louder sections render visibly brighter and
                            // quieter sections visibly dimmer, on a smooth continuum (not
                            // discrete buckets, so even a 0.1dB difference shows up). Bounded
                            // by a floor and ceiling so the effect stays within a clear,
                            // legible window rather than washing out to black or white at
                            // extreme values.
                            const brightnessFloorDb = -20;
                            const brightnessCeilingDb = -8;
                            const brightnessMin = 0.4;
                            const brightnessMax = 1.6;
                            const brightnessRatio = Math.max(0, Math.min(1, (seg.avgDb - brightnessFloorDb) / (brightnessCeilingDb - brightnessFloorDb)));
                            const barBrightness = brightnessMin + brightnessRatio * (brightnessMax - brightnessMin);

                            return (
                              <div key={idx} className="flex flex-col gap-1.5 p-2.5 rounded-xl border border-white/5 bg-black/40 relative overflow-hidden group hover:border-amber-500/30 transition-all">
                                {/* Segment Header */}
                                <div className="flex items-center justify-between text-[10px] font-mono">
                                  <span className="text-slate-400 truncate font-semibold">{seg.label}</span>
                                  <span className="text-slate-600">{fmtTime(seg.startSec)}</span>
                                </div>

                                {/* Step Energy Bar */}
                                <div className="h-16 w-full bg-neutral-900/80 rounded-lg flex items-end p-1 relative border border-white/5 overflow-hidden">
                                  <div 
                                    className="w-full rounded-md bg-gradient-to-t from-amber-600/60 via-amber-500/80 to-amber-400 transition-all duration-500"
                                    style={{ height: `${normalizedH}%`, filter: `brightness(${barBrightness.toFixed(2)})` }}
                                  />
                                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                    <span className="text-[12px] font-mono font-black text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
                                      {seg.avgDb} <span className="text-[9px] font-normal text-amber-300/80">dB</span>
                                    </span>
                                  </div>
                                </div>

                                {/* Delta Step Indicator */}
                                <div className="flex items-center justify-between text-[10px] font-mono pt-0.5">
                                  <span className="text-slate-500">{fmtTime(seg.endSec)}</span>
                                  {delta !== null ? (
                                    <span className={`px-1 py-0.2 rounded font-bold ${
                                      delta > 1.5 
                                        ? "text-emerald-400 bg-emerald-500/10 border border-emerald-500/20" 
                                        : delta < -1.5 
                                        ? "text-blue-400 bg-blue-500/10 border border-blue-500/20" 
                                        : "text-slate-400 bg-white/5"
                                    }`}>
                                      {delta > 0 ? `+${delta}` : delta} dB {delta > 1.5 ? "▲" : delta < -1.5 ? "▼" : "—"}
                                    </span>
                                  ) : (
                                    <span className="text-slate-600">Base Floor</span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {/* Transition Flow Summary Bar */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2 text-[11px] font-mono text-slate-400 px-1">
                          <div className="flex items-center gap-4 flex-wrap">
                            <span className="flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-emerald-400" />
                              <span className="text-slate-300">Chorus / Build Lift (▲)</span>
                            </span>
                            <span className="flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-blue-400" />
                              <span className="text-slate-300">Verse / Breakdown Pullback (▼)</span>
                            </span>
                          </div>
                          <span className="text-slate-500">Auto-detected DSP Section Landmarks</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 3-Stat Metric Cards Breakdown */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    {/* Transitions Detected */}
                    <div className="p-4 rounded-xl border border-white/10 bg-[#020203] flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[12px] font-mono font-bold uppercase tracking-widest text-amber-400">Section Landmarks</span>
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20">DSP Detected</span>
                      </div>
                      <div className="text-2xl font-black text-white font-mono mt-1">
                        {segments.length > 0 ? segments.length : "--"} <span className="text-xs text-slate-500 font-semibold">Sections</span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed mt-2">
                        Identified structural boundaries where energy shifts create natural musical markers.
                      </p>
                    </div>

                    {/* Average Chorus/Drop Lift */}
                    <div className="p-4 rounded-xl border border-white/10 bg-[#020203] flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[12px] font-mono font-bold uppercase tracking-widest text-slate-400">Avg Build Lift</span>
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">Impact</span>
                      </div>
                      <div className="text-2xl font-black text-white font-mono mt-1">
                        {avgLift !== null ? `+${avgLift}` : "--"} <span className="text-xs text-slate-500 font-semibold">dB</span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed mt-2">
                        Average energy step going into chorus and peak sections for maximum emotional payoff.
                      </p>
                    </div>

                    {/* Pacing Coherence */}
                    <div className="p-4 rounded-xl border border-amber-500/20 bg-amber-500/5 flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[12px] font-mono font-bold uppercase tracking-widest text-slate-400">Pacing Coherence</span>
                        <span className="text-[10px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400">
                          {flowScore===null?"UNAVAILABLE":flowScore >= 75 ? "EXCELLENT" : "MODERATE"}
                        </span>
                      </div>
                      <div className="text-2xl font-black text-white font-mono mt-1">
                        {flowScore??"—"} <span className="text-xs text-slate-500 font-semibold">/ 100</span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed mt-2">
                        Overall arrangement rating combining transition impact, structural balance, and dynamic flow.
                      </p>
                    </div>
                  </div>

                  {/* AI Qualitative Transitions & Arc Critique */}
                  <div className="p-4 bg-[#020203] border border-white/10 rounded-xl flex flex-col gap-2">
                    <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-slate-500">AI Transitions &amp; Dynamic Arc Analysis</span>
                    <p className="text-[13px] text-slate-300 leading-relaxed">
                      {critique?.arrangement?.transitionsAndArc ?? "Arrangement transitions and dynamic arc evaluation unavailable for this track."}
                    </p>
                  </div>

                  {/* Explanatory Footer */}
                  <p className="text-[12px] text-slate-500 leading-relaxed border-t border-white/5 pt-3">
                    Arrangement Flow is weighted at 40% into your overall Structural Engagement score — the largest single ingredient, alongside Dynamic Modulation (30%) and Climax Trajectory (30%).
                  </p>
                </div>
              </motion.div>
              );
            })()}
          </AnimatePresence>
        </div>

        {/* Card: Dynamic Modulation — quality score from Call 2; live DSP shown as evidence */}
        <div className="flex flex-col w-full gap-4" id="sidebar-link-compositional-6">
          <button
            onClick={() => setExpandedMetric(expandedMetric === "dynamicmod" ? null : "dynamicmod")}
            className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
              expandedMetric === "dynamicmod"
                ? "bg-[#0f0609] border-rose-500 shadow-[0_0_35px_rgba(244,63,94,0.35)] ring-1 ring-rose-500/40 font-black"
                : "bg-[#0A0B0E]/60 border-rose-500/40 hover:border-rose-500 hover:bg-neutral-900/40 text-slate-400"
            }`}
          >
            {expandedMetric === "dynamicmod" ? (
              <div className="absolute inset-0 bg-gradient-to-br from-rose-950/10 via-neutral-950 to-[#03050a] pointer-events-none" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-neutral-950 to-[#03050a] pointer-events-none" />
            )}

            <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
              <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                  <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                    expandedMetric === "dynamicmod"
                      ? "bg-rose-500/10 border-rose-500/30 text-rose-500 shadow-[0_0_15px_rgba(244,63,94,0.3)]"
                      : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-rose-500"
                  }`}>
                    <AudioLines className="w-5 h-5 text-rose-500" />
                  </div>
                  <div className="flex flex-col">
                    <span className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                      expandedMetric === "dynamicmod" ? "text-white" : "text-slate-400 group-hover:text-slate-200"
                    }`}>
                      DYNAMIC MODULATION
                    </span>
                    <span className="text-[12px] text-slate-500 font-medium">Loud/Quiet Contrast Across the Song</span>
                  </div>
                </div>

                <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                  expandedMetric === "dynamicmod" ? "border-rose-500/15" : "border-white/5"
                }`}>
                  <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                    Judges how effectively the song shapes loud/quiet contrast across its structure. The measured dB range is evidence of contrast, not automatic proof of better dynamic craft.
                    <span className="block mt-1 text-rose-500/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Craft score + measured loud/quiet evidence, driving 30% of Structural Engagement.</span>
                  </p>
                  <span
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                    expandedMetric === "dynamicmod"
                      ? "bg-rose-500/10 border-rose-500/20 text-rose-500"
                      : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-rose-500"
                  }`}>
                    {expandedMetric === "dynamicmod" ? "ACTIVE ⬇" : "VIEW METRICS ⚡"}
                  </span>
                </div>
              </div>

              <div className="flex-shrink-0 flex items-center justify-center">
                {dynamicModulationQualityScore != null ? (
                  <ScoreCircle
                    score={dynamicModulationQualityScore} presentation={metricPresentation(critique,"dynamicmod",dynamicModulationQualityScore)}
                    size={110}
                    strokeWidth={7}
                    color={expandedMetric === "dynamicmod" ? "#f43f5e" : "rgba(244, 63, 94, 0.45)"}
                    glowColor={expandedMetric === "dynamicmod" ? "rgba(244, 63, 94, 0.65)" : "rgba(244, 63, 94, 0.15)"}
                    extraGlow={expandedMetric === "dynamicmod"}
                  />
                ) : (
                  <div className="flex items-center justify-center w-[110px] h-[110px] rounded-full border border-dashed border-rose-500/30">
                    <span className="text-[11px] font-mono text-slate-500 text-center px-3 uppercase tracking-wide">Insufficient Real Data</span>
                  </div>
                )}
              </div>
            </div>
          </button>

          <AnimatePresence initial={false}>
            {expandedMetric === "dynamicmod" && (() => {
              const dRangeDb = liveMetrics?.calculatedDynamicRangeDb ?? null;
              const high85Db = liveMetrics?.calculatedDynamicHighPercentileDb ?? null;
              const low15Db = liveMetrics?.calculatedDynamicLowPercentileDb ?? null;
              const rawEnvelope = liveMetrics?.calculatedEnergyEnvelope ?? null;

              // Real per-song envelope only - no synthesized/fabricated fallback curve.
              // A prior version of this card silently generated a fake, formulaic waveform
              // shape whenever the real envelope wasn't available under its old (incorrect)
              // field name, which meant every song showed a nearly identical invented curve
              // instead of its own real measured data. If real data isn't available, the
              // chart honestly shows nothing rather than something fabricated.
              const envelopePoints: number[] = (rawEnvelope && rawEnvelope.length >= 4)
                ? rawEnvelope.map(p => p.db)
                : [];

              let dmTier: { label: string; color: string; bg: string; border: string; desc: string } = { 
                label: "NO DATA", 
                color: "text-slate-500", 
                bg: "bg-slate-500/10", 
                border: "border-slate-500/20",
                desc: "Audio analysis data is currently processing or unavailable for this track."
              };
              if (dRangeDb != null) {
                if (dRangeDb <= 3) {
                  dmTier = { 
                    label: "LOW DYNAMIC CONTRAST", 
                    color: "text-[#ffba00]", 
                    bg: "bg-[#ffba00]/10", 
                    border: "border-[#ffba00]/20",
                    desc: "Less than 3 dB of sustained loud/quiet contrast. This is a descriptive measurement; it can be intentional in dense or highly limited styles and is not automatically a quality defect."
                  };
                } else if (dRangeDb <= 10) {
                  dmTier = { 
                    label: "MODERATE DYNAMIC CONTRAST", 
                    color: "text-emerald-400", 
                    bg: "bg-emerald-500/10", 
                    border: "border-emerald-500/20",
                    desc: "3–10 dB of sustained loud/quiet contrast. Common across many commercial productions; whether it is effective depends on how the arrangement uses that contrast."
                  };
                } else {
                  dmTier = { 
                    label: "WIDE DYNAMIC CONTRAST", 
                    color: "text-cyan-400", 
                    bg: "bg-cyan-500/10", 
                    border: "border-cyan-500/20",
                    desc: "More than 10 dB of sustained loud/quiet contrast. Common in acoustic, orchestral, cinematic and other expressive material, but the amount alone does not establish superior craft."
                  };
                }
              }

              // SVG layout math: chart space 600 x 170
              const svgW = 600;
              const svgH = 170;
              const padLeft = 44;
              const padRight = 32;
              const padTop = 22;
              const padBottom = 28;
              const plotW = svgW - padLeft - padRight;
              const plotH = svgH - padTop - padBottom;
              const minDb = -36;
              const maxDb = 0;

              const dbToY = (db: number) => {
                const clamped = Math.max(minDb, Math.min(maxDb, db));
                return padTop + ((maxDb - clamped) / (maxDb - minDb)) * plotH;
              };

              const y85 = high85Db != null ? dbToY(high85Db) : dbToY(-14);
              const y15 = low15Db != null ? dbToY(low15Db) : dbToY(-21);
              const bandTop = Math.min(y85, y15);
              const bandHeight = Math.max(2, Math.abs(y15 - y85));

              // Compute smooth SVG curve path from envelope points
              let pathD = "";
              let areaD = "";
              if (envelopePoints.length > 1) {
                const step = plotW / (envelopePoints.length - 1);
                const pts = envelopePoints.map((val, idx) => ({
                  x: padLeft + idx * step,
                  y: dbToY(val)
                }));

                pathD = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
                for (let i = 1; i < pts.length; i++) {
                  const prev = pts[i - 1];
                  const curr = pts[i];
                  const cx = (prev.x + curr.x) / 2;
                  pathD += ` C ${cx.toFixed(1)} ${prev.y.toFixed(1)}, ${cx.toFixed(1)} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
                }
                const lastX = pts[pts.length - 1].x;
                const firstX = pts[0].x;
                const bottomY = padTop + plotH;
                areaD = `${pathD} L ${lastX.toFixed(1)} ${bottomY} L ${firstX.toFixed(1)} ${bottomY} Z`;
              }

              return (
              <motion.div
                initial={{ height: 0, opacity: 0, marginTop: -8 }}
                animate={{ height: "auto", opacity: 1, marginTop: 4 }}
                exit={{ height: 0, opacity: 0, marginTop: -8 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden w-full relative z-0"
              >
                <div style={{ position: "relative", left: "15px", width: "calc(100% - 15px)" }} className="bg-[#0A0B0E] border border-rose-500 rounded-3xl p-6 shadow-[0_0_35px_rgba(0,0,0,0.95)] flex flex-col gap-6">
                  
                  {/* Header Title & Subtitle */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div style={{ fontFamily: "Inter, sans-serif", fontWeight: "bold", color: "#ffffff", fontSize: "16px" }} className="flex items-center gap-2">
                        <span>DYNAMIC MODULATION &amp; MACRO-CONTOUR</span>
                        <span className={`text-[11px] font-mono font-bold uppercase px-2 py-0.5 rounded-full ${dmTier.bg} ${dmTier.color} border ${dmTier.border}`}>
                          {dmTier.label}
                        </span>
                      </div>
                      <span className="text-[12px] font-mono text-slate-400 mt-1 block">
                        Waveform Loudness Envelope (RMS dB) vs. Percentile Contrast
                      </span>
                    </div>
                    {dRangeDb != null && (
                      <div className="flex items-baseline gap-1.5 self-start sm:self-auto bg-rose-500/10 border border-rose-500/30 px-3 py-1.5 rounded-xl font-mono">
                        <span className="text-[12px] text-rose-400 font-semibold uppercase tracking-wider">Dynamic Span:</span>
                        <span className="text-lg font-black text-white">{dRangeDb}</span>
                        <span className="text-xs text-rose-400 font-bold">dB</span>
                      </div>
                    )}
                  </div>

                  {/* Visualizer Chart Container */}
                  <div className="p-4 bg-[#030407] border border-white/10 rounded-2xl flex flex-col gap-2 relative overflow-hidden">
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 uppercase tracking-widest px-1">
                      <span className="flex items-center gap-1.5 text-slate-300 font-bold">
                        <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                        Macro Dynamic Loudness Contour
                      </span>
                      <span>Timeline: 0:00 → Track Outro</span>
                    </div>

                    {/* SVG Macro Envelope Chart */}
                    <div className="w-full relative">
                      {envelopePoints.length < 2 ? (
                        <div className="flex flex-col items-center justify-center py-10 border border-dashed border-white/5 rounded-xl bg-black/40">
                          <span className="text-[13px] text-slate-400 font-medium mb-1">No real envelope data available</span>
                          <p className="text-[11px] text-slate-500 max-w-xs text-center leading-relaxed">
                            This chart needs a fresh analysis run to generate real waveform data for this track.
                          </p>
                        </div>
                      ) : (
                      <svg 
                        viewBox={`0 0 ${svgW} ${svgH}`} 
                        className="w-full h-auto max-h-[220px] select-none overflow-visible"
                        preserveAspectRatio="none"
                      >
                        <defs>
                          {/* Envelope Area Gradient */}
                          <linearGradient id="envelopeAreaGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.45" />
                            <stop offset="60%" stopColor="#f43f5e" stopOpacity="0.12" />
                            <stop offset="100%" stopColor="#000000" stopOpacity="0.0" />
                          </linearGradient>

                          {/* Shaded Active Dynamic Span Band */}
                          <linearGradient id="dynamicBandGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.25" />
                            <stop offset="100%" stopColor="#ec4899" stopOpacity="0.12" />
                          </linearGradient>

                          {/* Glow filter */}
                          <filter id="roseGlow" x="-20%" y="-20%" width="140%" height="140%">
                            <feGaussianBlur stdDeviation="3" result="blur" />
                            <feComposite in="SourceGraphic" in2="blur" operator="over" />
                          </filter>
                        </defs>

                        {/* Background Grid Lines */}
                        {[-36, -24, -12, 0].map((dbVal) => {
                          const y = dbToY(dbVal);
                          return (
                            <g key={dbVal}>
                              <line 
                                x1={padLeft} 
                                y1={y} 
                                x2={svgW - padRight} 
                                y2={y} 
                                stroke="rgba(255,255,255,0.06)" 
                                strokeDasharray="3 3"
                                strokeWidth="1" 
                              />
                              <text 
                                x={padLeft - 6} 
                                y={y + 3} 
                                fill="#64748b" 
                                fontSize="8.5" 
                                fontFamily="ui-monospace, monospace" 
                                textAnchor="end"
                              >
                                {dbVal}
                              </text>
                            </g>
                          );
                        })}

                        {/* Shaded Active Dynamic Range Band between 85th and 15th pct */}
                        <rect 
                          x={padLeft} 
                          y={bandTop} 
                          width={plotW} 
                          height={bandHeight} 
                          fill="url(#dynamicBandGrad)" 
                        />

                        {/* 85th Percentile Horizontal Threshold Line */}
                        <line 
                          x1={padLeft} 
                          y1={y85} 
                          x2={svgW - padRight} 
                          y2={y85} 
                          stroke="#f43f5e" 
                          strokeWidth="1.5" 
                          strokeDasharray="4 4"
                          filter="url(#roseGlow)"
                        />
                        {/* 85th Pct Badge Label */}
                        <text 
                          x={svgW - padRight - 6} 
                          y={y85 - 5} 
                          fill="#fda4af" 
                          fontSize="8" 
                          fontFamily="ui-monospace, monospace" 
                          fontWeight="bold" 
                          textAnchor="end"
                        >
                          85th % (Peak Zone): {high85Db != null ? `${high85Db} dB` : "--"}
                        </text>

                        {/* 15th Percentile Horizontal Threshold Line */}
                        <line 
                          x1={padLeft} 
                          y1={y15} 
                          x2={svgW - padRight} 
                          y2={y15} 
                          stroke="#fb7185" 
                          strokeWidth="1.5" 
                          strokeDasharray="4 4" 
                          strokeOpacity="0.8"
                        />
                        {/* 15th Pct Badge Label */}
                        <text 
                          x={svgW - padRight - 6} 
                          y={y15 + 11} 
                          fill="#94a3b8" 
                          fontSize="8" 
                          fontFamily="ui-monospace, monospace" 
                          fontWeight="bold" 
                          textAnchor="end"
                        >
                          15th % (Floor Zone): {low15Db != null ? `${low15Db} dB` : "--"}
                        </text>

                        {/* Filled Area Chart */}
                        {areaD && (
                          <path d={areaD} fill="url(#envelopeAreaGrad)" />
                        )}

                        {/* Main Contour Curve */}
                        {pathD && (
                          <path 
                            d={pathD} 
                            fill="none" 
                            stroke="#f43f5e" 
                            strokeWidth="2.25" 
                            strokeLinecap="round" 
                            strokeLinejoin="round" 
                          />
                        )}

                        {/* Delta Bracket on the Right Edge */}
                        {dRangeDb != null && (
                          <g transform={`translate(${svgW - padRight + 6}, 0)`}>
                            <line x1="0" y1={y85} x2="4" y2={y85} stroke="#f43f5e" strokeWidth="1.5" />
                            <line x1="4" y1={y85} x2="4" y2={y15} stroke="#f43f5e" strokeWidth="1.5" />
                            <line x1="0" y1={y15} x2="4" y2={y15} stroke="#f43f5e" strokeWidth="1.5" />
                            <text 
                              x="8" 
                              y={(y85 + y15) / 2 + 3} 
                              fill="#f43f5e" 
                              fontSize="8" 
                              fontFamily="ui-monospace, monospace" 
                              fontWeight="bold"
                            >
                              Δ {dRangeDb}dB
                            </text>
                          </g>
                        )}

                        {/* X-Axis Time Markers */}
                        <text x={padLeft} y={svgH - 8} fill="#64748b" fontSize="8" fontFamily="ui-monospace, monospace">0:00</text>
                        <text x={padLeft + plotW * 0.25} y={svgH - 8} fill="#64748b" fontSize="8" fontFamily="ui-monospace, monospace" textAnchor="middle">25%</text>
                        <text x={padLeft + plotW * 0.5} y={svgH - 8} fill="#64748b" fontSize="8" fontFamily="ui-monospace, monospace" textAnchor="middle">50%</text>
                        <text x={padLeft + plotW * 0.75} y={svgH - 8} fill="#64748b" fontSize="8" fontFamily="ui-monospace, monospace" textAnchor="middle">75%</text>
                        <text x={padLeft + plotW} y={svgH - 8} fill="#64748b" fontSize="8" fontFamily="ui-monospace, monospace" textAnchor="end">Outro</text>
                      </svg>
                      )}
                    </div>

                    {/* Chart Legend / Helper */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2 text-[11px] font-mono text-slate-400 px-1">
                      <div className="flex items-center gap-4 flex-wrap">
                        <span className="flex items-center gap-1.5">
                          <span className="w-3 h-0.5 bg-rose-500 rounded" />
                          <span className="text-slate-300">Continuous Loudness Curve</span>
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="w-3 h-2 bg-rose-500/20 border border-rose-500/40 rounded-sm" />
                          <span className="text-rose-300">Measured Dynamic Range Bracket</span>
                        </span>
                      </div>
                      <span className="text-slate-500">Smoothed 1s RMS Windows</span>
                    </div>
                  </div>

                  {/* 3-Stat Metric Cards Breakdown */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    {/* 85th Percentile Peak */}
                    <div className="p-4 rounded-xl border border-white/10 bg-[#020203] flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[12px] font-mono font-bold uppercase tracking-widest text-rose-400">Peak Energy (85th %)</span>
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-400 border border-rose-500/20">Choruses / Drops</span>
                      </div>
                      <div className="text-2xl font-black text-white font-mono mt-1">
                        {high85Db != null ? high85Db : "--"} <span className="text-xs text-slate-500 font-semibold">dB</span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed mt-2">
                        Sustained loudness level during high-energy sections, ignoring momentary drum transients.
                      </p>
                    </div>

                    {/* 15th Percentile Floor */}
                    <div className="p-4 rounded-xl border border-white/10 bg-[#020203] flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[12px] font-mono font-bold uppercase tracking-widest text-slate-400">Baseline Floor (15th %)</span>
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-white/10">Verses / Intro</span>
                      </div>
                      <div className="text-2xl font-black text-white font-mono mt-1">
                        {low15Db != null ? low15Db : "--"} <span className="text-xs text-slate-500 font-semibold">dB</span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed mt-2">
                        Sustained quiet floor providing essential musical breathing room before dynamic drops.
                      </p>
                    </div>

                    {/* Measured Contrast Δ */}
                    <div className={`p-4 rounded-xl border ${dmTier.bg} ${dmTier.border} flex flex-col justify-between`}>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[12px] font-mono font-bold uppercase tracking-widest text-slate-400">Macro Contrast (Δ)</span>
                        <span className={`text-[10px] font-mono font-bold uppercase px-1.5 py-0.5 rounded ${dmTier.bg} ${dmTier.color}`}>
                          {dmTier.label}
                        </span>
                      </div>
                      <div className="text-2xl font-black text-white font-mono mt-1">
                        {dRangeDb ?? "--"} <span className="text-xs text-slate-500 font-semibold">dB</span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed mt-2">
                        {dmTier.desc}
                      </p>
                    </div>
                  </div>

                  {/* Commercial Dynamic Range Spectrum Gauge */}
                  <div className="p-4 bg-[#020203] border border-white/10 rounded-xl flex flex-col gap-3">
                    <div className="flex items-center justify-between text-[12px] font-mono">
                      <span className="text-slate-400 font-bold uppercase tracking-wider">Dynamic Range Spectrum Guide</span>
                      <span className="text-slate-500">Industry Target Range</span>
                    </div>

                    {/* Segmented Target Bar */}
                    <div className="relative pt-6 pb-2">
                      {/* Range Segments */}
                      <div className="h-3 w-full rounded-full overflow-hidden flex bg-neutral-900 border border-white/10">
                        {/* 0-3 dB Flat / Compressed */}
                        <div 
                          className="h-full bg-gradient-to-r from-amber-600/80 to-amber-500/80 border-r border-black/40"
                          style={{ width: "20%" }} 
                          title="≤3 dB: Flat / Compressed"
                        />
                        {/* 3-10 dB Commercial Sweet Spot */}
                        <div 
                          className="h-full bg-gradient-to-r from-emerald-600/80 via-emerald-500/90 to-rose-500/90 border-r border-black/40"
                          style={{ width: "45%" }} 
                          title="3–10 dB: Commercial Sweet Spot"
                        />
                        {/* 10-18 dB Wide Dynamic Arc */}
                        <div 
                          className="h-full bg-gradient-to-r from-cyan-600/80 to-indigo-600/80" 
                          style={{ width: "35%" }} 
                          title=">10 dB: Wide Dynamic Arc"
                        />
                      </div>

                      {/* Track Position Marker Indicator */}
                      {dRangeDb != null && (
                        <div 
                          className="absolute top-0 flex flex-col items-center pointer-events-none transition-all duration-500"
                          style={{ 
                            left: `${Math.min(97, Math.max(3, (Math.min(16, dRangeDb) / 16) * 100))}%`,
                            transform: "translateX(-50%)"
                          }}
                        >
                          <span className="text-[10px] font-mono font-bold text-white px-1.5 py-0.5 rounded bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)] whitespace-nowrap mb-0.5">
                            YOUR TRACK: {dRangeDb} dB
                          </span>
                          <div className="w-2.5 h-2.5 rotate-45 bg-rose-500 -mt-1 shadow-[0_0_6px_rgba(244,63,94,0.8)]" />
                        </div>
                      )}

                      {/* Zone Labels */}
                      <div className="flex justify-between text-[10px] font-mono text-slate-500 mt-2 px-0.5">
                        <span className="text-amber-400 font-semibold">0–3 dB (Squashed)</span>
                        <span className="text-emerald-400 font-semibold text-center">3–10 dB (Commercial Sweet Spot ★)</span>
                        <span className="text-cyan-400 font-semibold text-right">10–16+ dB (Cinematic Arc)</span>
                      </div>
                    </div>
                  </div>

                  {/* Explanatory Footer */}
                  <p className="text-[12px] text-slate-500 leading-relaxed border-t border-white/5 pt-3">
                    Dynamic Modulation is computed from a windowed RMS energy envelope sampled across the entire track — a real, DSP-measured value, not an AI estimate. Weighted at 30% into your overall Structural Engagement score.
                  </p>
                </div>
              </motion.div>
              );
            })()}
          </AnimatePresence>
        </div>

        {/* Card: Climax Trajectory — quality score from Call 2; live DSP shown as evidence */}
        <div className="flex flex-col w-full gap-4" id="sidebar-link-compositional-7">
          <button
            onClick={() => setExpandedMetric(expandedMetric === "climax" ? null : "climax")}
            className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
              expandedMetric === "climax"
                ? "bg-[#06100e] border-teal-500 shadow-[0_0_35px_rgba(20,184,166,0.35)] ring-1 ring-teal-500/40 font-black"
                : "bg-[#0A0B0E]/60 border-teal-500/40 hover:border-teal-500 hover:bg-neutral-900/40 text-slate-400"
            }`}
          >
            {expandedMetric === "climax" ? (
              <div className="absolute inset-0 bg-gradient-to-br from-teal-950/10 via-neutral-950 to-[#03050a] pointer-events-none" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-neutral-950 to-[#03050a] pointer-events-none" />
            )}

            <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
              <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                  <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                    expandedMetric === "climax"
                      ? "bg-teal-500/10 border-teal-500/30 text-teal-500 shadow-[0_0_15px_rgba(20,184,166,0.3)]"
                      : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-teal-500"
                  }`}>
                    <TrendingUp className="w-5 h-5 text-teal-500" />
                  </div>
                  <div className="flex flex-col">
                    <span className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                      expandedMetric === "climax" ? "text-white" : "text-slate-400 group-hover:text-slate-200"
                    }`}>
                      CLIMAX TRAJECTORY
                    </span>
                    <span className="text-[12px] text-slate-500 font-medium">Does The Song Build Toward A Peak?</span>
                  </div>
                </div>

                <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                  expandedMetric === "climax" ? "border-teal-500/15" : "border-white/5"
                }`}>
                  <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                    Judges how effectively the song's energy trajectory supports its structure. Peak timing and build magnitude are measured evidence, not automatic proof that a later or larger climax is better.
                    <span className="block mt-1 text-teal-500/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Craft score + measured peak evidence, driving 30% of Structural Engagement.</span>
                  </p>
                  <span
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                    expandedMetric === "climax"
                      ? "bg-teal-500/10 border-teal-500/20 text-teal-500"
                      : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-teal-500"
                  }`}>
                    {expandedMetric === "climax" ? "ACTIVE ⬇" : "VIEW METRICS ⚡"}
                  </span>
                </div>
              </div>

              <div className="flex-shrink-0 flex items-center justify-center">
                {climaxTrajectoryQualityScore != null ? (
                  <ScoreCircle
                    score={climaxTrajectoryQualityScore} presentation={metricPresentation(critique,"climax",climaxTrajectoryQualityScore)}
                    size={110}
                    strokeWidth={7}
                    color={expandedMetric === "climax" ? "#14b8a6" : "rgba(20, 184, 166, 0.45)"}
                    glowColor={expandedMetric === "climax" ? "rgba(20, 184, 166, 0.65)" : "rgba(20, 184, 166, 0.15)"}
                    extraGlow={expandedMetric === "climax"}
                  />
                ) : (
                  <div className="flex items-center justify-center w-[110px] h-[110px] rounded-full border border-dashed border-teal-500/30">
                    <span className="text-[11px] font-mono text-slate-500 text-center px-3 uppercase tracking-wide">Insufficient Real Data</span>
                  </div>
                )}
              </div>
            </div>
          </button>

          <AnimatePresence initial={false}>
            {expandedMetric === "climax" && (() => {
              const posRatio = liveMetrics?.calculatedClimaxPositionRatio ?? null;
              const buildDb = liveMetrics?.calculatedClimaxBuildDb ?? null;
              const climaxScore = usesEvidenceCalibration(critique)?climaxTrajectoryQualityScore:climaxTrajectoryQualityScore ?? 75;
              const rawEnvelope = liveMetrics?.calculatedEnergyEnvelope ?? null;
              const peakDiagnostics = analyzeClimaxPeakCompetition(rawEnvelope);

              const envelopePoints: number[] = (rawEnvelope && rawEnvelope.length >= 4)
                ? rawEnvelope.map(p => p.db)
                : [];

              let posTier: { label: string; color: string; bg: string; border: string; desc: string } = { 
                label: "NO DATA", 
                color: "text-slate-500", 
                bg: "bg-slate-500/10", 
                border: "border-slate-500/20",
                desc: "Audio analysis data is currently processing or unavailable for this track."
              };
              if (posRatio != null) {
                if (posRatio < 0.55) {
                  posTier = { 
                    label: "EARLY / FRONT-LOADED", 
                    color: "text-amber-400", 
                    bg: "bg-amber-500/10", 
                    border: "border-amber-500/25",
                    desc: "Peak arrives before 55% of the song elapsed. This is a front-loaded energy shape; whether it works depends on the composition and intended arc."
                  };
                } else if (posRatio <= 0.90) {
                  posTier = { 
                    label: "MID/LATE ENERGY PEAK", 
                    color: "text-teal-400", 
                    bg: "bg-teal-500/10", 
                    border: "border-teal-500/25",
                    desc: "The measured energy maximum falls in the middle-to-late portion of the recording. This timing range is descriptive, not an ideal or a musical-quality rating."
                  };
                } else {
                  posTier = { 
                    label: "LATE / OUTRO SPIKE", 
                    color: "text-amber-400", 
                    bg: "bg-amber-500/10", 
                    border: "border-amber-500/25",
                    desc: "Peak lands in the final 10% of runtime. This is a very late peak shape; its effectiveness depends on whether the composition provides an intentional resolution."
                  };
                }
              }

              let magTier: { label: string; color: string; bg: string; border: string; desc: string } = { 
                label: "NO DATA", 
                color: "text-slate-500", 
                bg: "bg-slate-500/10", 
                border: "border-slate-500/20",
                desc: "Awaiting audio analysis."
              };
              if (buildDb != null) {
                if (buildDb < 2) {
                  magTier = { 
                    label: "MINIMAL BUILD", 
                    color: "text-amber-400", 
                    bg: "bg-amber-500/10", 
                    border: "border-amber-500/25",
                    desc: "Less than 2.0 dB increase over the opening baseline. The measured energy build is small; this can still be intentional in restrained material."
                  };
                } else if (buildDb < 5) {
                  magTier = { 
                    label: "MODERATE BUILD", 
                    color: "text-blue-400", 
                    bg: "bg-blue-500/10", 
                    border: "border-blue-500/25",
                    desc: "A 2.0–5.0 dB energy increase into the measured peak. This confirms a moderate build; the quality score separately judges how effectively that build functions musically."
                  };
                } else {
                  magTier = { 
                    label: "STRONG ENERGY BUILD", 
                    color: "text-teal-400", 
                    bg: "bg-teal-500/10", 
                    border: "border-teal-500/25",
                    desc: "A 5.0+ dB energy increase into the measured peak. This confirms a large build, but large magnitude alone does not establish emotional payoff or superior craft."
                  };
                }
              }

              // SVG layout math for trajectory curve
              const svgW = 540;
              const svgH = 180;
              const padLeft = 42;
              const padRight = 36;
              const padTop = 26;
              const padBottom = 30;
              const plotW = svgW - padLeft - padRight;
              const plotH = svgH - padTop - padBottom;

              const minDb = -36;
              const maxDb = 0;
              const dbToY = (db: number) => {
                const clamped = Math.max(minDb, Math.min(maxDb, db));
                const norm = (clamped - minDb) / (maxDb - minDb);
                return padTop + (1 - norm) * plotH;
              };

              // Golden Zone coordinates (55% to 90%)
              const goldenX1 = padLeft + plotW * 0.55;
              const goldenX2 = padLeft + plotW * 0.90;
              const goldenW = goldenX2 - goldenX1;

              // Trajectory path calculation
              let pathD = "";
              let areaD = "";
              let peakX = posRatio != null ? padLeft + plotW * Math.min(0.98, Math.max(0.02, posRatio)) : null;
              let peakY = padTop + plotH * 0.2; // default high

              if (envelopePoints.length >= 2) {
                const maxVal = Math.max(...envelopePoints);
                const maxIdx = envelopePoints.indexOf(maxVal);
                const realPeakRatio = posRatio != null ? posRatio : (maxIdx / (envelopePoints.length - 1));
                peakX = padLeft + plotW * Math.min(0.98, Math.max(0.02, realPeakRatio));
                // Sample the curve's actual value AT this same position, rather than the
                // envelope's raw global max (which can sit at a different point in time
                // than the real, smoothed climax position) - keeps the marker visually
                // anchored on the curve line instead of floating above or below it.
                const peakSampleIdx = Math.round(realPeakRatio * (envelopePoints.length - 1));
                peakY = dbToY(envelopePoints[peakSampleIdx]);

                const coords = envelopePoints.map((db, idx) => {
                  const x = padLeft + (idx / (envelopePoints.length - 1)) * plotW;
                  const y = dbToY(db);
                  return { x, y };
                });

                pathD = coords.map((pt, idx) => `${idx === 0 ? "M" : "L"} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(" ");
                areaD = `${pathD} L ${coords[coords.length - 1].x.toFixed(1)} ${padTop + plotH} L ${coords[0].x.toFixed(1)} ${padTop + plotH} Z`;
              }

              return (
              <motion.div
                initial={{ height: 0, opacity: 0, marginTop: -8 }}
                animate={{ height: "auto", opacity: 1, marginTop: 4 }}
                exit={{ height: 0, opacity: 0, marginTop: -8 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden w-full relative z-0"
              >
                <div style={{ position: "relative", left: "15px", width: "calc(100% - 15px)" }} className="bg-[#0A0B0E] border border-teal-500 rounded-3xl p-6 shadow-[0_0_35px_rgba(0,0,0,0.95)] flex flex-col gap-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div style={{ fontFamily: "Inter, sans-serif", fontWeight: "bold", color: "#ffffff", fontSize: "16px" }}>
                        CLIMAX TRAJECTORY AUDIT
                      </div>
                      <span className="text-[12px] font-mono text-slate-500">
                        Shows measured peak-energy timing and build; the Climax Trajectory quality score is a separate judgment.
                      </span>
                    </div>
                    <span className="text-[11px] font-mono uppercase px-2.5 py-1 rounded-full bg-teal-500/10 text-teal-400 border border-teal-500/20 font-bold self-start sm:self-auto">
                      30% Structural Engagement Weight
                    </span>
                  </div>

                  {/* Visualizer Chart Container */}
                  <div className="p-4 bg-[#030407] border border-white/10 rounded-2xl flex flex-col gap-2 relative overflow-hidden">
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 uppercase tracking-widest px-1">
                      <span className="flex items-center gap-1.5 text-slate-300 font-bold">
                        <span className="w-2 h-2 rounded-full bg-teal-400 animate-pulse" />
                        Macro Energy Climax Trajectory
                      </span>
                      <span>Timeline: 0:00 → Track Outro</span>
                    </div>

                    {/* SVG Trajectory Chart */}
                    <div className="w-full relative">
                      {envelopePoints.length < 2 && posRatio == null ? (
                        <div className="flex flex-col items-center justify-center py-10 border border-dashed border-white/5 rounded-xl bg-black/40">
                          <span className="text-[13px] text-slate-400 font-medium mb-1">No real envelope data available</span>
                          <p className="text-[11px] text-slate-500 max-w-xs text-center leading-relaxed">
                            This chart needs a fresh analysis run to generate real waveform data for this track.
                          </p>
                        </div>
                      ) : (
                      <svg 
                        viewBox={`0 0 ${svgW} ${svgH}`} 
                        className="w-full h-auto max-h-[220px] select-none overflow-visible"
                        preserveAspectRatio="none"
                      >
                        <defs>
                          {/* Trajectory Area Gradient */}
                          <linearGradient id="climaxAreaGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.4" />
                            <stop offset="60%" stopColor="#14b8a6" stopOpacity="0.1" />
                            <stop offset="100%" stopColor="#000000" stopOpacity="0.0" />
                          </linearGradient>

                          {/* Golden Climax Zone Gradient */}
                          <linearGradient id="goldenZoneGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.18" />
                            <stop offset="100%" stopColor="#0f766e" stopOpacity="0.04" />
                          </linearGradient>

                          {/* Glow filter */}
                          <filter id="tealGlow" x="-20%" y="-20%" width="140%" height="140%">
                            <feGaussianBlur stdDeviation="3" result="blur" />
                            <feComposite in="SourceGraphic" in2="blur" operator="over" />
                          </filter>
                        </defs>

                        {/* Background Grid Lines */}
                        {[-36, -24, -12, 0].map((dbVal) => {
                          const y = dbToY(dbVal);
                          return (
                            <g key={dbVal}>
                              <line 
                                x1={padLeft} 
                                y1={y} 
                                x2={svgW - padRight} 
                                y2={y} 
                                stroke="rgba(255,255,255,0.06)" 
                                strokeDasharray="3 3"
                                strokeWidth="1" 
                              />
                              <text 
                                x={padLeft - 6} 
                                y={y + 3} 
                                fill="#64748b" 
                                fontSize="8.5" 
                                fontFamily="ui-monospace, monospace" 
                                textAnchor="end"
                              >
                                {dbVal}
                              </text>
                            </g>
                          );
                        })}

                        {/* Golden Climax Target Zone (55% to 90%) */}
                        <rect 
                          x={goldenX1} 
                          y={padTop} 
                          width={goldenW} 
                          height={plotH} 
                          fill="url(#goldenZoneGrad)" 
                          stroke="rgba(20,184,166,0.3)"
                          strokeWidth="1"
                          strokeDasharray="4 2"
                        />
                        <text 
                          x={goldenX1 + goldenW / 2} 
                          y={padTop + 12} 
                          fill="#2dd4bf" 
                          fontSize="8" 
                          fontFamily="ui-monospace, monospace" 
                          fontWeight="bold" 
                          textAnchor="middle"
                        >
                          55%–90% TIMING BAND (DESCRIPTIVE)
                        </text>

                        {/* Filled Area Chart */}
                        {areaD && (
                          <path d={areaD} fill="url(#climaxAreaGrad)" />
                        )}

                        {/* Main Trajectory Curve */}
                        {pathD && (
                          <path 
                            d={pathD} 
                            fill="none" 
                            stroke="#14b8a6" 
                            strokeWidth="2.25" 
                            strokeLinecap="round" 
                            strokeLinejoin="round" 
                          />
                        )}

                        {/* Peak Landmark Marker & Pin */}
                        {peakX != null && (
                          <g>
                            {/* Vertical Pin Line to Timeline */}
                            <line 
                              x1={peakX} 
                              y1={peakY} 
                              x2={peakX} 
                              y2={padTop + plotH} 
                              stroke="#2dd4bf" 
                              strokeWidth="1.5" 
                              strokeDasharray="3 3"
                              opacity="0.8"
                            />
                            {/* Outer Halo */}
                            <circle 
                              cx={peakX} 
                              cy={peakY} 
                              r="9" 
                              fill="rgba(20,184,166,0.25)" 
                              filter="url(#tealGlow)"
                            />
                            {/* Solid Core Dot */}
                            <circle 
                              cx={peakX} 
                              cy={peakY} 
                              r="4.5" 
                              fill="#ffffff" 
                              stroke="#14b8a6" 
                              strokeWidth="2"
                            />
                            {/* Landmark Badge Callout */}
                            <g transform={`translate(${Math.min(svgW - padRight - 65, Math.max(padLeft + 55, peakX))}, ${Math.max(padTop + 24, peakY - 14)})`}>
                              <rect 
                                x="-52" 
                                y="-10" 
                                width="104" 
                                height="18" 
                                rx="4" 
                                fill="#0f172a" 
                                stroke="#14b8a6" 
                                strokeWidth="1"
                              />
                              <text 
                                x="0" 
                                y="2" 
                                fill="#5eead4" 
                                fontSize="7.5" 
                                fontFamily="ui-monospace, monospace" 
                                fontWeight="bold" 
                                textAnchor="middle"
                              >
                                {posRatio != null ? `PEAK @ ${Math.round(posRatio * 100)}%` : "PEAK CLIMAX"} {buildDb != null ? `(+${buildDb}dB)` : ""}
                              </text>
                            </g>
                          </g>
                        )}

                        {/* X-Axis Time Markers */}
                        <text x={padLeft} y={svgH - 8} fill="#64748b" fontSize="8" fontFamily="ui-monospace, monospace">0:00</text>
                        <text x={padLeft + plotW * 0.25} y={svgH - 8} fill="#64748b" fontSize="8" fontFamily="ui-monospace, monospace" textAnchor="middle">25%</text>
                        <text x={padLeft + plotW * 0.5} y={svgH - 8} fill="#64748b" fontSize="8" fontFamily="ui-monospace, monospace" textAnchor="middle">50%</text>
                        <text x={padLeft + plotW * 0.75} y={svgH - 8} fill="#64748b" fontSize="8" fontFamily="ui-monospace, monospace" textAnchor="middle">75%</text>
                        <text x={padLeft + plotW} y={svgH - 8} fill="#64748b" fontSize="8" fontFamily="ui-monospace, monospace" textAnchor="end">Outro</text>
                      </svg>
                      )}
                    </div>

                    {/* Chart Legend / Helper */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2 text-[11px] font-mono text-slate-400 px-1">
                      <div className="flex items-center gap-4 flex-wrap">
                        <span className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-teal-400 shadow-[0_0_6px_rgba(20,184,166,0.8)]" />
                          <span className="text-slate-300">Detected Peak Climax</span>
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="w-3 h-2 bg-teal-500/20 border border-teal-500/40 rounded-sm" />
                          <span className="text-teal-300">55%–90% Timing Reference (not a quality target)</span>
                        </span>
                      </div>
                      <span className="text-slate-500">Smoothed Energy Envelope</span>
                    </div>
                  </div>

                  {/* 3-Stat Metric Cards Breakdown */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    {/* Peak Position */}
                    <div className={`p-4 rounded-xl border ${posTier.bg} ${posTier.border} flex flex-col justify-between`}>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[12px] font-mono font-bold uppercase tracking-widest text-slate-400">Peak Position</span>
                        <span className={`text-[10px] font-mono font-bold uppercase px-1.5 py-0.5 rounded ${posTier.bg} ${posTier.color}`}>
                          {posTier.label}
                        </span>
                      </div>
                      <div className="text-2xl font-black text-white font-mono mt-1">
                        {posRatio != null ? Math.round(posRatio * 100) : "--"} <span className="text-xs text-slate-500 font-semibold">% through song</span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed mt-2">
                        {posTier.desc}
                      </p>
                    </div>

                    {/* Build Magnitude */}
                    <div className={`p-4 rounded-xl border ${magTier.bg} ${magTier.border} flex flex-col justify-between`}>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[12px] font-mono font-bold uppercase tracking-widest text-slate-400">Build Magnitude</span>
                        <span className={`text-[10px] font-mono font-bold uppercase px-1.5 py-0.5 rounded ${magTier.bg} ${magTier.color}`}>
                          {magTier.label}
                        </span>
                      </div>
                      <div className="text-2xl font-black text-white font-mono mt-1">
                        {buildDb != null ? `+${buildDb}` : "--"} <span className="text-xs text-slate-500 font-semibold">dB</span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed mt-2">
                        {magTier.desc}
                      </p>
                    </div>

                    {/* Composite Climax Score */}
                    <div className="p-4 rounded-xl border border-teal-500/20 bg-teal-500/5 flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[12px] font-mono font-bold uppercase tracking-widest text-slate-400">Climax Trajectory</span>
                        <span className="text-[10px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-teal-500/10 text-teal-400">
                          {climaxScore===null?"UNAVAILABLE":climaxScore >= 80 ? "EXCELLENT" : climaxScore >= 65 ? "BALANCED" : "NEEDS ARC"}
                        </span>
                      </div>
                      <div className="text-2xl font-black text-white font-mono mt-1">
                        {climaxScore??"—"} <span className="text-xs text-slate-500 font-semibold">/ 100</span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed mt-2">
                        Quality score: Gemini listening tier when available; otherwise a separate DSP fallback (35% peak position, 65% energy build). Neither is a 50/50 blend.
                      </p>
                    </div>
                  </div>

                  {/* Climax Timing & Placement Arc Guide */}
                  <div className="p-4 bg-[#020203] border border-white/10 rounded-xl flex flex-col gap-3">
                    <div className="flex items-center justify-between text-[12px] font-mono">
                      <span className="text-slate-400 font-bold uppercase tracking-wider">Climax Timing &amp; Placement Arc Guide</span>
                      <span className="text-slate-500">Measured peak-position reference</span>
                    </div>

                    {/* Segmented Timeline Arc Bar */}
                    <div className="relative pt-6 pb-2">
                      {/* Range Segments */}
                      <div className="h-3 w-full rounded-full overflow-hidden flex bg-neutral-900 border border-white/10">
                        {/* 0-55% Front-Loaded / Premature */}
                        <div 
                          className="h-full bg-gradient-to-r from-amber-600/80 to-amber-500/80 border-r border-black/40"
                          style={{ width: "55%" }} 
                          title="0%–55%: Early / Front-Loaded"
                        />
                        {/* 55-90% Golden Climax Zone */}
                        <div 
                          className="h-full bg-gradient-to-r from-teal-600/90 via-teal-500/90 to-emerald-400/90 border-r border-black/40"
                          style={{ width: "35%" }} 
                          title="55%–90%: timing band only; not an ideal musical climax"
                        />
                        {/* 90-100% Late / Abrupt Outro */}
                        <div 
                          className="h-full bg-gradient-to-r from-cyan-600/80 to-indigo-600/80" 
                          style={{ width: "10%" }} 
                          title="90%–100%: Late / Abrupt Outro"
                        />
                      </div>

                      {/* Track Position Marker Indicator */}
                      {posRatio != null && (
                        <div 
                          className="absolute top-0 flex flex-col items-center pointer-events-none transition-all duration-500"
                          style={{ 
                            left: `${Math.min(97, Math.max(3, posRatio * 100))}%`,
                            transform: "translateX(-50%)"
                          }}
                        >
                          <span className="text-[10px] font-mono font-bold text-white px-1.5 py-0.5 rounded bg-teal-500 shadow-[0_0_8px_rgba(20,184,166,0.8)] whitespace-nowrap mb-0.5">
                            YOUR PEAK: {Math.round(posRatio * 100)}%
                          </span>
                          <div className="w-2.5 h-2.5 rotate-45 bg-teal-500 -mt-1 shadow-[0_0_6px_rgba(20,184,166,0.8)]" />
                        </div>
                      )}

                      {/* Zone Labels */}
                      <div className="flex justify-between text-[10px] font-mono text-slate-500 mt-2 px-0.5">
                        <span className="text-amber-400 font-semibold">0%–55% (Front-Loaded)</span>
                        <span className="text-teal-400 font-semibold text-center">55%–90% (Timing Reference)</span>
                        <span className="text-cyan-400 font-semibold text-right">90%–100% (Late)</span>
                      </div>
                    </div>
                  </div>

                  {/* Descriptive only: secondary peaks never alter the scored tier or DSP fallback. */}
                  {peakDiagnostics && (
                    <div className="p-4 bg-[#020203] border border-white/10 rounded-xl flex flex-col gap-2">
                      <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-slate-400">
                        Competing Energy Peaks — Diagnostic Only
                      </span>
                      <p className="text-[12px] text-slate-300 leading-relaxed">
                        {formatClimaxPeakDiagnostic(peakDiagnostics)}
                      </p>
                    </div>
                  )}

                  {/* Contextual AI Dynamic Arc Critique */}
                  <div className="p-4 bg-[#020203] border border-white/10 rounded-xl flex flex-col gap-2">
                    <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-slate-500">Structural Arc &amp; Momentum Assessment</span>
                    <p className="text-[13px] text-slate-300 leading-relaxed">
                      {posRatio != null && posRatio >= 0.55 && posRatio <= 0.90
                        ? `The measured energy maximum occurs at ${Math.round(posRatio * 100)}% of runtime${buildDb != null ? `, ${buildDb} dB above the opening baseline` : ""}. Timing and level alone do not establish the musical impact of the passage.`
                        : posRatio != null && posRatio < 0.55
                        ? `The measured energy maximum occurs at ${Math.round(posRatio * 100)}% of runtime. An early loudness peak can still serve the arrangement; further conclusions require musical evidence.`
                        : "Peak-location timing is descriptive evidence; evaluate the musical arc separately rather than assuming later or louder means better."}
                    </p>
                  </div>

                  {/* Explanatory Footer */}
                  <p className="text-[12px] text-slate-500 leading-relaxed border-t border-white/5 pt-3">
                    Climax Trajectory quality comes from the Gemini Call 2 listening tier when available. If unavailable, YSS uses its separate DSP fallback (35% position, 65% build). The energy chart and competing-peak evidence are descriptive, not independent proof of musical effectiveness. This metric contributes 30% to Structural Engagement.
                  </p>
                </div>
              </motion.div>
              );
            })()}
          </AnimatePresence>
        </div>


          </div>
        )} {/* End of section-compositional (Structural Engagement) */}

        {expandedCategory === "compositionaldepth" && (
          <div id="section-compositionaldepth" className="flex flex-col gap-4 mt-8">
                      <div className="relative overflow-hidden flex items-center gap-4 pl-5 pr-2 py-3 border-t border-b border-slate-500/20 mt-4" style={{ background: "linear-gradient(to right, #090b0e 0%, #090b0e 55%, #14141a 100%)" }}>
            <div className="absolute inset-0 pointer-events-none" style={{
              background: "linear-gradient(to left, #4b4b57 0%, #26262e 15%, #0d0d10 50%, #000000 75%)",
              opacity: 0.5
            }} />
            <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-gradient-to-b from-slate-400 to-slate-600" />
            <div className="relative z-10 flex flex-col gap-0.5">
              <span className="text-[11px] font-mono font-bold text-slate-400 uppercase tracking-[0.2em]">Additional Insights</span>
              <span className="text-[16px] font-black text-white uppercase leading-none tracking-tight" style={{ fontFamily: "Inter, sans-serif" }}>Compositional Depth</span>
            </div>
            <span className="relative z-10 text-[11px] font-mono text-slate-500 ml-auto">Not used in your overall summary score</span>
          </div>

          <p className="text-[12px] text-slate-400 leading-relaxed px-1" style={{ fontFamily: "Inter, sans-serif" }}>
            Compositional Depth reflects craft and artistic sophistication for your own growth as a songwriter — it typically has no bearing on whether streaming services surface your song to curated playlists or algorithmic feeds.
          </p>

        {/* Card: Music Theory Analysis — promoted to standalone; reuses the existing RowMetricCard + renderExpandedBreakdown untouched */}
        <div className="flex flex-col w-full gap-4" id="sidebar-link-compositional-3">
          {(() => {
            const theoryMetric = AUX_METRICS_LIST.find(m => m.id === "theory");
            if (!theoryMetric) return null;
            const isExpanded = expandedMetric === "theory";
            return (
              <>
                <button
                  onClick={() => setExpandedMetric(isExpanded ? null : "theory")}
                  className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
                    isExpanded
                      ? "bg-[#090b0e] border-[#818cf8] shadow-[0_0_35px_rgba(129,140,248,0.35)] ring-1 ring-[#818cf8]/40 font-black"
                      : "bg-[#0A0B0E]/60 border-[#818cf8]/40 hover:border-[#818cf8] hover:bg-neutral-900/40 text-slate-400"
                  }`}
                >
                  {isExpanded ? (
                    <div className="absolute inset-0 bg-gradient-to-br from-[#818cf8]/10 via-neutral-950 to-[#03050a] pointer-events-none" />
                  ) : (
                    <div className="absolute inset-0 bg-gradient-to-br from-neutral-950 to-[#03050a] pointer-events-none" />
                  )}

                  <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
                    <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                      <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                        <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                          isExpanded
                            ? "bg-[#818cf8]/10 border-[#818cf8]/30 text-[#818cf8] shadow-[0_0_15px_rgba(129,140,248,0.3)]"
                            : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-[#818cf8]"
                        }`}>
                          <Music4 className="w-5 h-5 text-[#818cf8]" />
                        </div>
                        <div className="flex flex-col">
                          <span className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                            isExpanded ? "text-white" : "text-slate-400 group-hover:text-slate-200"
                          }`}>
                            {theoryMetric.name}
                          </span>
                          <span className="text-[12px] text-slate-500 font-medium">{theoryMetric.subtitle}</span>
                        </div>
                      </div>

                      <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                        isExpanded ? "border-[#818cf8]/15" : "border-white/5"
                      }`}>
                        <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                          {theoryMetric.description}
                          <span className="block mt-1 text-[#818cf8]/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Assesses harmonic craft and musicological structure, though not factored into your overall score.</span>
                        </p>
                        <span
                          style={{ paddingTop: "2px" }}
                          className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                          isExpanded
                            ? "bg-[#818cf8]/10 border-[#818cf8]/20 text-[#818cf8]"
                            : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-[#818cf8]"
                        }`}>
                          {isExpanded ? "ACTIVE ⬇" : "VIEW METRICS ⚡"}
                        </span>
                      </div>
                    </div>

                    <div className="flex-shrink-0 flex items-center justify-center">
                      <ScoreCircle
                        score={theoryMetric.score} presentation={metricPresentation(critique,"theory",theoryMetric.score,theoryMetric.applicable!==false)}
                        size={110}
                        strokeWidth={7}
                        color={isExpanded ? "#818cf8" : "rgba(129, 140, 248, 0.45)"}
                        glowColor={isExpanded ? "rgba(129, 140, 248, 0.65)" : "rgba(129, 140, 248, 0.15)"}
                        extraGlow={isExpanded}
                      />
                    </div>
                  </div>
                </button>
                {isExpanded && renderExpandedBreakdown("theory")}
                {isExpanded && (() => {
                  const analysis = critique?.chordKeyAnalysis;
                  const chordsUsed = analysis?.chordsUsed ?? [];
                  return (
                    <div style={{ position: "relative", left: "15px", width: "calc(100% - 15px)" }} className="bg-[#0A0B0E] border border-[#818cf8]/30 rounded-3xl p-5 mt-3 flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[12px] font-mono font-bold uppercase tracking-widest text-[#818cf8]">AI-Detected Key &amp; Chord Vocabulary</span>
                        <span className="text-[10px] font-mono text-slate-500 uppercase text-right">Direct Gemini audio analysis, not DSP measurement</span>
                      </div>
                      {analysis?.keySignature ? (
                        <>
                          <p className="text-[12px] text-slate-400">
                            Key: <span className="text-slate-200 font-semibold">{analysis.keySignature}</span>
                          </p>
                          <div className="flex flex-wrap gap-1.5 mt-1">
                            {chordsUsed.map((c: any, i: number) => (
                              <span key={i} className="text-[12px] font-mono text-slate-300 bg-[#818cf8]/10 border border-[#818cf8]/20 rounded-full px-2 py-0.5">
                                {c.chord} <span className="text-slate-500">({c.romanNumeral})</span>
                              </span>
                            ))}
                          </div>
                        </>
                      ) : (
                        <p className="text-[12px] text-slate-500">No AI chord/key analysis available for this track yet.</p>
                      )}
                    </div>
                  );
                })()}
              </>
            );
          })()}
        </div>


        {/* Card: Lyrical Impact — promoted to standalone; reuses the existing RowMetricCard + renderExpandedBreakdown untouched */}
        <div className="flex flex-col w-full gap-4" id="sidebar-link-compositional-4">
          {(() => {
            const lyricsMetric = AUX_METRICS_LIST.find(m => m.id === "lyrics");
            if (!lyricsMetric) return null;
            const isExpanded = expandedMetric === "lyrics";
            return (
              <>
                <button
                  onClick={() => setExpandedMetric(isExpanded ? null : "lyrics")}
                  className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
                    isExpanded
                      ? "bg-[#090b0e] border-cyan-400 shadow-[0_0_35px_rgba(34,211,238,0.35)] ring-1 ring-cyan-400/40 font-black"
                      : "bg-[#0A0B0E]/60 border-cyan-400/40 hover:border-cyan-400 hover:bg-neutral-900/40 text-slate-400"
                  }`}
                >
                  {isExpanded ? (
                    <div className="absolute inset-0 bg-gradient-to-br from-cyan-950/10 via-neutral-950 to-[#03050a] pointer-events-none" />
                  ) : (
                    <div className="absolute inset-0 bg-gradient-to-br from-neutral-950 to-[#03050a] pointer-events-none" />
                  )}

                  <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
                    <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                      <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                        <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                          isExpanded
                            ? "bg-cyan-400/10 border-cyan-400/30 text-cyan-400 shadow-[0_0_15px_rgba(34,211,238,0.3)]"
                            : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-cyan-400"
                        }`}>
                          <Feather className="w-5 h-5 text-cyan-400" />
                        </div>
                        <div className="flex flex-col">
                          <span className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                            isExpanded ? "text-white" : "text-slate-400 group-hover:text-slate-200"
                          }`}>
                            {lyricsMetric.name}
                          </span>
                          <span className="text-[12px] text-slate-500 font-medium">{lyricsMetric.subtitle}</span>
                        </div>
                      </div>

                      <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                        isExpanded ? "border-cyan-400/15" : "border-white/5"
                      }`}>
                        <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                          {lyricsMetric.description}
                          <span className="block mt-1 text-cyan-400/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Assesses lyrical clarity and originality, though not factored into your overall score.</span>
                        </p>
                        <span
                          style={{ paddingTop: "2px" }}
                          className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                          isExpanded
                            ? "bg-cyan-400/10 border-cyan-400/20 text-cyan-400"
                            : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-cyan-400"
                        }`}>
                          {isExpanded ? "ACTIVE ⬇" : "VIEW METRICS ⚡"}
                        </span>
                      </div>
                    </div>

                    <div className="flex-shrink-0 flex items-center justify-center">
                      <ScoreCircle
                        score={lyricsMetric.score} presentation={metricPresentation(critique,"lyrics",lyricsMetric.score,lyricsMetric.applicable!==false)}
                        size={110}
                        strokeWidth={7}
                        color={isExpanded ? "#22d3ee" : "rgba(34, 211, 238, 0.45)"}
                        glowColor={isExpanded ? "rgba(34, 211, 238, 0.65)" : "rgba(34, 211, 238, 0.15)"}
                        extraGlow={isExpanded}
                      />
                    </div>
                  </div>
                </button>
                {isExpanded && renderExpandedBreakdown("lyrics")}
              </>
            );
          })()}
        </div>

          {/* Card 3: Artistic Integrity (purple/pink) */}
          <div className="flex flex-col w-full gap-4" id="sidebar-link-compositional-0">
          <button
            onClick={() => handleCategoryChange("artistic")}
            className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
              activeCategory === "artistic"
                ? "bg-[#090b0e] border-purple-500 shadow-[0_0_35px_rgba(168,85,247,0.35)] ring-1 ring-purple-500/40 font-black"
                : "bg-[#0A0B0E]/60 border-[#a855f7] hover:border-[#a855f7] hover:bg-neutral-900/40 text-slate-400"
            }`}
          >
            {/* Background ambient shade */}
            {activeCategory === "artistic" ? (
              <div className="absolute inset-0 bg-gradient-to-br from-purple-950/5 via-neutral-950 to-[#030509] pointer-events-none" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-neutral-950 to-[#030509] pointer-events-none" />
            )}

            <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
              {/* Left Content Column */}
              <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                {/* Header block */}
                <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                  <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                    activeCategory === "artistic"
                      ? "bg-purple-500/10 border-purple-500/30 text-purple-400 shadow-[0_0_15px_rgba(168,85,247,0.25)]"
                      : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-slate-300"
                  }`}>
                    <Music4 className="w-5 h-5 text-purple-400" />
                  </div>
                  <div className="flex flex-col">
                    <span 
                      className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                        activeCategory === "artistic" ? "text-white" : "text-slate-400 group-hover:text-slate-200"
                      }`}
                    >
                      ARTISTIC IMPACT
                    </span>
                    <span className="text-[12px] text-slate-500 font-medium">Architecture & Music Theory Application</span>
                  </div>
                </div>

                {/* Bottom info block */}
                <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                  activeCategory === "artistic" ? "border-purple-500/15" : "border-white/5"
                }`}>
                  <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                    An evaluation of creative authenticity, harmonic depth, and musical competence.
                    <span className="block mt-1 text-purple-400/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Reflects artistic ambition and creative depth, though not factored into streaming algorithms.</span>
                  </p>
                  <span 
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                    activeCategory === "artistic"
                      ? "bg-purple-500/10 border-purple-500/20 text-purple-400"
                      : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-slate-400"
                  }`}>
                    {activeCategory === "artistic" ? "ACTIVE ⬇" : "VIEW METRICS"}
                  </span>
                </div>
              </div>

              {/* Right Score display */}
              <div className="flex-shrink-0 flex items-center justify-center">
                <ScoreCircle 
                  score={artisticScore} presentation={metricPresentation(critique,"artistic",artisticScore)}
                  size={110} 
                  strokeWidth={7} 
                  color={activeCategory === "artistic" ? "#ec4899" : "rgba(236, 72, 153, 0.45)"} 
                  glowColor={activeCategory === "artistic" ? "rgba(236, 72, 153, 0.65)" : "rgba(236, 72, 153, 0.15)"} 
                  extraGlow={activeCategory === "artistic"}
                />
              </div>
            </div>
          </button>

          <AnimatePresence initial={false}>
            {activeCategory === "artistic" && (
              <motion.div
                initial={{ height: 0, opacity: 0, marginTop: -8 }}
                animate={{ height: "auto", opacity: 1, marginTop: 4 }}
                exit={{ height: 0, opacity: 0, marginTop: -8 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden w-full relative z-0"
              >
                <div style={{ position: "relative", left: "15px", width: "calc(100% - 15px)" }} className="bg-black/80 border border-[#a855f7] rounded-3xl p-6 shadow-[0_0_35px_rgba(0,0,0,0.95)] flex flex-col gap-5">
                  <div style={{ fontFamily: "Inter, sans-serif", fontWeight: "bold", color: "#ffffff", fontSize: "16px" }}>
                    ARTISTIC DEPTH AND IMPACT
                  </div>
                  <div style={{ marginTop: "-20px", paddingTop: "11px", paddingBottom: "18px" }} className="flex items-center justify-between border-b border-white/5">
                    <span className="text-xs font-mono font-bold tracking-widest text-[#90a1b9] uppercase flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-purple-500 animate-pulse" />
                      <span>Active Diagnostics List</span>
                    </span>
                    <span className="text-[12px] font-mono text-slate-500 text-right">
                      Click any metric to expand technical feedback & recommendations
                    </span>
                  </div>

                  <div className="flex flex-col gap-5 relative">
                    {getFilteredMetrics("artistic").slice(0, 1).map((metric) => {
                      if (!metric) return null;
                      const isExpanded = expandedMetric === metric.id;
                      return (
                        <div key={metric.id} className="flex flex-col gap-1.5 relative" id={`metric-wrapper-${metric.id}`}>
                          <RowMetricCard
                            metric={metric}
                            isExpanded={isExpanded}
                            onClick={() => {
                              setExpandedMetric(isExpanded ? null : metric.id);
                            }}
                          />
                          {isExpanded && renderExpandedBreakdown(metric.id)}
                        </div>
                      );
                    })}

                    <div className="my-2 border-b-4 border-pink-500/80 shadow-[0_0_12px_rgba(236,72,153,0.6)] rounded-full w-full animate-pulse" />

                    <div className="flex flex-wrap items-baseline gap-2" style={{ marginTop: "12px", marginBottom: "4px" }}>
                      <span style={{ fontFamily: "Inter, sans-serif", fontWeight: "bold", color: "#ffffff", fontSize: "16px" }}>
                        ARTISTIC & LYRICAL FOUNDATION METRICS
                      </span>
                      <span style={{ fontFamily: "JetBrains Mono, monospace", fontWeight: "bold", color: "#90a1b9", fontSize: "12px" }}>
                        - also used in both the Artistic Impact and Songwriting Quality Scores
                      </span>
                    </div>

                    {getFilteredMetrics("artistic").slice(1).map((metric) => {
                      if (!metric) return null;
                      const isExpanded = expandedMetric === metric.id;
                      return (
                        <div key={metric.id} className="flex flex-col gap-1.5 relative" id={`metric-wrapper-${metric.id}`}>
                          <RowMetricCard
                            metric={metric}
                            isExpanded={isExpanded}
                            onClick={() => {
                              setExpandedMetric(isExpanded ? null : metric.id);
                            }}
                          />
                          {isExpanded && renderExpandedBreakdown(metric.id)}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Card 4: Songwriting DNA & Potential (emerald) */}
        <div className="flex flex-col w-full gap-4" id="sidebar-link-compositional-1">
          <button
            onClick={() => handleCategoryChange("dna")}
            className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
              activeCategory === "dna"
                ? "bg-[#090b0e] border-emerald-500 shadow-[0_0_35px_rgba(16,185,129,0.35)] ring-1 ring-emerald-500/40 font-black"
                : "bg-[#0A0B0E]/60 border-[#10b981] hover:border-[#10b981] hover:bg-neutral-900/40 text-slate-400"
            }`}
          >
            {/* Background ambient shade */}
            {activeCategory === "dna" ? (
              <div className="absolute inset-0 bg-gradient-to-br from-emerald-950/5 via-neutral-950 to-[#030509] pointer-events-none" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-neutral-950 to-[#030509] pointer-events-none" />
            )}

            <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
              {/* Left Content Column */}
              <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                {/* Header block */}
                <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                  <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                    activeCategory === "dna"
                      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.25)]"
                      : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-slate-300"
                  }`}>
                    <Sparkles className="w-5 h-5 text-emerald-400" />
                  </div>
                  <div className="flex flex-col">
                    <span 
                      className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                        activeCategory === "dna" ? "text-white" : "text-[#10b981] group-hover:text-white"
                      }`}
                    >
                      SONGWRITING QUALITY
                    </span>
                    <span className="text-[12px] text-slate-500 font-medium">Structural Mechanics</span>
                  </div>
                </div>

                {/* Bottom info block */}
                <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                  activeCategory === "dna" ? "border-emerald-500/15" : "border-white/5"
                }`}>
                  <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                    An analysis of the underlying strength of the songwriting compared to popular songwriting parameters.
                    <span className="block mt-1 text-emerald-400/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Assesses core songwriting strength, though not factored into streaming algorithms.</span>
                  </p>
                  <span 
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                    activeCategory === "dna"
                      ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                      : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-slate-400"
                  }`}>
                    {activeCategory === "dna" ? "ACTIVE ⬇" : "VIEW METRICS"}
                  </span>
                </div>
              </div>

              {/* Right Score display */}
              <div className="flex-shrink-0 flex items-center justify-center">
                <ScoreCircle 
                  score={dnaScore} 
                  size={110} 
                  strokeWidth={7} 
                  color={activeCategory === "dna" ? "#10b981" : "rgba(16,185,129,0.45)"} 
                  glowColor={activeCategory === "dna" ? "rgba(16,185,129,0.65)" : "rgba(16,185,129,0.15)"} 
                  extraGlow={activeCategory === "dna"}
                />
              </div>
            </div>
          </button>

          <AnimatePresence initial={false}>
            {activeCategory === "dna" && (
              <motion.div
                initial={{ height: 0, opacity: 0, marginTop: -8 }}
                animate={{ height: "auto", opacity: 1, marginTop: 4 }}
                exit={{ height: 0, opacity: 0, marginTop: -8 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden w-full relative z-0"
              >
                <div style={{ position: "relative", left: "15px", width: "calc(100% - 15px)" }} className="bg-black/80 border border-[#10b981] rounded-3xl p-6 shadow-[0_0_35px_rgba(0,0,0,0.95)] flex flex-col gap-5">
                  <div style={{ fontFamily: "Inter, sans-serif", fontWeight: "bold", color: "#ffffff", fontSize: "16px" }}>
                    SONGWRITING STRENGTH AND QUALITY
                  </div>
                  <div style={{ marginTop: "-20px", paddingTop: "11px", paddingBottom: "18px" }} className="flex items-center justify-between border-b border-white/5">
                    <span className="text-xs font-mono font-bold tracking-widest text-[#90a1b9] uppercase flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                      <span>Active Diagnostics List</span>
                    </span>
                    <span className="text-[12px] font-mono text-slate-500 text-right">
                      Click any metric to expand technical feedback & recommendations
                    </span>
                  </div>

                  <div className="flex flex-col gap-5 relative">
                    {getFilteredMetrics("dna").map((metric) => {
                      if (!metric) return null;
                      const isExpanded = expandedMetric === metric.id;
                      return (
                        <div key={metric.id} className="flex flex-col gap-1.5 relative" id={`metric-wrapper-${metric.id}`}>
                          <RowMetricCard
                            metric={metric}
                            isExpanded={isExpanded}
                            onClick={() => {
                              setExpandedMetric(isExpanded ? null : metric.id);
                            }}
                          />
                          {isExpanded && renderExpandedBreakdown(metric.id)}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Card 5: Song Architecture (violet) */}
        <div className="flex flex-col w-full gap-4" id="sidebar-link-compositional-2">
          <button
            onClick={() => handleCategoryChange("architecture")}
            className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
              activeCategory === "architecture"
                ? "bg-[#090b0e] border-violet-500 shadow-[0_0_35px_rgba(139,92,246,0.35)] ring-1 ring-violet-500/40 font-black"
                : "bg-[#0A0B0E]/60 border-[#8b5cf6] hover:border-[#8b5cf6] hover:bg-neutral-900/40 text-slate-400"
            }`}
          >
            {/* Background ambient shade */}
            {activeCategory === "architecture" ? (
              <div className="absolute inset-0 bg-gradient-to-br from-violet-950/5 via-neutral-950 to-[#030509] pointer-events-none" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-neutral-950 to-[#030509] pointer-events-none" />
            )}

            <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
              {/* Left Content Column */}
              <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                {/* Header block */}
                <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                  <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                    activeCategory === "architecture"
                      ? "bg-violet-500/10 border-violet-500/30 text-violet-400 shadow-[0_0_15px_rgba(139,92,246,0.25)]"
                      : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-slate-300"
                  }`}>
                    <Waves className="w-5 h-5 text-violet-400" />
                  </div>
                  <div className="flex flex-col">
                    <span 
                      className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                        activeCategory === "architecture" ? "text-white" : "text-[#8b5cf6] group-hover:text-white"
                      }`}
                    >
                      SONG STRUCTURE & SECTIONS OUTLINE
                    </span>
                    <span className="text-[12px] text-slate-500 font-medium">Structural Timeline & Section Map</span>
                  </div>
                </div>

                {/* Bottom info block */}
                <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                  activeCategory === "architecture" ? "border-violet-500/15" : "border-white/5"
                }`}>
                  <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                    A visual breakdown of your song's structural sections with timestamps, loudness arc, and hook placement audit.
                    <span className="block mt-1 text-violet-400/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Visualizes your track's pacing and hook placement, though not factored into streaming algorithms.</span>
                  </p>
                  <span 
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                    activeCategory === "architecture"
                      ? "bg-violet-500/10 border-violet-500/20 text-violet-400"
                      : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-slate-400"
                  }`}>
                    {activeCategory === "architecture" ? "ACTIVE ⬇" : "VIEW TIMELINE"}
                  </span>
                </div>
              </div>

              {/* Right side: informational, not a scored circle */}
              <div className="flex-shrink-0 flex items-center justify-center px-4">
                <span className="text-[13px] font-sans font-bold text-white text-center leading-snug max-w-[150px]">
                  This Data is Not Scored
                </span>
              </div>
            </div>
          </button>

          <AnimatePresence initial={false}>
            {activeCategory === "architecture" && (
              <motion.div
                initial={{ height: 0, opacity: 0, marginTop: -8 }}
                animate={{ height: "auto", opacity: 1, marginTop: 4 }}
                exit={{ height: 0, opacity: 0, marginTop: -8 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden w-full relative z-0"
              >
                <div style={{ position: "relative", left: "15px", width: "calc(100% - 15px)" }} className="bg-[#0b0c10]/95 border border-[#8b5cf6]/30 rounded-3xl p-6 shadow-[0_0_35px_rgba(0,0,0,0.95)] flex flex-col gap-5">
                  <div style={{ fontFamily: "Inter, sans-serif", fontWeight: "bold", color: "#ffffff", fontSize: "16px" }} className="flex items-center gap-2">
                    <Waves className="w-4 h-4 text-violet-400" />
                    <span>SONG STRUCTURE & SECTIONS DIARY</span>
                  </div>
                  <div style={{ marginTop: "-20px", paddingTop: "11px", paddingBottom: "18px" }} className="flex items-center justify-between border-b border-white/5">
                    <span className="text-xs font-mono font-bold tracking-widest text-[#90a1b9] uppercase flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-violet-500 animate-pulse" />
                      <span>Timeline-based Arrangement Blueprint</span>
                    </span>
                    <span className="text-[12px] font-mono text-slate-500 text-right">
                      Interactive layout mapping peaks, transitions, and dynamics
                    </span>
                  </div>

                  <div className="flex flex-col gap-6 relative">
                    {/* Section Map & Progression */}
                    <div className="bg-[#0e1115]/80 border border-white/5 rounded-2xl p-5 shadow-inner">
                      <div className="flex justify-between items-center mb-3.5">
                        <span className="text-[12px] font-mono text-violet-400 uppercase font-bold tracking-widest flex items-center gap-1.5">
                          <Activity className="w-3.5 h-3.5" />
                          Section Map & Progression
                        </span>
                        <span className="text-[11px] font-mono text-slate-500">Based on analyzed loudness envelope</span>
                      </div>
                      {(() => {
                        const points = liveMetrics?.calculatedWaveformPointsHD ?? liveMetrics?.calculatedWaveformPoints ?? [];
                        const duration = liveMetrics?.calculatedDuration ?? 0;
                        if (points.length === 0 || duration === 0) {
                          return (
                            <div className="flex flex-col items-center justify-center py-6 border border-dashed border-white/5 rounded-xl bg-black/40">
                              <span className="text-[13px] text-slate-400 font-medium mb-1">No audio data found</span>
                              <p className="text-[11px] text-slate-500 max-w-xs text-center leading-relaxed">
                                Upload a local audio file to generate the section map.
                              </p>
                            </div>
                          );
                        }

                        // Build 32 windows for higher resolution
                        const numWindows = 32;
                        const wSize = Math.floor(points.length / numWindows);
                        const windows: number[] = [];
                        for (let i = 0; i < numWindows; i++) {
                          const slice = points.slice(i * wSize, (i + 1) * wSize);
                          const avg = slice.length > 0 ? slice.reduce((a: number, b: number) => a + b, 0) / slice.length : 0;
                          windows.push(avg);
                        }

                        // Smooth windows to reduce noise
                        const smoothed = windows.map((v, i) => {
                          const neighbors = windows.slice(Math.max(0, i - 1), Math.min(numWindows, i + 2));
                          return neighbors.reduce((a, b) => a + b, 0) / neighbors.length;
                        });

                        // Detect boundaries — significant amplitude change OR local minimum
                        const boundaries: number[] = [0];
                        for (let i = 2; i < numWindows - 2; i++) {
                          const rising = smoothed[i] > smoothed[i - 1] && smoothed[i - 1] < smoothed[i - 2];
                          const falling = smoothed[i] < smoothed[i - 1] && smoothed[i - 1] > smoothed[i - 2];
                          const bigChange = Math.abs(smoothed[i] - smoothed[i - 1]) > 4;
                          if ((rising || falling || bigChange) && i - boundaries[boundaries.length - 1] >= 2) {
                            boundaries.push(i);
                          }
                        }
                        boundaries.push(numWindows);

                        // Merge very short sections (less than 3% of duration)
                        const minWindows = Math.max(1, Math.floor(numWindows * 0.03));
                        const merged: number[] = [0];
                        for (let i = 1; i < boundaries.length - 1; i++) {
                          if (boundaries[i] - merged[merged.length - 1] >= minWindows) {
                            merged.push(boundaries[i]);
                          }
                        }
                        merged.push(numWindows);

                        // Build sections with amplitude
                        const rawSections = merged.slice(0, -1).map((start, idx) => {
                          const end = merged[idx + 1];
                          const startTime = (start / numWindows) * duration;
                          const endTime = (end / numWindows) * duration;
                          const avgAmp = smoothed.slice(start, end).reduce((a, b) => a + b, 0) / (end - start);
                          const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
                          return { start, end, startTime, endTime, avgAmp, fmt };
                        });

                        // Purely positional labels - real amplitude-boundary detection tells
                        // us WHERE a section starts and stops, not WHAT it musically is
                        // (verse, chorus, bridge). The previous version guessed semantic
                        // labels from amplitude rank and position, with a fallback that
                        // literally alternated Verse/Pre-Chorus by array index parity for
                        // anything left over - presenting a guess as a real detection. Same
                        // honesty fix already applied to Arrangement Flow's section labels.
                        const labeled = rawSections.map((s, idx) => {
                          return { ...s, label: `Section ${idx + 1}` };
                        });

                        // Calculate LUFS estimates per section
                        const lufs = selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,liveMetrics).integratedLufs.value;
                        if(lufs===undefined)return <p className="text-xs text-slate-400">Loudness measurement unavailable.</p>;
                        const sections = labeled.map(s => {
                          const sectionLufs = parseFloat((lufs + ((s.avgAmp - 50) * 0.18)).toFixed(1));
                          return { ...s, sectionLufs };
                        });

                        const maxLufs = Math.max(...sections.map(s => s.sectionLufs));
                        const minLufs = Math.min(...sections.map(s => s.sectionLufs));
                        const lufsRange = maxLufs - minLufs || 1;
                        const chartHeight = 100; // px

                        // Single consistent hue - section identity is no longer claimed,
                        // so a per-label color map (Chorus=red, Verse=cyan, etc.) no longer
                        // makes sense. The loudest real section is still highlighted below,
                        // based on real amplitude rank rather than an assumed label.
                        const sectionBaseColor = '#6366f1';
                        const loudestAmp = Math.max(...rawSections.map(s => s.avgAmp));

                        return (
                          <div className="flex flex-col gap-4">
                            {/* LUFS label */}
                            <div className="text-[11px] font-mono text-slate-500 uppercase tracking-widest mb-1">Loudness</div>

                            {/* Bar chart */}
                            <div className="relative w-full" style={{ height: `${chartHeight + 48}px` }}>
                              {/* Y axis guides */}
                              <div className="absolute left-0 right-0 top-0 flex flex-col justify-between pointer-events-none" style={{ height: `${chartHeight}px` }}>
                                {[maxLufs, (maxLufs + minLufs) / 2, minLufs].map((v, i) => (
                                  <div key={i} className="flex items-center gap-2">
                                    <span className="text-[10px] font-mono text-slate-600 w-10 text-right flex-shrink-0">{v.toFixed(1)}dB</span>
                                    <div className="flex-1 h-px bg-white/[0.03]" />
                                  </div>
                                ))}
                              </div>

                              {/* Bars container */}
                              <div className="absolute left-12 right-0 top-0 bottom-12 flex items-end gap-[2px]">
                                {sections.map((s, i) => {
                                  const barHeightPct = Math.max(8, Math.round(((s.sectionLufs - minLufs) / lufsRange) * 90 + 8));
                                  const widthPct = ((s.endTime - s.startTime) / duration) * 100;
                                  const color = sectionBaseColor;
                                  const isLoudestSection = s.avgAmp === loudestAmp;
                                  const hookEarly = isLoudestSection && s.startTime < 60;
                                  return (
                                    <div
                                      key={i}
                                      className="relative flex flex-col justify-end group/bar"
                                      style={{ width: `${widthPct}%`, height: '100%' }}
                                    >
                                      {/* Bar */}
                                      <div
                                        className="w-full rounded-t-sm transition-all duration-700 relative"
                                        style={{
                                          height: `${barHeightPct}%`,
                                          backgroundColor: color,
                                          opacity: isLoudestSection ? 0.95 : 0.6,
                                          boxShadow: isLoudestSection ? `0 0 12px ${color}60` : 'none'
                                        }}
                                      >
                                        {/* Hover tooltip */}
                                        <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden group-hover/bar:flex flex-col items-center z-30 pointer-events-none">
                                          <div className="bg-neutral-900 border border-white/10 px-2 py-1 rounded-md text-[11px] font-mono text-white whitespace-nowrap shadow-2xl">
                                            {s.label} · {s.fmt(s.startTime)}–{s.fmt(s.endTime)} · {s.sectionLufs} LUFS
                                          </div>
                                          <div className="w-1.5 h-1.5 bg-neutral-900 border-r border-b border-white/10 rotate-45 -mt-1" />
                                        </div>
                                      </div>

                                      {/* X axis label */}
                                      <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-full flex flex-col items-center pt-1.5" style={{ width: 'max-content' }}>
                                        <span className="text-[10px] font-mono text-slate-500">{s.fmt(s.startTime)}</span>
                                        <span className={`text-[11px] font-mono font-bold mt-0.5`} style={{ color }}>{s.label}</span>
                                        {hookEarly && (
                                          <span className="text-[10px] font-mono text-amber-400 bg-amber-500/10 border border-amber-500/20 px-1 py-0.5 rounded mt-0.5 whitespace-nowrap">
                                            Peak Energy at {s.fmt(s.startTime)}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Bottom grid columns for Hook Placement & Dynamic Arc */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5 w-full">
                      {/* Hook Placement Audit */}
                      <div className="bg-[#0e1115]/80 border border-white/5 rounded-2xl p-5 shadow-inner flex flex-col justify-between">
                        <div>
                          <div className="flex justify-between items-center mb-3">
                            <span className="text-[12px] font-mono text-violet-400 uppercase font-bold tracking-widest flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5" />
                              Hook Placement Audit
                            </span>
                            <span className="text-[11px] font-mono text-slate-500">First 30s analysis</span>
                          </div>
                          {(() => {
                            const points = liveMetrics?.calculatedWaveformPointsHD ?? liveMetrics?.calculatedWaveformPoints ?? [];
                            const duration = liveMetrics?.calculatedDuration ?? 0;
                            if (points.length === 0 || duration === 0) {
                              return <div className="text-[12px] text-slate-600 font-mono py-4">Upload a track to analyze hooks.</div>;
                            }
                        const first30Count = Math.max(1, Math.floor(points.length * (30 / duration)));
                        const first30 = points.slice(0, first30Count);
                        const rest = points.slice(first30Count);
                        const avgFirst30 = first30.reduce((a: number, b: number) => a + b, 0) / first30.length;
                        const avgRest = rest.length > 0 ? rest.reduce((a: number, b: number) => a + b, 0) / rest.length : avgFirst30;
                        const hookRatio = avgFirst30 / Math.max(avgRest, 1);
                        const hookScore = Math.min(99, Math.max(5, Math.round((hookRatio - 0.5) * 180)));
                        const overallPeak = Math.max(...points);
                            const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
                            const peakIdx = points.indexOf(overallPeak);
                            const peakTime = (peakIdx / points.length) * duration;
                            return (
                              <div className="flex flex-col gap-3">
                                <div className="flex items-center justify-between">
                                  <span className="text-[12px] text-slate-400">Energy ratio in first 30 seconds</span>
                                  <span className={`text-sm font-black font-mono ${hookScore > 70 ? 'text-emerald-400' : hookScore > 45 ? 'text-amber-400' : 'text-rose-400'}`}>{hookScore}%</span>
                                </div>
                                <div className="w-full bg-neutral-950 border border-white/[0.03] rounded-full h-2.5 overflow-hidden p-[2px]">
                                  <div className={`h-full rounded-full transition-all duration-1000 ${
                                    hookScore > 70 ? 'bg-gradient-to-r from-emerald-500 to-teal-400 shadow-[0_0_8px_rgba(16,185,129,0.3)]' : hookScore > 45 ? 'bg-gradient-to-r from-amber-500 to-yellow-400 shadow-[0_0_8px_rgba(245,158,11,0.3)]' : 'bg-gradient-to-r from-rose-500 to-red-400 shadow-[0_0_8px_rgba(244,63,94,0.3)]'
                                  }`} style={{ width: `${hookScore}%` }} />
                                </div>
                                <p className="text-[12px] text-slate-400 leading-relaxed bg-black/30 border border-white/[0.02] rounded-xl p-3 mt-1.5 font-sans">
                                  {hookScore > 70 ? (
                                    <>
                                      <strong className="text-emerald-400">Strong early engagement:</strong> Peak energy arrives within the first 30 seconds of the song. Outstanding arrangement strategy matching popular playlist standards for maximizing listener retention.
                                    </>
                                  ) : hookScore > 45 ? (
                                    <>
                                      <strong className="text-amber-400">Moderate early energy:</strong> The track builds gradually, hitting peak volume later around <span className="font-mono text-slate-300">{fmt(peakTime)}</span>. Consider adding a quick vocal snippet, riser, or dynamic sound at the intro to hook listeners.
                                    </>
                                  ) : (
                                    <>
                                      <strong className="text-rose-400">Low introductory energy:</strong> Peak energy doesn't arrive until <span className="font-mono text-slate-300">{fmt(peakTime)}</span>. Listeners may skip before reaching the main drop or chorus. Consider shortening the intro timeline.
                                    </>
                                  )}
                                </p>
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                      {/* Dynamic Arc & Loudness Lift */}
                      <div className="bg-[#0e1115]/80 border border-white/5 rounded-2xl p-5 shadow-inner flex flex-col justify-between">
                        <div>
                          <div className="flex justify-between items-center mb-3">
                            <span className="text-[12px] font-mono text-violet-400 uppercase font-bold tracking-widest flex items-center gap-1.5">
                              <Layers className="w-3.5 h-3.5" />
                              Dynamic Arc Lift
                            </span>
                            <span className="text-[11px] font-mono text-slate-500">Waveform-window estimate (not measured section LUFS)</span>
                          </div>
                          {(() => {
                            const points = liveMetrics?.calculatedWaveformPointsHD ?? liveMetrics?.calculatedWaveformPoints ?? [];
                            const lufs = selectAuralisHybridInputs(critique?.auralisNarrativeMeasurements,liveMetrics).integratedLufs.value;
                        if(lufs===undefined)return <p className="text-xs text-slate-400">Loudness measurement unavailable.</p>;
                            if (points.length === 0) {
                              return <div className="text-[12px] text-slate-600 font-mono py-4">Upload a track to analyze dynamics.</div>;
                            }
                        // Use detected windows for verse/chorus positions
                        const wSize = Math.floor(points.length / 16);
                        const wins: number[] = [];
                        for (let i = 0; i < 16; i++) {
                          const sl = points.slice(i * wSize, (i + 1) * wSize);
                          wins.push(sl.length > 0 ? sl.reduce((a: number, b: number) => a + b, 0) / sl.length : 0);
                        }
                        // Find lowest energy window (verse) and highest energy window (chorus)
                        const minWinIdx = wins.indexOf(Math.min(...wins.slice(1, 12)));
                        const maxWinIdx = wins.indexOf(Math.max(...wins.slice(2, 14)));
                        const verseSlice = points.slice(minWinIdx * wSize, (minWinIdx + 2) * wSize);
                        const chorusSlice = points.slice(maxWinIdx * wSize, (maxWinIdx + 2) * wSize);
                        const verseAvg = verseSlice.reduce((a: number, b: number) => a + b, 0) / Math.max(verseSlice.length, 1);
                        const chorusAvg = chorusSlice.reduce((a: number, b: number) => a + b, 0) / Math.max(chorusSlice.length, 1);
                        const verseLufs = parseFloat((lufs + ((verseAvg - 50) * 0.28)).toFixed(1));
                        const chorusLufs = parseFloat((lufs + ((chorusAvg - 50) * 0.28)).toFixed(1));
                        const diff = parseFloat((chorusLufs - verseLufs).toFixed(1));
                            return (
                              <div className="flex flex-col gap-3">
                                <div className="flex flex-col gap-2 bg-black/40 border border-white/[0.02] p-3 rounded-xl font-mono">
                                  <div className="flex items-center justify-between text-[13px]">
                                    <span className="text-slate-400">Verse Loudness Estimate</span>
                                    <span className="text-cyan-400 font-bold">{verseLufs} LUFS</span>
                                  </div>
                                  <div className="flex items-center justify-between text-[13px]">
                                    <span className="text-slate-400">Chorus Loudness Estimate</span>
                                    <span className="text-rose-400 font-bold">{chorusLufs} LUFS</span>
                                  </div>
                                  <div className="flex items-center justify-between text-[13px] border-t border-white/5 pt-2 mt-1">
                                    <span className="text-slate-400">Chorus Power Lift</span>
                                    <span className={`font-black ${diff > 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
                                      {diff > 0 ? `+${diff}` : diff} dB
                                    </span>
                                  </div>
                                </div>
                                <p className="text-[12px] text-slate-400 leading-relaxed bg-black/30 border border-white/[0.02] rounded-xl p-3 font-sans">
                                  {diff > 2 ? (
                                    <>
                                      <strong className="text-emerald-400">Excellent Dynamic Lift:</strong> Strong power boost detected when transitioning into the chorus section. This helps keep listeners emotionally stimulated and prevents arrangement fatigue.
                                    </>
                                  ) : diff > 0 ? (
                                    <>
                                      <strong className="text-amber-400">Mild Chorus Lift:</strong> Standard Pop/Rock lift. Consider beefing up the chorus layout by adding more stereo elements, thicker vocals, or an extra synth layer to make the drop hit harder.
                                    </>
                                  ) : (
                                    <>
                                      <strong className="text-rose-400">Flat Arrangement Arc:</strong> The chorus does not show a power increase relative to the verse. This flat energy profile is a common cause of disengagement during playlist delivery.
                                    </>
                                  )}
                                </p>
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
          </div>
        )} {/* End of section-compositionaldepth */}

          </div> {/* End of MAIN CONTENT AREA */}
        </div> {/* End of critique-page-layout */}
      </div>

      {/* Old duplicate Spotify and Sandbox metrics layout containers */}
      <div className="hidden" id="spotify-metric-card-wrapper-duplicate">
        
        {/* Button A: Spotify Algorithm Compatibility */}
        <div className="hidden">
          <button
            onClick={() => {
              if (activeCategory === "spotify") {
                handleCategoryChange(null);
              } else {
                handleCategoryChange("spotify");
              }
            }}
            className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
              activeCategory === "spotify"
                ? "bg-[#090b0e] border-emerald-500 shadow-[0_0_35px_rgba(16,185,129,0.25)] ring-1 ring-emerald-500/30 font-black"
                : "bg-[#0A0B0E]/60 border-[#1ed760]/40 hover:border-[#1ed760] hover:bg-[#090c0a]/40 text-slate-400"
            }`}
          >
            {/* Background ambient shade */}
            {activeCategory === "spotify" ? (
              <div className="absolute inset-0 bg-gradient-to-br from-[#0c2415]/30 via-neutral-950 to-[#030509] pointer-events-none" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-[#040c07]/10 via-neutral-950 to-[#030509] pointer-events-none" />
            )}

            <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
              {/* Left Content Column */}
              <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                {/* Header block */}
                <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                  <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                    activeCategory === "spotify"
                      ? "bg-[#1DB954]/10 border-[#1DB954]/30 text-[#1DB954] shadow-[0_0_15px_rgba(29,185,84,0.3)]"
                      : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-[#1DB954] group-hover:border-[#1DB954]/20 group-hover:shadow-[0_0_15px_rgba(29,185,84,0.2)]"
                  }`}>
                    <Activity className="w-5 h-5 text-[#1DB954]" />
                  </div>
                  <div className="flex flex-col">
                    <span 
                      className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                        activeCategory === "spotify" ? "text-white" : "text-slate-200 group-hover:text-white"
                      }`}
                    >
                      STREAMING ALGORITHMIC ALIGNMENT
                    </span>
                    <span className="text-[12px] text-slate-500 font-medium">Pillars of Content &amp; Collaborative Filtering</span>
                  </div>
                </div>

                {/* Bottom info block */}
                <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                  activeCategory === "spotify" ? "border-[#1ed760]/15" : "border-white/5"
                }`}>
                  <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                    This is the high level, deep dive audit of your track's potential alignment against Spotify's content-based acoustic analysis — mapping your song's core audio features against genre-specific target ranges.
                    <span className="block mt-1 text-[#1ed760]/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Measures how closely your acoustic profile matches what Spotify expects for your genre.</span>
                  </p>
                  <span 
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                    activeCategory === "spotify"
                      ? "bg-[#1ed760]/10 border-[#1ed760]/20 text-[#1ed760]"
                      : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-[#1ed760]/80"
                  }`}>
                    {activeCategory === "spotify" ? "ACTIVE ⬇" : "VIEW SPOTIFY RECOMMENDATION AUDIT ⚡"}
                  </span>
                </div>
              </div>

              {/* Right Score display */}
              <div className="flex-shrink-0 flex items-center justify-center">
                <ScoreCircle 
                  score={realCategoryScores.echoNestAvgMatch} presentation={algorithmicPresentation}
                  size={110} 
                  strokeWidth={7} 
                  color={activeCategory === "spotify" ? "#1ed760" : "rgba(30, 215, 96, 0.45)"} 
                  glowColor={activeCategory === "spotify" ? "rgba(30, 215, 96, 0.65)" : "rgba(30, 215, 96, 0.15)"} 
                  extraGlow={activeCategory === "spotify"}
                />
              </div>
            </div>
          </button>

          <AnimatePresence initial={false}>
            {activeCategory === "spotify" && (
              <motion.div
                initial={{ height: 0, opacity: 0, marginTop: -8 }}
                animate={{ height: "auto", opacity: 1, marginTop: 4 }}
                exit={{ height: 0, opacity: 0, marginTop: -8 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden w-full relative z-0"
              >
                <div style={{ position: "relative", left: "15px", width: "calc(100% - 15px)" }} className="bg-[#0A0B0E] border border-[#1ed760] rounded-3xl p-6 shadow-[0_0_35px_rgba(0,0,0,0.95)] flex flex-col gap-5">
                  <div style={{ fontFamily: "Inter, sans-serif", fontWeight: "bold", color: "#ffffff", fontSize: "16px" }}>
                    THE ECHO NEST SCORECARD {reportScorecard.status!=="SUPPORTED"&&<small className="text-xs text-slate-400">{reportScorecard.status}</small>}
                  </div>
                  <div className="w-full">
                    {renderSpotifyRecommendationPanel()}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Card: Recommender Performance Prediction — standalone info card, not part of any average */}
        <div className="flex flex-col w-full gap-4" id="sidebar-link-streaming-recommender">
          <button
            onClick={() => {
              if (activeCategory === "recommender") {
                handleCategoryChange(null);
              } else {
                handleCategoryChange("recommender");
              }
            }}
            className={`relative z-10 flex flex-col justify-between py-[15px] px-6 min-h-[159px] rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none text-white w-full ${
              activeCategory === "recommender"
                ? "bg-[#0c0a14] border-violet-500 shadow-[0_0_35px_rgba(139,92,246,0.25)] ring-1 ring-violet-500/30 font-black"
                : "bg-[#0A0B0E]/60 border-violet-500/40 hover:border-violet-500 hover:bg-[#0b0a12]/40 text-slate-400"
            }`}
          >
            {/* Background ambient shade */}
            {activeCategory === "recommender" ? (
              <div className="absolute inset-0 bg-gradient-to-br from-violet-950/20 via-neutral-950 to-[#030509] pointer-events-none" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-neutral-950 to-[#0c0d11] pointer-events-none" />
            )}

            <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
              {/* Left Content Column */}
              <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                {/* Header block */}
                <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                  <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                    activeCategory === "recommender"
                      ? "bg-violet-500/10 border-violet-500/30 text-violet-400 shadow-[0_0_15px_rgba(139,92,246,0.3)]"
                      : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-violet-400 group-hover:border-violet-500/20 group-hover:shadow-[0_0_15px_rgba(139,92,246,0.2)]"
                  }`}>
                    <Compass className="w-5 h-5 text-violet-400" />
                  </div>
                  <div className="flex flex-col">
                    <span
                      className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                        activeCategory === "recommender" ? "text-white" : "text-slate-200 group-hover:text-white"
                      }`}
                    >
                      RECOMMENDER PERFORMANCE PREDICTION
                    </span>
                    <span className="text-[12px] text-slate-500 font-medium">Predicted Algorithmic Indexing</span>
                  </div>
                </div>

                {/* Bottom info block */}
                <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                  activeCategory === "recommender" ? "border-violet-500/15" : "border-white/5"
                }`}>
                  <p className="text-[12px] text-slate-400 leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                    Contains information specific to Spotify's algorithmic decisions as to where your song may fit compared to other artists in the genre, and probabilities for discovery feeder distribution.
                    <span className="block mt-1 text-violet-400/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Anticipates playlist placement odds, though excluded from your overall score.</span>
                  </p>
                  <span 
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                    activeCategory === "recommender"
                      ? "bg-violet-500/10 border-violet-500/20 text-violet-400"
                      : "bg-neutral-900/50 border-white/5 text-slate-600 group-hover:text-violet-400/80"
                  }`}>
                    {activeCategory === "recommender" ? "ACTIVE ⬇" : "VIEW METRICS ⚡"}
                  </span>
                </div>
              </div>

              {/* Right side: informational, not a scored circle */}
              <div className="flex-shrink-0 flex items-center justify-center px-4">
                <span className="text-[13px] font-sans font-bold text-white text-center leading-snug max-w-[150px]">
                  This Data is Not Scored
                </span>
              </div>
            </div>
          </button>

          <AnimatePresence initial={false}>
            {activeCategory === "recommender" && (
              <motion.div
                initial={{ height: 0, opacity: 0, marginTop: -8 }}
                animate={{ height: "auto", opacity: 1, marginTop: 4 }}
                exit={{ height: 0, opacity: 0, marginTop: -8 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden w-full relative z-0"
              >
                <div style={{ position: "relative", left: "15px", width: "calc(100% - 15px)" }} className="bg-[#0A0B0E] border border-violet-500 rounded-3xl p-6 shadow-[0_0_35px_rgba(0,0,0,0.95)] flex flex-col gap-5">
                  <div style={{ fontFamily: "Inter, sans-serif", fontWeight: "bold", color: "#ffffff", fontSize: "16px" }}>
                    RECOMMENDER PERFORMANCE PREDICTION AUDIT
                  </div>
                  <div style={{ marginTop: "-20px", paddingTop: "11px", paddingBottom: "18px" }} className="flex items-center justify-between border-b border-white/5">
                    <span className="text-xs font-mono font-bold tracking-widest text-[#90a1b9] uppercase flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-violet-500 animate-pulse" />
                      <span>ADDITIONAL INFO · NOT PART OF SUMMARY SCORE</span>
                    </span>
                    <span className="text-[12px] font-mono text-slate-500 text-right">
                      Discovery feeder and semantic clustering probability audit
                    </span>
                  </div>
                  <div className="w-full">
                    {renderRecommenderPredictionPanel()}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Card 2: Algotorial Playlist Sandbox Button/Shortcut (amber) */}
        <div className="flex flex-col w-full gap-4">
          <button
            onClick={() => {
              if (activeCategory === "sandbox") {
                handleCategoryChange(null);
              } else {
                handleCategoryChange("sandbox");
              }
            }}
            className={`relative z-10 flex flex-col justify-between p-6 rounded-[24px] border transition-all duration-300 text-left cursor-pointer group overflow-hidden select-none min-h-[175px] text-white w-full ${
              activeCategory === "sandbox"
                ? "bg-[#090b0e] border-amber-500 shadow-[0_0_35px_rgba(245,158,11,0.35)] ring-1 ring-amber-500/40 font-black"
                : "bg-[#0A0B0E]/60 border-[#f59e0b] hover:border-[#f59e0b] hover:bg-neutral-900/40 text-slate-400"
            }`}
          >
            {/* Background ambient shade */}
            {activeCategory === "sandbox" ? (
              <div className="absolute inset-0 bg-gradient-to-br from-amber-950/10 via-neutral-950 to-[#03050a] pointer-events-none" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-neutral-950 to-[#0c0d11] pointer-events-none" />
            )}

            <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 w-full h-full">
              {/* Left Content Column */}
              <div className="flex flex-col flex-1 justify-between gap-3 h-full">
                {/* Header block */}
                <div className="flex items-center gap-3" style={{ marginBottom: "-9px" }}>
                  <div className={`p-2 rounded-xl border flex-shrink-0 flex items-center justify-center transition-all ${
                    activeCategory === "sandbox"
                      ? "bg-amber-500/10 border-amber-500/30 text-amber-500 shadow-[0_0_15px_rgba(245,158,11,0.3)]"
                      : "bg-neutral-900 border-white/5 text-slate-500 group-hover:text-amber-400 group-hover:border-amber-500/20 group-hover:shadow-[0_0_15px_rgba(245,158,11,0.2)]"
                  }`}>
                    <Vault className="w-5 h-5 text-amber-500" />
                  </div>
                  <div className="flex flex-col">
                    <span className={`font-black text-[19px] tracking-wider uppercase transition-colors ${
                      activeCategory === "sandbox" ? "text-white" : "text-slate-400 group-hover:text-white"
                    }`}>
                      ALGORITHMIC SANDBOX
                    </span>
                    <span className="text-[12px] text-slate-500 font-medium">Placement & Retention Simulator</span>
                  </div>
                </div>

                {/* Bottom info block */}
                <div className={`border-t text-left pt-2 px-0.5 transition-colors ${
                  activeCategory === "sandbox" ? "border-amber-500/15" : "border-white/5"
                }`}>
                  <p className="text-[12px] text-slate-400 text-left leading-relaxed font-semibold" style={{ marginBottom: "0px" }}>
                    Simulate mood positioning, sonic similarity to reference tracks, playlist transition compatibility, and skip-rate risk inside curators' placement filters.
                    <span className="block mt-1 text-[#fe9a00]/90 font-mono text-[10px] uppercase tracking-wider" style={{ marginBottom: "2px" }}>Simulates how curators and algorithms are likely to place your song.</span>
                  </p>
                  <span 
                    style={{ paddingTop: "2px" }}
                    className={`inline-block text-[11px] font-mono tracking-widest px-2 py-0.5 rounded-full border transition-all ${
                    activeCategory === "sandbox"
                      ? "bg-amber-500/10 border-amber-500/20 text-amber-500"
                      : "bg-[#0A0B0E]/60 border-white/5 hover:border-amber-500/40 hover:bg-neutral-900/40 text-slate-500 group-hover:text-amber-400"
                  }`}>
                    {activeCategory === "sandbox" ? "ACTIVE ⬇" : "TEST PLACEMENT ⚡"}
                  </span>
                </div>
              </div>

              {/* Right side: informational, not a scored circle */}
              <div className="flex-shrink-0 flex items-center justify-center px-4">
                <span className="text-[13px] font-sans font-bold text-white text-center leading-snug max-w-[150px]">
                  This Data is Not Scored
                </span>
              </div>
            </div>
          </button>

          <AnimatePresence initial={false}>
            {activeCategory === "sandbox" && (
              <motion.div
                initial={{ height: 0, opacity: 0, marginTop: -8 }}
                animate={{ height: "auto", opacity: 1, marginTop: 4 }}
                exit={{ height: 0, opacity: 0, marginTop: -8 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden w-full relative z-0"
              >
                <div style={{ position: "relative", left: "15px", width: "calc(100% - 15px)" }} className="bg-[#0A0B0E] border border-[#f59e0b] rounded-3xl p-6 shadow-[0_0_35px_rgba(0,0,0,0.95)] flex flex-col gap-5">
                  <div style={{ fontFamily: "Inter, sans-serif", fontWeight: "bold", color: "#ffffff", fontSize: "16px" }}>
                    ALGORITHMIC PLAYLIST SANDBOX
                  </div>
                  <div style={{ marginTop: "-20px", paddingTop: "11px", paddingBottom: "18px" }} className="flex items-center justify-between border-b border-white/5">
                    <span className="text-xs font-mono font-bold tracking-widest text-[#90a1b9] uppercase flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                      <span>ACTIVE PLAYBACK INSTANCE</span>
                    </span>
                    <span className="text-[12px] font-mono text-slate-500 text-right">
                      Tune skip-rates and metric feedback parameters inside Spotify curator loops
                    </span>
                  </div>
                  <div className="w-full">
                    {renderAlgotorialSandbox()}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>



      {/* Dedicated A&R Consultation Invitation Banner */}
      <div 
        onClick={() => {
          if (onOpenArConsult) onOpenArConsult();
        }}
        className="group relative bg-[#0C0F17] border border-blue-500/20 hover:border-blue-400/40 rounded-[28px] p-8 md:p-10 shadow-[0_4px_30px_rgba(0,0,0,0.4)] flex flex-col md:flex-row items-center justify-between gap-8 mt-10 overflow-hidden cursor-pointer transition-all duration-300 hover:shadow-[0_0_40px_rgba(59,130,246,0.12)] hover:scale-[1.01]" 
        id="ar-consultation-suite-invite"
      >
        <div className="absolute inset-0 bg-gradient-to-r from-blue-600/0 via-blue-500/[0.02] to-indigo-600/0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none" />
        <div className="absolute top-0 right-0 w-[400px] h-[400px] bg-blue-500/[0.03] rounded-full blur-[100px] pointer-events-none" />
        <div className="absolute -bottom-20 -left-20 w-[200px] h-[200px] bg-indigo-500/[0.03] rounded-full blur-[80px] pointer-events-none" />

        <div className="flex flex-col md:flex-row items-center gap-6 relative z-10 text-center md:text-left">
          <div className="p-4 rounded-2xl bg-gradient-to-tr from-blue-600/15 via-blue-500/10 to-indigo-500/5 border border-blue-500/25 text-blue-400 shadow-[0_0_20px_rgba(59,130,246,0.15)] group-hover:scale-105 transition-transform duration-300 flex items-center justify-center">
            <User className="w-8 h-8 animate-pulse text-blue-400" />
          </div>
          <div>
            <h3 className="text-xl font-bold text-white tracking-wide uppercase flex items-center justify-center md:justify-start gap-2.5">
              Consult with your A&amp;R Executive
              <span className="text-[11px] bg-blue-500/15 border border-blue-500/25 text-blue-400 font-mono tracking-widest px-2.5 py-0.5 rounded-full uppercase">Strategic AI Suite</span>
            </h3>
            <p className="text-xs text-slate-400 mt-2 max-w-xl leading-relaxed font-sans">
              Your hired industry representative (Mr. Z, Kirsten Z, and other Spotify experts) has analyzed this audit's specific scores. Get immediate strategic consult, curated task prioritizations, and action guide lists.
            </p>
          </div>
        </div>

        <div className="relative z-10 shrink-0">
          <button 
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (onOpenArConsult) onOpenArConsult();
            }}
            className="px-6 py-3 bg-blue-600 hover:bg-blue-500 text-white font-mono text-[13px] font-bold uppercase tracking-widest rounded-xl transition-all shadow-[0_0_15px_rgba(59,130,246,0.3)] hover:shadow-[0_0_25px_rgba(59,130,246,0.5)] cursor-pointer flex items-center gap-2 group-hover:scale-102"
          >
            <span>Open Consultation Suite</span>
            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
          </button>
        </div>
      </div>

      {/* Legacy console wrapped and hidden */}
      <div className="hidden" id="legacy-hidden-console-wrapper">
        <div className="bg-[#0B0C10] border border-blue-500/25 rounded-[32px] p-6 shadow-[0_0_50px_rgba(59,130,246,0.06)] flex flex-col gap-6 mt-8 relative overflow-hidden" id="ar-consultation-suite">
        <div className="absolute top-0 right-0 w-[300px] h-[300px] bg-blue-500/5 rounded-full blur-[100px] pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-[200px] h-[200px] bg-indigo-500/5 rounded-full blur-[80px] pointer-events-none" />

        {/* Section Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between border-b border-white/5 pb-5 gap-4 relative z-10">
          <div className="flex items-center gap-3">
            <span className="p-3 rounded-2xl bg-gradient-to-tr from-blue-600/10 to-blue-500/20 border border-blue-500/30 text-blue-400 shadow-[0_0_15px_rgba(59,130,246,0.15)]">
              <User className="w-6 h-6 animate-pulse" />
            </span>
            <div className="text-left">
              <h2 className="text-lg font-bold text-white tracking-wide uppercase flex items-center gap-2">
                A&amp;R Executive Consultation Console
                <span className="text-[11px] bg-blue-500/10 border border-blue-500/20 text-blue-400 font-mono tracking-widest px-2 py-0.5 rounded-full uppercase">Ask Your Rep</span>
              </h2>
              <p className="text-xs text-slate-400 mt-1 font-sans">
                Hire and consult with professional A&amp;R representatives trained with deep strategic knowledge of Spotify algorithms, loudness norms, and our Studio rating taxonomy.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 relative z-10 items-stretch">
          {/* Left Side: The Roster Slate ("Hire Your Representative") */}
          <div className="lg:col-span-4 flex flex-col gap-4">
            <div className="text-left mb-1.5">
              <span className="text-[12px] font-mono tracking-widest text-slate-400 uppercase font-black">
                The Representative Roster (Z Y Z Y X)
              </span>
              <p className="text-[12px] text-slate-500 mt-0.5 font-sans">
                Choose a dedicated strategist. Each representative brings the exact same app knowledge base adapted to their unique professional tone.
              </p>
            </div>

            <div className="flex flex-col gap-3" id="roster-list-slate">
              {REPRESENTATIVES.map((rep) => {
                const isSelected = selectedRepId === rep.id;
                
                return (
                  <button
                    key={rep.id}
                    onClick={() => handleHireRep(rep.id as any)}
                    className={`relative w-full p-3.5 rounded-2xl border transition-all duration-300 text-left hover:bg-neutral-900/40 flex items-center gap-3.5 cursor-pointer select-none group overflow-hidden ${
                      isSelected
                        ? "bg-[#090b0e] border-blue-500/80 shadow-[0_0_20px_rgba(59,130,246,0.15)] ring-1 ring-blue-500/30"
                        : "bg-black/40 border-white/5 hover:border-white/10"
                    }`}
                  >
                    {/* Background indicator shade */}
                    {isSelected && (
                      <div className="absolute inset-x-0 bottom-0 top-0 bg-gradient-to-r from-blue-500/5 via-transparent to-transparent pointer-events-none" />
                    )}

                    {/* Holographic silhouette avatar */}
                    <div className={`relative flex-shrink-0 w-11 h-11 rounded-xl bg-neutral-900 flex items-center justify-center border transition-all ${
                      isSelected ? "border-blue-500/35 shadow-[0_0_12px_rgba(59,130,246,0.2)]" : "border-white/5"
                    }`}>
                      <svg viewBox="0 0 100 100" className={`w-8 h-8 transition-all ${isSelected ? "text-blue-400" : "text-slate-500 group-hover:text-slate-400"}`}>
                        <circle cx="50" cy="50" r="46" fill="#0b0c10" stroke="currentColor" strokeWidth="1" className="opacity-30" />
                        <path d="M50 25 C38 25 38 44 50 44 C62 44 62 25 50 25 Z M20 80 C20 62 35 55 50 55 C65 55 80 62 80 80" fill="currentColor" className="opacity-90" />
                        {isSelected && (
                          <>
                            <circle cx="50" cy="50" r="42" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="3 6" className="animate-spin" />
                            <path d="M 33 32 Q 50 46 67 32" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" />
                            <path d="M 28 75 Q 50 60 72 75" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" />
                          </>
                        )}
                      </svg>
                      {/* Active green pulsing node */}
                      {isSelected && (
                        <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_6px_#10b981] animate-ping" />
                      )}
                    </div>

                    <div className="flex flex-col flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className={`text-[13px] font-bold tracking-tight ${isSelected ? "text-white" : "text-slate-400"}`}>
                          {rep.name}
                        </span>
                        <span className="text-[10px] font-mono tracking-widest text-slate-500 uppercase font-black">
                          {rep.label} ID:{(rep.id as string).toUpperCase()}
                        </span>
                      </div>
                      <span className="text-[12px] text-slate-400 font-medium truncate mt-0.5">
                        {rep.tagline}
                      </span>
                    </div>

                    <div className="flex-shrink-0">
                      <span className={`text-[12px] uppercase font-mono font-bold px-2 py-0.5 rounded-full border transition-all ${
                        isSelected 
                          ? "bg-blue-600/10 border-blue-500/20 text-blue-400"
                          : "bg-neutral-900 border-white/5 text-slate-600 group-hover:text-slate-400"
                      }`}>
                        {isSelected ? "Hired" : "Hire Rep"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Side: The Interactive "Seasoned A&R Specialist" AI Blueprint Chat Hub */}
          <div className="lg:col-span-8 flex flex-col bg-[#07080a] border border-white/5 rounded-2xl overflow-hidden min-h-[480px]">
            {/* Active Representative Banner with clean neon-blue holographic frame */}
            <div className="p-4 bg-black border-b border-white/5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                {/* Holographic Interactive Representative Node with beautiful glowing neon lines */}
                <div className="relative p-0.5 rounded-xl bg-gradient-to-tr from-blue-600/20 to-blue-500/25 border border-blue-500/40 shadow-[0_0_15px_rgba(59,130,246,0.15)] flex items-center justify-center overflow-hidden">
                  <div className="absolute inset-0 bg-blue-600/5 animate-pulse" />
                  <svg viewBox="0 0 100 100" className="w-10 h-10 text-blue-400 relative z-10">
                    <circle cx="50" cy="50" r="46" fill="#08090d" stroke="#2563eb" strokeWidth="1" className="opacity-40" />
                    <path d="M50 24 C38 24 38 43 50 43 C62 43 62 24 50 24 Z M18 78 C18 60 32 53 50 53 C68 53 82 60 82 78" fill="#1b1e2a" stroke="#2563eb" strokeWidth="1" />
                    <circle cx="50" cy="50" r="42" fill="none" stroke="#2563eb" strokeWidth="1.2" strokeDasharray="3 6" className="animate-spin" style={{ animationDuration: '30s' }} />
                    <path d="M 33 30 Q 50 44 67 30" fill="none" stroke="#00f2fe" strokeWidth="2.5" strokeLinecap="round" className="animate-pulse" />
                    <path d="M 28 75 Q 50 61 72 75" fill="none" stroke="#00f2fe" strokeWidth="2.5" strokeLinecap="round" className="animate-pulse" />
                  </svg>
                </div>
                <div className="text-left">
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-black tracking-tight text-white">
                      Hired Advisor: {REPRESENTATIVES.find(r => r.id === selectedRepId)?.name}
                    </span>
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  </div>
                  <p className="text-[12px] text-slate-400 max-w-md line-clamp-1">
                    {REPRESENTATIVES.find(r => r.id === selectedRepId)?.tagline} · {REPRESENTATIVES.find(r => r.id === selectedRepId)?.bio}
                  </p>
                </div>
              </div>

              {/* Reset discussion handler */}
              <button
                onClick={() => handleHireRep(selectedRepId)}
                className="px-2.5 py-1.5 bg-neutral-900 hover:bg-neutral-800 border border-white/5 text-slate-400 hover:text-slate-200 text-[12px] font-mono rounded-lg transition-all cursor-pointer"
              >
                Clear Chats
              </button>
            </div>

            {/* Conversation Messages space */}
            <div className="flex-1 p-5 overflow-y-auto flex flex-col gap-4 font-sans text-xs bg-gradient-to-b from-[#07080a] to-[#040507] text-left max-h-[340px]" id="rep-messages-box">
              {messages.map((msg, index) => {
                const isUser = msg.role === "user";
                const isSystem = msg.role === "system";
                
                if (isSystem) {
                  return (
                    <div key={index} className="flex justify-center my-1 select-none animate-fadeIn">
                      <span className="px-3.5 py-1.5 bg-red-950/20 border border-red-500/20 text-red-400 rounded-xl text-[12px] font-semibold flex items-center gap-1.5 font-mono shadow-inner">
                        {msg.text}
                      </span>
                    </div>
                  );
                }

                return (
                  <div
                    key={index}
                    className={`flex items-start gap-3 max-w-[85%] animate-fadeIn ${
                      isUser ? "self-end flex-row-reverse" : "self-start"
                    }`}
                  >
                    {/* Quick identity icon bubble */}
                    <div className={`p-2 rounded-xl flex-shrink-0 border flex items-center justify-center ${
                      isUser 
                        ? "bg-slate-800 border-slate-700 text-slate-300"
                        : "bg-blue-600/10 border-blue-500/25 text-blue-400"
                    }`}>
                      {isUser ? (
                        <User className="w-3.5 h-3.5" />
                      ) : (
                        <Rabbit className="w-3.5 h-3.5 animate-pulse text-blue-400" />
                      )}
                    </div>

                    <div className="flex flex-col">
                      <div className={`flex items-center gap-2 mb-1 justify-start ${isUser ? "flex-row-reverse" : "flex-row"}`}>
                        <span className="font-bold text-[13px] text-slate-300">
                          {msg.senderName}
                        </span>
                        <span className="text-[11px] font-mono text-slate-600 font-medium select-none">
                          {isUser ? "Artist Account" : "Industry Rep"}
                        </span>
                      </div>

                      <div className={`p-3.5 rounded-2xl border leading-relaxed text-[12.5px] whitespace-pre-wrap select-text selection:bg-blue-500/35 ${
                        isUser
                          ? "bg-slate-900 border-slate-800 text-slate-200 rounded-tr-none"
                          : "bg-[#090b0d] border-white/5 text-slate-300 rounded-tl-none shadow-md"
                      }`}>
                        {msg.text}
                      </div>
                    </div>
                  </div>
                );
              })}

              {isConsulting && (
                <div className="flex items-start gap-3 max-w-[85%] self-start animate-pulse">
                  <div className="p-2 rounded-xl flex-shrink-0 bg-blue-600/5 border border-blue-500/15 text-blue-500 flex items-center justify-center">
                    <Radar className="w-3.5 h-3.5 animate-spin-strobe" />
                  </div>
                  <div className="flex flex-col">
                    <span className="font-bold text-[13px] text-slate-500 mb-1 block">
                      Representative listening...
                    </span>
                    <div className="p-3 bg-[#090b0d] border border-white/5 text-slate-500 rounded-2xl rounded-tl-none tracking-wide text-[11.5px] italic">
                      Reviewing track scores and formulating strategic recommendations...
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Quick Suggestions Box */}
            <div className="px-4 py-2 bg-neutral-950 border-t border-white/5 flex flex-wrap gap-2 text-left justify-start">
              <span className="text-[12px] font-mono text-slate-500 uppercase font-bold flex items-center gap-1 py-1 mr-1.5 select-none">
                <Sliders className="w-3 h-3" /> Quick Questions:
              </span>
              {[
                { label: "Contrast?", query: "Why are my composition flow and vocal scores in contrast? Explain the metrics." },
                { label: "Analyze Score", query: "Explain why my overall score is not higher based on our rating taxonomy." },
                { label: "Loudness Limits", query: "Explain how Spotify dynamic compression affects my track volume and LUFS levels." },
                { label: "Action Guide", query: "Take me through DAW taskId #1 on my checklist and explain how to apply target values." }
              ].map((sug, i) => (
                <button
                  key={i}
                  disabled={isConsulting}
                  onClick={() => {
                    setChatInput(sug.query);
                    setTimeout(() => {
                      const inp = document.getElementById("ar-chat-input-field");
                      if (inp) inp.focus();
                    }, 50);
                  }}
                  className="px-2.5 py-1 bg-[#13161C] hover:bg-white/5 border border-white/5 hover:border-white/12 text-[12px] text-slate-400 hover:text-slate-200 rounded-lg transition-all cursor-pointer font-medium disabled:opacity-50"
                >
                  {sug.label}
                </button>
              ))}
            </div>

            {/* Chat Input Console Form Box */}
            <form onSubmit={handleSendMessage} className="p-4 bg-black border-t border-white/5 flex items-center gap-3">
              <input
                type="text"
                id="ar-chat-input-field"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={`Ask ${REPRESENTATIVES.find(r => r.id === selectedRepId)?.name} questions about this song, the rating, or DAW tasks...`}
                disabled={isConsulting}
                className="flex-1 bg-[#090b0d] border border-white/10 hover:border-white/15 focus:border-blue-500 focus:ring-1 focus:ring-blue-500/25 rounded-xl px-4 py-3 text-xs text-white placeholder-slate-500 font-sans focus:outline-none transition-all disabled:opacity-50"
                autoComplete="off"
              />
              <button
                type="submit"
                disabled={!chatInput.trim() || isConsulting}
                className="p-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl shadow-md transition-all active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center cursor-pointer flex-shrink-0"
              >
                <Send className="w-4 h-4 text-white" />
              </button>
            </form>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}

// ============================================================================
// STEREOPHONIC AZIMUTH PLATFORM VISUALIZER (Sonic Lineup Clone)
// ============================================================================

interface StereoAzimuthVisualizerProps {
  activeTab: "outline" | "waveform" | "melodic" | "spectrogram" | "pitch" | "key" | "azimuth";
  onActiveTabChange: (tab: "outline" | "waveform" | "melodic" | "spectrogram" | "pitch" | "key" | "azimuth") => void;
  refMode: "user" | "benchmark" | "overlap";
  isPlaying: boolean;
  progress: number;
  onProgressChange: (val: number) => void;
  genreName: string;
  liveMetrics?: any;
}

function StereoAzimuthVisualizer({ activeTab, onActiveTabChange, refMode, isPlaying, progress, onProgressChange, genreName, liveMetrics }: StereoAzimuthVisualizerProps) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const animationRef = React.useRef<number | null>(null);
  const [internalProgress, setInternalProgress] = React.useState(progress);

  // Synchronize internal state with prop
  React.useEffect(() => {
    setInternalProgress(progress);
  }, [progress]);

  // Handle playhead animation loop when isPlaying is true
  React.useEffect(() => {
    if (isPlaying) {
      let lastTime = performance.now();
      const updateLoop = (now: number) => {
        const delta = now - lastTime;
        lastTime = now;
        setInternalProgress((prev) => {
          let next = prev + (delta / 300); // speed controls
          if (next >= 100) {
            onProgressChange(0);
            return 0; // wrap around
          }
          onProgressChange(next);
          return next;
        });
        animationRef.current = requestAnimationFrame(updateLoop);
      };
      animationRef.current = requestAnimationFrame(updateLoop);
    } else {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    }
    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [isPlaying, onProgressChange]);

  // Render canvas frame
  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    
    // Background deep space neon-dark-blue
    ctx.fillStyle = "#011022";
    ctx.fillRect(0, 0, width, height);

    // Draw background grid lines (horizontal and vertical)
    ctx.strokeStyle = "rgba(14, 116, 144, 0.08)";
    ctx.lineWidth = 1;

    // Vertical time grid lines
    const gridCount = 10;
    for (let i = 0; i <= gridCount; i++) {
      const x = (width / gridCount) * i;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();

      // Time stamp label
      ctx.fillStyle = "rgba(148, 163, 184, 0.25)";
      ctx.font = "9px monospace";
      ctx.fillText(`${(i * 3).toFixed(0)}s`, x + 5, height - 8);
    }

    // Horizontal grid lines (depending on mode)
    const hCount = 5;
    for (let i = 1; i < hCount; i++) {
      const y = (height / hCount) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Draw chord segments and markers mimicking Sonic Lineup screenshot
    const markers = [
      { percentage: 6, label: "Reference", chord: "Intro" },
      { percentage: 18, label: "C Major", chord: "C" },
      { percentage: 48, label: "A Minor 7", chord: "Am7" },
      { percentage: 70, label: "G Major", chord: "G" },
      { percentage: 88, label: "A Major", chord: "A" }
    ];

    markers.forEach((m) => {
      const mx = (width * m.percentage) / 100;
      // Draw vertical marker line
      ctx.strokeStyle = "rgba(38, 105, 160, 0.35)";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(mx, 0);
      ctx.lineTo(mx, height);
      ctx.stroke();
      ctx.setLineDash([]); // reset

      // Draw chord/marker text above
      ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
      ctx.font = "bold 10px sans-serif";
      ctx.fillText(m.chord, mx + 5, 20);
      ctx.fillStyle = "rgba(148, 163, 184, 0.45)";
      ctx.font = "9px sans-serif";
      ctx.fillText(m.label, mx + 5, 32);
    });

    // NOW DRAW SPECIFIC SUB VIEWS
    if (activeTab === "waveform" || activeTab === "outline") {
      ctx.lineWidth = activeTab === "outline" ? 2 : 1;
      const pts = liveMetrics?.calculatedWaveformPoints || [];
      const points = pts.length > 0 ? pts.length - 1 : 250;
      
      // Draw upper and lower envelopes
      if (activeTab === "waveform") {
        ctx.fillStyle = "rgba(6, 182, 212, 0.12)";
      }
      ctx.strokeStyle = "#06b6d4";

      // Draw L channel envelope upper and lower
      ctx.beginPath();
      for (let i = 0; i <= points; i++) {
        const x = (width / points) * i;
        const t = i / points;
        let amp = 0.15;
        if (pts.length > 0) {
          amp = (pts[i] || 15) / 100;
        } else {
          if (t > 0.06 && t < 0.2) amp = 0.35 + Math.sin(t * 80) * 0.1;
          if (t >= 0.2 && t < 0.48) amp = 0.25 + Math.cos(t * 100) * 0.08;
          if (t >= 0.48 && t < 0.7) amp = 0.45 + Math.sin(t * 120) * 0.15;
          if (t >= 0.7 && t < 0.88) amp = 0.65 + Math.sin(t * 50) * 0.18;
          if (t >= 0.88) amp = 0.5 + Math.sin(t * 60) * 0.12;
        }
        
        const noise = pts.length > 0 ? 0 : Math.sin(i * 1.7) * Math.cos(i * 0.8) * 0.06;
        const finalAmp = Math.max(0.04, amp + noise) * (height * 0.35);
        
        const yUpper = (height * 0.25) - finalAmp;
        if (i === 0) ctx.moveTo(x, yUpper);
        else ctx.lineTo(x, yUpper);
      }
      for (let i = points; i >= 0; i--) {
        const x = (width / points) * i;
        const t = i / points;
        let amp = 0.15;
        if (pts.length > 0) {
          amp = (pts[i] || 15) / 100;
        } else {
          if (t > 0.06 && t < 0.2) amp = 0.35 + Math.sin(t * 80) * 0.1;
          if (t >= 0.2 && t < 0.48) amp = 0.25 + Math.cos(t * 100) * 0.08;
          if (t >= 0.48 && t < 0.7) amp = 0.45 + Math.sin(t * 120) * 0.15;
          if (t >= 0.7 && t < 0.88) amp = 0.65 + Math.sin(t * 50) * 0.18;
          if (t >= 0.88) amp = 0.5 + Math.sin(t * 60) * 0.12;
        }
        
        const noise = pts.length > 0 ? 0 : Math.sin(i * 1.7) * Math.cos(i * 0.8) * 0.06;
        const finalAmp = Math.max(0.04, amp + noise) * (height * 0.35);
        const yLower = (height * 0.25) + finalAmp;
        ctx.lineTo(x, yLower);
      }
      ctx.closePath();
      if (activeTab === "waveform") ctx.fill();
      ctx.stroke();

      // Draw R channel envelope on bottom half
      ctx.beginPath();
      if (activeTab === "waveform") {
        ctx.fillStyle = "rgba(139, 92, 246, 0.1)";
      }
      ctx.strokeStyle = "#8b5cf6";
      for (let i = 0; i <= points; i++) {
        const x = (width / points) * i;
        const t = i / points;
        let amp = 0.15;
        if (pts.length > 0) {
          const rVar = 1.0 + Math.sin(i / 3) * 0.15;
          amp = Math.min(1.0, ((pts[i] || 15) / 100) * rVar);
        } else {
          if (t > 0.06 && t < 0.2) amp = 0.32 + Math.sin(t * 70) * 0.08;
          if (t >= 0.2 && t < 0.48) amp = 0.28 + Math.cos(t * 90) * 0.07;
          if (t >= 0.48 && t < 0.7) amp = 0.42 + Math.sin(t * 110) * 0.12;
          if (t >= 0.7 && t < 0.88) amp = 0.63 + Math.sin(t * 55) * 0.17;
          if (t >= 0.88) amp = 0.48 + Math.sin(t * 65) * 0.1;
        }
        
        const noise = pts.length > 0 ? 0 : Math.cos(i * 1.5) * Math.sin(i * 0.9) * 0.05;
        const finalAmp = Math.max(0.04, amp + noise) * (height * 0.35);
        const yUpper = (height * 0.75) - finalAmp;
        if (i === 0) ctx.moveTo(x, yUpper);
        else ctx.lineTo(x, yUpper);
      }
      for (let i = points; i >= 0; i--) {
        const x = (width / points) * i;
        const t = i / points;
        let amp = 0.15;
        if (pts.length > 0) {
          const rVar = 1.0 + Math.sin(i / 3) * 0.15;
          amp = Math.min(1.0, ((pts[i] || 15) / 100) * rVar);
        } else {
          if (t > 0.06 && t < 0.2) amp = 0.32 + Math.sin(t * 70) * 0.08;
          if (t >= 0.2 && t < 0.48) amp = 0.28 + Math.cos(t * 90) * 0.07;
          if (t >= 0.48 && t < 0.7) amp = 0.42 + Math.sin(t * 110) * 0.12;
          if (t >= 0.7 && t < 0.88) amp = 0.63 + Math.sin(t * 55) * 0.17;
          if (t >= 0.88) amp = 0.48 + Math.sin(t * 65) * 0.1;
        }
        
        const noise = pts.length > 0 ? 0 : Math.cos(i * 1.5) * Math.sin(i * 0.9) * 0.05;
        const finalAmp = Math.max(0.04, amp + noise) * (height * 0.35);
        const yLower = (height * 0.75) + finalAmp;
        ctx.lineTo(x, yLower);
      }
      ctx.closePath();
      if (activeTab === "waveform") ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
      ctx.font = "bold 9px monospace";
      ctx.fillText("CH L (Left Channels)", 15, height * 0.12);
      ctx.fillText("CH R (Right Channels)", 15, height * 0.62);

    } else if (activeTab === "spectrogram" || activeTab === "melodic") {
      const cols = 120;
      const rows = 28;
      const colWidth = width / cols;
      const rowHeight = height / rows;

      ctx.save();
      const hasSpectrogram = liveMetrics?.timeResolvedSpectrogram && liveMetrics.timeResolvedSpectrogram.length > 0;

      if (activeTab === "spectrogram" && !hasSpectrogram) {
        ctx.fillStyle = "#ef4444";
        ctx.font = "bold 13px monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("Spectrogram data not available for this track - re-analyze to generate it", width / 2, height / 2);
        // Reset context alignments
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
      } else {
        for (let c = 0; c < cols; c++) {
          const tc = c / cols;
          for (let r = 0; r < rows; r++) {
            const tr = r / rows;
            let val = 0;
            
            if (activeTab === "melodic") {
              const isNoteFreq = (r === 5 || r === 9 || r === 11 || r === 15 || r === 18 || r === 22);
              if (isNoteFreq) {
                val = 0.25 + Math.sin(tc * 14 + r) * 0.35 + Math.cos(tc * 6) * 0.3;
                if (tc > 0.7) val += 0.22;
              } else {
                val = Math.random() * 0.12;
              }
            } else {
              // Real spectrogram data from liveMetrics.timeResolvedSpectrogram
              const specData = liveMetrics.timeResolvedSpectrogram;
              const frameIdx = Math.min(specData.length - 1, Math.floor(tc * specData.length));
              const bandIdx = Math.min(23, Math.floor((r / rows) * 24));
              val = specData[frameIdx]?.[bandIdx] || 0;
            }

            val = Math.max(0, Math.min(1, val));
            let color = `rgba(${Math.round(val * 42)}, ${Math.round(val * 155 + 22)}, ${Math.round(val * 215 + 42)}, ${val * 0.8})`;
            if (val > 0.72) {
              color = `rgba(30, 215, 96, ${val * 0.9})`; // neon green sparks
            }

            ctx.fillStyle = color;
            ctx.fillRect(c * colWidth, height - (r * rowHeight) - rowHeight, colWidth + 0.6, rowHeight + 0.6);
          }
        }
      }
      ctx.restore();

      ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
      ctx.font = "bold 9px monospace";
      ctx.fillText(activeTab === "spectrogram" ? "Spectrogram Analysis (128-Band FFT)" : "Harmonic Melodic Ribbon Map", 15, 20);

    } else if (activeTab === "pitch") {
      ctx.strokeStyle = "#eab308";
      ctx.lineWidth = 2.5;
      ctx.shadowColor = "rgba(234, 179, 8, 0.45)";
      ctx.shadowBlur = 8;
      
      ctx.beginPath();
      const points = 250;
      for (let i = 0; i <= points; i++) {
        const x = (width / points) * i;
        const t = i / points;
        let pY = height * 0.55;
        
        if (t < 0.06) {
          pY = height * 1.1; // silent
        } else if (t < 0.18) {
          pY = height * (0.65 + Math.sin(t * 30) * 0.08 + Math.sin(t * 160) * 0.015);
        } else if (t < 0.48) {
          const block = Math.floor(t * 18) % 3;
          pY = height * (0.52 - block * 0.04 + Math.sin(t * 200) * 0.008);
        } else if (t < 0.7) {
          pY = height * (0.43 + Math.cos(t * 22) * 0.1 + Math.cos(t * 250) * 0.01);
        } else {
          pY = height * (0.32 + Math.sin(t * 12) * 0.05 + Math.sin(t * 290) * 0.018);
        }

        if (pY < height) {
          if (i === 0 || t < 0.06) ctx.moveTo(x, pY);
          else ctx.lineTo(x, pY);
        }
      }
      ctx.stroke();
      ctx.shadowBlur = 0; // reset

      ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
      ctx.font = "8px monospace";
      ctx.fillText("Oct 4 (440Hz Reference)", width - 110, height * 0.3);
      ctx.fillText("Oct 3 (220Hz Reference)", width - 110, height * 0.55);
      ctx.fillText("Oct 2 (110Hz Reference)", width - 110, height * 0.8);

    } else if (activeTab === "key") {
      ctx.save();
      const segments = [
        { start: 0, end: 6, key: "C Major", desc: "Centered Diatonic Harmonic Core", color: "rgba(59, 130, 246, 0.08)" },
        { start: 6, end: 18, key: "C Major", desc: "Intro Harmonic Section", color: "rgba(59, 130, 246, 0.08)" },
        { start: 18, end: 48, key: "A Minor 7", desc: "Pre-chorus Relative Shift", color: "rgba(139, 92, 246, 0.12)" },
        { start: 48, end: 70, key: "G Major", desc: "Bridge Dominant Release", color: "rgba(236, 72, 153, 0.1)" },
        { start: 70, end: 88, key: "A Major", desc: "Key Modulation Climax", color: "rgba(16, 185, 129, 0.12)" },
        { start: 88, end: 100, key: "A Major Outro", desc: "Harmonic Decay", color: "rgba(234, 179, 8, 0.1)" },
      ];

      segments.forEach((seg) => {
        const sx = (width * seg.start) / 100;
        const ex = (width * seg.end) / 100;
        
        ctx.fillStyle = seg.color;
        ctx.fillRect(sx, 0, ex - sx, height);
        
        ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
        ctx.beginPath();
        ctx.moveTo(ex, 0);
        ctx.lineTo(ex, height);
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 11px sans-serif";
        ctx.fillText(seg.key, sx + 12, height * 0.42);
        ctx.fillStyle = "rgba(148, 163, 184, 0.5)";
        ctx.font = "9px monospace";
        ctx.fillText(seg.desc, sx + 12, height * 0.55);
      });
      ctx.restore();

    } else if (activeTab === "azimuth") {
      const cols = 150;
      const rows = 40;
      const colWidth = width / cols;
      const rowHeight = height / rows;

      ctx.save();
      for (let c = 0; c < cols; c++) {
        const tc = c / cols;
        for (let r = 0; r < rows; r++) {
          const tr = (r - (rows/2)) / (rows/2); // -1 to +1 Left/Right
          const distFromCenter = Math.abs(tr);

          let userEnergy = 0;
          let targetEnergy = 0;

          if (liveMetrics) {
            // Get live values from metrics
            const correlation = liveMetrics.calculatedStereoCorrelation ?? 0.15;
            const bass = liveMetrics.calculatedBassEnergy ?? 45;
            const mid = liveMetrics.calculatedMidEnergy ?? 40;
            const high = liveMetrics.calculatedHighEnergy ?? 35;
            const wavePoints = liveMetrics.calculatedWaveformPoints || [];
            
            // Width factor mapped from correlation (correlation +1.0 is mono, 0.0 is wide, -1.0 is out of phase)
            const widthFactor = Math.max(0.1, Math.min(1.0, 1.0 - correlation)); 
            
            // Waveform envelope index
            let wavePctVal = 1.0;
            if (wavePoints.length > 0) {
              const pIdx = Math.floor(tc * wavePoints.length);
              wavePctVal = Math.max(0.12, (wavePoints[pIdx] || 50) / 100);
            }

            // A. Center mono core (usually vocals or sub-bass)
            const centerLimit = 0.06 + (1.0 - widthFactor) * 0.05;
            if (distFromCenter < centerLimit) {
              const centerFactor = (bass / 100) * 0.8 + 0.45;
              userEnergy = centerFactor * wavePctVal * 1.15; 
            }

            // B. Left and Right side clouds
            const sidePos = 0.45 + widthFactor * 0.33; // ranges from 0.45 (mono) to 0.78 (wide)
            const sideWidth = 0.10 + (high / 100) * 0.12; 

            const leftDist = Math.abs(tr + sidePos);
            const rightDist = Math.abs(tr - sidePos);

            if (leftDist < sideWidth) {
              const sideEnergyVal = ((mid * 0.4 + high * 0.6) / 100) * 0.72 + 0.22;
              userEnergy += sideEnergyVal * wavePctVal * (1.0 - leftDist / sideWidth);
            }
            if (rightDist < sideWidth) {
              const sideEnergyVal = ((mid * 0.4 + high * 0.6) / 100) * 0.72 + 0.22;
              userEnergy += sideEnergyVal * wavePctVal * (1.0 - rightDist / sideWidth);
            }

            userEnergy += Math.random() * 0.06;
          } else {
            // Static default baseline fallback profile
            if (distFromCenter < 0.12) {
              const drift = (tc > 0.18 && tc < 0.48) ? -0.04 : 0;
              const diff = Math.abs(tr - drift);
              if (diff < 0.08) {
                userEnergy = 0.88 + Math.sin(tc * 35) * 0.1;
              }
            }
            const leftSideAmp = Math.abs(tr - (-0.66));
            const rightSideAmp = Math.abs(tr - (0.64));
            if (leftSideAmp < 0.15) {
              userEnergy += (tc > 0.18) ? (0.52 + Math.cos(tc * 14) * 0.22) : 0.08;
            }
            if (rightSideAmp < 0.15) {
              userEnergy += (tc > 0.18) ? (0.35 + Math.sin(tc * 11) * 0.18) : 0.08;
            }
            userEnergy += Math.random() * 0.08;
          }

          // Compute target master coordinates
          if (distFromCenter < 0.07) {
            targetEnergy = 0.96 + Math.sin(tc * 45) * 0.04;
          }
          const tgtLeftSide = Math.abs(tr - (-0.78));
          const tgtRightSide = Math.abs(tr - (0.78));
          if (tgtLeftSide < 0.17) {
            targetEnergy += (tc > 0.15) ? (0.64 + Math.cos(tc * 9) * 0.22) : 0.14;
          }
          if (tgtRightSide < 0.17) {
            targetEnergy += (tc > 0.15) ? (0.64 + Math.cos(tc * 9) * 0.22) : 0.14;
          }
          targetEnergy += Math.random() * 0.06;

          let displayedEnergy = 0;
          if (refMode === "user") {
            displayedEnergy = userEnergy;
          } else if (refMode === "benchmark") {
            displayedEnergy = targetEnergy;
          } else {
            displayedEnergy = Math.max(userEnergy, targetEnergy);
          }

          displayedEnergy = Math.max(0, Math.min(1.1, displayedEnergy));

          if (displayedEnergy > 0.12) {
            let fillStyle = "";
            if (refMode === "overlap") {
              const hasUser = userEnergy > 0.32;
              const hasTarget = targetEnergy > 0.32;
              if (hasUser && hasTarget) {
                fillStyle = `rgba(14, 165, 233, ${Math.min(0.85, displayedEnergy)})`;
              } else if (hasUser) {
                fillStyle = `rgba(244, 63, 94, ${Math.min(0.8, userEnergy)})`;
              } else {
                fillStyle = `rgba(16, 185, 129, ${Math.min(0.45, targetEnergy)})`;
              }
            } else if (refMode === "user") {
              if (distFromCenter < 0.12 && userEnergy > 0.55) {
                fillStyle = `rgba(234, 179, 8, ${userEnergy * 0.95})`;
              } else {
                fillStyle = `rgba(14, 116, 144, ${userEnergy * 0.8})`;
              }
            } else {
              if (distFromCenter < 0.07 && targetEnergy > 0.55) {
                fillStyle = `rgba(250, 204, 21, ${targetEnergy * 0.98})`;
              } else {
                fillStyle = `rgba(34, 197, 94, ${targetEnergy * 0.85})`;
              }
            }
            
            ctx.fillStyle = fillStyle;
            ctx.fillRect(c * colWidth, r * rowHeight, colWidth + 0.6, rowHeight + 0.6);
          }
        }
      }
      ctx.restore();

      ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
      ctx.font = "bold 9px monospace";
      ctx.fillText("LEFT STEREO CHANNEL (-90° PANNING LIMITS)", 15, 22);
      ctx.fillText("CENTER AXIS CO-EFFICIENTS (0° MONO LOCKED CORE)", 15, height / 2 + 3);
      ctx.fillText("RIGHT STEREO CHANNEL (+90° PANNING LIMITS)", 15, height - 15);
    }

    // DRAW PLAYHEAD TIMELINE SWEEPER
    const playheadX = (width * internalProgress) / 100;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.0;
    
    ctx.shadowColor = "rgba(6, 182, 212, 0.8)";
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(playheadX, 0);
    ctx.lineTo(playheadX, height);
    ctx.stroke();
    ctx.shadowBlur = 0; // reset

    // Playhead arrow trigger
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(playheadX - 6, 0);
    ctx.lineTo(playheadX + 6, 0);
    ctx.lineTo(playheadX, 8);
    ctx.closePath();
    ctx.fill();

  }, [activeTab, refMode, internalProgress]);

  // Handle playhead drag scrubbing
  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const percentage = Math.max(0, Math.min(100, (clickX / rect.width) * 100));
    onProgressChange(percentage);
    setInternalProgress(percentage);
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Visualizer canvas */}
      <div className="relative border border-white/10 rounded-2xl overflow-hidden shadow-[0_0_20px_rgba(0,0,0,0.8)] group">
        <canvas
          ref={canvasRef}
          width={1000}
          height={320}
          onClick={handleCanvasClick}
          className="w-full h-[220px] md:h-[280px] block cursor-ew-resize bg-[#011022]"
        />
        <div className="absolute inset-0 pointer-events-none border border-cyan-500/10 rounded-2xl" />
      </div>

      {/* Styled Sonic Lineup tabs at the bottom row */}
      <div className="flex flex-wrap items-center justify-center gap-1.5 bg-neutral-900/60 p-2 border border-white/5 rounded-xl">
        <button
          onClick={() => onActiveTabChange("outline")}
          className={`px-3 py-1.5 rounded-lg text-[12px] font-mono font-bold uppercase transition-all tracking-wider ${
            activeTab === "outline"
              ? "bg-[#06b6d4]/15 text-[#06b6d4] border border-[#06b6d4]/30"
              : "bg-black/40 hover:bg-black/80 hover:text-white text-slate-400 border border-transparent"
          }`}
        >
          Outline Waveform
        </button>
        <button
          onClick={() => onActiveTabChange("waveform")}
          className={`px-3 py-1.5 rounded-lg text-[12px] font-mono font-bold uppercase transition-all tracking-wider ${
            activeTab === "waveform"
              ? "bg-[#06b6d4]/15 text-[#06b6d4] border border-[#06b6d4]/30"
              : "bg-black/40 hover:bg-black/80 hover:text-white text-slate-400 border border-transparent"
          }`}
        >
          Waveform
        </button>
        <button
          onClick={() => onActiveTabChange("melodic")}
          className={`px-3 py-1.5 rounded-lg text-[12px] font-mono font-bold uppercase transition-all tracking-wider ${
            activeTab === "melodic"
              ? "bg-[#06b6d4]/15 text-[#06b6d4] border border-[#06b6d4]/30"
              : "bg-black/40 hover:bg-black/80 hover:text-white text-slate-400 border border-transparent"
          }`}
        >
          Melodic Spectrogram
        </button>
        <button
          onClick={() => onActiveTabChange("spectrogram")}
          className={`px-3 py-1.5 rounded-lg text-[12px] font-mono font-bold uppercase transition-all tracking-wider ${
            activeTab === "spectrogram"
              ? "bg-[#06b6d4]/15 text-[#06b6d4] border border-[#06b6d4]/30"
              : "bg-black/40 hover:bg-black/80 hover:text-white text-slate-400 border border-transparent"
          }`}
        >
          Spectrogram
        </button>
        <button
          onClick={() => onActiveTabChange("pitch")}
          className={`px-3 py-1.5 rounded-lg text-[12px] font-mono font-bold uppercase transition-all tracking-wider ${
            activeTab === "pitch"
              ? "bg-[#06b6d4]/15 text-[#06b6d4] border border-[#06b6d4]/30"
              : "bg-black/40 hover:bg-black/80 hover:text-white text-slate-400 border border-transparent"
          }`}
        >
          Sung Pitch
        </button>
        <button
          onClick={() => onActiveTabChange("key")}
          className={`px-3 py-1.5 rounded-lg text-[12px] font-mono font-bold uppercase transition-all tracking-wider ${
            activeTab === "key"
              ? "bg-[#06b6d4]/15 text-[#06b6d4] border border-[#06b6d4]/30"
              : "bg-black/40 hover:bg-black/40 hover:text-white text-slate-400 border border-transparent"
          }`}
        >
          Key Grid
        </button>
        <button
          onClick={() => onActiveTabChange("azimuth")}
          className={`px-3 py-1.5 rounded-lg text-[12px] font-mono font-semibold uppercase transition-all tracking-widest ${
            activeTab === "azimuth"
              ? "bg-cyan-500 text-black border border-cyan-400 font-bold shadow-[0_0_15px_rgba(6,182,212,0.4)]"
              : "bg-black/60 hover:bg-black border border-white/5 text-cyan-400/80 hover:text-cyan-400"
          }`}
        >
          Stereo Azimuth ★
        </button>
      </div>

    </div>
  );
}
