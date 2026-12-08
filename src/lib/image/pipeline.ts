import type { Undertone } from '@/types/wardrobe';

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB default cap
export const MAX_OUTPUT_DIMENSION = 768;
export const THUMB_MAX_DIMENSION = 300;
export const TAGGING_MAX_DIMENSION = 448;

export type RemovalModelVariant = 'isnet_quint8' | 'isnet_fp16';
export type RemovalDevicePreference = 'gpu' | 'cpu';

export interface BackgroundRemovalTimings {
  model: RemovalModelVariant;
  deviceUsed: RemovalDevicePreference;
  preProcessMs: number;
  inferenceAndInitMs: number;
  postProcessMs: number;
  totalMs: number;
}

export interface RemovalProgressInfo {
  stage: 'prepare' | 'download' | 'segment' | 'finalize';
  key: string;
  current: number;
  total: number;
}

export interface ProcessedGarmentImage {
  imageBlob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
  cutoutStatus: 'transparent' | 'original';
  colorHex: string;
  colorName: string;
  undertone: Undertone;
  taggingBlob: Blob;
  timings?: BackgroundRemovalTimings;
}

export function validateGarmentFile(file: File, maxBytes: number = MAX_UPLOAD_BYTES): void {
  if (!file || file.size === 0) {
    throw new Error('The selected file is empty.');
  }
  if (file.size > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(`Image exceeds the ${mb} MB size limit.`);
  }
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('Unsupported file type. Please choose a JPEG, PNG, or WebP image.');
  }
}

function getPreScaleLimitForDevice(): number {
  if (typeof navigator !== 'undefined') {
    const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
    if (typeof mem === 'number' && mem <= 2) {
      return 896;
    }
  }
  return 1024;
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

async function decodeImageToCanvas(
  blob: Blob,
  maxSide: number
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  let width = 0;
  let height = 0;
  let drawable: CanvasImageSource;
  let cleanupBitmap: (() => void) | null = null;

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' }).catch(() =>
      createImageBitmap(blob)
    );
    width = bitmap.width;
    height = bitmap.height;
    drawable = bitmap;
    cleanupBitmap = () => bitmap.close();
  } else {
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not decode image file.'));
        el.src = url;
      });
      width = img.naturalWidth;
      height = img.naturalHeight;
      drawable = img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  try {
    if (width <= 0 || height <= 0) {
      throw new Error('Decoded image has invalid dimensions.');
    }
    const longest = Math.max(width, height);
    const scale = longest > maxSide ? maxSide / longest : 1;
    const outW = Math.max(1, Math.round(width * scale));
    const outH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D context is unavailable.');
    ctx.drawImage(drawable, 0, 0, outW, outH);
    return { canvas, width: outW, height: outH };
  } finally {
    cleanupBitmap?.();
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode processed image.'));
          return;
        }
        resolve(blob);
      },
      type,
      quality
    );
  });
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function describeHexColor(hex: string): { colorName: string; undertone: Undertone } {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return { colorName: 'Neutral', undertone: 'unknown' };
  }
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : l > 0.5 ? d / (2 - max - min) : d / (max + min);

  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }

  if (l <= 0.14) return { colorName: 'Matte Black', undertone: 'neutral' };
  if (l >= 0.88 && s < 0.2) return { colorName: 'Off White', undertone: 'neutral' };
  if (s < 0.14) {
    return {
      colorName: l < 0.42 ? 'Charcoal Gray' : l < 0.68 ? 'Heather Gray' : 'Light Gray',
      undertone: 'neutral',
    };
  }

  if (h < 18 || h >= 340) {
    return {
      colorName: l > 0.6 ? 'Blush Pink' : l < 0.35 ? 'Burgundy' : 'Crimson',
      undertone: 'warm',
    };
  }
  if (h < 45) {
    if (s < 0.38 && l > 0.55) return { colorName: 'Stone Beige', undertone: 'warm' };
    return {
      colorName: l < 0.4 ? 'Espresso Brown' : 'Warm Tan',
      undertone: 'warm',
    };
  }
  if (h < 70) return { colorName: 'Ochre', undertone: 'warm' };
  if (h < 155) {
    return {
      colorName: l < 0.42 ? 'Olive Green' : 'Sage Green',
      undertone: h < 110 ? 'warm' : 'cool',
    };
  }
  if (h < 250) {
    return {
      colorName: l < 0.35 ? 'Deep Navy' : l > 0.6 ? 'Sky Blue' : 'Denim Blue',
      undertone: 'cool',
    };
  }
  return { colorName: 'Plum', undertone: 'cool' };
}

/**
 * Chroma-weighted quantized RGB histogram clustering so multi-tone/striped/shaded garments
 * preserve their primary garment hue rather than averaging into muddy gray.
 */
export function extractDominantColorFromImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  alphaOnly: boolean
): string {
  const totalPixels = width * height;
  const step = Math.max(1, Math.floor(Math.sqrt(totalPixels / 4500)));

  const startX = alphaOnly ? 0 : Math.floor(width * 0.2);
  const endX = alphaOnly ? width : Math.ceil(width * 0.8);
  const startY = alphaOnly ? 0 : Math.floor(height * 0.2);
  const endY = alphaOnly ? height : Math.ceil(height * 0.8);

  const buckets = new Map<
    number,
    { weight: number; rSum: number; gSum: number; bSum: number; count: number }
  >();
  let fallbackR = 0;
  let fallbackG = 0;
  let fallbackB = 0;
  let fallbackCount = 0;

  for (let y = startY; y < endY; y += step) {
    for (let x = startX; x < endX; x += step) {
      const idx = (y * width + x) * 4;
      const r = data[idx] ?? 0;
      const g = data[idx + 1] ?? 0;
      const b = data[idx + 2] ?? 0;
      const a = data[idx + 3] ?? 0;

      if (alphaOnly && a < 180) continue;

      fallbackR += r;
      fallbackG += g;
      fallbackB += b;
      fallbackCount += 1;

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const chroma = maxC - minC;
      // Weight colorful garment fibers slightly higher than deep shadow creases
      const weight = 1 + (chroma / 255) * 1.4;

      // 4-bit per channel quantization (4096 bins)
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const entry = buckets.get(key);
      if (entry) {
        entry.weight += weight;
        entry.rSum += r;
        entry.gSum += g;
        entry.bSum += b;
        entry.count += 1;
      } else {
        buckets.set(key, { weight, rSum: r, gSum: g, bSum: b, count: 1 });
      }
    }
  }

  if (buckets.size === 0) {
    if (fallbackCount === 0) return '#888888';
    return rgbToHex(fallbackR / fallbackCount, fallbackG / fallbackCount, fallbackB / fallbackCount);
  }

  let bestBucket = buckets.values().next().value!;
  for (const bucket of buckets.values()) {
    if (bucket.weight > bestBucket.weight) {
      bestBucket = bucket;
    }
  }

  return rgbToHex(
    bestBucket.rSum / bestBucket.count,
    bestBucket.gSum / bestBucket.count,
    bestBucket.bSum / bestBucket.count
  );
}

function extractDominantColor(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  alphaOnly: boolean
): string {
  const data = ctx.getImageData(0, 0, width, height).data;
  return extractDominantColorFromImageData(data, width, height, alphaOnly);
}

async function createTaggingCompositeBlob(sourceCanvas: HTMLCanvasElement): Promise<Blob> {
  const longest = Math.max(sourceCanvas.width, sourceCanvas.height);
  const scale = longest > TAGGING_MAX_DIMENSION ? TAGGING_MAX_DIMENSION / longest : 1;
  const w = Math.max(1, Math.round(sourceCanvas.width * scale));
  const h = Math.max(1, Math.round(sourceCanvas.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');

    ctx.fillStyle = '#141416';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(sourceCanvas, 0, 0, w, h);
    return await canvasToBlob(canvas, 'image/jpeg', 0.86);
  } finally {
    releaseCanvas(canvas);
  }
}

/**
 * Trims transparent borders with modest padding and downscales to max 800px without upscaling.
 */
async function trimAndNormalizeCutout(segmentedBlob: Blob): Promise<{
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  hasAlphaTransparency: boolean;
}> {
  const { canvas, width, height } = await decodeImageToCanvas(segmentedBlob, 1400);
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas unavailable.');

    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;

    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    let transparentPixels = 0;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const a = data[(y * width + x) * 4 + 3] ?? 0;
        if (a <= 14) {
          transparentPixels += 1;
        } else {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || maxY < minY) {
      throw new Error(
        'Background removal removed the entire subject. Please retry or keep original.'
      );
    }

    const cropW = maxX - minX + 1;
    const cropH = maxY - minY + 1;
    const pad = Math.round(Math.max(cropW, cropH) * 0.04);
    const paddedW = cropW + pad * 2;
    const paddedH = cropH + pad * 2;

    const longest = Math.max(paddedW, paddedH);
    const scale = longest > MAX_OUTPUT_DIMENSION ? MAX_OUTPUT_DIMENSION / longest : 1;
    const outW = Math.max(1, Math.round(paddedW * scale));
    const outH = Math.max(1, Math.round(paddedH * scale));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
    if (!outCtx) throw new Error('Canvas unavailable.');

    outCtx.drawImage(
      canvas,
      minX,
      minY,
      cropW,
      cropH,
      Math.round(pad * scale),
      Math.round(pad * scale),
      Math.max(1, Math.round(cropW * scale)),
      Math.max(1, Math.round(cropH * scale))
    );

    return {
      canvas: outCanvas,
      width: outW,
      height: outH,
      hasAlphaTransparency: transparentPixels > 0,
    };
  } finally {
    releaseCanvas(canvas);
  }
}

const DEFAULT_REMOVAL_TIMEOUT_MS = 90_000;
const MODEL_PUBLIC_PATH = 'https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/';
const MODEL_CACHE_NAME = 'my-wardrobe-models-1.7.0';

let activeProgressCallback: ((info: RemovalProgressInfo) => void) | null = null;
const preloadPromises = new Map<string, Promise<void>>();
let queueTail: Promise<void> = Promise.resolve();

async function withModelCacheFetch<T>(fn: () => Promise<T>): Promise<T> {
  if (
    typeof window === 'undefined' ||
    typeof window.fetch !== 'function' ||
    typeof caches === 'undefined'
  ) {
    return fn();
  }

  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    if (
      !urlStr.startsWith('https://staticimgly.com/@imgly/background-removal-data/') ||
      (init?.method && init.method.toUpperCase() !== 'GET')
    ) {
      return originalFetch(input, init);
    }

    try {
      const cache = await caches.open(MODEL_CACHE_NAME);
      const cached = await cache.match(urlStr);
      if (cached) {
        return cached;
      }
      const response = await originalFetch(input, init);
      if (response && response.ok) {
        cache.put(urlStr, response.clone()).catch(() => {});
      }
      return response;
    } catch (err) {
      // Fall back to direct fetch if Cache API fails, but rethrow network aborts/failures
      if (err instanceof TypeError || (err instanceof DOMException && err.name === 'AbortError')) {
        throw err;
      }
      return originalFetch(input, init);
    }
  };

  try {
    return await fn();
  } finally {
    window.fetch = originalFetch;
  }
}

function dispatchRemovalProgress(key: string, current: number, total: number): void {
  if (!activeProgressCallback) return;
  const stage: RemovalProgressInfo['stage'] = key.startsWith('fetch:')
    ? 'download'
    : key.startsWith('compute:encode')
      ? 'finalize'
      : key.startsWith('compute:')
        ? 'segment'
        : 'prepare';
  activeProgressCallback({ stage, key, current, total });
}

function buildRemovalConfig(model: RemovalModelVariant, device: RemovalDevicePreference) {
  return {
    publicPath: MODEL_PUBLIC_PATH,
    model,
    device,
    output: { format: 'image/png' as const, quality: 0.92 },
    progress: dispatchRemovalProgress,
  };
}

/**
 * Deduplicates model/WASM preloading and warms the memoized ONNX session inside @imgly/background-removal.
 */
export function preloadBackgroundRemoval(options?: {
  model?: RemovalModelVariant;
  device?: RemovalDevicePreference;
}): Promise<void> {
  const model = options?.model ?? 'isnet_quint8';
  const device = options?.device ?? 'cpu';
  const key = `${model}:${device}`;
  const existing = preloadPromises.get(key);
  if (existing) return existing;

  const promise = (async () => {
    const { preload } = await import('@imgly/background-removal');
    await withModelCacheFetch(() => preload(buildRemovalConfig(model, device)));
  })().catch((err) => {
    preloadPromises.delete(key);
    throw err;
  });

  preloadPromises.set(key, promise);
  return promise;
}

function runSerialized<T>(task: () => Promise<T>): Promise<T> {
  const run = queueTail.then(task, task);
  queueTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) {
    throw new DOMException('Cancelled', 'AbortError');
  }

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('Background removal timed out. Tap Retry Removal or Keep Original Photo.'));
    }, timeoutMs);

    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new DOMException('Cancelled', 'AbortError'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

async function encodePreferredStorageBlob(
  canvas: HTMLCanvasElement,
  quality = 0.86
): Promise<Blob> {
  try {
    const webp = await canvasToBlob(canvas, 'image/webp', quality);
    if (webp.type === 'image/webp' && webp.size > 0) {
      return webp;
    }
  } catch {
    // Fallback to PNG below when WebP canvas encoding is unsupported
  }
  return await canvasToBlob(canvas, 'image/png');
}

async function createThumbnailFromCanvas(
  sourceCanvas: HTMLCanvasElement,
  maxSide: number = THUMB_MAX_DIMENSION
): Promise<Blob> {
  const longest = Math.max(sourceCanvas.width, sourceCanvas.height);
  const scale = longest > maxSide ? maxSide / longest : 1;
  const w = Math.max(1, Math.round(sourceCanvas.width * scale));
  const h = Math.max(1, Math.round(sourceCanvas.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    ctx.drawImage(sourceCanvas, 0, 0, w, h);
    return await encodePreferredStorageBlob(canvas, 0.82);
  } finally {
    releaseCanvas(canvas);
  }
}

/**
 * Re-encodes an existing stored garment image into compressed WebP master + <=300px thumbnail
 * while preserving transparency and aspect ratio.
 */
export async function reencodeStoredGarmentImages(inputBlob: Blob): Promise<{
  imageBlob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
}> {
  const { canvas, width, height } = await decodeImageToCanvas(inputBlob, MAX_OUTPUT_DIMENSION);
  try {
    const [imageBlob, thumbBlob] = await Promise.all([
      encodePreferredStorageBlob(canvas, 0.86),
      createThumbnailFromCanvas(canvas, THUMB_MAX_DIMENSION),
    ]);
    return { imageBlob, thumbBlob, width, height };
  } finally {
    releaseCanvas(canvas);
  }
}

export async function processGarmentWithBackgroundRemoval(
  inputBlob: Blob,
  options?: {
    signal?: AbortSignal;
    model?: RemovalModelVariant;
    device?: RemovalDevicePreference;
    timeoutMs?: number;
    onProgress?: (info: RemovalProgressInfo) => void;
  }
): Promise<ProcessedGarmentImage> {
  const totalStart = performance.now();
  const model: RemovalModelVariant = options?.model ?? 'isnet_quint8';
  const requestedDevice: RemovalDevicePreference = options?.device ?? 'cpu';
  const timeoutMs = options?.timeoutMs ?? DEFAULT_REMOVAL_TIMEOUT_MS;

  if (options?.signal?.aborted) {
    throw new DOMException('Cancelled', 'AbortError');
  }

  return runSerialized(async () => {
    if (options?.signal?.aborted) {
      throw new DOMException('Cancelled', 'AbortError');
    }

    const preStart = performance.now();
    options?.onProgress?.({ stage: 'prepare', key: 'prepare:decode', current: 0, total: 1 });

    const preScaleMax = getPreScaleLimitForDevice();
    const { canvas: preCanvas } = await decodeImageToCanvas(inputBlob, preScaleMax);
    let workingBlob: Blob;
    try {
      // JPEG encoding/decoding is much faster than PNG for opaque source camera photos
      // while preserving full visual fidelity for 1024x1024 segmentation.
      workingBlob = await canvasToBlob(preCanvas, 'image/jpeg', 0.92);
    } finally {
      releaseCanvas(preCanvas);
    }
    const preProcessMs = Math.round(performance.now() - preStart);

    if (options?.signal?.aborted) {
      throw new DOMException('Cancelled', 'AbortError');
    }

    const inferenceStart = performance.now();
    let deviceUsed: RemovalDevicePreference = requestedDevice;
    let segmentedBlob: Blob;

    activeProgressCallback = options?.onProgress ?? null;
    try {
      const { removeBackground } = await import('@imgly/background-removal');
      segmentedBlob = await withModelCacheFetch(async () => {
        try {
          return await withTimeout(
            removeBackground(workingBlob, buildRemovalConfig(model, requestedDevice)),
            timeoutMs,
            options?.signal
          );
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            throw err;
          }
          if (requestedDevice === 'gpu') {
            deviceUsed = 'cpu';
            return await withTimeout(
              removeBackground(workingBlob, buildRemovalConfig(model, 'cpu')),
              timeoutMs,
              options?.signal
            );
          }
          throw err;
        }
      });
    } finally {
      activeProgressCallback = null;
    }
    const inferenceAndInitMs = Math.round(performance.now() - inferenceStart);

    if (options?.signal?.aborted) {
      throw new DOMException('Cancelled', 'AbortError');
    }

    const postStart = performance.now();
    const trimmed = await trimAndNormalizeCutout(segmentedBlob);
    try {
      const ctx = trimmed.canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Canvas unavailable.');

      const colorHex = extractDominantColor(ctx, trimmed.width, trimmed.height, true);
      const { colorName, undertone } = describeHexColor(colorHex);
      const [imageBlob, thumbBlob, taggingBlob] = await Promise.all([
        encodePreferredStorageBlob(trimmed.canvas, 0.86),
        createThumbnailFromCanvas(trimmed.canvas, THUMB_MAX_DIMENSION),
        createTaggingCompositeBlob(trimmed.canvas),
      ]);
      const postProcessMs = Math.round(performance.now() - postStart);
      const totalMs = Math.round(performance.now() - totalStart);

      return {
        imageBlob,
        thumbBlob,
        width: trimmed.width,
        height: trimmed.height,
        cutoutStatus: trimmed.hasAlphaTransparency ? 'transparent' : 'original',
        colorHex,
        colorName,
        undertone,
        taggingBlob,
        timings: {
          model,
          deviceUsed,
          preProcessMs,
          inferenceAndInitMs,
          postProcessMs,
          totalMs,
        },
      };
    } finally {
      releaseCanvas(trimmed.canvas);
    }
  });
}

export async function processOriginalGarmentFallback(
  inputBlob: Blob
): Promise<ProcessedGarmentImage> {
  const { canvas, width, height } = await decodeImageToCanvas(inputBlob, MAX_OUTPUT_DIMENSION);
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas unavailable.');

    const colorHex = extractDominantColor(ctx, width, height, false);
    const { colorName, undertone } = describeHexColor(colorHex);
    const [imageBlob, thumbBlob, taggingBlob] = await Promise.all([
      encodePreferredStorageBlob(canvas, 0.86),
      createThumbnailFromCanvas(canvas, THUMB_MAX_DIMENSION),
      createTaggingCompositeBlob(canvas),
    ]);

    return {
      imageBlob,
      thumbBlob,
      width,
      height,
      cutoutStatus: 'original',
      colorHex,
      colorName,
      undertone,
      taggingBlob,
    };
  } finally {
    releaseCanvas(canvas);
  }
}
