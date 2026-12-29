import { describe, expect, it, vi } from 'vitest';
import {
  MODEL_PUBLIC_PATH,
  ModelAssetLoader,
  formatBackgroundRemovalError,
  parseAndIndexResourceManifest,
} from '@/lib/image/modelLoader';

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function createMemoryCacheStorage() {
  const buckets = new Map<string, Map<string, Response>>();
  const ensureBucket = (name: string) => {
    let map = buckets.get(name);
    if (!map) {
      map = new Map();
      buckets.set(name, map);
    }
    return map;
  };
  return {
    buckets,
    api: {
      open: async (name: string) => {
        const map = ensureBucket(name);
        return {
          match: async (req: RequestInfo | URL) => {
            const key = typeof req === 'string' ? req : req instanceof URL ? req.toString() : req.url;
            const found = map.get(key);
            return found ? found.clone() : undefined;
          },
          put: async (req: RequestInfo | URL, res: Response) => {
            const key = typeof req === 'string' ? req : req instanceof URL ? req.toString() : req.url;
            map.set(key, res.clone());
          },
          delete: async (req: RequestInfo | URL) => {
            const key = typeof req === 'string' ? req : req instanceof URL ? req.toString() : req.url;
            return map.delete(key);
          },
        };
      },
      keys: async () => Array.from(buckets.keys()),
      delete: async (name: string) => buckets.delete(name),
    },
  };
}

describe('ModelAssetLoader reliability & validation', () => {
  it('validates manifest schema and rejects malformed payloads', () => {
    expect(() => parseAndIndexResourceManifest({})).toThrow(/malformed/i);
    expect(() =>
      parseAndIndexResourceManifest({
        '/onnxruntime-web/ort-wasm-simd-threaded.wasm': {
          chunks: [{ hash: 'abc', name: 'chunk1', offsets: [0, 10] }],
          size: 10,
        },
      })
    ).toThrow(/malformed/i);
  });

  it('retries transient HTTP errors and truncated downloads, and caches only verified assets', async () => {
    const chunkA = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const chunkAHash = await sha256Hex(chunkA);
    const chunkB = new Uint8Array([9, 10, 11, 12]);
    const chunkBHash = await sha256Hex(chunkB);

    const manifest = {
      '/onnxruntime-web/ort-wasm-simd-threaded.wasm': {
        chunks: [{ hash: chunkAHash, name: 'chunkA', offsets: [0, chunkA.length] }],
        size: chunkA.length,
        mime: 'application/wasm',
      },
      '/models/isnet_quint8': {
        chunks: [{ hash: chunkBHash, name: 'chunkB', offsets: [0, chunkB.length] }],
        size: chunkB.length,
        mime: 'application/octet-stream',
      },
    };

    const memCache = createMemoryCacheStorage();
    vi.stubGlobal('caches', memCache.api);

    let chunkAAttempts = 0;
    const rawFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/resources.json')) {
        return new Response(JSON.stringify(manifest), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/chunkA')) {
        chunkAAttempts += 1;
        if (chunkAAttempts === 1) {
          return new Response('server glitch', { status: 503 });
        }
        if (chunkAAttempts === 2) {
          // Truncated incomplete response must NOT be cached
          return new Response(new Uint8Array([1, 2]), { status: 200 });
        }
        return new Response(chunkA, {
          status: 200,
          headers: { 'Content-Type': 'application/wasm' },
        });
      }
      if (url.endsWith('/chunkB')) {
        return new Response(chunkB, { status: 200 });
      }
      return new Response('missing', { status: 404 });
    });

    try {
      const loader = new ModelAssetLoader({
        publicPath: MODEL_PUBLIC_PATH,
        rawFetch,
        maxRetries: 3,
        retryBaseDelayMs: 5,
      });

      const res = await loader.fetchAssetResponse(`${MODEL_PUBLIC_PATH}chunkA`);
      const out = new Uint8Array(await res.arrayBuffer());
      expect(Array.from(out)).toEqual(Array.from(chunkA));
      expect(chunkAAttempts).toBe(3);
      expect(loader.stats.retries).toBe(2);
      expect(loader.stats.networkDownloads).toBeGreaterThanOrEqual(2);

      // Next call hits verified Cache Storage with zero network fetch
      const prevCalls = rawFetch.mock.calls.length;
      const resCached = await loader.fetchAssetResponse(`${MODEL_PUBLIC_PATH}chunkA`);
      expect(new Uint8Array(await resCached.arrayBuffer())).toEqual(chunkA);
      expect(rawFetch.mock.calls.length).toBe(prevCalls);
      expect(loader.stats.cacheHits).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('evicts corrupted Cache Storage chunks (wrong hash or truncated) and recovers cleanly', async () => {
    const validBytes = new Uint8Array([21, 22, 23, 24, 25, 26]);
    const validHash = await sha256Hex(validBytes);
    const manifest = {
      '/onnxruntime-web/ort-wasm-simd-threaded.wasm': {
        chunks: [{ hash: 'deadbeef'.repeat(8), name: 'ort1', offsets: [0, 4] }],
        size: 4,
      },
      '/models/isnet_fp16': {
        chunks: [{ hash: validHash, name: 'fpChunk', offsets: [0, validBytes.length] }],
        size: validBytes.length,
      },
    };

    const memCache = createMemoryCacheStorage();
    const bucket = await memCache.api.open('my-wardrobe-models-1.7.0');
    // Seed corrupted cache entry (same byte length, wrong contents!)
    await bucket.put(
      `${MODEL_PUBLIC_PATH}resources.json`,
      new Response(JSON.stringify(manifest), { status: 200 })
    );
    await bucket.put(
      `${MODEL_PUBLIC_PATH}fpChunk`,
      new Response(new Uint8Array([99, 99, 99, 99, 99, 99]), { status: 200 })
    );

    vi.stubGlobal('caches', memCache.api);
    const rawFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/fpChunk')) {
        return new Response(validBytes, { status: 200 });
      }
      return new Response('not found', { status: 404 });
    });

    try {
      const loader = new ModelAssetLoader({
        publicPath: MODEL_PUBLIC_PATH,
        rawFetch,
        maxRetries: 1,
        retryBaseDelayMs: 5,
      });

      const res = await loader.fetchAssetResponse(`${MODEL_PUBLIC_PATH}fpChunk`);
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(validBytes);
      expect(loader.stats.corruptedCacheEvictions).toBe(1);
      expect(loader.stats.networkDownloads).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('bounds concurrent chunk downloads and deduplicates identical requests', async () => {
    const chunkData = new Uint8Array([7, 8, 9, 10]);
    const hash = await sha256Hex(chunkData);
    const chunks = Array.from({ length: 6 }, (_, i) => ({
      hash,
      name: `c${i}`,
      offsets: [i * 4, i * 4 + 4] as [number, number],
    }));

    const manifest = {
      '/onnxruntime-web/ort-wasm-simd-threaded.wasm': { chunks: [chunks[0]!], size: 4 },
      '/models/isnet_fp16': { chunks, size: 24 },
    };

    let activeNetwork = 0;
    let maxObservedConcurrent = 0;

    const rawFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/resources.json')) {
        return new Response(JSON.stringify(manifest), { status: 200 });
      }
      activeNetwork += 1;
      maxObservedConcurrent = Math.max(maxObservedConcurrent, activeNetwork);
      await new Promise((r) => setTimeout(r, 15));
      activeNetwork -= 1;
      return new Response(chunkData, { status: 200 });
    });

    const loader = new ModelAssetLoader({
      publicPath: MODEL_PUBLIC_PATH,
      rawFetch,
      maxConcurrentDownloads: 2,
      retryBaseDelayMs: 5,
    });

    await Promise.all([
      ...chunks.map((c) => loader.fetchAssetResponse(`${MODEL_PUBLIC_PATH}${c.name}`)),
      // Duplicate simultaneous fetch of c0 should coalesce
      loader.fetchAssetResponse(`${MODEL_PUBLIC_PATH}c0`),
    ]);

    expect(maxObservedConcurrent).toBeLessThanOrEqual(2);
    // 1 manifest + 6 unique chunks = 7 total fetches (c0 deduplicated)
    expect(rawFetch).toHaveBeenCalledTimes(7);
  });

  it('formats actionable user errors instead of raw fetch strings', () => {
    expect(formatBackgroundRemovalError(new TypeError('Failed to fetch'))).toMatch(
      /Check your internet connection/i
    );
    expect(
      formatBackgroundRemovalError(new Error('Model asset validation failed (expected 10, got 2)'))
    ).toMatch(/incomplete or corrupted/i);
    expect(formatBackgroundRemovalError(new Error('Operation timeout exceeded'))).toMatch(
      /timed out/i
    );
  });
});
