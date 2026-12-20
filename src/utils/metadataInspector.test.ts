import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectBinaryMetadata } from './metadataInspector';

test('inspectBinaryMetadata detects PNG text chunks and AI generator signatures', () => {
  const textPayload =
    'parameters\0A portrait generated with ComfyUI and Stable Diffusion XL, trainedAlgorithmicMedia, cfg scale: 7';
  const payloadBytes = new TextEncoder().encode(textPayload);

  const totalLen = 8 + (12 + payloadBytes.length) + 12;
  const buf = new Uint8Array(totalLen);
  const view = new DataView(buf.buffer);

  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  view.setUint32(8, payloadBytes.length, false);
  buf.set(new TextEncoder().encode('tEXt'), 12);
  buf.set(payloadBytes, 16);

  const iendOffset = 16 + payloadBytes.length + 4;
  view.setUint32(iendOffset, 0, false);
  buf.set(new TextEncoder().encode('IEND'), iendOffset + 4);

  const meta = inspectBinaryMetadata(buf);
  assert.equal(meta.hasXmpOrTextChunks, true);
  assert.ok(meta.aiGeneratorSignatures.includes('Stable Diffusion / ComfyUI'));
  assert.ok(meta.aiGeneratorSignatures.includes('IPTC Trained Algorithmic Media'));
  assert.equal(meta.exifPlausibilityStatus, 'suspicious');
});

test('inspectBinaryMetadata detects JPEG Exif camera tags and DQT quantization tables', () => {
  const makeStr = 'Canon\0';
  const tiffLen = 26 + makeStr.length;
  const app1PayloadLen = 6 + tiffLen;
  const app1SegLen = 2 + app1PayloadLen;

  // Add a 1-table 8-bit DQT segment (marker FF DB, length 2 + 1 + 64 = 67)
  const dqtSegLen = 67;
  const totalLen = 2 + (2 + app1SegLen) + (2 + dqtSegLen) + 2;

  const buf = new Uint8Array(totalLen);
  const view = new DataView(buf.buffer);

  // SOI
  buf[0] = 0xff;
  buf[1] = 0xd8;

  // APP1 Exif
  buf[2] = 0xff;
  buf[3] = 0xe1;
  view.setUint16(4, app1SegLen, false);
  buf.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 6);

  const tiffStart = 12;
  buf[tiffStart] = 0x49;
  buf[tiffStart + 1] = 0x49;
  view.setUint16(tiffStart + 2, 42, true);
  view.setUint32(tiffStart + 4, 8, true);
  view.setUint16(tiffStart + 8, 1, true);
  view.setUint16(tiffStart + 10, 0x010f, true);
  view.setUint16(tiffStart + 12, 2, true);
  view.setUint32(tiffStart + 14, 6, true);
  view.setUint32(tiffStart + 18, 26, true);
  view.setUint32(tiffStart + 22, 0, true);
  buf.set(new TextEncoder().encode(makeStr), tiffStart + 26);

  // DQT segment
  const dqtStart = 2 + 2 + app1SegLen;
  buf[dqtStart] = 0xff;
  buf[dqtStart + 1] = 0xdb;
  view.setUint16(dqtStart + 2, dqtSegLen, false);
  buf[dqtStart + 4] = 0x00; // precision 0, table ID 0
  buf.fill(10, dqtStart + 5, dqtStart + 5 + 64);

  // EOI
  buf[buf.length - 2] = 0xff;
  buf[buf.length - 1] = 0xd9;

  const meta = inspectBinaryMetadata(buf);
  assert.equal(meta.hasExif, true);
  assert.equal(meta.cameraMake, 'Canon');
  assert.equal(meta.dqtTableCount, 1);
  assert.equal(meta.dqtAverageStep, 10);
  assert.ok(meta.dqtFingerprint?.includes('step 10'));
  assert.equal(meta.exifPlausibilityStatus, 'plausible');
});

test('inspectBinaryMetadata extracts C2PA signer issuer and trainedAlgorithmicMedia origin', () => {
  const payload = 'jumbf\0c2pa.claim_generator\0Adobe Firefly\0actions:trainedAlgorithmicMedia';
  const payloadBytes = new TextEncoder().encode(payload);
  const buf = new Uint8Array(8 + 12 + payloadBytes.length + 12);
  const view = new DataView(buf.buffer);

  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  view.setUint32(8, payloadBytes.length, false);
  buf.set(new TextEncoder().encode('caBX'), 12);
  buf.set(payloadBytes, 16);

  const iendOffset = 16 + payloadBytes.length + 4;
  view.setUint32(iendOffset, 0, false);
  buf.set(new TextEncoder().encode('IEND'), iendOffset + 4);

  const meta = inspectBinaryMetadata(buf);
  assert.equal(meta.hasC2pa, true);
  assert.equal(meta.c2paIssuer, 'Adobe Content Credentials');
  assert.equal(meta.c2paTool, 'Generative AI (trainedAlgorithmicMedia)');
  assert.ok(meta.c2paSummary?.includes('Adobe Content Credentials'));
});
