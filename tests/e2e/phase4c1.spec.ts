import { expect, test } from '@playwright/test';
import path from 'node:path';

test.describe('Phase 4C.1 Segmentation Quality & Adaptive Refinement', () => {
  test('preserves already-transparent PNG inputs cleanly without calling external CDN', async ({
    page,
  }) => {
    let cdnRequests = 0;
    await page.route('https://staticimgly.com/**', (route) => {
      cdnRequests += 1;
      return route.abort();
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/wardrobe/add?mode=upload', { waitUntil: 'networkidle' });

    await page
      .getByLabel('Upload garment photo from gallery')
      .setInputFiles(path.resolve('public/assets/garments/white-shirt.png'));

    const saveBtn = page.getByRole('button', { name: /Save to Wardrobe/i });
    await expect(saveBtn).toBeVisible({ timeout: 10_000 });
    expect(cdnRequests).toBe(0);

    // Ensure preserved cutout retains transparency rather than falling back to opaque original
    await expect(page.getByText('Original Photo (Opaque)')).toBeHidden();
  });

  test('exposes Retry Higher Quality when uploaded cutout triggers fast-mode path', async ({
    page,
  }) => {
    await page.route('https://staticimgly.com/**', (route) => route.abort());
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/wardrobe/add?mode=upload&quality=fast', { waitUntil: 'networkidle' });

    // Transparent PNG completes locally with qualityModeUsed = 'fast', surfacing Retry Higher Quality
    await page
      .getByLabel('Upload garment photo from gallery')
      .setInputFiles(path.resolve('public/assets/garments/checked-shirt.png'));

    await expect(page.getByRole('button', { name: /Save to Wardrobe/i })).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByRole('button', { name: /Retry Higher Quality/i })).toBeVisible();
  });
});
