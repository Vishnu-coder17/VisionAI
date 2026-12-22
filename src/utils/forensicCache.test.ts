import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildForensicCacheKey,
  clampWorkingCanvasDim,
  createBoundedCache,
  MAX_WORKING_CANVAS_DIM,
} from './forensicCache.ts';

test('buildForensicCacheKey creates deterministic keys', () => {
  assert.equal(
    buildForensicCacheKey('abc12345', 4096, 'photo.jpg'),
    'abc12345:4096:photo.jpg'
  );
  assert.equal(
    buildForensicCacheKey(undefined, 128, 'sample.png'),
    'nohash:128:sample.png'
  );
});

test('clampWorkingCanvasDim enforces 800px ceiling and preserves ratio', () => {
  const ultraHd = clampWorkingCanvasDim(3840, 2160, 1600);
  assert.equal(ultraHd.width, MAX_WORKING_CANVAS_DIM);
  assert.equal(ultraHd.height, 450);

  const elaRes = clampWorkingCanvasDim(2000, 1000, 480);
  assert.equal(elaRes.width, 480);
  assert.equal(elaRes.height, 240);

  const tiny = clampWorkingCanvasDim(200, 150, 480);
  assert.deepEqual(tiny, { width: 200, height: 150 });
});

test('createBoundedCache evicts least-recently-used entries when full', () => {
  const cache = createBoundedCache<number>(2);
  cache.set('a', 1);
  cache.set('b', 2);
  assert.equal(cache.get('a'), 1); // 'a' becomes most recently used
  cache.set('c', 3); // evicts 'b'
  assert.equal(cache.has('b'), false);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);
  assert.equal(cache.size(), 2);
});
