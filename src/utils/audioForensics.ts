import type { AudioForensicMetrics } from '../types/forensics';

/**
 * Pure deterministic PCM audio waveform & spectral analyzer operating on mono
 * Float32 samples without Web Audio DOM dependencies.
 * Computes amplitude peaks, a 48x20 spectrogram matrix, estimated upper frequency
 * cutoff, spectral flatness, and silence ratio.
 */
export function analyzePcmAudio(
  samples: Float32Array | number[],
  sampleRate: number,
  durationSeconds?: number
): AudioForensicMetrics {
  const safeRate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 44100;
  const total = samples.length;
  const computedDuration =
    typeof durationSeconds === 'number' && Number.isFinite(durationSeconds)
      ? durationSeconds
      : total / safeRate;

  const numPeaks = 64;
  const waveformPeaks: number[] = [];

  if (total === 0) {
    return {
      sampleRate: safeRate,
      durationSeconds: 0,
      waveformPeaks: new Array(numPeaks).fill(0),
      spectrogramColumns: [],
      estimatedCutoffHz: 0,
      spectralFlatness: 0,
      silenceRatio: 1,
    };
  }

  const peakStep = Math.max(1, Math.floor(total / numPeaks));
  let silentCount = 0;

  for (let i = 0; i < total; i++) {
    if (Math.abs(samples[i]) < 0.005) silentCount++;
  }

  for (let b = 0; b < numPeaks; b++) {
    const start = Math.min(total - 1, b * peakStep);
    const end = Math.min(total, start + peakStep);
    let maxAmp = 0;
    for (let i = start; i < end; i++) {
      const a = Math.abs(samples[i]);
      if (a > maxAmp) maxAmp = a;
    }
    waveformPeaks.push(Number(Math.min(1, maxAmp).toFixed(3)));
  }

  // Compute compact DFT spectrogram (40 time slices x 20 frequency bands)
  const timeSlices = 40;
  const freqBands = 20;
  const fftWindow = 128; // Higher frequency resolution for vocal harmonics
  const spectrogramColumns: number[][] = [];
  const bandTotals = new Float64Array(freqBands);

  for (let t = 0; t < timeSlices; t++) {
    const center = Math.floor(((t + 0.5) / timeSlices) * Math.max(1, total - fftWindow));
    const sliceBands: number[] = [];

    for (let k = 1; k <= freqBands; k++) {
      let re = 0;
      let im = 0;
      const angleFactor = (2 * Math.PI * k) / fftWindow;
      for (let n = 0; n < fftWindow; n++) {
        const idx = center + n;
        const sample = idx < total ? samples[idx] : 0;
        // Hann window reduces spectral leakage
        const hann = 0.5 * (1 - Math.cos((2 * Math.PI * n) / (fftWindow - 1)));
        const windowed = sample * hann;
        const angle = angleFactor * n;
        re += windowed * Math.cos(angle);
        im -= windowed * Math.sin(angle);
      }
      const mag = Math.sqrt(re * re + im * im) / (fftWindow * 0.5);
      // Log compression for readable spectrogram intensities [0..1]
      const logMag = Math.min(1, Math.log1p(mag * 28) / Math.log1p(28));
      sliceBands.push(Number(logMag.toFixed(3)));
      bandTotals[k - 1] += mag;
    }
    spectrogramColumns.push(sliceBands);
  }

  // Estimate frequency rolloff / cutoff where energy drops below 8% of peak band energy
  let peakBandEnergy = 0;
  for (let k = 0; k < freqBands; k++) {
    if (bandTotals[k] > peakBandEnergy) peakBandEnergy = bandTotals[k];
  }
  let highestActiveBand = 1;
  const binHz = safeRate / fftWindow;

  if (peakBandEnergy > 1e-6) {
    for (let k = freqBands - 1; k >= 0; k--) {
      if (bandTotals[k] >= peakBandEnergy * 0.08) {
        highestActiveBand = k + 1;
        break;
      }
    }
  }
  const estimatedCutoffHz = Math.round(highestActiveBand * binHz);

  // Spectral flatness = geometric mean / arithmetic mean of band magnitudes
  let sumMag = 0;
  let sumLog = 0;
  const eps = 1e-7;
  for (let k = 0; k < freqBands; k++) {
    const avg = bandTotals[k] / timeSlices + eps;
    sumMag += avg;
    sumLog += Math.log(avg);
  }
  const arithMean = sumMag / freqBands;
  const geomMean = Math.exp(sumLog / freqBands);
  const spectralFlatness =
    arithMean > eps ? Number(Math.min(1, geomMean / arithMean).toFixed(3)) : 0;

  return {
    sampleRate: Math.round(safeRate),
    durationSeconds: Number(computedDuration.toFixed(2)),
    waveformPeaks,
    spectrogramColumns,
    estimatedCutoffHz,
    spectralFlatness,
    silenceRatio: Number((silentCount / total).toFixed(3)),
  };
}
