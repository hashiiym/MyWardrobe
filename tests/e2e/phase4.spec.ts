import { expect, test } from '@playwright/test';
import path from 'node:path';

test.describe('Phase 4 & 4B Production Hardening E2E', () => {
  test('security headers, camera preview capture, constraint fallback, permission recovery & native inputs', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    // 1. Verify security headers on main route and SW
    const res = await page.request.get('/studio');
    expect(res.status()).toBe(200);
    const headers = res.headers();
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['permissions-policy']).toContain('camera=(self)');
    expect(headers['content-security-policy']).toContain('wasm-unsafe-eval');
    expect(headers['content-security-policy']).toContain('mediastream:');

    const swRes = await page.request.get('/sw.js');
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()['cache-control']).toContain('no-cache');

    // 2. Verify native camera input (capture="environment") and independent gallery input
    await page.goto('/wardrobe/add', { waitUntil: 'networkidle' });
    const galleryInput = page.getByLabel('Upload garment photo from gallery');
    const nativeInput = page.getByLabel('Capture garment photo with device camera');
    await expect(galleryInput).toHaveAttribute('accept', /image/);
    expect(await galleryInput.getAttribute('capture')).toBeNull();
    await expect(nativeInput).toHaveAttribute('capture', 'environment');

    // 3. Constraint fallback (OverconstrainedError -> fallback succeeds) + real canvas stream frame capture
    await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 240;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#D8B7B4';
      ctx.fillRect(0, 0, 320, 240);
      const canvasStream = canvas.captureStream(15);

      let calls = 0;
      let stopped = 0;
      for (const t of canvasStream.getTracks()) {
        const origStop = t.stop.bind(t);
        t.stop = () => {
          stopped += 1;
          origStop();
        };
      }

      (window as unknown as { __camCalls?: () => number }).__camCalls = () => calls;
      (window as unknown as { __camStopped?: () => number }).__camStopped = () => stopped;

      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: () => {
            calls += 1;
            if (calls === 1) {
              const err = new Error('Overconstrained');
              err.name = 'OverconstrainedError';
              return Promise.reject(err);
            }
            return Promise.resolve(canvasStream);
          },
          enumerateDevices: () =>
            Promise.resolve([
              { kind: 'videoinput', deviceId: 'cam-1', label: 'Back' },
              { kind: 'videoinput', deviceId: 'cam-2', label: 'Front' },
            ]),
        },
      });
    });

    await page.route('https://staticimgly.com/**', (route) => route.abort());
    await page.route('https://unpkg.com/**', (route) => route.abort());

    await page.getByRole('button', { name: 'Photo', exact: true }).click();
    // Wait until <video> becomes visible with active capture stream after constraint fallback
    const videoEl = page.locator('video');
    await expect(videoEl).toBeVisible({ timeout: 5000 });
    const dims = await videoEl.evaluate((v: HTMLVideoElement) => ({
      w: v.videoWidth,
      h: v.videoHeight,
    }));
    expect(dims.w).toBeGreaterThan(0);
    expect(dims.h).toBeGreaterThan(0);

    // Switch camera triggers facingMode toggle cleanly
    await page.getByRole('button', { name: 'Switch camera' }).click();
    await page.waitForTimeout(150);

    // Shutter captures frame & stops all tracks
    await page.getByRole('button', { name: /Capture garment photo/i }).click();
    const keepOriginalBtn = page.getByRole('button', { name: /Keep Original Photo/i });
    await keepOriginalBtn.waitFor({ state: 'visible', timeout: 25000 });
    const stoppedOnCapture = await page.evaluate(
      () => (window as unknown as { __camStopped?: () => number }).__camStopped?.() ?? 0
    );
    expect(stoppedOnCapture).toBeGreaterThanOrEqual(1);

    // 4. NotReadableError distinct message + functional Retry Camera recovery
    await page.goto('/wardrobe/add', { waitUntil: 'networkidle' });
    await page.evaluate(() => {
      let attempt = 0;
      const canvas = document.createElement('canvas');
      canvas.width = 240;
      canvas.height = 180;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#4E5542';
      ctx.fillRect(0, 0, 240, 180);
      const stream = canvas.captureStream(15);

      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: () => {
            attempt += 1;
            if (attempt <= 4) {
              const err = new Error('Device in use');
              err.name = 'NotReadableError';
              return Promise.reject(err);
            }
            return Promise.resolve(stream);
          },
          enumerateDevices: () => Promise.resolve([]),
        },
      });
    });

    await page.getByRole('button', { name: 'Photo', exact: true }).click();
    await expect(page.getByText(/Camera is busy or produced no video frames/i)).toBeVisible();
    await page.getByRole('button', { name: 'Retry Camera' }).click();
    await expect(page.locator('video')).toBeVisible({ timeout: 5000 });
  });

  test('camera track cleanup on navigation exit and scanner cancellation guard', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/wardrobe/add', { waitUntil: 'networkidle' });

    await page.evaluate(() => {
      let stoppedCount = 0;
      let gumCalled = 0;
      (window as unknown as { __stoppedTracksCount?: () => number }).__stoppedTracksCount = () =>
        stoppedCount;
      (window as unknown as { __gumCalled?: () => number }).__gumCalled = () => gumCalled;

      const fakeTrack = {
        kind: 'video',
        stop: () => {
          stoppedCount += 1;
        },
        getCapabilities: () => ({}),
      };
      const fakeStream = {
        getTracks: () => [fakeTrack],
        getVideoTracks: () => [fakeTrack],
      };

      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: () => {
            gumCalled += 1;
            return Promise.resolve(fakeStream);
          },
          enumerateDevices: () => Promise.resolve([]),
        },
      });
    });

    await page.getByRole('button', { name: 'Photo', exact: true }).click();
    await page.waitForFunction(
      () => ((window as unknown as { __gumCalled?: () => number }).__gumCalled?.() ?? 0) >= 1
    );
    await page.waitForTimeout(100);
    await page.getByRole('link', { name: /Scan Garment/i }).click();
    await page.waitForURL('**/wardrobe');
    const stoppedAfterNav = await page.evaluate(
      () => (window as unknown as { __stoppedTracksCount?: () => number }).__stoppedTracksCount?.() ?? 0
    );
    expect(stoppedAfterNav).toBeGreaterThanOrEqual(1);

    // Scanner cancellation prevents stale /api/scan-garment tags from applying
    await page.route('https://staticimgly.com/**', (route) => route.abort());
    await page.route('https://unpkg.com/**', (route) => route.abort());

    await page.goto('/wardrobe/add');
    await page.getByLabel('Upload garment photo from gallery').setInputFiles(
      path.resolve('public/assets/garments/olive-shirt.png')
    );

    const keepOriginalBtn = page.getByRole('button', { name: /Keep Original Photo/i });
    const saveBtn = page.getByRole('button', { name: /Save to Wardrobe/i });
    await Promise.race([
      keepOriginalBtn.waitFor({ state: 'visible', timeout: 25000 }).catch(() => {}),
      saveBtn.waitFor({ state: 'visible', timeout: 25000 }).catch(() => {}),
    ]);
    if (await keepOriginalBtn.isVisible().catch(() => false)) {
      await keepOriginalBtn.click();
    }

    await page.route('**/api/scan-garment', async (route) => {
      await new Promise((r) => setTimeout(r, 400));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tags: {
            name: 'STALE_SHOULD_NOT_APPLY',
            category: 'bottom',
            colorHex: '#000000',
            colorName: 'Stale',
            undertone: 'cool',
            fabric: 'denim',
            fit: 'slim',
            pattern: 'striped',
            vibe: 'streetwear',
            notes: 'stale',
          },
        }),
      });
    });

    await page.getByRole('button', { name: /Auto-fill/i }).click();
    await page.getByRole('button', { name: /Allow & Check/i }).click();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.waitForTimeout(550);

    const nameVal = await page.getByPlaceholder('e.g. Blush Pink Oxford').inputValue();
    expect(nameVal).not.toBe('STALE_SHOULD_NOT_APPLY');
  });

  test('PWA dynamic /wardrobe/[id] offline fallback & cache ownership preservation', async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/studio', { waitUntil: 'networkidle' });

    await page.evaluate(async () => {
      await caches
        .open('third-party-unrelated-cache')
        .then((c) => c.put('/test-key', new Response('ok')));
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready;
      }
    });

    await page.goto('/wardrobe', { waitUntil: 'networkidle' });
    await context.setOffline(true);

    await page.goto('/wardrobe/unvisited-garment-id', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/My Wardrobe/i);

    const foreignCacheStillExists = await page.evaluate(async () => {
      const keys = await caches.keys();
      return keys.includes('third-party-unrelated-cache');
    });
    expect(foreignCacheStillExists).toBe(true);

    await context.setOffline(false);
  });
});
