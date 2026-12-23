import type {
  AudioForensicMetrics,
  CompressionCeilingMetrics,
  ElaMetrics,
  FrequencyForensicMetrics,
  LocalEvidenceTelemetry,
  LocalNeuralPrediction,
  MediaModality,
  MetadataInspectionResult,
  MotionResidualFrame,
  NoiseprintMetrics,
  PixelForensicMetrics,
  SmartCropPatch,
  VideoForensicMetrics,
  VideoKeyframe,
} from '../types/forensics';
import { analyzePcmAudio } from './audioForensics';
import {
  classifyMediaType,
  computeTextHeuristics,
  MAX_UPLOAD_BYTES,
  resolveCanonicalMimeType,
} from './forensics';
import {
  buildForensicCacheKey,
  clampWorkingCanvasDim,
  createBoundedCache,
} from './forensicCache';
import { runLocalNeuralDetector } from './localNeuralDetector';
import {
  computeTargetDimensions,
  MAX_GEMINI_IMAGE_DIMENSION,
  MAX_GEMINI_IMAGE_QUALITY,
  shouldCompressImageForApi,
  validateMediaDuration,
  validateMediaPayloadSize,
} from './mediaGuardrails';
import { inspectBinaryMetadata } from './metadataInspector';
import type {
  ForensicWorkerRequest,
  ForensicWorkerResponse,
} from '../workers/forensicWorker';
import {
  analyzeRgbaPixels,
  compute2dFftSpectrum,
  computeElaHeatmapRgba,
  computeNoiseprintRgba,
  detectSkinFocusCrop,
  estimateCompressionCeiling,
  selectSmartCropRegions,
} from './pixelForensics';
import {
  analyzeVideoTemporalMetrics,
  computeMotionResidualPair,
} from './videoForensics';

export interface PreparedEvidence {
  telemetry: LocalEvidenceTelemetry;
  previewUrl?: string;
  elaPreviewUrl?: string;
  noiseprintPreviewUrl?: string;
  fftPreviewUrl?: string;
  smartCrops?: SmartCropPatch[];
  videoKeyframes?: VideoKeyframe[];
  motionResiduals?: MotionResidualFrame[];
  base64Data?: string;
  textContent?: string;
  signalsPromise?: Promise<void>;
  computeSignals?: () => Promise<void>;
}

export function shouldDownscaleImage(
  width: number,
  height: number,
  fileSizeBytes: number
): boolean {
  return shouldCompressImageForApi(width, height, fileSizeBytes);
}

export async function ensureForensicSignals(
  evidence: PreparedEvidence
): Promise<PreparedEvidence> {
  if (!evidence.signalsPromise && evidence.computeSignals) {
    evidence.signalsPromise = evidence.computeSignals();
  }
  if (evidence.signalsPromise) {
    await evidence.signalsPromise;
  }
  return evidence;
}

async function computeSha256Digest(
  buffer: ArrayBuffer
): Promise<{ full: string; prefix: string } | undefined> {
  try {
    if (!globalThis.crypto?.subtle) return undefined;
    const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', buffer);
    const full = Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return { full, prefix: full.slice(0, 16) };
  } catch {
    return undefined;
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    chunks.push(String.fromCharCode(...slice));
  }
  return btoa(chunks.join(''));
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image frame.'));
    img.src = src;
  });
}

function rgbaToCompactDataUrl(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): string | undefined {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  if (!ctx) return undefined;
  const imgData = ctx.createImageData(width, height);
  imgData.data.set(rgba);
  ctx.putImageData(imgData, 0, 0);
  const webp = c.toDataURL('image/webp', 0.88);
  if (webp.startsWith('data:image/webp')) {
    return webp;
  }
  return c.toDataURL('image/jpeg', 0.88);
}

function optimizeImageElementForUpload(
  img: HTMLImageElement,
  originalSizeBytes: number
): { data: string; mimeType: string } | undefined {
  if (!shouldDownscaleImage(img.naturalWidth, img.naturalHeight, originalSizeBytes)) {
    return undefined;
  }
  const { width: optW, height: optH } = computeTargetDimensions(
    img.naturalWidth,
    img.naturalHeight,
    MAX_GEMINI_IMAGE_DIMENSION
  );
  const optCanvas = document.createElement('canvas');
  optCanvas.width = optW;
  optCanvas.height = optH;
  const optCtx = optCanvas.getContext('2d');
  if (!optCtx) return undefined;
  optCtx.drawImage(img, 0, 0, optW, optH);

  // Prefer compact WebP (0.82 quality) for faster uploads; fall back to JPEG (0.82)
  const webpUrl = optCanvas.toDataURL('image/webp', MAX_GEMINI_IMAGE_QUALITY);
  const useWebp = webpUrl.startsWith('data:image/webp');
  const dataUrl = useWebp
    ? webpUrl
    : optCanvas.toDataURL('image/jpeg', MAX_GEMINI_IMAGE_QUALITY);
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return undefined;
  return {
    data: dataUrl.slice(commaIdx + 1),
    mimeType: useWebp ? 'image/webp' : 'image/jpeg',
  };
}

interface ImageForensicsBundle {
  pixelMetrics?: PixelForensicMetrics;
  elaMetrics?: ElaMetrics;
  elaPreviewUrl?: string;
  frequencyMetrics?: FrequencyForensicMetrics;
  fftPreviewUrl?: string;
  noiseprintMetrics?: NoiseprintMetrics;
  noiseprintPreviewUrl?: string;
  compressionCeiling?: CompressionCeilingMetrics;
  smartCrops?: SmartCropPatch[];
}

const imageForensicsCache = createBoundedCache<ImageForensicsBundle>(24);

let sharedForensicWorker: Worker | null = null;
let workerFailed = false;
let workerReqSeq = 0;
const workerPending = new Map<
  number,
  {
    resolve: (res: ForensicWorkerResponse) => void;
    reject: (err: unknown) => void;
  }
>();

function getForensicWorker(): Worker | null {
  if (workerFailed || typeof Worker === 'undefined') return null;
  if (sharedForensicWorker) return sharedForensicWorker;
  try {
    const worker = new Worker(
      new URL('../workers/forensicWorker.ts', import.meta.url),
      { type: 'module' }
    );
    worker.onmessage = (event: MessageEvent<ForensicWorkerResponse>) => {
      const pending = workerPending.get(event.data.id);
      if (!pending) return;
      workerPending.delete(event.data.id);
      if (event.data.error) {
        pending.reject(new Error(event.data.error));
      } else {
        pending.resolve(event.data);
      }
    };
    worker.onerror = () => {
      workerFailed = true;
      for (const pending of workerPending.values()) {
        pending.reject(new Error('Forensic worker unavailable'));
      }
      workerPending.clear();
      worker.terminate();
      sharedForensicWorker = null;
    };
    sharedForensicWorker = worker;
    return worker;
  } catch {
    workerFailed = true;
    return null;
  }
}

async function runPixelForensicsOffThread(
  sampleRgba: Uint8ClampedArray,
  sampleWidth: number,
  sampleHeight: number,
  naturalWidth: number,
  naturalHeight: number,
  elaOrigPixels: Uint8ClampedArray | undefined,
  elaRecompPixels: Uint8ClampedArray | undefined,
  elaWidth: number,
  elaHeight: number
): Promise<ForensicWorkerResponse | null> {
  const worker = getForensicWorker();
  if (!worker) return null;

  const id = ++workerReqSeq;
  const sampleBuf = sampleRgba.slice().buffer as ArrayBuffer;
  const elaOrigBuf = elaOrigPixels ? (elaOrigPixels.slice().buffer as ArrayBuffer) : undefined;
  const elaRecompBuf = elaRecompPixels ? (elaRecompPixels.slice().buffer as ArrayBuffer) : undefined;
  const transfer: Transferable[] = [sampleBuf];
  if (elaOrigBuf) transfer.push(elaOrigBuf);
  if (elaRecompBuf) transfer.push(elaRecompBuf);

  const req: ForensicWorkerRequest = {
    id,
    sampleBuffer: sampleBuf,
    sampleWidth,
    sampleHeight,
    naturalWidth,
    naturalHeight,
    elaOrigBuffer: elaOrigBuf,
    elaRecompBuffer: elaRecompBuf,
    elaWidth,
    elaHeight,
  };

  return new Promise<ForensicWorkerResponse | null>((resolve) => {
    workerPending.set(id, {
      resolve: (res) => resolve(res),
      reject: () => resolve(null),
    });
    try {
      worker.postMessage(req, transfer);
    } catch {
      workerPending.delete(id);
      resolve(null);
    }
  });
}

async function inspectImageForensicsFromElement(
  img: HTMLImageElement,
  cacheKey?: string
): Promise<ImageForensicsBundle> {
  if (cacheKey) {
    const cached = imageForensicsCache.get(cacheKey);
    if (cached) {
      return cached;
    }
  }

  try {
    let pixelMetrics: PixelForensicMetrics | undefined;
    let elaMetrics: ElaMetrics | undefined;
    let elaPreviewUrl: string | undefined;
    let frequencyMetrics: FrequencyForensicMetrics | undefined;
    let fftPreviewUrl: string | undefined;
    let noiseprintMetrics: NoiseprintMetrics | undefined;
    let noiseprintPreviewUrl: string | undefined;
    let compressionCeiling: CompressionCeilingMetrics | undefined;
    let smartCrops: SmartCropPatch[] | undefined;

    // 1. Sample working canvas (clamped well within 800px ceiling) for signal/FFT/noiseprint
    const { width: w, height: h } = clampWorkingCanvasDim(
      img.naturalWidth,
      img.naturalHeight,
      320
    );
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    let sampleRgba: Uint8ClampedArray | undefined;
    if (ctx) {
      ctx.drawImage(img, 0, 0, w, h);
      sampleRgba = ctx.getImageData(0, 0, w, h).data;
    }

    // 2. ELA working canvas (clamped well within 800px ceiling)
    let ew = 0;
    let eh = 0;
    let elaOrigPixels: Uint8ClampedArray | undefined;
    let elaRecompPixels: Uint8ClampedArray | undefined;
    try {
      const elaDim = clampWorkingCanvasDim(img.naturalWidth, img.naturalHeight, 480);
      ew = Math.max(32, elaDim.width);
      eh = Math.max(32, elaDim.height);
      const origCanvas = document.createElement('canvas');
      origCanvas.width = ew;
      origCanvas.height = eh;
      const origCtx = origCanvas.getContext('2d');
      if (origCtx) {
        origCtx.drawImage(img, 0, 0, ew, eh);
        elaOrigPixels = origCtx.getImageData(0, 0, ew, eh).data;

        const recompDataUrl = origCanvas.toDataURL('image/jpeg', 0.9);
        const recompImg = await loadImageElement(recompDataUrl);
        const recompCanvas = document.createElement('canvas');
        recompCanvas.width = ew;
        recompCanvas.height = eh;
        const recompCtx = recompCanvas.getContext('2d');
        if (recompCtx) {
          recompCtx.drawImage(recompImg, 0, 0, ew, eh);
          elaRecompPixels = recompCtx.getImageData(0, 0, ew, eh).data;
        }
      }
    } catch {
      // Non-fatal ELA fallback
    }

    let regions: Array<Omit<SmartCropPatch, 'dataUrl'>> = [];

    if (sampleRgba) {
      // Prefer Web Worker so heavy pixel/FFT/ELA math never blocks the UI thread
      const workerResult = await runPixelForensicsOffThread(
        sampleRgba,
        w,
        h,
        img.naturalWidth,
        img.naturalHeight,
        elaOrigPixels,
        elaRecompPixels,
        ew,
        eh
      );

      if (workerResult) {
        pixelMetrics = workerResult.pixelMetrics;
        frequencyMetrics = workerResult.frequencyMetrics;
        noiseprintMetrics = workerResult.noiseprintMetrics;
        elaMetrics = workerResult.elaMetrics;
        compressionCeiling = workerResult.compressionCeiling;
        regions = workerResult.regions;

        if (workerResult.fftBuffer && workerResult.fftSize) {
          fftPreviewUrl = rgbaToCompactDataUrl(
            new Uint8ClampedArray(workerResult.fftBuffer),
            workerResult.fftSize,
            workerResult.fftSize
          );
        }
        if (workerResult.noiseBuffer && workerResult.noiseWidth && workerResult.noiseHeight) {
          noiseprintPreviewUrl = rgbaToCompactDataUrl(
            new Uint8ClampedArray(workerResult.noiseBuffer),
            workerResult.noiseWidth,
            workerResult.noiseHeight
          );
        }
        if (workerResult.elaBuffer && workerResult.elaWidth && workerResult.elaHeight) {
          elaPreviewUrl = rgbaToCompactDataUrl(
            new Uint8ClampedArray(workerResult.elaBuffer),
            workerResult.elaWidth,
            workerResult.elaHeight
          );
        }
      } else {
        // Main-thread fallback when Web Workers are unavailable
        pixelMetrics = analyzeRgbaPixels(sampleRgba, w, h);

        const fft = compute2dFftSpectrum(sampleRgba, w, h, 128);
        frequencyMetrics = fft.metrics;
        fftPreviewUrl = rgbaToCompactDataUrl(fft.fftRgba, fft.size, fft.size);

        const noise = computeNoiseprintRgba(sampleRgba, w, h, 14);
        noiseprintMetrics = noise.metrics;
        noiseprintPreviewUrl = rgbaToCompactDataUrl(noise.noiseRgba, w, h);

        let elaHeatmapBuf: Uint8ClampedArray | undefined;
        if (elaOrigPixels && elaRecompPixels) {
          const ela = computeElaHeatmapRgba(elaOrigPixels, elaRecompPixels, 18);
          elaMetrics = ela.metrics;
          elaHeatmapBuf = ela.heatmapRgba;
          elaPreviewUrl = rgbaToCompactDataUrl(ela.heatmapRgba, ew, eh);
        }

        compressionCeiling = estimateCompressionCeiling(
          sampleRgba,
          w,
          h,
          elaMetrics?.meanError
        );

        regions = selectSmartCropRegions(
          img.naturalWidth,
          img.naturalHeight,
          elaHeatmapBuf,
          ew,
          eh,
          360
        );
        const skinCrop = detectSkinFocusCrop(
          sampleRgba,
          w,
          h,
          img.naturalWidth,
          img.naturalHeight,
          320
        );
        if (skinCrop) {
          const alreadyNear = regions.some(
            (r) => Math.hypot(r.x - skinCrop.x, r.y - skinCrop.y) < 110
          );
          if (!alreadyNear) {
            regions.push(skinCrop);
          } else if (regions[0]) {
            regions[0].label = 'Face / Portrait Subject 1:1';
          }
        }
      }
    }

    // 3. Extract 1:1 native-resolution Smart ROI Crops (up to 3 concise crops)
    try {
      if (regions.length > 0) {
        const extracted: SmartCropPatch[] = [];
        for (const r of regions.slice(0, 3)) {
          const cropCanvas = document.createElement('canvas');
          cropCanvas.width = r.width;
          cropCanvas.height = r.height;
          const cropCtx = cropCanvas.getContext('2d');
          if (cropCtx) {
            cropCtx.drawImage(
              img,
              r.x,
              r.y,
              r.width,
              r.height,
              0,
              0,
              r.width,
              r.height
            );
            extracted.push({
              ...r,
              dataUrl: cropCanvas.toDataURL('image/jpeg', 0.88),
            });
          }
        }
        if (extracted.length > 0) {
          smartCrops = extracted;
        }
      }
    } catch {
      // Non-fatal smart crop fallback
    }

    const bundle: ImageForensicsBundle = {
      pixelMetrics,
      elaMetrics,
      elaPreviewUrl,
      frequencyMetrics,
      fftPreviewUrl,
      noiseprintMetrics,
      noiseprintPreviewUrl,
      compressionCeiling,
      smartCrops,
    };

    if (cacheKey) {
      imageForensicsCache.set(cacheKey, bundle);
    }

    return bundle;
  } catch {
    return {};
  }
}

function readMediaDuration(
  objectUrl: string,
  modality: 'audio' | 'video'
): Promise<number | undefined> {
  return new Promise((resolve) => {
    const el = document.createElement(modality);
    el.preload = 'metadata';
    const timer = window.setTimeout(() => resolve(undefined), 2500);
    el.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const dur = Number.isFinite(el.duration) ? el.duration : undefined;
      resolve(dur);
    };
    el.onerror = () => {
      window.clearTimeout(timer);
      resolve(undefined);
    };
    el.src = objectUrl;
  });
}

async function extractAudioMetricsFromBuffer(
  buffer: ArrayBuffer,
  fallbackDuration?: number
): Promise<AudioForensicMetrics | undefined> {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return undefined;
    const ctx = new AudioCtx();
    try {
      const decoded = await ctx.decodeAudioData(buffer.slice(0));
      const channel = decoded.getChannelData(0);
      return analyzePcmAudio(
        channel,
        decoded.sampleRate,
        decoded.duration || fallbackDuration
      );
    } finally {
      await ctx.close().catch(() => undefined);
    }
  } catch {
    return undefined;
  }
}

async function extractVideoBurstAndMotion(
  objectUrl: string,
  durationSeconds?: number,
  audioHint?: string
): Promise<{
  keyframes: VideoKeyframe[];
  motionResiduals: MotionResidualFrame[];
  videoMetrics?: VideoForensicMetrics;
}> {
  if (!durationSeconds || durationSeconds <= 0.15) {
    return { keyframes: [], motionResiduals: [] };
  }

  // Overview frames + 6 consecutive short-interval burst frames around the middle of the clip
  const mid = durationSeconds * 0.45;
  const rawTargets = [
    durationSeconds * 0.08,
    mid,
    mid + 0.22,
    mid + 0.44,
    mid + 0.66,
    mid + 0.88,
    mid + 1.1,
    durationSeconds * 0.78,
    durationSeconds * 0.92,
  ];
  const targets = Array.from(
    new Set(
      rawTargets.map((t) =>
        Number(Math.min(durationSeconds - 0.05, Math.max(0.05, t)).toFixed(2))
      )
    )
  ).sort((a, b) => a - b);

  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;

    const frames: VideoKeyframe[] = [];
    const burstIndices: number[] = [];
    const rawRgbas: Uint8ClampedArray[] = [];
    const rawTimes: number[] = [];
    let cw = 0;
    let ch = 0;

    let index = 0;
    const finalize = () => {
      const motionResiduals: MotionResidualFrame[] = [];
      for (let i = 0; i < rawRgbas.length - 1 && motionResiduals.length < 3; i++) {
        const dt = rawTimes[i + 1] - rawTimes[i];
        // Build motion residual maps preferentially on short consecutive burst pairs
        if (dt > 0 && dt <= 0.45) {
          const pair = computeMotionResidualPair(rawRgbas[i], rawRgbas[i + 1], cw, ch, 12);
          const url = rgbaToCompactDataUrl(pair.residualRgba, cw, ch);
          if (url) {
            motionResiduals.push({
              timestampRange: `${rawTimes[i].toFixed(2)}s→${rawTimes[i + 1].toFixed(2)}s`,
              dataUrl: url,
              meanDiff: pair.meanDiff,
            });
          }
        }
      }

      const burstRgbas =
        burstIndices.length >= 2
          ? burstIndices.map((idx) => rawRgbas[idx])
          : rawRgbas;
      const burstTimes =
        burstIndices.length >= 2
          ? burstIndices.map((idx) => rawTimes[idx])
          : rawTimes;

      const videoMetrics =
        burstRgbas.length >= 2 && cw >= 8 && ch >= 8
          ? analyzeVideoTemporalMetrics(burstRgbas, burstTimes, cw, ch, audioHint)
          : undefined;

      resolve({ keyframes: frames, motionResiduals, videoMetrics });
    };

    const guardTimer = window.setTimeout(finalize, 7500);

    const captureFrame = () => {
      const vw = video.videoWidth || 320;
      const vh = video.videoHeight || 180;
      const scale = Math.min(1, 320 / Math.max(vw, vh));
      cw = Math.max(32, Math.round(vw * scale));
      ch = Math.max(32, Math.round(vh * scale));
      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, cw, ch);
        const t = targets[index];
        frames.push({
          timestampSeconds: t,
          dataUrl: canvas.toDataURL('image/jpeg', 0.84),
        });
        rawRgbas.push(ctx.getImageData(0, 0, cw, ch).data);
        rawTimes.push(t);
        if (t >= mid - 0.02 && t <= mid + 1.25) {
          burstIndices.push(rawRgbas.length - 1);
        }
      }
      index++;
      if (index < targets.length) {
        video.currentTime = targets[index];
      } else {
        window.clearTimeout(guardTimer);
        finalize();
      }
    };

    video.onloadeddata = () => {
      video.currentTime = targets[0];
    };
    video.onseeked = captureFrame;
    video.onerror = () => {
      window.clearTimeout(guardTimer);
      finalize();
    };
    video.src = objectUrl;
  });
}

export async function prepareFileEvidence(file: File): Promise<PreparedEvidence> {
  const modality = classifyMediaType(file.type, file.name);
  if (!modality) {
    throw new Error(
      `Unsupported format "${file.name}". Supported: JPG, PNG, WEBP, MP4, WEBM, MP3, WAV, TXT, PDF.`
    );
  }

  if (file.size === 0) {
    throw new Error(`The file "${file.name}" is empty.`);
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(
      `File "${file.name}" is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Max size is 18 MB.`
    );
  }
  const payloadSizeError = validateMediaPayloadSize(modality, file.size, file.name);
  if (payloadSizeError) {
    throw new Error(payloadSizeError);
  }

  let mimeType = resolveCanonicalMimeType(file.type, file.name);
  const buffer = await file.arrayBuffer();
  const digest = await computeSha256Digest(buffer);
  const sha256 = digest?.full;
  const sha256Prefix = digest?.prefix;

  if (modality === 'text' && mimeType === 'text/plain') {
    const textContent = new TextDecoder('utf-8').decode(buffer);
    if (!textContent.trim()) {
      throw new Error(`Text file "${file.name}" contains no readable characters.`);
    }
    return {
      telemetry: {
        fileName: file.name,
        mimeType,
        modality,
        fileSizeBytes: file.size,
        sha256,
        sha256Prefix,
        textHeuristics: computeTextHeuristics(textContent),
      },
      textContent,
    };
  }

  let base64Data = arrayBufferToBase64(buffer);
  const previewUrl = URL.createObjectURL(new Blob([buffer], { type: mimeType }));

  let dimensions: { width: number; height: number } | undefined;
  let metadata: MetadataInspectionResult | undefined;
  let durationSeconds: number | undefined;
  let audioMetrics: AudioForensicMetrics | undefined;
  let videoKeyframes: VideoKeyframe[] | undefined;
  let motionResiduals: MotionResidualFrame[] | undefined;
  let videoMetrics: VideoForensicMetrics | undefined;
  let imgElement: HTMLImageElement | undefined;

  if (modality === 'image') {
    metadata = inspectBinaryMetadata(buffer);
    try {
      imgElement = await loadImageElement(previewUrl);
      dimensions = {
        width: imgElement.naturalWidth,
        height: imgElement.naturalHeight,
      };
      const optimized = optimizeImageElementForUpload(imgElement, file.size);
      if (optimized) {
        base64Data = optimized.data;
        mimeType = optimized.mimeType;
      }
    } catch {
      // Fall back to raw uploaded bytes if image decode fails
    }
  } else if (modality === 'audio') {
    durationSeconds = await readMediaDuration(previewUrl, 'audio');
    const audioDurationError = validateMediaDuration('audio', durationSeconds, file.name);
    if (audioDurationError) {
      URL.revokeObjectURL(previewUrl);
      throw new Error(audioDurationError);
    }
    audioMetrics = await extractAudioMetricsFromBuffer(buffer, durationSeconds);
    if (!durationSeconds && audioMetrics) {
      durationSeconds = audioMetrics.durationSeconds;
      const decodedDurationError = validateMediaDuration('audio', durationSeconds, file.name);
      if (decodedDurationError) {
        URL.revokeObjectURL(previewUrl);
        throw new Error(decodedDurationError);
      }
    }
  } else if (modality === 'video') {
    durationSeconds = await readMediaDuration(previewUrl, 'video');
    const videoDurationError = validateMediaDuration('video', durationSeconds, file.name);
    if (videoDurationError) {
      URL.revokeObjectURL(previewUrl);
      throw new Error(videoDurationError);
    }
    audioMetrics = await extractAudioMetricsFromBuffer(buffer, durationSeconds);
    const audioHint = audioMetrics
      ? `Audio track present (${audioMetrics.sampleRate}Hz, cutoff ~${audioMetrics.estimatedCutoffHz}Hz, silence ${(audioMetrics.silenceRatio * 100).toFixed(0)}%)`
      : 'No decoded audio track or silent stream';
    const extracted = await extractVideoBurstAndMotion(
      previewUrl,
      durationSeconds,
      audioHint
    );
    videoKeyframes = extracted.keyframes;
    motionResiduals = extracted.motionResiduals;
    videoMetrics = extracted.videoMetrics;
  }

  const evidence: PreparedEvidence = {
    telemetry: {
      fileName: file.name,
      mimeType,
      modality,
      fileSizeBytes: file.size,
      sha256,
      sha256Prefix,
      dimensions,
      metadata,
      durationSeconds,
      audioMetrics,
      videoKeyframeCount: videoKeyframes?.length || undefined,
      videoMetrics,
    },
    previewUrl,
    videoKeyframes,
    motionResiduals,
    base64Data,
  };

  if (modality === 'image' && imgElement) {
    const decodedImg = imgElement;
    const cacheKey = buildForensicCacheKey(sha256Prefix, file.size, file.name);
    evidence.computeSignals = async () => {
      const [inspected, neuralPred] = await Promise.all([
        inspectImageForensicsFromElement(decodedImg, cacheKey),
        runLocalNeuralDetector(previewUrl),
      ]);
      evidence.telemetry.pixelMetrics = inspected.pixelMetrics;
      evidence.telemetry.elaMetrics = inspected.elaMetrics;
      evidence.telemetry.frequencyMetrics = inspected.frequencyMetrics;
      evidence.telemetry.noiseprintMetrics = inspected.noiseprintMetrics;
      evidence.telemetry.compressionCeiling = inspected.compressionCeiling;
      evidence.telemetry.localNeural = neuralPred;
      evidence.elaPreviewUrl = inspected.elaPreviewUrl;
      evidence.noiseprintPreviewUrl = inspected.noiseprintPreviewUrl;
      evidence.fftPreviewUrl = inspected.fftPreviewUrl;
      evidence.smartCrops = inspected.smartCrops;
    };
  }

  return evidence;
}

export function prepareTextEvidence(
  rawText: string,
  fileName = 'instructions_text.txt'
): PreparedEvidence {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Add an image or enter instructions / text to analyze.');
  }

  const bytes = new TextEncoder().encode(trimmed).length;
  return {
    telemetry: {
      fileName,
      mimeType: 'text/plain',
      modality: 'text',
      fileSizeBytes: bytes,
      textHeuristics: computeTextHeuristics(trimmed),
    },
    textContent: trimmed,
  };
}

export async function prepareAssetUrlEvidence(
  assetUrl: string,
  fileName: string,
  mimeType: string,
  modality: MediaModality
): Promise<PreparedEvidence> {
  const res = await fetch(assetUrl);
  if (!res.ok) {
    throw new Error(`Unable to load sample asset "${fileName}".`);
  }
  const blob = await res.blob();
  const file = new File([blob], fileName, { type: mimeType });
  const prepared = await prepareFileEvidence(file);
  prepared.telemetry.modality = modality;
  return prepared;
}

export async function prepareRemoteUrlEvidence(url: string): Promise<PreparedEvidence> {
  const res = await fetch('/api/fetch-url', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ url }),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    error?: string;
    fileName?: string;
    mimeType?: string;
    base64Data?: string;
    textContent?: string;
  };

  if (!res.ok) {
    throw new Error(payload.error || `Unable to fetch URL (HTTP ${res.status}).`);
  }

  if (payload.textContent) {
    return prepareTextEvidence(
      payload.textContent,
      payload.fileName || 'fetched_article.txt'
    );
  }

  if (!payload.base64Data || !payload.mimeType) {
    throw new Error('The linked URL did not return inspectable media or article content.');
  }

  const binaryStr = atob(payload.base64Data);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  const file = new File([bytes], payload.fileName || 'fetched_media.jpg', {
    type: payload.mimeType,
  });
  return prepareFileEvidence(file);
}

export function extractClipboardImageFiles(
  items: DataTransferItemList | null | undefined
): File[] {
  if (!items) return [];
  const files: File[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        const ext = item.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
        const namedFile =
          file.name && file.name !== 'image.png'
            ? file
            : new File([file], `pasted_image_${Date.now()}.${ext}`, {
                type: file.type || 'image/png',
              });
        files.push(namedFile);
      }
    }
  }
  return files;
}

export function downloadTextFile(
  content: string,
  fileName: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
