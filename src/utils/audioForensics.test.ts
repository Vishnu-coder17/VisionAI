import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzePcmAudio } from './audioForensics';

test('analyzePcmAudio measures waveform peaks, frequency spectrogram, and tonal cutoff', () => {
  const sampleRate = 16000;
  const samples = new Float32Array(2048);
  // 1000 Hz sine wave
  for (let i = 0; i < samples.length; i++) {
    samples[i] = 0.6 * Math.sin((2 * Math.PI * 1000 * i) / sampleRate);
  }

  const metrics = analyzePcmAudio(samples, sampleRate);
  assert.equal(metrics.sampleRate, 16000);
  assert.equal(metrics.waveformPeaks.length, 64);
  assert.equal(metrics.spectrogramColumns.length, 40);
  assert.equal(metrics.spectrogramColumns[0].length, 20);
  assert.ok(metrics.estimatedCutoffHz > 0);
  assert.ok(metrics.silenceRatio < 0.2);
});
