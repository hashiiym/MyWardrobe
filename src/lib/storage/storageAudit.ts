import { getDb } from '@/lib/storage/db';
import { __notifyRepoChangedForStorage, StorageQuotaError } from '@/lib/storage/wardrobeRepo';
import {
  MASTER_TARGET_MAX_BYTES,
  MAX_OUTPUT_DIMENSION,
  MODEL_CACHE_PREFIX,
  THUMB_MAX_DIMENSION,
  THUMB_TARGET_MAX_BYTES,
  reencodeStoredGarmentImages,
} from '@/lib/image/pipeline';
import { inspectImageDimensions } from '@/lib/storage/backup';
import { detectImageSignature } from '@/lib/vision/schema';
import type { Garment } from '@/types/wardrobe';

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

export function isGarmentOptimizable(g: Pick<Garment, 'width' | 'height' | 'imageBlob' | 'thumbBlob'>): boolean {
  const masterBytes = g.imageBlob?.size ?? 0;
  const thumbBytes = g.thumbBlob?.size ?? 0;
  const oversizeDims = Math.max(g.width, g.height) > MAX_OUTPUT_DIMENSION;
  const oversizeMaster =
    masterBytes > MASTER_TARGET_MAX_BYTES ||
    (g.imageBlob?.type !== 'image/webp' && masterBytes > 90_000);
  const oversizeThumb = thumbBytes > THUMB_TARGET_MAX_BYTES;
  const legacyMissingThumb =
    !g.thumbBlob &&
    (oversizeDims || g.imageBlob?.type !== 'image/webp' || masterBytes > 45_000);

  return oversizeDims || oversizeMaster || oversizeThumb || legacyMissingThumb;
}

async function validateImageBlob(blob: Blob, maxDimension: number): Promise<boolean> {
  if (!blob || blob.size === 0) return false;
  try {
    const headerSlice = blob.slice(0, 64);
    const bytes = new Uint8Array(await headerSlice.arrayBuffer());
    const sig = detectImageSignature(bytes);
    if (!sig) return false;
    const dims = inspectImageDimensions(bytes, sig);
    if (!dims || dims.width <= 0 || dims.height <= 0) return false;
    return Math.max(dims.width, dims.height) <= maxDimension;
  } catch {
    return false;
  }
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

      if (isGarmentOptimizable(g)) {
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
    if (!isGarmentOptimizable(g)) continue;

    const masterBytes = g.imageBlob?.size ?? 0;
    const prevTotal = masterBytes + (g.thumbBlob?.size ?? 0);
    const oversizeDims = Math.max(g.width, g.height) > MAX_OUTPUT_DIMENSION;

    try {
      const reencoded = await reencodeStoredGarmentImages(g.imageBlob);
      const [validMaster, validThumb] = await Promise.all([
        validateImageBlob(reencoded.imageBlob, MAX_OUTPUT_DIMENSION),
        validateImageBlob(reencoded.thumbBlob, THUMB_MAX_DIMENSION),
      ]);
      if (!validMaster || !validThumb) {
        continue;
      }

      const masterShrankOrResized =
        reencoded.imageBlob.size < masterBytes || oversizeDims;
      const candidateMaster = masterShrankOrResized ? reencoded.imageBlob : g.imageBlob;
      const nextW = candidateMaster === reencoded.imageBlob ? reencoded.width : g.width;
      const nextH = candidateMaster === reencoded.imageBlob ? reencoded.height : g.height;

      let candidateThumb = g.thumbBlob;
      if (!g.thumbBlob) {
        if (
          candidateMaster.size + reencoded.thumbBlob.size <= prevTotal ||
          (oversizeDims && candidateMaster === reencoded.imageBlob)
        ) {
          candidateThumb = reencoded.thumbBlob;
        }
      } else if (reencoded.thumbBlob.size < g.thumbBlob.size) {
        candidateThumb = reencoded.thumbBlob;
      }

      const nextTotal = candidateMaster.size + (candidateThumb?.size ?? 0);
      const changed = candidateMaster !== g.imageBlob || candidateThumb !== g.thumbBlob;
      if (!changed) continue;
      // Never increase total storage unless we strictly had to downscale oversized pixels
      if (!oversizeDims && nextTotal >= prevTotal) {
        continue;
      }

      await db.garments.update(g.id, {
        imageBlob: candidateMaster,
        ...(candidateThumb ? { thumbBlob: candidateThumb } : {}),
        width: nextW,
        height: nextH,
        updatedAt: Date.now(),
      });
      optimizedCount += 1;
      savedBytes += Math.max(0, prevTotal - nextTotal);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('QuotaExceededError') || msg.toLowerCase().includes('quota')) {
        throw new StorageQuotaError();
      }
      // Skip any unreadable image without risking data loss
    }
  }

  if (optimizedCount > 0) {
    __notifyRepoChangedForStorage();
  }

  return { optimizedCount, savedBytes };
}
