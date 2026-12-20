import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeRgbaPixels,
  compute2dFftSpectrum,
  computeElaHeatmapRgba,
  computeNoiseprintRgba,
  estimateCompressionCeiling,
  selectSmartCropRegions,
} from './pixelForensics';

test('analyzeRgbaPixels detects high smoothness on synthetic uniform gradients', () => {
  const width = 32;
  const height = 32;
  const rgba = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const val = Math.round(((x + y) / (width + height)) * 255);
      rgba[idx] = val;
      rgba[idx + 1] = val;
      rgba[idx + 2] = val;
      rgba[idx + 3] = 255;
    }
  }

  const metrics = analyzeRgbaPixels(rgba, width, height);
  assert.ok(metrics.smoothnessRatio > 0.85);
  assert.ok(metrics.laplacianVariance < 10);
  assert.ok(metrics.localSyntheticSignal > 60);
});

test('analyzeRgbaPixels detects natural texture variance on noisy multi-channel pixel grids', () => {
  const width = 32;
  const height = 32;
  const rgba = new Uint8ClampedArray(width * height * 4);

  let seed = 42;
  const nextByte = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed & 0xff;
  };

  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    rgba[idx] = nextByte();
    rgba[idx + 1] = nextByte();
    rgba[idx + 2] = nextByte();
    rgba[idx + 3] = 255;
  }

  const metrics = analyzeRgbaPixels(rgba, width, height);
  assert.ok(metrics.smoothnessRatio < 0.25);
  assert.ok(metrics.laplacianVariance > 1000);
  assert.ok(metrics.localSyntheticSignal < 45);
});

test('computeElaHeatmapRgba measures zero diff on identical buffers and detects localized edits', () => {
  const pixels = 16;
  const original = new Uint8ClampedArray(pixels * 4);
  const recompressed = new Uint8ClampedArray(pixels * 4);

  for (let i = 0; i < pixels; i++) {
    const idx = i * 4;
    original[idx] = 100;
    original[idx + 1] = 120;
    original[idx + 2] = 140;
    original[idx + 3] = 255;

    recompressed[idx] = 100;
    recompressed[idx + 1] = 120;
    recompressed[idx + 2] = 140;
    recompressed[idx + 3] = 255;
  }

  const zeroResult = computeElaHeatmapRgba(original, recompressed);
  assert.equal(zeroResult.metrics.meanError, 0);
  assert.equal(zeroResult.metrics.highAnomalyRatio, 0);

  for (let i = 0; i < 4; i++) {
    recompressed[i * 4] = 140;
  }
  const anomalyResult = computeElaHeatmapRgba(original, recompressed);
  assert.ok(anomalyResult.metrics.meanError > 2);
  assert.equal(anomalyResult.metrics.highAnomalyRatio, 0.25);
  assert.equal(anomalyResult.heatmapRgba.length, pixels * 4);
});

test('computeNoiseprintRgba detects missing chromatic grain on smooth gradients vs natural grain', () => {
  const w = 32;
  const h = 32;
  const smooth = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    smooth[idx] = 128;
    smooth[idx + 1] = 128;
    smooth[idx + 2] = 128;
    smooth[idx + 3] = 255;
  }
  const smoothNoise = computeNoiseprintRgba(smooth, w, h);
  assert.equal(smoothNoise.metrics.chromaticNoiseSpread, 0);
  assert.ok(smoothNoise.metrics.noiseSyntheticSignal >= 65);
  assert.equal(smoothNoise.noiseRgba.length, w * h * 4);
});

test('compute2dFftSpectrum detects periodic upsampling grid spikes in 2D frequency domain', () => {
  const size = 64;
  const rgba = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      // Inject strong periodic 2D grid artifact
      const v =
        128 +
        Math.round(50 * Math.cos((2 * Math.PI * x) / 4) * Math.cos((2 * Math.PI * y) / 4));
      rgba[idx] = v;
      rgba[idx + 1] = v;
      rgba[idx + 2] = v;
      rgba[idx + 3] = 255;
    }
  }
  const fft = compute2dFftSpectrum(rgba, size, size, 64);
  assert.equal(fft.fftRgba.length, 64 * 64 * 4);
  assert.ok(fft.metrics.periodicPeakScore > 0);
});

test('estimateCompressionCeiling flags strong 8x8 JPEG block artifacts', () => {
  const w = 48;
  const h = 48;
  const blocky = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      // Flat inside each 8x8 block, sharp jump across block boundaries
      const blockVal = ((Math.floor(x / 8) + Math.floor(y / 8)) % 2) * 180 + 30;
      blocky[idx] = blockVal;
      blocky[idx + 1] = blockVal;
      blocky[idx + 2] = blockVal;
      blocky[idx + 3] = 255;
    }
  }
  const ceiling = estimateCompressionCeiling(blocky, w, h, 9.5);
  assert.ok(ceiling.blockinessRatio > 1.3);
  assert.equal(ceiling.evidenceGrade, 'Heavily Recompressed');
});

test('selectSmartCropRegions picks center subject and distant ELA hotspot tile', () => {
  const elaW = 32;
  const elaH = 32;
  const elaRgba = new Uint8ClampedArray(elaW * elaH * 4);
  // Put strong ELA hotspot in bottom-right corner
  for (let y = 24; y < 32; y++) {
    for (let x = 24; x < 32; x++) {
      const idx = (y * elaW + x) * 4;
      elaRgba[idx] = 255;
      elaRgba[idx + 1] = 200;
    }
  }
  const crops = selectSmartCropRegions(1200, 900, elaRgba, elaW, elaH, 384);
  assert.equal(crops.length, 2);
  assert.equal(crops[0].label, 'Center / Subject 1:1');
  assert.equal(crops[1].label, 'ELA Hotspot 1:1');
});

test('detectSkinFocusCrop locates dominant skin-tone region and selectMultiCropVotingRegions generates 5 tiles on large images', async () => {
  const { detectSkinFocusCrop, selectMultiCropVotingRegions } = await import('./pixelForensics');
  const w = 60;
  const h = 60;
  const rgba = new Uint8ClampedArray(w * h * 4);
  // Fill background cool slate, put skin-tone block in top-right cell
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      if (x >= 40 && x < 55 && y >= 5 && y < 25) {
        // Natural skin RGB (~215, 165, 135)
        rgba[idx] = 215;
        rgba[idx + 1] = 165;
        rgba[idx + 2] = 135;
      } else {
        rgba[idx] = 40;
        rgba[idx + 1] = 60;
        rgba[idx + 2] = 90;
      }
      rgba[idx + 3] = 255;
    }
  }

  const skin = detectSkinFocusCrop(rgba, w, h, 1200, 1200, 320);
  assert.ok(skin);
  assert.equal(skin.label, 'Face / Skin Micro-Detail 1:1');
  assert.ok(skin.x > 600);
  assert.ok(skin.y < 500);

  const tiles = selectMultiCropVotingRegions(1280, 960);
  assert.equal(tiles.length, 5);
  assert.ok(tiles.every((t) => t.size >= 224));
});
