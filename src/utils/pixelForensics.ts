import type {
  CompressionCeilingMetrics,
  ElaMetrics,
  FrequencyForensicMetrics,
  NoiseprintMetrics,
  PixelForensicMetrics,
} from '../types/forensics';

/**
 * Pure deterministic pixel, frequency (2D FFT), noise-residual ("Noiseprint"),
 * ELA, and compression-ceiling analyzer operating on RGBA pixel arrays.
 * Separated from DOM Canvas APIs so all math can be unit-tested in Node.
 */
export function analyzeRgbaPixels(
  rgba: Uint8ClampedArray | number[],
  width: number,
  height: number
): PixelForensicMetrics {
  if (width < 8 || height < 8 || rgba.length < width * height * 4) {
    return {
      sampleWidth: width,
      sampleHeight: height,
      laplacianVariance: 0,
      smoothnessRatio: 0,
      rgbChannelCorrelation: 0,
      patchVarianceSpread: 0,
      localSyntheticSignal: 50,
    };
  }

  const totalPixels = width * height;
  const lum = new Float32Array(totalPixels);

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    sumR += r;
    sumG += g;
    sumB += b;
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }

  const meanR = sumR / totalPixels;
  const meanG = sumG / totalPixels;
  const meanB = sumB / totalPixels;

  let covRG = 0;
  let varR = 0;
  let varG = 0;
  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4;
    const dr = rgba[idx] - meanR;
    const dg = rgba[idx + 1] - meanG;
    covRG += dr * dg;
    varR += dr * dr;
    varG += dg * dg;
  }

  const denom = Math.sqrt(varR * varG);
  const rgbChannelCorrelation =
    denom > 1e-6 ? Number(Math.max(-1, Math.min(1, covRG / denom)).toFixed(3)) : 0;

  let lapSum = 0;
  let lapSqSum = 0;
  let smoothCount = 0;
  let lapCount = 0;

  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const c = lum[row + x];
      const lap =
        lum[row + x - 1] +
        lum[row + x + 1] +
        lum[row - width + x] +
        lum[row + width + x] -
        4 * c;
      lapSum += lap;
      lapSqSum += lap * lap;
      if (Math.abs(lap) < 3.5) {
        smoothCount++;
      }
      lapCount++;
    }
  }

  const lapMean = lapCount > 0 ? lapSum / lapCount : 0;
  const laplacianVariance =
    lapCount > 0
      ? Number(Math.max(0, lapSqSum / lapCount - lapMean * lapMean).toFixed(2))
      : 0;
  const smoothnessRatio =
    lapCount > 0 ? Number((smoothCount / lapCount).toFixed(3)) : 0;

  const patchVariances: number[] = [];
  for (let py = 0; py + 8 <= height; py += 8) {
    for (let px = 0; px + 8 <= width; px += 8) {
      let pSum = 0;
      let pSqSum = 0;
      for (let dy = 0; dy < 8; dy++) {
        const rowOffset = (py + dy) * width + px;
        for (let dx = 0; dx < 8; dx++) {
          const val = lum[rowOffset + dx];
          pSum += val;
          pSqSum += val * val;
        }
      }
      const pMean = pSum / 64;
      patchVariances.push(Math.max(0, pSqSum / 64 - pMean * pMean));
    }
  }

  let patchVarianceSpread = 0;
  if (patchVariances.length > 0) {
    const pvMean =
      patchVariances.reduce((a, b) => a + b, 0) / patchVariances.length;
    const pvVar =
      patchVariances.reduce((a, b) => a + (b - pvMean) ** 2, 0) /
      patchVariances.length;
    patchVarianceSpread = Number(Math.sqrt(pvVar).toFixed(2));
  }

  let signal = 45;
  if (smoothnessRatio > 0.65) signal += 18;
  else if (smoothnessRatio < 0.28) signal -= 16;

  if (laplacianVariance < 120) signal += 14;
  else if (laplacianVariance > 850) signal -= 14;

  if (Math.abs(rgbChannelCorrelation) > 0.94) signal += 8;
  if (patchVarianceSpread < 250) signal += 8;

  const localSyntheticSignal = Math.max(5, Math.min(95, Math.round(signal)));

  return {
    sampleWidth: width,
    sampleHeight: height,
    laplacianVariance,
    smoothnessRatio,
    rgbChannelCorrelation,
    patchVarianceSpread,
    localSyntheticSignal,
  };
}

/**
 * Computes an Error Level Analysis (ELA) false-color heatmap between an original
 * RGBA buffer and a JPEG-recompressed RGBA buffer of identical length.
 */
export function computeElaHeatmapRgba(
  originalRgba: Uint8ClampedArray | number[],
  recompressedRgba: Uint8ClampedArray | number[],
  amplification = 16
): { heatmapRgba: Uint8ClampedArray; metrics: ElaMetrics } {
  const pixelCount = Math.floor(
    Math.min(originalRgba.length, recompressedRgba.length) / 4
  );
  const heatmapRgba = new Uint8ClampedArray(pixelCount * 4);

  if (pixelCount === 0) {
    return {
      heatmapRgba,
      metrics: { meanError: 0, maxError: 0, highAnomalyRatio: 0 },
    };
  }

  let sumDiff = 0;
  let maxDiff = 0;
  let highAnomalyCount = 0;

  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    const dr = Math.abs(originalRgba[idx] - recompressedRgba[idx]);
    const dg = Math.abs(originalRgba[idx + 1] - recompressedRgba[idx + 1]);
    const db = Math.abs(originalRgba[idx + 2] - recompressedRgba[idx + 2]);
    const rawDiff = (dr + dg + db) / 3;

    sumDiff += rawDiff;
    if (rawDiff > maxDiff) maxDiff = rawDiff;
    if (rawDiff >= 9) highAnomalyCount++;

    const scaled = Math.min(255, Math.round(rawDiff * amplification));
    let r = 0;
    let g = 0;
    let b = 0;

    if (scaled < 64) {
      const t = scaled / 64;
      r = Math.round(10 + t * 30);
      g = Math.round(12 + t * 50);
      b = Math.round(28 + t * 140);
    } else if (scaled < 160) {
      const t = (scaled - 64) / 96;
      r = Math.round(40 + t * 215);
      g = Math.round(62 + t * 68);
      b = Math.round(168 - t * 125);
    } else {
      const t = (scaled - 160) / 95;
      r = 255;
      g = Math.round(130 - t * 80 + t * 125);
      b = Math.round(43 + t * 165);
    }

    heatmapRgba[idx] = Math.max(0, Math.min(255, r));
    heatmapRgba[idx + 1] = Math.max(0, Math.min(255, g));
    heatmapRgba[idx + 2] = Math.max(0, Math.min(255, b));
    heatmapRgba[idx + 3] = 255;
  }

  return {
    heatmapRgba,
    metrics: {
      meanError: Number((sumDiff / pixelCount).toFixed(2)),
      maxError: Number(maxDiff.toFixed(2)),
      highAnomalyRatio: Number((highAnomalyCount / pixelCount).toFixed(3)),
    },
  };
}

/**
 * Extracts a High-Pass Sensor Noise Residual ("Noiseprint") map by subtracting
 * a 3x3 box-smoothed estimate from each RGB channel and amplifying 14x around mid-gray.
 * Exposes unnatural smooth patches, AI upsampler checkerboards, or missing CMOS grain.
 */
export function computeNoiseprintRgba(
  rgba: Uint8ClampedArray | number[],
  width: number,
  height: number,
  amplification = 14
): { noiseRgba: Uint8ClampedArray; metrics: NoiseprintMetrics } {
  const pixelCount = width * height;
  const noiseRgba = new Uint8ClampedArray(pixelCount * 4);

  if (width < 8 || height < 8 || rgba.length < pixelCount * 4) {
    return {
      noiseRgba,
      metrics: {
        noiseUniformity: 0,
        chromaticNoiseSpread: 0,
        noiseSyntheticSignal: 50,
      },
    };
  }

  let lumVarSum = 0;
  let chromaDiffSum = 0;
  let validCount = 0;
  const patchEnergies: number[] = [];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      if (x === 0 || x === width - 1 || y === 0 || y === height - 1) {
        noiseRgba[idx] = 128;
        noiseRgba[idx + 1] = 128;
        noiseRgba[idx + 2] = 128;
        noiseRgba[idx + 3] = 255;
        continue;
      }

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nIdx = ((y + dy) * width + (x + dx)) * 4;
          sumR += rgba[nIdx];
          sumG += rgba[nIdx + 1];
          sumB += rgba[nIdx + 2];
        }
      }

      const resR = rgba[idx] - sumR / 9;
      const resG = rgba[idx + 1] - sumG / 9;
      const resB = rgba[idx + 2] - sumB / 9;

      noiseRgba[idx] = Math.max(0, Math.min(255, Math.round(128 + resR * amplification)));
      noiseRgba[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + resG * amplification)));
      noiseRgba[idx + 2] = Math.max(0, Math.min(255, Math.round(128 + resB * amplification)));
      noiseRgba[idx + 3] = 255;

      const lumRes = 0.299 * resR + 0.587 * resG + 0.114 * resB;
      lumVarSum += lumRes * lumRes;
      chromaDiffSum += Math.abs(resR - resG) + Math.abs(resG - resB);
      validCount++;
    }
  }

  for (let py = 1; py + 16 < height; py += 16) {
    for (let px = 1; px + 16 < width; px += 16) {
      let e = 0;
      for (let dy = 0; dy < 16; dy++) {
        for (let dx = 0; dx < 16; dx++) {
          const idx = ((py + dy) * width + (px + dx)) * 4;
          const d = noiseRgba[idx] - 128;
          e += d * d;
        }
      }
      patchEnergies.push(e / 256);
    }
  }

  let noiseUniformity = 0;
  if (patchEnergies.length > 1) {
    const meanE = patchEnergies.reduce((a, b) => a + b, 0) / patchEnergies.length;
    const varE =
      patchEnergies.reduce((a, b) => a + (b - meanE) ** 2, 0) /
      patchEnergies.length;
    const cv = meanE > 1e-4 ? Math.sqrt(varE) / meanE : 0;
    noiseUniformity = Number(Math.max(0, Math.min(1, 1 - cv * 0.45)).toFixed(3));
  }

  const chromaticNoiseSpread =
    validCount > 0 ? Number((chromaDiffSum / validCount).toFixed(2)) : 0;
  const rmsNoise = validCount > 0 ? Math.sqrt(lumVarSum / validCount) : 0;

  let signal = 46;
  if (rmsNoise < 1.2) signal += 18;
  else if (rmsNoise > 4.5) signal -= 12;

  if (chromaticNoiseSpread < 1.4) signal += 14;
  else if (chromaticNoiseSpread > 4.2) signal -= 10;

  if (noiseUniformity < 0.35) signal += 10;

  return {
    noiseRgba,
    metrics: {
      noiseUniformity,
      chromaticNoiseSpread,
      noiseSyntheticSignal: Math.max(5, Math.min(95, Math.round(signal))),
    },
  };
}

function fft1dRadix2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      const ti = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = tr;
      im[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (-2 * Math.PI) / len;
    const wStepR = Math.cos(angle);
    const wStepI = Math.sin(angle);

    for (let i = 0; i < n; i += len) {
      let wr = 1;
      let wi = 0;
      for (let k = 0; k < half; k++) {
        const evenIdx = i + k;
        const oddIdx = evenIdx + half;
        const tR = wr * re[oddIdx] - wi * im[oddIdx];
        const tI = wr * im[oddIdx] + wi * re[oddIdx];

        re[oddIdx] = re[evenIdx] - tR;
        im[oddIdx] = im[evenIdx] - tI;
        re[evenIdx] += tR;
        im[evenIdx] += tI;

        const nextWr = wr * wStepR - wi * wStepI;
        wi = wr * wStepI + wi * wStepR;
        wr = nextWr;
      }
    }
  }
}

/**
 * Computes a centered 2D FFT Magnitude Spectrum on a power-of-two square grayscale patch
 * (default 128x128), measuring high-frequency roll-off and periodic generative peaks.
 */
export function compute2dFftSpectrum(
  rgba: Uint8ClampedArray | number[],
  width: number,
  height: number,
  fftSize = 128
): { fftRgba: Uint8ClampedArray; size: number; metrics: FrequencyForensicMetrics } {
  const n = fftSize;
  const fftRgba = new Uint8ClampedArray(n * n * 4);

  if (width < 8 || height < 8 || rgba.length < width * height * 4) {
    return {
      fftRgba,
      size: n,
      metrics: {
        highFreqRollOffRatio: 0,
        periodicPeakScore: 0,
        radialSlope: 0,
        fftSyntheticSignal: 50,
      },
    };
  }

  const realGrid = new Float64Array(n * n);
  const imagGrid = new Float64Array(n * n);

  // Sample & apply 2D Hann window to suppress boundary cross artifacts
  let meanLum = 0;
  for (let y = 0; y < n; y++) {
    const sy = Math.min(height - 1, Math.floor((y / n) * height));
    const wy = 0.5 * (1 - Math.cos((2 * Math.PI * y) / (n - 1)));
    for (let x = 0; x < n; x++) {
      const sx = Math.min(width - 1, Math.floor((x / n) * width));
      const wx = 0.5 * (1 - Math.cos((2 * Math.PI * x) / (n - 1)));
      const idx = (sy * width + sx) * 4;
      const lum = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
      const v = lum * wx * wy;
      realGrid[y * n + x] = v;
      meanLum += v;
    }
  }
  meanLum /= n * n;
  for (let i = 0; i < n * n; i++) {
    realGrid[i] -= meanLum;
  }

  // Row FFTs
  const rowRe = new Float64Array(n);
  const rowIm = new Float64Array(n);
  for (let y = 0; y < n; y++) {
    const rowOff = y * n;
    for (let x = 0; x < n; x++) {
      rowRe[x] = realGrid[rowOff + x];
      rowIm[x] = 0;
    }
    fft1dRadix2(rowRe, rowIm);
    for (let x = 0; x < n; x++) {
      realGrid[rowOff + x] = rowRe[x];
      imagGrid[rowOff + x] = rowIm[x];
    }
  }

  // Column FFTs
  const colRe = new Float64Array(n);
  const colIm = new Float64Array(n);
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      const idx = y * n + x;
      colRe[y] = realGrid[idx];
      colIm[y] = imagGrid[idx];
    }
    fft1dRadix2(colRe, colIm);
    for (let y = 0; y < n; y++) {
      const idx = y * n + x;
      realGrid[idx] = colRe[y];
      imagGrid[idx] = colIm[y];
    }
  }

  // Shift DC to center & compute log magnitude
  const half = n >> 1;
  const logMag = new Float64Array(n * n);
  let maxLog = 1e-6;
  let lowEnergy = 0;
  let highEnergy = 0;
  let lowCount = 0;
  let highCount = 0;

  const ringSum = new Float64Array(half);
  const ringCount = new Int32Array(half);

  for (let y = 0; y < n; y++) {
    const sy = (y + half) % n;
    const dy = sy - half;
    for (let x = 0; x < n; x++) {
      const sx = (x + half) % n;
      const dx = sx - half;
      const srcIdx = y * n + x;
      const dstIdx = sy * n + sx;
      const mag = Math.hypot(realGrid[srcIdx], imagGrid[srcIdx]);
      const lm = Math.log1p(mag);
      logMag[dstIdx] = lm;
      if (lm > maxLog) maxLog = lm;

      const r = Math.hypot(dx, dy);
      const rInt = Math.min(half - 1, Math.floor(r));
      if (r >= 2) {
        ringSum[rInt] += lm;
        ringCount[rInt]++;
      }
      if (r >= 3 && r <= half * 0.25) {
        lowEnergy += lm;
        lowCount++;
      } else if (r >= half * 0.55 && r <= half * 0.95) {
        highEnergy += lm;
        highCount++;
      }
    }
  }

  // Measure periodic spikes above local radial average (GAN/diffusion grid artifacts)
  let spikeExcess = 0;
  let outerPixels = 0;
  for (let sy = 0; sy < n; sy++) {
    const dy = sy - half;
    for (let sx = 0; sx < n; sx++) {
      const dx = sx - half;
      const r = Math.hypot(dx, dy);
      if (r < 6 || r > half * 0.95) continue;
      // Ignore horizontal/vertical axis cross (dx===0 or dy===0) from edge clamping
      if (Math.abs(dx) <= 1 || Math.abs(dy) <= 1) continue;
      const rInt = Math.min(half - 1, Math.floor(r));
      const ringAvg = ringCount[rInt] > 0 ? ringSum[rInt] / ringCount[rInt] : 0;
      const lm = logMag[sy * n + sx];
      if (ringAvg > 0 && lm > ringAvg * 1.38) {
        spikeExcess += (lm - ringAvg * 1.38) / ringAvg;
      }
      outerPixels++;
    }
  }

  // Render centered FFT spectrum in cyan-pink-orange forensic palette
  for (let i = 0; i < n * n; i++) {
    const norm = Math.max(0, Math.min(1, logMag[i] / maxLog));
    const idx = i * 4;
    if (norm < 0.45) {
      const t = norm / 0.45;
      fftRgba[idx] = Math.round(8 + t * 24);
      fftRgba[idx + 1] = Math.round(12 + t * 145);
      fftRgba[idx + 2] = Math.round(28 + t * 210);
    } else if (norm < 0.78) {
      const t = (norm - 0.45) / 0.33;
      fftRgba[idx] = Math.round(32 + t * 223);
      fftRgba[idx + 1] = Math.round(157 - t * 110);
      fftRgba[idx + 2] = Math.round(238 - t * 90);
    } else {
      const t = (norm - 0.78) / 0.22;
      fftRgba[idx] = 255;
      fftRgba[idx + 1] = Math.round(47 + t * 195);
      fftRgba[idx + 2] = Math.round(148 + t * 90);
    }
    fftRgba[idx + 3] = 255;
  }

  const avgLow = lowCount > 0 ? lowEnergy / lowCount : 1;
  const avgHigh = highCount > 0 ? highEnergy / highCount : 0;
  const highFreqRollOffRatio = Number(Math.max(0, avgHigh / Math.max(1e-4, avgLow)).toFixed(3));
  const periodicPeakScore =
    outerPixels > 0 ? Number(Math.min(100, (spikeExcess / outerPixels) * 600).toFixed(1)) : 0;

  const innerRingAvg = ringCount[4] > 0 ? ringSum[4] / ringCount[4] : avgLow;
  const outerRingAvg =
    ringCount[Math.floor(half * 0.8)] > 0
      ? ringSum[Math.floor(half * 0.8)] / ringCount[Math.floor(half * 0.8)]
      : avgHigh;
  const radialSlope = Number((innerRingAvg - outerRingAvg).toFixed(2));

  let signal = 45;
  if (highFreqRollOffRatio < 0.48) signal += 18;
  else if (highFreqRollOffRatio > 0.72) signal -= 12;

  if (periodicPeakScore >= 12) signal += 20;
  else if (periodicPeakScore >= 5) signal += 10;

  if (radialSlope > 3.6) signal += 10;

  return {
    fftRgba,
    size: n,
    metrics: {
      highFreqRollOffRatio,
      periodicPeakScore,
      radialSlope,
      fftSyntheticSignal: Math.max(5, Math.min(95, Math.round(signal))),
    },
  };
}

/**
 * Estimates 8x8 JPEG block-boundary discontinuity and evidence quality ceiling.
 * Prevents false certainty when images have been heavily crushed by social media recompression.
 */
export function estimateCompressionCeiling(
  rgba: Uint8ClampedArray | number[],
  width: number,
  height: number,
  elaMeanError?: number
): CompressionCeilingMetrics {
  if (width < 24 || height < 24 || rgba.length < width * height * 4) {
    return {
      blockinessRatio: 0,
      effectiveQualityScore: 70,
      evidenceGrade: 'Moderate Compression',
      ceilingNote: 'Image resolution too small for strong sensor-level pixel grading.',
    };
  }

  const lum = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    return 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
  };

  let boundaryDiff = 0;
  let boundaryCount = 0;
  let interiorDiff = 0;
  let interiorCount = 0;

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const dx = Math.abs(lum(x, y) - lum(x - 1, y));
      const dy = Math.abs(lum(x, y) - lum(x, y - 1));
      if (x % 8 === 0) {
        boundaryDiff += dx;
        boundaryCount++;
      } else {
        interiorDiff += dx;
        interiorCount++;
      }
      if (y % 8 === 0) {
        boundaryDiff += dy;
        boundaryCount++;
      } else {
        interiorDiff += dy;
        interiorCount++;
      }
    }
  }

  const avgBoundary = boundaryCount > 0 ? boundaryDiff / boundaryCount : 0;
  const avgInterior = interiorCount > 0 ? interiorDiff / interiorCount : 0;
  const blockinessRatio = Number(
    (avgBoundary / Math.max(0.5, avgInterior)).toFixed(3)
  );

  let quality = 92;
  if (blockinessRatio > 1.35) quality -= 42;
  else if (blockinessRatio > 1.15) quality -= 24;
  else if (blockinessRatio > 1.05) quality -= 10;

  if (Math.max(width, height) < 512) quality -= 15;
  if (typeof elaMeanError === 'number' && elaMeanError > 8.5) quality -= 12;

  const effectiveQualityScore = Math.max(15, Math.min(99, Math.round(quality)));
  const evidenceGrade: CompressionCeilingMetrics['evidenceGrade'] =
    effectiveQualityScore >= 75
      ? 'High Fidelity'
      : effectiveQualityScore >= 48
      ? 'Moderate Compression'
      : 'Heavily Recompressed';

  const ceilingNote =
    evidenceGrade === 'High Fidelity'
      ? 'High-frequency micro-textures & grain are cleanly preserved for inspection.'
      : evidenceGrade === 'Moderate Compression'
      ? 'Moderate social/JPEG compression detected; rely more on scene physics & geometry than faint noise.'
      : 'Heavy recompression or low resolution stripped fine sensor noise—treat pixel scores cautiously.';

  return {
    blockinessRatio,
    effectiveQualityScore,
    evidenceGrade,
    ceilingNote,
  };
}

/**
 * Finds the top high-variance / high-ELA-anomaly square tile coordinates in an image
 * so the browser can extract 1:1 native-resolution Smart ROI Crops.
 */
export function selectSmartCropRegions(
  width: number,
  height: number,
  elaHeatmapRgba?: Uint8ClampedArray,
  elaWidth?: number,
  elaHeight?: number,
  cropSize = 384
): Array<{ label: string; x: number; y: number; width: number; height: number }> {
  if (width < 120 || height < 120) return [];
  const size = Math.min(cropSize, width, height);

  // Region 1: Upper-center / face-portrait focal patch
  const centerCx = Math.round(Math.max(0, (width - size) / 2));
  const upperCy = Math.round(Math.max(0, Math.min(height - size, height * 0.22)));
  const regions: Array<{
    label: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }> = [
    {
      label: 'Center / Subject 1:1',
      x: centerCx,
      y: upperCy,
      width: size,
      height: size,
    },
  ];

  // Region 2: Highest ELA anomaly hotspot far enough from Region 1
  if (elaHeatmapRgba && elaWidth && elaHeight && elaWidth >= 16 && elaHeight >= 16) {
    let bestX = 0;
    let bestY = 0;
    let bestScore = -1;

    const gridCols = 4;
    const gridRows = 4;
    for (let gy = 0; gy < gridRows; gy++) {
      for (let gx = 0; gx < gridCols; gx++) {
        const startX = Math.floor((gx / gridCols) * elaWidth);
        const endX = Math.floor(((gx + 1) / gridCols) * elaWidth);
        const startY = Math.floor((gy / gridRows) * elaHeight);
        const endY = Math.floor(((gy + 1) / gridRows) * elaHeight);

        let sum = 0;
        let cnt = 0;
        for (let py = startY; py < endY; py++) {
          for (let px = startX; px < endX; px++) {
            const idx = (py * elaWidth + px) * 4;
            sum += elaHeatmapRgba[idx] + elaHeatmapRgba[idx + 1] * 0.5;
            cnt++;
          }
        }
        const avg = cnt > 0 ? sum / cnt : 0;

        const mappedX = Math.round(
          Math.max(0, Math.min(width - size, ((gx + 0.5) / gridCols) * width - size / 2))
        );
        const mappedY = Math.round(
          Math.max(0, Math.min(height - size, ((gy + 0.5) / gridRows) * height - size / 2))
        );
        const dist = Math.hypot(mappedX - centerCx, mappedY - upperCy);
        if (dist > size * 0.4 && avg > bestScore) {
          bestScore = avg;
          bestX = mappedX;
          bestY = mappedY;
        }
      }
    }

    if (bestScore > 0) {
      regions.push({
        label: 'ELA Hotspot 1:1',
        x: bestX,
        y: bestY,
        width: size,
        height: size,
      });
    }
  }

  return regions;
}

/**
 * Pure offline YCbCr skin-tone density locator that finds the primary face/skin
 * portrait cluster so VisionAI can inspect 1:1 skin pores, eyes, and lighting physics.
 */
export function detectSkinFocusCrop(
  rgba: Uint8ClampedArray | number[],
  sampleWidth: number,
  sampleHeight: number,
  fullWidth: number,
  fullHeight: number,
  cropSize = 320
): { label: string; x: number; y: number; width: number; height: number } | null {
  if (
    sampleWidth < 24 ||
    sampleHeight < 24 ||
    fullWidth < 120 ||
    fullHeight < 120 ||
    rgba.length < sampleWidth * sampleHeight * 4
  ) {
    return null;
  }

  const grid = 6;
  let bestScore = 0;
  let bestGx = 0;
  let bestGy = 0;

  for (let gy = 0; gy < grid; gy++) {
    for (let gx = 0; gx < grid; gx++) {
      const startX = Math.floor((gx / grid) * sampleWidth);
      const endX = Math.floor(((gx + 1) / grid) * sampleWidth);
      const startY = Math.floor((gy / grid) * sampleHeight);
      const endY = Math.floor(((gy + 1) / grid) * sampleHeight);

      let skinCount = 0;
      let total = 0;
      for (let py = startY; py < endY; py++) {
        for (let px = startX; px < endX; px++) {
          const idx = (py * sampleWidth + px) * 4;
          const r = rgba[idx];
          const g = rgba[idx + 1];
          const b = rgba[idx + 2];
          const y = 0.299 * r + 0.587 * g + 0.114 * b;
          const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
          const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
          if (y > 65 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) {
            skinCount++;
          }
          total++;
        }
      }
      const ratio = total > 0 ? skinCount / total : 0;
      // Slightly prefer upper-half cells where portraits/faces appear
      const upperBias = gy <= 3 ? 1.15 : 0.9;
      const weighted = ratio * upperBias;
      if (ratio >= 0.08 && weighted > bestScore) {
        bestScore = weighted;
        bestGx = gx;
        bestGy = gy;
      }
    }
  }

  if (bestScore <= 0) return null;

  const size = Math.min(cropSize, fullWidth, fullHeight);
  const cx = ((bestGx + 0.5) / grid) * fullWidth;
  const cy = ((bestGy + 0.5) / grid) * fullHeight;
  const x = Math.round(Math.max(0, Math.min(fullWidth - size, cx - size / 2)));
  const y = Math.round(Math.max(0, Math.min(fullHeight - size, cy - size / 2)));

  return {
    label: 'Face / Skin Micro-Detail 1:1',
    x,
    y,
    width: size,
    height: size,
  };
}

/**
 * Generates up to 5 spatial crop tiles (Center + 4 quadrants) for multi-crop
 * neural voting on high-resolution images so localized edits can't hide.
 */
export function selectMultiCropVotingRegions(
  width: number,
  height: number
): Array<{ x: number; y: number; size: number }> {
  const minSide = Math.min(width, height);
  if (minSide <= 0) return [];
  if (Math.max(width, height) <= 480) {
    return [
      {
        x: Math.max(0, Math.floor((width - minSide) / 2)),
        y: Math.max(0, Math.floor((height - minSide) / 2)),
        size: minSide,
      },
    ];
  }

  const tile = Math.max(224, Math.min(Math.floor(minSide * 0.65), minSide));
  const maxX = Math.max(0, width - tile);
  const maxY = Math.max(0, height - tile);

  return [
    { x: Math.floor(maxX / 2), y: Math.floor(maxY / 2), size: tile },
    { x: 0, y: 0, size: tile },
    { x: maxX, y: 0, size: tile },
    { x: 0, y: maxY, size: tile },
    { x: maxX, y: maxY, size: tile },
  ];
}
