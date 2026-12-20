import test from 'node:test';
import assert from 'node:assert/strict';
import { mapNeuralClassificationToAiScore } from './localNeuralDetector';

test('mapNeuralClassificationToAiScore maps Fake/Real labels accurately', () => {
  const aiRes = mapNeuralClassificationToAiScore(
    [
      { label: 'Fake', score: 0.91 },
      { label: 'Real', score: 0.09 },
    ],
    'onnx-community/CommunityForensics-DeepfakeDet-ViT-ONNX',
    145
  );
  assert.ok(aiRes);
  assert.equal(aiRes.aiScore, 91);
  assert.equal(aiRes.predictedLabel, 'Fake');
  assert.equal(aiRes.runtimeMs, 145);

  const realRes = mapNeuralClassificationToAiScore(
    [
      { label: 'Realism', score: 0.88 },
      { label: 'Deepfake', score: 0.12 },
    ],
    'onnx-community/Deep-Fake-Detector-v2-Model-ONNX',
    90
  );
  assert.ok(realRes);
  assert.equal(realRes.aiScore, 12);
  assert.equal(realRes.predictedLabel, 'Realism');
});

test('mapNeuralClassificationToAiScore handles empty outputs safely', () => {
  assert.equal(mapNeuralClassificationToAiScore([], 'test'), undefined);
});

test('aggregateMultiCropNeuralScores emphasizes localized synthetic anomalies across tiles', async () => {
  const { aggregateMultiCropNeuralScores } = await import('./localNeuralDetector');
  const agg = aggregateMultiCropNeuralScores([
    { aiScore: 18, predictedLabel: 'Real', confidence: 0.82, modelId: 'vit', runtimeMs: 40 },
    { aiScore: 92, predictedLabel: 'Fake', confidence: 0.92, modelId: 'vit', runtimeMs: 45 },
    { aiScore: 25, predictedLabel: 'Real', confidence: 0.75, modelId: 'vit', runtimeMs: 42 },
  ]);
  assert.ok(agg);
  assert.equal(agg.tileCount, 3);
  assert.equal(agg.peakTileScore, 92);
  assert.ok(agg.aiScore >= 70);
});
