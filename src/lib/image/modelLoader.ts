export const MODEL_ASSET_VERSION = '1.7.0';
export const MODEL_PUBLIC_PATH = `https://staticimgly.com/@imgly/background-removal-data/${MODEL_ASSET_VERSION}/dist/`;
export const MODEL_CACHE_PREFIX = 'my-wardrobe-models-';
export const MODEL_CACHE_NAME = `${MODEL_CACHE_PREFIX}${MODEL_ASSET_VERSION}`;

const MANIFEST_FILENAME = 'resources.json';
const MANIFEST_TIMEOUT_MS = 15_000;
const CHUNK_TIMEOUT_MS = 25_000;
const MAX_RETRY_ATTEMPTS = 3; // total attempts = MAX_RETRY_ATTEMPTS + 1 = 4

export interface ResourceChunkMeta {
  hash: string;
  name: string;
  offsets: [number, number];
}

export interface ResourceEntryMeta {
  chunks: ResourceChunkMeta[];
  size: number;
  mime?: string;
}

export interface ChunkExpectation {
  key: string;
  url: string;
  expectedBytes: number;
  expectedSha256: string;
  mime: string;
}

export interface ModelAssetStats {
  cacheHits: number;
  networkDownloads: number;
  corruptedCacheEvictions: number;
  retries: number;
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function getRequestUrlString(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Cancelled', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Cancelled', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function computeBackoffMs(attempt: number): number {
  const base = Math.min(4000, 450 * Math.pow(2, attempt));
  const jitter = Math.floor(Math.random() * 180);
  return base + jitter;
}

function normalizeMime(rawMime: string | undefined, resourceKey: string): string {
  if (resourceKey.endsWith('.wasm')) return 'application/wasm';
  if (resourceKey.endsWith('.mjs') || resourceKey.endsWith('.js')) return 'text/javascript';
  if (!rawMime || rawMime === 'application/octet-steam') {
    return 'application/octet-stream';
  }
  return rawMime;
}

async function computeSha256Hex(buffer: ArrayBuffer): Promise<string | null> {
  if (
    typeof crypto === 'undefined' ||
    !crypto.subtle ||
    typeof crypto.subtle.digest !== 'function'
  ) {
    return null;
  }
  try {
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    const bytes = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < bytes.length; i += 1) {
      hex += bytes[i]!.toString(16).padStart(2, '0');
    }
    return hex;
  } catch {
    return null;
  }
}

function linkAbortSignals(timeoutMs: number, externalSignal?: AbortSignal): {
  controller: AbortController;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return {
    controller,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

class ConcurrencySemaphore {
  private active = 0;
  private queue: Array<() => void> = [];

  constructor(private readonly maxConcurrent: number) {}

  async acquire(signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) {
      throw new DOMException('Cancelled', 'AbortError');
    }

    if (this.active < this.maxConcurrent) {
      this.active += 1;
      return () => this.release();
    }

    return new Promise<() => void>((resolve, reject) => {
      const onAbort = () => {
        const idx = this.queue.indexOf(grant);
        if (idx >= 0) this.queue.splice(idx, 1);
        reject(new DOMException('Cancelled', 'AbortError'));
      };

      const grant = () => {
        signal?.removeEventListener('abort', onAbort);
        this.active += 1;
        resolve(() => this.release());
      };

      signal?.addEventListener('abort', onAbort, { once: true });
      this.queue.push(grant);
    });
  }

  private release(): void {
    this.active = Math.max(0, this.active - 1);
    const next = this.queue.shift();
    if (next) next();
  }
}

export function parseAndIndexResourceManifest(
  rawJson: unknown,
  publicPath: string = MODEL_PUBLIC_PATH
): Map<string, ChunkExpectation> {
  if (!rawJson || typeof rawJson !== 'object' || Array.isArray(rawJson)) {
    throw new Error('Model resource manifest has invalid structure.');
  }

  const record = rawJson as Record<string, ResourceEntryMeta>;
  const hasModels = Object.keys(record).some((k) => k.startsWith('/models/'));
  const hasOrt = Object.keys(record).some((k) => k.startsWith('/onnxruntime-web/'));
  if (!hasModels || !hasOrt) {
    throw new Error('Model resource manifest is incomplete or malformed.');
  }

  const chunkMap = new Map<string, ChunkExpectation>();
  for (const [key, entry] of Object.entries(record)) {
    if (!entry || !Array.isArray(entry.chunks) || typeof entry.size !== 'number') {
      throw new Error(`Invalid manifest entry for ${key}.`);
    }
    const mime = normalizeMime(entry.mime, key);
    for (const chunk of entry.chunks) {
      if (
        !chunk ||
        typeof chunk.name !== 'string' ||
        !Array.isArray(chunk.offsets) ||
        chunk.offsets.length < 2
      ) {
        throw new Error(`Invalid chunk metadata in ${key}.`);
      }
      const expectedBytes = chunk.offsets[1]! - chunk.offsets[0]!;
      if (!Number.isFinite(expectedBytes) || expectedBytes <= 0) {
        throw new Error(`Invalid chunk byte range in ${key}.`);
      }
      const url = new URL(chunk.name, publicPath).toString();
      chunkMap.set(url, {
        key,
        url,
        expectedBytes,
        expectedSha256: typeof chunk.hash === 'string' ? chunk.hash.toLowerCase() : '',
        mime,
      });
    }
  }

  return chunkMap;
}

/**
 * Deletes any older `my-wardrobe-models-*` Cache Storage buckets cleanly
 * without touching the active versioned bucket or IndexedDB.
 */
export async function evictStaleModelCaches(): Promise<number> {
  if (typeof caches === 'undefined') return 0;
  try {
    const keys = await caches.keys();
    const stale = keys.filter(
      (k) => k.startsWith(MODEL_CACHE_PREFIX) && k !== MODEL_CACHE_NAME
    );
    await Promise.all(stale.map((k) => caches.delete(k)));
    return stale.length;
  } catch {
    return 0;
  }
}

export class ModelAssetLoader {
  private readonly publicPath: string;
  private readonly cacheName: string;
  private readonly rawFetch: FetchLike;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly semaphore: ConcurrencySemaphore;
  private chunkExpectations: Map<string, ChunkExpectation> | null = null;
  private cachedManifestJson: string | null = null;
  private manifestPromise: Promise<Map<string, ChunkExpectation>> | null = null;
  private readonly inFlightDownloads = new Map<string, Promise<ArrayBuffer>>();
  public readonly stats: ModelAssetStats = {
    cacheHits: 0,
    networkDownloads: 0,
    corruptedCacheEvictions: 0,
    retries: 0,
  };

  constructor(options?: {
    publicPath?: string;
    cacheName?: string;
    rawFetch?: FetchLike;
    maxConcurrentDownloads?: number;
    maxRetries?: number;
    retryBaseDelayMs?: number;
  }) {
    this.publicPath = options?.publicPath ?? MODEL_PUBLIC_PATH;
    this.cacheName = options?.cacheName ?? MODEL_CACHE_NAME;
    this.rawFetch = options?.rawFetch ?? ((input, init) => globalThis.fetch(input, init));
    this.maxRetries = options?.maxRetries ?? MAX_RETRY_ATTEMPTS;
    this.retryBaseDelayMs = options?.retryBaseDelayMs ?? 450;

    let defaultConcurrent = 4;
    if (typeof navigator !== 'undefined') {
      const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
      if (typeof mem === 'number' && mem <= 2) {
        defaultConcurrent = 2;
      }
    }
    this.semaphore = new ConcurrencySemaphore(
      options?.maxConcurrentDownloads ?? defaultConcurrent
    );
  }

  isManagedUrl(urlStr: string, method = 'GET'): boolean {
    if (method.toUpperCase() !== 'GET') return false;
    return urlStr.startsWith(this.publicPath);
  }

  private async openCache(): Promise<Cache | null> {
    if (typeof caches === 'undefined') return null;
    try {
      return await caches.open(this.cacheName);
    } catch {
      return null;
    }
  }

  private async verifyBuffer(
    buffer: ArrayBuffer,
    expectation: ChunkExpectation | undefined,
    contentType?: string | null
  ): Promise<boolean> {
    if (buffer.byteLength === 0) return false;
    if (contentType && contentType.toLowerCase().includes('text/html')) {
      return false;
    }
    if (!expectation) {
      return true;
    }
    if (buffer.byteLength !== expectation.expectedBytes) {
      return false;
    }
    if (expectation.expectedSha256 && /^[0-9a-f]{64}$/.test(expectation.expectedSha256)) {
      const actualHash = await computeSha256Hex(buffer);
      if (actualHash && actualHash !== expectation.expectedSha256) {
        return false;
      }
    }
    return true;
  }

  async ensureManifest(signal?: AbortSignal): Promise<Map<string, ChunkExpectation>> {
    if (this.chunkExpectations) return this.chunkExpectations;
    if (this.manifestPromise) return this.manifestPromise;

    const manifestUrl = new URL(MANIFEST_FILENAME, this.publicPath).toString();

    const task = (async () => {
      const cache = await this.openCache();
      if (cache) {
        const cached = await cache.match(manifestUrl).catch(() => undefined);
        if (cached && cached.ok) {
          try {
            const text = await cached.text();
            const parsed = JSON.parse(text) as unknown;
            const map = parseAndIndexResourceManifest(parsed, this.publicPath);
            this.chunkExpectations = map;
            this.cachedManifestJson = text;
            this.stats.cacheHits += 1;
            return map;
          } catch {
            // Corrupted manifest in Cache Storage — delete and re-fetch cleanly
            this.stats.corruptedCacheEvictions += 1;
            await cache.delete(manifestUrl).catch(() => {});
          }
        }
      }

      let lastErr: unknown = null;
      for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
        if (signal?.aborted) {
          throw new DOMException('Cancelled', 'AbortError');
        }
        if (attempt > 0) {
          this.stats.retries += 1;
          await sleepWithAbort(
            Math.max(5, Math.round(computeBackoffMs(attempt - 1) * (this.retryBaseDelayMs / 450))),
            signal
          );
        }

        const { controller, cleanup } = linkAbortSignals(MANIFEST_TIMEOUT_MS, signal);
        try {
          const response = await this.rawFetch(manifestUrl, {
            method: 'GET',
            mode: 'cors',
            signal: controller.signal,
          });
          if (!response.ok) {
            const err = new Error(`Model manifest HTTP ${response.status}`);
            if (!isRetryableStatus(response.status)) throw err;
            lastErr = err;
            continue;
          }

          const contentType = response.headers.get('content-type') || '';
          if (contentType.toLowerCase().includes('text/html')) {
            lastErr = new Error('Unexpected HTML response for model manifest.');
            continue;
          }

          const text = await response.text();
          const parsed = JSON.parse(text) as unknown;
          const map = parseAndIndexResourceManifest(parsed, this.publicPath);
          this.chunkExpectations = map;
          this.cachedManifestJson = text;
          this.stats.networkDownloads += 1;

          if (cache) {
            await cache
              .put(
                manifestUrl,
                new Response(text, {
                  status: 200,
                  headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': String(text.length),
                  },
                })
              )
              .catch(() => {});
          }

          return map;
        } catch (err) {
          if (signal?.aborted) {
            throw new DOMException('Cancelled', 'AbortError');
          }
          lastErr = err;
        } finally {
          cleanup();
        }
      }

      throw lastErr instanceof Error
        ? lastErr
        : new Error('Unable to download model manifest after retries.');
    })().finally(() => {
      this.manifestPromise = null;
    });

    this.manifestPromise = task;
    return task;
  }

  private async fetchChunkBuffer(
    urlStr: string,
    expectation: ChunkExpectation | undefined,
    init?: RequestInit
  ): Promise<ArrayBuffer> {
    const existing = this.inFlightDownloads.get(urlStr);
    if (existing) {
      return existing;
    }

    const promise = (async () => {
      const signal = init?.signal ?? undefined;
      const cache = await this.openCache();

      if (cache) {
        const cached = await cache.match(urlStr).catch(() => undefined);
        if (cached) {
          try {
            if (!cached.ok) {
              throw new Error(`Invalid cached HTTP status ${cached.status}`);
            }
            const cachedBuffer = await cached.arrayBuffer();
            const valid = await this.verifyBuffer(
              cachedBuffer,
              expectation,
              cached.headers.get('content-type')
            );
            if (valid) {
              this.stats.cacheHits += 1;
              return cachedBuffer;
            }
          } catch {
            // Fall through to evict corrupted cache entry
          }

          this.stats.corruptedCacheEvictions += 1;
          await cache.delete(urlStr).catch(() => {});
        }
      }

      const release = await this.semaphore.acquire(signal);
      try {
        let lastErr: unknown = null;
        for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
          if (signal?.aborted) {
            throw new DOMException('Cancelled', 'AbortError');
          }

          if (attempt > 0) {
            this.stats.retries += 1;
            await sleepWithAbort(
              Math.max(5, Math.round(computeBackoffMs(attempt - 1) * (this.retryBaseDelayMs / 450))),
              signal
            );
          }

          const { controller, cleanup } = linkAbortSignals(CHUNK_TIMEOUT_MS, signal);
          try {
            const response = await this.rawFetch(urlStr, {
              ...init,
              method: 'GET',
              mode: init?.mode ?? 'cors',
              signal: controller.signal,
            });

            if (!response.ok) {
              const err = new Error(`Model download failed (HTTP ${response.status}).`);
              if (!isRetryableStatus(response.status)) {
                throw err;
              }
              lastErr = err;
              continue;
            }

            const buf = await response.arrayBuffer();
            const valid = await this.verifyBuffer(
              buf,
              expectation,
              response.headers.get('content-type')
            );
            if (!valid) {
              lastErr = new Error(
                expectation
                  ? `Model asset validation failed (expected ${expectation.expectedBytes} bytes, got ${buf.byteLength}).`
                  : 'Downloaded model asset was empty or corrupted.'
              );
              continue;
            }

            this.stats.networkDownloads += 1;
            if (cache) {
              const mime = expectation?.mime ?? 'application/octet-stream';
              await cache
                .put(
                  urlStr,
                  new Response(buf.slice(0), {
                    status: 200,
                    headers: {
                      'Content-Type': mime,
                      'Content-Length': String(buf.byteLength),
                    },
                  })
                )
                .catch(() => {});
            }

            return buf;
          } catch (err) {
            if (signal?.aborted) {
              throw new DOMException('Cancelled', 'AbortError');
            }
            if (err instanceof Error && err.message.startsWith('Model download failed (HTTP 4')) {
              if (
                !err.message.includes('HTTP 408') &&
                !err.message.includes('HTTP 429')
              ) {
                throw err;
              }
            }
            lastErr = err;
          } finally {
            cleanup();
          }
        }

        throw lastErr instanceof Error
          ? lastErr
          : new Error('Unable to download model chunk after bounded retries.');
      } finally {
        release();
      }
    })().finally(() => {
      this.inFlightDownloads.delete(urlStr);
    });

    this.inFlightDownloads.set(urlStr, promise);
    return promise;
  }

  async fetchAssetResponse(
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> {
    const urlStr = getRequestUrlString(input);
    const method = init?.method ?? 'GET';
    if (!this.isManagedUrl(urlStr, method)) {
      return this.rawFetch(input, init);
    }

    const signal = init?.signal ?? undefined;
    const manifestUrl = new URL(MANIFEST_FILENAME, this.publicPath).toString();
    if (urlStr === manifestUrl || urlStr.endsWith(`/${MANIFEST_FILENAME}`)) {
      await this.ensureManifest(signal);
      if (this.cachedManifestJson) {
        return new Response(this.cachedManifestJson, {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const map = await this.ensureManifest(signal);
    const expectation = map.get(urlStr);
    const buf = await this.fetchChunkBuffer(urlStr, expectation, init);
    const mime = expectation?.mime ?? 'application/octet-stream';

    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': mime,
        'Content-Length': String(buf.byteLength),
      },
    });
  }
}

export function formatBackgroundRemovalError(err: unknown): string {
  if (isAbortError(err)) {
    return 'Cancelled';
  }
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  if (
    lower.includes('offline') ||
    lower.includes('networkerror') ||
    lower.includes('failed to fetch') ||
    lower.includes('err_internet_disconnected') ||
    lower.includes('load failed')
  ) {
    return 'Unable to download the background-removal model. Check your internet connection and tap Retry Removal, or Keep Original Photo.';
  }
  if (
    lower.includes('validation failed') ||
    lower.includes('corrupted') ||
    lower.includes('manifest') ||
    lower.includes('with size')
  ) {
    return 'Background-removal model download was incomplete or corrupted. Tap Retry Removal to re-download cleanly, or Keep Original Photo.';
  }
  if (lower.includes('timed out') || lower.includes('timeout')) {
    return 'Background removal timed out on a slow connection or device. Tap Retry Removal or Keep Original Photo.';
  }
  if (
    lower.includes('out of memory') ||
    lower.includes('oom') ||
    lower.includes('allocation failed')
  ) {
    return 'Background removal exceeded available browser memory. Tap Retry Removal or Keep Original Photo.';
  }
  if (lower.includes('removed the entire subject')) {
    return msg;
  }
  return 'Background removal failed on this image. Tap Retry Removal or Keep Original Photo.';
}
