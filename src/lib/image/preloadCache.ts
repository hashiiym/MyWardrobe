'use client';

/**
 * Lightweight bounded image decode cache for Studio deck navigation.
 * Keeps adjacent garments (and small Demo sets) pre-decoded without leaking
 * memory on large 50-100+ item personal wardrobes.
 */

const MAX_PRELOAD_CACHE = 24;

interface PreloadEntry {
  url: string;
  img: HTMLImageElement;
  promise: Promise<void>;
}

const preloadCache = new Map<string, PreloadEntry>();

function evictOldestIfNeeded(): void {
  while (preloadCache.size >= MAX_PRELOAD_CACHE) {
    const oldestKey = preloadCache.keys().next().value;
    if (!oldestKey) break;
    const entry = preloadCache.get(oldestKey);
    preloadCache.delete(oldestKey);
    if (entry) {
      entry.img.src = '';
    }
  }
}

/**
 * Starts loading and decoding a single image URL, returning an idempotent promise.
 */
export function preloadGarmentUrl(url: string): Promise<void> {
  if (typeof window === 'undefined' || !url) {
    return Promise.resolve();
  }

  const existing = preloadCache.get(url);
  if (existing) {
    // Refresh LRU order
    preloadCache.delete(url);
    preloadCache.set(url, existing);
    return existing.promise;
  }

  evictOldestIfNeeded();

  const img = new Image();
  img.decoding = 'async';

  const promise = new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };

    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(finish, finish);
      } else {
        finish();
      }
    };
    img.onerror = finish;
    img.src = url;

    if (img.complete && img.naturalWidth > 0) {
      if (typeof img.decode === 'function') {
        img.decode().then(finish, finish);
      } else {
        finish();
      }
    }
  });

  preloadCache.set(url, { url, img, promise });
  return promise;
}

/**
 * Preloads a sliding window around `currentIndex` (or all items if `urls.length <= 12`, e.g. Demo Mode).
 */
export function preloadDeckWindow(urls: readonly string[], currentIndex: number): void {
  if (urls.length === 0) return;

  if (urls.length <= 12) {
    for (const url of urls) {
      void preloadGarmentUrl(url);
    }
    return;
  }

  const offsets = [0, 1, -1, 2, -2, 3];
  const seen = new Set<string>();
  for (const offset of offsets) {
    const idx = ((currentIndex + offset) % urls.length + urls.length) % urls.length;
    const url = urls[idx];
    if (url && !seen.has(url)) {
      seen.add(url);
      void preloadGarmentUrl(url);
    }
  }
}

/**
 * Clears cached images whose URLs were revoked or removed.
 */
export function clearPreloadCache(): void {
  for (const entry of preloadCache.values()) {
    entry.img.src = '';
  }
  preloadCache.clear();
}
