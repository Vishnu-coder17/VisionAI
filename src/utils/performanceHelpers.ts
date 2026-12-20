export const GRID_COLOR_BUCKETS = 64;
export const GRID_ALPHA_BUCKETS = 16;

/**
 * Interpolates the Suno-inspired warm gradient loop (orange -> magenta -> sky -> orange)
 * for an angle mix in [0, 1).
 */
export function sampleGridGradientRgb(angleMix: number): [number, number, number] {
  const m = ((angleMix % 1) + 1) % 1;
  if (m < 0.38) {
    const k = m / 0.38;
    return [
      255,
      Math.round(107 + (46 - 107) * k),
      Math.round(43 + (147 - 43) * k),
    ];
  }
  if (m < 0.72) {
    const k = (m - 0.38) / 0.34;
    return [
      Math.round(255 + (56 - 255) * k),
      Math.round(46 + (189 - 46) * k),
      Math.round(147 + (248 - 147) * k),
    ];
  }
  const k = (m - 0.72) / 0.28;
  return [
    Math.round(56 + (255 - 56) * k),
    Math.round(189 + (107 - 189) * k),
    Math.round(248 + (43 - 248) * k),
  ];
}

/**
 * Precomputes a flat [colorBucket * alphaBucket] RGBA lookup table once at mount
 * so interactive canvas frames perform zero per-dot CSS string allocations.
 */
export function buildGridColorLookupTable(
  colorBuckets = GRID_COLOR_BUCKETS,
  alphaBuckets = GRID_ALPHA_BUCKETS
): string[] {
  const table: string[] = new Array(colorBuckets * alphaBuckets);
  for (let c = 0; c < colorBuckets; c++) {
    const [r, g, b] = sampleGridGradientRgb(c / colorBuckets);
    for (let a = 0; a < alphaBuckets; a++) {
      const t = a / Math.max(1, alphaBuckets - 1);
      const alpha = (0.14 + t * 0.56).toFixed(3);
      table[c * alphaBuckets + a] = `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  return table;
}

/**
 * Maps an angle (radians) and normalized falloff [0, 1] into a flat LUT index.
 */
export function getGridColorLutIndex(
  dy: number,
  dx: number,
  falloff: number,
  colorBuckets = GRID_COLOR_BUCKETS,
  alphaBuckets = GRID_ALPHA_BUCKETS
): number {
  const angleMix = (Math.atan2(dy, dx) + Math.PI) / (Math.PI * 2);
  const cIdx = Math.min(
    colorBuckets - 1,
    Math.max(0, Math.floor(angleMix * colorBuckets))
  );
  const clampedFalloff = Math.min(1, Math.max(0, falloff));
  const aIdx = Math.min(
    alphaBuckets - 1,
    Math.max(0, Math.round(clampedFalloff * (alphaBuckets - 1)))
  );
  return cIdx * alphaBuckets + aIdx;
}

/**
 * Clamps split comparison slider percentage safely inside [5, 95].
 */
export function clampSplitPercent(value: number): number {
  if (!Number.isFinite(value)) return 52;
  return Math.min(95, Math.max(5, Math.round(value)));
}

/**
 * Checks whether a scrollable container is close enough to its bottom edge
 * that streaming updates should stay pinned without hijacking manual scroll-up.
 */
export function isNearScrollBottom(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  thresholdPx = 120
): boolean {
  if (scrollHeight <= clientHeight) return true;
  return scrollHeight - (scrollTop + clientHeight) <= thresholdPx;
}
