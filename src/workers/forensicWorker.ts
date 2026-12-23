import type {
  CompressionCeilingMetrics,
  ElaMetrics,
  FrequencyForensicMetrics,
  NoiseprintMetrics,
  PixelForensicMetrics,
  SmartCropPatch,
} from '../types/forensics';
import {
  analyzeRgbaPixels,
  compute2dFftSpectrum,
  computeElaHeatmapRgba,
  computeNoiseprintRgba,
  detectSkinFocusCrop,
  estimateCompressionCeiling,
  selectSmartCropRegions,
} from '../utils/pixelForensics';

export interface ForensicWorkerRequest {
  id: number;
  sampleBuffer: ArrayBuffer;
  sampleWidth: number;
  sampleHeight: number;
  naturalWidth: number;
  naturalHeight: number;
  elaOrigBuffer?: ArrayBuffer;
  elaRecompBuffer?: ArrayBuffer;
  elaWidth: number;
  elaHeight: number;
}

export interface ForensicWorkerResponse {
  id: number;
  pixelMetrics?: PixelForensicMetrics;
  frequencyMetrics?: FrequencyForensicMetrics;
  fftBuffer?: ArrayBuffer;
  fftSize?: number;
  noiseprintMetrics?: NoiseprintMetrics;
  noiseBuffer?: ArrayBuffer;
  noiseWidth?: number;
  noiseHeight?: number;
  elaMetrics?: ElaMetrics;
  elaBuffer?: ArrayBuffer;
  elaWidth?: number;
  elaHeight?: number;
  compressionCeiling?: CompressionCeilingMetrics;
  regions: Array<Omit<SmartCropPatch, 'dataUrl'>>;
  error?: string;
}

self.onmessage = (event: MessageEvent<ForensicWorkerRequest>) => {
  const {
    id,
    sampleBuffer,
    sampleWidth,
    sampleHeight,
    naturalWidth,
    naturalHeight,
    elaOrigBuffer,
    elaRecompBuffer,
    elaWidth,
    elaHeight,
  } = event.data;

  try {
    const sampleRgba = new Uint8ClampedArray(sampleBuffer);
    const pixelMetrics = analyzeRgbaPixels(sampleRgba, sampleWidth, sampleHeight);

    const fft = compute2dFftSpectrum(sampleRgba, sampleWidth, sampleHeight, 128);
    const noise = computeNoiseprintRgba(sampleRgba, sampleWidth, sampleHeight, 14);

    let elaMetrics: ElaMetrics | undefined;
    let elaHeatmapBuf: Uint8ClampedArray | undefined;
    if (elaOrigBuffer && elaRecompBuffer && elaWidth > 0 && elaHeight > 0) {
      const origPixels = new Uint8ClampedArray(elaOrigBuffer);
      const recompPixels = new Uint8ClampedArray(elaRecompBuffer);
      const ela = computeElaHeatmapRgba(origPixels, recompPixels, 18);
      elaMetrics = ela.metrics;
      elaHeatmapBuf = ela.heatmapRgba;
    }

    const compressionCeiling = estimateCompressionCeiling(
      sampleRgba,
      sampleWidth,
      sampleHeight,
      elaMetrics?.meanError
    );

    const regions = selectSmartCropRegions(
      naturalWidth,
      naturalHeight,
      elaHeatmapBuf,
      elaWidth,
      elaHeight,
      360
    );

    const skinCrop = detectSkinFocusCrop(
      sampleRgba,
      sampleWidth,
      sampleHeight,
      naturalWidth,
      naturalHeight,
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

    const fftCopy = fft.fftRgba.buffer.slice(0) as ArrayBuffer;
    const noiseCopy = noise.noiseRgba.buffer.slice(0) as ArrayBuffer;
    const elaCopy = elaHeatmapBuf ? (elaHeatmapBuf.buffer.slice(0) as ArrayBuffer) : undefined;

    const transferList: Transferable[] = [fftCopy, noiseCopy];
    if (elaCopy) transferList.push(elaCopy);

    const response: ForensicWorkerResponse = {
      id,
      pixelMetrics,
      frequencyMetrics: fft.metrics,
      fftBuffer: fftCopy,
      fftSize: fft.size,
      noiseprintMetrics: noise.metrics,
      noiseBuffer: noiseCopy,
      noiseWidth: sampleWidth,
      noiseHeight: sampleHeight,
      elaMetrics,
      elaBuffer: elaCopy,
      elaWidth: elaCopy ? elaWidth : undefined,
      elaHeight: elaCopy ? elaHeight : undefined,
      compressionCeiling,
      regions,
    };

    type WorkerPostScope = {
      postMessage: (message: ForensicWorkerResponse, transfer?: Transferable[]) => void;
    };
    (self as unknown as WorkerPostScope).postMessage(response, transferList);
  } catch (err: unknown) {
    const response: ForensicWorkerResponse = {
      id,
      regions: [],
      error: err instanceof Error ? err.message : 'Forensic worker computation failed.',
    };
    (self as unknown as { postMessage: (message: ForensicWorkerResponse) => void }).postMessage(
      response
    );
  }
};
