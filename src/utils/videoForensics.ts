import type { VideoForensicMetrics } from '../types/forensics';

/**
 * Pure deterministic temporal video forensic analyzer:
 * 1. Frame-to-frame Motion Residual map |Frame[t+1] - Frame[t]| (exposes edge boiling & swap seams)
 * 2. Temporal jitter index (spikes in frame-to-frame pixel delta)
 * 3. Lightweight rPPG center/skin chrominance pulse estimation across consecutive frames
 */
export function computeMotionResidualPair(
  frameARgba: Uint8ClampedArray | number[],
  frameBRgba: Uint8ClampedArray | number[],
  width: number,
  height: number,
  amplification = 10
): { residualRgba: Uint8ClampedArray; meanDiff: number } {
  const pixelCount = Math.min(
    width * height,
    Math.floor(Math.min(frameARgba.length, frameBRgba.length) / 4)
  );
  const residualRgba = new Uint8ClampedArray(pixelCount * 4);
  if (pixelCount === 0) {
    return { residualRgba, meanDiff: 0 };
  }

  let sumDiff = 0;
  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    const dr = Math.abs(frameARgba[idx] - frameBRgba[idx]);
    const dg = Math.abs(frameARgba[idx + 1] - frameBRgba[idx + 1]);
    const db = Math.abs(frameARgba[idx + 2] - frameBRgba[idx + 2]);
    const diff = (dr + dg + db) / 3;
    sumDiff += diff;

    const scaled = Math.min(255, Math.round(diff * amplification));
    if (scaled < 48) {
      const t = scaled / 48;
      residualRgba[idx] = Math.round(9 + t * 18);
      residualRgba[idx + 1] = Math.round(11 + t * 90);
      residualRgba[idx + 2] = Math.round(24 + t * 185);
    } else if (scaled < 150) {
      const t = (scaled - 48) / 102;
      residualRgba[idx] = Math.round(27 + t * 228);
      residualRgba[idx + 1] = Math.round(101 - t * 55);
      residualRgba[idx + 2] = Math.round(209 - t * 62);
    } else {
      const t = (scaled - 150) / 105;
      residualRgba[idx] = 255;
      residualRgba[idx + 1] = Math.round(46 + t * 195);
      residualRgba[idx + 2] = Math.round(147 + t * 90);
    }
    residualRgba[idx + 3] = 255;
  }

  return {
    residualRgba,
    meanDiff: Number((sumDiff / pixelCount).toFixed(2)),
  };
}

export function analyzeVideoTemporalMetrics(
  framesRgba: Array<Uint8ClampedArray | number[]>,
  timestampsSec: number[],
  width: number,
  height: number,
  audioSyncCorrelationHint = 'Visual frame cadence checked'
): VideoForensicMetrics {
  const n = framesRgba.length;
  if (n < 2 || width < 8 || height < 8) {
    return {
      burstFrameCount: n,
      meanTemporalDiff: 0,
      temporalJitterIndex: 0,
      rppgPulseStrength: 0,
      rppgDominantBpm: 0,
      audioSyncCorrelationHint,
    };
  }

  const pairDiffs: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const pair = computeMotionResidualPair(framesRgba[i], framesRgba[i + 1], width, height);
    pairDiffs.push(pair.meanDiff);
  }

  const meanTemporalDiff = Number(
    (pairDiffs.reduce((a, b) => a + b, 0) / pairDiffs.length).toFixed(2)
  );
  const diffVar =
    pairDiffs.reduce((a, b) => a + (b - meanTemporalDiff) ** 2, 0) /
    pairDiffs.length;
  const temporalJitterIndex = Number(
    (meanTemporalDiff > 0.05 ? Math.sqrt(diffVar) / meanTemporalDiff : 0).toFixed(3)
  );

  // Lightweight rPPG skin-ROI chrominance pulse check on center portrait box
  const roiSignals: number[] = [];
  const x0 = Math.floor(width * 0.35);
  const x1 = Math.ceil(width * 0.65);
  const y0 = Math.floor(height * 0.22);
  const y1 = Math.ceil(height * 0.58);

  for (let f = 0; f < n; f++) {
    const buf = framesRgba[f];
    let sumG = 0;
    let sumRB = 0;
    let cnt = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const idx = (y * width + x) * 4;
        sumG += buf[idx + 1];
        sumRB += 0.5 * (buf[idx] + buf[idx + 2]);
        cnt++;
      }
    }
    roiSignals.push(cnt > 0 ? (sumG - sumRB) / cnt : 0);
  }

  // Zero-mean normalize signal & search 0.85 Hz .. 2.1 Hz (~51–126 BPM)
  const sigMean = roiSignals.reduce((a, b) => a + b, 0) / roiSignals.length;
  const centered = roiSignals.map((v) => v - sigMean);
  const totalEnergy = centered.reduce((a, b) => a + b * b, 0);

  let bestPower = 0;
  let bestFreqHz = 0;
  const duration = Math.max(
    0.5,
    (timestampsSec[n - 1] ?? n * 0.2) - (timestampsSec[0] ?? 0)
  );
  const dt = duration / Math.max(1, n - 1);

  if (totalEnergy > 1e-6 && n >= 6 && duration >= 0.8) {
    for (let freq = 0.85; freq <= 2.1; freq += 0.1) {
      let cosSum = 0;
      let sinSum = 0;
      for (let k = 0; k < n; k++) {
        const angle = 2 * Math.PI * freq * (k * dt);
        cosSum += centered[k] * Math.cos(angle);
        sinSum += centered[k] * Math.sin(angle);
      }
      const power = (cosSum * cosSum + sinSum * sinSum) / n;
      if (power > bestPower) {
        bestPower = power;
        bestFreqHz = freq;
      }
    }
  }

  const rppgPulseStrength =
    totalEnergy > 1e-6
      ? Number(Math.min(1, bestPower / (totalEnergy / 2)).toFixed(3))
      : 0;
  const rppgDominantBpm = bestFreqHz > 0 ? Math.round(bestFreqHz * 60) : 0;

  return {
    burstFrameCount: n,
    meanTemporalDiff,
    temporalJitterIndex,
    rppgPulseStrength,
    rppgDominantBpm,
    audioSyncCorrelationHint,
  };
}
