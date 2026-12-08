import { describe, expect, it } from 'vitest';
import { extractDominantColorFromImageData } from '@/lib/image/pipeline';

describe('Dominant garment color extraction', () => {
  it('preserves chromatic garment hue over dark crease/shadow pixels', () => {
    const width = 40;
    const height = 40;
    const data = new Uint8ClampedArray(width * height * 4);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        // 55% navy blue fabric, 45% dark shadow/neutral crease
        if ((x + y) % 10 < 6) {
          data[idx] = 38;
          data[idx + 1] = 62;
          data[idx + 2] = 110;
          data[idx + 3] = 255;
        } else {
          data[idx] = 28;
          data[idx + 1] = 28;
          data[idx + 2] = 30;
          data[idx + 3] = 255;
        }
      }
    }

    const hex = extractDominantColorFromImageData(data, width, height, true);
    const b = parseInt(hex.slice(5, 7), 16);
    const r = parseInt(hex.slice(1, 3), 16);
    expect(b).toBeGreaterThan(r + 40);
  });

  it('ignores transparent background pixels when alphaOnly is true', () => {
    const width = 20;
    const height = 20;
    const data = new Uint8ClampedArray(width * height * 4);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        if (x < 10 && y < 10) {
          // Opaque blush garment region
          data[idx] = 216;
          data[idx + 1] = 183;
          data[idx + 2] = 180;
          data[idx + 3] = 255;
        } else {
          // Transparent bright green chroma-key background that must be ignored
          data[idx] = 0;
          data[idx + 1] = 255;
          data[idx + 2] = 0;
          data[idx + 3] = 0;
        }
      }
    }

    const hex = extractDominantColorFromImageData(data, width, height, true);
    expect(hex).toBe('#D8B7B4');
  });
});
