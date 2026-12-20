import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeTargetDimensions,
  MAX_AUDIO_DURATION_SECONDS,
  MAX_AUDIO_PAYLOAD_BYTES,
  MAX_GEMINI_IMAGE_DIMENSION,
  MAX_VIDEO_DURATION_SECONDS,
  MAX_VIDEO_PAYLOAD_BYTES,
  shouldCompressImageForApi,
  validateMediaDuration,
  validateMediaPayloadSize,
} from './mediaGuardrails.ts';

test('shouldCompressImageForApi triggers above 1024px or ~900KB', () => {
  assert.equal(shouldCompressImageForApi(800, 600, 300_000), false);
  assert.equal(shouldCompressImageForApi(1024, 1024, 500_000), false);
  assert.equal(shouldCompressImageForApi(1200, 800, 250_000), true);
  assert.equal(shouldCompressImageForApi(800, 600, 950_000), true);
});

test('computeTargetDimensions preserves aspect ratio within 1024px cap', () => {
  const landscape = computeTargetDimensions(4096, 2048);
  assert.equal(landscape.width, MAX_GEMINI_IMAGE_DIMENSION);
  assert.equal(landscape.height, 512);

  const portrait = computeTargetDimensions(1500, 3000);
  assert.equal(portrait.height, MAX_GEMINI_IMAGE_DIMENSION);
  assert.equal(portrait.width, 512);

  const small = computeTargetDimensions(640, 480);
  assert.deepEqual(small, { width: 640, height: 480 });
});

test('validateMediaPayloadSize enforces free-tier video and audio byte caps', () => {
  assert.equal(validateMediaPayloadSize('video', MAX_VIDEO_PAYLOAD_BYTES, 'ok.mp4'), null);
  const bigVideoErr = validateMediaPayloadSize('video', MAX_VIDEO_PAYLOAD_BYTES + 1024, 'big.mp4');
  assert.ok(bigVideoErr && bigVideoErr.includes('12 MB'));

  assert.equal(validateMediaPayloadSize('audio', MAX_AUDIO_PAYLOAD_BYTES, 'ok.mp3'), null);
  const bigAudioErr = validateMediaPayloadSize('audio', MAX_AUDIO_PAYLOAD_BYTES + 1024, 'big.mp3');
  assert.ok(bigAudioErr && bigAudioErr.includes('8 MB'));

  assert.equal(validateMediaPayloadSize('image', 15 * 1024 * 1024, 'raw.png'), null);
});

test('validateMediaDuration returns friendly errors above video/audio limits', () => {
  assert.equal(validateMediaDuration('video', MAX_VIDEO_DURATION_SECONDS, 'clip.mp4'), null);
  const longVideoErr = validateMediaDuration('video', 75.2, 'long.mp4');
  assert.ok(longVideoErr && longVideoErr.includes('60 seconds'));

  assert.equal(validateMediaDuration('audio', MAX_AUDIO_DURATION_SECONDS, 'voice.wav'), null);
  const longAudioErr = validateMediaDuration('audio', 180, 'podcast.mp3');
  assert.ok(longAudioErr && longAudioErr.includes('120s'));

  assert.equal(validateMediaDuration('video', undefined, 'unknown.mp4'), null);
});
