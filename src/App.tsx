import React, { useState, useEffect } from "react";
import jsmediatags from "jsmediatags";
import { parseWavFile } from "./lib/wavParser";
import { CritiqueResponse, SampleSong, SAMPLE_SONGS, StoredTrack, CritiqueData, UserProfile, InternalBatchResult } from "./types";
import type { SonicLensSavedMasterEqProfile } from "./types";
import { decodeAudioFile, decodeAudioUrl, analyzeAudioBuffer, detectMusicalKey, measureSonicLensSavedMasterEq, isValidSonicLensSavedMasterEq, describeLocalSpectralProminence } from "./lib/liveAudioAnalyzer";
import type { AuralisEncodedSourceIdentity } from "./lib/liveAudioAnalyzer";
import { prepareAuralisNarrativePacket, prepareAuralisSourceLineage, buildAuralisBetaScoringAudit, selectAuralisHybridInputs, deriveGainInvariantMixCap, validateAuralisNarrativeMeasurements } from "./lib/mudPreventionDiagnostic";

// Disabled by default: internal opt-in diagnostic computation only, no report/scoring data.
const STAGE2C2A_DIAGNOSTICS_ENABLED = false;
// Stage 3D-1 collects evidence during normal file analysis; scoring remains disabled.
const STAGE3D1_AURALIS_EVIDENCE_ENABLED = true;
// Recording-specific scoring authorization has been retired from production.
import { analyzeAudioBufferInWorker, analyzeEngineeringDiagnosticsInWorker } from "./lib/batchAudioWorker";
import { computeMixBalanceScore, isMudDiagnosticCritique, markMudPreventionDiagnosticOnly, prepareAuralisEngineeringEvidence, classifyAuralisExecution, resolveAuralisExecutionForReport } from "./lib/mudPreventionDiagnostic";
import { finalizeMeasuredScoring, buildTechnicalAuthorityFindings, applyTechnicalAuthorityNarratives, directTechnicalReferencePair } from "./lib/measuredScoring";
import { isMeasuredScoringPolicy, usesTechnicalAuthority, usesTechnicalAuthorityV2, isFrozenCalibrationReport, usesEvidenceCalibration, inactiveV2Ceiling, captureCalibrationStage, recordCalibrationCap, getCalibrationDynamicsCaps, summarizeCalibrationParents } from "./lib/scoringCalibration";
import { captureA2BeforeClient, captureA2AfterClient, captureA2BrowserUnavailable, captureA2SpectralAfterBrowserMix, captureA2SpectralAfterFinish } from "./lib/a2ScoringProvenance";

// Runs the new, validated essentia.js key detection and overwrites the old,
// confirmed-unreliable chroma-based key on the given liveMetrics object in place.
// IMPORTANT: if the new detection fails (e.g. a WASM load issue in the browser), this
// now CLEARS calculatedKey entirely rather than silently leaving the old, confirmed-
// unreliable value in place. That earlier "graceful fallback" design was a real bug -
// it meant a WASM failure could silently show a wrong key with zero indication anything
// had gone wrong, which is exactly what surfaced during testing on a real upload. The
// UI's existing conditional render (only shows the card when calculatedKey is present)
// correctly hides the card entirely when this happens, which is honest - showing nothing
// is better than showing a confirmed-unreliable number as if it were the validated one.
async function applyRealKeyDetection(audioBuffer: AudioBuffer, liveMetrics: any, captureA2Provenance = false): Promise<void> {
  // Diagnostic-only fields; KeyExtractor and its scoring behavior are unchanged.
  if (captureA2Provenance) liveMetrics.a2KeyDetectionProvenance = {
    detector: "ESSENTIA_JS_KEYEXTRACTOR_MONO",
    status: "NO_RESULT",
    estimatedKey: null,
    rawStrength: null,
    payloadKeyIncluded: false,
  };

  // Clear the old, unreliable value up front - it must never be shown as if it came
  // from the new, validated detector, regardless of what happens below.
  delete liveMetrics.calculatedKey;
  delete liveMetrics.calculatedKeyConfidence;
  try {
    const keyResult = await detectMusicalKey(audioBuffer);
    if (keyResult) {
      liveMetrics.calculatedKey = `${keyResult.key} ${keyResult.scale}`;
      if (captureA2Provenance) {
        liveMetrics.a2KeyDetectionProvenance.status = "DETECTED";
        liveMetrics.a2KeyDetectionProvenance.estimatedKey = liveMetrics.calculatedKey;
        liveMetrics.a2KeyDetectionProvenance.rawStrength =
          typeof keyResult.strength === "number" && Number.isFinite(keyResult.strength)
            ? keyResult.strength : null;
      }
    } else {
      console.warn("[App] Real key detection returned no result - key will not be displayed for this analysis.");
    }
  } catch (e) {
    console.warn("[App] Real key detection failed - key will not be displayed for this analysis:", e);
  }
}
import { getLocalFile } from "./lib/localFileCache";
import { safeLocalStorage } from "./lib/safeStorage";
import UploadSection from "./components/UploadSection";
import SpotifySection from "./components/SpotifySection";
import SamplesSection from "./components/SamplesSection";
import CritiqueDisplay, { computeCategoryScores, getGenreLoudnessBucket } from "./components/CritiqueDisplay";
import CritiqueSummary from "./components/CritiqueSummary";
import DefinitionsPage from "./components/DefinitionsPage";
import MetaDataGenerator from "./components/MetaDataGenerator";
import WhatIsPage from "./components/WhatIsPage";
import WhatItDoesPage from "./components/WhatItDoesPage";
import UsefulToolsPage from "./components/UsefulToolsPage";
import RabbitHolePageV2 from "./components/RabbitHolePageV2";
import MarketingPage from "./components/MarketingPage";
import StacksPage from "./components/StacksPage";
import BlindTunnelPage from "./components/BlindTunnelPage";
import EngineeringStudioPage from "./components/EngineeringStudioPage";
import EngineeringDetailsPage from "./components/EngineeringDetailsPage";
import Dashboard, { MOCK_GENERATED_CRITIQUE_TEMPLATE } from "./components/Dashboard";
import ArConsultPage, { REPRESENTATIVES, renderActiveAvatarSVG } from "./components/ArConsultPage";
import AlphaLandingPage from "./components/AlphaLandingPage";
import { saveUserTrack, subscribeToAuth, fetchUserTracks, getVerifiedAnalyzedMp3ForSonicLens, saveValidatedSonicLensProfileForTrack } from "./firebase";
import { GENRE_MAP } from "./data/musicData";
import { getSubgenreProfile, getVectorTargets, getCritiqueAndFix } from "./data/musicData";
import { 
  FileAudio, Library, Sparkles, AlertCircle, RefreshCw, 
  Disc, Waves, HelpCircle, ArrowRight, Layers, Music, Compass, Star,
  Fingerprint, Squirrel, Radar, Rose, Orbit, History, Rabbit, ArrowLeft, BookOpen, Gauge, DoorClosed, User, Send,
  ChevronDown, Lock, Sliders, PackageOpen, Info, WavesLadder, Lightbulb
} from "lucide-react";

export default function App() {
  const [activeSource, setActiveSource] = useState<"upload" | "spotify">("upload");
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);

  React.useEffect(() => {
    const unsubscribe = subscribeToAuth((user) => {
      setCurrentUser(user);
    });
    return () => unsubscribe();
  }, []);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [directTechnicalReference,setDirectTechnicalReference]=useState("AUTO");
  const [technicalAuthorityV2,setTechnicalAuthorityV2]=useState(false);
  useEffect(()=>{let active=true;fetch("/api/config-status").then(r=>r.ok?r.json():null).then(c=>{if(active)setTechnicalAuthorityV2(c?.technicalAuthorityV2===true);}).catch(()=>{});return ()=>{active=false;};},[]);
  useEffect(()=>{setDirectTechnicalReference("AUTO");},[selectedFile]);
  const [localFileBlobUrl, setLocalFileBlobUrl] = useState<string | null>(null);
  const [spotifyUrl, setSpotifyUrl] = useState("");
  const [selectedSampleId, setSelectedSampleId] = useState<string | undefined>(undefined);

  // Temporary internal QA batch runner. It is intentionally session-only and does not
  // write batch songs into Firebase or the user's real Locker.
  const INTERNAL_BATCH_ENABLED = true;
  const [internalBatchResults, setInternalBatchResults] = useState<InternalBatchResult[]>([]);
  const [internalBatchRunning, setInternalBatchRunning] = useState(false);
  const [internalBatchProgress, setInternalBatchProgress] = useState({
    completed: 0,
    total: 0,
    current: "",
    percent: 0,
    stage: "Idle",
    elapsedSeconds: 0,
  });
  const [internalBatchMessage, setInternalBatchMessage] = useState<string | null>(null);
  const internalBatchInputRef = React.useRef<HTMLInputElement>(null);
  const internalBatchStopRef = React.useRef(false);
  const internalBatchAbortRef = React.useRef<AbortController | null>(null);
  // Auralis SonicLens diagnostics only: separate from user analysis and A2 controllers.
  const auralisDiagnosticAbortRef = React.useRef<AbortController | null>(null);
  const auralisDiagnosticGenerationRef = React.useRef(0);
  const cancelAuralisDiagnostic = () => {
    auralisDiagnosticGenerationRef.current++;
    auralisDiagnosticAbortRef.current?.abort();
    auralisDiagnosticAbortRef.current = null;
  };
  React.useEffect(() => () => {
    auralisDiagnosticGenerationRef.current++;
    auralisDiagnosticAbortRef.current?.abort();
    auralisDiagnosticAbortRef.current = null;
  }, []);

  const [loading, setLoading] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState("");
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [errorHeader, setErrorHeader] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<string | null>(null);
  const [critiqueResult, setCritiqueResult] = useState<CritiqueResponse | null>(() => {
    try {
      const saved = sessionStorage.getItem("yss_active_critique");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [viewingFullAudit, setViewingFullAudit] = useState(() => {
    try {
      return sessionStorage.getItem("yss_active_critique") !== null;
    } catch {
      return false;
    }
  });

  // Automatically sync critiqueResult to sessionStorage whenever it changes - saves when
  // a critique exists, removes when cleared to null. This single effect handles all 5
  // places in this file that clear critiqueResult, without needing to modify any of them
  // individually, since it just reacts to the current state value. Wrapped in try/catch
  // since sessionStorage can fail (private browsing, storage quota) and should never
  // crash the app - a failed save just means refresh-recovery won't work this session.
  useEffect(() => {
    try {
      if (critiqueResult) {
        sessionStorage.setItem("yss_active_critique", JSON.stringify(critiqueResult));
      } else {
        sessionStorage.removeItem("yss_active_critique");
      }
    } catch (e) {
      console.warn("Could not persist critique to sessionStorage (non-fatal - refresh-recovery unavailable this session):", e);
    }
  }, [critiqueResult]);
  // Carries an explicit destination (set by the Locker's Report/Summary buttons) through to
  // the effect below, so it isn't clobbered by the effect's default "always start at Summary"
  // behavior for every other flow (fresh analysis, etc.) that doesn't specify one.
  const pendingViewOverride = React.useRef<"summary" | "critique" | null>(null);

  React.useEffect(() => {
    if (critiqueResult) {
      setViewingFullAudit(pendingViewOverride.current === "critique");
      pendingViewOverride.current = null;
    }
  }, [critiqueResult]);

  // States for definitions routing
  const [viewingDefinitions, setViewingDefinitions] = useState(false);
  const [viewingAboutPage, setViewingAboutPage] = useState(false);
  const [viewingWhatItDoesPage, setViewingWhatItDoesPage] = useState(false);
  const [viewingUsefulTools, setViewingUsefulTools] = useState(false);
  const [viewingRabbitHoleV2, setViewingRabbitHoleV2] = useState(false);
  const [viewingMarketingPage, setViewingMarketingPage] = useState(false);
  const [viewingMetadataGenerator, setViewingMetadataGenerator] = useState(false);
  const [viewingStacks, setViewingStacks] = useState(false);
  const [viewingBlindTunnel, setViewingBlindTunnel] = useState(false);
  const [viewingEngineeringStudio, setViewingEngineeringStudio] = useState(false);
  const [viewingEngineeringDetails, setViewingEngineeringDetails] = useState(false);
  const [viewingAlphaPage, setViewingAlphaPage] = useState(false);
  const [engineeringDetailsSource, setEngineeringDetailsSource] = useState<"what-it-does" | "studio">("what-it-does");
  const [viewingDashboard, setViewingDashboard] = useState(false);
  const [activeUploadFile, setActiveUploadFile] = useState<File | null>(null);
  const [localTrackFiles, setLocalTrackFiles] = useState<Record<string, File>>({});
  // Only a deliberate click can measure a cached spectrum. Record the current
  // report/account in a ref so a navigation or logout during async decode fails closed.
  const cachedSpectrumBusyRef = React.useRef(false);
  const cachedSpectrumContextRef = React.useRef<{ trackId: string | null; ownerId: string | null }>({
    trackId: null, ownerId: null,
  });
  cachedSpectrumContextRef.current = {
    trackId: critiqueResult?.trackInfo?.id ?? null,
    ownerId: currentUser?.uid ?? null,
  };
  const [selectedDefinitionTerm, setSelectedDefinitionTerm] = useState<string | undefined>(undefined);
  const [threeXMode, setThreeXMode] = useState(false);
  // Explicitly opt-in; token stays in React memory and is never saved to Locker.
  const [a2PilotEnabled] = useState(false); // Internal pilot UI retired; normal analysis remains nonpilot.
  const [a2PilotCase] = useState("BOSTON_CLEAN");
  const [a2PilotToken] = useState("");
  const [showLibraryDropdown, setShowLibraryDropdown] = useState(false);
  const [showMoreNav, setShowMoreNav] = useState(false);
  const [queuedTrack, setQueuedTrack] = useState<any | null>(null);
  const [autoStartTrack, setAutoStartTrack] = useState<any | null>(null);
  const [extractedCoverArt, setExtractedCoverArt] = useState<string | null>(null);
  const [extractedTitle, setExtractedTitle] = useState<string | null>(null);
  const [titleSource,setTitleSource]=useState<"USER"|"EMBEDDED"|"FILENAME"|"UNKNOWN">("UNKNOWN");
  const [extractedArtist, setExtractedArtist] = useState<string | null>(null);
  const [extractedGenre, setExtractedGenre] = useState<string | null>(null);

  // Custom Interactive Genre Override States
  const [genreMode, setGenreMode] = useState<"auto" | "manual">("auto");
  const [selectedMainGenre, setSelectedMainGenre] = useState<string | null>(null);
  const [selectedSubGenre, setSelectedSubGenre] = useState<string | null>(null);
  const [showMainGenreDropdown, setShowMainGenreDropdown] = useState(false);
  const [showSubGenreDropdown, setShowSubGenreDropdown] = useState(false);

  const [chromagramImageDataUrl, setChromagramImageDataUrl] = useState<string | null>(null);

  // Render offline analysis images (chromagram & spectrogram) to PNG data URLs
  const renderAnalysisImages = (metrics: any): string | null => {
    if (!metrics) return null;

    try {
      // 1. Chromagram Canvas
      const chromaCanvas = document.createElement("canvas");
      chromaCanvas.width = 800;
      chromaCanvas.height = 300;
      const chromaCtx = chromaCanvas.getContext("2d");
      if (chromaCtx) {
        // Fill dark background first
        chromaCtx.fillStyle = "#090d16";
        chromaCtx.fillRect(0, 0, 800, 300);

        const chromaData = metrics.timeResolvedChromagram;
        if (chromaData && chromaData.length > 0) {
          const cols = chromaData.length;
          const colWidth = 800 / cols;
          const rows = 12;
          const rowHeight = 300 / rows;

          for (let c = 0; c < cols; c++) {
            for (let r = 0; r < rows; r++) {
              const val = chromaData[c][r] || 0;
              // Map val from [0, 1] to a gorgeous dark blue -> cyan -> yellow -> white color-map
              let rColor = 0;
              let gColor = 0;
              let bColor = 0;
              if (val < 0.4) {
                const t = val / 0.4;
                rColor = Math.round(10 + t * 32);
                gColor = Math.round(24 + t * 131);
                bColor = Math.round(47 + t * 168);
              } else if (val < 0.8) {
                const t = (val - 0.4) / 0.4;
                rColor = Math.round(42 + t * 213);
                gColor = Math.round(155 + t * 80);
                bColor = Math.round(215 - t * 156);
              } else {
                const t = (val - 0.8) / 0.2;
                rColor = Math.round(255);
                gColor = Math.round(235 + t * 20);
                bColor = Math.round(59 + t * 196);
              }
              const color = `rgba(${rColor}, ${gColor}, ${bColor}, ${0.15 + val * 0.85})`;
              chromaCtx.fillStyle = color;
              // Invert Y axis so pitch index 0 is at bottom
              chromaCtx.fillRect(c * colWidth, 300 - (r * rowHeight) - rowHeight, colWidth + 0.5, rowHeight + 0.5);
            }
          }
        }
        
        // Save the chromagram PNG to state
        const chromaUrl = chromaCanvas.toDataURL("image/png");
        setChromagramImageDataUrl(chromaUrl);
        return chromaUrl;
      }
    } catch (err) {
      console.error("Failed to generate offline analysis images:", err);
    }
    return null;
  };

  const renderChromagramImage = (metrics: any): string | null => {
    if (!metrics) return null;

    try {
      const chromaCanvas = document.createElement("canvas");
      chromaCanvas.width = 800;
      chromaCanvas.height = 300;
      const chromaCtx = chromaCanvas.getContext("2d");
      if (chromaCtx) {
        chromaCtx.fillStyle = "#090d16";
        chromaCtx.fillRect(0, 0, 800, 300);

        const chromaData = metrics.timeResolvedChromagram;
        if (chromaData && chromaData.length > 0) {
          const cols = chromaData.length;
          const colWidth = 800 / cols;
          const rows = 12;
          const rowHeight = 300 / rows;

          for (let c = 0; c < cols; c++) {
            for (let r = 0; r < rows; r++) {
              const val = chromaData[c][r] || 0;
              let rColor = 0;
              let gColor = 0;
              let bColor = 0;
              if (val < 0.4) {
                const t = val / 0.4;
                rColor = Math.round(10 + t * 32);
                gColor = Math.round(24 + t * 131);
                bColor = Math.round(47 + t * 168);
              } else if (val < 0.8) {
                const t = (val - 0.4) / 0.4;
                rColor = Math.round(42 + t * 213);
                gColor = Math.round(155 + t * 80);
                bColor = Math.round(215 - t * 156);
              } else {
                const t = (val - 0.8) / 0.2;
                rColor = Math.round(255);
                gColor = Math.round(235 + t * 20);
                bColor = Math.round(59 + t * 196);
              }
              const color = `rgba(${rColor}, ${gColor}, ${bColor}, ${0.15 + val * 0.85})`;
              chromaCtx.fillStyle = color;
              chromaCtx.fillRect(c * colWidth, 300 - (r * rowHeight) - rowHeight, colWidth + 0.5, rowHeight + 0.5);
            }
          }
        }
        return chromaCanvas.toDataURL("image/png");
      }
    } catch (err) {
      console.error("Failed to generate chromagram image pure helper:", err);
    }
    return null;
  };

  const renderRhythmImage = (metrics: any): string | null => {
    if (!metrics || !metrics.onsetRhythmTimeline || metrics.onsetRhythmTimeline.length === 0) return null;

    try {
      const canvas = document.createElement("canvas");
      canvas.width = 800;
      canvas.height = 300;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#090d16";
        ctx.fillRect(0, 0, 800, 300);

        const timeline = metrics.onsetRhythmTimeline;
        const len = timeline.length;
        const barWidth = 800 / len;

        // Draw rhythm energy bars
        ctx.fillStyle = "#f59e0b"; // bright amber/orange
        for (let i = 0; i < len; i++) {
          const val = timeline[i] || 0;
          const barHeight = val * 300;
          ctx.fillRect(i * barWidth, 300 - barHeight, barWidth, barHeight);
        }

        // Draw beat gridlines if calculatedBpm and calculatedTimeSignature are available
        const bpm = metrics.calculatedBpm;
        const duration = metrics.calculatedDuration;
        const timeSig = metrics.calculatedTimeSignature;
        if (bpm && bpm > 0 && duration && duration > 0 && timeSig && timeSig > 0) {
          const beatInterval = 60 / bpm;
          let beatCount = 0;
          let tBeat = 0;
          while (tBeat < duration) {
            const x = (tBeat / duration) * 800;
            if (x >= 0 && x < 800) {
              ctx.beginPath();
              ctx.moveTo(x, 0);
              ctx.lineTo(x, 300);
              
              // Highlight downbeats (first beat of each measure)
              if (beatCount % timeSig === 0) {
                ctx.strokeStyle = "rgba(255, 255, 255, 0.3)";
              } else {
                ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
              }
              ctx.lineWidth = 1;
              ctx.stroke();
            }
            tBeat += beatInterval;
            beatCount++;
          }
        }

        return canvas.toDataURL("image/png");
      }
    } catch (err) {
      console.error("Failed to generate rhythm image helper:", err);
    }
    return null;
  };

  const renderSpectrogramImage = (metrics: any): string | null => {
    if (!metrics || !metrics.timeResolvedSpectrogram || metrics.timeResolvedSpectrogram.length === 0) return null;

    try {
      const canvas = document.createElement("canvas");
      canvas.width = 800;
      canvas.height = 300;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#090d16";
        ctx.fillRect(0, 0, 800, 300);

        const specData = metrics.timeResolvedSpectrogram;
        const cols = specData.length;
        const colWidth = 800 / cols;
        const rows = 24;
        const rowHeight = 300 / rows;

        for (let c = 0; c < cols; c++) {
          for (let r = 0; r < rows; r++) {
            const val = specData[c][r] || 0;
            let rColor = 0;
            let gColor = 0;
            let bColor = 0;
            if (val < 0.4) {
              const t = val / 0.4;
              rColor = Math.round(10 + t * 32);
              gColor = Math.round(24 + t * 131);
              bColor = Math.round(47 + t * 168);
            } else if (val < 0.8) {
              const t = (val - 0.4) / 0.4;
              rColor = Math.round(42 + t * 213);
              gColor = Math.round(155 + t * 80);
              bColor = Math.round(215 - t * 156);
            } else {
              const t = (val - 0.8) / 0.2;
              rColor = Math.round(255);
              gColor = Math.round(235 + t * 20);
              bColor = Math.round(59 + t * 196);
            }
            const color = `rgba(${rColor}, ${gColor}, ${bColor}, ${0.15 + val * 0.85})`;
            ctx.fillStyle = color;
            ctx.fillRect(c * colWidth, 300 - (r * rowHeight) - rowHeight, colWidth + 0.5, rowHeight + 0.5);
          }
        }
        return canvas.toDataURL("image/png");
      }
    } catch (err) {
      console.error("Failed to generate spectrogram image helper:", err);
    }
    return null;
  };

  const completeMeasuredScoring=(critique:CritiqueData,file:File|null,packet:unknown,lineage:unknown,profile?:SonicLensSavedMasterEqProfile|null)=>{
    if(finalizeMeasuredScoring(critique,file,packet,lineage)){
      if(usesTechnicalAuthorityV2(critique))return critique;
    if(usesTechnicalAuthority(critique)){
        const geometry=validateAuralisNarrativeMeasurements(critique.auralisNarrativeMeasurements);
        const findings=buildTechnicalAuthorityFindings(critique,geometry&&profile?describeLocalSpectralProminence(profile,geometry):null);
        if(findings){applyTechnicalAuthorityNarratives(critique,findings);critique.technicalAuthorityFindings=findings;}
      }
      summarizeCalibrationParents(critique);
      captureCalibrationStage(critique,"MEASURED_FINAL","Final measured/listening authority and existing weighted parents");
    }
  };

  const applyGenreOverride = (critique: CritiqueData): CritiqueData => {
    if(usesTechnicalAuthority(critique)){
      const pair=critique.technicalReferenceSelection?.selected;
      return pair?{...critique,vibe:{...critique.vibe,...pair}}:critique;
    }
    if (genreMode === "manual" && selectedMainGenre) {
      return {
        ...critique,
        vibe: {
          ...critique.vibe,
          genre: selectedMainGenre,
          subgenre: selectedSubGenre || "Alternative Mix"
        }
      };
    }
    return critique;
  };

  // Final production-finish guardrail runs on the same liveMetrics object that feeds
  // Engineering Studio, eliminating the separate client->server evidence handoff.
  const applyProductionFinishGuardrail = (critique: CritiqueData, liveMetrics: any): CritiqueData => {
    if (!critique || (!liveMetrics && !validateAuralisNarrativeMeasurements(critique.auralisNarrativeMeasurements))) return critique;
    // Saved V1 and V2 critiques retain their historical scores and audit.
    if(isFrozenCalibrationReport(critique))return critique;
    // A validated Worker packet does not require the separate legacy analyzer to succeed.
    liveMetrics = liveMetrics ?? {};
    // Record server-returned child scores before browser corrections, for internal audit only.
    captureA2BeforeClient(critique);
    const finite = (v: any): v is number => typeof v === "number" && Number.isFinite(v);
    // Preserve historical legacy measurements separately; use validated Auralis
    // quantities where definitions match. Do not substitute crest for sustained range.
    const selected = selectAuralisHybridInputs(critique.auralisNarrativeMeasurements,liveMetrics);
    critique.auralisHybridInputVersion = "hybrid-v1";
    const crest = selected.crestFactorDb.value;
    const lufs = selected.integratedLufs.value;
    const subPct = selected.subPct.value;
    const midPct = selected.midPct.value;
    const airPct = selected.airPct.value;

    const flags: string[] = [];
    const spectralFlags: string[] = [];
    if (finite(crest) && crest > 18.5) flags.push("very high crest factor");
    // LUFS remains an advisory genre-specific mastering measurement, not a
    // universally bad production-finish signal. Match the server's four-signal
    // severe-finish detector rather than penalizing legitimate quiet genres.
    if (finite(subPct) && subPct < 0.15) { flags.push("extremely low sub-band energy"); spectralFlags.push("sub"); }
    if (finite(midPct) && midPct > 32) { flags.push("extreme mid-band concentration"); spectralFlags.push("mid"); }
    if (finite(airPct) && airPct < 0.35) { flags.push("extremely low air-band energy"); spectralFlags.push("air"); }

    // Reconcile the server's early finish evidence with the browser's final DSP result.
    // Both use the same calibrated thresholds. If one side received incomplete evidence,
    // keep the stricter valid measured ceiling instead of discarding it.
    const serverFinishEvidence = critique.productionFinishEvidence;
    const hasServerFinishEvidence =
      serverFinishEvidence?.source === "server" &&
      (serverFinishEvidence?.ceiling === null || typeof serverFinishEvidence?.ceiling === "number");

    let locallyCalculatedCeiling: number | null = null;
    if (spectralFlags.length >= 2 && flags.length === 4) locallyCalculatedCeiling = 80;
    else if (spectralFlags.length >= 2 && flags.length === 3) locallyCalculatedCeiling = 84;

    const serverCeiling =
      hasServerFinishEvidence && typeof serverFinishEvidence.ceiling === "number"
        ? serverFinishEvidence.ceiling
        : null;
    const candidates = [serverCeiling, locallyCalculatedCeiling]
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const ceiling: number | null = inactiveV2Ceiling(critique,"browserProductionFinishCeiling",candidates.length ? Math.min(...candidates) : null);

    const fmt = (v: number | undefined, digits = 2) => finite(v) ? v.toFixed(digits) : "N/A";
    const localSummary =
      `crest ${fmt(crest, 1)} dB; loudness ${fmt(lufs, 1)} LUFS; relative sub ${fmt(subPct)}%; mid ${fmt(midPct)}%; air ${fmt(airPct)}%; ` +
      `${flags.length} extreme signal${flags.length === 1 ? "" : "s"} detected` +
      (locallyCalculatedCeiling !== null
        ? `; production/mix ceiling ${locallyCalculatedCeiling}.`
        : "; no local multi-signal score ceiling applied.");

    const localIsStricter =
      locallyCalculatedCeiling !== null &&
      (serverCeiling === null || locallyCalculatedCeiling < serverCeiling);
    const summary = usesEvidenceCalibration(critique)
      ? `Production-finish measurements: crest ${fmt(crest,1)} dB; loudness ${fmt(lufs,1)} LUFS; sub ${fmt(subPct)}%, mid ${fmt(midPct)}%, air ${fmt(airPct)}%. ${flags.length} outlier flags; diagnostic only, no automatic quality penalty.`
      : localIsStricter || !hasServerFinishEvidence
        ? localSummary
        : String(serverFinishEvidence.summary || localSummary);

    critique.productionFinishEvidence = {
      ...(hasServerFinishEvidence ? serverFinishEvidence : {}),
      source: "reconciled",
      version: "production-grounding-v3",
      crestFactorDb: finite(crest) ? crest : serverFinishEvidence?.crestFactorDb,
      integratedLufs: finite(lufs) ? lufs : serverFinishEvidence?.integratedLufs,
      subPct: finite(subPct) ? subPct : serverFinishEvidence?.subPct,
      midPct: finite(midPct) ? midPct : serverFinishEvidence?.midPct,
      airPct: finite(airPct) ? airPct : serverFinishEvidence?.airPct,
      flags: flags.length ? flags : (serverFinishEvidence?.flags || []),
      flagCount: flags.length ? flags.length : (serverFinishEvidence?.flagCount || 0),
      spectralFlagCount: spectralFlags.length
        ? spectralFlags.length
        : (serverFinishEvidence?.spectralFlagCount || 0),
      ceiling,
      summary,
    };

    // Dynamics-specific guardrail: measured sustained contrast constrains only the
    // metrics that explicitly claim to measure dynamic movement. It does NOT declare the
    // whole production "bad" because some professional genres intentionally use dense,
    // low-range masters. This prevents a flat delivered master from receiving 90+ for
    // Dynamic Variety / Dynamic Modulation while preserving unrelated artistic scores.
    const measuredDynamicRange = selected.sustainedContrastDb.value;
    const measuredLra = selected.loudnessRangeLu.value;

    const dynamicRangeCap = (() => {
      if (!finite(measuredDynamicRange)) return null;
      if (measuredDynamicRange <= 0.5) return 65;
      if (measuredDynamicRange <= 2) {
        return Math.round(65 + ((measuredDynamicRange - 0.5) / 1.5) * 15);
      }
      if (measuredDynamicRange <= 4) {
        return Math.round(80 + ((measuredDynamicRange - 2) / 2) * 5);
      }
      return null;
    })();

    const lraCap = (() => {
      if (!finite(measuredLra)) return null;
      if (measuredLra <= 2) return 72;
      if (measuredLra <= 3) return 78;
      if (measuredLra <= 4) return 82;
      if (measuredLra <= 6) return 86;
      return null;
    })();

    const caps = [dynamicRangeCap, lraCap].filter((v): v is number => typeof v === "number");
    const formerModulationCap = caps.length > 0 ? Math.min(...caps) : null;
    const calibrationDynamics = getCalibrationDynamicsCaps(measuredLra,measuredDynamicRange,selected.loudnessRangeLu.source);
    const revised = !!critique.calibrationAudit;
    const modulationCap = revised ? null : formerModulationCap;
    const varietyCap = isMeasuredScoringPolicy(critique)?null:revised ? calibrationDynamics.activeVarietyCap : modulationCap !== null ? Math.min(86, modulationCap + 7) : null;
    if(critique.calibrationAudit) Object.assign(critique.calibrationAudit.hypotheticalCaps,{
      formerLraCeiling:calibrationDynamics.formerLraCap,formerLegacyContrastCeiling:calibrationDynamics.formerContrastCap,
      formerModulationCeiling:calibrationDynamics.formerModulationCap,formerVarietyCeiling:calibrationDynamics.formerVarietyCap});
    if(isMeasuredScoringPolicy(critique)&&critique.calibrationAudit)critique.calibrationAudit.hypotheticalCaps.measuredPolicyFormerActiveVarietyCap=calibrationDynamics.activeVarietyCap;

    const call1 = critique.subMetricsCall1;
    const call2 = critique.subMetricsCall2;
    const call3 = critique.subMetricsCall3;

    if (modulationCap !== null && call2?.acousticTension?.dynamicModulation) {
      const metric = call2.acousticTension.dynamicModulation;
      if (typeof metric.score === "number" && metric.score > modulationCap) {
        metric.score = modulationCap;
      recordCalibrationCap(critique,"subMetricsCall2.acousticTension.dynamicModulation","BROWSER","DYNAMICS_MODULATION",modulationCap);
        metric.commentary = (critique.calibrationAudit ? (metric.commentary ?? "") + "\n" : "") +
          `Existing dynamics guardrail: ${finite(measuredDynamicRange) ? "legacy sustained loud/quiet contrast " + measuredDynamicRange.toFixed(1) + " dB" : "sustained contrast unavailable"}` +
          `${finite(measuredLra) ? "; " + (selected.loudnessRangeLu.source==="AURALIS"?"Auralis gated":"legacy estimated") + " LRA " + measuredLra.toFixed(1) + " LU" : "; LRA unavailable"}. This limits the score under the existing policy; it does not establish the musical effect or processing history.`;
      }
    }

    if (varietyCap !== null && call1?.dynamicVariety) {
      const metric = call1.dynamicVariety;
      if (typeof metric.score === "number" && metric.score > varietyCap) {
        metric.score = varietyCap;
      recordCalibrationCap(critique,"subMetricsCall1.dynamicVariety","BROWSER","DYNAMICS_VARIETY",varietyCap);
        metric.commentary = (critique.calibrationAudit ? (metric.commentary ?? "") + "\n" : "") +
          `Existing dynamics guardrail: ${finite(measuredDynamicRange) ? "legacy sustained loud/quiet contrast " + measuredDynamicRange.toFixed(1) + " dB" : "sustained contrast unavailable"}` +
          `${finite(measuredLra) ? "; " + (selected.loudnessRangeLu.source==="AURALIS"?"Auralis gated":"legacy estimated") + " LRA " + measuredLra.toFixed(1) + " LU" : "; LRA unavailable"}. This is a score-policy ceiling, not a verdict on the arrangement.`;
      }
    }

    // Phase 2D — measured Mix Balance grounding.
    // These thresholds were checked against the frozen 15-professional-master reference
    // set using the exact browser DSP formulas. None of those masters cross these gates;
    // the deliberately muddy/dark degradation controls do. The goal is therefore NOT to
    // punish a naturally warm/dark genre signature, but to stop clear multi-signal mix
    // anomalies from being overwritten by an optimistic model judgment.
    const mudFlux = finite(liveMetrics.calculatedMudFlux) ? liveMetrics.calculatedMudFlux : undefined;
    const midrangeFlatness = selected.midrangeFlatness.value;
    const bassBandEnergy = finite(liveMetrics.calculatedBassBandEnergy) ? liveMetrics.calculatedBassBandEnergy : undefined;
    const lowMidBandEnergy = finite(liveMetrics.calculatedLowMidsBandEnergy) ? liveMetrics.calculatedLowMidsBandEnergy : undefined;
    const coreMidBandEnergy = finite(liveMetrics.calculatedCoreMidsBandEnergy) ? liveMetrics.calculatedCoreMidsBandEnergy : undefined;
    const airBandEnergy = finite(liveMetrics.calculatedAirBandEnergy) ? liveMetrics.calculatedAirBandEnergy : undefined;
    const relativeAirPct = selected.airPct.value;

    // Keep objective measurements separate from listening judgments. A low share
    // or flatness cannot establish masking, separation, or a defective style.
    if (critique.mixQuality?.frequencyBalance && finite(relativeAirPct) && relativeAirPct < 0.50) {
      critique.mixQuality.frequencyBalance.highEnd = (critique.mixQuality.frequencyBalance.highEnd ?? "") +
        ` Relative 6–11 kHz power: ${relativeAirPct.toFixed(2)}% (20–11 kHz denominator; ${selected.airPct.source==="AURALIS"?"Auralis":"legacy estimate"}). This describes tonal balance, not quality.`;
    }

    // Mud flux is retained as DSP evidence only. Its gain-dependent thresholds
    // are unvalidated as scoring gates and cannot cap any scored metric.
    const mudCap: number | null = null;

    let midrangeCap: number | null = null;
    if (finite(midrangeFlatness) && midrangeFlatness <= 0.40) {
      midrangeCap = 72;
    } else if (finite(midrangeFlatness) && midrangeFlatness < 0.45) {
      midrangeCap = 76;
    }

    const mixResult = deriveGainInvariantMixCap(midrangeFlatness,relativeAirPct);
    const mixSignals = mixResult.signals;
    midrangeCap=inactiveV2Ceiling(critique,"legacyMidrangeFlatnessCeiling",midrangeCap);
    const spectralCap = inactiveV2Ceiling(critique,"legacyRelativeAirFlatnessCeiling",mixResult.cap);
    const appliedMixCaps: string[] = [];
    if (midrangeCap !== null && call1?.midrangeSpacing && typeof call1.midrangeSpacing.score === "number" && call1.midrangeSpacing.score > midrangeCap) {
      call1.midrangeSpacing.score = midrangeCap;
      recordCalibrationCap(critique,"subMetricsCall1.midrangeSpacing","BROWSER","LEGACY_MIDRANGE_FLATNESS",midrangeCap);
      call1.midrangeSpacing.commentary = (critique.calibrationAudit ? (call1.midrangeSpacing.commentary ?? "") + "\n" : "") +
        `Existing midrange spacing ceiling: legacy midrange flatness ${finite(midrangeFlatness) ? midrangeFlatness.toFixed(3) : "N/A"}` +
        `; this is a legacy spectral-flatness guardrail, not a measurement of instrument separation.`;
      appliedMixCaps.push(`Midrange Spacing ≤ ${midrangeCap}`);
    }

    if (spectralCap !== null && call1?.spectralMatch && call1.spectralMatch.applicable !== false &&
        typeof call1.spectralMatch.score === "number" && call1.spectralMatch.score > spectralCap) {
      call1.spectralMatch.score = spectralCap;
      recordCalibrationCap(critique,"subMetricsCall1.spectralMatch","BROWSER","RELATIVE_AIR_AND_FLATNESS",spectralCap);
      call1.spectralMatch.commentary = (call1.spectralMatch.commentary ?? "") + ` Existing beta spectral guardrail: ${mixSignals.join("; ")}. Ceiling ${spectralCap}; these are descriptive signals, not proof of a technical defect or artistic failure.`;
      appliedMixCaps.push(`Spectral Match ≤ ${spectralCap}`);
    }

    // Freeze the existing spectral correction separately from the later finish ceiling.
    captureA2SpectralAfterBrowserMix(critique, spectralCap);

    const mixEvidenceSummary =
      `Mix evidence: legacy mud flux ${finite(mudFlux) ? mudFlux.toFixed(1) : "N/A"} (diagnostic only, not a score gate); legacy midrange flatness ${finite(midrangeFlatness) ? midrangeFlatness.toFixed(3) : "N/A"}; ` +
      `legacy normalized bass/low-mid/core-mid/air indices ${finite(bassBandEnergy) ? bassBandEnergy : "N/A"}/${finite(lowMidBandEnergy) ? lowMidBandEnergy : "N/A"}/${finite(coreMidBandEnergy) ? coreMidBandEnergy : "N/A"}/${finite(airBandEnergy) ? airBandEnergy : "N/A"}; ` +
      `relative air ${finite(relativeAirPct) ? relativeAirPct.toFixed(2) + "% (" + selected.airPct.source + ")" : "N/A"}. ` +
      (appliedMixCaps.length > 0 ? `Measured corrections: ${appliedMixCaps.join(", ")}.` : "No calibrated mix correction applied.");

    critique.mixBalanceEvidence = {
      mudFlux,
      midrangeFlatness,
      bassEnergy: bassBandEnergy,
      lowMidEnergy: lowMidBandEnergy,
      coreMidEnergy: coreMidBandEnergy,
      airEnergy: airBandEnergy,
      relativeAirPct,
      signals: mixSignals,
      mudCap,
      midrangeCap,
      spectralCap,
      summary: mixEvidenceSummary,
    };

    // Recompute Mix Balance from the same scored, applicable children as the server.
    // Historical reports are not passed through this new diagnostic-only behavior.
    if (call1 && critique.mixQuality) {
      if (isMudDiagnosticCritique(critique)) markMudPreventionDiagnosticOnly(critique);
      const correctedMix = computeMixBalanceScore(call1, isMudDiagnosticCritique(critique));
      if (correctedMix !== null) critique.mixQuality.score = correctedMix;
      // Preserve Gemini listening context; the separate evidence record carries deterministic caps.
    }

    // Recompute the two affected parents after the measured caps are applied.
    if (call2?.acousticTension) {
      const dm = call2.acousticTension.dynamicModulation?.score;
      const ct = call2.acousticTension.climaxTrajectory?.score;
      if (typeof dm === "number" && typeof ct === "number") {
        call2.acousticTension.score = Math.round((dm + ct) / 2);
      }
    }

    if (critique.scores) {
      const hook = call3?.compositionFlowSubs?.hookPlacement?.score;
      const dyn = call1?.dynamicVariety?.score;
      const spectral = call1?.spectralMatch?.score;
      const transitions = call3?.compositionFlowSubs?.sectionalContrast?.score;
      const weighted: Array<[number | undefined, number]> = [
        [hook, 60],
        [dyn, 20],
        [spectral, 10],
        [transitions, 10],
      ];
      const valid = weighted.filter(([score]) => typeof score === "number");
      if (valid.length > 0) {
        const totalWeight = valid.reduce((sum, [, weight]) => sum + weight, 0);
        critique.scores.commercialReadiness = Math.round(
          valid.reduce((sum, [score, weight]) => sum + (score as number) * weight, 0) / totalWeight
        );
      }
    }

    // Production Index is a creative-production score, but severe measured finish defects
    // must be allowed to lower the delivered-master result. Keep separate defect families
    // independent, then use the strongest technical penalty rather than stacking them.
    let dynamicFinishPenalty = 0;
    const masteringBucket = getGenreLoudnessBucket(critique?.vibe?.genre, critique?.vibe?.subgenre);
    if (finite(measuredDynamicRange) && finite(measuredLra) && masteringBucket?.lraMin) {
      const lraRatio = measuredLra / masteringBucket.lraMin;
      const compressionTolerant =
        masteringBucket.key === "hiphop" || masteringBucket.key === "highEnergyRock";

      if (!compressionTolerant) {
        if (measuredDynamicRange <= 1.5 && lraRatio < 0.55) {
          dynamicFinishPenalty = 10;
        } else if (measuredDynamicRange <= 2.2 && lraRatio < 0.60) {
          dynamicFinishPenalty = 7;
        }
      } else if (measuredDynamicRange <= 1.0 && lraRatio < 0.45) {
        dynamicFinishPenalty = 6;
      }
    }

    const measuredPeak = selected.samplePeakDbfs.value;
    const measuredPlr = finite(measuredPeak) && finite(lufs) && selected.samplePeakDbfs.source===selected.integratedLufs.source
      ? measuredPeak-lufs : undefined;

    // Brickwall/clipping family. Calibrated against the frozen professional-master set:
    // the lowest professional PLR in that set is ~6.7 dB. An EXTREMELY low PLR (<=3.5)
    // is therefore sufficient evidence by itself; less-extreme PLR values still require
    // collapsed LRA so naturally dense professional masters are not falsely penalized.
    let brickwallFinishPenalty = 0;
    let transientPunchCap: number | null = null;
    if (finite(measuredPlr) && finite(measuredLra)) {
      if (measuredPlr <= 3.5) {
        brickwallFinishPenalty = 12;
        transientPunchCap = 72;
      } else if (measuredPlr <= 4.5 && measuredLra <= 4.0) {
        brickwallFinishPenalty = 9;
        transientPunchCap = 76;
      } else if (measuredPlr <= 5.0 && measuredLra <= 3.5) {
        brickwallFinishPenalty = 6;
        transientPunchCap = 80;
      }
    }

    if(usesEvidenceCalibration(critique)){
      transientPunchCap=inactiveV2Ceiling(critique,"legacyPeakDensityCeiling",transientPunchCap);
      critique.calibrationAudit!.hypotheticalCaps.formerBrickwallFinishPenalty=brickwallFinishPenalty;
      brickwallFinishPenalty=0;
    }
    if (
      transientPunchCap !== null &&
      call3?.instrumentalStagingSubs?.transientPunch &&
      typeof call3.instrumentalStagingSubs.transientPunch.score === "number" &&
      call3.instrumentalStagingSubs.transientPunch.score > transientPunchCap
    ) {
      call3.instrumentalStagingSubs.transientPunch.score = transientPunchCap;
      recordCalibrationCap(critique,"subMetricsCall3.instrumentalStagingSubs.transientPunch","BROWSER","PEAK_DENSITY",transientPunchCap);
      call3.instrumentalStagingSubs.transientPunch.commentary = (critique.calibrationAudit ? (call3.instrumentalStagingSubs.transientPunch.commentary ?? "") + "\n" : "") +
        `Existing peak-density score guardrail: sample peak minus loudness ${finite(measuredPlr) ? measuredPlr.toFixed(1) : "N/A"} dB; ${selected.loudnessRangeLu.source==="AURALIS"?"Auralis gated":"legacy estimated"} LRA ${finite(measuredLra) ? measuredLra.toFixed(1) : "N/A"} LU. These values do not establish clipping, limiter settings or audible transient damage; confirm by listening.`;
    }

    // Recompute Instrumental Staging if one child was constrained.
    if (call3?.instrumentalStagingSubs && critique.performance) {
      const instSubs = call3.instrumentalStagingSubs;
      const instParts = [
        instSubs.timelineGridCohesion,
        instSubs.transientPunch,
        instSubs.melodicStaging,
        instSubs.instrumentalWarmth,
      ].filter((metric: any) =>
        metric?.applicable !== false &&
        typeof metric?.score === "number" &&
        Number.isFinite(metric.score)
      );
      if (instParts.length > 0) {
        critique.performance.instrumentalScore = Math.round(
          instParts.reduce((sum: number, metric: any) => sum + metric.score, 0) / instParts.length
        );
      }
    }

    if (critique.calibrationAudit) {
      critique.calibrationAudit.hypotheticalCaps.formerDynamicFinishPenalty=dynamicFinishPenalty;
      dynamicFinishPenalty=0;
    }
    const technicalFinishPenalty = Math.max(dynamicFinishPenalty, brickwallFinishPenalty);

    if (critique.productionFinishEvidence) {
      critique.productionFinishEvidence.dynamicRangeDb = measuredDynamicRange;
      critique.productionFinishEvidence.lra = measuredLra;
      critique.productionFinishEvidence.dynamicFinishPenalty = dynamicFinishPenalty;
      critique.productionFinishEvidence.peakToLoudnessRatio = measuredPlr;
      critique.productionFinishEvidence.brickwallFinishPenalty = brickwallFinishPenalty;
      critique.productionFinishEvidence.technicalFinishPenalty = technicalFinishPenalty;
      critique.productionFinishEvidence.transientPunchCap = transientPunchCap ?? undefined;
    }

    if (
      technicalFinishPenalty > 0 &&
      critique.scores &&
      typeof critique.scores.overallProduction === "number"
    ) {
      const creativeProductionScore = critique.scores.overallProduction;
      critique.scores.overallProduction = Math.max(0, creativeProductionScore - technicalFinishPenalty);

      if (critique.productionFinishEvidence) {
        critique.productionFinishEvidence.creativeProductionScore = creativeProductionScore;

        const reasons: string[] = [];
        if (dynamicFinishPenalty > 0) {
          reasons.push(
            `existing genre-conditioned dynamics policy (legacy sustained contrast ${finite(measuredDynamicRange) ? measuredDynamicRange.toFixed(1) : "N/A"} dB; ${finite(measuredLra) ? measuredLra.toFixed(1) : "N/A"} LU LRA; not proof of processing)`
          );
        }
        if (brickwallFinishPenalty > 0) {
          reasons.push(
            `existing peak-density policy (sample peak minus loudness ${finite(measuredPlr) ? measuredPlr.toFixed(1) : "N/A"} dB; LRA ${finite(measuredLra) ? measuredLra.toFixed(1) : "N/A"} LU; not proof of clipping or limiting)`
          );
        }

        critique.productionFinishEvidence.summary +=
          ` Technical-finish modifier: -${technicalFinishPenalty} points for ${reasons.join(" plus ")}, from ${creativeProductionScore} to ${critique.scores.overallProduction}.`;
      }
    }

    if (ceiling === null) {
      captureA2AfterClient(critique, { midrangeCap, spaceDensityCeiling: null });
      captureA2SpectralAfterFinish(critique, null);
      summarizeCalibrationParents(critique);
      captureCalibrationStage(critique,"BROWSER_FINAL","Browser score aggregation and technical finish modifier");
      return critique;
    }

    const spaceDensityCeiling = Math.min(88, ceiling + 4);
    const paletteCohesionCeiling = Math.min(88, ceiling + 8);

    if (call1?.aestheticDesign && typeof call1.aestheticDesign.score === "number" && call1.aestheticDesign.score > ceiling) {
      call1.aestheticDesign.score = ceiling;
      recordCalibrationCap(critique,"subMetricsCall1.aestheticDesign","BROWSER","PRODUCTION_FINISH_MULTI_SIGNAL_CEILING",ceiling);
      call1.aestheticDesign.commentary = (critique.calibrationAudit ? (call1.aestheticDesign.commentary ?? "") + "\n" : "") +
        `The creative direction may still be coherent, but the delivered audio shows a multi-signal production-finish outlier pattern that materially limits how fully that design is realized in the master. ${summary}`;
    }
    if (call1?.spaceAndDensity && typeof call1.spaceAndDensity.score === "number" && call1.spaceAndDensity.score > spaceDensityCeiling) {
      call1.spaceAndDensity.score = spaceDensityCeiling;
      recordCalibrationCap(critique,"subMetricsCall1.spaceAndDensity","BROWSER","PRODUCTION_FINISH_MULTI_SIGNAL_CEILING",spaceDensityCeiling);
      call1.spaceAndDensity.commentary = (critique.calibrationAudit ? (call1.spaceAndDensity.commentary ?? "") + "\n" : "") +
        `The arrangement may retain usable separation, but the delivered spectrum is too uneven to support a 90+ space-and-density result. Extreme finish outliers indicate that apparent openness is not translating as balanced, reference-level spectral occupancy. ${summary}`;
    }
    if (call1?.paletteCohesion && typeof call1.paletteCohesion.score === "number" && call1.paletteCohesion.score > paletteCohesionCeiling) {
      call1.paletteCohesion.score = paletteCohesionCeiling;
      recordCalibrationCap(critique,"subMetricsCall1.paletteCohesion","BROWSER","PRODUCTION_FINISH_MULTI_SIGNAL_CEILING",paletteCohesionCeiling);
      call1.paletteCohesion.commentary = (critique.calibrationAudit ? (call1.paletteCohesion.commentary ?? "") + "\n" : "") +
        `A consistent timbral character can still be present, but consistency alone is not proof of exceptional palette craft. The severe production-finish outlier pattern prevents a top-band cohesion score for the delivered master. ${summary}`;
    }
    if (call1?.spectralMatch && typeof call1.spectralMatch.score === "number" && call1.spectralMatch.score > ceiling) {
      call1.spectralMatch.score = ceiling;
      recordCalibrationCap(critique,"subMetricsCall1.spectralMatch","BROWSER","PRODUCTION_FINISH_MULTI_SIGNAL_CEILING",ceiling);
      call1.spectralMatch.commentary = (critique.calibrationAudit ? (call1.spectralMatch.commentary ?? "") + "\n" : "") +
        `Multiple independent spectral/mastering outliers prevent a top-tier spectral-match rating. ${summary}`;
    }
    if (critique.scores && typeof critique.scores.overallProduction === "number") {
      critique.scores.overallProduction = Math.min(critique.scores.overallProduction, ceiling);
    }
    if (critique.mixQuality && typeof critique.mixQuality.score === "number") {
      critique.mixQuality.score = Math.min(critique.mixQuality.score, ceiling);
      critique.mixQuality.dominanceIssues = (critique.calibrationAudit ? (critique.mixQuality.dominanceIssues ?? "") + "\n" : "") +
        `Objective production-finish cross-check constrains the final Mix Balance rating. ${summary}`;
    }
    captureA2AfterClient(critique, { midrangeCap, spaceDensityCeiling });
    captureA2SpectralAfterFinish(critique, ceiling);
    captureCalibrationStage(critique,"BROWSER_FINAL","Browser score aggregation and technical finish modifier");
    summarizeCalibrationParents(critique);
    return critique;
  };

  React.useEffect(() => {
    if (genreMode === "manual" && selectedMainGenre) {
      setExtractedGenre(selectedMainGenre + (selectedSubGenre ? ` (${selectedSubGenre})` : ""));
    } else if (genreMode === "auto") {
      setExtractedGenre(null);
    }
  }, [genreMode, selectedMainGenre, selectedSubGenre]);

  // A&R Custom routing and followers states
  const [viewingArRep, setViewingArRep] = useState(false);

  // Back-button support for sub-pages (Definitions, About, What It Does, Engineering
  // Studio, etc.) - pressing back closes whichever sub-page is open and returns to
  // whatever was showing underneath (Dashboard or the critique view), rather than doing
  // nothing or leaving the app. Deliberately does not attempt to replicate every possible
  // view combination - just the single most common, highest-value case.
  const hasPushedSubPageHistoryRef = React.useRef(false);
  const isAnySubPageActive =
    viewingDefinitions || viewingAboutPage || viewingWhatItDoesPage || viewingUsefulTools ||
    viewingRabbitHoleV2 || viewingMarketingPage || viewingMetadataGenerator || viewingStacks || viewingBlindTunnel ||
    viewingEngineeringStudio || viewingEngineeringDetails || viewingAlphaPage || viewingArRep;

  useEffect(() => {
    if (isAnySubPageActive && !hasPushedSubPageHistoryRef.current) {
      window.history.pushState({ yssSubPage: true }, "");
      hasPushedSubPageHistoryRef.current = true;
    } else if (!isAnySubPageActive) {
      hasPushedSubPageHistoryRef.current = false;
    }
  }, [isAnySubPageActive]);

  useEffect(() => {
    const handlePopState = () => {
      setViewingDefinitions(false);
      setViewingAboutPage(false);
      setViewingWhatItDoesPage(false);
      setViewingUsefulTools(false);
      setViewingRabbitHoleV2(false);
      setViewingMarketingPage(false);
      setViewingMetadataGenerator(false);
      setViewingStacks(false);
              setViewingBlindTunnel(false);
      setViewingEngineeringStudio(false);
      setViewingEngineeringDetails(false);
      setViewingAlphaPage(false);
      setViewingArRep(false);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const [followerEnabled, setFollowerEnabled] = useState<boolean>(() => {
    return safeLocalStorage.getItem("ar_follower_enabled") === "true";
  });
  const [selectedRepId, setSelectedRepId] = useState<"mr_z" | "the_y" | "kirsten_z" | "telray_y" | "kid_x">(
    () => (safeLocalStorage.getItem("ar_selected_rep") as any) || "mr_z"
  );
  const [arMessages, setArMessages] = useState<Array<{ role: "user" | "model" | "system"; text: string; senderName?: string }>>(() => {
    const saved = safeLocalStorage.getItem("ar_messages");
    if (saved) {
      try { return JSON.parse(saved); } catch (e) {}
    }
    return [
      {
        role: "model",
        senderName: "Mr. Z",
        text: "Ezryn. Or whoever you are today. I listened to the audit. Your track hits hard, but your transients are fighting each other and casting a shadow over your composition flow. Let's make this record signed, not shelved. What are we fixing first?"
      }
    ];
  });
  const [showMiniChatDrawer, setShowMiniChatDrawer] = useState(false);
  const [isMiniConsulting, setIsMiniConsulting] = useState(false);
  const [miniChatInput, setMiniChatInput] = useState("");
  const [isConsulting, setIsConsulting] = useState(false);

  React.useEffect(() => {
    safeLocalStorage.setItem("ar_follower_enabled", followerEnabled ? "true" : "false");
  }, [followerEnabled]);

  React.useEffect(() => {
    safeLocalStorage.setItem("ar_selected_rep", selectedRepId);
  }, [selectedRepId]);

  React.useEffect(() => {
    safeLocalStorage.setItem("ar_messages", JSON.stringify(arMessages));
  }, [arMessages]);


  const handleViewDefinition = (term: string) => {
    setSelectedDefinitionTerm(term);
    setViewingAboutPage(false);
    setViewingWhatItDoesPage(false);
    setViewingUsefulTools(false);
    setViewingDefinitions(true);
  };

  React.useEffect(() => {
    (window as any).onTriggerPremiumWavConversion = (file: File) => {
      setActiveUploadFile(file);
      setViewingDashboard(true);
      setViewingAboutPage(false);
      setViewingWhatItDoesPage(false);
      setViewingUsefulTools(false);
      setViewingDefinitions(false);
      setCritiqueResult(null);
    };
    return () => {
      delete (window as any).onTriggerPremiumWavConversion;
    };
  }, []);

  React.useEffect(() => {
    if (!loading) return;
    const phrases = threeXMode ? [
      "Initializing 3x Multi-Pass Stability Engine...",
      "Analyzing transients and spectral match in Pass 1...",
      "Running parallel harmonic evaluation in Pass 2...",
      "Executing voice-leading assessment in Pass 3...",
      "Calculating convergent mathematical averages for YourSongScore...",
      "Formulating DAW-optimized custom checklists..."
    ] : [
      "YourSongScore via the Gemini AI Engine is analyzing your track.",
      "Generated meta tags for your song.",
      "Auditing composition dynamics & arrangement flow...",
      "Running spectral and vocal chain evaluations...",
      "Formulating step-by-step DAW engineering checklists..."
    ];
    let index = 0;
    setLoadingStatus(phrases[0]);
    const interval = setInterval(() => {
      index = (index + 1) % phrases.length;
      setLoadingStatus(phrases[index]);
    }, 2800);
    return () => clearInterval(interval);
  }, [loading, threeXMode]);

  React.useEffect(() => {
    if (!loading) {
      setLoadingProgress(0);
      return;
    }
    setLoadingProgress(0);
    const interval = setInterval(() => {
      setLoadingProgress((prev) => {
        if (prev < 30) {
          return Math.min(30, prev + 1.5);
        } else if (prev < 75) {
          return Math.min(75, prev + 0.5);
        } else if (prev < 90) {
          return Math.min(90, prev + 0.15);
        } else if (prev < 99) {
          return Math.min(99, prev + 0.03);
        }
        return prev;
      });
    }, 100);
    return () => clearInterval(interval);
  }, [loading]);

  // Ensure audited songs (critiqueResult) populate in the Artist Locker when logged in
  React.useEffect(() => {
    if (!currentUser || !critiqueResult || !critiqueResult.critique) return;

    let isMounted = true;

    const saveActiveCritiqueToLocker = async () => {
      try {
        const { critique, trackInfo } = critiqueResult;
        const songName = trackInfo?.name || "Audited Track";
        const artistName = trackInfo?.artist || currentUser.displayName || "Artist";
        
        // Let's fetch the existing tracks to avoid duplicating this audited track in the list
        const uTracks = await fetchUserTracks(currentUser.uid);
        if (!isMounted) return;
        
        // Check if there is already an analyzed track with a similar name, or if we already saved this specific audit
        const cleanSongName = songName.replace(/_Locker\.[a-zA-Z0-9]+$/i, "");
        const alreadyExists = uTracks.some((t) => {
          const tCleanName = t.name.replace(/_Locker\.[a-zA-Z0-9]+$/i, "");
          return (
            t.status === "analyzed" && 
            (tCleanName.toLowerCase() === cleanSongName.toLowerCase() || 
             (t.metaTitle && t.metaTitle.toLowerCase() === cleanSongName.toLowerCase()))
          );
        });

        if (alreadyExists) {
          return; // Already populated in locker!
        }

        const matchingPendingTrack = uTracks.find((t) => {
          const tCleanName = t.name.replace(/_Locker\.[a-zA-Z0-9]+$/i, "");
          return (
            t.status === "pending_analysis" &&
            (tCleanName.toLowerCase() === cleanSongName.toLowerCase() ||
             (t.metaTitle && t.metaTitle.toLowerCase() === cleanSongName.toLowerCase()))
          );
        });

        // Run direct save for this audited song
        const formatToUse = "MP3";
        const convertedSize = 5.4; // generic size for reference
        const titleToUse = cleanSongName;
        const lockerFileName = cleanSongName + "_Locker.mp3";

        const newLockerTrack: StoredTrack = {
          ...(matchingPendingTrack || {}),
          id: matchingPendingTrack ? matchingPendingTrack.id : "trk_audit_" + Math.random().toString(36).substr(2, 9),
          userId: currentUser.uid,
          name: lockerFileName,
          format: formatToUse,
          size: convertedSize,
          status: "analyzed",
          createdAt: matchingPendingTrack ? matchingPendingTrack.createdAt : new Date().toISOString(),
          convertedMp3Url: matchingPendingTrack ? matchingPendingTrack.convertedMp3Url : undefined,
          coverArt: trackInfo?.coverArt || undefined,
          critique,
          metaTitle: titleToUse,
          titleSource:critique.calibrationAudit?.titleSource??"UNKNOWN",
          metaArtist: artistName,
          metaGenre: critique.vibe?.genre || undefined,
          metrics: computeCategoryScores(critique)
        };

        try {
          await saveUserTrack(newLockerTrack);
          console.log(`[AutoLocker] Saved active audit of "${songName}" to Artist Locker for user ${currentUser.uid}`);
        } catch (firstErr: any) {
          const isPermissionError = firstErr?.code === "permission-denied" || (firstErr?.message || "").toLowerCase().includes("insufficient permissions");
          if (isPermissionError) {
            console.warn("[AutoLocker] Permission error on first attempt (likely auth token propagation delay) - retrying once in 1.2s...");
            await new Promise((resolve) => setTimeout(resolve, 1200));
            await saveUserTrack(newLockerTrack);
            console.log(`[AutoLocker] Saved active audit of "${songName}" to Artist Locker for user ${currentUser.uid} (after retry)`);
          } else {
            throw firstErr;
          }
        }
      } catch (err) {
        console.warn("[AutoLocker] Failed to auto-populate audited song to locker:", err);
      }
    };

    saveActiveCritiqueToLocker();

    return () => {
      isMounted = false;
    };
  }, [currentUser, critiqueResult]);

  const clearInputStates = () => {
    cancelAuralisDiagnostic();
    setSelectedFile(null);
    if (localFileBlobUrl && localFileBlobUrl.startsWith("blob:")) {
      URL.revokeObjectURL(localFileBlobUrl);
    }
    setLocalFileBlobUrl(null);
    setSpotifyUrl("");
    setSelectedSampleId(undefined);
    setQueuedTrack(null);
    setAutoStartTrack(null);
    setErrorHeader(null);
    setErrorDetails(null);
    setExtractedCoverArt(null);
    setExtractedTitle(null);
    setTitleSource("UNKNOWN");
    setExtractedArtist(null);
    setExtractedGenre(null);
    setActiveUploadFile(null);
  };

  const saveUploadedTrackToLockerIfLoggedIn = async (
    file: File,
    title: string,
    artist: string,
    genre: string,
    coverArt: string | null
  ) => {
    if (!currentUser) return;
    try {
      const convertedSize = parseFloat((file.size / 1024 / 1024).toFixed(2));
      const formatToUse = file.name.split('.').pop()?.toUpperCase() || "MP3";
      
      const newTrack: StoredTrack & { metaTitle?: string; metaArtist?: string; metaGenre?: string } = {
        id: "trk_" + Math.random().toString(36).substr(2, 9),
        userId: currentUser.uid,
        name: file.name.replace(/\.[^/.]+$/, "") + "_Locker." + formatToUse.toLowerCase(),
        format: formatToUse,
        size: convertedSize,
        status: "pending_analysis",
        createdAt: new Date().toISOString(),
        convertedMp3Url: undefined,
        coverArt: coverArt || undefined,
        metaTitle: title,
        metaArtist: artist,
        metaGenre: genre,
      };

      // Do not save to locker before analysis — AutoLocker handles this after audit completes
      // await saveUserTrack(newTrack);
    } catch (err) {
      console.warn("Auto-saving uploaded track to locker failed:", err);
    }
  };

  const handleFileSelect = (file: File) => {
    clearInputStates();
    setSelectedFile(file);
    setExtractedCoverArt(null);
    // Bind to local browser blob for real-time auditory reference inside critique engine
    const blobUrl = URL.createObjectURL(file);
    setLocalFileBlobUrl(blobUrl);

    const isWav = file.name.toLowerCase().endsWith(".wav");

    if (isWav) {
      // Use our high-precision custom WAV tag/chunk block reader
      parseWavFile(file)
        .then((metadata) => {
          const t = metadata.title || file.name.replace(/\.[^/.]+$/, "");
          const a = metadata.artist || "Independent Artist";
          const g = metadata.genre || "Unclassified / Demo";
          const c = metadata.coverArt || null;

          setExtractedTitle(t);
          setTitleSource(metadata.title?.trim()?"EMBEDDED":"FILENAME");
          setExtractedArtist(a);
          setExtractedGenre(g);
          if (c) {
            setExtractedCoverArt(c);
          }

          if (currentUser) {
            saveUploadedTrackToLockerIfLoggedIn(file, t, a, g, c);
          }
        })
        .catch((err) => {
          console.warn("Custom WAV binary block reader failed:", err);
          const t = file.name.replace(/\.[^/.]+$/, "");
          setExtractedTitle(t);
          setTitleSource("FILENAME");
          if (currentUser) {
            saveUploadedTrackToLockerIfLoggedIn(file, t, "Independent Artist", "Unclassified / Demo", null);
          }
        });
    } else {
      // Extract cover artwork from non-WAV file formats (MP3 etc.) using jsmediatags
      try {
        jsmediatags.read(file, {
          onSuccess: (tag) => {
            const tags = tag.tags;
            const t = tags.title || file.name.replace(/\.[^/.]+$/, "");
            const a = tags.artist || "Independent Artist";
            const g = tags.genre || "Unclassified / Demo";
            let c: string | null = null;
            
            if (tags.picture) {
              const { data, format } = tags.picture;
              let base64String = "";
              for (let i = 0; i < data.length; i++) {
                base64String += String.fromCharCode(data[i]);
              }
              c = `data:${format};base64,${window.btoa(base64String)}`;
            }

            setExtractedTitle(t);
            setTitleSource(typeof tags.title==="string"&&tags.title.trim()?"EMBEDDED":"FILENAME");
            setExtractedArtist(a);
            setExtractedGenre(g);
            if (c) {
              setExtractedCoverArt(c);
            }

            if (currentUser) {
              saveUploadedTrackToLockerIfLoggedIn(file, t, a, g, c);
            }
          },
          onError: (err) => {
            console.warn("jsmediatags extraction skipped (or no image found):", err);
            const t = file.name.replace(/\.[^/.]+$/, "");
            setExtractedTitle(t);
          setTitleSource("FILENAME");
            if (currentUser) {
              saveUploadedTrackToLockerIfLoggedIn(file, t, "Independent Artist", "Unclassified / Demo", null);
            }
          }
        });
      } catch (err) {
        console.warn("Metadata extractor failed:", err);
        const t = file.name.replace(/\.[^/.]+$/, "");
        setExtractedTitle(t);
          setTitleSource("FILENAME");
        if (currentUser) {
          saveUploadedTrackToLockerIfLoggedIn(file, t, "Independent Artist", "Unclassified / Demo", null);
        }
      }
    }
  };

  const handleSubmitFile = async () => {
    if (!selectedFile) return;
    if (a2PilotEnabled && (threeXMode || a2PilotToken.length < 32 ||
        extractedTitle || extractedArtist || extractedGenre || genreMode !== "auto")) {
      setErrorHeader("A2 Pilot Preflight Blocked");
      setErrorDetails("Pilot requires single-pass mode, auto genre, a 32+ character token, and empty Title/Artist/Genre fields. No analysis was submitted.");
      return;
    }

    // A newer analysis invalidates any previous optional diagnostic worker.
    cancelAuralisDiagnostic();
    const diagnosticGeneration = auralisDiagnosticGenerationRef.current;
    let auralisEvidencePromise: Promise<{
      engineering:ReturnType<typeof prepareAuralisEngineeringEvidence>;
      sourceLineage:ReturnType<typeof prepareAuralisSourceLineage>;
      execution:ReturnType<typeof classifyAuralisExecution>;
      narrativePacket: ReturnType<typeof prepareAuralisNarrativePacket>;
    } | null> | null = null;
    let auralisEncodedIdentity: Promise<AuralisEncodedSourceIdentity> | undefined;
    setLoading(true);
    setLoadingStatus("Summoning studio-grade mixing engineer...");
    setErrorHeader(null);
    setErrorDetails(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });

    const formData = new FormData();
    formData.append("audio", selectedFile);
    formData.append("threeX", threeXMode ? "true" : "false");
    if (a2PilotEnabled) formData.append("a2PilotCase", a2PilotCase);
    if (extractedTitle) formData.append("metaTitle", extractedTitle);
    formData.append("titleSource",titleSource);
    if (extractedArtist) formData.append("metaArtist", extractedArtist);
    if (extractedGenre) formData.append("metaGenre", extractedGenre);
    const directReference=technicalAuthorityV2&&!a2PilotEnabled?directTechnicalReferencePair(directTechnicalReference):null;
    if(directReference){
      formData.append("technicalReferenceGenre",directReference.genre);
      formData.append("technicalReferenceSubgenre",directReference.subgenre);
    }

    // Compute the validated key BEFORE server analysis so Music Theory uses the same
    // tonal center the final report will display. Reuse these metrics after the server
    // returns so this does not add a second DSP pass.
    let preAnalysisLiveMetrics: any = null;
    // Compact display-only observation, never sent to Gemini or scoring.
    let savedMasterEq: SonicLensSavedMasterEqProfile | null = null;
    try {
      // Identity is for every bounded MP3, not a particular recording.
      const stage3f14Mp3IdentityCandidate =
        STAGE3D1_AURALIS_EVIDENCE_ENABLED && !a2PilotEnabled &&
        /\.mp3$/i.test(selectedFile.name) &&
        selectedFile.size > 0 && selectedFile.size <= 24 * 1024 * 1024;
      const audioBuffer = await decodeAudioFile(selectedFile,
        stage3f14Mp3IdentityCandidate
          ? identity => { auralisEncodedIdentity = identity; } : undefined);
      preAnalysisLiveMetrics = analyzeAudioBuffer(audioBuffer);
      if (!a2PilotEnabled) {
        try {
          savedMasterEq = measureSonicLensSavedMasterEq(
            Array.from({length:audioBuffer.numberOfChannels},(_,i)=>audioBuffer.getChannelData(i)),
            audioBuffer.sampleRate,
          );
        } catch (_spectrumError) {
          savedMasterEq = null; // No display evidence never changes scoring or Gemini.
        }
      }
      if (STAGE2C2A_DIAGNOSTICS_ENABLED &&
          diagnosticGeneration === auralisDiagnosticGenerationRef.current) {
        // Internal-only: never block key detection, modify scoring, or retain evidence.
        const controller = new AbortController();
        auralisDiagnosticAbortRef.current = controller;
        void analyzeEngineeringDiagnosticsInWorker(audioBuffer, controller.signal)
          .then(diagnostic => {
            if (!controller.signal.aborted &&
                auralisDiagnosticAbortRef.current === controller &&
                diagnosticGeneration === auralisDiagnosticGenerationRef.current) {
              console.info("[Stage2C2B] Optional engineering diagnostic status:", diagnostic.status);
            }
          })
          .catch(() => {
            if (!controller.signal.aborted && auralisDiagnosticAbortRef.current === controller) {
              console.warn("[Stage2C2B] Diagnostic worker unavailable");
            }
          })
          .finally(() => {
            if (auralisDiagnosticAbortRef.current === controller) auralisDiagnosticAbortRef.current = null;
          });
      }
      // Optional score-inert engineering evidence. The Worker validates the
      // envelope and PCM provenance. A compact numeric context may inform Gemini; no override authority.
      if (STAGE3D1_AURALIS_EVIDENCE_ENABLED && !a2PilotEnabled &&
          diagnosticGeneration === auralisDiagnosticGenerationRef.current) {
        const controller = new AbortController();
        auralisDiagnosticAbortRef.current = controller;
        auralisEvidencePromise = analyzeEngineeringDiagnosticsInWorker(audioBuffer, controller.signal, undefined, undefined, true,
          auralisEncodedIdentity)
          .then(result => {
            if(controller.signal.aborted ||
               diagnosticGeneration !== auralisDiagnosticGenerationRef.current) return null;
            const engineering = prepareAuralisEngineeringEvidence(result);
            return {
              engineering,
              sourceLineage:prepareAuralisSourceLineage(result),
              narrativePacket:prepareAuralisNarrativePacket(result,engineering),
              execution:classifyAuralisExecution(result.status, engineering,result.status==="UNAVAILABLE"?result.reason:undefined),
            };
          })
          .catch(() => ({
            engineering:null,sourceLineage:null,narrativePacket:null,
            execution:classifyAuralisExecution("FAILED",null),
          }));
      }
      await applyRealKeyDetection(audioBuffer, preAnalysisLiveMetrics, a2PilotEnabled);
      if (preAnalysisLiveMetrics?.calculatedKey) {
        formData.append("detectedKey", preAnalysisLiveMetrics.calculatedKey);
        if (a2PilotEnabled && preAnalysisLiveMetrics.a2KeyDetectionProvenance) {
          preAnalysisLiveMetrics.a2KeyDetectionProvenance.payloadKeyIncluded = true;
        }
      }
    } catch (errAnalyz) {
      console.warn("Could not compute pre-analysis key; theory will proceed without an authoritative key:", errAnalyz);
    }

    try {
      // Await the already-running bounded Worker; never launch a second analysis.
      const narrativeEvidence = auralisEvidencePromise ? await auralisEvidencePromise : null;
      if(diagnosticGeneration !== auralisDiagnosticGenerationRef.current)return;
      if(!a2PilotEnabled && /\.mp3$/i.test(selectedFile.name) && narrativeEvidence?.narrativePacket)
        formData.append("measuredEngineeringContext", JSON.stringify(narrativeEvidence.narrativePacket));
      // Step A: Upload and trigger Gemini analysis
      setLoadingStatus(threeXMode ? "Multi-pass analysis starting up..." : "Gemini is listening to your transients and harmonics...");
      const res = await fetch("/api/critique-file", {
        method: "POST",
        ...(a2PilotEnabled ? {headers: {"X-YSS-A2-Pilot-Token": a2PilotToken}} : {}),
        body: formData,
      });

      if (!res.ok) {
        let errorMessage = "Analysis pipeline failed on the server.";
        try {
          const contentType = res.headers.get("content-type");
          if (contentType && contentType.includes("application/json")) {
            const errorData = await res.json();
            errorMessage = errorData.error || errorMessage;
          } else {
            const rawText = await res.text();
            if (rawText && rawText.trim().length > 0 && rawText.length < 300) {
              errorMessage = rawText;
            }
          }
        } catch (e) { /* ignore secondary parse error */ }
        throw new Error(errorMessage);
      }

      const data = await res.json();
      setLoadingStatus("Running live local programmatic audio frequency audit...");
      let liveMetrics = preAnalysisLiveMetrics;
      if (!liveMetrics) {
        try {
          const audioBuffer = await decodeAudioFile(selectedFile);
          liveMetrics = analyzeAudioBuffer(audioBuffer);
          await applyRealKeyDetection(audioBuffer, liveMetrics, a2PilotEnabled);
        } catch (errAnalyz) {
          console.warn("Could not decode audio files client-side, falling back:", errAnalyz);
        }
      }
      if (liveMetrics) console.log("[App] Live Metrics analyzed:", liveMetrics);

      const overriddenCritique = applyGenreOverride(data.critique);
      // Accept only the context actually produced for this upload, not model-returned fields.
      const acceptedNarrative=validateAuralisNarrativeMeasurements(overriddenCritique.auralisNarrativeMeasurements);
      if(!a2PilotEnabled && narrativeEvidence?.narrativePacket && acceptedNarrative &&
         JSON.stringify(acceptedNarrative)===JSON.stringify(narrativeEvidence.narrativePacket.measurements))
        overriddenCritique.auralisNarrativeMeasurements=acceptedNarrative;
      else delete overriddenCritique.auralisNarrativeMeasurements;
      // Attach only validated compact observations, not PCM or full frame arrays.
      // A2 and unavailable evidence retain the existing deterministic scoring path.
      // Gemini may use measured context; the diagnostic has no override authority.
      const auralisEvidence = auralisEvidencePromise
        ? await auralisEvidencePromise : null;
      const execution = resolveAuralisExecutionForReport(
        auralisEvidencePromise !== null,
        diagnosticGeneration === auralisDiagnosticGenerationRef.current,
        auralisEvidence?.execution,
      );
      // An older request must not publish a critique or attach stale evidence.
      if(execution === null)return;
      (overriddenCritique as any).auralisExecution = execution;
      if(auralisEvidence?.engineering)
        (overriddenCritique as any).auralisEngineering = auralisEvidence.engineering;
      if(auralisEvidence?.sourceLineage)
        (overriddenCritique as any).auralisSourceLineage = auralisEvidence.sourceLineage;
      // Capture the post-server, pre-browser Gemini-derived numeric score.
      // This is not necessarily the uncapped canonical Gemini tier.
      const serverReturnedSpectralScore =
        overriddenCritique.subMetricsCall1?.spectralMatch?.score;
      if (liveMetrics || overriddenCritique.auralisNarrativeMeasurements) {
        if (liveMetrics) overriddenCritique.liveMetrics = liveMetrics;
        applyProductionFinishGuardrail(overriddenCritique, liveMetrics);
      } else {
        captureA2BrowserUnavailable(overriddenCritique);
      }

      if(!a2PilotEnabled)completeMeasuredScoring(overriddenCritique,selectedFile,narrativeEvidence?.narrativePacket,auralisEvidence?.sourceLineage,savedMasterEq);
      // Stage 3E: freeze observations only AFTER the existing browser score
      // corrections and A2 snapshots. Never change a score, cap or model tier.
      (overriddenCritique as any).auralisBetaScoringAudit =
        buildAuralisBetaScoringAudit(overriddenCritique, serverReturnedSpectralScore);
      // No per-recording review, planner, or score executor remains in the production path.
      // Save the measured spectrum after normal scoring and reconciliation.
      if (savedMasterEq) overriddenCritique.auralisMasterEqProfile = savedMasterEq;
      if (overriddenCritique.liveMetrics) {
        renderAnalysisImages(overriddenCritique.liveMetrics);
      }

      setCritiqueResult({
        critique: overriddenCritique,
        trackInfo: {
          name: extractedTitle || selectedFile.name.replace(/\.[^/.]+$/, ""),
          artist: extractedArtist || "Unreleased Demo Sketch",
          hasAudio: true,
          coverArt: extractedCoverArt || undefined,
        }
      });

      if (a2PilotEnabled) {
        const provenance = overriddenCritique?.subMetricsCall1?.a2ScoringProvenance;
        const spaceStage = provenance?.spaceAndDensity?.browserScoringStage;
        const midrangeStage = provenance?.midrangeSpacing?.browserScoringStage;
        if (!liveMetrics || spaceStage !== "COMPLETED" ||
            midrangeStage !== "COMPLETED") {
          throw new Error("A2 pilot browser evidence incomplete; persistent pilot locked. Do not upload the next recording.");
        }
        // Nonpaid acknowledgment unlocks the next recording only after the
        // scoring browser has positively completed both A2 evidence traces.
        const a2Ack = await fetch("/api/internal/a2-pilot/ack", {
          method: "POST",
          headers: { "Content-Type": "application/json",
            "X-YSS-A2-Pilot-Token": a2PilotToken },
          body: JSON.stringify({a2PilotCase,spaceStage,midrangeStage}),
        });
        if (!a2Ack.ok) {
          throw new Error("A2 pilot completion acknowledgment rejected; persistent pilot locked. Do not retry.");
        }
      }

      if (currentUser) {
        try {
          const finalCritique = overriddenCritique;
          const convertedSize = parseFloat((selectedFile.size / 1024 / 1024).toFixed(2));
          const formatToUse = selectedFile.name.split('.').pop()?.toUpperCase() || "MP3";
          const titleToUse = extractedTitle ? extractedTitle.trim() : selectedFile.name.replace(/\.[^/.]+$/, "");

          const updatedTrack: StoredTrack = {
            id: "trk_" + Math.random().toString(36).substr(2, 9),
            userId: currentUser.uid,
            name: selectedFile.name.replace(/\.[^/.]+$/, "") + "_Locker." + formatToUse.toLowerCase(),
            format: formatToUse,
            size: convertedSize,
            status: "analyzed",
            createdAt: new Date().toISOString(),
            convertedMp3Url: undefined,
            coverArt: extractedCoverArt || undefined,
            critique: finalCritique,
            metaTitle: titleToUse,
            titleSource,
            metaArtist: extractedArtist || undefined,
            metaGenre: finalCritique.vibe?.genre || extractedGenre || undefined,
            metrics: computeCategoryScores(finalCritique)
          };
          await saveUserTrack(updatedTrack);
        } catch (errScore) {
          console.warn("Failed to auto-save critique metrics to account database:", errScore);
        }
      }
    } catch (err: any) {
      console.error("File analysis error:", err);
      setErrorHeader("File Analysis Blocked");
      setErrorDetails(err.message || "Ensure your file weight is small and your GEMINI_API_KEY is configured in Settings.");
    } finally {
      if (diagnosticGeneration === auralisDiagnosticGenerationRef.current) {
        cancelAuralisDiagnostic();
        setLoading(false);
      }
    }
  };

  const analyzeInternalBatchFile = async (
    file: File,
    signal: AbortSignal,
    onProgress: (percent: number, stage: string, elapsedSeconds?: number) => void
  ): Promise<InternalBatchResult> => {
    const cleanName = file.name.replace(/\.[^/.]+$/, "");
    const startedAt = Date.now();
    const elapsed = () => Math.floor((Date.now() - startedAt) / 1000);

    onProgress(4, "Decoding audio", elapsed());
    let batchIdentity:Promise<AuralisEncodedSourceIdentity>|undefined;
    const batchMp3=/\.mp3$/i.test(file.name)&&file.size>0&&file.size<=24*1024*1024;
    const audioBuffer = await decodeAudioFile(file,batchMp3?identity=>{batchIdentity=identity;}:undefined);
    onProgress(12, "Audio decoded", elapsed());

    // The full-track DSP analyzer is CPU-heavy and synchronous. For batch mode only,
    // run the exact same PCM math in a Web Worker so React/the browser UI stays responsive.
    onProgress(15, "Running local DSP analysis", elapsed());
    const liveMetrics = await analyzeAudioBufferInWorker(audioBuffer, signal);
    onProgress(43, "Local DSP complete", elapsed());

    // Essentia's validated key extractor currently depends on the browser-side WASM
    // loader, so it remains on the main thread. Yield once before it starts so progress
    // and Stop Batch controls paint immediately after the DSP worker finishes.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    if (signal.aborted) throw new DOMException("Batch analysis stopped.", "AbortError");
    onProgress(46, "Detecting key", elapsed());
    await applyRealKeyDetection(audioBuffer, liveMetrics);
    onProgress(55, "Preparing AI evidence", elapsed());
    const batchDiagnostic=batchMp3&&batchIdentity?await analyzeEngineeringDiagnosticsInWorker(audioBuffer,signal,undefined,undefined,true,batchIdentity):null;
    if(signal.aborted)throw new DOMException("Batch analysis stopped.","AbortError");
    const batchEngineering=prepareAuralisEngineeringEvidence(batchDiagnostic);
    const batchPacket=prepareAuralisNarrativePacket(batchDiagnostic,batchEngineering);

    const chromagramImage = liveMetrics?.timeResolvedChromagram ? renderChromagramImage(liveMetrics) : null;
    const rhythmImage = liveMetrics?.onsetRhythmTimeline ? renderRhythmImage(liveMetrics) : null;
    const spectrogramImage = liveMetrics?.timeResolvedSpectrogram ? renderSpectrogramImage(liveMetrics) : null;

    let chordProgressionSummary: string | null = null;
    if (liveMetrics?.detectedChordProgressionNamed?.length > 0) {
      chordProgressionSummary = liveMetrics.detectedChordProgressionNamed
        .map((seg: any) => `${seg.name} (${seg.startTimeSec}s-${seg.endTimeSec}s)`)
        .join(" -> ");
    }

    let melodySummary: string | null = null;
    if (liveMetrics?.detectedMelodyNotes?.notes?.length > 0) {
      const notesList = liveMetrics.detectedMelodyNotes.notes
        .slice(0, 60)
        .map((n: any) => {
          const noteNames = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
          const name = noteNames[((n.midiNote % 12) + 12) % 12] + (Math.floor(n.midiNote / 12) - 1);
          return `${name}@${n.startTimeSec.toFixed(2)}s`;
        })
        .join(", ");
      melodySummary =
        `${liveMetrics.detectedMelodyNotes.notes.length} discrete pitched notes detected. ` +
        `Interval breakdown: ${liveMetrics.detectedMelodyNotes.totalSteps} steps, ` +
        `${liveMetrics.detectedMelodyNotes.totalLeaps} leaps, ${liveMetrics.detectedMelodyNotes.totalRepeats} repeats ` +
        `(step-to-leap ratio: ${liveMetrics.detectedMelodyNotes.stepToLeapRatio.toFixed(2)}). ` +
        `Sample of detected notes with timestamps: ${notesList}`;
    }

    const formData = new FormData();
    formData.append("audio", file);
    formData.append("threeX", threeXMode ? "true" : "false");
    if(batchPacket)formData.append("measuredEngineeringContext",JSON.stringify(batchPacket));
    // Keep the benchmark analysis fully blind: do not pass filename/title/artist or
    // embedded genre metadata into Gemini. The local filename is used only after analysis
    // as the temporary UI/report label. SEO therefore reports N/A in batch mode by design.
    formData.append("chromagramImage", chromagramImage || "");
    formData.append("rhythmImage", rhythmImage || "");
    formData.append("spectrogramImage", spectrogramImage || "");
    formData.append("stereoCorrelation", String(liveMetrics?.calculatedStereoCorrelation ?? ""));
    formData.append("sibilanceSeverity", String(liveMetrics?.calculatedSibilanceSeverityScore ?? ""));
    formData.append("timbralConsistency", String(liveMetrics?.calculatedTimbralConsistencyScore ?? ""));
    formData.append("gridCohesion", String(liveMetrics?.calculatedGridCohesionScore ?? ""));
    formData.append("transientPunch", String(liveMetrics?.calculatedTransientPunchScore ?? ""));
    formData.append("melodicStaging", String(liveMetrics?.calculatedMelodicStagingScore ?? ""));
    formData.append("instrumentalWarmth", String(liveMetrics?.calculatedInstrumentalWarmthScore ?? ""));
    formData.append("vocalDynamics", String(liveMetrics?.calculatedVocalDynamicsScore ?? ""));
    formData.append("productionFinishCrestFactorDb", String(liveMetrics?.calculatedCrestFactorDb ?? ""));
    formData.append("productionFinishLufs", String(liveMetrics?.calculatedLufs ?? ""));
    formData.append("productionFinishSubPct", String(liveMetrics?.calculatedFinishSubPct ?? ""));
    formData.append("productionFinishMidPct", String(liveMetrics?.calculatedFinishMidPct ?? ""));
    formData.append("productionFinishAirPct", String(liveMetrics?.calculatedFinishAirPct ?? ""));
    formData.append("subBassBandEnergy", String(liveMetrics?.calculatedSubBassBandEnergy ?? ""));
    formData.append("bassBandEnergy", String(liveMetrics?.calculatedBassBandEnergy ?? ""));
    formData.append("lowMidsBandEnergy", String(liveMetrics?.calculatedLowMidsBandEnergy ?? ""));
    formData.append("coreMidsBandEnergy", String(liveMetrics?.calculatedCoreMidsBandEnergy ?? ""));
    formData.append("presenceBandEnergy", String(liveMetrics?.calculatedPresenceBandEnergy ?? ""));
    formData.append("airBandEnergy", String(liveMetrics?.calculatedAirBandEnergy ?? ""));
    formData.append("subBassCorrelation", String(liveMetrics?.calculatedSubBassCorrelation ?? ""));
    formData.append("subBassCrestFactor", String(liveMetrics?.calculatedSubBassCrestFactor ?? ""));
    formData.append("bassCrestFactor", String(liveMetrics?.calculatedBassCrestFactor ?? ""));
    formData.append("mudFlatness", String(liveMetrics?.calculatedMudFlatness ?? ""));
    formData.append("mudFlux", String(liveMetrics?.calculatedMudFlux ?? ""));
    formData.append("midrangeFlatness", String(liveMetrics?.calculatedMidrangeFlatness ?? ""));
    formData.append("midrangeFlux", String(liveMetrics?.calculatedMidrangeFlux ?? ""));
    formData.append("detectedKey", liveMetrics?.calculatedKey || "");
    formData.append("chordProgressionSummary", chordProgressionSummary || "");
    formData.append("melodySummary", melodySummary || "");

    // The server/Gemini phase previously had no upper bound: one request that never
    // resolved could hold an entire sequential batch forever. Keep the user's Stop Batch
    // signal, but give each individual AI request its own watchdog so a stuck song fails
    // cleanly and the batch can continue.
    const BATCH_SERVER_TIMEOUT_MS = 8 * 60 * 1000;
    const requestController = new AbortController();
    let timedOut = false;
    const abortFromUser = () => requestController.abort();
    signal.addEventListener("abort", abortFromUser, { once: true });

    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      requestController.abort();
    }, BATCH_SERVER_TIMEOUT_MS);

    const heartbeatStarted = Date.now();
    onProgress(62, "AI analysis — waiting for server", elapsed());
    const heartbeatId = window.setInterval(() => {
      const serverElapsed = Date.now() - heartbeatStarted;
      // Stage estimate only: the endpoint is not streaming sub-call progress. Move gradually
      // toward 92% while the request is alive, then let the watchdog decide if it is stuck.
      const estimated = Math.min(92, 62 + Math.floor((serverElapsed / BATCH_SERVER_TIMEOUT_MS) * 30));
      onProgress(estimated, "AI analysis — waiting for server", elapsed());
    }, 5000);

    let res: Response;
    try {
      res = await fetch("/api/critique-file", {
        method: "POST",
        body: formData,
        signal: requestController.signal,
      });
    } catch (err: any) {
      if (timedOut) {
        const timeoutError = new Error("AI analysis exceeded the 8-minute batch timeout.");
        timeoutError.name = "BatchTimeoutError";
        throw timeoutError;
      }
      if (signal.aborted) {
        throw new DOMException("Batch analysis stopped.", "AbortError");
      }
      throw err;
    } finally {
      window.clearTimeout(timeoutId);
      window.clearInterval(heartbeatId);
      signal.removeEventListener("abort", abortFromUser);
    }

    onProgress(95, "AI response received", elapsed());

    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorData.error || `Analysis failed with HTTP ${res.status}`);
    }

    const data = await res.json();
    onProgress(98, "Finalizing report", elapsed());
    const critique: CritiqueData = data.critique;
    const acceptedBatch=validateAuralisNarrativeMeasurements(critique.auralisNarrativeMeasurements);
    if(batchPacket&&acceptedBatch&&JSON.stringify(acceptedBatch)===JSON.stringify(batchPacket.measurements))critique.auralisNarrativeMeasurements=acceptedBatch;
    else delete critique.auralisNarrativeMeasurements;
    (critique as any).auralisExecution=classifyAuralisExecution(batchDiagnostic?.status??"NOT_RUN",batchEngineering,batchDiagnostic?.status==="UNAVAILABLE"?batchDiagnostic.reason:undefined);
    if(batchEngineering)(critique as any).auralisEngineering=batchEngineering;
    const batchLineage=prepareAuralisSourceLineage(batchDiagnostic);
    if(batchLineage)(critique as any).auralisSourceLineage=batchLineage;
    const batchServerScore=critique.subMetricsCall1?.spectralMatch?.score;
    critique.liveMetrics = liveMetrics;
    applyProductionFinishGuardrail(critique, liveMetrics);
    completeMeasuredScoring(critique,file,batchPacket,batchLineage);
    (critique as any).auralisBetaScoringAudit=buildAuralisBetaScoringAudit(critique,batchServerScore);
    onProgress(100, "Complete", elapsed());

    return {
      id: "",
      fileName: file.name,
      status: "complete",
      selected: true,
      critique,
      trackInfo: {
        name: cleanName,
        artist: "Internal Batch Test",
        hasAudio: false,
      },
    };
  };

  const handleInternalBatchFiles = async (fileList: FileList | null) => {
    if (!fileList || internalBatchRunning) return;

    const files = Array.from(fileList);
    const validFiles = files.filter((file) => {
      const lower = file.name.toLowerCase();
      const supported = file.type.startsWith("audio/") || lower.endsWith(".mp3") || lower.endsWith(".wav") || lower.endsWith(".flac") || lower.endsWith(".aac") || lower.endsWith(".m4a");
      return supported && file.size <= 15 * 1024 * 1024;
    });

    if (validFiles.length === 0) {
      setInternalBatchMessage("No supported audio files under the 15 MB per-file limit were selected.");
      return;
    }

    internalBatchStopRef.current = false;
    setInternalBatchRunning(true);
    setInternalBatchMessage(null);

    const batchSeed: InternalBatchResult[] = validFiles.map((file, index) => ({
      id: `batch_${Date.now()}_${index}`,
      fileName: file.name,
      status: "queued",
      selected: true,
    }));
    setInternalBatchResults(batchSeed);
    setInternalBatchProgress({
      completed: 0,
      total: validFiles.length,
      current: "",
      percent: 0,
      stage: "Queued",
      elapsedSeconds: 0,
    });

    let attempted = 0;
    for (let i = 0; i < validFiles.length; i++) {
      if (internalBatchStopRef.current) break;

      const file = validFiles[i];
      const id = batchSeed[i].id;
      setInternalBatchProgress({
        completed: attempted,
        total: validFiles.length,
        current: file.name,
        percent: 1,
        stage: "Starting",
        elapsedSeconds: 0,
      });
      setInternalBatchResults((prev) => prev.map((r) => r.id === id ? { ...r, status: "running" } : r));

      const controller = new AbortController();
      internalBatchAbortRef.current = controller;
      const songStartedAt = Date.now();
      const elapsedTicker = window.setInterval(() => {
        setInternalBatchProgress((prev) =>
          prev.current === file.name
            ? { ...prev, elapsedSeconds: Math.floor((Date.now() - songStartedAt) / 1000) }
            : prev
        );
      }, 1000);

      try {
        const completed = await analyzeInternalBatchFile(
          file,
          controller.signal,
          (percent, stage, elapsedSeconds = 0) => {
            setInternalBatchProgress({
              completed: attempted,
              total: validFiles.length,
              current: file.name,
              percent,
              stage,
              elapsedSeconds,
            });
          }
        );
        setInternalBatchResults((prev) => prev.map((r) =>
          r.id === id ? { ...completed, id, selected: true } : r
        ));
      } catch (err: any) {
        const stopped = internalBatchStopRef.current || err?.name === "AbortError";
        setInternalBatchResults((prev) => prev.map((r) =>
          r.id === id
            ? { ...r, status: "failed", selected: false, error: stopped ? "Stopped by user." : (err?.message || "Analysis failed.") }
            : r
        ));
        if (stopped) {
          attempted++;
          setInternalBatchProgress({
            completed: attempted,
            total: validFiles.length,
            current: "",
            percent: 0,
            stage: "Between songs",
            elapsedSeconds: 0,
          });
          break;
        }
      } finally {
        window.clearInterval(elapsedTicker);
      }

      attempted++;
      setInternalBatchProgress({
            completed: attempted,
            total: validFiles.length,
            current: "",
            percent: 0,
            stage: "Between songs",
            elapsedSeconds: 0,
          });
    }

    internalBatchAbortRef.current = null;
    setInternalBatchRunning(false);
    setInternalBatchMessage(
      internalBatchStopRef.current
        ? `Batch stopped after ${attempted} of ${validFiles.length} file(s). Completed results remain available in the Locker.`
        : `Batch complete: ${attempted} of ${validFiles.length} file(s) processed. Open the Locker to review summaries or download the ZIP.`
    );

    if (internalBatchInputRef.current) {
      internalBatchInputRef.current.value = "";
    }
  };

  const stopInternalBatch = () => {
    internalBatchStopRef.current = true;
    internalBatchAbortRef.current?.abort();
  };

  const handleSpotifySubmit = async (customUrl?: string) => {
    const targetUrl = customUrl || spotifyUrl;
    if (!targetUrl) return;

    setLoading(true);
    setLoadingStatus("Retrieving Spotify track metadata...");
    setErrorHeader(null);
    setErrorDetails(null);

    try {
      const res = await fetch("/api/critique-spotify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ spotifyUrl: targetUrl, threeX: threeXMode }),
      });

      if (res.status === 202) {
        // Degraded mode: Spotify keys missing on server
        const info = await res.json();
        setErrorHeader("Spotify Access Terminated");
        setErrorDetails(
          "Your server doesn't contain SPOTIFY_CLIENT_ID & CLIENT_SECRET values. To resolve this: define these environment variables in the Secrets panel, or upload a direct MP3/WAV file instead!"
        );
        return;
      }

      if (!res.ok) {
        let errorMessage = "Spotify analysis pipeline failed.";
        try {
          const contentType = res.headers.get("content-type");
          if (contentType && contentType.includes("application/json")) {
            const errorData = await res.json();
            errorMessage = errorData.error || errorMessage;
          } else {
            const rawText = await res.text();
            if (rawText && rawText.trim().length > 0 && rawText.length < 300) {
              errorMessage = rawText;
            }
          }
        } catch (e) { /* ignore secondary parse error */ }
        throw new Error(errorMessage);
      }

      const data = await res.json();
      if (data.trackInfo) {
        // Direct Spotify links bypass using external Spotify images, falling back to a generic icon.
        data.trackInfo.coverArt = undefined;
      }

      let liveMetrics;
      if (data.trackInfo?.previewUrl) {
        setLoadingStatus("Running live local programmatic audio frequency audit on Spotify preview...");
        try {
          const audioBuffer = await decodeAudioUrl(data.trackInfo.previewUrl);
          liveMetrics = analyzeAudioBuffer(audioBuffer);
          await applyRealKeyDetection(audioBuffer, liveMetrics);
          console.log("[App] Spotify Live Metrics analyzed:", liveMetrics);
        } catch (errAnalyz) {
          console.warn("Could not decode Spotify file client-side, falling back:", errAnalyz);
        }
      }

      const overriddenCritique = applyGenreOverride(data.critique);
      delete overriddenCritique.auralisNarrativeMeasurements; // Spotify preview has no local bound context
      if (liveMetrics) {
        overriddenCritique.liveMetrics = liveMetrics;
        applyProductionFinishGuardrail(overriddenCritique, liveMetrics);
      } else {
        captureA2BrowserUnavailable(overriddenCritique);
      }
      completeMeasuredScoring(overriddenCritique,null,null,null);

      if (overriddenCritique.liveMetrics) {
        renderAnalysisImages(overriddenCritique.liveMetrics);
      }

      setCritiqueResult({
        ...data,
        critique: overriddenCritique
      });
    } catch (err: any) {
      console.error("Spotify analysis error:", err);
      setErrorHeader("Song Retrieval Failed");
      setErrorDetails(err.message || "Failed to resolve track from Spotify API. Verify your Client keys are valid.");
    } finally {
      setLoading(false);
    }
  };

  const handleSelectSample = async (sample: SampleSong) => {
    clearInputStates();
    setSelectedSampleId(sample.id);
    setLocalFileBlobUrl(sample.audioUrl);
    setLoading(true);
    setLoadingStatus(`Loading reference track: ${sample.title}...`);
    setErrorHeader(null);
    setErrorDetails(null);

    try {
      setLoadingStatus("Downloading track bytes to Studio Server...");
      const res = await fetch("/api/critique-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: sample.audioUrl, threeX: threeXMode }),
      });

      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || "Failed to process direct sample audit.");
      }

      const data = await res.json();
      setLoadingStatus("Running live local programmatic audio frequency audit on reference track...");
      let liveMetrics;
      try {
        const audioBuffer = await decodeAudioUrl(sample.audioUrl);
        liveMetrics = analyzeAudioBuffer(audioBuffer);
        await applyRealKeyDetection(audioBuffer, liveMetrics);
        console.log("[App] Sample Live Metrics analyzed:", liveMetrics);
      } catch (errAnalyz) {
        console.warn("Could not decode sample file client-side, falling back:", errAnalyz);
      }

      const overriddenCritique = applyGenreOverride(data.critique);
      if (liveMetrics) {
        overriddenCritique.liveMetrics = liveMetrics;
      } else {
        // A sample that cannot be decoded has no local measurements.
        delete overriddenCritique.liveMetrics;
      }
      delete overriddenCritique.auralisNarrativeMeasurements;
      if (overriddenCritique.liveMetrics && sample.key) overriddenCritique.liveMetrics.calculatedKey=sample.key;
      if (overriddenCritique.liveMetrics && sample.bpm) overriddenCritique.liveMetrics.calculatedBpm=sample.bpm;
      if (liveMetrics) {
        applyProductionFinishGuardrail(overriddenCritique, liveMetrics);
      } else {
        captureA2BrowserUnavailable(overriddenCritique);
      }
      completeMeasuredScoring(overriddenCritique,null,null,null);

      if (overriddenCritique.liveMetrics) {
        renderAnalysisImages(overriddenCritique.liveMetrics);
      }

      setCritiqueResult({
        critique: overriddenCritique,
        trackInfo: {
          name: sample.title,
          artist: sample.artist,
          hasAudio: true,
        },
      });
    } catch (err: any) {
      console.error("Sample sandbox analysis error:", err);
      setErrorHeader("Sandbox Audit Failure");
      setErrorDetails(err.message || "Make sure Gemini API Key is linked to your Cloud Workspace.");
    } finally {
      setLoading(false);
    }
  };

  const handleAuditQueuedTrack = async (track: StoredTrack) => {
    // A queued conversion is a new analysis generation. Older Worker results
    // must not contaminate the saved critique.
    cancelAuralisDiagnostic();
    const queuedGeneration = auralisDiagnosticGenerationRef.current;
    let queuedEvidencePromise: Promise<{
      engineering: ReturnType<typeof prepareAuralisEngineeringEvidence>;
      sourceLineage: ReturnType<typeof prepareAuralisSourceLineage>;
      execution: ReturnType<typeof classifyAuralisExecution>;
      narrativePacket: ReturnType<typeof prepareAuralisNarrativePacket>;
    } | null> | null = null;
    let queuedEvidenceFile: File | null = null;
    const queuedIsCurrent = () =>
      queuedGeneration === auralisDiagnosticGenerationRef.current;
    setLoading(true);
    setLoadingStatus("Summoning studio-grade mixing engineer...");
    setErrorHeader(null);
    setErrorDetails(null);

    let earlyLiveMetrics: any = null;
    let chromagramImageForGemini: string | null = null;
    let rhythmImageForGemini: string | null = null;
    let spectrogramImageForGemini: string | null = null;

    // Three-tier fallback for locating the actual audio to analyze: in-memory cache first
    // (fastest, but only populated for the current session right after conversion),
    // IndexedDB second (durable across reloads on this device - this is what makes a track
    // still analyzable after a Storage upload failure, e.g. a CORS misconfiguration, and
    // after the page has been reloaded), and the remote convertedMp3Url last.
    let cachedFileForAnalysis: File | null = localTrackFiles[track.id] || null;
    if (!cachedFileForAnalysis) {
      try {
        cachedFileForAnalysis = await getLocalFile(track.id);
        if (cachedFileForAnalysis && (window as any).WAV_QUEUE_DEBUG) {
          console.log(`[WAV_QUEUE_DEBUG] Recovered track ${track.id} from IndexedDB (in-memory cache was empty).`);
        }
      } catch (idbErr) {
        console.warn("IndexedDB lookup failed, will fall back to remote URL if available:", idbErr);
      }
    }

    try {
      if (!queuedIsCurrent()) return;
      // For an existing analyzed MP3, only the cached File tied to this exact
      // track ID may be reanalyzed. Never silently fall back to a remote URL.
      if (track.status === "analyzed" &&
          (track.format !== "MP3" || !cachedFileForAnalysis ||
           cachedFileForAnalysis.name !== track.name)) {
        setErrorHeader("Cached MP3 Required For Reanalysis");
        setErrorDetails("The saved MP3 for this exact track ID is missing or differs from the saved filename. No new analysis was started; the prior report is unchanged.");
        return;
      }
      if (cachedFileForAnalysis) {
        // Hash the exact MP3 which will be submitted to the server.
        // The original WAV and MP3-encoded source rate remain UNVERIFIED.
        const queuedMp3Candidate = STAGE3D1_AURALIS_EVIDENCE_ENABLED &&
          !a2PilotEnabled && track.format === "MP3" &&
          /\.mp3$/i.test(cachedFileForAnalysis.name) &&
          cachedFileForAnalysis.size > 0 && cachedFileForAnalysis.size <= 24 * 1024 * 1024;
        let encodedMp3Identity: Promise<AuralisEncodedSourceIdentity> | undefined;
        const audioBuffer = await decodeAudioFile(cachedFileForAnalysis,
          queuedMp3Candidate
            ? identity => { encodedMp3Identity = identity; } : undefined);
        // Decode is asynchronous: never register an obsolete Worker after a
        // newer analysis has already advanced the generation.
        if (!queuedIsCurrent()) return;
        if (queuedMp3Candidate && encodedMp3Identity) {
          queuedEvidenceFile = cachedFileForAnalysis;
          const controller = new AbortController();
          auralisDiagnosticAbortRef.current = controller;
          queuedEvidencePromise = analyzeEngineeringDiagnosticsInWorker(
            audioBuffer, controller.signal, undefined, undefined, true,
            encodedMp3Identity
          ).then(result => {
            if (controller.signal.aborted ||
                queuedGeneration !== auralisDiagnosticGenerationRef.current) return null;
            const engineering = prepareAuralisEngineeringEvidence(result);
            return {
              engineering,
              sourceLineage: prepareAuralisSourceLineage(result),
              narrativePacket: prepareAuralisNarrativePacket(result,engineering),
              execution: classifyAuralisExecution(
                result.status, engineering,
                result.status === "UNAVAILABLE" ? result.reason : undefined
              ),
            };
          }).catch(() => ({
            engineering: null, sourceLineage: null, narrativePacket: null,
            execution: classifyAuralisExecution("FAILED", null),
          }));
        }
        earlyLiveMetrics = analyzeAudioBuffer(audioBuffer);
        await applyRealKeyDetection(audioBuffer, earlyLiveMetrics);
        if (!queuedIsCurrent()) return;
      } else if (track.convertedMp3Url) {
        const audioBuffer = await decodeAudioUrl(track.convertedMp3Url);
        earlyLiveMetrics = analyzeAudioBuffer(audioBuffer);
        await applyRealKeyDetection(audioBuffer, earlyLiveMetrics);
      }
      if (earlyLiveMetrics && earlyLiveMetrics.timeResolvedChromagram) {
        chromagramImageForGemini = renderChromagramImage(earlyLiveMetrics);
      }
      if (earlyLiveMetrics && earlyLiveMetrics.onsetRhythmTimeline) {
        rhythmImageForGemini = renderRhythmImage(earlyLiveMetrics);
      }
      if (earlyLiveMetrics && earlyLiveMetrics.timeResolvedSpectrogram) {
        spectrogramImageForGemini = renderSpectrogramImage(earlyLiveMetrics);
      }
      console.log("CHORD_CHECK", earlyLiveMetrics?.detectedChordProgressionNamed?.length, earlyLiveMetrics?.detectedChordProgressionNamed?.slice(0, 15));
      console.log("CHROMAGRAM_CHECK_REAL_PATH", chromagramImageForGemini ? `present, length ${chromagramImageForGemini.length}` : "NULL - was not generated", "cachedFile:", !!cachedFileForAnalysis, "convertedMp3Url:", !!track.convertedMp3Url);
    } catch (errEarly) {
      console.warn("Could not compute early liveMetrics/chromagram:", errEarly);
    }
    // An older request may reject during async decode/key detection and
    // skip the successful-path guards. Never let it reach Gemini submission.
    if (!queuedIsCurrent()) return;

    let chordProgressionSummary: string | null = null;
    if (earlyLiveMetrics && earlyLiveMetrics.detectedChordProgressionNamed && earlyLiveMetrics.detectedChordProgressionNamed.length > 0) {
      chordProgressionSummary = earlyLiveMetrics.detectedChordProgressionNamed
        .map((seg: any) => `${seg.name} (${seg.startTimeSec}s-${seg.endTimeSec}s)`)
        .join(" -> ");
    }

    let melodySummary: string | null = null;
    if (earlyLiveMetrics && earlyLiveMetrics.detectedMelodyNotes && earlyLiveMetrics.detectedMelodyNotes.notes && earlyLiveMetrics.detectedMelodyNotes.notes.length > 0) {
      const notesList = earlyLiveMetrics.detectedMelodyNotes.notes
        .slice(0, 60) // cap length to keep the prompt reasonably sized
        .map((n: any) => {
          const noteNames = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
          const name = noteNames[((n.midiNote % 12) + 12) % 12] + (Math.floor(n.midiNote / 12) - 1);
          return `${name}@${n.startTimeSec.toFixed(2)}s`;
        })
        .join(", ");
      melodySummary = `${earlyLiveMetrics.detectedMelodyNotes.notes.length} discrete pitched notes detected. Interval breakdown: ${earlyLiveMetrics.detectedMelodyNotes.totalSteps} steps, ${earlyLiveMetrics.detectedMelodyNotes.totalLeaps} leaps, ${earlyLiveMetrics.detectedMelodyNotes.totalRepeats} repeats (step-to-leap ratio: ${earlyLiveMetrics.detectedMelodyNotes.stepToLeapRatio.toFixed(2)}). Sample of detected notes with timestamps: ${notesList}`;
    }

    try {
      let finalCritique: CritiqueData;

      // Try actual calculation from server using local file or audio URL
      try {
        let cachedFile: File | null = queuedEvidenceFile || localTrackFiles[track.id] || null;
        if (!cachedFile) {
          try {
            cachedFile = await getLocalFile(track.id);
            if (cachedFile && (window as any).WAV_QUEUE_DEBUG) {
              console.log(`[WAV_QUEUE_DEBUG] Recovered track ${track.id} from IndexedDB for server submission (in-memory cache was empty).`);
            }
          } catch (idbErr) {
            console.warn("IndexedDB lookup failed at submission point, will fall back to remote URL if available:", idbErr);
          }
        }
        // IndexedDB lookup above also yields asynchronously. Recheck just
        // before selecting either server submission route.
        if (!queuedIsCurrent()) return;
        if (cachedFile) {
          setLoadingStatus(threeXMode ? "Multi-pass analysis starting up..." : "Gemini is listening to your transients and harmonics...");
          setLocalFileBlobUrl(URL.createObjectURL(cachedFile));
          
          const formData = new FormData();
          formData.append("audio", cachedFile);
          formData.append("threeX", threeXMode ? "true" : "false");
          formData.append("metaTitle", (track as any).metaTitle || track.name);
          formData.append("titleSource",track.titleSource??"UNKNOWN");
          formData.append("metaArtist", (track as any).metaArtist || "Artist");
          formData.append("metaGenre", (track as any).metaGenre || "Unclassified");
          formData.append("chromagramImage", chromagramImageForGemini || "");
          formData.append("rhythmImage", rhythmImageForGemini || "");
          formData.append("spectrogramImage", spectrogramImageForGemini || "");
          formData.append("stereoCorrelation", String(earlyLiveMetrics?.calculatedStereoCorrelation ?? ""));
          formData.append("sibilanceSeverity", String(earlyLiveMetrics?.calculatedSibilanceSeverityScore ?? ""));
          formData.append("timbralConsistency", String(earlyLiveMetrics?.calculatedTimbralConsistencyScore ?? ""));
          formData.append("gridCohesion", String(earlyLiveMetrics?.calculatedGridCohesionScore ?? ""));
          formData.append("transientPunch", String(earlyLiveMetrics?.calculatedTransientPunchScore ?? ""));
          formData.append("melodicStaging", String(earlyLiveMetrics?.calculatedMelodicStagingScore ?? ""));
          formData.append("instrumentalWarmth", String(earlyLiveMetrics?.calculatedInstrumentalWarmthScore ?? ""));
          formData.append("vocalDynamics", String(earlyLiveMetrics?.calculatedVocalDynamicsScore ?? ""));
          formData.append("productionFinishCrestFactorDb", String(earlyLiveMetrics?.calculatedCrestFactorDb ?? ""));
          formData.append("productionFinishLufs", String(earlyLiveMetrics?.calculatedLufs ?? ""));
          formData.append("productionFinishSubPct", String(earlyLiveMetrics?.calculatedFinishSubPct ?? ""));
          formData.append("productionFinishMidPct", String(earlyLiveMetrics?.calculatedFinishMidPct ?? ""));
          formData.append("productionFinishAirPct", String(earlyLiveMetrics?.calculatedFinishAirPct ?? ""));
          formData.append("subBassBandEnergy", String(earlyLiveMetrics?.calculatedSubBassBandEnergy ?? ""));
          formData.append("bassBandEnergy", String(earlyLiveMetrics?.calculatedBassBandEnergy ?? ""));
          formData.append("lowMidsBandEnergy", String(earlyLiveMetrics?.calculatedLowMidsBandEnergy ?? ""));
          formData.append("coreMidsBandEnergy", String(earlyLiveMetrics?.calculatedCoreMidsBandEnergy ?? ""));
          formData.append("presenceBandEnergy", String(earlyLiveMetrics?.calculatedPresenceBandEnergy ?? ""));
          formData.append("airBandEnergy", String(earlyLiveMetrics?.calculatedAirBandEnergy ?? ""));
          formData.append("subBassCorrelation", String(earlyLiveMetrics?.calculatedSubBassCorrelation ?? ""));
          formData.append("subBassCrestFactor", String(earlyLiveMetrics?.calculatedSubBassCrestFactor ?? ""));
          formData.append("bassCrestFactor", String(earlyLiveMetrics?.calculatedBassCrestFactor ?? ""));
          formData.append("mudFlatness", String(earlyLiveMetrics?.calculatedMudFlatness ?? ""));
          formData.append("mudFlux", String(earlyLiveMetrics?.calculatedMudFlux ?? ""));
          formData.append("midrangeFlatness", String(earlyLiveMetrics?.calculatedMidrangeFlatness ?? ""));
          formData.append("midrangeFlux", String(earlyLiveMetrics?.calculatedMidrangeFlux ?? ""));
          formData.append("detectedKey", earlyLiveMetrics?.calculatedKey || "");
          formData.append("chordProgressionSummary", chordProgressionSummary || "");
          formData.append("melodySummary", melodySummary || "");
          const narrativeEvidence = queuedEvidencePromise ? await queuedEvidencePromise : null;
          if(!queuedIsCurrent())return;
          if(!a2PilotEnabled && queuedEvidenceFile===cachedFile && narrativeEvidence?.narrativePacket)
            formData.append("measuredEngineeringContext", JSON.stringify(narrativeEvidence.narrativePacket));
          const res = await fetch("/api/critique-file", {
            method: "POST",
            body: formData,
          });
          
          if (res.ok) {
            const data = await res.json();
            finalCritique = data.critique;
            const acceptedNarrative=validateAuralisNarrativeMeasurements(finalCritique.auralisNarrativeMeasurements);
            if(queuedEvidenceFile===cachedFile && narrativeEvidence?.narrativePacket && acceptedNarrative &&
               JSON.stringify(acceptedNarrative)===JSON.stringify(narrativeEvidence.narrativePacket.measurements))
              finalCritique.auralisNarrativeMeasurements=acceptedNarrative;
            else delete finalCritique.auralisNarrativeMeasurements;
            // Also run live local programmatic audio frequency audit
            setLoadingStatus("Running live local programmatic audio frequency audit...");
            try {
              const audioBuffer = await decodeAudioFile(cachedFile);
              const liveMetrics = analyzeAudioBuffer(audioBuffer);
              await applyRealKeyDetection(audioBuffer, liveMetrics);
              if (liveMetrics) {
                finalCritique.liveMetrics = liveMetrics;
              }
            } catch (errAnalyz) {
              console.warn("Could not decode audio files client-side, falling back:", errAnalyz);
            }
          } else {
            const errorData = await res.json().catch(() => ({}));
            throw new Error(errorData.error || "A&R pipeline did not complete successfully on the server.");
          }
        } else {
          if (!track.convertedMp3Url) throw new Error("No remote audio link available; initiating high-fidelity local calculations.");
          const urlToAnalyze = track.convertedMp3Url;
          setLoadingStatus(threeXMode ? "Multi-pass analysis starting up..." : "Gemini is listening to your transients and harmonics...");
          
          const trackWithMeta = track as any;
          const res = await fetch("/api/critique-url", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ 
              url: urlToAnalyze, 
              threeX: threeXMode,
              metaTitle: trackWithMeta.metaTitle || track.name,
              titleSource:track.titleSource??"UNKNOWN",
              metaArtist: trackWithMeta.metaArtist || "Artist",
              metaGenre: trackWithMeta.metaGenre || (track as any).metaGenre,
              chromagramImage: chromagramImageForGemini,
              rhythmImage: rhythmImageForGemini,
              spectrogramImage: spectrogramImageForGemini,
              stereoCorrelation: earlyLiveMetrics?.calculatedStereoCorrelation ?? null,
              sibilanceSeverity: earlyLiveMetrics?.calculatedSibilanceSeverityScore ?? null,
              timbralConsistency: earlyLiveMetrics?.calculatedTimbralConsistencyScore ?? null,
              gridCohesion: earlyLiveMetrics?.calculatedGridCohesionScore ?? null,
              transientPunch: earlyLiveMetrics?.calculatedTransientPunchScore ?? null,
              melodicStaging: earlyLiveMetrics?.calculatedMelodicStagingScore ?? null,
              instrumentalWarmth: earlyLiveMetrics?.calculatedInstrumentalWarmthScore ?? null,
              vocalDynamics: earlyLiveMetrics?.calculatedVocalDynamicsScore ?? null,
              productionFinishCrestFactorDb: earlyLiveMetrics?.calculatedCrestFactorDb ?? null,
              productionFinishLufs: earlyLiveMetrics?.calculatedLufs ?? null,
              productionFinishSubPct: earlyLiveMetrics?.calculatedFinishSubPct ?? null,
              productionFinishMidPct: earlyLiveMetrics?.calculatedFinishMidPct ?? null,
              productionFinishAirPct: earlyLiveMetrics?.calculatedFinishAirPct ?? null,
              subBassBandEnergy: earlyLiveMetrics?.calculatedSubBassBandEnergy ?? null,
              bassBandEnergy: earlyLiveMetrics?.calculatedBassBandEnergy ?? null,
              lowMidsBandEnergy: earlyLiveMetrics?.calculatedLowMidsBandEnergy ?? null,
              coreMidsBandEnergy: earlyLiveMetrics?.calculatedCoreMidsBandEnergy ?? null,
              presenceBandEnergy: earlyLiveMetrics?.calculatedPresenceBandEnergy ?? null,
              airBandEnergy: earlyLiveMetrics?.calculatedAirBandEnergy ?? null,
              subBassCorrelation: earlyLiveMetrics?.calculatedSubBassCorrelation ?? null,
              subBassCrestFactor: earlyLiveMetrics?.calculatedSubBassCrestFactor ?? null,
              bassCrestFactor: earlyLiveMetrics?.calculatedBassCrestFactor ?? null,
              mudFlatness: earlyLiveMetrics?.calculatedMudFlatness ?? null,
              mudFlux: earlyLiveMetrics?.calculatedMudFlux ?? null,
              midrangeFlatness: earlyLiveMetrics?.calculatedMidrangeFlatness ?? null,
              midrangeFlux: earlyLiveMetrics?.calculatedMidrangeFlux ?? null,
              detectedKey: earlyLiveMetrics?.calculatedKey ?? null,
              chordProgressionSummary: chordProgressionSummary,
              melodySummary: melodySummary
            }),
          });
          
          if (res.ok) {
            const data = await res.json();
            finalCritique = data.critique;
            delete finalCritique.auralisNarrativeMeasurements; // remote bytes not independently bound
          } else {
            const errorData = await res.json().catch(() => ({}));
            throw new Error(errorData.error || "A&R pipeline did not complete successfully on the server.");
          }
        }
      } catch (err: any) {
        console.error("Analysis pipeline failed:", err);
        setErrorHeader("Analysis Temporarily Unavailable");
        setErrorDetails("Our AI analysis engine is currently busy or unreachable. Your song was not analyzed - please wait a moment and try again. If this keeps happening, check your connection and try re-uploading the file.");
        setViewingDashboard(true);
        return;
      }

      let liveMetrics;
      let queuedMasterEq: SonicLensSavedMasterEqProfile | null = null;
      // Never use a possibly stale or inaccessible remote URL for browser
      // scores after submitting a locally verified converted MP3.
      // If local decoding fails, existing server-provided liveMetrics remain;
      // never substitute a different audio source.
      if (queuedEvidenceFile || track.convertedMp3Url) {
        try {
          const audioBuffer = queuedEvidenceFile
            ? await decodeAudioFile(queuedEvidenceFile)
            : await decodeAudioUrl(track.convertedMp3Url!);
          liveMetrics = analyzeAudioBuffer(audioBuffer);
          try {
            queuedMasterEq = measureSonicLensSavedMasterEq(
              Array.from({length:audioBuffer.numberOfChannels},(_,i)=>audioBuffer.getChannelData(i)),
              audioBuffer.sampleRate,
            );
          } catch (_spectrumError) {
            queuedMasterEq = null;
          }
          await applyRealKeyDetection(audioBuffer, liveMetrics);
          console.log("[App] Queued Live Metrics analyzed:", liveMetrics);
        } catch (errAnalyz) {
          console.warn("Could not decode queued track file client-side, falling back:", errAnalyz);
        }
      }

      if (!queuedIsCurrent()) return;
      // Freeze the score returned by the server before browser finish caps.
      const queuedServerReturnedSpectralScore =
        finalCritique.subMetricsCall1?.spectralMatch?.score;
      const overriddenFinalCritique = applyGenreOverride(finalCritique);
      if (liveMetrics) {
        overriddenFinalCritique.liveMetrics = liveMetrics;
      }
      if (overriddenFinalCritique.liveMetrics || overriddenFinalCritique.auralisNarrativeMeasurements) {
        applyProductionFinishGuardrail(overriddenFinalCritique, overriddenFinalCritique.liveMetrics);
      } else {
        captureA2BrowserUnavailable(overriddenFinalCritique);
      }

      // Reuse the existing Auralis adapters for the saved report.
      const queuedEvidence = queuedEvidencePromise
        ? await queuedEvidencePromise : null;
      const queuedExecution = resolveAuralisExecutionForReport(
        queuedEvidencePromise !== null,
        queuedGeneration === auralisDiagnosticGenerationRef.current,
        queuedEvidence?.execution,
      );
      if (queuedExecution === null) return;
      (overriddenFinalCritique as any).auralisExecution = queuedExecution;
      if (queuedEvidence?.engineering)
        (overriddenFinalCritique as any).auralisEngineering = queuedEvidence.engineering;
      if (queuedEvidence?.sourceLineage)
        (overriddenFinalCritique as any).auralisSourceLineage = queuedEvidence.sourceLineage;
      if(!a2PilotEnabled)completeMeasuredScoring(overriddenFinalCritique,queuedEvidenceFile,queuedEvidence?.narrativePacket,queuedEvidence?.sourceLineage);
      (overriddenFinalCritique as any).auralisBetaScoringAudit =
        buildAuralisBetaScoringAudit(overriddenFinalCritique, queuedServerReturnedSpectralScore);
      // Historic paired trial rows remain readable; no new trial records are created.
      if (queuedMasterEq) overriddenFinalCritique.auralisMasterEqProfile = queuedMasterEq;
      const updatedTrack: StoredTrack = {
        ...track,
        status: "analyzed",
        critique: overriddenFinalCritique,
        metrics: computeCategoryScores(overriddenFinalCritique)
      };

      // Instantly persist status transformation
      await saveUserTrack(updatedTrack);

      if (overriddenFinalCritique.liveMetrics) {
        renderAnalysisImages(overriddenFinalCritique.liveMetrics);
      }

      setCritiqueResult({
        critique: overriddenFinalCritique,
        trackInfo: {
          name: track.metaTitle || track.name,
          artist: track.metaArtist || "Independent Artist",
          hasAudio: true,
          coverArt: track.coverArt,
        }
      });
      setQueuedTrack(null);
    } catch (err: any) {
      console.error("Queue analysis error:", err);
      setErrorHeader("Studio Queue Audit Failed");
      setErrorDetails(err.message || "An unexpected error occurred while processing the queued track.");
    } finally {
      // A finished old request must never abort a newer request's Worker.
      if (queuedIsCurrent()) {
        cancelAuralisDiagnostic();
        setLoading(false);
      }
    }
  };


  // Measurement-only supplement for an EXISTING analyzed Artist Locker report.
  // Never invokes handleSubmitFile, handleAuditQueuedTrack, Gemini or scoring DSP.
  const handleMeasureCachedSpectrum = async (): Promise<string> => {
    const trackId = critiqueResult?.trackInfo?.id;
    const ownerId = currentUser?.uid;
    if (!trackId || !ownerId || !critiqueResult?.critique)
      return "Unavailable: open an analyzed song using Artist Locker > Report.";
    if (cachedSpectrumBusyRef.current) return "A spectrum measurement is already running.";
    if (isValidSonicLensSavedMasterEq(critiqueResult.critique.auralisMasterEqProfile))
      return "A validated spectrum is already saved for this report.";

    cachedSpectrumBusyRef.current = true;
    const stillCurrent = () => cachedSpectrumContextRef.current.trackId === trackId &&
      cachedSpectrumContextRef.current.ownerId === ownerId;
    try {
      // Exact account ownership and analyzed-MP3 state checked against the
      // authoritative saved record, never inferred from the display title.
      const track = await getVerifiedAnalyzedMp3ForSonicLens(trackId, ownerId);
      if (!stillCurrent()) return "The selected report changed; nothing was saved.";
      if (!track) return "Unavailable: no owner-verified analyzed MP3 matches this Locker report.";
      if (isValidSonicLensSavedMasterEq(track.critique?.auralisMasterEqProfile))
        return "This report already has a saved validated spectrum.";

      // IndexedDB only: no remote URL, upload, cached fallback by filename,
      // reanalysis, or automatic retry.
      const cachedFile = await getLocalFile(trackId);
      if (!stillCurrent()) return "The selected report changed; nothing was saved.";
      if (!(cachedFile instanceof File) ||
          cachedFile.name !== track.name || !/\.mp3$/i.test(cachedFile.name) ||
          cachedFile.size < 1 || cachedFile.size > 24 * 1024 * 1024) {
        return "Unavailable: the exact locally cached MP3 is missing, mismatched or out of bounds.";
      }

      const audioBuffer = await decodeAudioFile(cachedFile);
      const profile = measureSonicLensSavedMasterEq(
        Array.from({ length: audioBuffer.numberOfChannels },
          (_, index) => audioBuffer.getChannelData(index)),
        audioBuffer.sampleRate,
      );
      if (!isValidSonicLensSavedMasterEq(profile))
        return "Unavailable: SonicLens produced no validated measurement.";
      if (!stillCurrent()) return "The selected report changed; nothing was saved.";

      // Dedicated field-only save revalidates ownership and retains null bins.
      await saveValidatedSonicLensProfileForTrack(trackId, ownerId, track.name, profile);
      if (!stillCurrent()) return "Spectrum saved for the original Locker report.";
      setCritiqueResult(previous => previous?.trackInfo?.id === trackId
        ? { ...previous, critique: { ...previous.critique, auralisMasterEqProfile: profile } }
        : previous);
      return "Measured spectrum saved from the exact cached MP3. No A&R audit or scores were changed.";
    } catch (_error) {
      return "Unavailable: cached spectrum measurement or saving failed. Existing report is unchanged.";
    } finally {
      cachedSpectrumBusyRef.current = false;
    }
  };

  const handleStartReview = () => {
    if (queuedTrack) {
      // Explicit final authorization: merely selecting Reanalyze never calls Gemini.
      // Leave the existing saved report untouched if the operator cancels.
      if (queuedTrack.status === "analyzed") {
        if (queuedTrack.format !== "MP3" || !queuedTrack.id) return;
        const approved = window.confirm(
          `Reanalyze this existing MP3 using one new Gemini analysis?\n\n` +
          `File: ${queuedTrack.name}\nTrack ID: ${queuedTrack.id}\n\n` +
          "The existing report stays saved unless the new analysis succeeds. " +
          "Cancel means no analysis will start."
        );
        if (!approved) return;
      }
      handleAuditQueuedTrack(queuedTrack);
    } else if (activeSource === "upload") {
      handleSubmitFile();
    } else {
      handleSpotifySubmit();
    }
  };

  const clearCritique = () => {
    setCritiqueResult(null);
    setViewingDefinitions(false);
    setViewingAboutPage(false);
    setViewingWhatItDoesPage(false);
    setViewingUsefulTools(false);
    setViewingEngineeringStudio(false);
    setViewingEngineeringDetails(false);
    setViewingAlphaPage(false);
    clearInputStates();
  };

  const navigateToHome = () => {
    setCritiqueResult(null);
    setViewingDefinitions(false);
    setViewingAboutPage(false);
    setViewingWhatItDoesPage(false);
    setViewingUsefulTools(false);
    setViewingEngineeringStudio(false);
    setViewingEngineeringDetails(false);
    setViewingArRep(false);
    setViewingDashboard(false);
    setViewingAlphaPage(false);
    clearInputStates();
  };

  if (viewingAlphaPage) {
    return <AlphaLandingPage onBack={() => setViewingAlphaPage(false)} />;
  }

  return (
    <div className="min-h-screen bg-black text-slate-200 flex flex-col selection:bg-blue-600 selection:text-white overflow-x-hidden">
      
      {/* Upper Navigation Rail */}
      <header className="border-b border-white/5 bg-black/80 backdrop-blur-md sticky top-0 z-40">
        <div className="w-full max-w-7xl mx-auto px-6 pt-4 pb-[6px] flex flex-col sm:flex-row gap-4 items-center justify-between">
          <div className="flex items-center gap-3">
            {/* Dedicated Main Rabbit Logo */}
            <div 
              onClick={navigateToHome}
              className="transition-all duration-300 transform hover:scale-105 cursor-pointer"
              title="Go to Home"
            >
              <div className={`p-2.5 bg-blue-500/15 border border-blue-500/30 rounded-xl text-blue-400 shadow-[0_0_15px_rgba(59,130,246,0.15)] ${loading ? "animate-pulse" : ""}`}>
                <Rabbit className="w-5 h-5 stroke-[2]" />
              </div>
            </div>

            <div className="flex flex-col">
              <span className="font-display font-medium text-base text-white tracking-tight flex items-center gap-2" id="app-heading">
                YourSongScore
                <span className="px-2 py-0.5 text-[8px] uppercase tracking-widest font-mono bg-[#1C202A] border border-white/5 text-slate-400 rounded-md">
                  v6
                </span>
              </span>
              <span className="text-[10px] font-mono text-blue-400 uppercase tracking-widest leading-none mt-1">
                Analyze Your Music. Analyze Your Impact.
              </span>
            </div>
          </div>
        
          <div className="flex flex-col sm:flex-row items-center sm:items-center gap-3 text-right">

            <div className="flex items-center gap-2 flex-nowrap justify-center sm:justify-end overflow-x-auto sm:overflow-visible no-scrollbar max-w-full py-1">

              <button
                onClick={async () => {
                  try {
                    const uidsToTry = currentUser 
                      ? [currentUser.uid, "usr_ezryn_bypass", "usr_guest"] 
                      : ["usr_ezryn_bypass", "usr_guest"];
                    
                    let targetTrack = null;
                    for (const uid of uidsToTry) {
                      try {
                        const uTracks = await fetchUserTracks(uid);
                        const found = uTracks.find((t) => {
                          const matchName = t.name?.toLowerCase() || "";
                          const matchMeta = t.metaTitle?.toLowerCase() || "";
                          return matchName.includes("dreaming in daylight") || matchMeta.includes("dreaming in daylight");
                        });
                        if (found) {
                          targetTrack = found;
                          break;
                        }
                      } catch (e) {
                        console.warn(`Error fetching tracks for uid ${uid}:`, e);
                      }
                    }

                    if (targetTrack && targetTrack.critique) {
                      setCritiqueResult({
                        critique: targetTrack.critique,
                        trackInfo: {
                          name: targetTrack.metaTitle || "Dreaming in Daylight",
                          artist: targetTrack.metaArtist || "The Backyard Project",
                          coverArt: targetTrack.coverArt || undefined,
                          hasAudio: true,
                          statusMessage: "Loaded from Artist Locker via Quick-Test"
                        }
                      });
                    } else {
                      const sampleSong = SAMPLE_SONGS.find(s => s.title.toLowerCase().includes("dreaming in daylight")) || SAMPLE_SONGS[0];
                      if (sampleSong) {
                        setLocalFileBlobUrl(sampleSong.audioUrl);
                        setSelectedSampleId(sampleSong.id);
                      }
                      setCritiqueResult({
                        critique: MOCK_GENERATED_CRITIQUE_TEMPLATE("Dreaming in Daylight", "mp3", "Indie Pop (Atmospheric Synth-Pop)"),
                        trackInfo: {
                          name: "Dreaming in Daylight",
                          artist: "The Backyard Project",
                          hasAudio: true,
                          statusMessage: "Loaded default track 'Dreaming in Daylight'"
                        }
                      });
                    }
                    setViewingDashboard(false);
                    setViewingAboutPage(false);
                    setViewingWhatItDoesPage(false);
                    setViewingDefinitions(false);
                    setViewingUsefulTools(false);
                    setViewingRabbitHoleV2(false);
                    setViewingStacks(false);
              setViewingBlindTunnel(false);
                    setViewingArRep(false);
                    setViewingEngineeringDetails(false);
                    setViewingEngineeringStudio(false);
                    setViewingMarketingPage(false);
                    setViewingMetadataGenerator(false);
                    setViewingAlphaPage(false);
                    setViewingFullAudit(false);
                  } catch (err) {
                    console.error("Quick-test button error:", err);
                    alert("Error loading quick-test track 'Dreaming in Daylight'. See console details.");
                  }
                }}
                className="flex items-center justify-center w-8 h-8 rounded-full border border-yellow-500/20 hover:border-yellow-500/45 bg-[#13161C] hover:bg-[#1E232E] text-yellow-400 hover:text-yellow-300 transition-all cursor-pointer flex-shrink-0 shadow-[0_0_10px_rgba(234,179,8,0.05)]"
                title="Quick Test Critique Summary ('Dreaming in Daylight')"
              >
                <Lightbulb className="w-4 h-4 text-yellow-400 animate-pulse" />
              </button>

              <button
                onClick={() => {
                  setViewingAlphaPage(!viewingAlphaPage);
                  setViewingAboutPage(false);
                  setViewingWhatItDoesPage(false);
                  setViewingDefinitions(false);
                  setViewingUsefulTools(false);
                  setViewingRabbitHoleV2(false);
                  setViewingStacks(false);
              setViewingBlindTunnel(false);
                  setViewingArRep(false);
                  setViewingEngineeringDetails(false);
                  setViewingEngineeringStudio(false);
                  setViewingMarketingPage(false);
                  setViewingMetadataGenerator(false);
                  setViewingDashboard(false);
                }}
                className={`flex items-center justify-center w-8 h-8 rounded-full border transition-all cursor-pointer flex-shrink-0 ${
                  viewingAlphaPage
                    ? "bg-[#1ed760]/20 text-[#1ed760] border-[#1ed760]/50 shadow-[0_0_15px_rgba(30,215,96,0.15)]"
                    : "bg-[#13161C] hover:bg-[#1E232E] text-blue-400 hover:text-blue-300 border-blue-500/20 hover:border-blue-500/40"
                }`}
                title="View Alpha Landing Page"
              >
                <WavesLadder className="w-4 h-4" />
              </button>

              <div 
                className="relative flex-shrink-0"
                onMouseEnter={() => setShowLibraryDropdown(true)}
                onMouseLeave={() => setShowLibraryDropdown(false)}
              >
                <button
                  onClick={() => setShowLibraryDropdown(!showLibraryDropdown)}
                  className={`flex items-center gap-1.5 text-[11px] font-mono py-1.5 px-3.5 rounded-full border transition-all cursor-pointer flex-shrink-0 ${
                    viewingAboutPage || viewingWhatItDoesPage || viewingDefinitions
                      ? "bg-blue-600/20 text-blue-400 border-blue-500/50 font-bold shadow-[0_0_15px_rgba(59,130,246,0.15)]"
                      : "bg-[#13161C] hover:bg-[#1E232E] text-blue-400 hover:text-blue-300 border-blue-500/20 hover:border-blue-500/40"
                  }`}
                >
                  <Info className="w-3.5 h-3.5 text-blue-400" />
                  <span className="font-['Inter'] text-[13px]">The Library</span>
                  <ChevronDown className={`w-3 h-3 text-blue-400/70 transition-transform duration-200 ${showLibraryDropdown ? "rotate-180" : ""}`} />
                </button>

                {showLibraryDropdown && (
                  <div className="absolute left-0 top-full pt-2 w-48 z-50">
                    <div className="bg-[#0d0f14] border border-blue-500/30 rounded-2xl shadow-[0_10px_35px_rgba(0,0,0,0.8)] p-2 flex flex-col gap-1 text-left">
                      <button
                        onClick={() => {
                          setViewingAboutPage(!viewingAboutPage);
                          setViewingWhatItDoesPage(false);
                          setViewingDefinitions(false);
                          setViewingUsefulTools(false);
                          setViewingRabbitHoleV2(false);
                          setViewingStacks(false);
              setViewingBlindTunnel(false);
                          setViewingArRep(false);
                          setViewingEngineeringDetails(false);
                          setShowLibraryDropdown(false);
                        }}
                        className={`flex items-center gap-2 text-[11px] font-mono w-full text-left p-2 rounded-xl transition-all cursor-pointer ${
                          viewingAboutPage 
                            ? "bg-blue-600/30 text-blue-300 border border-blue-500/30 font-bold"
                            : "hover:bg-blue-500/10 text-slate-300 hover:text-blue-300 border border-transparent"
                        }`}
                      >
                        <HelpCircle className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                        <span>What YSS is</span>
                      </button>

                      <button
                        onClick={() => {
                          setViewingWhatItDoesPage(!viewingWhatItDoesPage);
                          setViewingAboutPage(false);
                          setViewingDefinitions(false);
                          setViewingUsefulTools(false);
                          setViewingRabbitHoleV2(false);
                          setViewingStacks(false);
              setViewingBlindTunnel(false);
                          setViewingArRep(false);
                          setViewingEngineeringDetails(false);
                          setShowLibraryDropdown(false);
                        }}
                        className={`flex items-center gap-2 text-[11px] font-mono w-full text-left p-2 rounded-xl transition-all cursor-pointer ${
                          viewingWhatItDoesPage 
                            ? "bg-blue-600/30 text-blue-300 border border-blue-500/30 font-bold"
                            : "hover:bg-blue-500/10 text-slate-300 hover:text-blue-300 border border-transparent"
                        }`}
                      >
                        <Gauge className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />
                        <span>What YSS does</span>
                      </button>

                      <button
                        onClick={() => {
                          setSelectedDefinitionTerm(undefined);
                          setViewingDefinitions(!viewingDefinitions);
                          setViewingAboutPage(false);
                          setViewingWhatItDoesPage(false);
                          setViewingUsefulTools(false);
                          setViewingRabbitHoleV2(false);
                          setViewingStacks(false);
              setViewingBlindTunnel(false);
                          setViewingDashboard(false);
                          setViewingArRep(false);
                          setViewingEngineeringDetails(false);
                          setShowLibraryDropdown(false);
                        }}
                        className={`flex items-center gap-2 text-[11px] font-mono w-full text-left p-2 rounded-xl transition-all cursor-pointer ${
                          viewingDefinitions 
                            ? "bg-blue-600/30 text-blue-300 border border-blue-500/30 font-bold"
                            : "hover:bg-blue-500/10 text-slate-300 hover:text-blue-300 border border-transparent"
                        }`}
                      >
                        <BookOpen className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                        <span>Glossary</span>
                      </button>

                      <button
                        onClick={() => {
                          setViewingStacks(!viewingStacks);
                          setViewingAboutPage(false);
                          setViewingWhatItDoesPage(false);
                          setViewingDefinitions(false);
                          setViewingUsefulTools(false);
                          setViewingRabbitHoleV2(false);
                          setViewingDashboard(false);
                          setViewingArRep(false);
                          setViewingEngineeringDetails(false);
                          setShowLibraryDropdown(false);
                        }}
                        className={`flex items-center gap-2 text-[11px] font-mono w-full text-left p-2 rounded-xl transition-all cursor-pointer ${
                          viewingStacks 
                            ? "bg-blue-600/30 text-blue-300 border border-blue-500/30 font-bold"
                            : "hover:bg-blue-500/10 text-slate-300 hover:text-blue-300 border border-transparent"
                        }`}
                      >
                        <Library className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                        <span>the Stacks</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <button
                onClick={() => {
                  setViewingRabbitHoleV2(!viewingRabbitHoleV2);
                  setViewingUsefulTools(false);
                  setViewingAboutPage(false);
                  setViewingWhatItDoesPage(false);
                  setViewingDefinitions(false);
                  setViewingStacks(false);
              setViewingBlindTunnel(false);
                  setViewingArRep(false);
                  setViewingDashboard(false);
                  setViewingEngineeringDetails(false);
                }}
                title="Enter The Rabbit Hole"
                className={`${showMoreNav ? "flex" : "hidden md:flex"} items-center gap-1.5 text-[11px] font-mono py-1.5 px-3.5 rounded-full border transition-all flex-shrink-0 cursor-pointer ${
                  viewingRabbitHoleV2 
                    ? "bg-[#bd93f9] text-white border-[#bd93f9] shadow-[0_0_15px_rgba(189,147,249,0.3)] font-bold"
                    : "bg-[#13161C] hover:bg-[#1E232E] text-slate-300 hover:text-white border-white/5 hover:border-white/10"
                }`}
              >
                <PackageOpen className={`w-3.5 h-3.5 ${viewingRabbitHoleV2 ? "text-white" : "text-[#bd93f9]"}`} />
                <span className="font-['Inter'] text-[13px]">The Rabbit Hole</span>
              </button>

              <button
                onClick={() => {
                  setViewingArRep(!viewingArRep);
                  setViewingDashboard(false);
                  setViewingAboutPage(false);
                  setViewingWhatItDoesPage(false);
                  setViewingDefinitions(false);
                  setViewingUsefulTools(false);
                  setViewingRabbitHoleV2(false);
                  setViewingStacks(false);
              setViewingBlindTunnel(false);
                  setViewingEngineeringDetails(false);
                }}
                className={`${showMoreNav ? "flex" : "hidden lg:flex"} items-center gap-1.5 text-[11px] font-mono py-1.5 px-3.5 rounded-full border transition-all cursor-pointer flex-shrink-0 ${
                  viewingArRep 
                    ? "bg-blue-600 text-white border-blue-500 shadow-[0_0_15px_rgba(59,130,246,0.2)] font-bold"
                    : "bg-[#13161C] hover:bg-[#1E232E] text-blue-300 hover:text-white border-blue-500/15 hover:border-blue-500/30 font-semibold"
                }`}
              >
                <div className="w-3.5 h-3.5 flex-shrink-0">
                  {renderActiveAvatarSVG(selectedRepId, false)}
                </div>
                <span className="font-['Inter'] text-[13px]">Your A&amp;R AI Rep</span>
              </button>

              <button
                onClick={() => {
                  const targetState = !viewingDashboard;
                  setViewingDashboard(targetState);
                  setViewingAboutPage(false);
                  setViewingWhatItDoesPage(false);
                  setViewingDefinitions(false);
                  setViewingUsefulTools(false);
                  setViewingRabbitHoleV2(false);
                  setViewingStacks(false);
              setViewingBlindTunnel(false);
                  setViewingArRep(false);
                  setViewingEngineeringDetails(false);
                  if (targetState && selectedFile) {
                    setActiveUploadFile(selectedFile);
                  }
                }}
                className={`${showMoreNav ? "flex" : "hidden xl:flex"} items-center gap-1.5 text-[11px] font-mono py-1.5 px-3.5 rounded-full border transition-all cursor-pointer flex-shrink-0 ${
                  viewingDashboard 
                    ? "bg-amber-500 text-neutral-955 border-amber-400 font-extrabold shadow-[0_0_15px_rgba(245,158,11,0.2)]"
                    : "bg-[#13161C] hover:bg-[#1E232E] text-amber-400 hover:text-amber-300 border-amber-500/15 hover:border-amber-500/30 font-semibold"
                }`}
              >
                <DoorClosed className="w-3.5 h-3.5" />
                <span className="font-['Inter'] text-[13px] text-[#2563EB]">Artist Locker</span>
              </button>

              {/* Overflow Indicator Toggle */}
              <button
                onClick={() => setShowMoreNav(!showMoreNav)}
                className="xl:hidden flex items-center justify-center text-[11px] font-mono py-1.5 px-3 bg-[#13161C] hover:bg-[#1E232E] text-amber-400 hover:text-white border border-amber-500/15 hover:border-amber-500/30 rounded-full transition-all cursor-pointer font-bold flex-shrink-0"
                title={showMoreNav ? "Show Less" : "Show More"}
              >
                <span>{showMoreNav ? "<<" : ">>"}</span>
              </button>
            </div>
            {critiqueResult && (
              <div className="flex gap-2">
                {(viewingDefinitions || viewingAboutPage || viewingWhatItDoesPage || viewingDashboard || viewingArRep || viewingUsefulTools || viewingRabbitHoleV2 || viewingMetadataGenerator || viewingEngineeringDetails || viewingStacks) && (
                  <button
                    onClick={() => {
                      setViewingDefinitions(false);
                      setViewingAboutPage(false);
                      setViewingWhatItDoesPage(false);
                      setViewingDashboard(false);
                      setViewingArRep(false);
                      setViewingUsefulTools(false);
                      setViewingRabbitHoleV2(false);
                      setViewingMetadataGenerator(false);
                      setViewingEngineeringDetails(false);
                      setViewingStacks(false);
              setViewingBlindTunnel(false);
                    }}
                    className="px-3.5 py-1.5 bg-neutral-900 hover:bg-neutral-800 border border-white/10 text-slate-300 text-[10px] uppercase font-bold tracking-widest rounded-xl transition-all flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-3 h-3" />
                    <span>Back to Critique</span>
                  </button>
                )}
                <button
                  onClick={clearCritique}
                  className="px-3.5 py-1.5 bg-blue-600/10 hover:bg-blue-600/25 border border-blue-500/35 hover:border-blue-500/65 text-blue-400 font-mono text-[10px] uppercase font-bold tracking-widest rounded-xl transition-all flex items-center gap-1.5 cursor-pointer shadow-[0_0_15px_rgba(59,130,246,0.06)] hover:scale-102"
                >
                  <span>Analyze Another Song</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Container Layout */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-6 pt-[1px] pb-4 flex flex-col gap-8">
        
        {viewingArRep ? (
          <ArConsultPage
            critiqueContext={critiqueResult}
            onBack={() => setViewingArRep(false)}
            followerEnabled={followerEnabled}
            onToggleFollower={setFollowerEnabled}
            selectedRepId={selectedRepId}
            onSelectRep={setSelectedRepId}
            messages={arMessages}
            onSetMessages={setArMessages}
          />
        ) : viewingDashboard ? (
          <Dashboard
            knownCurrentUser={currentUser}
            onBack={() => setViewingDashboard(false)}
            onLoadCritique={(crit, tInfo, destination) => {
              // Clear any stale audio blob URL from a previous upload/analysis session -
              // older Locker reports don't have their original audio file persisted, so
              // the Reference Monitor should honestly show "no audio available" rather
              // than silently continuing to play whatever song was last actually uploaded.
              if (localFileBlobUrl && localFileBlobUrl.startsWith("blob:")) {
                URL.revokeObjectURL(localFileBlobUrl);
              }
              setLocalFileBlobUrl(null);
              // Also clear any stale "active upload" reference - without this, opening an
              // already-analyzed report leaves the last real upload sitting in state
              // indefinitely, which can cause it to be re-imported as a duplicate Locker
              // waitlist entry the next time the Dashboard is viewed.
              setActiveUploadFile(null);
              pendingViewOverride.current = destination ?? "summary";
              setCritiqueResult({ critique: applyGenreOverride(crit), trackInfo: tInfo });
              setViewingDashboard(false);
              window.scrollTo({ top: 0, behavior: 'auto' });
            }}
            activeUploadFile={activeUploadFile}
            activeUploadTitle={extractedTitle}
            activeUploadArtist={extractedArtist}
            activeUploadGenre={extractedGenre}
            activeUploadCoverArt={extractedCoverArt}
            onClearActiveUpload={() => {
              setActiveUploadFile(null);
              setViewingDashboard(true);
            }}
            onQueueForAudit={(track) => {
              setQueuedTrack(track);
              setCritiqueResult(null);
              setViewingDashboard(false);
            }}
            autoStartAuditTrack={autoStartTrack}
            overrideThreeXMode={threeXMode}
            onClearAutoStart={() => setAutoStartTrack(null)}
            onRegisterLocalTrackFile={(trackId, file) => setLocalTrackFiles(prev => ({ ...prev, [trackId]: file }))}
            internalBatchResults={internalBatchResults}
            internalBatchRunning={internalBatchRunning}
            onToggleInternalBatchResult={(id, selected) => {
              setInternalBatchResults((prev) => prev.map((result) =>
                result.id === id ? { ...result, selected } : result
              ));
            }}
            onDeleteAllInternalBatchResults={() => {
              if (internalBatchRunning) return;
              setInternalBatchResults([]);
              setInternalBatchMessage(null);
              setInternalBatchProgress({
                completed: 0,
                total: 0,
                current: "",
                percent: 0,
                stage: "Idle",
                elapsedSeconds: 0,
              });
            }}
            onLoadInternalBatchSummary={(crit, tInfo) => {
              if (localFileBlobUrl && localFileBlobUrl.startsWith("blob:")) {
                URL.revokeObjectURL(localFileBlobUrl);
              }
              setLocalFileBlobUrl(null);
              setActiveUploadFile(null);
              pendingViewOverride.current = "summary";
              // Batch validation must display the stored blind-analysis result exactly as
              // produced; do not apply any manual genre override from the normal UI.
              setCritiqueResult({ critique: crit, trackInfo: tInfo });
              setViewingDashboard(false);
              window.scrollTo({ top: 0, behavior: "auto" });
            }}
          />
        ) : viewingAboutPage ? (
          <WhatIsPage 
            onBack={() => setViewingAboutPage(false)}
          />
        ) : viewingWhatItDoesPage ? (
          <WhatItDoesPage 
            onBack={() => setViewingWhatItDoesPage(false)}
            onNavigateToRabbitHole={() => {
              setViewingWhatItDoesPage(false);
              setViewingRabbitHoleV2(true);
            }}
            onNavigateToEngineeringDetails={() => {
              setEngineeringDetailsSource("what-it-does");
              setViewingWhatItDoesPage(false);
              setViewingEngineeringDetails(true);
            }}
          />
        ) : viewingEngineeringDetails ? (
          <EngineeringDetailsPage 
            onBack={() => {
              setViewingEngineeringDetails(false);
              if (engineeringDetailsSource === "studio") {
                setViewingEngineeringStudio(true);
              } else {
                setViewingWhatItDoesPage(true);
              }
            }}
          />
        ) : viewingDefinitions ? (
          <DefinitionsPage 
            onBack={() => {
              setViewingDefinitions(false);
              setSelectedDefinitionTerm(undefined);
            }}
            initialSelectedTerm={selectedDefinitionTerm}
            onNavigateToRabbitHole={() => {
              setViewingDefinitions(false);
              setSelectedDefinitionTerm(undefined);
              setViewingRabbitHoleV2(true);
            }}
          />
        ) : viewingEngineeringStudio ? (
          <EngineeringStudioPage
            onBack={() => setViewingEngineeringStudio(false)}
            critique={critiqueResult ? critiqueResult.critique : null}
            trackInfo={critiqueResult ? critiqueResult.trackInfo : null}
            localFileBlobUrl={localFileBlobUrl}
            onMeasureCachedSpectrum={handleMeasureCachedSpectrum}
            onNavigateToEngineeringDetails={() => {
              setEngineeringDetailsSource("studio");
              setViewingEngineeringStudio(false);
              setViewingEngineeringDetails(true);
            }}
          />
        ) : viewingMarketingPage ? (
          <MarketingPage
            onBack={() => {
              setViewingMarketingPage(false);
              setViewingRabbitHoleV2(true);
            }}
            critique={critiqueResult?.critique ?? null}
            trackInfo={critiqueResult?.trackInfo ?? null}
          />
        ) : viewingRabbitHoleV2 ? (
          <RabbitHolePageV2
            onBack={() => setViewingRabbitHoleV2(false)}
            onNavigateToMarketing={() => {
              setViewingRabbitHoleV2(false);
              setViewingMarketingPage(true);
            }}
            onNavigateToStacks={() => {
              setViewingRabbitHoleV2(false);
              setViewingStacks(true);
            }}
            onNavigateToBlindTunnel={() => {
              setViewingRabbitHoleV2(false);
              setViewingBlindTunnel(true);
            }}
            onNavigateToSpotifyAnalyzer={() => {
              setViewingRabbitHoleV2(false);
              setViewingDashboard(false);
              setActiveSource("spotify");
            }}
            onNavigateToMetadataGenerator={() => {
              setViewingRabbitHoleV2(false);
              setViewingMetadataGenerator(true);
            }}
            trackInfo={critiqueResult ? critiqueResult.trackInfo : null}
          />
        ) : viewingMetadataGenerator ? (
          <MetaDataGenerator
            onBack={() => {
              setViewingMetadataGenerator(false);
              setViewingRabbitHoleV2(true);
            }}
            trackInfo={critiqueResult ? critiqueResult.trackInfo : null}
            critique={critiqueResult ? critiqueResult.critique : null}
            localFileBlobUrl={localFileBlobUrl}
            currentUser={currentUser}
          />
        ) : viewingUsefulTools ? (
          <UsefulToolsPage
            onBack={() => setViewingUsefulTools(false)}
            critique={critiqueResult ? critiqueResult.critique : null}
            trackInfo={critiqueResult ? critiqueResult.trackInfo : null}
            localFileBlobUrl={localFileBlobUrl}
            onNavigateToStacks={() => {
              setViewingUsefulTools(false);
              setViewingStacks(true);
            }}
          />
        ) : viewingBlindTunnel ? (
          <BlindTunnelPage
            onBack={() => {
              setViewingBlindTunnel(false);
              setViewingRabbitHoleV2(true);
            }}
          />
        ) : viewingStacks ? (
          <StacksPage 
            onBack={() => {
              setViewingStacks(false);
              setViewingBlindTunnel(false);
              setViewingRabbitHoleV2(true);
            }}
          />
        ) : critiqueResult ? (
          viewingFullAudit ? (
            // Active view: Display completed Studio Critique
            <div className="animate-fadeIn flex flex-col gap-5">
              <CritiqueDisplay
                critique={critiqueResult.critique}
                trackInfo={critiqueResult.trackInfo}
                onClear={clearCritique}
                localFileBlobUrl={localFileBlobUrl}
                onViewDefinition={handleViewDefinition}
                onNavigateToEngineeringStudio={() => {
                  setViewingEngineeringStudio(true);
                  setViewingUsefulTools(false);
                  setViewingDefinitions(false);
                  setViewingArRep(false);
                  setViewingDashboard(false);
                  setViewingAboutPage(false);
                  setViewingWhatItDoesPage(false);
                }}
                onOpenArConsult={() => {
                  setViewingArRep(true);
                  setViewingDashboard(false);
                  setViewingAboutPage(false);
                  setViewingWhatItDoesPage(false);
                  setViewingDefinitions(false);
                  setViewingEngineeringStudio(false);
                }}
                onNavigateToRabbitHole={() => {
                  setViewingRabbitHoleV2(true);
                  setViewingDefinitions(false);
                  setViewingArRep(false);
                  setViewingDashboard(false);
                  setViewingAboutPage(false);
                  setViewingWhatItDoesPage(false);
                  setViewingEngineeringStudio(false);
                }}
              />
            </div>
          ) : (
            <CritiqueSummary 
              critique={critiqueResult.critique} 
              trackInfo={critiqueResult.trackInfo} 
              onViewFullAudit={() => setViewingFullAudit(true)} 
              onClear={clearCritique}
            />
          )
        ) : (
          // Setup view: Inputs, loaders and sandbox items
          <div className="flex flex-col gap-8 animate-fadeIn">
            
            {/* Split Entry Desk */}
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
              
              {/* Left Column: Brief Explanation */}
              <div className="lg:col-span-2 flex flex-col justify-center h-[490px]">
                <span className="text-xs uppercase font-mono tracking-widest text-blue-500 font-semibold mb-3">
                  Decades of Studio Wisdom
                </span>
                <h1 className="text-3xl lg:text-4xl font-sans font-bold tracking-tight text-white mb-4 leading-tight text-left">
                  Your Music. <span className="text-[#ffffff]">Critically Audited.</span>
                </h1>
                <p className="text-slate-400 text-sm leading-relaxed mb-6">
                  Get commercial viability feedback and high-end mixing advice from a hybrid AI/Human coded and created A&R juggernaut analysis engine.  Upload your song and prepare to have your mind blown.
                </p>
                <div className="flex flex-col gap-1.5" id="benefit-points">
                  <div className="flex items-start gap-3">
                    <div className="w-6 h-6 bg-blue-500/10 border border-blue-500/15 text-blue-400 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5 shadow-[0_0_8px_rgba(59,130,246,0.1)]">
                      <Radar className="w-3.5 h-3.5 text-blue-400 animate-spin-strobe" style={{ animationDuration: "2.4s" }} />
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      <span className="font-semibold text-slate-200 block mb-0.5">Multi-Dimensional Analysis:</span>
                      High-level engineering & A&R critiques of your song across 7 core musical & technical dimensions to instantly evaluate its commercial viability.
                    </p>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="w-6 h-6 bg-blue-500/10 border border-blue-500/15 text-blue-400 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5 shadow-[0_0_8px_rgba(59,130,246,0.1)]">
                      <Radar className="w-3.5 h-3.5 text-blue-400 animate-spin-strobe" style={{ animationDuration: "3.6s" }} />
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      <span className="font-semibold text-slate-200 block mb-0.5">Algorithm Simulation:</span>
                      Navigate critical gatekeeping filters on major streaming services by predicting how their algorithms will index and route your track.
                    </p>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="w-6 h-6 bg-blue-500/10 border border-blue-500/15 text-blue-400 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5 shadow-[0_0_8px_rgba(59,130,246,0.1)]">
                      <Radar className="w-3.5 h-3.5 text-blue-400 animate-spin-strobe" style={{ animationDuration: "1.8s" }} />
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      <span className="font-semibold text-slate-200 block mb-0.5">DAW-Optimized Studio Analysis</span>
                      Nine diagnostic modules analyze a broad array of measurements that guide step-by-step, plugin setting specific mix correction blueprints.
                    </p>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="w-6 h-6 bg-blue-500/10 border border-blue-500/15 text-blue-400 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5 shadow-[0_0_8px_rgba(59,130,246,0.1)]">
                      <Radar className="w-3.5 h-3.5 text-blue-400 animate-spin-strobe" style={{ animationDuration: "4.5s" }} />
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      <span className="font-semibold text-slate-200 block mb-0.5">Genre Specific Assessment:</span>
                      High-level production analyses measure the similarities of your track to curated playlists to forecast target audience matching.
                    </p>
                  </div>
                </div>
              </div>

              {/* Right Columns: Active Input Box */}
              <div className="lg:col-span-3 bg-[#13161C] border border-white/5 rounded-3xl overflow-hidden shadow-2xl flex flex-col justify-between" id="entry-desk-card">
                
                {/* Source Selection Tabs */}
                <div className="flex border-b border-white/5 justify-stretch" id="source-tabs">
                  <button
                    onClick={() => {
                      clearInputStates();
                      setActiveSource("upload");
                    }}
                    disabled={loading}
                    className={`flex-1 py-4 text-xs font-semibold tracking-wider uppercase text-center flex items-center justify-center gap-2 border-b-2 transition-all ${
                      activeSource === "upload"
                        ? "border-blue-500 text-blue-400 bg-blue-500/5"
                        : "border-transparent text-slate-500 hover:text-slate-300 hover:bg-white/5"
                    } ${loading ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
                  >
                    <FileAudio className="w-4 h-4" />
                    <span>Upload Track File</span>
                  </button>

                  <button
                    onClick={() => {
                      setViewingDashboard(true);
                      setViewingAboutPage(false);
                      setViewingWhatItDoesPage(false);
                      setViewingDefinitions(false);
                      setCritiqueResult(null);
                    }}
                    disabled={loading}
                    className="flex-1 py-4 text-xs font-extrabold tracking-wider uppercase text-center flex items-center justify-center gap-1.5 border-b-2 border-transparent text-amber-400 hover:text-amber-300 hover:bg-white/5 cursor-pointer transition-all"
                  >
                    <DoorClosed className="w-3.5 h-3.5 text-amber-500" />
                    <span>ADD A TRACK FROM YOUR ACCOUNT</span>
                  </button>

                  <button
                    onClick={() => {
                      clearInputStates();
                      setActiveSource("spotify");
                    }}
                    disabled={loading}
                    className={`flex-1 py-4 text-xs font-semibold tracking-wider uppercase text-center flex items-center justify-center gap-2 border-b-2 transition-all ${
                      activeSource === "spotify"
                        ? "border-blue-500 text-blue-400 bg-blue-500/5"
                        : "border-transparent text-slate-500 hover:text-slate-300 hover:bg-white/5"
                    } ${loading ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
                  >
                    <Disc className="w-4 h-4" />
                    <span className="flex items-center gap-1">
                      <span>Paste Spotify link</span>
                      <a
                        href="#spotify-preview-limitations-explanation"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setViewingWhatItDoesPage(true);
                          setViewingAboutPage(false);
                          setViewingDefinitions(false);
                          setTimeout(() => {
                            const elem = document.getElementById("spotify-preview-limitations-explanation");
                            if (elem) {
                              elem.scrollIntoView({ behavior: "smooth", block: "center" });
                              elem.classList.add("ring-2", "ring-amber-500/50", "bg-amber-500/10");
                              setTimeout(() => {
                                elem.classList.remove("ring-2", "ring-amber-500/50", "bg-amber-500/10");
                              }, 2500);
                            }
                          }, 300);
                        }}
                        className="text-[10px] font-mono text-amber-500/80 hover:text-amber-400 hover:underline lowercase ml-0.5 pointer-events-auto"
                      >
                        *note
                      </a>
                    </span>
                  </button>
                </div>

                {/* Input Panel Box */}
                <div className="p-6 flex-1 min-h-[280px]">
                  {loading ? (
                    <div className="flex flex-col items-center justify-center h-full gap-4 text-center mt-8 animate-fadeIn" id="loader-state">
                      <div className="relative w-16 h-16 flex items-center justify-center">
                        <div className="absolute inset-0 w-16 h-16 border-4 border-blue-500/20 rounded-full animate-pulse" />
                        <div className="absolute inset-0 w-16 h-16 border-4 border-t-blue-500 rounded-full animate-[spin_1.5s_linear_infinite]" />
                        <Radar className="w-6 h-6 text-blue-400 animate-spin-strobe animate-pulse" style={{ animationDuration: "2.5s" }} />
                      </div>
                      <div className="max-w-[340px] w-full px-4">
                        <p className="font-semibold text-slate-200 text-sm">Analyzing Sonics...</p>
                        <p className="text-xs text-slate-500 mt-1 mb-4 h-8 flex items-center justify-center">{loadingStatus}</p>
                        
                        {/* Elegant Dynamic Progress Bar */}
                        <div className="w-full bg-slate-800/60 rounded-full h-2.5 p-0.5 border border-white/5 shadow-inner mb-2.5 overflow-hidden">
                          <div 
                            className="bg-gradient-to-r from-blue-500 via-indigo-500 to-purple-500 h-full rounded-full transition-all duration-300 ease-out shadow-[0_0_10px_rgba(99,102,241,0.5)]" 
                            style={{ width: `${loadingProgress}%` }}
                          />
                        </div>
                        <div className="flex justify-between items-center text-[10px] font-mono text-slate-400 font-semibold mb-3 px-1">
                          <span>A&amp;R PROCESS</span>
                          <span>{Math.round(loadingProgress)}%</span>
                        </div>
                        
                        {/* Notice Card */}
                        <div className="p-4 bg-blue-950/15 border border-blue-500/15 rounded-xl text-center flex flex-col gap-2 items-center justify-center">
                          <div className="flex flex-col gap-1.5">
                            <p className="text-[10px] text-blue-300 font-bold uppercase tracking-wider leading-tight text-center">
                              ANALYSIS TAKES FROM 3 TO 5 MINUTES
                            </p>
                            <p className="text-[10px] text-slate-400 font-semibold leading-normal font-sans text-center">
                              (Depends on Length and Complexity of Your Song.)
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : queuedTrack ? (
                    <div className="flex flex-col items-center justify-center p-6 border border-yellow-500/20 bg-yellow-950/[0.08] shadow-[0_0_40px_rgba(234,179,8,0.03)] rounded-2xl animate-fadeIn min-h-[240px] transition-all hover:border-yellow-500/30">
                      <div className="p-3 bg-yellow-500/10 border border-yellow-500/20 rounded-2xl text-yellow-400 mb-3 shadow-[0_0_15px_rgba(234,179,8,0.1)]">
                        <Disc className="w-8 h-8 text-yellow-500 animate-pulse" />
                      </div>
                      <h4 className="text-[10px] font-bold text-yellow-400 tracking-widest uppercase font-mono bg-yellow-500/10 border border-yellow-500/25 px-2.5 py-0.5 rounded-full select-none">Track Queued From Locker</h4>
                      <p className="text-xs text-white font-bold mt-3.5 max-w-md truncate tracking-tight">{queuedTrack.name}</p>
                      {queuedTrack.status === "analyzed" && (
                        <p className="text-[10px] text-yellow-200/90 mt-2 max-w-md text-center break-all">
                          Reanalysis selected · Track ID: {queuedTrack.id}. The saved report is retained unless a new analysis succeeds.
                        </p>
                      )}
                      {/* Genre Override Selection Controls */}
                      <div className="w-full max-w-[420px] mt-4 flex flex-col gap-3 p-4 bg-white/[0.02] border border-white/5 rounded-2xl">
                        <div className="flex items-center justify-between border-b border-white/5 pb-2">
                          <span className="text-[10px] font-mono font-bold tracking-widest text-[#BD93F9] uppercase flex items-center gap-1.5 label-genre-picker">
                            <Sparkles className="w-3.5 h-3.5 text-[#BD93F9]" />
                            <span>Select Genre Override</span>
                          </span>
                          <span className="text-[9px] font-mono text-slate-500 font-semibold uppercase">
                            {genreMode === "manual" ? "Override Active" : "Let YSS Finder Active"}
                          </span>
                        </div>

                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 relative w-full">
                          {/* 1. SELECT GENRE BUTTON */}
                          <div className="relative flex-1 min-w-[120px]">
                            <button
                              type="button"
                              onClick={() => {
                                setShowMainGenreDropdown(!showMainGenreDropdown);
                                setShowSubGenreDropdown(false);
                              }}
                              className={`w-full py-2 px-2.5 rounded-xl border text-[11px] font-semibold flex items-center justify-between gap-1 transition-all ${
                                genreMode === "manual" && selectedMainGenre
                                  ? "bg-blue-500/10 border-blue-500/35 text-blue-400 font-bold shadow-[0_0_12px_rgba(59,130,246,0.15)] bg-opacity-90"
                                  : "bg-[#0A0B0E] border-white/5 text-slate-300 hover:border-white/10"
                              }`}
                            >
                              <span className="truncate">
                                {genreMode === "manual" && selectedMainGenre ? selectedMainGenre : "Select Genre"}
                              </span>
                              <ChevronDown className="w-3.5 h-3.5 flex-shrink-0 opacity-60" />
                            </button>

                            {showMainGenreDropdown && (
                              <div className="absolute left-0 right-0 bottom-full mb-1.5 max-h-48 overflow-y-auto bg-[#0d0f14] border border-white/10 rounded-xl shadow-[0_-8px_30px_rgba(0,0,0,0.85)] z-50 p-1 flex flex-col gap-0.5">
                                {Object.keys(GENRE_MAP).map((genre) => {
                                  return (
                                    <button
                                      key={genre}
                                      type="button"
                                      onClick={() => {
                                        setSelectedMainGenre(genre);
                                        setSelectedSubGenre(null); // Reset subgenre when main changes
                                        setGenreMode("manual");
                                        setShowMainGenreDropdown(false);
                                      }}
                                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-[10px] text-slate-300 hover:bg-blue-500/10 hover:text-blue-400 cursor-pointer transition-all flex items-center justify-between"
                                    >
                                      <span>{genre}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          {/* 2. SELECT SUB GENRE BUTTON */}
                          <div className="relative flex-1 min-w-[125px]">
                            <button
                              type="button"
                              disabled={genreMode !== "manual" || !selectedMainGenre}
                              onClick={() => {
                                setShowSubGenreDropdown(!showSubGenreDropdown);
                                setShowMainGenreDropdown(false);
                              }}
                              className={`w-full py-2 px-2.5 rounded-xl border text-[11px] font-semibold flex items-center justify-between gap-1 transition-all ${
                                genreMode === "manual" && selectedSubGenre
                                  ? "bg-teal-500/10 border-teal-500/35 text-teal-400 font-bold shadow-[0_0_12px_rgba(45,212,191,0.15)] bg-opacity-90"
                                  : "bg-[#0A0B0E] border-white/5 text-slate-300 hover:border-white/10"
                              } disabled:opacity-30 disabled:cursor-not-allowed`}
                            >
                              <span className="truncate">
                                {genreMode === "manual" && selectedSubGenre ? selectedSubGenre : "Select Sub Genre"}
                              </span>
                              <ChevronDown className="w-3.5 h-3.5 flex-shrink-0 opacity-60" />
                            </button>

                            {showSubGenreDropdown && selectedMainGenre && (
                              <div className="absolute left-0 right-0 bottom-full mb-1.5 max-h-48 overflow-y-auto bg-[#0d0f14] border border-white/10 rounded-xl shadow-[0_-8px_30px_rgba(0,0,0,0.85)] z-50 p-1 flex flex-col gap-0.5">
                                {(GENRE_MAP[selectedMainGenre] || []).map((subGenre) => (
                                  <button
                                    key={subGenre}
                                    type="button"
                                    onClick={() => {
                                      setSelectedSubGenre(subGenre);
                                      setShowSubGenreDropdown(false);
                                    }}
                                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-[10px] text-slate-300 hover:bg-teal-500/10 hover:text-teal-400 cursor-pointer transition-all"
                                  >
                                    {subGenre}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          {/* 3. LET YSS FIND MY GENRE BUTTON */}
                          <button
                            type="button"
                            onClick={() => {
                              setGenreMode("auto");
                              setSelectedMainGenre(null);
                              setSelectedSubGenre(null);
                              setShowMainGenreDropdown(false);
                              setShowSubGenreDropdown(false);
                            }}
                            className={`flex-1 py-2 px-2.5 rounded-xl border text-[11px] font-semibold transition-all ${
                              genreMode === "auto"
                                ? "bg-amber-500/15 border-amber-500/35 text-amber-400 font-bold shadow-[0_0_12px_rgba(245,158,11,0.12)] bg-opacity-90"
                                : "bg-[#0A0B0E] border-white/5 text-slate-400 hover:border-white/10"
                            }`}
                          >
                            Let YSS Find my Genre
                          </button>
                        </div>
                      </div>
                      <button
                        onClick={() => setQueuedTrack(null)}
                        className="px-3.5 py-1.5 bg-yellow-500/10 hover:bg-yellow-500/20 text-yellow-400 hover:text-yellow-300 rounded-xl border border-yellow-500/20 text-[10px] font-semibold font-mono mt-4.5 transition-all cursor-pointer uppercase tracking-wider"
                      >
                        Cancel Selection
                      </button>
                    </div>
                  ) : activeSource === "upload" ? (
                    <div className="flex flex-col gap-4">
                      <UploadSection
                        onFileSelect={handleFileSelect}
                        disabled={loading || internalBatchRunning}
                        selectedFile={selectedFile}
                      />
                      
                      {selectedFile && technicalAuthorityV2 && !a2PilotEnabled && (
                        <label className="text-xs text-slate-300 flex flex-col gap-2">Auralis technical reference (independent of detected artistic genre)
                          <select className="bg-[#12141A] border border-white/10 rounded-xl p-2" value={directTechnicalReference} disabled={loading} onChange={e=>setDirectTechnicalReference(e.target.value)}>
                            <option value="AUTO">Automatic — detected family</option><option value="ROCK">Rock — approved reference family</option><option value="COUNTRY">Country — approved reference family</option>
                          </select>
                          <span>Selection sets the reference family used for measured Spectral Match, Dynamic Variety and Transient Punch when eligible; it does not change detected artistic genre. Unsupported automatic families remain unscored.</span>
                        </label>
                      )}
                      {selectedFile && (
                        <div className="bg-[#0A0B0E] rounded-2xl p-4 border border-blue-500/10 flex flex-col gap-4 text-left mt-2 animate-fadeIn">
                          <span className="text-[10px] uppercase font-mono font-bold tracking-widest text-[#3B82F6]/90 flex items-center gap-1.5 border-b border-white/5 pb-2">
                            <Music className="w-3.5 h-3.5 text-blue-400" />
                            <span>Verify Track Metadata Tags</span>
                          </span>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="flex flex-col gap-1">
                              <label className="text-[9px] text-slate-400 font-mono uppercase font-semibold">Track Title</label>
                              <input
                                type="text"
                                value={extractedTitle || ""}
                                placeholder={selectedFile.name.replace(/\.[^/.]+$/, "")}
                                onChange={(e) => {setExtractedTitle(e.target.value);setTitleSource("USER");}}
                                className="bg-[#12141A] border border-white/5 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-blue-500/40 font-medium"
                              />
                              {titleSource==="FILENAME"&&<span className="text-[10px] text-slate-400">Filename only — edit the title to confirm it for title assessment.</span>}
                            </div>

                            <div className="flex flex-col gap-1">
                              <label className="text-[9px] text-slate-400 font-mono uppercase font-semibold">Artist Name</label>
                              <input
                                type="text"
                                value={extractedArtist || ""}
                                placeholder="Unreleased Demo Sketch"
                                onChange={(e) => setExtractedArtist(e.target.value)}
                                className="bg-[#12141A] border border-white/5 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-blue-500/40 font-medium"
                              />
                            </div>
                          </div>

                          <div className="flex flex-col gap-1 border-t border-white/5 pt-3">
                            <label className="text-[9px] text-slate-400 font-mono uppercase font-semibold">Primary Genre</label>
                            <input
                              type="text"
                              value={extractedGenre || ""}
                              placeholder="e.g. Modern Rock, Synth-Pop, Cinematic Folk"
                              onChange={(e) => setExtractedGenre(e.target.value)}
                              className="bg-[#12141A] border border-white/5 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-blue-500/40 font-medium"
                            />
                            <p className="text-[9px] text-slate-500 mt-1">This genre specifies the absolute style constraint for our high-precision A&R critique engine.</p>
                          </div>

                          {extractedCoverArt ? (
                            <div className="flex items-center gap-2.5 bg-[#12141A] p-2.5 rounded-xl border border-emerald-500/10">
                              <img 
                                src={extractedCoverArt} 
                                alt="Cover Art" 
                                className="w-10 h-10 object-cover rounded-lg border border-white/10 shadow-md" 
                                referrerPolicy="no-referrer"
                              />
                              <span className="text-[10px] font-mono text-emerald-400 font-semibold">✓ Custom cover art detected in tags</span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2.5 bg-[#12141A] p-2.5 rounded-xl border border-white/5">
                              <div className="w-10 h-10 bg-slate-800 rounded-lg flex items-center justify-center text-slate-500 text-xs font-bold border border-white/5 font-mono">
                                N/A
                              </div>
                              <span className="text-[10px] font-mono text-slate-500">No embedded artwork found; standard record icon assigned</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <SpotifySection
                      spotifyUrl={spotifyUrl}
                      setSpotifyUrl={setSpotifyUrl}
                      disabled={loading}
                      onSelectUrl={handleSpotifySubmit}
                    />
                  )}
                </div>

                {/* Submit Panel footer */}
                {!loading && (
                  <div className="p-6 bg-[#0A0B0E]/60 border-t border-white/5 flex flex-col gap-4">
                    {/* General Errors Box */}
                    {errorHeader && (
                      <div className="flex items-start gap-3 p-3.5 bg-red-950/30 border border-red-500/20 rounded-xl" id="api-error-alert">
                        <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
                        <div>
                          <h4 className="text-xs font-semibold text-red-400">{errorHeader}</h4>
                          <p className="text-[11px] text-slate-400 mt-1 leading-normal">{errorDetails}</p>
                        </div>
                      </div>
                    )}

<button
                      onClick={handleStartReview}
                      disabled={
                        loading ||
                        internalBatchRunning ||
                        (!queuedTrack && (
                          (activeSource === "upload" && !selectedFile) ||
                          (activeSource === "spotify" && !spotifyUrl)
                        ))
                      }
                      id="analysis-submit-btn"
                      className="w-full bg-blue-600 hover:bg-blue-500 text-white font-display font-semibold py-3.5 px-4 rounded-xl shadow-lg hover:shadow-xl transition-all duration-300 disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-center gap-2 transform active:scale-[0.98] cursor-pointer"
                    >
                      <Radar className="w-4 h-4 text-white animate-spin-strobe" style={{ animationDuration: '2.5s' }} />
                      <span>Start A&amp;R Audit</span>
                    </button>
                  </div>
                )}

                {/* Read This Before You Analyze Your First Song Button */}
                <div className="flex justify-center p-6 border-t border-white/5 bg-[#0A0B0E]/30" id="read-before-analyze-container">
                  <button
                    onClick={() => {
                      setViewingAboutPage(true);
                      setViewingDashboard(false);
                      setViewingWhatItDoesPage(false);
                      setViewingDefinitions(false);
                      setViewingUsefulTools(false);
                      setViewingArRep(false);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="flex items-center justify-center transition-all cursor-pointer rounded bg-[#262626] hover:bg-[#404040] text-white font-bold"
                    style={{
                      height: '30px',
                      width: '700px',
                      maxWidth: '100%',
                      fontFamily: 'Inter, sans-serif',
                      fontSize: '14pt'
                    }}
                    id="read-before-analyze-btn"
                  >
                    READ THIS BEFORE YOU ANALYZE YOUR FIRST SONG
                  </button>
                </div>
              </div>
            </div>

            {INTERNAL_BATCH_ENABLED && (
              <div className="mt-4 bg-[#101217] border border-amber-500/15 rounded-2xl p-4" id="internal-batch-uploader">
                <input
                  ref={internalBatchInputRef}
                  type="file"
                  multiple
                  accept="audio/*,.mp3,.wav,.flac,.aac,.m4a"
                  className="hidden"
                  onChange={(e) => handleInternalBatchFiles(e.target.files)}
                />

                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex-1 text-left">
                    <div className="flex items-center gap-2">
                      <span className="text-[9px] uppercase font-mono font-extrabold tracking-widest text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full">
                        Internal QA
                      </span>
                      <span className="text-xs font-bold text-slate-200">Batch Analyzer</span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1">
                      Temporary sequential test runner. Batch songs are never added to the real Locker.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => internalBatchInputRef.current?.click()}
                      disabled={loading || internalBatchRunning}
                      className="px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-neutral-950 text-[10px] uppercase font-extrabold tracking-widest rounded-xl transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
                    >
                      <PackageOpen className="w-3.5 h-3.5" />
                      <span>Internal Use Batch Upload</span>
                    </button>
                    {internalBatchRunning && (
                      <button
                        type="button"
                        onClick={stopInternalBatch}
                        className="px-3 py-2.5 bg-red-500/10 hover:bg-red-500/20 text-red-300 text-[10px] uppercase font-bold rounded-xl border border-red-500/20 cursor-pointer"
                      >
                        Stop Batch
                      </button>
                    )}
                  </div>
                </div>

                {(internalBatchRunning || internalBatchMessage) && (
                  <div className="mt-3 bg-[#0A0B0E] border border-white/5 rounded-xl px-3 py-3 text-[10px] font-mono text-slate-400">
                    {internalBatchRunning ? (() => {
                      const total = Math.max(1, internalBatchProgress.total);
                      const overallPercent = Math.min(
                        100,
                        Math.round(
                          ((internalBatchProgress.completed + (internalBatchProgress.percent / 100)) / total) * 100
                        )
                      );
                      const mins = Math.floor(internalBatchProgress.elapsedSeconds / 60);
                      const secs = internalBatchProgress.elapsedSeconds % 60;
                      const elapsedLabel = `${mins}:${String(secs).padStart(2, "0")}`;

                      return (
                        <div className="flex flex-col gap-2">
                          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                            <span>
                              {internalBatchProgress.completed} / {internalBatchProgress.total} completed
                              {internalBatchProgress.current ? ` • ${internalBatchProgress.current}` : ""}
                            </span>
                            <span className="text-amber-400 font-bold">
                              SONG {internalBatchProgress.percent}% • BATCH {overallPercent}%
                            </span>
                          </div>

                          <div className="w-full h-2 bg-neutral-900 rounded-full overflow-hidden border border-white/5">
                            <div
                              className="h-full bg-amber-500 transition-[width] duration-500"
                              style={{ width: `${internalBatchProgress.percent}%` }}
                            />
                          </div>

                          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-slate-500">
                            <span>Stage: {internalBatchProgress.stage}</span>
                            <span>Elapsed: {elapsedLabel}</span>
                          </div>

                          {internalBatchProgress.stage.includes("waiting for server") && (
                            <div className="text-[9px] text-slate-600">
                              Server progress is estimated between responses. If no response arrives within 8:00, this song will be marked failed and the batch will continue automatically.
                            </div>
                          )}
                        </div>
                      );
                    })() : internalBatchMessage}
                  </div>
                )}
              </div>
            )}

            {/* Sandbox selection widgets */}
            <div className="mt-4">
              <SamplesSection
                onSelectSample={handleSelectSample}
                disabled={loading || internalBatchRunning}
                selectedId={selectedSampleId}
              />
            </div>
            
          </div>
        )}
      </main>

      <footer className="border-t border-white/5 bg-[#0a0b0e] py-8 text-center text-xs text-slate-500 mt-auto">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <p>© 2026 Independent Songwriter Critique. Built for producers and engineers.</p>
          <p className="flex items-center gap-1.5 font-mono">
            <span>Server status:</span>
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span className="text-slate-400">Online</span>
          </p>
        </div>
      </footer>

      {/* Floating A&R Follower Widget */}
      {followerEnabled && !viewingArRep && (
        <div className="fixed bottom-6 right-6 z-[9999] flex flex-col items-end gap-3 font-sans">
          {/* Mini Speech Bubble */}
          <div className="bg-[#0B0D13] border border-blue-500/25 px-3 py-2 rounded-xl shadow-[0_0_15px_rgba(59,130,246,0.12)] text-left max-w-xs animate-fadeIn text-[11px] text-slate-300 relative">
            <div className="font-bold text-blue-400 mb-0.5">{REPRESENTATIVES.find(r => r.id === selectedRepId)?.name || "Advisor"}</div>
            <p className="line-clamp-2">"Got strategies for this section. Click me to consult!"</p>
            <div className="absolute bottom-[-6px] right-[24px] border-x-[6px] border-x-transparent border-t-[6px] border-t-[#0B0D13] pointer-events-none" />
          </div>

          {/* Floating Avatar button */}
          <button
            onClick={() => {
              setShowMiniChatDrawer(!showMiniChatDrawer);
            }}
            className="w-14 h-14 rounded-full p-0.5 bg-[#0e1117] border-2 border-blue-500 hover:border-blue-400 shadow-[0_0_20px_#2563eb40] transition-all duration-300 transform hover:scale-105 active:scale-95 cursor-pointer flex items-center justify-center relative group animate-bounce"
            style={{ animationDuration: "3s" }}
            title={`Consult ${REPRESENTATIVES.find(r => r.id === selectedRepId)?.name || "Representative"}`}
          >
            <div className="w-full h-full">
              {renderActiveAvatarSVG(selectedRepId, true)}
            </div>
            <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-blue-500 border border-white/20 font-sans"></span>
            </span>
          </button>
        </div>
      )}

      {/* Slideout Micro Chat Drawer */}
      {followerEnabled && showMiniChatDrawer && !viewingArRep && (
        <div className="fixed inset-0 z-[100000] bg-black/45 flex justify-end" onClick={() => setShowMiniChatDrawer(false)}>
          <div 
            className="w-full max-w-sm bg-[#090A0E] border-l border-blue-500/20 h-full shadow-2xl flex flex-col text-left transition-all animate-slideInRight"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="p-4 bg-black border-b border-white/5 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8">
                  {renderActiveAvatarSVG(selectedRepId, true)}
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white tracking-tight">Active: {REPRESENTATIVES.find(r => r.id === selectedRepId)?.name}</h4>
                  <span className="text-[9px] font-mono text-blue-400 uppercase tracking-widest">{REPRESENTATIVES.find(r => r.id === selectedRepId)?.tagline}</span>
                </div>
              </div>
              <button 
                onClick={() => setShowMiniChatDrawer(false)}
                className="p-1 px-2.5 bg-neutral-900 border border-white/5 text-slate-400 hover:text-white text-xs font-mono rounded cursor-pointer transition"
              >
                Close
              </button>
            </div>

            {/* Quick Context Strip */}
            <div className="bg-[#12151D] px-4 py-2.5 border-b border-white/5 flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Context: {critiqueResult ? "Song Details Loaded" : "General Consultation"}</span>
              <button
                onClick={() => {
                  setViewingArRep(true);
                  setViewingDashboard(false);
                  setViewingAboutPage(false);
                  setViewingWhatItDoesPage(false);
                  setViewingDefinitions(false);
                  setShowMiniChatDrawer(false);
                }}
                className="text-blue-400 hover:text-blue-300 font-bold transition font-mono uppercase text-[9.5px]"
              >
                Go to Full Suite →
              </button>
            </div>

            {/* Message window */}
            <div className="flex-1 p-4 overflow-y-auto flex flex-col gap-3 font-sans text-xs bg-gradient-to-b from-[#07080a] to-[#040507]">
              {arMessages.map((msg, idx) => {
                const isUser = msg.role === "user";
                const isSystem = msg.role === "system";

                if (isSystem) {
                  return (
                    <div key={idx} className="flex justify-center text-[10px] my-0.5">
                      <span className="px-2.5 py-1 bg-red-950/20 border border-red-500/15 text-red-400 rounded-lg">{msg.text}</span>
                    </div>
                  );
                }

                return (
                  <div key={idx} className={`flex gap-2 max-w-[90%] ${isUser ? "self-end flex-row-reverse" : "self-start"}`}>
                    <div className="w-6 h-6 flex-shrink-0">
                      {isUser ? (
                        <div className="w-5 h-5 bg-slate-800 border border-slate-700 text-slate-300 rounded flex items-center justify-center text-[10px]">
                          <User className="w-3 h-3" strokeWidth={2.5} />
                        </div>
                      ) : (
                        <div className="w-6 h-6">
                          {renderActiveAvatarSVG(selectedRepId, false)}
                        </div>
                      )}
                    </div>
                    <div>
                      <div className={`p-2.5 rounded-xl border leading-relaxed text-[11.5px] ${
                        isUser 
                          ? "bg-slate-900 border-slate-800 text-slate-200" 
                          : "bg-black border-white/5 text-slate-300"
                      }`}>
                        {msg.text}
                      </div>
                    </div>
                  </div>
                );
              })}
              {isMiniConsulting && (
                <div className="flex gap-2 self-start animate-pulse">
                  <div className="w-6 h-6 flex-shrink-0 animate-spin">
                    <Radar className="w-4 h-4 text-blue-500" />
                  </div>
                  <span className="text-slate-500 italic text-[11px]">Drafting strategic reply...</span>
                </div>
              )}
            </div>

            {/* Quick Suggestions */}
            <div className="p-2.5 bg-black border-t border-white/5 flex gap-1.5 overflow-x-auto whitespace-nowrap min-h-[44px]">
              {[
                { label: "Checklist Guide", query: "Can you detail my first DAW action checklist item and how to correct it?" },
                { label: "Contrast?", query: "Why are my composition and vocal scores contrasting?" },
                { label: "My Score", query: "Explain why my overall score is not higher based on our rating taxonomy." }
              ].map((sug, sIdx) => {
                return (
                  <button
                    key={sIdx}
                    onClick={() => {
                      setMiniChatInput(sug.query);
                    }}
                    className="cursor-pointer bg-neutral-900 border border-white/5 px-2.5 py-1 rounded text-[10px] text-slate-300 hover:text-white shrink-0 scrollbar-none"
                  >
                    {sug.label}
                  </button>
                )
              })}
            </div>

            {/* Drawer Input form */}
            <form 
              onSubmit={async (e) => {
                e.preventDefault();
                if (!miniChatInput.trim() || isMiniConsulting) return;
                const userMsgText = miniChatInput;
                setMiniChatInput("");
                const updatedMessages = [
                  ...arMessages,
                  { role: "user" as const, text: userMsgText, senderName: "Artist" }
                ];
                setArMessages(updatedMessages);
                setIsMiniConsulting(true);

                try {
                  const historyPayload = updatedMessages.slice(0, -1).map(msg => ({
                    role: msg.role === "user" ? "user" : "model",
                    text: msg.text
                  }));
                  const res = await fetch("/api/ar-consult", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      message: userMsgText,
                      history: historyPayload,
                      selectedRepId: selectedRepId,
                      critiqueContext: critiqueResult?.critique || null,
                      trackInfo: critiqueResult?.trackInfo || null
                    })
                  });
                  if (!res.ok) throw new Error("Rep offline");
                  const data = await res.json();
                  setArMessages(prev => [
                    ...prev,
                    { role: "model" as const, text: data.reply, senderName: REPRESENTATIVES.find(r => r.id === selectedRepId)?.name }
                  ]);
                } catch (err) {
                  setArMessages(prev => [
                    ...prev,
                    { role: "system" as const, text: "⚠️ Mini-connection disrupted." }
                  ]);
                } finally {
                  setIsMiniConsulting(false);
                }
              }} 
              className="p-3.5 bg-black border-t border-white/5 flex gap-2"
            >
              <input
                type="text"
                value={miniChatInput}
                onChange={(e) => setMiniChatInput(e.target.value)}
                placeholder="Ask your advisor..."
                className="flex-1 bg-neutral-900 border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500 placeholder-slate-500"
              />
              <button 
                type="submit"
                disabled={!miniChatInput.trim() || isMiniConsulting}
                className="p-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg cursor-pointer flex-shrink-0 disabled:opacity-40"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
