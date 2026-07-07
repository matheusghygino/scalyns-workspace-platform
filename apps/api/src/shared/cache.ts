interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const store = new Map<string, CacheEntry<unknown>>();

const DEFAULT_TTL_MS = 30_000;

let hits = 0;
let misses = 0;

export function cacheGet<T>(key: string): T | undefined {
  const entry = store.get(key);
  if (!entry) { misses += 1; return undefined; }
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    misses += 1;
    return undefined;
  }
  hits += 1;
  return entry.data as T;
}

export function cacheSet<T>(key: string, data: T, ttlMs = DEFAULT_TTL_MS): void {
  store.set(key, { data, expiresAt: Date.now() + ttlMs });
}

export function cacheKey(prefix: string, parts: Record<string, unknown>): string {
  const sorted = Object.keys(parts).sort().map((k) => `${k}=${String(parts[k] ?? "")}`).join("&");
  return `${prefix}:${sorted}`;
}

export function cacheInvalidate(prefix?: string): void {
  if (!prefix) { store.clear(); return; }
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}

export function cacheStats() {
  return { entries: store.size, hits, misses };
}
