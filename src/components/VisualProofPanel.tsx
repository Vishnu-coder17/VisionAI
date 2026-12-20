import { memo, useEffect, useId, useRef, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  Camera,
  Cpu,
  Film,
  Flame,
  Gauge,
  ScanEye,
  ShieldCheck,
  Sparkles,
  Waves,
} from 'lucide-react';
import { motion } from 'motion/react';
import type {
  AudioForensicMetrics,
  CompressionCeilingMetrics,
  ElaMetrics,
  FrequencyForensicMetrics,
  LocalNeuralPrediction,
  MetadataInspectionResult,
  MotionResidualFrame,
  NoiseprintMetrics,
  SmartCropPatch,
  VideoForensicMetrics,
  VideoKeyframe,
} from '../types/forensics';
import { clampSplitPercent } from '../utils/performanceHelpers';

interface VisualProofPanelProps {
  previewUrl?: string;
  elaPreviewUrl?: string;
  noiseprintPreviewUrl?: string;
  fftPreviewUrl?: string;
  smartCrops?: SmartCropPatch[];
  elaMetrics?: ElaMetrics;
  frequencyMetrics?: FrequencyForensicMetrics;
  noiseprintMetrics?: NoiseprintMetrics;
  compressionCeiling?: CompressionCeilingMetrics;
  localNeural?: LocalNeuralPrediction;
  metadata?: MetadataInspectionResult;
  videoKeyframes?: VideoKeyframe[];
  motionResiduals?: MotionResidualFrame[];
  videoMetrics?: VideoForensicMetrics;
  audioMetrics?: AudioForensicMetrics;
  fileName: string;
}

const AudioSpectrumCanvas = memo(function AudioSpectrumCanvas({
  metrics,
}: {
  metrics: AudioForensicMetrics;
}) {
  const waveCanvasRef = useRef<HTMLCanvasElement>(null);
  const specCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const waveCanvas = waveCanvasRef.current;
    if (waveCanvas && metrics.waveformPeaks.length > 0) {
      const ctx = waveCanvas.getContext('2d');
      if (ctx) {
        const w = waveCanvas.width;
        const h = waveCanvas.height;
        ctx.clearRect(0, 0, w, h);

        const barCount = metrics.waveformPeaks.length;
        const gap = 2;
        const barW = Math.max(2, (w - gap * (barCount - 1)) / barCount);

        const grad = ctx.createLinearGradient(0, 0, w, 0);
        grad.addColorStop(0, '#FF6B2B');
        grad.addColorStop(0.6, '#FF2E93');
        grad.addColorStop(1, '#38BDF8');
        ctx.fillStyle = grad;

        metrics.waveformPeaks.forEach((peak, idx) => {
          const barH = Math.max(3, peak * (h - 6));
          const x = idx * (barW + gap);
          const y = (h - barH) / 2;
          ctx.fillRect(x, y, barW, barH);
        });
      }
    }

    const specCanvas = specCanvasRef.current;
    if (specCanvas && metrics.spectrogramColumns.length > 0) {
      const ctx = specCanvas.getContext('2d');
      if (ctx) {
        const w = specCanvas.width;
        const h = specCanvas.height;
        ctx.clearRect(0, 0, w, h);

        const cols = metrics.spectrogramColumns.length;
        const bands = metrics.spectrogramColumns[0]?.length || 20;
        const cellW = w / cols;
        const cellH = h / bands;

        for (let c = 0; c < cols; c++) {
          for (let b = 0; b < bands; b++) {
            const v = metrics.spectrogramColumns[c][b] ?? 0;
            const y = h - (b + 1) * cellH;
            const x = c * cellW;
            const r = Math.round(12 + v * 243);
            const g = Math.round(14 + (v > 0.5 ? (1 - v) * 140 : v * 160));
            const bl = Math.round(28 + (1 - Math.abs(v - 0.35)) * 180);
            ctx.fillStyle = `rgb(${r},${g},${bl})`;
            ctx.fillRect(x, y, Math.ceil(cellW), Math.ceil(cellH));
          }
        }
      }
    }
  }, [metrics]);

  return (
    <div className="space-y-3 border-t border-white/[0.06] pt-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
          <AudioWaveform className="h-3.5 w-3.5 text-[#FF8A4C]" aria-hidden="true" />
          <span>Waveform &amp; Frequency Spectrogram</span>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-zinc-400">
          <span>{(metrics.sampleRate / 1000).toFixed(1)} kHz</span>
          <span aria-hidden="true">·</span>
          <span>Cutoff ~{(metrics.estimatedCutoffHz / 1000).toFixed(1)} kHz</span>
          <span aria-hidden="true">·</span>
          <span>Flatness {metrics.spectralFlatness}</span>
        </div>
      </div>

      <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#0B0B10] p-3">
        <canvas
          ref={waveCanvasRef}
          width={560}
          height={54}
          aria-label="Audio amplitude waveform"
          className="h-12 w-full"
        />
        {metrics.spectrogramColumns.length > 0 && (
          <canvas
            ref={specCanvasRef}
            width={560}
            height={88}
            aria-label="Audio frequency spectrogram"
            className="h-20 w-full rounded-lg border border-white/[0.06]"
          />
        )}
      </div>
    </div>
  );
});

type ImageInspectionMode = 'original' | 'split' | 'ela' | 'noiseprint' | 'fft';

/**
 * Isolated interactive multi-spectral image & split-compare viewer.
 * Keeping viewMode & splitPercent state here ensures dragging the split slider
 * never re-renders crops, video frames, audio spectra, or metadata rows below.
 */
const MultiSpectralViewer = memo(function MultiSpectralViewer({
  previewUrl,
  elaPreviewUrl,
  noiseprintPreviewUrl,
  fftPreviewUrl,
  elaMetrics,
  frequencyMetrics,
  noiseprintMetrics,
  fileName,
}: {
  previewUrl: string;
  elaPreviewUrl?: string;
  noiseprintPreviewUrl?: string;
  fftPreviewUrl?: string;
  elaMetrics?: ElaMetrics;
  frequencyMetrics?: FrequencyForensicMetrics;
  noiseprintMetrics?: NoiseprintMetrics;
  fileName: string;
}) {
  const [viewMode, setViewMode] = useState<ImageInspectionMode>('split');
  const [splitPercent, setSplitPercent] = useState<number>(52);
  const [splitTarget, setSplitTarget] = useState<'ela' | 'noiseprint'>('ela');
  const panelId = useId();

  const availableImageModes: Array<{ id: ImageInspectionMode; label: string }> = [
    ...(elaPreviewUrl || noiseprintPreviewUrl
      ? [{ id: 'split' as const, label: 'Split Compare' }]
      : []),
    { id: 'original', label: 'Original' },
    ...(elaPreviewUrl ? [{ id: 'ela' as const, label: 'ELA Heatmap' }] : []),
    ...(noiseprintPreviewUrl
      ? [{ id: 'noiseprint' as const, label: 'Noiseprint' }]
      : []),
    ...(fftPreviewUrl ? [{ id: 'fft' as const, label: '2D FFT' }] : []),
  ];

  const activeImageMode = availableImageModes.some((m) => m.id === viewMode)
    ? viewMode
    : availableImageModes[0]?.id || 'original';

  const splitOverlayUrl =
    splitTarget === 'noiseprint' && noiseprintPreviewUrl
      ? noiseprintPreviewUrl
      : elaPreviewUrl || noiseprintPreviewUrl;

  return (
    <div className="space-y-2.5 border-t border-white/[0.06] pt-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
          {activeImageMode === 'fft' ? (
            <Waves className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
          ) : activeImageMode === 'noiseprint' ? (
            <Sparkles className="h-3.5 w-3.5 text-[#FF8A4C]" aria-hidden="true" />
          ) : (
            <Flame className="h-3.5 w-3.5 text-[#FF479E]" aria-hidden="true" />
          )}
          <span>
            {activeImageMode === 'noiseprint'
              ? 'High-Pass Sensor Noise Residual (Noiseprint)'
              : activeImageMode === 'fft'
              ? '2D FFT Spatial Frequency Magnitude Spectrum'
              : 'Error Level Analysis (ELA) Compression Map'}
          </span>
        </div>

        <div
          role="group"
          aria-label="Visual inspection mode"
          className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-white/[0.07] bg-white/[0.03] p-0.5"
        >
          {availableImageModes.map((mode) => {
            const selected = activeImageMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => setViewMode(mode.id)}
                className={`relative rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  selected ? 'text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {selected && (
                  <motion.span
                    layoutId={`visual-proof-mode-${panelId}`}
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="absolute inset-0 rounded-md suno-gradient-warm"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">{mode.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex justify-center overflow-hidden rounded-xl border border-white/[0.08] bg-black/75">
        {activeImageMode === 'split' && splitOverlayUrl ? (
          <motion.div
            key="split-compare"
            initial={{ opacity: 0.7 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.12 }}
            className="relative inline-block select-none transform-gpu"
          >
            <img
              src={previewUrl}
              alt={`Original ${fileName}`}
              referrerPolicy="no-referrer"
              decoding="async"
              className="block max-h-72 w-auto object-contain"
            />
            <div
              style={{
                clipPath: `inset(0 ${100 - splitPercent}% 0 0)`,
                willChange: 'clip-path',
              }}
              className="pointer-events-none absolute inset-0 transform-gpu"
            >
              <img
                src={splitOverlayUrl}
                alt={`${splitTarget === 'noiseprint' ? 'Noiseprint' : 'ELA Heatmap'} of ${fileName}`}
                referrerPolicy="no-referrer"
                decoding="async"
                className="h-full w-full object-contain"
              />
            </div>
            <div
              aria-hidden="true"
              style={{ left: `${splitPercent}%`, willChange: 'left' }}
              className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_12px_rgba(255,46,147,0.85)] transform-gpu"
            >
              <div className="absolute top-1/2 left-1/2 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/80 bg-[#0B0B10]/90 text-[10px] font-bold text-white shadow-md">
                ↔
              </div>
            </div>
            <input
              type="range"
              min={5}
              max={95}
              value={splitPercent}
              onChange={(e) => setSplitPercent(clampSplitPercent(Number(e.target.value)))}
              aria-label="Drag split slider between forensic layer and original image"
              className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
            />
            <div className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-black/75 px-2 py-0.5 text-[10px] font-medium text-zinc-100">
              {splitTarget === 'noiseprint' && noiseprintPreviewUrl
                ? 'Noiseprint'
                : 'ELA Heatmap'}
            </div>
            <div className="pointer-events-none absolute bottom-2 right-2 rounded-md bg-black/75 px-2 py-0.5 text-[10px] font-medium text-zinc-100">
              Original
            </div>
          </motion.div>
        ) : activeImageMode === 'noiseprint' && noiseprintPreviewUrl ? (
          <motion.img
            key="noiseprint"
            initial={{ opacity: 0.7 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.12 }}
            src={noiseprintPreviewUrl}
            alt={`High-pass sensor noise residual of ${fileName}`}
            referrerPolicy="no-referrer"
            decoding="async"
            className="block max-h-72 w-auto object-contain transform-gpu"
          />
        ) : activeImageMode === 'fft' && fftPreviewUrl ? (
          <motion.img
            key="fft"
            initial={{ opacity: 0.7 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.12 }}
            src={fftPreviewUrl}
            alt={`2D FFT frequency spectrum of ${fileName}`}
            referrerPolicy="no-referrer"
            decoding="async"
            className="block h-64 w-64 object-contain p-2 transform-gpu"
          />
        ) : (
          <motion.div
            key={`spatial-${activeImageMode}`}
            initial={{ opacity: 0.7 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.12 }}
            className="relative inline-block transform-gpu"
          >
            <img
              src={previewUrl}
              alt={`Original ${fileName}`}
              referrerPolicy="no-referrer"
              decoding="async"
              className="block max-h-72 w-auto object-contain"
            />
            {activeImageMode === 'ela' && elaPreviewUrl && (
              <img
                src={elaPreviewUrl}
                alt={`ELA compression heatmap of ${fileName}`}
                referrerPolicy="no-referrer"
                decoding="async"
                className="pointer-events-none absolute inset-0 h-full w-full object-contain"
              />
            )}
          </motion.div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-zinc-400">
        {activeImageMode === 'split' ? (
          <div className="flex flex-wrap items-center gap-3">
            <span>Drag across the image to compare layers</span>
            {elaPreviewUrl && noiseprintPreviewUrl && (
              <div className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] p-0.5">
                <button
                  type="button"
                  onClick={() => setSplitTarget('ela')}
                  className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                    splitTarget === 'ela'
                      ? 'bg-white/[0.12] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  ELA
                </button>
                <button
                  type="button"
                  onClick={() => setSplitTarget('noiseprint')}
                  className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                    splitTarget === 'noiseprint'
                      ? 'bg-white/[0.12] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Noiseprint
                </button>
              </div>
            )}
          </div>
        ) : activeImageMode === 'noiseprint' ? (
          <span>
            Natural camera photos show uniform fine sensor grain; AI exports show patchy or smoothed zones.
          </span>
        ) : activeImageMode === 'fft' ? (
          <span>
            Off-axis bright dots or steep outer falloff indicate diffusion/GAN upsampling fingerprints.
          </span>
        ) : (
          <span>
            Bright orange/pink zones reveal uneven JPEG quantization or localized edits.
          </span>
        )}

        <span className="font-mono text-zinc-400">
          {activeImageMode === 'fft' && frequencyMetrics
            ? `RollOff ${frequencyMetrics.highFreqRollOffRatio} · Spikes ${frequencyMetrics.periodicPeakScore} · Slope ${frequencyMetrics.radialSlope}`
            : activeImageMode === 'noiseprint' && noiseprintMetrics
            ? `Uniformity ${noiseprintMetrics.noiseUniformity} · Chroma ${noiseprintMetrics.chromaticNoiseSpread}`
            : elaMetrics
            ? `Mean ${elaMetrics.meanError} · Max ${elaMetrics.maxError} · Anomaly ${(elaMetrics.highAnomalyRatio * 100).toFixed(1)}%`
            : null}
        </span>
      </div>
    </div>
  );
});

export const VisualProofPanel = memo(function VisualProofPanel({
  previewUrl,
  elaPreviewUrl,
  noiseprintPreviewUrl,
  fftPreviewUrl,
  smartCrops,
  elaMetrics,
  frequencyMetrics,
  noiseprintMetrics,
  compressionCeiling,
  localNeural,
  metadata,
  videoKeyframes,
  motionResiduals,
  videoMetrics,
  audioMetrics,
  fileName,
}: VisualProofPanelProps) {
  const hasImageVisuals = Boolean(
    previewUrl && (elaPreviewUrl || noiseprintPreviewUrl || fftPreviewUrl)
  );
  const hasCrops = Boolean(smartCrops && smartCrops.length > 0);
  const hasMetadata = Boolean(metadata);
  const hasVideoFrames = Boolean(videoKeyframes && videoKeyframes.length > 0);
  const hasMotionResiduals = Boolean(motionResiduals && motionResiduals.length > 0);
  const hasAudio = Boolean(audioMetrics);

  if (
    !hasImageVisuals &&
    !hasCrops &&
    !hasMetadata &&
    !hasVideoFrames &&
    !hasMotionResiduals &&
    !hasAudio &&
    !compressionCeiling &&
    !localNeural
  ) {
    return null;
  }

  const gradeColor =
    compressionCeiling?.evidenceGrade === 'High Fidelity'
      ? 'text-emerald-400'
      : compressionCeiling?.evidenceGrade === 'Moderate Compression'
      ? 'text-amber-300'
      : 'text-[#FF479E]';

  return (
    <div className="space-y-4">
      {/* Local ONNX Neural ViT & Evidence Quality Ceiling Summary */}
      {(localNeural || compressionCeiling) && (
        <div className="grid grid-cols-1 gap-3 border-t border-white/[0.06] pt-3.5 sm:grid-cols-2">
          {localNeural && (
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-zinc-200">
                <span className="inline-flex items-center gap-1.5">
                  <Cpu className="h-3.5 w-3.5 text-[#FF8A4C]" aria-hidden="true" />
                  <span>Browser ONNX ViT Detector</span>
                </span>
                <span className="font-mono text-xs font-bold text-[#FF479E]">
                  {localNeural.aiScore}% AI
                </span>
              </div>
              <p className="mt-1 text-[11px] text-zinc-400">
                Label: <span className="text-zinc-200">{localNeural.predictedLabel}</span> ·{' '}
                {localNeural.tileCount && localNeural.tileCount > 1
                  ? `${localNeural.tileCount}-tile vote (peak ${localNeural.peakTileScore}%) · `
                  : ''}
                {localNeural.modelId.split('/')[1] || localNeural.modelId} ({localNeural.runtimeMs}ms)
              </p>
            </div>
          )}

          {compressionCeiling && (
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-zinc-200">
                <span className="inline-flex items-center gap-1.5">
                  <Gauge className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                  <span>Evidence Fidelity Grade</span>
                </span>
                <span className={`font-mono text-xs font-bold ${gradeColor}`}>
                  {compressionCeiling.evidenceGrade} ({compressionCeiling.effectiveQualityScore}/100)
                </span>
              </div>
              <p className="mt-1 text-[11px] text-zinc-400">
                {compressionCeiling.ceilingNote}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Multi-Spectral Image Proof Switcher */}
      {hasImageVisuals && previewUrl && (
        <MultiSpectralViewer
          previewUrl={previewUrl}
          elaPreviewUrl={elaPreviewUrl}
          noiseprintPreviewUrl={noiseprintPreviewUrl}
          fftPreviewUrl={fftPreviewUrl}
          elaMetrics={elaMetrics}
          frequencyMetrics={frequencyMetrics}
          noiseprintMetrics={noiseprintMetrics}
          fileName={fileName}
        />
      )}

      {/* 1:1 Native Resolution Smart ROI Crops */}
      {hasCrops && smartCrops && (
        <div className="space-y-2 border-t border-white/[0.06] pt-3.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
            <ScanEye className="h-3.5 w-3.5 text-[#FF8A4C]" aria-hidden="true" />
            <span>1:1 Native-Resolution ROI Crops Sent to VisionAI</span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {smartCrops.map((crop, idx) => (
              <div
                key={idx}
                className="overflow-hidden rounded-lg border border-white/[0.08] bg-black/50"
              >
                <img
                  src={crop.dataUrl}
                  alt={crop.label}
                  referrerPolicy="no-referrer"
                  decoding="async"
                  className="h-36 w-full object-cover"
                />
                <div className="flex items-center justify-between px-2.5 py-1 font-mono text-[10px] text-zinc-400">
                  <span className="text-zinc-200">{crop.label}</span>
                  <span>
                    {crop.width}×{crop.height}px @ ({crop.x},{crop.y})
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Video Burst Keyframes + Motion Residual Diff Maps + rPPG */}
      {(hasVideoFrames || hasMotionResiduals || videoMetrics) && (
        <div className="space-y-3 border-t border-white/[0.06] pt-3.5">
          {videoMetrics && (
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-zinc-200">
                <span className="inline-flex items-center gap-1.5">
                  <Activity className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                  <span>Temporal Stability &amp; rPPG Skin-Pulse Check</span>
                </span>
                <span className="font-mono text-[11px] text-sky-300">
                  Jitter {videoMetrics.temporalJitterIndex} · rPPG {videoMetrics.rppgPulseStrength}
                  {videoMetrics.rppgDominantBpm > 0
                    ? ` (~${videoMetrics.rppgDominantBpm} BPM)`
                    : ''}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-zinc-400">
                {videoMetrics.audioSyncCorrelationHint} · Analyzed {videoMetrics.burstFrameCount}{' '}
                consecutive frames (mean delta {videoMetrics.meanTemporalDiff}).
              </p>
            </div>
          )}

          {hasMotionResiduals && motionResiduals && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                <Flame className="h-3.5 w-3.5 text-[#FF479E]" aria-hidden="true" />
                <span>Frame-to-Frame Motion Residuals (|Frame[t+1] - Frame[t]|)</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {motionResiduals.map((mr, idx) => (
                  <div
                    key={idx}
                    className="overflow-hidden rounded-lg border border-white/[0.08] bg-black/60"
                  >
                    <img
                      src={mr.dataUrl}
                      alt={`Motion residual ${mr.timestampRange}`}
                      referrerPolicy="no-referrer"
                      decoding="async"
                      className="h-24 w-full object-cover"
                    />
                    <div className="flex items-center justify-between px-2 py-1 font-mono text-[10px] text-zinc-400">
                      <span>{mr.timestampRange}</span>
                      <span>Δ {mr.meanDiff}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {hasVideoFrames && videoKeyframes && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                <Film className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                <span>Extracted Keyframe &amp; Burst Strip ({videoKeyframes.length} frames)</span>
              </div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {videoKeyframes.map((frame, idx) => (
                  <div
                    key={idx}
                    className="overflow-hidden rounded-lg border border-white/[0.08] bg-black/50"
                  >
                    <img
                      src={frame.dataUrl}
                      alt={`Video frame at ${frame.timestampSeconds}s`}
                      referrerPolicy="no-referrer"
                      decoding="async"
                      className="h-20 w-full object-cover"
                    />
                    <div className="px-2 py-1 text-center font-mono text-[10px] text-zinc-400">
                      {frame.timestampSeconds.toFixed(2)}s
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Audio Waveform & Spectrogram */}
      {hasAudio && audioMetrics && <AudioSpectrumCanvas metrics={audioMetrics} />}

      {/* EXIF, JPEG DQT Quantization & C2PA Provenance Inspector */}
      {hasMetadata && metadata && (
        <div className="space-y-2 border-t border-white/[0.06] pt-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
              <Camera className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              <span>EXIF, JPEG DQT &amp; C2PA Metadata Inspector</span>
            </div>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-400">
              <ShieldCheck className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
              {metadata.hasC2pa
                ? 'C2PA Markers Found'
                : metadata.exifPlausibilityStatus === 'plausible'
                ? 'Plausible Camera EXIF'
                : metadata.exifPlausibilityStatus === 'suspicious'
                ? 'Suspicious Metadata'
                : 'No Camera EXIF'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-3">
            <div>
              <span className="text-zinc-500">Camera: </span>
              <span className="text-zinc-200">
                {metadata.cameraMake || metadata.cameraModel
                  ? [metadata.cameraMake, metadata.cameraModel].filter(Boolean).join(' ')
                  : 'None'}
              </span>
            </div>
            <div>
              <span className="text-zinc-500">Optical: </span>
              <span className="font-mono text-zinc-200">
                {metadata.focalLengthMm || metadata.fNumber || metadata.isoSpeed
                  ? [
                      metadata.focalLengthMm ? `${metadata.focalLengthMm}mm` : null,
                      metadata.fNumber ? `f/${metadata.fNumber}` : null,
                      metadata.isoSpeed ? `ISO ${metadata.isoSpeed}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : 'Unavailable'}
              </span>
            </div>
            <div>
              <span className="text-zinc-500">Software: </span>
              <span className="text-zinc-200">{metadata.software || 'Stripped / None'}</span>
            </div>
          </div>

          {metadata.c2paSummary && (
            <p className="text-[11px] text-sky-300">
              Content Credentials (C2PA):{' '}
              <span className="font-medium text-zinc-200">{metadata.c2paSummary}</span>
            </p>
          )}

          {metadata.dqtFingerprint && (
            <p className="text-[11px] text-zinc-400">
              JPEG Quantization (DQT):{' '}
              <span className="font-mono text-zinc-200">{metadata.dqtFingerprint}</span>
            </p>
          )}

          {metadata.exifPlausibilityNote && (
            <p className="text-[11px] text-zinc-400">{metadata.exifPlausibilityNote}</p>
          )}

          {metadata.aiGeneratorSignatures.length > 0 && (
            <p className="text-xs text-[#FF479E]">
              Embedded AI tool signatures:{' '}
              <span className="font-semibold">
                {metadata.aiGeneratorSignatures.join(' · ')}
              </span>
            </p>
          )}
        </div>
      )}
    </div>
  );
});
