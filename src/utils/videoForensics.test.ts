import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeVideoTemporalMetrics,
  computeMotionResidualPair,
} from './videoForensics';

test('computeMotionResidualPair computes zero diff on static frames and highlights edge motion', () => {
  const w = 16;
  const h = 16;
  const frameA = new Uint8ClampedArray(w * h * 4).fill(120);
  const frameB = new Uint8ClampedArray(w * h * 4).fill(120);

  const staticPair = computeMotionResidualPair(frameA, frameB, w, h);
  assert.equal(staticPair.meanDiff, 0);

  for (let i = 0; i < 32; i++) {
    frameB[i * 4] = 200; // 80 diff on R -> ~26.7 pixel avg
  }
  const movingPair = computeMotionResidualPair(frameA, frameB, w, h);
  assert.ok(movingPair.meanDiff > 2);
  assert.equal(movingPair.residualRgba.length, w * h * 4);
});

test('analyzeVideoTemporalMetrics measures rPPG pulse frequency and temporal jitter across burst frames', () => {
  const w = 24;
  const h = 24;
  const frameCount = 10;
  const dt = 0.25; // 4 fps over 2.25s -> 1.2 Hz pulse ~ 72 BPM
  const timestamps = Array.from({ length: frameCount }, (_, i) => i * dt);

  const frames = timestamps.map((t) => {
    const buf = new Uint8ClampedArray(w * h * 4);
    const pulse = Math.round(12 * Math.sin(2 * Math.PI * 1.2 * t));
    for (let i = 0; i < w * h; i++) {
      const idx = i * 4;
      buf[idx] = 140;
      buf[idx + 1] = Math.max(0, Math.min(255, 130 + pulse));
      buf[idx + 2] = 120;
      buf[idx + 3] = 255;
    }
    return buf;
  });

  const metrics = analyzeVideoTemporalMetrics(frames, timestamps, w, h);
  assert.equal(metrics.burstFrameCount, 10);
  assert.ok(metrics.rppgPulseStrength > 0.5);
  assert.ok(metrics.rppgDominantBpm >= 60 && metrics.rppgDominantBpm <= 85);
});
