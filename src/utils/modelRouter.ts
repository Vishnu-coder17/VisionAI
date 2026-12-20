/**
 * Pure model routing and transient-error cooldown helpers.
 * Automatically shifts overloaded (503/429) or missing (404) models behind
 * healthy fallbacks for a temporary cooldown window without stalling requests.
 */

export const TRANSIENT_COOLDOWN_MS = 60_000;
export const NOT_FOUND_COOLDOWN_MS = 5 * 60_000;

export interface ModelAttempt {
  model: string;
  waitMs: number;
}

export function isTransientModelError(err: unknown): boolean {
  const errText = err instanceof Error ? err.message : String(err);
  return (
    errText.includes('503') ||
    errText.includes('UNAVAILABLE') ||
    errText.includes('429') ||
    errText.includes('RESOURCE_EXHAUSTED')
  );
}

export function isMissingModelError(err: unknown): boolean {
  const errText = err instanceof Error ? err.message : String(err);
  return errText.includes('404') || errText.includes('NOT_FOUND');
}

export function orderModelsWithCooldown(
  chain: readonly string[],
  cooldownUntil: ReadonlyMap<string, number>,
  nowMs: number,
  startFromModel?: string
): string[] {
  const uniqueChain: string[] = [];
  for (const model of chain) {
    if (!uniqueChain.includes(model)) uniqueChain.push(model);
  }

  let rotated = uniqueChain;
  if (startFromModel) {
    const startIdx = uniqueChain.indexOf(startFromModel);
    if (startIdx > 0) {
      rotated = [...uniqueChain.slice(startIdx), ...uniqueChain.slice(0, startIdx)];
    }
  }

  const healthy: string[] = [];
  const cooling: Array<{ model: string; until: number }> = [];

  for (const model of rotated) {
    const until = cooldownUntil.get(model) ?? 0;
    if (until <= nowMs) {
      healthy.push(model);
    } else {
      cooling.push({ model, until });
    }
  }

  cooling.sort((a, b) => a.until - b.until);
  return [...healthy, ...cooling.map((c) => c.model)];
}

export function buildOrderedRetryAttempts(
  chain: readonly string[],
  cooldownUntil: ReadonlyMap<string, number>,
  nowMs: number,
  startFromModel?: string
): ModelAttempt[] {
  const ordered = orderModelsWithCooldown(chain, cooldownUntil, nowMs, startFromModel);
  if (ordered.length === 0) return [];

  const attempts: ModelAttempt[] = ordered.map((model, idx) => ({
    model,
    waitMs: idx < ordered.length - 1 ? 150 : 650,
  }));

  // Final delayed retry on the highest-priority model if the whole chain spiked briefly
  attempts.push({
    model: ordered[0],
    waitMs: 0,
  });

  return attempts;
}

export function formatShortModelError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('503') || raw.includes('UNAVAILABLE')) return '503 high demand';
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) return '429 rate limit';
  if (raw.includes('404') || raw.includes('NOT_FOUND')) return '404 unavailable';
  return raw.slice(0, 80);
}
