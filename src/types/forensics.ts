/**
 * Shared TypeScript types for VisionAI — Multimodal AI Deepfake Detector & Chat.
 */

export type MediaModality = 'image' | 'video' | 'audio' | 'text';

export type ArtifactSeverity = 'low' | 'medium' | 'high';

export type VerdictBandLabel =
  | 'Likely Human'
  | 'Inconclusive / Mixed'
  | 'Likely AI-Generated';

export type IntentCategory =
  | 'Harmless Creative Art'
  | 'Satire / Meme'
  | 'Commercial Marketing'
  | 'Academic / Informational'
  | 'Potential Misinformation / Impersonation'
  | 'Unclear / Benign';

export type TrustRiskLevel =
  | 'Low Trust Risk'
  | 'Moderate Caution'
  | 'High Misinformation Risk';

export type WorkspaceTab = 'analyze' | 'samples' | 'history' | 'viva';

export interface TechnicalArtifact {
  category: string;
  observation: string;
  severity: ArtifactSeverity;
}

export type HotspotBox = [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalized 0-1000

export interface AnomalyHotspot {
  id: string;
  label: string;
  explanation: string;
  severity: ArtifactSeverity;
  box: HotspotBox;
}

export interface SafeToShareVerdict {
  badge: 'Likely Authentic' | 'Edited / Mixed Signals' | 'Likely AI Synthetic';
  tone: 'emerald' | 'amber' | 'crimson';
  headline: string;
  advice: string;
}

export interface IntentAnalysis {
  primaryIntent: string;
  intentCategory: IntentCategory;
  riskLevel: TrustRiskLevel;
  rationale: string;
}

export interface TextHeuristics {
  wordCount: number;
  sentenceCount: number;
  avgSentenceLength: number;
  sentenceLengthStdDev: number;
  lexicalDiversity: number;
  repeatedBigramRatio: number;
}

export interface PixelForensicMetrics {
  sampleWidth: number;
  sampleHeight: number;
  laplacianVariance: number;
  smoothnessRatio: number;
  rgbChannelCorrelation: number;
  patchVarianceSpread: number;
  localSyntheticSignal: number;
}

export interface ElaMetrics {
  meanError: number;
  maxError: number;
  highAnomalyRatio: number;
}

export interface FrequencyForensicMetrics {
  highFreqRollOffRatio: number;
  periodicPeakScore: number;
  radialSlope: number;
  fftSyntheticSignal: number;
}

export interface NoiseprintMetrics {
  noiseUniformity: number;
  chromaticNoiseSpread: number;
  noiseSyntheticSignal: number;
}

export interface CompressionCeilingMetrics {
  blockinessRatio: number;
  effectiveQualityScore: number;
  evidenceGrade: 'High Fidelity' | 'Moderate Compression' | 'Heavily Recompressed';
  ceilingNote: string;
}

export interface LocalNeuralPrediction {
  aiScore: number;
  predictedLabel: string;
  confidence: number;
  modelId: string;
  runtimeMs: number;
  tileCount?: number;
  peakTileScore?: number;
}

export interface SmartCropPatch {
  label: string;
  dataUrl: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MetadataInspectionResult {
  hasExif: boolean;
  hasXmpOrTextChunks: boolean;
  hasC2pa: boolean;
  cameraMake?: string;
  cameraModel?: string;
  software?: string;
  capturedAt?: string;
  lensModel?: string;
  isoSpeed?: number;
  fNumber?: number;
  focalLengthMm?: number;
  exposureTimeSec?: number;
  hasGps: boolean;
  dqtTableCount?: number;
  dqtAverageStep?: number;
  dqtFingerprint?: string;
  exifPlausibilityStatus?: 'plausible' | 'suspicious' | 'stripped';
  exifPlausibilityNote?: string;
  c2paIssuer?: string;
  c2paTool?: string;
  c2paSummary?: string;
  aiGeneratorSignatures: string[];
  highlights: string[];
}

export interface AudioForensicMetrics {
  sampleRate: number;
  durationSeconds: number;
  waveformPeaks: number[];
  spectrogramColumns: number[][];
  estimatedCutoffHz: number;
  spectralFlatness: number;
  silenceRatio: number;
}

export interface VideoKeyframe {
  timestampSeconds: number;
  dataUrl: string;
}

export interface MotionResidualFrame {
  timestampRange: string;
  dataUrl: string;
  meanDiff: number;
}

export interface VideoForensicMetrics {
  burstFrameCount: number;
  meanTemporalDiff: number;
  temporalJitterIndex: number;
  rppgPulseStrength: number;
  rppgDominantBpm: number;
  audioSyncCorrelationHint: string;
}

export interface LocalEvidenceTelemetry {
  fileName: string;
  mimeType: string;
  modality: MediaModality;
  fileSizeBytes: number;
  sha256?: string;
  sha256Prefix?: string;
  dimensions?: { width: number; height: number };
  durationSeconds?: number;
  textHeuristics?: TextHeuristics;
  pixelMetrics?: PixelForensicMetrics;
  elaMetrics?: ElaMetrics;
  frequencyMetrics?: FrequencyForensicMetrics;
  noiseprintMetrics?: NoiseprintMetrics;
  compressionCeiling?: CompressionCeilingMetrics;
  localNeural?: LocalNeuralPrediction;
  metadata?: MetadataInspectionResult;
  audioMetrics?: AudioForensicMetrics;
  videoKeyframeCount?: number;
  videoMetrics?: VideoForensicMetrics;
}

export interface EnsembleLayerBreakdown {
  localSignalScore: number | null;
  localNeuralScore?: number | null;
  primaryExaminerScore: number;
  adversarialCrossCheckScore: number;
  ensembleAgreement: 'Strong Agreement' | 'Moderate Consensus' | 'Split Signals';
}

export interface ForensicAnalysisResult {
  aiProbability: number;
  confidenceLevel: 'High' | 'Moderate' | 'Low';
  verdictLabel: VerdictBandLabel;
  verdictSummary: string;
  tldrSummary?: string;
  safeToShare?: SafeToShareVerdict;
  hotspots?: AnomalyHotspot[];
  followUpSuggestions?: string[];
  instructionResponse?: string;
  debateSummary?: string;
  compressionWarning?: string;
  technicalArtifacts: TechnicalArtifact[];
  metadataAndProvenanceClues: string[];
  intentAnalysis: IntentAnalysis;
  recommendedVerificationSteps: string[];
  layers: EnsembleLayerBreakdown;
  modelUsed: string;
  analyzedAt: string;
  cacheHit?: boolean;
}

export interface ForensicReport {
  reportId: string;
  projectTitle: string;
  instructionsUsed?: string;
  archived?: boolean;
  userFeedback?: 'accurate' | 'actually_real' | 'actually_ai';
  evidence: LocalEvidenceTelemetry;
  analysis: ForensicAnalysisResult;
  disclaimer: string;
}

export interface ImageComparisonResult {
  winnerLabel: string;
  comparisonSummary: string;
  imageAScore: number;
  imageBScore: number;
  imageALabel: string;
  imageBLabel: string;
  keyDifferences: string[];
  recommendation: string;
  modelUsed: string;
  analyzedAt: string;
}

export interface SampleEvidenceItem {
  id: string;
  label: string;
  modality: MediaModality;
  description: string;
  fileName: string;
  mimeType: string;
  assetUrl?: string;
  textContent?: string;
}

export interface ConversationTurn {
  id: string;
  role: 'user' | 'assistant';
  timestamp: string;
  instructions?: string;
  evidencePreview?: {
    fileName: string;
    modality: MediaModality;
    previewUrl?: string;
    elaPreviewUrl?: string;
    noiseprintPreviewUrl?: string;
    fftPreviewUrl?: string;
    smartCrops?: SmartCropPatch[];
    videoKeyframes?: VideoKeyframe[];
    motionResiduals?: MotionResidualFrame[];
    audioMetrics?: AudioForensicMetrics;
    textSnippet?: string;
    fileSizeBytes: number;
  };
  comparePreviews?: Array<{
    fileName: string;
    previewUrl?: string;
    elaPreviewUrl?: string;
    fileSizeBytes: number;
    metadata?: MetadataInspectionResult;
  }>;
  report?: ForensicReport;
  reportVisuals?: {
    previewUrl?: string;
    elaPreviewUrl?: string;
    noiseprintPreviewUrl?: string;
    fftPreviewUrl?: string;
    smartCrops?: SmartCropPatch[];
    videoKeyframes?: VideoKeyframe[];
    motionResiduals?: MotionResidualFrame[];
    audioMetrics?: AudioForensicMetrics;
  };
  comparison?: ImageComparisonResult;
  chatText?: string;
  isStreaming?: boolean;
  canRunDeepfakeScan?: boolean;
  modelUsed?: string;
  error?: string;
}
