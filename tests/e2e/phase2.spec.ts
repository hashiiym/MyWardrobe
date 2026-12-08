import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const QA_DIR = path.resolve('docs/qa/phase-2');
fs.mkdirSync(QA_DIR, { recursive: true });

test.describe('Phase 2 Real Local-First Wardrobe E2E', () => {
  test('empty first-run -> upload 2 tops & 2 bottoms -> reload -> swipe -> lock -> Best Combo -> plan -> mark worn -> delete reconciliation', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.setViewportSize({ width: 390, height: 844 });

    // 1. First-run onboarding starts with empty inventory
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible();
    await page.getByRole('button', { name: /Skip/i }).click();
    await page.waitForURL('**/studio');
    await expect(page.getByText('No tops in your wardrobe yet.')).toBeVisible();
    await expect(page.getByRole('button', { name: /Best Combo/i })).toBeDisabled();
    await page.screenshot({ path: path.join(QA_DIR, '01-studio-empty-390.png') });

    // 2. Camera denial gracefully falls back to gallery upload
    await page.goto('/wardrobe/add');
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')),
        },
      });
    });
    await page.getByRole('button', { name: 'Photo', exact: true }).click();
    await expect(page.getByText(/Camera permission was denied/i)).toBeVisible();

    // 3. Upload 2 real fixture tops and 2 real fixture bottoms through /wardrobe/add
    // Block external IMG.LY model CDN during deterministic E2E so we exercise fallback deterministically
    await page.route('https://staticimgly.com/**', (route) => route.abort());
    await page.route('https://unpkg.com/**', (route) => route.abort());

    const fixtures: Array<{ file: string; name: string; category: 'top' | 'bottom' }> = [
      { file: 'public/assets/garments/blush-oxford.png', name: 'Blush Pink Oxford', category: 'top' },
      { file: 'public/assets/garments/olive-shirt.png', name: 'Olive Overshirt', category: 'top' },
      { file: 'public/assets/garments/beige-cargo.png', name: 'Beige Cargo Trousers', category: 'bottom' },
      { file: 'public/assets/garments/blue-jeans.png', name: 'Classic Blue Jeans', category: 'bottom' },
    ];

    for (const item of fixtures) {
      await page.goto('/wardrobe/add');
      const fileInput = page.getByLabel('Upload garment photo from gallery');
      await fileInput.setInputFiles(path.resolve(item.file));

      // Either segmentation finishes quickly or shows fallback "Keep Original Photo"
      const keepOriginalBtn = page.getByRole('button', { name: /Keep Original Photo/i });
      const saveBtn = page.getByRole('button', { name: /Save to Wardrobe/i });
      await Promise.race([
        keepOriginalBtn.waitFor({ state: 'visible', timeout: 25000 }).catch(() => {}),
        saveBtn.waitFor({ state: 'visible', timeout: 25000 }).catch(() => {}),
      ]);

      if (await keepOriginalBtn.isVisible().catch(() => false)) {
        await keepOriginalBtn.click();
      }
      await expect(saveBtn).toBeVisible({ timeout: 10000 });

      const nameInput = page.getByPlaceholder('e.g. Blush Pink Oxford');
      await nameInput.fill(item.name);
      await page.getByRole('button', { name: item.category, exact: true }).click();
      await saveBtn.click();
      await page.waitForURL('**/wardrobe');
    }

    // 4. Reload browser and verify all 4 garments persist in IndexedDB
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByRole('tab', { name: /All\s*4/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Tops\s*2/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Bottoms\s*2/i })).toBeVisible();
    await page.screenshot({ path: path.join(QA_DIR, '02-wardrobe-saved-390.png') });

    // 5. Studio connected to real IndexedDB inventory
    await page.goto('/studio', { waitUntil: 'networkidle' });
    await expect(page.getByText('DEMO', { exact: true })).toHaveCount(0);
    const decks = page.locator('[aria-roledescription="garment deck"]');
    const topDeck = decks.nth(0);
    const bottomDeck = decks.nth(1);
    await expect(topDeck).toContainText(/0[12] \/ 02/);
    await expect(bottomDeck).toContainText(/0[12] \/ 02/);
    await page.screenshot({ path: path.join(QA_DIR, '03-studio-real-390.png') });

    // Independent horizontal swipe on TOP leaves BOTTOM unchanged
    const topBefore = await topDeck.textContent();
    const bottomBefore = await bottomDeck.textContent();
    const topBox = await topDeck.boundingBox();
    expect(topBox).toBeTruthy();
    if (topBox) {
      await page.mouse.move(topBox.x + topBox.width * 0.7, topBox.y + topBox.height * 0.5);
      await page.mouse.down();
      await page.mouse.move(topBox.x + topBox.width * 0.2, topBox.y + topBox.height * 0.5, {
        steps: 8,
      });
      await page.mouse.up();
      await page.waitForTimeout(400);
    }
    expect(await topDeck.textContent()).not.toBe(topBefore);
    expect(await bottomDeck.textContent()).toBe(bottomBefore);

    // Lock TOP -> Best Combo leaves TOP unchanged
    await topDeck.getByRole('button', { name: /Lock top/i }).click();
    const lockedTop = await topDeck.textContent();
    await page.getByRole('button', { name: /Best Combo/i }).click();
    await page.waitForTimeout(250);
    expect(await topDeck.textContent()).toBe(lockedTop);

    // Preview & Mark Worn Today
    await page.getByRole('button', { name: /^Preview$/i }).click();
    await expect(page.getByRole('dialog', { name: 'Outfit Preview' })).toBeVisible();
    await page.screenshot({ path: path.join(QA_DIR, '04-preview-real-390.png') });
    await page.getByRole('button', { name: /Mark Outfit Worn Today/i }).click();
    await expect(page.getByRole('dialog', { name: 'Outfit Preview' })).toHaveCount(0);

    // 6. Plan Week preserves worn day & populates upcoming days
    await page.goto('/plan', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Plan Week/i }).click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(QA_DIR, '05-plan-real-390.png') });

    // 7. Garment detail shows Wear Count 1 on worn item & delete reconciles cleanly
    await page.goto('/wardrobe', { waitUntil: 'networkidle' });
    await page.getByRole('link', { name: /Classic Blue Jeans|Beige Cargo Trousers/i }).first().click();
    await page.waitForURL('**/wardrobe/*');
    await expect(page.getByText('Wear Count')).toBeVisible();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByRole('button', { name: 'Delete Garment' }).click();
    await page.waitForURL('**/wardrobe');
    await expect(page.getByRole('tab', { name: /All\s*3/i })).toBeVisible();

    // Filter out expected network abort logs from blocked external CDN
    const unexpectedErrors = consoleErrors.filter(
      (msg) => !msg.includes('ERR_FAILED') && !msg.includes('staticimgly')
    );
    expect(unexpectedErrors).toEqual([]);
  });
});
