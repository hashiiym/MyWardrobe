import { describe, expect, it } from 'vitest';
import { refineAlphaMask } from '@/lib/image/pipeline';

function createRgbaBuffer(width: number, height: number): Uint8ClampedArray {
  return new Uint8ClampedArray(width * height * 4);
}

function setPixelAlpha(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  alpha: number
) {
  const idx = (y * width + x) * 4;
  data[idx] = 220;
  data[idx + 1] = 220;
  data[idx + 2] = 220;
  data[idx + 3] = alpha;
}

function fillRectAlpha(
  data: Uint8ClampedArray,
  width: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  alpha: number
) {
  for (let y = y0; y < y0 + h; y += 1) {
    for (let x = x0; x < x0 + w; x += 1) {
      setPixelAlpha(data, width, x, y, alpha);
    }
  }
}

describe('refineAlphaMask (Phase 4C.1)', () => {
  it('suppresses low-alpha haze and isolated speckles while preserving soft edges and nearby garment details', () => {
    const w = 100;
    const h = 100;
    const data = createRgbaBuffer(w, h);

    // Primary garment torso: 40x50 centered at (30..69, 25..74)
    fillRectAlpha(data, w, 30, 25, 40, 50, 255);

    // Soft antialiased edge column at x=29
    for (let y = 26; y < 74; y += 1) {
      setPixelAlpha(data, w, 29, y, 128);
    }

    // Small nearby cuff/collar detail (5x4 = 20px) within 3px of garment top
    fillRectAlpha(data, w, 46, 20, 5, 4, 255);

    // Faint background haze (alpha <= 18) scattered near corners
    fillRectAlpha(data, w, 2, 2, 10, 10, 14);

    // Isolated distant background speckles far from garment (2x2 = 4px)
    fillRectAlpha(data, w, 5, 85, 2, 2, 210);
    fillRectAlpha(data, w, 90, 90, 2, 2, 220);

    // Single 1px interior pinhole inside solid garment at (50, 50)
    setPixelAlpha(data, w, 50, 50, 0);

    const report = refineAlphaMask(data, w, h);

    // Low-alpha haze cleared
    expect(data[(2 * w + 2) * 4 + 3]).toBe(0);
    // Distant isolated background speckles removed
    expect(data[(85 * w + 5) * 4 + 3]).toBe(0);
    expect(data[(90 * w + 90) * 4 + 3]).toBe(0);
    expect(report.removedSpecklePixels).toBeGreaterThanOrEqual(8);

    // Soft antialiased boundary kept smooth (not harshly binary clipped)
    expect(data[(40 * w + 29) * 4 + 3]).toBe(128);

    // Nearby small garment detail preserved
    expect(data[(21 * w + 48) * 4 + 3]).toBe(255);

    // Interior 1px pinhole healed
    expect(data[(50 * w + 50) * 4 + 3]).toBeGreaterThanOrEqual(200);
    expect(report.filledPinholePixels).toBeGreaterThanOrEqual(1);
    expect(report.qualityWarning).toBeNull();
  });

  it('flags qualityWarning when foreground is wiped or unseparated', () => {
    const w = 60;
    const h = 60;

    // Case A: nearly erased foreground
    const erased = createRgbaBuffer(w, h);
    fillRectAlpha(erased, w, 25, 25, 6, 6, 255); // 36 / 3600 = 1%
    const rA = refineAlphaMask(erased, w, h);
    expect(rA.qualityWarning).toMatch(/Too little garment foreground/i);

    // Case B: unseparated frame (>94% opaque)
    const solid = createRgbaBuffer(w, h);
    fillRectAlpha(solid, w, 0, 0, 60, 60, 255);
    const rB = refineAlphaMask(solid, w, h);
    expect(rB.qualityWarning).toMatch(/Background could not be separated/i);
  });
});
