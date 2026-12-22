export const MAX_WORKING_CANVAS_DIM = 800;
export const DEFAULT_FORENSIC_CACHE_LIMIT = 24;

/**
 * Builds a stable per-file cache key using SHA-256 prefix (when available),
 * byte size, and filename so generated ELA/heatmap/noiseprint assets never recompute.
 */
export function buildForensicCacheKey(
  sha256Prefix: string | undefined,
  fileSizeBytes: number,
  fileName: string
): string {
  const hashPart = sha256Prefix?.trim() || 'nohash';
  return `${hashPart}:${Math.max(0, Math.round(fileSizeBytes))}:${fileName}`;
}

/**
 * Clamps working canvas resolution so visual previews/heatmaps stay at most
 * 800px on the longest edge while preserving aspect ratio.
 */
export function clampWorkingCanvasDim(
  naturalWidth: number,
  naturalHeight: number,
  targetMax = MAX_WORKING_CANVAS_DIM
): { width: number; height: number } {
  const safeMax = Math.min(Math.max(32, targetMax), MAX_WORKING_CANVAS_DIM);
  const w = Math.max(1, naturalWidth);
  const h = Math.max(1, naturalHeight);
  const scale = Math.min(1, safeMax / Math.max(w, h));
  return {
    width: Math.max(16, Math.round(w * scale)),
    height: Math.max(16, Math.round(h * scale)),
  };
}

export interface BoundedLruCache<T> {
  get: (key: string) => T | undefined;
  set: (key: string, value: T) => void;
  has: (key: string) => boolean;
  size: () => number;
  clear: () => void;
}

/**
 * Lightweight bounded LRU cache backed by Map insertion order.
 */
export function createBoundedCache<T>(
  maxEntries = DEFAULT_FORENSIC_CACHE_LIMIT
): BoundedLruCache<T> {
  const limit = Math.max(1, maxEntries);
  const store = new Map<string, T>();

  return {
    get(key: string): T | undefined {
      if (!store.has(key)) return undefined;
      const value = store.get(key) as T;
      store.delete(key);
      store.set(key, value);
      return value;
    },
    set(key: string, value: T): void {
      if (store.has(key)) {
        store.delete(key);
      } else if (store.size >= limit) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) {
          store.delete(oldestKey);
        }
      }
      store.set(key, value);
    },
    has(key: string): boolean {
      return store.has(key);
    },
    size(): number {
      return store.size;
    },
    clear(): void {
      store.clear();
    },
  };
}
