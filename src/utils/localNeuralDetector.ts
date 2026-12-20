import type { LocalNeuralPrediction } from '../types/forensics';
import { selectMultiCropVotingRegions } from './pixelForensics';

const PRIMARY_ONNX_MODEL = 'onnx-community/Deep-Fake-Detector-v2-Model-ONNX';
const FALLBACK_ONNX_MODEL = 'onnx-community/ai-image-detection-ONNX';

export interface ClassificationItem {
  label: string;
  score: number;
}

/**
 * Pure mapper translating raw Hugging Face / ONNX image-classification label scores
 * into a calibrated 0–100 AI-generated probability.
 */
export function mapNeuralClassificationToAiScore(
  outputs: ClassificationItem[],
  modelId: string,
  runtimeMs = 0
): LocalNeuralPrediction | undefined {
  if (!Array.isArray(outputs) || outputs.length === 0) return undefined;

  const sorted = [...outputs].sort((a, b) => b.score - a.score);
  const top = sorted[0];
  if (!top || typeof top.score !== 'number') return undefined;

  let fakeProb = 0.5;
  const fakeEntry = sorted.find((item) =>
    /fake|ai|synthetic|generated|deepfake|artificial|spoof/i.test(item.label)
  );
  const realEntry = sorted.find((item) =>
    /real|human|authentic|realism|natural|original/i.test(item.label)
  );

  if (fakeEntry && realEntry) {
    const denom = fakeEntry.score + realEntry.score;
    fakeProb = denom > 0 ? fakeEntry.score / denom : fakeEntry.score;
  } else if (fakeEntry) {
    fakeProb = fakeEntry.score;
  } else if (realEntry) {
    fakeProb = 1 - realEntry.score;
  } else if (top.label === 'LABEL_1') {
    fakeProb = top.score;
  } else if (top.label === 'LABEL_0') {
    fakeProb = 1 - top.score;
  }

  return {
    aiScore: Math.max(1, Math.min(99, Math.round(fakeProb * 100))),
    predictedLabel: top.label,
    confidence: Number(top.score.toFixed(3)),
    modelId,
    runtimeMs: Math.round(runtimeMs),
  };
}

/**
 * Combines multi-crop ONNX neural tile predictions using peak-aware voting
 * (55% highest-suspicion patch + 45% mean score across tiles) so localized
 * AI edits or face-swaps inside large photos remain detectable.
 */
export function aggregateMultiCropNeuralScores(
  predictions: LocalNeuralPrediction[]
): LocalNeuralPrediction | undefined {
  if (!Array.isArray(predictions) || predictions.length === 0) return undefined;
  if (predictions.length === 1) {
    return {
      ...predictions[0],
      tileCount: 1,
      peakTileScore: predictions[0].aiScore,
    };
  }

  const scores = predictions.map((p) => p.aiScore);
  const meanScore = scores.reduce((a, b) => a + b, 0) / scores.length;
  const peakScore = Math.max(...scores);
  const peakPred =
    predictions.find((p) => p.aiScore === peakScore) ?? predictions[0];
  const combined =
    peakScore >= 72
      ? peakScore * 0.55 + meanScore * 0.45
      : meanScore * 0.7 + peakScore * 0.3;

  return {
    aiScore: Math.max(1, Math.min(99, Math.round(combined))),
    predictedLabel: peakPred.predictedLabel,
    confidence: Number(
      (
        predictions.reduce((s, p) => s + p.confidence, 0) / predictions.length
      ).toFixed(3)
    ),
    modelId: peakPred.modelId,
    runtimeMs: Math.round(
      predictions.reduce((s, p) => s + p.runtimeMs, 0)
    ),
    tileCount: predictions.length,
    peakTileScore: peakScore,
  };
}

interface LoadedVisionDetector {
  modelId: string;
  classify: (imageUrl: string) => Promise<LocalNeuralPrediction | undefined>;
}

let cachedDetectorPromise: Promise<LoadedVisionDetector> | null = null;
let detectorReady = false;

export function isLocalNeuralReady(): boolean {
  return detectorReady;
}

export function prewarmLocalNeuralDetector(): void {
  if (typeof window === 'undefined' || cachedDetectorPromise) return;
  void getOrLoadDetector().catch(() => undefined);
}

async function prepareMultiCropInputs(
  imageUrl: string,
  targetSize: number,
  maxCrops = 3
): Promise<string[]> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const regions = selectMultiCropVotingRegions(
        img.naturalWidth,
        img.naturalHeight
      ).slice(0, maxCrops);
      if (regions.length === 0) {
        resolve([imageUrl]);
        return;
      }
      const urls: string[] = [];
      const canvas = document.createElement('canvas');
      canvas.width = targetSize;
      canvas.height = targetSize;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve([imageUrl]);
        return;
      }
      for (const r of regions) {
        ctx.clearRect(0, 0, targetSize, targetSize);
        ctx.drawImage(
          img,
          r.x,
          r.y,
          r.size,
          r.size,
          0,
          0,
          targetSize,
          targetSize
        );
        urls.push(canvas.toDataURL('image/jpeg', 0.85));
      }
      resolve(urls.length > 0 ? urls : [imageUrl]);
    };
    img.onerror = () => resolve([imageUrl]);
    img.src = imageUrl;
  });
}

async function loadVisionModel(modelId: string): Promise<LoadedVisionDetector> {
  const {
    AutoImageProcessor,
    AutoModelForImageClassification,
    RawImage,
    env,
    softmax,
  } = await import('@huggingface/transformers');
  env.allowLocalModels = false;
  env.useBrowserCache = true;

  const [processor, model] = await Promise.all([
    AutoImageProcessor.from_pretrained(modelId),
    AutoModelForImageClassification.from_pretrained(modelId, { dtype: 'q8' }),
  ]);

  const id2label =
    (model.config as unknown as { id2label?: Record<string, string> })?.id2label ||
    {};

  detectorReady = true;

  return {
    modelId,
    classify: async (imageUrl: string) => {
      const startTs = performance.now();
      const tileUrls = await prepareMultiCropInputs(imageUrl, 224, 2);
      const tilePreds: LocalNeuralPrediction[] = [];
      for (const tileUrl of tileUrls) {
        if (tilePreds.length > 0 && performance.now() - startTs > 2200) {
          break;
        }
        const t0 = performance.now();
        const image = await RawImage.fromURL(tileUrl);
        const inputs = await processor(image);
        const output = await model(inputs);
        const logitsTensor = output?.logits;
        const logits = Array.from(logitsTensor?.data as Float32Array | number[]);
        const probs = softmax(logits);
        const items: ClassificationItem[] = probs.map((score, idx) => ({
          label: id2label[String(idx)] || `LABEL_${idx}`,
          score,
        }));
        const pred = mapNeuralClassificationToAiScore(
          items,
          modelId,
          performance.now() - t0
        );
        if (pred) tilePreds.push(pred);
      }
      return aggregateMultiCropNeuralScores(tilePreds);
    },
  };
}

async function getOrLoadDetector(): Promise<LoadedVisionDetector> {
  if (cachedDetectorPromise) return cachedDetectorPromise;

  cachedDetectorPromise = loadVisionModel(PRIMARY_ONNX_MODEL)
    .catch(() => loadVisionModel(FALLBACK_ONNX_MODEL))
    .catch((err) => {
      detectorReady = false;
      cachedDetectorPromise = null;
      throw err;
    });

  return cachedDetectorPromise;
}

/**
 * Runs multi-crop voting using a quantized 224x224 Vision Transformer ONNX AI-detector
 * inside the browser under a strict total wall-clock budget so scans stay fast.
 */
export async function runLocalNeuralDetector(
  imageUrl: string,
  totalBudgetMs = 3800
): Promise<LocalNeuralPrediction | undefined> {
  if (typeof window === 'undefined' || !imageUrl) return undefined;

  try {
    return await Promise.race([
      (async () => {
        const detector = await getOrLoadDetector();
        return detector.classify(imageUrl);
      })(),
      new Promise<never>((_, reject) =>
        window.setTimeout(() => reject(new Error('ONNX total budget exceeded')), totalBudgetMs)
      ),
    ]);
  } catch {
    return undefined;
  }
}
