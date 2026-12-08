import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const QA_DIR = path.resolve('docs/qa/phase-3');
fs.mkdirSync(QA_DIR, { recursive: true });

test.describe('Phase 3 PWA, Data Safety, Accessibility & Visual Regression', () => {
  test('manifest, service worker offline navigation/reload, backup round-trip & invalid import safety', async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    // 1. Verify Web App Manifest
    const manifestRes = await page.request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as {
      name: string;
      short_name: string;
      theme_color: string;
      background_color: string;
      icons: Array<{ src: string; sizes: string; purpose?: string }>;
    };
    expect(manifest.name).toBe('My Wardrobe');
    expect(manifest.short_name).toBe('My Wardrobe');
    expect(manifest.theme_color).toBe('#050505');
    expect(manifest.background_color).toBe('#050505');
    expect(manifest.icons.some((i) => i.sizes === '192x192')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);

    // 2. Seed one real garment via upload + fallback
    await page.route('https://staticimgly.com/**', (route) => route.abort());
    await page.route('https://unpkg.com/**', (route) => route.abort());

    await page.goto('/');
    await page.getByRole('button', { name: /Skip/i }).click();
    await page.waitForURL('**/studio');

    await page.goto('/wardrobe/add');
    await page.getByLabel('Upload garment photo from gallery').setInputFiles(
      path.resolve('public/assets/garments/blush-oxford.png')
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
    await expect(saveBtn).toBeVisible();
    await page.getByPlaceholder('e.g. Blush Pink Oxford').fill('Blush Pink Oxford');
    await page.getByRole('button', { name: 'top', exact: true }).click();
    await saveBtn.click();
    await page.waitForURL('**/wardrobe');
    await expect(page.getByRole('tab', { name: /All\s*1/i })).toBeVisible();

    // 3. Export backup, verify invalid import safety, reset, and restore
    await page.goto('/settings', { waitUntil: 'networkidle' });
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /Export Wardrobe/i }).click();
    const download = await downloadPromise;
    const backupPath = path.join(QA_DIR, 'temp-backup.json');
    await download.saveAs(backupPath);
    const exportedJson = fs.readFileSync(backupPath, 'utf-8');
    expect(exportedJson).toContain('"app": "My Wardrobe"');

    // Invalid import must fail without erasing existing garment
    const badBackupPath = path.join(QA_DIR, 'temp-invalid.json');
    fs.writeFileSync(badBackupPath, '{"app":"Wrong","schemaVersion":99}');
    await page.locator('input[type="file"]').setInputFiles(badBackupPath);
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByText(/invalid or unsupported/i)).toBeVisible();

    await page.goto('/wardrobe', { waitUntil: 'networkidle' });
    await expect(page.getByRole('tab', { name: /All\s*1/i })).toBeVisible();

    // Reset all local data
    await page.goto('/settings', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Reset All Local Data/i }).click();
    await page.getByRole('button', { name: 'Confirm' }).click();
    await page.goto('/wardrobe', { waitUntil: 'networkidle' });
    await expect(page.getByText('Your wardrobe is empty')).toBeVisible();

    // Import valid backup and verify restoration after reload
    await page.goto('/settings', { waitUntil: 'networkidle' });
    await page.locator('input[type="file"]').setInputFiles(backupPath);
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByText(/Restored 1 garments/i)).toBeVisible();

    await page.goto('/wardrobe', { waitUntil: 'networkidle' });
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByRole('tab', { name: /All\s*1/i })).toBeVisible();

    // Clean up temp backup artifacts so QA folder only holds screenshots
    fs.rmSync(backupPath, { force: true });
    fs.rmSync(badBackupPath, { force: true });

    // 4. Warm core routes & wait for Service Worker readiness
    for (const route of ['/studio', '/wardrobe', '/plan', '/settings']) {
      await page.goto(route, { waitUntil: 'networkidle' });
    }
    const swRegistered = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return false;
      const reg = await navigator.serviceWorker.ready;
      return Boolean(reg.active);
    });
    expect(swRegistered).toBe(true);

    // 5. Go Offline and verify Studio reload + core route navigation + IndexedDB retention
    await context.setOffline(true);
    await page.goto('/studio', { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Blush Pink Oxford')).toBeVisible();

    await page.goto('/wardrobe', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('tab', { name: /All\s*1/i })).toBeVisible();

    await page.goto('/plan', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Weekly Plan' })).toBeVisible();

    await page.goto('/settings', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Offline', { exact: true })).toBeVisible();

    // Confirm POST /api/scan-garment is never cached by SW when offline
    const apiFailedOffline = await page.evaluate(async () => {
      try {
        const res = await fetch('/api/scan-garment', { method: 'POST' });
        return !res.ok;
      } catch {
        return true;
      }
    });
    expect(apiFailedOffline).toBe(true);

    await context.setOffline(false);
  });

  test('keyboard accessibility, multi-viewport visual regression & zero horizontal overflow', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    // Enable Demo Mode on 390px and test keyboard ArrowRight on focused deck
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/studio', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Explore Demo' }).click();
    await page.waitForTimeout(350);

    const decks = page.locator('[aria-roledescription="garment deck"]');
    const topDeck = decks.nth(0);
    const bottomDeck = decks.nth(1);

    const beforeTop = await topDeck.textContent();
    const beforeBottom = await bottomDeck.textContent();
    await topDeck.focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(200);
    expect(await topDeck.textContent()).not.toBe(beforeTop);
    expect(await bottomDeck.textContent()).toBe(beforeBottom);

    // Reset back to Blush Pink Oxford for consistent regression screenshots
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(200);

    // Check 320, 390, 768, 1440px viewports
    for (const [label, vp] of [
      ['320', { width: 320, height: 640 }],
      ['390', { width: 390, height: 844 }],
      ['768', { width: 768, height: 1024 }],
      ['1440', { width: 1440, height: 900 }],
    ] as const) {
      await page.setViewportSize(vp);

      for (const route of ['/studio', '/wardrobe', '/plan', '/settings']) {
        await page.goto(route, { waitUntil: 'networkidle' });
        await page.waitForTimeout(250);
        const health = await page.evaluate(() => ({
          sw: document.documentElement.scrollWidth,
          iw: window.innerWidth,
          brokenImgs: Array.from(document.querySelectorAll('img')).filter(
            (i) => !i.complete || i.naturalWidth === 0
          ).length,
        }));
        expect(health.sw).toBeLessThanOrEqual(health.iw);
        expect(health.brokenImgs).toBe(0);

        if (route === '/studio') {
          const dTop = await page.locator('[aria-roledescription="garment deck"]').nth(0).boundingBox();
          const dBot = await page.locator('[aria-roledescription="garment deck"]').nth(1).boundingBox();
          expect(dTop && dBot && dTop.y + dTop.height <= dBot.y + 4).toBe(true);
        }

        if (label === '390' || label === '1440') {
          await page.screenshot({
            path: path.join(QA_DIR, `${route.slice(1)}-${label}.png`),
          });
        }
      }
    }

    expect(consoleErrors).toEqual([]);
  });
});
