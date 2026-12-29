import { expect, test } from '@playwright/test';

test.describe('Phase 4 Pipeline Hardening, Worker Isolation & Adaptive Storage', () => {
  test('never overrides window.fetch, recovers from interrupted CDN with Keep Original, and directly scales camera captures', async ({
    page,
  }) => {
    let seenCdnCalls = 0;
    await page.route('https://staticimgly.com/**', (route) => {
      seenCdnCalls += 1;
      return route.abort('internetdisconnected');
    });

    await page.addInitScript(() => {
      const nativeFetch = window.fetch;
      Object.defineProperty(window, '__fetchIdentityPreserved', {
        value: () => window.fetch === nativeFetch,
      });

      // Mock high-res 1600x2000 synthetic camera stream
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          enumerateDevices: async () => [
            { kind: 'videoinput', deviceId: 'cam-rear', label: 'Rear Camera', groupId: 'g1' },
          ],
          getUserMedia: async () => {
            const canvas = document.createElement('canvas');
            canvas.width = 1600;
            canvas.height = 2000;
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = '#e5e3de';
            ctx.fillRect(0, 0, 1600, 2000);
            ctx.fillStyle = '#24303e';
            ctx.fillRect(420, 360, 760, 1180);
            return canvas.captureStream(5);
          },
        },
      });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/wardrobe/add', { waitUntil: 'networkidle' });

    // Enable mocked 1600x2000 camera -> capture frame -> hits interrupted CDN -> shows actionable error
    await page.getByRole('button', { name: 'Enable camera' }).click();
    const captureBtn = page.getByRole('button', { name: 'Capture garment photo' });
    await expect(captureBtn).toBeVisible({ timeout: 10_000 });
    await captureBtn.click();

    await expect(page.getByRole('button', { name: /Retry Removal/i })).toBeVisible({
      timeout: 25_000,
    });
    expect(seenCdnCalls).toBeGreaterThan(0);

    // Ensure main-thread window.fetch was NOT monkey-patched (worker isolated!)
    const fetchIntact = await page.evaluate(() =>
      (window as unknown as { __fetchIdentityPreserved: () => boolean }).__fetchIdentityPreserved()
    );
    expect(fetchIntact).toBe(true);

    // Keep Original Photo still produces compact <= 768px WebP master + <= 300px thumb
    await page.getByRole('button', { name: /Keep Original Photo/i }).click();
    await page.getByPlaceholder('e.g. Blush Pink Oxford').fill('Captured Navy Overshirt');
    await page.getByRole('button', { name: 'top', exact: true }).click();
    await page.getByRole('button', { name: /Save to Wardrobe/i }).click();
    await page.waitForURL('**/wardrobe');

    const stored = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('my-wardrobe-db');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction(['garments'], 'readonly');
      const items = await new Promise<
        Array<{ imageBlob: Blob; thumbBlob?: Blob; width: number; height: number }>
      >((resolve) => {
        const req = tx.objectStore('garments').getAll();
        req.onsuccess = () => resolve(req.result);
      });
      db.close();
      const g = items[0]!;
      return {
        width: g.width,
        height: g.height,
        masterSize: g.imageBlob.size,
        masterType: g.imageBlob.type,
        thumbSize: g.thumbBlob?.size ?? 0,
      };
    });

    expect(Math.max(stored.width, stored.height)).toBeLessThanOrEqual(768);
    expect(stored.masterType).toBe('image/webp');
    expect(stored.masterSize).toBeLessThanOrEqual(120 * 1024);
    expect(stored.thumbSize).toBeGreaterThan(0);
    expect(stored.thumbSize).toBeLessThanOrEqual(25 * 1024);
  });

  test('Optimize Wardrobe shrinks oversized WebP files, validates replacements, and never increases storage', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/settings', { waitUntil: 'networkidle' });

    // Seed two WebP garments:
    // 1) An oversized WebP (768x960 or noisy lossless/high-byte WebP > 120 KB)
    // 2) An already compact WebP (< 10 KB) that must NOT be bloated
    const seededSizes = await page.evaluate(async () => {
      const makeNoisyCanvas = (w: number, h: number) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d')!;
        const img = ctx.createImageData(w, h);
        let seed = 1337;
        for (let i = 0; i < img.data.length; i += 4) {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          img.data[i] = seed & 0xff;
          img.data[i + 1] = (seed >>> 8) & 0xff;
          img.data[i + 2] = (seed >>> 16) & 0xff;
          img.data[i + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
        return c;
      };

      const bigCanvas = makeNoisyCanvas(768, 768);
      const oversizeMaster = await new Promise<Blob>((r) =>
        bigCanvas.toBlob((b) => r(b!), 'image/webp', 0.99)
      );
      const smallC = document.createElement('canvas');
      smallC.width = 400;
      smallC.height = 500;
      const sCtx = smallC.getContext('2d')!;
      sCtx.fillStyle = '#2b2d30';
      sCtx.fillRect(0, 0, 400, 500);
      const compactMaster = await new Promise<Blob>((r) =>
        smallC.toBlob((b) => r(b!), 'image/webp', 0.72)
      );
      const compactThumb = await new Promise<Blob>((r) =>
        smallC.toBlob((b) => r(b!), 'image/webp', 0.72)
      );

      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('my-wardrobe-db');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction(['garments'], 'readwrite');
      tx.objectStore('garments').put({
        id: 'oversize-webp-item',
        name: 'Noisy Textured Coat',
        category: 'top',
        imageBlob: oversizeMaster,
        thumbBlob: compactThumb,
        width: 768,
        height: 768,
        cutoutStatus: 'transparent',
        colorHex: '#4a4a4a',
        colorName: 'Charcoal',
        undertone: 'neutral',
        fabric: 'wool',
        fit: 'regular',
        pattern: 'solid',
        vibe: 'classic',
        notes: '',
        wearCount: 0,
        lastWornAt: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      tx.objectStore('garments').put({
        id: 'compact-webp-item',
        name: 'Sleek Solid Tee',
        category: 'top',
        imageBlob: compactMaster,
        thumbBlob: compactThumb,
        width: 400,
        height: 500,
        cutoutStatus: 'transparent',
        colorHex: '#2b2d30',
        colorName: 'Slate',
        undertone: 'neutral',
        fabric: 'cotton',
        fit: 'regular',
        pattern: 'solid',
        vibe: 'minimalist',
        notes: '',
        wearCount: 0,
        lastWornAt: null,
        createdAt: Date.now() - 1000,
        updatedAt: Date.now() - 1000,
      });
      await new Promise((res, rej) => {
        tx.oncomplete = () => res(undefined);
        tx.onerror = () => rej(tx.error);
      });
      db.close();
      return {
        oversizeBytes: oversizeMaster.size,
        compactBytes: compactMaster.size + compactThumb.size,
      };
    });

    expect(seededSizes.oversizeBytes).toBeGreaterThan(120 * 1024);

    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Storage Usage/i }).click();
    await expect(page.getByRole('button', { name: 'Optimize Wardrobe (1)' })).toBeVisible();
    await page.getByRole('button', { name: 'Optimize Wardrobe (1)' }).click();
    await expect(page.getByText(/Optimized 1 garment/i)).toBeVisible({ timeout: 15_000 });

    const after = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('my-wardrobe-db');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction(['garments'], 'readonly');
      const getRec = (id: string) =>
        new Promise<{ imageBlob: Blob; thumbBlob?: Blob; width: number; height: number }>((res) => {
          const r = tx.objectStore('garments').get(id);
          r.onsuccess = () => res(r.result);
        });
      const [oversize, compact] = await Promise.all([
        getRec('oversize-webp-item'),
        getRec('compact-webp-item'),
      ]);
      db.close();
      return {
        oversizeAfter: oversize.imageBlob.size,
        oversizeThumbAfter: oversize.thumbBlob?.size ?? 0,
        oversizeW: oversize.width,
        compactAfter: compact.imageBlob.size + (compact.thumbBlob?.size ?? 0),
      };
    });

    expect(after.oversizeAfter).toBeLessThan(seededSizes.oversizeBytes);
    expect(after.oversizeW).toBeLessThanOrEqual(768);
    expect(after.compactAfter).toBe(seededSizes.compactBytes);
  });
});
