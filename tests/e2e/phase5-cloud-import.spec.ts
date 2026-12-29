import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

test.describe('Phase 5 Google Cloud Sync & Smart ZIP/JSON Import E2E', () => {
  test('Smart Import ZIP & JSON append, auto-thumbnails, duplicate skip, skip bg-removal/vision & ZIP round-trip', async ({
    page,
  }) => {
    let cdnCalls = 0;
    let visionCalls = 0;
    await page.route('https://staticimgly.com/**', (route) => {
      cdnCalls += 1;
      return route.abort();
    });
    await page.route('**/api/scan-garment', (route) => {
      visionCalls += 1;
      return route.abort();
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/settings', { waitUntil: 'networkidle' });

    // 1. Import sample ZIP package (append mode)
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles(path.resolve('docs/examples/sample-wardrobe-import.zip'));
    await expect(page.getByText(/2 garments ready/i)).toBeVisible();
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByText(/Imported 2 garments.*2 thumbs generated/i)).toBeVisible();

    // Verify neither background removal CDN nor server vision endpoint ran
    expect(cdnCalls).toBe(0);
    expect(visionCalls).toBe(0);

    // 2. Verify garments stored in IndexedDB with compact <=768px WebP master & auto-generated <=300px thumb
    const storedAfterZip = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('my-wardrobe-db');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction(['garments'], 'readonly');
      const items = await new Promise<
        Array<{ name: string; imageBlob: Blob; thumbBlob?: Blob; width: number; height: number; imageHash?: string }>
      >((resolve) => {
        const r = tx.objectStore('garments').getAll();
        r.onsuccess = () => resolve(r.result);
      });
      db.close();
      return items.map((g) => ({
        name: g.name,
        w: g.width,
        h: g.height,
        masterSize: g.imageBlob.size,
        masterType: g.imageBlob.type,
        thumbSize: g.thumbBlob?.size ?? 0,
        hasHash: Boolean(g.imageHash),
      }));
    });

    expect(storedAfterZip).toHaveLength(2);
    for (const item of storedAfterZip) {
      expect(Math.max(item.w, item.h)).toBeLessThanOrEqual(768);
      expect(item.masterType).toBe('image/webp');
      expect(item.thumbSize).toBeGreaterThan(0);
      expect(item.hasHash).toBe(true);
    }

    // 3. Re-import sample-garments.json (same underlying items!) -> duplicates detected and skipped!
    await fileInput.setInputFiles(path.resolve('docs/examples/sample-garments.json'));
    await expect(page.getByText(/2 duplicate detected/i)).toBeVisible();
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByText(/Imported 0 garments \(2 duplicates skipped\)/i)).toBeVisible();

    // 4. Export ZIP Package -> Replace Entire Wardrobe round-trip
    const zipDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /Export ZIP Package/i }).click();
    const zipDl = await zipDownloadPromise;
    const tmpZipPath = path.resolve('docs/qa/phase-3/temp-export-package.zip');
    await zipDl.saveAs(tmpZipPath);

    await fileInput.setInputFiles(tmpZipPath);
    await page.getByRole('button', { name: /Replace entire wardrobe/i }).click();
    await expect(page.getByText(/Warning: Replacing permanently deletes/i)).toBeVisible();
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByText(/Restored 2 garments/i)).toBeVisible();
    fs.rmSync(tmpZipPath, { force: true });

    await page.goto('/wardrobe', { waitUntil: 'networkidle' });
    await expect(page.getByRole('tab', { name: /All\s*2/i })).toBeVisible();
  });

  test('Google authentication, automatic Sheets + Drive sync, and full restoration in a fresh browser', async ({
    browser,
  }) => {
    // Shared stateful simulated Google Cloud Workspace (Sheets DB + Private Drive appDataFolder)
    let authenticated = false;
    let cloudSnapshot: Record<string, unknown> = {
      schemaVersion: 2,
      spreadsheetId: 'gsheet-live-001',
      garments: [],
      weeks: [],
      wearEvents: [],
      preferences: null,
      tombstones: [],
    };
    const driveMediaStore = new Map<string, { bytes: Buffer; mime: string }>();
    let driveCounter = 0;

    const attachCloudRoutes = async (context: import('@playwright/test').BrowserContext) => {
      await context.route('**/api/auth/google/session', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            configured: true,
            authenticated,
            provider: 'google-workspace',
            user: authenticated
              ? { email: 'student@college.edu', name: 'Campus User' }
              : undefined,
            spreadsheetId: 'gsheet-live-001',
          }),
        });
      });

      await context.route('**/api/auth/google/login**', async (route) => {
        authenticated = true;
        await route.fulfill({
          status: 302,
          headers: { Location: '/settings?cloud=connected' },
        });
      });

      await context.route('**/api/auth/google/logout', async (route) => {
        authenticated = false;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true }),
        });
      });

      await context.route('**/api/cloud/media', async (route) => {
        const req = route.request();
        const bodyBuf = req.postDataBuffer() ?? Buffer.alloc(0);
        // Extract raw image payload from multipart boundary cleanly
        const bodyStr = bodyBuf.toString('latin1');
        const mimeMatch = bodyStr.match(/Content-Type:\s*(image\/[a-z]+)/i);
        const mime = mimeMatch?.[1] ?? 'image/webp';
        const headerEnd = bodyStr.indexOf('\r\n\r\n', bodyStr.indexOf('name="file"'));
        const nextBoundary = bodyStr.indexOf('\r\n--', headerEnd + 4);
        const fileBytes =
          headerEnd > 0 && nextBoundary > headerEnd
            ? bodyBuf.subarray(headerEnd + 4, nextBoundary)
            : bodyBuf;
        const fileId = `drive_media_${++driveCounter}`;
        driveMediaStore.set(fileId, { bytes: Buffer.from(fileBytes), mime });
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ fileId }),
        });
      });

      await context.route('**/api/cloud/media/*', async (route) => {
        const fileId = route.request().url().split('/').pop()!;
        if (route.request().method() === 'DELETE') {
          driveMediaStore.delete(fileId);
          await route.fulfill({ status: 200, body: '{"deleted":true}' });
          return;
        }
        const stored = driveMediaStore.get(fileId);
        if (!stored) {
          await route.fulfill({ status: 404 });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: stored.mime,
          body: stored.bytes,
        });
      });

      await context.route('**/api/cloud/state', async (route) => {
        if (route.request().method() === 'GET') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(cloudSnapshot),
          });
          return;
        }
        if (route.request().method() === 'PUT') {
          cloudSnapshot = JSON.parse(route.request().postData() || '{}') as Record<string, unknown>;
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ updatedAt: Date.now(), spreadsheetId: 'gsheet-live-001' }),
          });
        }
      });
    };

    // DEVICE A: Sign in -> Smart import garments -> Auto-sync pushes to Sheets + Drive
    const deviceAContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await attachCloudRoutes(deviceAContext);
    const pageA = await deviceAContext.newPage();

    await pageA.goto('/settings', { waitUntil: 'networkidle' });
    await pageA.getByRole('link', { name: 'Sign in with Google' }).click();
    await pageA.waitForURL('**/settings**');
    await expect(pageA.getByText('student@college.edu')).toBeVisible();

    await pageA
      .locator('input[type="file"]')
      .setInputFiles(path.resolve('docs/examples/sample-wardrobe-import.zip'));
    await pageA.getByRole('button', { name: 'Confirm' }).click();
    await expect(pageA.getByText(/Imported 2 garments/i)).toBeVisible();

    // Trigger Sync Now to deterministically complete push to Sheets + Drive
    await pageA.getByRole('button', { name: 'Sync Now' }).click();
    await expect(pageA.getByText(/Synced at/i)).toBeVisible({ timeout: 10_000 });
    expect((cloudSnapshot.garments as unknown[]).length).toBe(2);
    expect(driveMediaStore.size).toBe(4); // 2 masters + 2 thumbnails stored in Drive appDataFolder

    await deviceAContext.close();

    // DEVICE B (Fresh Empty Browser Context, empty IndexedDB): Sign in -> automatic cloud restore!
    const freshDeviceContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await attachCloudRoutes(freshDeviceContext);
    const pageB = await freshDeviceContext.newPage();

    await pageB.goto('/settings', { waitUntil: 'networkidle' });
    await expect(pageB.getByText('student@college.edu')).toBeVisible();
    await expect(pageB.getByText(/Synced at/i)).toBeVisible({ timeout: 15_000 });

    // Confirm restored garments + rendered images appear live in Wardrobe & Studio!
    await pageB.goto('/wardrobe', { waitUntil: 'networkidle' });
    await expect(pageB.getByRole('tab', { name: /All\s*2/i })).toBeVisible();
    await expect(pageB.getByText('Blush Pink Oxford')).toBeVisible();
    await expect(pageB.getByText('Stone Beige Cargo Trousers')).toBeVisible();

    const loadedImgs = await pageB.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      return imgs.filter((i) => i.src.startsWith('blob:') && i.naturalWidth > 0).length;
    });
    expect(loadedImgs).toBe(2);

    await pageB.goto('/studio', { waitUntil: 'networkidle' });
    await expect(pageB.getByText('Blush Pink Oxford')).toBeVisible();

    await freshDeviceContext.close();
  });
});
