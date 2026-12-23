import type {
  AnomalyHotspot,
  ArtifactSeverity,
  EnsembleLayerBreakdown,
  ForensicAnalysisResult,
  ForensicReport,
  HotspotBox,
  ImageComparisonResult,
  IntentCategory,
  MediaModality,
  SafeToShareVerdict,
  TextHeuristics,
  TrustRiskLevel,
  VerdictBandLabel,
} from '../types/forensics';

export const MAX_UPLOAD_BYTES = 18 * 1024 * 1024;

export const PROBABILISTIC_DISCLAIMER =
  'Forensic Disclaimer: AI detection is probabilistic, not deterministic proof. VisionAI combines local neural + signal telemetry with multi-pass analysis as an assistive tool.';

export function classifyMediaType(
  mimeType: string,
  fileName: string
): MediaModality | null {
  const mime = (mimeType || '').toLowerCase().trim();
  const ext = fileName.toLowerCase().split('.').pop() || '';

  if (
    mime === 'image/jpeg' ||
    mime === 'image/png' ||
    mime === 'image/webp' ||
    ['jpg', 'jpeg', 'png', 'webp'].includes(ext)
  ) {
    return 'image';
  }

  if (
    mime === 'video/mp4' ||
    mime === 'video/webm' ||
    ['mp4', 'webm'].includes(ext)
  ) {
    return 'video';
  }

  if (
    mime === 'audio/mpeg' ||
    mime === 'audio/mp3' ||
    mime === 'audio/wav' ||
    mime === 'audio/x-wav' ||
    mime === 'audio/wave' ||
    ['mp3', 'wav'].includes(ext)
  ) {
    return 'audio';
  }

  if (
    mime === 'text/plain' ||
    mime === 'application/pdf' ||
    ['txt', 'pdf'].includes(ext)
  ) {
    return 'text';
  }

  return null;
}

export function resolveCanonicalMimeType(
  mimeType: string,
  fileName: string
): string {
  const cleanMime = (mimeType || '').toLowerCase().trim();
  if (cleanMime) {
    if (cleanMime === 'audio/mp3') return 'audio/mpeg';
    if (cleanMime === 'audio/x-wav' || cleanMime === 'audio/wave') {
      return 'audio/wav';
    }
    return cleanMime;
  }

  const ext = fileName.toLowerCase().split('.').pop() || '';
  const map: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    txt: 'text/plain',
    pdf: 'application/pdf',
  };
  return map[ext] || 'application/octet-stream';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function computeTextHeuristics(text: string): TextHeuristics {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      wordCount: 0,
      sentenceCount: 0,
      avgSentenceLength: 0,
      sentenceLengthStdDev: 0,
      lexicalDiversity: 0,
      repeatedBigramRatio: 0,
    };
  }

  const words = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const rawSentences = trimmed
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const sentenceWordCounts =
    rawSentences.length > 0
      ? rawSentences.map((s) => s.split(/\s+/).filter(Boolean).length)
      : [words.length];

  const sentenceCount = sentenceWordCounts.length;
  const wordCount = words.length;
  const avgSentenceLength =
    sentenceCount > 0 ? Number((wordCount / sentenceCount).toFixed(1)) : 0;

  const mean =
    sentenceWordCounts.reduce((sum, len) => sum + len, 0) /
    Math.max(1, sentenceCount);
  const variance =
    sentenceWordCounts.reduce((sum, len) => sum + (len - mean) ** 2, 0) /
    Math.max(1, sentenceCount);
  const sentenceLengthStdDev = Number(Math.sqrt(variance).toFixed(1));

  const uniqueWords = new Set(words);
  const lexicalDiversity =
    wordCount > 0 ? Number((uniqueWords.size / wordCount).toFixed(3)) : 0;

  let repeatedBigramRatio = 0;
  if (words.length >= 2) {
    const bigramCounts = new Map<string, number>();
    const totalBigrams = words.length - 1;
    for (let i = 0; i < totalBigrams; i++) {
      const bigram = `${words[i]} ${words[i + 1]}`;
      bigramCounts.set(bigram, (bigramCounts.get(bigram) || 0) + 1);
    }
    let repeatedCount = 0;
    for (const count of bigramCounts.values()) {
      if (count > 1) repeatedCount += count - 1;
    }
    repeatedBigramRatio = Number((repeatedCount / totalBigrams).toFixed(3));
  }

  return {
    wordCount,
    sentenceCount,
    avgSentenceLength,
    sentenceLengthStdDev,
    lexicalDiversity,
    repeatedBigramRatio,
  };
}

export function deriveVerdictBand(aiProbability: number): {
  label: VerdictBandLabel;
  tone: 'emerald' | 'amber' | 'crimson';
  summaryHint: string;
} {
  const clamped = Math.max(0, Math.min(100, Math.round(aiProbability)));

  if (clamped < 35) {
    return {
      label: 'Likely Human',
      tone: 'emerald',
      summaryHint: 'Strong organic or human-authored signal',
    };
  }

  if (clamped < 65) {
    return {
      label: 'Inconclusive / Mixed',
      tone: 'amber',
      summaryHint: 'Mixed indicators or heavy post-processing detected',
    };
  }

  return {
    label: 'Likely AI-Generated',
    tone: 'crimson',
    summaryHint: 'Substantial synthetic generation indicators observed',
  };
}

export function deriveSafeToShareVerdict(
  aiProbability: number,
  riskLevel: TrustRiskLevel,
  hasC2pa?: boolean
): SafeToShareVerdict {
  const score = Math.max(0, Math.min(100, Math.round(aiProbability)));

  if (score >= 65) {
    return {
      badge: 'Likely AI Synthetic',
      tone: 'crimson',
      headline:
        riskLevel === 'High Misinformation Risk'
          ? 'Do not share as real news or factual evidence'
          : 'Label clearly as AI-generated if sharing',
      advice:
        riskLevel === 'High Misinformation Risk'
          ? 'Strong synthetic indicators combined with high impersonation or misinformation risk. Verify from trusted primary outlets before reposting.'
          : 'Multiple visual/signal clues point toward AI generation. Adding context or an AI disclosure prevents misleading viewers.',
    };
  }

  if (score >= 35 || riskLevel === 'Moderate Caution') {
    return {
      badge: 'Edited / Mixed Signals',
      tone: 'amber',
      headline: 'Check context before reposting',
      advice: hasC2pa
        ? 'Content Credentials metadata is present alongside mixed edits or heavy recompression. Confirm the source before treating it as unedited.'
        : 'Mixed pixel signals or post-processing detected. Reverse-search the image or inspect the original source file before sharing as proof.',
    };
  }

  return {
    badge: 'Likely Authentic',
    tone: 'emerald',
    headline: 'Consistent with natural camera or human creation',
    advice:
      'Physical noise, frequency, and visual checks align with real capture. Still double-check date and caption context for viral posts.',
  };
}

/**
 * Fuses the forensic layers into a calibrated probability score:
 * - Incorporates local DSP signal + optional local ONNX neural ViT score
 * - Weighs Layer 2 (Examiner) + Layer 3 (Defense/Adversarial Auditor)
 */
export function fuseEnsembleScores(
  localSignalScore: number | null,
  primaryExaminerScore: number,
  adversarialCrossCheckScore: number,
  localNeuralScore: number | null = null
): { fusedScore: number; layers: EnsembleLayerBreakdown } {
  const p1 = Math.max(0, Math.min(100, Math.round(primaryExaminerScore)));
  const p2 = Math.max(0, Math.min(100, Math.round(adversarialCrossCheckScore)));
  const l1 =
    localSignalScore !== null && Number.isFinite(localSignalScore)
      ? Math.max(0, Math.min(100, Math.round(localSignalScore)))
      : null;
  const lNeural =
    localNeuralScore !== null && Number.isFinite(localNeuralScore)
      ? Math.max(0, Math.min(100, Math.round(localNeuralScore)))
      : null;

  const combinedLocal =
    l1 !== null && lNeural !== null
      ? l1 * 0.35 + lNeural * 0.65
      : lNeural !== null
      ? lNeural
      : l1;

  const delta = Math.abs(p1 - p2);
  const decisiveConsensus =
    delta <= 16 && ((p1 >= 75 && p2 >= 75) || (p1 <= 25 && p2 <= 25));

  const decisiveLocalWeight = lNeural !== null ? 0.14 : 0.08;
  const decisivePrimaryWeight = lNeural !== null ? 0.51 : 0.57;

  const fusedRaw =
    combinedLocal !== null
      ? decisiveConsensus
        ? combinedLocal * decisiveLocalWeight +
          p1 * decisivePrimaryWeight +
          p2 * 0.35
        : combinedLocal * (lNeural !== null ? 0.22 : 0.15) +
          p1 * (lNeural !== null ? 0.48 : 0.55) +
          p2 * 0.3
      : p1 * 0.62 + p2 * 0.38;

  const ensembleAgreement: EnsembleLayerBreakdown['ensembleAgreement'] =
    delta <= 14
      ? 'Strong Agreement'
      : delta <= 28
      ? 'Moderate Consensus'
      : 'Split Signals';

  return {
    fusedScore: Math.max(0, Math.min(100, Math.round(fusedRaw))),
    layers: {
      localSignalScore: l1,
      localNeuralScore: lNeural,
      primaryExaminerScore: p1,
      adversarialCrossCheckScore: p2,
      ensembleAgreement,
    },
  };
}

export type SupportedLanguageCode = 'en' | 'hi' | 'ta' | 'es';

export const SUPPORTED_LANGUAGES: ReadonlyArray<{
  code: SupportedLanguageCode;
  label: string;
  promptName: string;
}> = [
  { code: 'en', label: 'English', promptName: 'English' },
  { code: 'hi', label: 'हिन्दी', promptName: 'Hindi' },
  { code: 'ta', label: 'தமிழ்', promptName: 'Tamil' },
  { code: 'es', label: 'Español', promptName: 'Spanish' },
];

export function normalizeResponseLanguage(input: unknown): SupportedLanguageCode {
  const raw = String(input || '').trim().toLowerCase();
  if (raw === 'hi' || raw === 'ta' || raw === 'es') return raw;
  return 'en';
}

export function isValidSha256Hex(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

/**
 * Deterministic accuracy boost based on verifiable cryptographic/metadata provenance.
 * - Explicit AI generator signatures (Midjourney, SynthID, Imagen, DALL-E, Firefly, ComfyUI)
 *   or C2PA AI-trained declarations raise the floor without falsely flagging normal camera edits.
 * - Heavy recompression alone never triggers an artificial boost.
 */
export function calibrateProvenanceBoost(
  baseScore: number,
  provenance?: {
    aiGeneratorSignatures?: string[];
    c2paTool?: string;
    hasC2pa?: boolean;
  }
): { score: number; appliedNote?: string } {
  const clamped = Math.max(0, Math.min(100, Math.round(baseScore)));
  if (!provenance) return { score: clamped };

  const sigs = Array.isArray(provenance.aiGeneratorSignatures)
    ? provenance.aiGeneratorSignatures.filter(Boolean)
    : [];
  const toolLower = String(provenance.c2paTool || '').toLowerCase();
  const c2paAiTool =
    Boolean(provenance.hasC2pa) &&
    /(firefly|imagen|synthid|dall-e|midjourney|stable diffusion|sora|veo|runway|flux|ideogram|trainedalgorithmicmedia|ai)/i.test(
      toolLower
    );

  if (sigs.length > 0) {
    const floor = Math.max(clamped, 86);
    const boosted = Math.min(98, Math.max(floor, clamped + 8));
    return {
      score: boosted,
      appliedNote: `Verified AI generator signature detected (${sigs.slice(0, 2).join(', ')}).`,
    };
  }

  if (c2paAiTool) {
    const floor = Math.max(clamped, 80);
    const boosted = Math.min(96, Math.max(floor, clamped + 6));
    return {
      score: boosted,
      appliedNote: `Content Credentials (C2PA) reference an AI generation tool (${provenance.c2paTool}).`,
    };
  }

  return { score: clamped };
}

const VALID_SEVERITIES = new Set<ArtifactSeverity>(['low', 'medium', 'high']);

const VALID_INTENT_CATEGORIES = new Set<IntentCategory>([
  'Harmless Creative Art',
  'Satire / Meme',
  'Commercial Marketing',
  'Academic / Informational',
  'Potential Misinformation / Impersonation',
  'Unclear / Benign',
]);

const VALID_RISK_LEVELS = new Set<TrustRiskLevel>([
  'Low Trust Risk',
  'Moderate Caution',
  'High Misinformation Risk',
]);

export function validateGeminiAnalysisResponse(
  rawPrimary: unknown,
  options?: {
    adversarialRaw?: unknown;
    localSignalScore?: number | null;
    localNeuralScore?: number | null;
    debateSummary?: string;
    compressionWarning?: string;
    modelUsed?: string;
    provenance?: {
      aiGeneratorSignatures?: string[];
      c2paTool?: string;
      hasC2pa?: boolean;
    };
  }
): ForensicAnalysisResult {
  if (!rawPrimary || typeof rawPrimary !== 'object') {
    throw new Error('Forensic engine returned an empty or malformed response.');
  }

  const data = rawPrimary as Record<string, unknown>;
  const rawProb = Number(data.aiProbability);
  if (!Number.isFinite(rawProb)) {
    throw new Error('Forensic engine response is missing a valid aiProbability score.');
  }

  const primaryScore = Math.max(0, Math.min(100, Math.round(rawProb)));

  let adversarialScore = primaryScore;
  let adversarialNote = '';
  const adv = options?.adversarialRaw;
  if (adv && typeof adv === 'object') {
    const advObj = adv as Record<string, unknown>;
    const advNum = Number(advObj.adversarialAiProbability);
    if (Number.isFinite(advNum)) {
      adversarialScore = Math.max(0, Math.min(100, Math.round(advNum)));
    }
    if (typeof advObj.crossCheckSummary === 'string' && advObj.crossCheckSummary.trim()) {
      adversarialNote = advObj.crossCheckSummary.trim();
    }
  }

  const { fusedScore: rawFusedScore, layers } = fuseEnsembleScores(
    options?.localSignalScore ?? null,
    primaryScore,
    adversarialScore,
    options?.localNeuralScore ?? null
  );
  const calibrated = calibrateProvenanceBoost(rawFusedScore, options?.provenance);
  const fusedScore = calibrated.score;

  const band = deriveVerdictBand(fusedScore);

  const confidenceRaw = String(data.confidenceLevel || 'Moderate');
  let confidenceLevel: 'High' | 'Moderate' | 'Low' =
    layers.ensembleAgreement === 'Split Signals' && confidenceRaw === 'High'
      ? 'Moderate'
      : confidenceRaw === 'High' || confidenceRaw === 'Low'
      ? confidenceRaw
      : 'Moderate';

  if (options?.compressionWarning && confidenceLevel === 'High' && layers.ensembleAgreement !== 'Strong Agreement') {
    confidenceLevel = 'Moderate';
  }

  const baseSummary =
    typeof data.verdictSummary === 'string' && data.verdictSummary.trim()
      ? data.verdictSummary.trim()
      : band.summaryHint;

  const verdictSummary = adversarialNote
    ? `${baseSummary} Cross-check: ${adversarialNote}`
    : baseSummary;

  const instructionResponse =
    typeof data.instructionResponse === 'string' && data.instructionResponse.trim()
      ? data.instructionResponse.trim()
      : undefined;

  const rawArtifacts = Array.isArray(data.technicalArtifacts)
    ? data.technicalArtifacts
    : [];
  const technicalArtifacts = rawArtifacts
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const sev = String(item.severity || 'medium').toLowerCase() as ArtifactSeverity;
      return {
        category: String(item.category || 'Signal Observation').trim(),
        observation: String(item.observation || '').trim(),
        severity: VALID_SEVERITIES.has(sev) ? sev : 'medium',
      };
    })
    .filter((item) => item.observation.length > 0);

  const metadataAndProvenanceClues = Array.isArray(data.metadataAndProvenanceClues)
    ? data.metadataAndProvenanceClues
        .map((clue) => String(clue || '').trim())
        .filter(Boolean)
    : [];
  if (calibrated.appliedNote && !metadataAndProvenanceClues.includes(calibrated.appliedNote)) {
    metadataAndProvenanceClues.unshift(calibrated.appliedNote);
  }

  const rawIntent =
    data.intentAnalysis && typeof data.intentAnalysis === 'object'
      ? (data.intentAnalysis as Record<string, unknown>)
      : {};

  const intentCategoryCandidate = String(
    rawIntent.intentCategory || 'Unclear / Benign'
  ) as IntentCategory;
  const riskLevelCandidate = String(
    rawIntent.riskLevel || 'Moderate Caution'
  ) as TrustRiskLevel;

  const intentAnalysis = {
    primaryIntent:
      typeof rawIntent.primaryIntent === 'string' && rawIntent.primaryIntent.trim()
        ? rawIntent.primaryIntent.trim()
        : 'Contextual review required',
    intentCategory: VALID_INTENT_CATEGORIES.has(intentCategoryCandidate)
      ? intentCategoryCandidate
      : 'Unclear / Benign',
    riskLevel: VALID_RISK_LEVELS.has(riskLevelCandidate)
      ? riskLevelCandidate
      : 'Moderate Caution',
    rationale:
      typeof rawIntent.rationale === 'string' && rawIntent.rationale.trim()
        ? rawIntent.rationale.trim()
        : 'No additional contextual provenance rationale provided.',
  };

  const recommendedVerificationSteps = Array.isArray(data.recommendedVerificationSteps)
    ? data.recommendedVerificationSteps
        .map((step) => String(step || '').trim())
        .filter(Boolean)
    : [];

  const tldrSummary =
    typeof data.tldrSummary === 'string' && data.tldrSummary.trim()
      ? data.tldrSummary.trim()
      : baseSummary;

  const rawHotspots = Array.isArray(data.hotspots) ? data.hotspots : [];
  const hotspots: AnomalyHotspot[] = rawHotspots
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const boxArr = Array.isArray(item.box) ? item.box.map(Number) : [];
      if (boxArr.length !== 4 || boxArr.some((n) => !Number.isFinite(n))) {
        return null;
      }
      const ymin = Math.max(0, Math.min(980, Math.round(boxArr[0])));
      const xmin = Math.max(0, Math.min(980, Math.round(boxArr[1])));
      const ymax = Math.max(ymin + 20, Math.min(1000, Math.round(boxArr[2])));
      const xmax = Math.max(xmin + 20, Math.min(1000, Math.round(boxArr[3])));
      const sev = String(item.severity || 'medium').toLowerCase() as ArtifactSeverity;
      const label = String(item.label || '').trim();
      const explanation = String(item.explanation || '').trim();
      if (!label || !explanation) return null;
      return {
        id: `spot-${idx + 1}`,
        label,
        explanation,
        severity: VALID_SEVERITIES.has(sev) ? sev : 'medium',
        box: [ymin, xmin, ymax, xmax] as HotspotBox,
      };
    })
    .filter((h): h is AnomalyHotspot => Boolean(h))
    .slice(0, 5);

  const followUpSuggestions = Array.isArray(data.followUpSuggestions)
    ? data.followUpSuggestions
        .map((q) => String(q || '').trim())
        .filter((q) => q.length >= 6 && q.length <= 90)
        .slice(0, 3)
    : [
        'Explain the biggest clue in simple words',
        'Could heavy editing or filters explain this?',
        'What should I check before trusting this?',
      ];

  const safeToShare = deriveSafeToShareVerdict(
    fusedScore,
    intentAnalysis.riskLevel,
    false
  );

  return {
    aiProbability: fusedScore,
    confidenceLevel,
    verdictLabel: band.label,
    verdictSummary,
    tldrSummary,
    safeToShare,
    hotspots: hotspots.length > 0 ? hotspots : undefined,
    followUpSuggestions,
    instructionResponse,
    debateSummary: options?.debateSummary || undefined,
    compressionWarning: options?.compressionWarning || undefined,
    technicalArtifacts,
    metadataAndProvenanceClues,
    intentAnalysis,
    recommendedVerificationSteps,
    layers,
    modelUsed: options?.modelUsed || 'gemini-helium (Multi-Pass Forensic Ensemble)',
    analyzedAt: new Date().toISOString(),
  };
}

export function formatForensicReportText(report: ForensicReport): string {
  const { reportId, projectTitle, instructionsUsed, evidence, analysis, disclaimer } = report;

  const lines: string[] = [
    '====================================================================',
    `  ${projectTitle.toUpperCase()} — FORENSIC ANALYSIS REPORT`,
    '====================================================================',
    `Report ID      : ${reportId}`,
    `Analyzed At    : ${analysis.analyzedAt}`,
    `AI Engine      : ${analysis.modelUsed}`,
    instructionsUsed ? `Instructions   : ${instructionsUsed}` : '',
    '',
    '--- 1. EVIDENCE METADATA -------------------------------------------',
    `File / Source  : ${evidence.fileName}`,
    `Modality       : ${evidence.modality.toUpperCase()} (${evidence.mimeType})`,
    `Payload Size   : ${formatBytes(evidence.fileSizeBytes)}`,
  ].filter((l) => l !== '');

  if (evidence.sha256Prefix) {
    lines.push(`SHA-256 Prefix : ${evidence.sha256Prefix}`);
  }
  if (evidence.dimensions) {
    lines.push(`Dimensions     : ${evidence.dimensions.width} x ${evidence.dimensions.height} px`);
  }
  if (evidence.compressionCeiling) {
    lines.push(
      `Evidence Grade : ${evidence.compressionCeiling.evidenceGrade} (Quality ${evidence.compressionCeiling.effectiveQualityScore}/100, Blockiness ${evidence.compressionCeiling.blockinessRatio})`
    );
  }
  if (evidence.localNeural) {
    lines.push(
      `Local ONNX ViT : ${evidence.localNeural.aiScore}% AI (${evidence.localNeural.predictedLabel} · ${evidence.localNeural.modelId})`
    );
  }
  if (evidence.pixelMetrics) {
    lines.push(
      `Pixel Signals  : LaplacianVar ${evidence.pixelMetrics.laplacianVariance} | Smoothness ${evidence.pixelMetrics.smoothnessRatio} | LocalSignal ${evidence.pixelMetrics.localSyntheticSignal}%`
    );
  }
  if (evidence.frequencyMetrics) {
    lines.push(
      `2D FFT Spectrum: RollOff ${evidence.frequencyMetrics.highFreqRollOffRatio} | PeriodicSpikes ${evidence.frequencyMetrics.periodicPeakScore} | FFTSignal ${evidence.frequencyMetrics.fftSyntheticSignal}%`
    );
  }
  if (evidence.noiseprintMetrics) {
    lines.push(
      `Noiseprint Map : Uniformity ${evidence.noiseprintMetrics.noiseUniformity} | ChromaSpread ${evidence.noiseprintMetrics.chromaticNoiseSpread} | NoiseSignal ${evidence.noiseprintMetrics.noiseSyntheticSignal}%`
    );
  }
  if (evidence.elaMetrics) {
    lines.push(
      `ELA Compression: MeanError ${evidence.elaMetrics.meanError} | MaxError ${evidence.elaMetrics.maxError} | HighAnomaly ${(evidence.elaMetrics.highAnomalyRatio * 100).toFixed(1)}%`
    );
  }
  if (evidence.metadata) {
    lines.push(
      `EXIF & DQT     : ${evidence.metadata.highlights.join(' ; ')}`
    );
  }
  if (typeof evidence.durationSeconds === 'number') {
    lines.push(`Duration       : ${evidence.durationSeconds.toFixed(1)} s`);
  }
  if (evidence.audioMetrics) {
    lines.push(
      `Audio Spectrum : ${evidence.audioMetrics.sampleRate} Hz | Cutoff ~${evidence.audioMetrics.estimatedCutoffHz} Hz | Flatness ${evidence.audioMetrics.spectralFlatness}`
    );
  }
  if (evidence.videoKeyframeCount) {
    lines.push(`Video Frames   : ${evidence.videoKeyframeCount} keyframes inspected`);
  }
  if (evidence.videoMetrics) {
    lines.push(
      `Temporal/rPPG  : BurstFrames ${evidence.videoMetrics.burstFrameCount} | MeanDiff ${evidence.videoMetrics.meanTemporalDiff} | Jitter ${evidence.videoMetrics.temporalJitterIndex} | rPPG Pulse ${evidence.videoMetrics.rppgPulseStrength} (~${evidence.videoMetrics.rppgDominantBpm} BPM)`
    );
  }
  if (evidence.textHeuristics) {
    lines.push(
      `Text Metrics   : ${evidence.textHeuristics.wordCount} words | ${evidence.textHeuristics.sentenceCount} sentences | Avg Len ${evidence.textHeuristics.avgSentenceLength} | Burstiness StdDev ${evidence.textHeuristics.sentenceLengthStdDev}`
    );
  }

  lines.push(
    '',
    '--- 2. MULTI-LAYER FORENSIC VERDICT --------------------------------',
    `Verdict        : ${analysis.verdictLabel}`,
    `Fused AI Score : ${analysis.aiProbability}%`,
    `Confidence     : ${analysis.confidenceLevel} (${analysis.layers.ensembleAgreement})`,
    `Layer Breakdown: LocalDSP=${analysis.layers.localSignalScore ?? 'N/A'}% | NeuralViT=${analysis.layers.localNeuralScore ?? 'N/A'}% | Examiner=${analysis.layers.primaryExaminerScore}% | DefenseAudit=${analysis.layers.adversarialCrossCheckScore}%`,
    `Summary        : ${analysis.verdictSummary}`
  );

  if (analysis.debateSummary) {
    lines.push(`Debate Audit   : ${analysis.debateSummary}`);
  }
  if (analysis.compressionWarning) {
    lines.push(`Quality Ceiling: ${analysis.compressionWarning}`);
  }

  lines.push(
    '',
    '--- 3. PRO-INTENT & PROVENANCE ANALYZER ----------------------------',
    `Intent Category: ${analysis.intentAnalysis.intentCategory}`,
    `Primary Intent : ${analysis.intentAnalysis.primaryIntent}`,
    `Risk Level     : ${analysis.intentAnalysis.riskLevel}`,
    `Rationale      : ${analysis.intentAnalysis.rationale}`,
    '',
    '--- 4. TECHNICAL ARTIFACTS OBSERVED --------------------------------'
  );

  if (analysis.technicalArtifacts.length === 0) {
    lines.push('  - No major synthetic artifacts flagged.');
  } else {
    analysis.technicalArtifacts.forEach((artifact, idx) => {
      lines.push(
        `  ${idx + 1}. [${artifact.severity.toUpperCase()}] ${artifact.category}: ${artifact.observation}`
      );
    });
  }

  lines.push('', '--- 5. PROVENANCE & METADATA CLUES ---------------------------------');
  analysis.metadataAndProvenanceClues.forEach((clue) => lines.push(`  - ${clue}`));

  lines.push('', '--- 6. RECOMMENDED HUMAN VERIFICATION ------------------------------');
  analysis.recommendedVerificationSteps.forEach((step, idx) =>
    lines.push(`  ${idx + 1}. ${step}`)
  );

  lines.push('', '--------------------------------------------------------------------', disclaimer, '');

  return lines.join('\n');
}

export function formatForensicReportJson(report: ForensicReport): string {
  return JSON.stringify(report, null, 2);
}

export function validateComparisonResponse(
  raw: unknown,
  imageALabel: string,
  imageBLabel: string,
  modelUsed: string
): ImageComparisonResult {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Comparison engine returned an empty or malformed response.');
  }
  const obj = raw as Record<string, unknown>;
  const clampScore = (val: unknown) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 50;
  };

  return {
    winnerLabel:
      typeof obj.winnerLabel === 'string' && obj.winnerLabel.trim()
        ? obj.winnerLabel.trim()
        : 'Side-by-Side Comparison Complete',
    comparisonSummary:
      typeof obj.comparisonSummary === 'string' && obj.comparisonSummary.trim()
        ? obj.comparisonSummary.trim()
        : 'Both images were analyzed side-by-side for generative vs camera authenticity signals.',
    imageAScore: clampScore(obj.imageAScore),
    imageBScore: clampScore(obj.imageBScore),
    imageALabel,
    imageBLabel,
    keyDifferences: Array.isArray(obj.keyDifferences)
      ? obj.keyDifferences.map((d) => String(d || '').trim()).filter(Boolean)
      : [],
    recommendation:
      typeof obj.recommendation === 'string' && obj.recommendation.trim()
        ? obj.recommendation.trim()
        : 'Inspect original metadata and zoom into fine text or shadow edges to confirm.',
    modelUsed,
    analyzedAt: new Date().toISOString(),
  };
}

/**
 * Decides whether a text-only submission (no staged file) should run a full
 * 3-layer AI-text forensic scan or a conversational VisionAI chat turn.
 */
export function classifyTextSubmissionIntent(
  text: string,
  hasActiveEvidence: boolean
): 'forensic_text_scan' | 'chat' {
  const trimmed = text.trim();
  if (!trimmed) return 'chat';

  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  const lower = trimmed.toLowerCase();

  if (
    /^(check|analyze|scan|detect|verify)\s+(this|if\s+this)\s+(text|essay|paragraph|article|passage)/i.test(
      trimmed
    )
  ) {
    return 'forensic_text_scan';
  }

  if (
    wordCount >= 65 &&
    !hasActiveEvidence &&
    !lower.startsWith('explain ') &&
    !lower.startsWith('how ') &&
    !lower.startsWith('why ') &&
    !lower.startsWith('what ') &&
    !lower.startsWith('who ')
  ) {
    return 'forensic_text_scan';
  }

  return 'chat';
}

/**
 * Decides whether a staged media file + user prompt should trigger a full
 * forensic deepfake report or conversational multimodal image analysis in chat.
 */
export function classifyMediaSubmissionIntent(
  instructions: string
): 'forensic_scan' | 'visual_chat' {
  const trimmed = instructions.trim();
  if (!trimmed) return 'forensic_scan';

  const forensicPattern =
    /\b(ai|deepfake|fake|real|authentic|authenticity|generated|edited|photoshop|manipulated|synthetic|metadata|exif|c2pa|ela|noiseprint|fft|forensic|tamper|tampered|spoof|detect|verify|scam|hoax)\b/i;

  if (forensicPattern.test(trimmed)) {
    return 'forensic_scan';
  }

  if (/^(check|scan|verify|detect)\s*(this|it|image|photo|video|audio)?$/i.test(trimmed)) {
    return 'forensic_scan';
  }

  const conversationalVisualPattern =
    /\b(describe|explain|read|ocr|transcribe|summarize|summary|identify|translate|solve|help|caption|roast|tell\s+me|what\s+is|what's|what\s+are|what\s+does|who\s+is|where\s+is|how\s+many|how\s+does|why\s+does|count|list|write|teach|study|homework|meaning|color|style|object|text)\b/i;

  if (conversationalVisualPattern.test(trimmed) || trimmed.endsWith('?')) {
    return 'visual_chat';
  }

  return 'forensic_scan';
}

/**
 * Detects a direct HTTP(S) media/page URL pasted into the Instructions box
 * when no local file is staged, returning the clean URL plus any accompanying prompt.
 */
export function extractMediaUrlCandidate(
  text: string
): { url: string; remainingInstructions: string } | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/i);
  if (!urlMatch) return null;

  const rawUrl = urlMatch[0].replace(/[),.;!?]+$/, '');
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const remainingInstructions = trimmed
      .replace(urlMatch[0], '')
      .replace(/^(check|scan|analyze|verify|inspect)\s+(this|image|url|link)?\s*:?\s*/i, '')
      .trim();

    const lowerPath = parsed.pathname.toLowerCase();
    const looksLikeMediaExt =
      /\.(jpg|jpeg|png|webp|gif|mp4|webm|mp3|wav|pdf)$/i.test(lowerPath);
    const hasScanIntent =
      trimmed === rawUrl ||
      trimmed === urlMatch[0] ||
      /^(check|scan|analyze|verify|inspect|detect|is\s+this)/i.test(trimmed);

    if (!looksLikeMediaExt && !hasScanIntent) {
      return null;
    }

    return { url: parsed.toString(), remainingInstructions };
  } catch {
    return null;
  }
}

/**
 * Pure 60fps adaptive typewriter progress step: glides smoothly through incoming
 * streaming chunks while scaling velocity proportionally to backlog so large SSE
 * bursts never fall behind.
 */
export function computeTypewriterStep(
  revealedLength: number,
  targetLength: number,
  dtMs: number
): number {
  if (targetLength <= 0) return 0;
  if (revealedLength >= targetLength) return targetLength;
  const clampedDt = Math.max(4, Math.min(80, dtMs));
  const backlog = targetLength - revealedLength;
  const charsPerSec = Math.max(95, backlog * 11);
  const advance = Math.max(1, Math.round((charsPerSec * clampedDt) / 1000));
  return Math.min(targetLength, revealedLength + advance);
}
