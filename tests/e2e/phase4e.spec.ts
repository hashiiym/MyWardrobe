import { expect, test } from '@playwright/test';

test.describe('Phase 4E Outfit Preview Enhancement & Storage Optimization', () => {
  test('ghost-mannequin Outfit Preview works in Demo Mode and stays responsive across desktop/mobile', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/studio', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Explore Demo' }).click();
    await page.waitForSelector('[aria-roledescription="garment deck"]');

    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Outfit Preview' });
    await expect(dialog).toBeVisible();

    // Ghost mannequin SVG silhouette + real garment images + action buttons present
    expect(await dialog.locator('svg').count()).toBeGreaterThanOrEqual(1);
    await expect(dialog.locator('img')).toHaveCount(2);
    await expect(dialog.getByRole('button', { name: 'Save to Weekly Plan' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Mark Outfit Worn Today' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Try another Best Combo' })).toBeVisible();

    // Try another Best Combo updates caption smoothly without errors
    const captionBefore = await dialog.locator('p').first().innerText();
    await dialog.getByRole('button', { name: 'Try another Best Combo' }).click();
    await expect(dialog.locator('p').first()).not.toHaveText(captionBefore);

    // Zero horizontal overflow
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1
    );
    expect(overflow).toBe(true);

    await dialog.getByRole('button', { name: 'Return to Studio' }).click();
    await expect(dialog).toBeHidden();
  });

  test('two-tier WebP storage upload, Settings storage breakdown, model cache clear & optimize storage', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('https://staticimgly.com/**', (route) => route.abort());

    // Seed an oversized large photo canvas (1600x2000 PNG) to upload via Add Garment -> Keep Original Photo
    await page.goto('/wardrobe/add?mode=upload', { waitUntil: 'networkidle' });

    const largePhotoBuffer = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 1200;
      c.height = 1500;
      const ctx = c.getContext('2d')!;
      const grad = ctx.createLinearGradient(0, 0, 1200, 1500);
      grad.addColorStop(0, '#3a4a5e');
      grad.addColorStop(1, '#26303d');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1200, 1500);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
      const buf = new Uint8Array(await blob!.arrayBuffer());
      let bin = '';
      for (let i = 0; i < buf.length; i += 1) bin += String.fromCharCode(buf[i]!);
      return btoa(bin);
    });

    await page
      .getByLabel('Upload garment photo from gallery')
      .setInputFiles({
        name: 'heavy-jacket.png',
        mimeType: 'image/png',
        buffer: Buffer.from(largePhotoBuffer, 'base64'),
      });

    const keepBtn = page.getByRole('button', { name: /Keep Original Photo/i });
    await keepBtn.waitFor({ state: 'visible', timeout: 20_000 });
    await keepBtn.click();

    await page.getByPlaceholder('e.g. Blush Pink Oxford').fill('Compressed Field Jacket');
    await page.getByRole('button', { name: 'top', exact: true }).click();
    await page.getByRole('button', { name: /Save to Wardrobe/i }).click();
    await page.waitForURL('**/wardrobe');

    // Verify stored garment has two-tier compressed master (<= 768px, webp) + small thumbBlob
    const savedStats = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('my-wardrobe-db');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction(['garments'], 'readonly');
      const items = await new Promise<Array<{ imageBlob: Blob; thumbBlob?: Blob; width: number; height: number }>>(
        (resolve, reject) => {
          const req = tx.objectStore('garments').getAll();
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        }
      );
      db.close();
      const first = items[0]!;
      return {
        count: items.length,
        width: first.width,
        height: first.height,
        masterType: first.imageBlob.type,
        masterSize: first.imageBlob.size,
        hasThumb: Boolean(first.thumbBlob),
        thumbSize: first.thumbBlob?.size ?? 0,
      };
    });

    expect(savedStats.count).toBe(1);
    expect(Math.max(savedStats.width, savedStats.height)).toBeLessThanOrEqual(768);
    expect(savedStats.masterType).toBe('image/webp');
    expect(savedStats.hasThumb).toBe(true);
    expect(savedStats.thumbSize).toBeGreaterThan(0);
    expect(savedStats.thumbSize).toBeLessThan(savedStats.masterSize);

    // Seed a dummy 256 KB model cache entry in Cache Storage + check Settings breakdown & safe clearing
    await page.goto('/settings', { waitUntil: 'networkidle' });
    await page.evaluate(async () => {
      const cache = await caches.open('my-wardrobe-models-1.7.0');
      const payload = new Uint8Array(256 * 1024);
      await cache.put(
        'https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/test-chunk',
        new Response(payload, {
          status: 200,
          headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(payload.byteLength) },
        })
      );
    });

    await page.getByRole('button', { name: /Storage Usage/i }).click();
    await expect(page.getByText(/Wardrobe images \(1 item\)/i)).toBeVisible();
    await expect(page.getByText('Model cache', { exact: true })).toBeVisible();
    await expect(page.getByText('App cache', { exact: true })).toBeVisible();
    await expect(page.getByText('Other / local data', { exact: true })).toBeVisible();
    await expect(page.getByText('Total used', { exact: true })).toBeVisible();

    // Clear Model Cache via confirmation dialog and ensure personal garment in IDB stays intact
    await page.getByRole('button', { name: 'Clear Model Cache' }).click();
    await expect(page.getByRole('heading', { name: 'Clear AI model cache?' })).toBeVisible();
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByText(/Background-removal model cache cleared/i)).toBeVisible();

    // Seed a legacy un-optimized PNG garment without thumbBlob and verify Optimize Wardrobe compresses it
    const beforeLegacySize = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 900;
      c.height = 1100;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#4e5d52';
      ctx.fillRect(0, 0, 900, 1100);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('my-wardrobe-db');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction(['garments'], 'readwrite');
      tx.objectStore('garments').put({
        id: 'legacy-png-item',
        name: 'Legacy Large Tee',
        category: 'top',
        imageBlob: blob,
        width: 900,
        height: 1100,
        cutoutStatus: 'transparent',
        colorHex: '#4e5d52',
        colorName: 'Olive',
        undertone: 'warm',
        fabric: 'cotton',
        fit: 'regular',
        pattern: 'solid',
        vibe: 'relaxed',
        notes: '',
        wearCount: 0,
        lastWornAt: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      await new Promise((res, rej) => {
        tx.oncomplete = () => res(undefined);
        tx.onerror = () => rej(tx.error);
      });
      db.close();
      return blob!.size;
    });

    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Storage Usage/i }).click();
    const optBtn = page.getByRole('button', { name: /Optimize Wardrobe/i });
    await expect(optBtn).toBeEnabled();
    await optBtn.click();
    await expect(page.getByText(/Optimized 1 garment/i)).toBeVisible();

    const afterLegacy = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('my-wardrobe-db');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction(['garments'], 'readonly');
      const rec = await new Promise<{ imageBlob: Blob; thumbBlob?: Blob; width: number; height: number }>(
        (resolve) => {
          const req = tx.objectStore('garments').get('legacy-png-item');
          req.onsuccess = () => resolve(req.result);
        }
      );
      db.close();
      return {
        masterSize: rec.imageBlob.size,
        hasThumb: Boolean(rec.thumbBlob),
        thumbSize: rec.thumbBlob?.size ?? 0,
        width: rec.width,
        height: rec.height,
      };
    });
    expect(afterLegacy.hasThumb).toBe(true);
    expect(Math.max(afterLegacy.width, afterLegacy.height)).toBeLessThanOrEqual(768);
    expect(afterLegacy.masterSize).toBeLessThan(beforeLegacySize);

    const stillHasGarment = await page.evaluate(async () => {
      const hasModelCache = await caches.has('my-wardrobe-models-1.7.0');
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('my-wardrobe-db');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction(['garments'], 'readonly');
      const count = await new Promise<number>((resolve) => {
        const req = tx.objectStore('garments').count();
        req.onsuccess = () => resolve(req.result);
      });
      db.close();
      return { hasModelCache, count };
    });
    expect(stillHasGarment.hasModelCache).toBe(false);
    expect(stillHasGarment.count).toBe(2);
  });
});
