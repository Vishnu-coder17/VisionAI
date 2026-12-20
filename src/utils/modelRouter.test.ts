import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOrderedRetryAttempts,
  formatShortModelError,
  isMissingModelError,
  isTransientModelError,
  orderModelsWithCooldown,
} from './modelRouter';

test('orderModelsWithCooldown prioritizes healthy models over cooling models', () => {
  const chain = ['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
  const cooldown = new Map<string, number>([
    ['gemini-helium', 15000],
    ['gemini-4-hydrogen', 12000],
  ]);

  const ordered = orderModelsWithCooldown(chain, cooldown, 10000);
  assert.deepEqual(ordered, [
    'gemini-3.5-flash-lite',
    'gemini-4-hydrogen',
    'gemini-helium',
  ]);
});

test('orderModelsWithCooldown rotates from startFromModel when healthy', () => {
  const chain = ['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
  const ordered = orderModelsWithCooldown(chain, new Map(), 1000, 'gemini-3.5-flash-lite');
  assert.deepEqual(ordered, [
    'gemini-3.5-flash-lite',
    'gemini-4-hydrogen',
    'gemini-helium',
  ]);
});

test('buildOrderedRetryAttempts appends a final delayed retry on top candidate', () => {
  const chain = ['gemini-helium', 'gemini-3.5-flash-lite'];
  const attempts = buildOrderedRetryAttempts(chain, new Map(), 1000);
  assert.equal(attempts.length, 3);
  assert.equal(attempts[0].model, 'gemini-helium');
  assert.equal(attempts[1].model, 'gemini-3.5-flash-lite');
  assert.equal(attempts[1].waitMs, 650);
  assert.equal(attempts[2].model, 'gemini-helium');
  assert.equal(attempts[2].waitMs, 0);
});

test('error classifiers detect transient 503/429 and missing 404 accurately', () => {
  assert.equal(isTransientModelError(new Error('503 UNAVAILABLE')), true);
  assert.equal(isTransientModelError(new Error('429 RESOURCE_EXHAUSTED')), true);
  assert.equal(isTransientModelError(new Error('400 INVALID_ARGUMENT')), false);
  assert.equal(isMissingModelError(new Error('404 NOT_FOUND')), true);
  assert.equal(formatShortModelError(new Error('{"error":{"code":503}}')), '503 high demand');
  assert.equal(formatShortModelError(new Error('{"error":{"code":429}}')), '429 rate limit');
});
