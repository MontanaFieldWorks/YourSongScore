export interface VibeCritique {
  genre: string;
  subgenre: string;
  aesthetic: string;
  commercialViability: string;
}

export interface FrequencyBalance {
  lowEnd: string;
  midrange: string;
  highEnd: string;
}

export interface MixQualityCritique {
  score: number;
  stereoField: string;
  frequencyBalance: FrequencyBalance;
  dominanceIssues: string;
}

export interface PerformanceCritique {
  vocalScore: number;
  vocalsCritique: string;
  vocalApplicable?: boolean;
  instrumentalScore: number;
  instrumentationCritique: string;
}

export interface ArrangementCritique {
  flowScore: number;
  transitionsAndArc: string;
}

export interface OverallScores {
  overallProduction: number;
  commercialReadiness: number;
}

export interface ActionItem {
  title: string;
  recommendation: string;
  technicalGuide: string;
}

export interface LyricalImpactCritique {
  score: number;
  meaningClarity: string;
  feedback: string;
  applicable?: boolean;
}

export interface MusicTheoryCritique {
  score: number;
  chordStructures: string;
  feedback: string;
}

export interface TitleSearchabilityCritique {
  score: number;
  applicable?: boolean;
  uniquenessLevel: string;
  feedback: string;
}

export interface LiveAudioMetrics {
  calculatedLufs?: number;
  calculatedTruePeak: number;
  calculatedLra?: number;
  // Legacy estimate availability; missing readings never acquire synthetic numbers.
  legacyLufsAvailable?: boolean;
  legacyLraAvailable?: boolean;
  calculatedRmsDbfs?: number;
  calculatedCrestFactorDb?: number;
  calculatedFinishSubPct?: number;
  calculatedFinishMidPct?: number;
  calculatedFinishAirPct?: number;
  calculatedStereoCorrelation: number;
  calculatedBpm: number;
  calculatedKey: string;
  calculatedBassEnergy: number;
  calculatedMidEnergy: number;
  calculatedHighEnergy: number;
  calculatedWaveformPoints: number[];
  calculatedWaveformPointsHD: number[];
  timeResolvedChromagram?: number[][];
  timeResolvedSpectrogram?: number[][];
  onsetRhythmTimeline?: number[];
  calculatedDuration?: number;
  calculatedKeyConfidence?: number;
  calculatedModeConfidence?: number;
  calculatedBpmConfidence?: number;
  calculatedEndOfFadeIn?: number;
  calculatedStartOfFadeOut?: number;
  calculatedTimeSignature?: number;
  calculatedTimeSignatureConfidence?: number;
  calculatedSubBassBandEnergy?: number;
  calculatedBassBandEnergy?: number;
  calculatedLowMidsBandEnergy?: number;
  calculatedCoreMidsBandEnergy?: number;
  calculatedPresenceBandEnergy?: number;
  calculatedAirBandEnergy?: number;
  calculatedSubBassCorrelation?: number;
  calculatedSubBassCrestFactor?: number;
  calculatedBassCrestFactor?: number;
  calculatedMudFlatness?: number;
  calculatedMudFlux?: number;
  calculatedMidrangeFlatness?: number;
  calculatedMidrangeFlux?: number;
  detectedChordProgression?: { root: number; quality: "major" | "minor" | "power" | "sus4"; startFrame: number; endFrame: number; bassPitchClass: number }[];
  detectedChordProgressionNamed?: { root: number; quality: "major" | "minor" | "power" | "sus4"; startFrame: number; endFrame: number; name: string; startTimeSec: number; endTimeSec: number; bassPitchClass: number }[];
  detectedMelodyContour?: { voiced: boolean; frequencyHz?: number; midiNote?: number; timeSec: number }[];
  detectedMelodyNotes?: {
    notes: { midiNote: number; startTimeSec: number; endTimeSec: number }[];
    totalSteps: number;
    totalLeaps: number;
    totalRepeats: number;
    stepToLeapRatio: number;
  };
  calculatedSibilanceSpikeCount?: number;
  calculatedSibilanceSeverityScore?: number;
  calculatedTimbralConsistencyScore?: number;
  calculatedGridCohesionScore?: number;
  calculatedInstrumentalWarmthScore?: number;
  calculatedTransientPunchScore?: number;
  calculatedMelodicStagingScore?: number;
  calculatedVocalDynamicsScore?: number | null;
  calculatedDynamicModulationScore?: number | null;
  calculatedDynamicRangeDb?: number | null;
  calculatedDynamicHighPercentileDb?: number | null;
  calculatedDynamicLowPercentileDb?: number | null;
  calculatedClimaxTrajectoryScore?: number | null;
  calculatedClimaxPositionRatio?: number | null;
  calculatedClimaxBuildDb?: number | null;
  calculatedEnergyEnvelope?: { timeSec: number; db: number }[] | null;
  calculatedSectionBoundaries?: number[] | null;
}

/** Display-only SonicLens power-density measurements saved with a successful report.
 * No original mastering EQ settings, genre reference, defect decision, score or
 * trusted source-pair lineage can be inferred from this single-master spectrum.
 */
export interface SonicLensSavedMasterEqProfile {
  schemaVersion: "soniclens-saved-master-eq-v1";
  status: "AVAILABLE";
  scoringImpact: "NONE";
  sourceIdentity: "LOCALLY_DECODED_PCM_AT_ANALYSIS";
  sampleRateHz: number;
  channels: number;
  inputSamplesPerChannel: number;
  fftSize: 8192;
  hopSize: 4096;
  eligibleFrames: number;
  sampledFrames: number;
  frameSelection: "EVENLY_SPACED_MAX_192";
  binResolutionHz: number;
  window: "PERIODIC_HANN";
  normalization: "ONE_SIDED_PARSEVAL_WINDOW_POWER";
  units: "dBFS_PER_HZ";
  bands: {loHz:number;hiHz:number;centerHz:number;bins:number;dbfsPerHz:number|null}[];
}

export interface CritiqueData {
  calibrationAudit?: import("./lib/scoringCalibration").CalibrationAudit;
  productionScoringVersion?: string;
  vibe: VibeCritique;
  mixQuality: MixQualityCritique;
  performance: PerformanceCritique;
  arrangement: ArrangementCritique;
  scores: OverallScores;
  actionItems: ActionItem[];
  lyricalImpact?: LyricalImpactCritique;
  musicTheory?: MusicTheoryCritique;
  titleSearchability?: TitleSearchabilityCritique;
  spotifyOverrides?: {
    danceability?: number;
    acousticness?: number;
    valence?: number;
    liveness?: number;
  };
  streamingAlignment?: {
    echoNestScorecard?: {
      moodValence?: number;
      danceability?: number;
      energyIntensity?: number;
      speechiness?: number;
    };
  };
  liveMetrics?: LiveAudioMetrics;
  /** Score-inert compact local-PCM spectral profile, captured once and saved with the critique. */
  auralisMasterEqProfile?: SonicLensSavedMasterEqProfile;
  auralisNarrativeMeasurements?: import("./lib/mudPreventionDiagnostic").AuralisNarrativeMeasurements;
  measuredScoringCandidate?: import("./lib/measuredScoring").MeasuredCandidate;
  measuredScores?: import("./lib/measuredScoring").MeasuredScoringReport;
  technicalReferenceSelection?: import("./lib/measuredScoring").TechnicalReferenceSelection;
  technicalReferenceAssessment?: import("./lib/measuredScoring").TechnicalReferenceAssessment;
  technicalAuthorityFindings?: import("./lib/measuredScoring").TechnicalAuthorityFindings;
  auralisHybridInputVersion?: "hybrid-v1";
  userValence?: number;
  userEnergy?: number;
  subMetricsCall1?: any;
  subMetricsCall2?: any;
  subMetricsCall3?: any;
  productionFinishEvidence?: {
    source?: string;
    version?: string;
    crestFactorDb?: number;
    integratedLufs?: number;
    subPct?: number;
    midPct?: number;
    airPct?: number;
    flags: string[];
    flagCount: number;
    spectralFlagCount: number;
    ceiling: number | null;
    dynamicRangeDb?: number;
    lra?: number;
    dynamicFinishPenalty?: number;
    peakToLoudnessRatio?: number;
    brickwallFinishPenalty?: number;
    technicalFinishPenalty?: number;
    transientPunchCap?: number;
    creativeProductionScore?: number;
    summary: string;
  };
  mixBalanceEvidence?: {
    mudFlux?: number;
    midrangeFlatness?: number;
    bassEnergy?: number;
    lowMidEnergy?: number;
    coreMidEnergy?: number;
    airEnergy?: number;
    relativeAirPct?: number;
    signals: string[];
    mudCap: number | null;
    midrangeCap: number | null;
    spectralCap: number | null;
    summary: string;
  };
  chordKeyAnalysis?: { keySignature: string; chordsUsed: { chord: string; romanNumeral: string }[] };
  chordKeyAnalysisFailed?: boolean;
  subMetricsCall1Failed?: boolean;
  subMetricsCall2Failed?: boolean;
  subMetricsCall3Failed?: boolean;
  genrePipelineDiagnostics?: {
    rawEvidence: {
      hasVocals: boolean;
      leadVocalRole: string;
      percussionLanguage: string;
      rhythmicFoundation: string;
      dominantInstrumentation: string;
      guitarBehavior: string;
      orchestralClassicalBehavior: string;
      electronicCompositionalBehavior: string;
      rootsFolkBehavior: string;
      formCharacter: string;
      textureCharacter: string;
      renderingVsComposition: string;
      observations: string[];
    };
    evidence: {
      hasVocals: boolean;
      leadVocalRole: string;
      percussionLanguage: string;
      rhythmicFoundation: string;
      dominantInstrumentation: string;
      guitarBehavior: string;
      orchestralClassicalBehavior: string;
      electronicCompositionalBehavior: string;
      rootsFolkBehavior: string;
      formCharacter: string;
      textureCharacter: string;
      renderingVsComposition: string;
      observations: string[];
    };
    evidenceAudit: {
      auditNotes: string[];
      evidenceReliability: number;
    };
    familyRanking: {
      primaryGenre: string;
      runnerUpGenre: string;
      primaryEvidence: number;
      runnerUpEvidence: number;
      rationale?: string;
    };
    arbitration?: {
      winnerGenre: string;
      winnerScore: number;
      loserScore: number;
      decisiveEvidence: string[];
    } | null;
    subgenre: {
      selected: string;
      runnerUp?: string;
      selectedEvidence: number;
      runnerUpEvidence?: number;
      rationale?: string;
    };
    finalGenre: string;
    finalSubgenre: string;
  };
}

export interface TrackInfo {
  name: string;
  artist: string;
  coverArt?: string;
  hasAudio?: boolean;
  statusMessage?: string;
  id?: string;
}

export interface CritiqueResponse {
  critique: CritiqueData;
  trackInfo?: TrackInfo;
}

export interface InternalBatchResult {
  id: string;
  fileName: string;
  status: "queued" | "running" | "complete" | "failed";
  selected: boolean;
  critique?: CritiqueData;
  trackInfo?: TrackInfo & { hasAudio: boolean };
  error?: string;
}

export interface SampleSong {
  id: string;
  title: string;
  artist: string;
  type: "demo" | "finished" | "vocal";
  audioUrl: string;
  description: string;
  key?: string;
  bpm?: number;
}

export const SAMPLE_SONGS: SampleSong[] = [
  {
    id: "bedroom-demo",
    title: "Dreaming in Daylight",
    artist: "The Backyard Project",
    type: "demo",
    audioUrl: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
    description: "A cozy, raw indie-pop mix in progress with active acoustic strumming and double-tracked backing keys.",
    key: "G Major",
    bpm: 115
  },
  {
    id: "live-session",
    title: "Midnight Waves",
    artist: "Tidal Sync",
    type: "vocal",
    audioUrl: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3",
    description: "A fast-paced synthwave instrumental demo. Great for checking low-end compression recommendations and pacing.",
    key: "A minor",
    bpm: 120
  },
  {
    id: "retro-funk",
    title: "Static Horizon",
    artist: "Retrograde",
    type: "finished",
    audioUrl: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-4.mp3",
    description: "A fully developed, upbeat indie-rock arrangement. Excellent for testing commercial readiness and stream limiting levels.",
    key: "D minor",
    bpm: 128
  }
];

export interface UserProfile {
  uid: string;
  email: string;
  displayName?: string;
  createdAt?: string;
}

export interface StoredTrack {
  id: string;
  userId: string;
  name: string;
  format: "WAV" | "MP3" | "FLAC" | "AAC" | string;
  size: number; // in MB
  status: "pending_analysis" | "analyzed";
  createdAt: string;
  convertedMp3Url?: string;
  critique?: CritiqueData;
  coverArt?: string;
  metaTitle?: string;
  titleSource?: "USER"|"EMBEDDED"|"PLATFORM"|"FILENAME"|"UNKNOWN";
  metaArtist?: string;
  metaGenre?: string;
  // Historical lockers stored seven category scores; current analyses store
  // five headline measurements plus overall/mix. Keep both shapes honest
  // without inventing missing historical or current fields.
  metrics?: (
    | {
        overall: number;
        mix: number;
        performance: number;
        engagement: number;
        lyric: number;
        theory: number;
        seo: number;
      }
    | {
        overall: number | null;
        mix: number | null;
        streamingReadiness: number | null;
        sonicSoundprint: number | null;
        compositionalDepth: number | null;
        echoNestAvgMatch: number | null;
        loudnessComplianceScore: number;
      }
  );
}

