import type { Undertone } from '@/types/wardrobe';

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB default cap
export const MAX_OUTPUT_DIMENSION = 800;
export const TAGGING_MAX_DIMENSION = 448;

export interface ProcessedGarmentImage {
  imageBlob: Blob;
  width: number;
  height: number;
  cutoutStatus: 'transparent' | 'original';
  colorHex: string;
  colorName: string;
  undertone: Undertone;
  taggingBlob: Blob;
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
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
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

function extractDominantColor(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  alphaOnly: boolean
): string {
  const data = ctx.getImageData(0, 0, width, height).data;
  const stride = Math.max(1, Math.floor((width * height) / 4000));

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;

  const startX = alphaOnly ? 0 : Math.floor(width * 0.25);
  const endX = alphaOnly ? width : Math.ceil(width * 0.75);
  const startY = alphaOnly ? 0 : Math.floor(height * 0.25);
  const endY = alphaOnly ? height : Math.ceil(height * 0.75);

  for (let y = startY; y < endY; y += stride) {
    for (let x = startX; x < endX; x += stride) {
      const idx = (y * width + x) * 4;
      const a = data[idx + 3] ?? 0;
      if (alphaOnly && a < 160) continue;
      rSum += data[idx] ?? 0;
      gSum += data[idx + 1] ?? 0;
      bSum += data[idx + 2] ?? 0;
      count += 1;
    }
  }

  if (count === 0) return '#888888';
  return rgbToHex(rSum / count, gSum / count, bSum / count);
}

async function createTaggingCompositeBlob(
  sourceCanvas: HTMLCanvasElement
): Promise<Blob> {
  const longest = Math.max(sourceCanvas.width, sourceCanvas.height);
  const scale = longest > TAGGING_MAX_DIMENSION ? TAGGING_MAX_DIMENSION / longest : 1;
  const w = Math.max(1, Math.round(sourceCanvas.width * scale));
  const h = Math.max(1, Math.round(sourceCanvas.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');

  ctx.fillStyle = '#141416';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(sourceCanvas, 0, 0, w, h);
  return canvasToBlob(canvas, 'image/jpeg', 0.86);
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
    throw new Error('Background removal removed the entire subject. Please retry or keep original.');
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
}

export async function processGarmentWithBackgroundRemoval(
  inputBlob: Blob,
  options?: { signal?: AbortSignal }
): Promise<ProcessedGarmentImage> {
  if (options?.signal?.aborted) {
    throw new DOMException('Cancelled', 'AbortError');
  }

  // Downscale oversized camera photos before WASM segmentation to avoid mobile OOM
  const { canvas: preCanvas } = await decodeImageToCanvas(inputBlob, 1280);
  const workingBlob = await canvasToBlob(preCanvas, 'image/png');

  if (options?.signal?.aborted) {
    throw new DOMException('Cancelled', 'AbortError');
  }

  const { removeBackground } = await import('@imgly/background-removal');
  const segmentedBlob = await removeBackground(workingBlob, {
    model: 'isnet_fp16',
    output: { format: 'image/png', quality: 0.92 },
  });

  if (options?.signal?.aborted) {
    throw new DOMException('Cancelled', 'AbortError');
  }

  const trimmed = await trimAndNormalizeCutout(segmentedBlob);
  const ctx = trimmed.canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas unavailable.');

  const colorHex = extractDominantColor(ctx, trimmed.width, trimmed.height, true);
  const { colorName, undertone } = describeHexColor(colorHex);
  const imageBlob = await canvasToBlob(trimmed.canvas, 'image/png');
  const taggingBlob = await createTaggingCompositeBlob(trimmed.canvas);

  return {
    imageBlob,
    width: trimmed.width,
    height: trimmed.height,
    cutoutStatus: trimmed.hasAlphaTransparency ? 'transparent' : 'original',
    colorHex,
    colorName,
    undertone,
    taggingBlob,
  };
}

export async function processOriginalGarmentFallback(
  inputBlob: Blob
): Promise<ProcessedGarmentImage> {
  const { canvas, width, height } = await decodeImageToCanvas(inputBlob, MAX_OUTPUT_DIMENSION);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas unavailable.');

  const colorHex = extractDominantColor(ctx, width, height, false);
  const { colorName, undertone } = describeHexColor(colorHex);
  const imageBlob = await canvasToBlob(canvas, 'image/png');
  const taggingBlob = await createTaggingCompositeBlob(canvas);

  return {
    imageBlob,
    width,
    height,
    cutoutStatus: 'original',
    colorHex,
    colorName,
    undertone,
    taggingBlob,
  };
}
