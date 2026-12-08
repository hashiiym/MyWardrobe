import { getDb } from '@/lib/storage/db';
import { __notifyRepoChangedForStorage } from '@/lib/storage/wardrobeRepo';
import { MAX_OUTPUT_DIMENSION, reencodeStoredGarmentImages } from '@/lib/image/pipeline';

const MODEL_CACHE_PREFIX = 'my-wardrobe-models-';
const APP_CACHE_PREFIX = 'my-wardrobe-';

export interface StorageBreakdown {
  wardrobeImagesBytes: number;
  garmentCount: number;
  optimizableCount: number;
  modelCacheBytes: number;
  appCacheBytes: number;
  otherLocalDataBytes: number;
  totalUsedBytes: number;
  quotaBytes: number | null;
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 MB';
  if (bytes < 1024 * 100) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function measureCacheBytes(cacheName: string): Promise<number> {
  if (typeof caches === 'undefined') return 0;
  try {
    const cache = await caches.open(cacheName);
    const requests = await cache.keys();
    let total = 0;
    for (const req of requests) {
      const res = await cache.match(req);
      if (!res) continue;
      const contentLen = res.headers.get('content-length');
      if (contentLen && /^\d+$/.test(contentLen)) {
        total += Number(contentLen);
      } else {
        const blob = await res.clone().blob().catch(() => null);
        if (blob) total += blob.size;
      }
    }
    return total;
  } catch {
    return 0;
  }
}

export async function getStorageBreakdown(): Promise<StorageBreakdown> {
  let wardrobeImagesBytes = 0;
  let garmentCount = 0;
  let optimizableCount = 0;

  try {
    const db = getDb();
    const garments = await db.garments.toArray();
    garmentCount = garments.length;
    for (const g of garments) {
      const masterBytes = g.imageBlob?.size ?? 0;
      const thumbBytes = g.thumbBlob?.size ?? 0;
      wardrobeImagesBytes += masterBytes + thumbBytes;

      const missingThumb = !g.thumbBlob;
      const oversizeMaster =
        Math.max(g.width, g.height) > MAX_OUTPUT_DIMENSION ||
        (g.imageBlob?.type !== 'image/webp' && masterBytes > 90_000);
      if (missingThumb || oversizeMaster) {
        optimizableCount += 1;
      }
    }
  } catch {
    // IndexedDB may be unavailable in restricted contexts
  }

  let modelCacheBytes = 0;
  let appCacheBytes = 0;
  if (typeof caches !== 'undefined') {
    try {
      const keys = await caches.keys();
      for (const key of keys) {
        if (key.startsWith(MODEL_CACHE_PREFIX)) {
          modelCacheBytes += await measureCacheBytes(key);
        } else if (key.startsWith(APP_CACHE_PREFIX)) {
          appCacheBytes += await measureCacheBytes(key);
        }
      }
    } catch {
      // Cache Storage unavailable
    }
  }

  let estimatedUsage: number | null = null;
  let quotaBytes: number | null = null;
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') estimatedUsage = est.usage;
      if (typeof est.quota === 'number') quotaBytes = est.quota;
    } catch {
      // Ignore estimate failures
    }
  }

  const accounted = wardrobeImagesBytes + modelCacheBytes + appCacheBytes;
  const totalUsedBytes = estimatedUsage !== null ? Math.max(estimatedUsage, accounted) : accounted;
  const otherLocalDataBytes = Math.max(0, totalUsedBytes - accounted);

  return {
    wardrobeImagesBytes,
    garmentCount,
    optimizableCount,
    modelCacheBytes,
    appCacheBytes,
    otherLocalDataBytes,
    totalUsedBytes,
    quotaBytes,
  };
}

export async function clearModelCache(): Promise<number> {
  if (typeof caches === 'undefined') return 0;
  const keys = await caches.keys();
  const targets = keys.filter((k) => k.startsWith(MODEL_CACHE_PREFIX));
  await Promise.all(targets.map((k) => caches.delete(k)));
  return targets.length;
}

export async function clearTemporaryAppCache(): Promise<number> {
  if (typeof caches === 'undefined') return 0;
  const keys = await caches.keys();
  const targets = keys.filter(
    (k) => k.startsWith(APP_CACHE_PREFIX) && !k.startsWith(MODEL_CACHE_PREFIX)
  );
  await Promise.all(targets.map((k) => caches.delete(k)));
  return targets.length;
}

export async function optimizeWardrobeStorage(): Promise<{
  optimizedCount: number;
  savedBytes: number;
}> {
  const db = getDb();
  const garments = await db.garments.toArray();
  let optimizedCount = 0;
  let savedBytes = 0;

  for (const g of garments) {
    const masterBytes = g.imageBlob?.size ?? 0;
    const missingThumb = !g.thumbBlob;
    const shouldCompressMaster =
      Math.max(g.width, g.height) > MAX_OUTPUT_DIMENSION ||
      (g.imageBlob?.type !== 'image/webp' && masterBytes > 90_000);

    if (!missingThumb && !shouldCompressMaster) continue;

    try {
      const reencoded = await reencodeStoredGarmentImages(g.imageBlob);
      const nextMaster =
        shouldCompressMaster && reencoded.imageBlob.size < masterBytes
          ? reencoded.imageBlob
          : g.imageBlob;
      const nextW = nextMaster === reencoded.imageBlob ? reencoded.width : g.width;
      const nextH = nextMaster === reencoded.imageBlob ? reencoded.height : g.height;
      const prevTotal = masterBytes + (g.thumbBlob?.size ?? 0);
      const nextTotal = nextMaster.size + reencoded.thumbBlob.size;

      await db.garments.update(g.id, {
        imageBlob: nextMaster,
        thumbBlob: reencoded.thumbBlob,
        width: nextW,
        height: nextH,
        updatedAt: Date.now(),
      });
      optimizedCount += 1;
      savedBytes += Math.max(0, prevTotal - nextTotal);
    } catch {
      // Skip any unreadable image without risking data loss
    }
  }

  if (optimizedCount > 0) {
    __notifyRepoChangedForStorage();
  }

  return { optimizedCount, savedBytes };
}
