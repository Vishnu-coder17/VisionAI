import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GRID_ALPHA_BUCKETS,
  GRID_COLOR_BUCKETS,
  buildGridColorLookupTable,
  clampSplitPercent,
  getGridColorLutIndex,
  isNearScrollBottom,
  sampleGridGradientRgb,
} from './performanceHelpers';

test('sampleGridGradientRgb produces valid RGB channels across gradient loop', () => {
  for (const mix of [0, 0.19, 0.38, 0.55, 0.72, 0.99]) {
    const [r, g, b] = sampleGridGradientRgb(mix);
    assert.ok(r >= 0 && r <= 255);
    assert.ok(g >= 0 && g <= 255);
    assert.ok(b >= 0 && b <= 255);
  }
});

test('buildGridColorLookupTable builds complete zero-GC LUT strings', () => {
  const lut = buildGridColorLookupTable();
  assert.equal(lut.length, GRID_COLOR_BUCKETS * GRID_ALPHA_BUCKETS);
  assert.ok(lut[0].startsWith('rgba('));
  assert.ok(lut[lut.length - 1].endsWith('0.700)'));
});

test('getGridColorLutIndex stays within valid bounds for extreme angles & falloffs', () => {
  const maxIndex = GRID_COLOR_BUCKETS * GRID_ALPHA_BUCKETS - 1;
  const idxA = getGridColorLutIndex(-10, -10, -0.5);
  const idxB = getGridColorLutIndex(10, 10, 2.5);
  assert.ok(idxA >= 0 && idxA <= maxIndex);
  assert.ok(idxB >= 0 && idxB <= maxIndex);
});

test('clampSplitPercent bounds slider values cleanly', () => {
  assert.equal(clampSplitPercent(0), 5);
  assert.equal(clampSplitPercent(50.4), 50);
  assert.equal(clampSplitPercent(99), 95);
  assert.equal(clampSplitPercent(Number.NaN), 52);
});

test('isNearScrollBottom respects user scroll-up position', () => {
  assert.equal(isNearScrollBottom(0, 600, 500), true);
  assert.equal(isNearScrollBottom(1400, 600, 2050), true);
  assert.equal(isNearScrollBottom(800, 600, 2050), false);
});
