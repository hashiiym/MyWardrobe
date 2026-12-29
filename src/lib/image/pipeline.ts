import {
  MODEL_CACHE_NAME,
  MODEL_CACHE_PREFIX,
  MODEL_PUBLIC_PATH,
  ModelAssetLoader,
  evictStaleModelCaches,
  formatBackgroundRemovalError,
  type ModelAssetStats,
} from '@/lib/image/modelLoader';
import { inspectImageDimensions } from '@/lib/storage/backup';
import { detectImageSignature } from '@/lib/vision/schema';
import type { Undertone } from '@/types/wardrobe';

export { MODEL_CACHE_NAME, MODEL_CACHE_PREFIX, MODEL_PUBLIC_PATH };

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB default cap
export const MAX_OUTPUT_DIMENSION = 768;
export const MASTER_TARGET_MAX_BYTES = 120 * 1024; // 60-120 KB adaptive target
export const THUMB_MAX_DIMENSION = 300;
export const THUMB_TARGET_MAX_BYTES = 25 * 1024; // 8-25 KB adaptive target
export const TAGGING_MAX_DIMENSION = 448;
export const TAGGING_TARGET_MAX_BYTES = 60 * 1024; // 20-60 KB adaptive target

export type RemovalModelVariant = 'isnet_quint8' | 'isnet_fp16';
export type RemovalDevicePreference = 'gpu' | 'cpu';
export type RemovalQualityMode = 'fast' | 'high';

export interface BackgroundRemovalTimings {
  model: RemovalModelVariant;
  deviceUsed: RemovalDevicePreference;
  preProcessMs: number;
  inferenceAndInitMs: number;
  postProcessMs: number;
  totalMs: number;
  workerUsed?: boolean;
  assetStats?: ModelAssetStats;
}

export interface RemovalProgressInfo {
  stage: 'prepare' | 'download' | 'segment' | 'finalize';
  key: string;
  current: number;
  total: number;
}

export interface MaskQualityReport {
  foregroundCoverage: number;
  lowAlphaNoiseRatio: number;
  componentCount: number;
  smallFragmentCount: number;
  removedSpecklePixels: number;
  filledPinholePixels: number;
  borderContactRatio: number;
  qualityWarning: string | null;
}

export interface ProcessedGarmentImage {
  imageBlob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
  cutoutStatus: 'transparent' | 'original';
  qualityModeUsed?: RemovalQualityMode;
  qualityReport?: MaskQualityReport;
  colorHex: string;
  colorName: string;
  undertone: Undertone;
  taggingBlob: Blob;
  imageHash?: string;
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

function isLowMemoryDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
  return typeof mem === 'number' && mem <= 2;
}

export function getCaptureMaxDimension(): number {
  return isLowMemoryDevice() ? 1024 : 1200;
}

function getPreScaleLimit(qualityMode: RemovalQualityMode): number {
  if (isLowMemoryDevice()) {
    return qualityMode === 'high' ? 1024 : 896;
  }
  return qualityMode === 'high' ? 1200 : 1024;
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

function readJpegExifOrientation(bytes: Uint8Array): number {
  if (bytes.length < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;

  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1]!;
    if (marker === 0xda || marker === 0xd9) break;
    const segLen = view.getUint16(offset + 2, false);
    if (segLen < 2 || offset + 2 + segLen > bytes.length) break;

    if (marker === 0xe1 && offset + 10 <= bytes.length) {
      // Check Exif\0\0 header
      if (
        bytes[offset + 4] === 0x45 &&
        bytes[offset + 5] === 0x78 &&
        bytes[offset + 6] === 0x69 &&
        bytes[offset + 7] === 0x66 &&
        bytes[offset + 8] === 0x00 &&
        bytes[offset + 9] === 0x00
      ) {
        const tiffStart = offset + 10;
        if (tiffStart + 8 > bytes.length) break;
        const littleEndian =
          bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49;
        const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
        const ifdStart = tiffStart + firstIfdOffset;
        if (ifdStart + 2 > bytes.length) break;
        const entries = view.getUint16(ifdStart, littleEndian);
        for (let i = 0; i < entries; i += 1) {
          const entryOffset = ifdStart + 2 + i * 12;
          if (entryOffset + 12 > bytes.length) break;
          const tag = view.getUint16(entryOffset, littleEndian);
          if (tag === 0x0112) {
            return view.getUint16(entryOffset + 8, littleEndian);
          }
        }
      }
      break;
    }
    offset += 2 + segLen;
  }

  return 1;
}

async function readOrientedDimensions(
  blob: Blob
): Promise<{ width: number; height: number } | null> {
  try {
    const headerSlice = blob.slice(0, 65_536);
    const bytes = new Uint8Array(await headerSlice.arrayBuffer());
    const mime = detectImageSignature(bytes);
    if (!mime) return null;
    const dims = inspectImageDimensions(bytes, mime);
    if (!dims) return null;

    if (mime === 'image/jpeg') {
      const orientation = readJpegExifOrientation(bytes);
      if (orientation >= 5 && orientation <= 8) {
        return { width: dims.height, height: dims.width };
      }
    }
    return dims;
  } catch {
    return null;
  }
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
    const orientedDims = await readOrientedDimensions(blob);
    let bitmap: ImageBitmap | null = null;

    if (orientedDims) {
      const longest = Math.max(orientedDims.width, orientedDims.height);
      if (longest > maxSide) {
        const scale = maxSide / longest;
        const targetW = Math.max(1, Math.round(orientedDims.width * scale));
        const targetH = Math.max(1, Math.round(orientedDims.height * scale));
        bitmap = await createImageBitmap(blob, {
          imageOrientation: 'from-image',
          resizeWidth: targetW,
          resizeHeight: targetH,
          resizeQuality: 'high',
        }).catch(() => null);
      }
    }

    if (!bitmap) {
      bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' }).catch(() =>
        createImageBitmap(blob)
      );
    }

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
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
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
      const weight = 1 + (chroma / 255) * 1.4;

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

async function encodeScaledCanvasAdaptive(
  sourceCanvas: HTMLCanvasElement,
  options: {
    maxSide: number;
    preferredMime: 'image/webp' | 'image/jpeg';
    fallbackMime?: 'image/png';
    backgroundFill?: string;
    targetMaxBytes: number;
    qualitySteps: readonly number[];
    minDimensionFloor: number;
  }
): Promise<{ blob: Blob; width: number; height: number }> {
  const srcLongest = Math.max(sourceCanvas.width, sourceCanvas.height);
  const initialScale = srcLongest > options.maxSide ? options.maxSide / srcLongest : 1;
  const initW = Math.max(1, Math.round(sourceCanvas.width * initialScale));
  const initH = Math.max(1, Math.round(sourceCanvas.height * initialScale));

  const tryEncodeCanvas = async (
    canvas: HTMLCanvasElement,
    w: number,
    h: number,
    qualitySteps: readonly number[]
  ): Promise<{ best: { blob: Blob; width: number; height: number }; metTarget: boolean }> => {
    let best: { blob: Blob; width: number; height: number } | null = null;
    let preferredSupported = true;

    for (const q of qualitySteps) {
      try {
        const blob = await canvasToBlob(canvas, options.preferredMime, q);
        if (blob.type === options.preferredMime && blob.size > 0) {
          if (!best || blob.size < best.blob.size) {
            best = { blob, width: w, height: h };
          }
          if (blob.size <= options.targetMaxBytes) {
            return { best: { blob, width: w, height: h }, metTarget: true };
          }
        } else {
          preferredSupported = false;
          break;
        }
      } catch {
        preferredSupported = false;
        break;
      }
    }

    if (!preferredSupported && options.fallbackMime) {
      const fallback = await canvasToBlob(canvas, options.fallbackMime);
      if (!best || fallback.size < best.blob.size) {
        best = { blob: fallback, width: w, height: h };
      }
      return {
        best,
        metTarget: fallback.size <= options.targetMaxBytes,
      };
    }

    if (!best) {
      throw new Error('Failed to encode processed garment image.');
    }

    return {
      best,
      metTarget: best.blob.size <= options.targetMaxBytes,
    };
  };

  const renderResized = (w: number, h: number): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) {
      releaseCanvas(c);
      throw new Error('Canvas unavailable.');
    }
    if (options.backgroundFill) {
      ctx.fillStyle = options.backgroundFill;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceCanvas, 0, 0, w, h);
    return c;
  };

  let overallBest: { blob: Blob; width: number; height: number };

  const baseCanvas =
    !options.backgroundFill && initW === sourceCanvas.width && initH === sourceCanvas.height
      ? null
      : renderResized(initW, initH);
  try {
    const target = baseCanvas ?? sourceCanvas;
    const firstPass = await tryEncodeCanvas(target, initW, initH, options.qualitySteps);
    overallBest = firstPass.best;
    if (firstPass.metTarget) {
      return overallBest;
    }
  } finally {
    if (baseCanvas) releaseCanvas(baseCanvas);
  }

  // Only scale dimensions down conservatively if quality steps still exceed byte target
  const currentLongest = Math.max(initW, initH);
  const scaleCandidates: number[] = [];
  if (currentLongest > options.minDimensionFloor) {
    const step1 = Math.max(options.minDimensionFloor, Math.round(currentLongest * 0.84));
    if (step1 < currentLongest) scaleCandidates.push(step1);
    if (step1 > options.minDimensionFloor) {
      scaleCandidates.push(options.minDimensionFloor);
    }
  }

  for (const maxDim of scaleCandidates) {
    const s = maxDim / srcLongest;
    const w = Math.max(1, Math.round(sourceCanvas.width * s));
    const h = Math.max(1, Math.round(sourceCanvas.height * s));
    const downCanvas = renderResized(w, h);
    try {
      const midQuality =
        options.qualitySteps[Math.min(1, options.qualitySteps.length - 1)] ?? 0.74;
      const lowQuality = options.qualitySteps[options.qualitySteps.length - 1] ?? 0.64;
      const nextPass = await tryEncodeCanvas(
        downCanvas,
        w,
        h,
        midQuality === lowQuality ? [midQuality] : [midQuality, lowQuality]
      );
      if (nextPass.best.blob.size < overallBest.blob.size) {
        overallBest = nextPass.best;
      }
      if (nextPass.metTarget) {
        return overallBest;
      }
    } finally {
      releaseCanvas(downCanvas);
    }
  }

  return overallBest;
}

async function createTaggingCompositeBlob(sourceCanvas: HTMLCanvasElement): Promise<Blob> {
  const res = await encodeScaledCanvasAdaptive(sourceCanvas, {
    maxSide: TAGGING_MAX_DIMENSION,
    preferredMime: 'image/jpeg',
    backgroundFill: '#141416',
    targetMaxBytes: TAGGING_TARGET_MAX_BYTES,
    qualitySteps: [0.84, 0.74, 0.64],
    minDimensionFloor: 320,
  });
  return res.blob;
}

async function encodeMasterImageAdaptive(
  sourceCanvas: HTMLCanvasElement
): Promise<{ blob: Blob; width: number; height: number }> {
  return encodeScaledCanvasAdaptive(sourceCanvas, {
    maxSide: MAX_OUTPUT_DIMENSION,
    preferredMime: 'image/webp',
    fallbackMime: 'image/png',
    targetMaxBytes: MASTER_TARGET_MAX_BYTES,
    qualitySteps: [0.88, 0.8, 0.72, 0.64],
    minDimensionFloor: 512,
  });
}

async function encodeThumbnailImageAdaptive(sourceCanvas: HTMLCanvasElement): Promise<Blob> {
  const res = await encodeScaledCanvasAdaptive(sourceCanvas, {
    maxSide: THUMB_MAX_DIMENSION,
    preferredMime: 'image/webp',
    fallbackMime: 'image/png',
    targetMaxBytes: THUMB_TARGET_MAX_BYTES,
    qualitySteps: [0.82, 0.72, 0.6],
    minDimensionFloor: 220,
  });
  return res.blob;
}

function getDefaultQualityMode(): RemovalQualityMode {
  if (typeof navigator !== 'undefined') {
    const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
    if (typeof mem === 'number' && mem <= 1) {
      return 'fast';
    }
  }
  return 'high';
}

function detectCanvasBorderTransparency(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): boolean {
  const data = ctx.getImageData(0, 0, width, height).data;
  let borderSamples = 0;
  let transparentBorder = 0;
  const stepX = Math.max(1, Math.floor(width / 40));
  const stepY = Math.max(1, Math.floor(height / 40));

  for (let x = 0; x < width; x += stepX) {
    borderSamples += 2;
    if ((data[x * 4 + 3] ?? 255) <= 12) transparentBorder += 1;
    if ((data[((height - 1) * width + x) * 4 + 3] ?? 255) <= 12) transparentBorder += 1;
  }
  for (let y = 0; y < height; y += stepY) {
    borderSamples += 2;
    if ((data[y * width * 4 + 3] ?? 255) <= 12) transparentBorder += 1;
    if ((data[(y * width + (width - 1)) * 4 + 3] ?? 255) <= 12) transparentBorder += 1;
  }

  return borderSamples > 0 && transparentBorder / borderSamples >= 0.45;
}

/**
 * Performs conservative alpha mask refinement:
 * 1) Suppresses faint background haze without jagged clipping of soft antialiased edges.
 * 2) Removes isolated background speckles via 8-connected component analysis while keeping
 *    legitimate garment parts/details (collars, buttons, cuffs) near the primary garment body.
 * 3) Conservatively heals 1-2px interior pinholes where >=7 of 8 neighbors are solidly opaque.
 */
export function refineAlphaMask(
  data: Uint8ClampedArray,
  width: number,
  height: number
): MaskQualityReport {
  const total = width * height;
  if (total === 0) {
    return {
      foregroundCoverage: 0,
      lowAlphaNoiseRatio: 0,
      componentCount: 0,
      smallFragmentCount: 0,
      removedSpecklePixels: 0,
      filledPinholePixels: 0,
      borderContactRatio: 0,
      qualityWarning: 'Mask is empty.',
    };
  }

  let lowAlphaBeforeCount = 0;
  const fgBinary = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) {
    const aIdx = i * 4 + 3;
    const a = data[aIdx] ?? 0;
    if (a > 0 && a <= 34) lowAlphaBeforeCount += 1;
    if (a <= 18) {
      data[aIdx] = 0;
    } else if (a < 34) {
      const t = (a - 18) / 16;
      const nextA = Math.round(t * 34);
      data[aIdx] = nextA;
      if (nextA >= 28) fgBinary[i] = 1;
    } else {
      fgBinary[i] = 1;
    }
  }

  interface ComponentInfo {
    pixels: number[];
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    alphaSum: number;
  }

  const visited = new Uint8Array(total);
  const compIdAt = new Int32Array(total).fill(-1);
  const components: ComponentInfo[] = [];
  const stack: number[] = [];

  for (let i = 0; i < total; i += 1) {
    if (fgBinary[i] === 0 || visited[i] === 1) continue;
    const compIdx = components.length;
    visited[i] = 1;
    stack.push(i);
    const pixels: number[] = [];
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    let alphaSum = 0;

    while (stack.length > 0) {
      const idx = stack.pop()!;
      pixels.push(idx);
      compIdAt[idx] = compIdx;
      alphaSum += data[idx * 4 + 3] ?? 0;
      const x = idx % width;
      const y = (idx - x) / width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const nIdx = ny * width + nx;
          if (fgBinary[nIdx] === 1 && visited[nIdx] === 0) {
            visited[nIdx] = 1;
            stack.push(nIdx);
          }
        }
      }
    }
    components.push({ pixels, minX, minY, maxX, maxY, alphaSum });
  }

  const ranked = components.map((comp, origIdx) => ({ comp, origIdx }));
  ranked.sort((a, b) => b.comp.pixels.length - a.comp.pixels.length);
  const primaryEntry = ranked[0];
  let removedSpecklePixels = 0;
  let keptComponents = 0;
  let smallFragmentCount = 0;

  if (primaryEntry) {
    const primary = primaryEntry.comp;
    const primaryOrigIdx = primaryEntry.origIdx;
    const primarySize = primary.pixels.length;
    const substantialThreshold = Math.max(80, Math.round(primarySize * 0.04));
    const tightDetailRadius = Math.max(4, Math.min(8, Math.round(Math.max(width, height) * 0.007)));

    const isAdjacentToPrimary = (comp: ComponentInfo): boolean => {
      if (
        comp.maxX < primary.minX - tightDetailRadius ||
        comp.minX > primary.maxX + tightDetailRadius ||
        comp.maxY < primary.minY - tightDetailRadius ||
        comp.minY > primary.maxY + tightDetailRadius
      ) {
        return false;
      }
      const stride = Math.max(1, Math.floor(comp.pixels.length / 40));
      for (let k = 0; k < comp.pixels.length; k += stride) {
        const pIdx = comp.pixels[k]!;
        const px = pIdx % width;
        const py = (pIdx - px) / width;
        const x0 = Math.max(0, px - tightDetailRadius);
        const x1 = Math.min(width - 1, px + tightDetailRadius);
        const y0 = Math.max(0, py - tightDetailRadius);
        const y1 = Math.min(height - 1, py + tightDetailRadius);
        for (let ny = y0; ny <= y1; ny += 1) {
          for (let nx = x0; nx <= x1; nx += 1) {
            const nIdx = ny * width + nx;
            if (compIdAt[nIdx] === primaryOrigIdx && (data[nIdx * 4 + 3] ?? 0) >= 160) {
              return true;
            }
          }
        }
      }
      return false;
    };

    for (let c = 0; c < ranked.length; c += 1) {
      const comp = ranked[c]!.comp;
      const size = comp.pixels.length;
      const meanAlpha = comp.alphaSum / Math.max(1, size);

      const keep =
        c === 0 ||
        (size >= substantialThreshold && meanAlpha >= 140) ||
        (meanAlpha >= 165 && size >= 12 && isAdjacentToPrimary(comp));

      if (keep) {
        keptComponents += 1;
        if (c > 0 && size < substantialThreshold) {
          smallFragmentCount += 1;
        }
      } else {
        smallFragmentCount += 1;
        for (const pIdx of comp.pixels) {
          data[pIdx * 4 + 3] = 0;
          fgBinary[pIdx] = 0;
          removedSpecklePixels += 1;
        }
      }
    }
  }

  let filledPinholePixels = 0;
  for (let pass = 0; pass < 2; pass += 1) {
    const pinholeEdits: Array<{ idx: number; alpha: number }> = [];
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const idx = y * width + x;
        const a = data[idx * 4 + 3] ?? 0;
        if (a >= 160) continue;

        let solidNeighbors = 0;
        let alphaSum = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            const na = data[((y + dy) * width + (x + dx)) * 4 + 3] ?? 0;
            if (na >= 180) {
              solidNeighbors += 1;
              alphaSum += na;
            }
          }
        }

        if (solidNeighbors >= 6 + pass) {
          pinholeEdits.push({ idx, alpha: Math.round(alphaSum / solidNeighbors) });
        }
      }
    }
    for (const edit of pinholeEdits) {
      data[edit.idx * 4 + 3] = edit.alpha;
      filledPinholePixels += 1;
    }
  }

  let foregroundPixels = 0;
  let lowAlphaAfter = 0;
  let borderPixels = 0;
  let borderForeground = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      const a = data[idx * 4 + 3] ?? 0;
      if (a > 0 && a <= 34) lowAlphaAfter += 1;
      if (a >= 36) foregroundPixels += 1;
      if (x < 2 || x >= width - 2 || y < 2 || y >= height - 2) {
        borderPixels += 1;
        if (a >= 60) borderForeground += 1;
      }
    }
  }

  const foregroundCoverage = foregroundPixels / total;
  const lowAlphaNoiseRatio = Math.max(lowAlphaAfter, lowAlphaBeforeCount * 0.5) / total;
  const borderContactRatio = borderPixels > 0 ? borderForeground / borderPixels : 0;

  let qualityWarning: string | null = null;
  if (foregroundCoverage < 0.04) {
    qualityWarning =
      'Too little garment foreground remained. Retry with Higher Quality or Keep Original Photo.';
  } else if (foregroundCoverage > 0.94) {
    qualityWarning = 'Background could not be separated cleanly. Retry or Keep Original Photo.';
  } else if (
    smallFragmentCount > 14 ||
    (lowAlphaBeforeCount / total > 0.08 && removedSpecklePixels / total > 0.03)
  ) {
    qualityWarning =
      'Residual background noise was cleaned up; verify edges or retry with Higher Quality.';
  } else if (borderContactRatio > 0.45 && keptComponents > 4) {
    qualityWarning = 'Background residue may remain near frame edges.';
  }

  return {
    foregroundCoverage,
    lowAlphaNoiseRatio,
    componentCount: keptComponents,
    smallFragmentCount,
    removedSpecklePixels,
    filledPinholePixels,
    borderContactRatio,
    qualityWarning,
  };
}

function buildRefinedCanvasFromRgba(
  rgbaBytes: Uint8ClampedArray,
  width: number,
  height: number
): {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  hasAlphaTransparency: boolean;
  qualityReport: MaskQualityReport;
} {
  const qualityReport = refineAlphaMask(rgbaBytes, width, height);

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let transparentPixels = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const a = rgbaBytes[(y * width + x) * 4 + 3] ?? 0;
      if (a <= 22) {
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

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = width;
  srcCanvas.height = height;
  try {
    const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
    if (!srcCtx) throw new Error('Canvas unavailable.');
    const safeBytes = new Uint8ClampedArray(rgbaBytes.length);
    safeBytes.set(rgbaBytes);
    srcCtx.putImageData(new ImageData(safeBytes, width, height), 0, 0);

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
    if (!outCtx) {
      releaseCanvas(outCanvas);
      throw new Error('Canvas unavailable.');
    }

    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(
      srcCanvas,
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
      qualityReport,
    };
  } finally {
    releaseCanvas(srcCanvas);
  }
}

const DEFAULT_REMOVAL_TIMEOUT_MS = 90_000;

let queueTail: Promise<void> = Promise.resolve();
let segWorker: Worker | null = null;
let segJobCounter = 0;

function terminateWorker(): void {
  if (segWorker) {
    segWorker.terminate();
    segWorker = null;
  }
}

function getOrCreateWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return null;
  }
  if (!segWorker) {
    try {
      segWorker = new Worker(new URL('./segmentation.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      return null;
    }
  }
  return segWorker;
}

function runSerialized<T>(task: () => Promise<T>): Promise<T> {
  const run = queueTail.then(task, task);
  queueTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

type WorkerOutMsg =
  | {
      type: 'progress';
      id: number;
      stage: RemovalProgressInfo['stage'];
      key: string;
      current: number;
      total: number;
    }
  | {
      type: 'preloaded';
      id: number;
      stats: ModelAssetStats;
    }
  | {
      type: 'result';
      id: number;
      rgbaBuffer: ArrayBuffer;
      width: number;
      height: number;
      stats: ModelAssetStats;
    }
  | {
      type: 'error';
      id: number;
      message: string;
      rawMessage: string;
    };

async function runWorkerPreload(
  model: RemovalModelVariant,
  device: RemovalDevicePreference
): Promise<void> {
  const worker = getOrCreateWorker();
  if (!worker) {
    throw new Error('WORKER_UNAVAILABLE');
  }

  const jobId = ++segJobCounter;
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    };
    const onMessage = (ev: MessageEvent<WorkerOutMsg>) => {
      const msg = ev.data;
      if (!msg || msg.id !== jobId) return;
      if (msg.type === 'preloaded') {
        cleanup();
        resolve();
      } else if (msg.type === 'error') {
        cleanup();
        terminateWorker();
        reject(new Error(msg.message));
      }
    };
    const onError = () => {
      cleanup();
      terminateWorker();
      reject(new Error('WORKER_FAILED'));
    };
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.postMessage({ type: 'preload', id: jobId, model, device });
  });
}

async function runWorkerSegmentation(
  rgbaBuffer: ArrayBuffer,
  width: number,
  height: number,
  model: RemovalModelVariant,
  device: RemovalDevicePreference,
  timeoutMs: number,
  signal?: AbortSignal,
  onProgress?: (info: RemovalProgressInfo) => void
): Promise<{ rgbaBuffer: ArrayBuffer; stats: ModelAssetStats }> {
  const worker = getOrCreateWorker();
  if (!worker) {
    throw new Error('WORKER_UNAVAILABLE');
  }

  if (signal?.aborted) {
    throw new DOMException('Cancelled', 'AbortError');
  }

  const jobId = ++segJobCounter;

  return new Promise<{ rgbaBuffer: ArrayBuffer; stats: ModelAssetStats }>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    };

    const failAndTerminate = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      // Terminate worker immediately so ONNX/WASM execution stops and poisoned @imgly memoize clears
      terminateWorker();
      reject(err);
    };

    const onAbort = () => {
      failAndTerminate(new DOMException('Cancelled', 'AbortError'));
    };

    const timer = setTimeout(() => {
      failAndTerminate(
        new Error(
          'Background removal timed out on a slow connection or device. Tap Retry Removal or Keep Original Photo.'
        )
      );
    }, timeoutMs);

    const onMessage = (ev: MessageEvent<WorkerOutMsg>) => {
      const msg = ev.data;
      if (!msg || msg.id !== jobId || settled) return;

      if (msg.type === 'progress') {
        onProgress?.({
          stage: msg.stage,
          key: msg.key,
          current: msg.current,
          total: msg.total,
        });
        return;
      }

      if (msg.type === 'result') {
        settled = true;
        cleanup();
        resolve({ rgbaBuffer: msg.rgbaBuffer, stats: msg.stats });
        return;
      }

      if (msg.type === 'error') {
        failAndTerminate(new Error(msg.message));
      }
    };

    const onError = () => {
      failAndTerminate(new Error('WORKER_FAILED'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.postMessage(
      { type: 'segment', id: jobId, rgbaBuffer, width, height, model, device },
      [rgbaBuffer]
    );
  });
}

let fallbackLoader: ModelAssetLoader | null = null;
let fallbackInferenceBusy = false;

async function runFallbackSegmentation(
  rgbaCopy: Uint8ClampedArray,
  width: number,
  height: number,
  model: RemovalModelVariant,
  device: RemovalDevicePreference,
  timeoutMs: number,
  signal?: AbortSignal,
  onProgress?: (info: RemovalProgressInfo) => void
): Promise<{ rgbaBuffer: ArrayBuffer; stats: ModelAssetStats }> {
  if (fallbackInferenceBusy) {
    throw new Error(
      'Previous segmentation task is still shutting down cleanly. Please wait a moment and tap Retry Removal.'
    );
  }
  if (!fallbackLoader) {
    fallbackLoader = new ModelAssetLoader({ publicPath: MODEL_PUBLIC_PATH });
  }
  const loader = fallbackLoader;
  await evictStaleModelCaches();

  const abortController = new AbortController();
  const onExternalAbort = () => abortController.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  const originalFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null;
  if (originalFetch) {
    globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const sig = abortController.signal;
      const nextInit: RequestInit | undefined =
        sig && !init?.signal ? { ...init, signal: sig } : init;
      return loader.fetchAssetResponse(input, nextInit);
    };
  }

  fallbackInferenceBusy = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    await loader.ensureManifest(abortController.signal);
    const { removeBackground } = await import('@imgly/background-removal');
    const rawBlob = new Blob([rgbaCopy.buffer as ArrayBuffer], {
      type: `image/x-rgba8;width=${width};height=${height}`,
    });

    const jobPromise = removeBackground(rawBlob, {
      publicPath: MODEL_PUBLIC_PATH,
      model,
      device,
      output: { format: 'image/x-rgba8', quality: 1 },
      progress: (key: string, current: number, total: number) => {
        const stage: RemovalProgressInfo['stage'] = key.startsWith('fetch:')
          ? 'download'
          : key.startsWith('compute:encode')
            ? 'finalize'
            : key.startsWith('compute:')
              ? 'segment'
              : 'prepare';
        onProgress?.({ stage, key, current, total });
      },
    }).finally(() => {
      fallbackInferenceBusy = false;
    });

    const timeoutPromise = new Promise<never>((_, reject) => {
      const onTimeoutAbort = () => reject(new DOMException('Cancelled', 'AbortError'));
      abortController.signal.addEventListener('abort', onTimeoutAbort, { once: true });
      timer = setTimeout(() => {
        abortController.abort();
        reject(
          new Error(
            'Background removal timed out on a slow connection or device. Tap Retry Removal or Keep Original Photo.'
          )
        );
      }, timeoutMs);
    });

    const outBlob = await Promise.race([jobPromise, timeoutPromise]);
    const outBuf = await outBlob.arrayBuffer();
    return { rgbaBuffer: outBuf, stats: { ...loader.stats } };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new Error(formatBackgroundRemovalError(err));
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
    if (originalFetch) {
      globalThis.fetch = originalFetch;
    }
  }
}

const preloadPromises = new Map<string, Promise<void>>();

/**
 * Deduplicates model/WASM preloading in the isolated worker and warms the memoized ONNX session.
 */
export function preloadBackgroundRemoval(options?: {
  model?: RemovalModelVariant;
  device?: RemovalDevicePreference;
}): Promise<void> {
  const model = options?.model ?? 'isnet_fp16';
  const device = options?.device ?? 'cpu';
  const key = `${model}:${device}`;
  const existing = preloadPromises.get(key);
  if (existing) return existing;

  const promise = runSerialized(async () => {
    try {
      await runWorkerPreload(model, device);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'WORKER_UNAVAILABLE' || msg === 'WORKER_FAILED') {
        const loader = fallbackLoader ?? (fallbackLoader = new ModelAssetLoader());
        await loader.ensureManifest();
        const { preload } = await import('@imgly/background-removal');
        await preload({
          publicPath: MODEL_PUBLIC_PATH,
          model,
          device,
          output: { format: 'image/x-rgba8', quality: 1 },
        });
      } else {
        throw err;
      }
    }
  }).catch((err) => {
    preloadPromises.delete(key);
    throw err;
  });

  preloadPromises.set(key, promise);
  return promise;
}

/**
 * Re-encodes an existing stored garment image into adaptive <=768px WebP master + <=300px thumbnail
 * while preserving transparency and aspect ratio.
 */
export async function reencodeStoredGarmentImages(inputBlob: Blob): Promise<{
  imageBlob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
}> {
  const { canvas } = await decodeImageToCanvas(inputBlob, MAX_OUTPUT_DIMENSION);
  try {
    const [master, thumbBlob] = await Promise.all([
      encodeMasterImageAdaptive(canvas),
      encodeThumbnailImageAdaptive(canvas),
    ]);
    return {
      imageBlob: master.blob,
      thumbBlob,
      width: master.width,
      height: master.height,
    };
  } finally {
    releaseCanvas(canvas);
  }
}

export async function processGarmentWithBackgroundRemoval(
  inputBlob: Blob,
  options?: {
    signal?: AbortSignal;
    model?: RemovalModelVariant;
    qualityMode?: RemovalQualityMode;
    device?: RemovalDevicePreference;
    timeoutMs?: number;
    onProgress?: (info: RemovalProgressInfo) => void;
  }
): Promise<ProcessedGarmentImage> {
  const totalStart = performance.now();
  const qualityModeUsed: RemovalQualityMode =
    options?.qualityMode ??
    (options?.model === 'isnet_quint8'
      ? 'fast'
      : options?.model === 'isnet_fp16'
        ? 'high'
        : getDefaultQualityMode());
  const model: RemovalModelVariant =
    options?.model ?? (qualityModeUsed === 'high' ? 'isnet_fp16' : 'isnet_quint8');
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

    const preScaleMax = getPreScaleLimit(qualityModeUsed);
    const { canvas: preCanvas, width: preW, height: preH } = await decodeImageToCanvas(
      inputBlob,
      preScaleMax
    );

    let alreadyCutout = false;
    let rawRgba: Uint8ClampedArray;
    try {
      const preCtx = preCanvas.getContext('2d', { willReadFrequently: true });
      if (!preCtx) throw new Error('Canvas unavailable.');
      alreadyCutout = detectCanvasBorderTransparency(preCtx, preW, preH);
      rawRgba = new Uint8ClampedArray(preCtx.getImageData(0, 0, preW, preH).data);
    } finally {
      // Explicitly release pre-scale canvas BEFORE ONNX inference allocates model tensors
      releaseCanvas(preCanvas);
    }
    const preProcessMs = Math.round(performance.now() - preStart);

    if (options?.signal?.aborted) {
      throw new DOMException('Cancelled', 'AbortError');
    }

    const inferenceStart = performance.now();
    const deviceUsed: RemovalDevicePreference = requestedDevice;
    let workerUsed = false;
    let assetStats: ModelAssetStats | undefined;
    let outputRgba: Uint8ClampedArray;

    if (alreadyCutout) {
      options?.onProgress?.({ stage: 'finalize', key: 'compute:encode', current: 3, total: 4 });
      outputRgba = rawRgba;
    } else {
      // Keep a backup view/buffer only if worker startup fails and needs main-thread fallback
      const transferCopy = rawRgba.slice();
      try {
        const res = await runWorkerSegmentation(
          transferCopy.buffer,
          preW,
          preH,
          model,
          requestedDevice,
          timeoutMs,
          options?.signal,
          options?.onProgress
        );
        workerUsed = true;
        assetStats = res.stats;
        outputRgba = new Uint8ClampedArray(res.rgbaBuffer);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'WORKER_UNAVAILABLE' || msg === 'WORKER_FAILED') {
          const fallbackRes = await runFallbackSegmentation(
            rawRgba,
            preW,
            preH,
            model,
            requestedDevice,
            timeoutMs,
            options?.signal,
            options?.onProgress
          );
          assetStats = fallbackRes.stats;
          outputRgba = new Uint8ClampedArray(fallbackRes.rgbaBuffer);
        } else {
          throw err;
        }
      }
    }
    const inferenceAndInitMs = Math.round(performance.now() - inferenceStart);

    if (options?.signal?.aborted) {
      throw new DOMException('Cancelled', 'AbortError');
    }

    const postStart = performance.now();
    const trimmed = buildRefinedCanvasFromRgba(outputRgba, preW, preH);
    try {
      const ctx = trimmed.canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Canvas unavailable.');

      const colorHex = extractDominantColor(ctx, trimmed.width, trimmed.height, true);
      const { colorName, undertone } = describeHexColor(colorHex);
      const [master, thumbBlob, taggingBlob] = await Promise.all([
        encodeMasterImageAdaptive(trimmed.canvas),
        encodeThumbnailImageAdaptive(trimmed.canvas),
        createTaggingCompositeBlob(trimmed.canvas),
      ]);
      const imageHash = await computeBlobSha256(master.blob);
      const postProcessMs = Math.round(performance.now() - postStart);
      const totalMs = Math.round(performance.now() - totalStart);

      return {
        imageBlob: master.blob,
        thumbBlob,
        width: master.width,
        height: master.height,
        cutoutStatus: trimmed.hasAlphaTransparency ? 'transparent' : 'original',
        qualityModeUsed,
        qualityReport: trimmed.qualityReport,
        colorHex,
        colorName,
        undertone,
        taggingBlob,
        imageHash,
        timings: {
          model,
          deviceUsed,
          preProcessMs,
          inferenceAndInitMs,
          postProcessMs,
          totalMs,
          workerUsed,
          assetStats,
        },
      };
    } finally {
      releaseCanvas(trimmed.canvas);
    }
  });
}

export async function computeBlobSha256(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  if (
    typeof crypto !== 'undefined' &&
    crypto.subtle &&
    typeof crypto.subtle.digest === 'function'
  ) {
    const digest = await crypto.subtle.digest('SHA-256', buf);
    const bytes = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < bytes.length; i += 1) {
      hex += bytes[i]!.toString(16).padStart(2, '0');
    }
    return hex;
  }
  // Deterministic non-crypto fallback for restricted test environments
  const bytes = new Uint8Array(buf);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i]!;
    h1 = Math.imul(h1 ^ b, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ b, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}${bytes.length.toString(16).padStart(8, '0')}`;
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
    const [master, thumbBlob, taggingBlob] = await Promise.all([
      encodeMasterImageAdaptive(canvas),
      encodeThumbnailImageAdaptive(canvas),
      createTaggingCompositeBlob(canvas),
    ]);
    const imageHash = await computeBlobSha256(master.blob);

    return {
      imageBlob: master.blob,
      thumbBlob,
      width: master.width,
      height: master.height,
      cutoutStatus: 'original',
      colorHex,
      colorName,
      undertone,
      taggingBlob,
      imageHash,
    };
  } finally {
    releaseCanvas(canvas);
  }
}

/**
 * Prepares an externally processed garment image (from ChatGPT / ZIP / JSON smart import):
 * - Decodes with orientation awareness and <= 768px cap without running background removal or vision APIs
 * - Detects transparency automatically and preserves alpha
 * - Encodes adaptive <= 768px WebP master and auto-generates <= 300px WebP thumbnail
 * - Computes SHA-256 fingerprint for duplicate detection
 */
export async function prepareImportedGarmentImage(
  inputBlob: Blob,
  suppliedThumbBlob?: Blob | null
): Promise<{
  imageBlob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
  cutoutStatus: 'transparent' | 'original';
  colorHex: string;
  colorName: string;
  undertone: Undertone;
  imageHash: string;
}> {
  const { canvas, width, height } = await decodeImageToCanvas(inputBlob, MAX_OUTPUT_DIMENSION);
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas unavailable.');

    const hasTransparency = detectCanvasBorderTransparency(ctx, width, height);
    const colorHex = extractDominantColor(ctx, width, height, hasTransparency);
    const { colorName, undertone } = describeHexColor(colorHex);

    const master = await encodeMasterImageAdaptive(canvas);

    let thumbBlob: Blob;
    if (suppliedThumbBlob && suppliedThumbBlob.size > 0) {
      try {
        const thumbDecoded = await decodeImageToCanvas(suppliedThumbBlob, THUMB_MAX_DIMENSION);
        try {
          thumbBlob = await encodeThumbnailImageAdaptive(thumbDecoded.canvas);
        } finally {
          releaseCanvas(thumbDecoded.canvas);
        }
      } catch {
        thumbBlob = await encodeThumbnailImageAdaptive(canvas);
      }
    } else {
      thumbBlob = await encodeThumbnailImageAdaptive(canvas);
    }

    const imageHash = await computeBlobSha256(master.blob);

    return {
      imageBlob: master.blob,
      thumbBlob,
      width: master.width,
      height: master.height,
      cutoutStatus: hasTransparency ? 'transparent' : 'original',
      colorHex,
      colorName,
      undertone,
      imageHash,
    };
  } finally {
    releaseCanvas(canvas);
  }
}
