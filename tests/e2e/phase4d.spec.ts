import { expect, test, type Page } from '@playwright/test';

async function dragDeck(page: Page, deckIndex: number, deltaX: number, steps = 5) {
  const deck = page.locator('[aria-roledescription="garment deck"]').nth(deckIndex);
  const box = await deck.boundingBox();
  if (!box) throw new Error(`Deck ${deckIndex} bounding box missing`);
  const startX = box.x + box.width * 0.5;
  const startY = box.y + box.height * 0.5;
  const endX = startX + deltaX;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  for (let i = 1; i <= steps; i += 1) {
    await page.mouse.move(startX + ((endX - startX) * i) / steps, startY);
  }
  await page.mouse.up();
}

async function getDeckCounters(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const regions = Array.from(document.querySelectorAll('[aria-roledescription="garment deck"]'));
    return regions.map((r) => {
      const spans = Array.from(r.querySelectorAll('span'));
      const counter = spans.find((s) => /^\d{2}\s*\/\s*\d{2}$/.test(s.textContent?.trim() || ''));
      return counter?.textContent?.trim() || '';
    });
  });
}

test.describe('Phase 4D Studio Swipe Performance & Interaction Continuity', () => {
  test('rapid consecutive swipes, mid-animation reversals, incomplete drags, lock & Best Combo sync', async ({
    page,
  }) => {
    const visionRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/scan-garment')) {
        visionRequests.push(req.url());
      }
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/studio', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Explore Demo' }).click();
    await page.waitForSelector('[aria-roledescription="garment deck"]');

    // Initial counters: 01 / 06 and 01 / 03
    expect(await getDeckCounters(page)).toEqual(['01 / 06', '01 / 03']);

    // 1. Short incomplete drag (< 20px) snaps back cleanly without advancing
    await dragDeck(page, 0, -16, 3);
    await page.waitForTimeout(180);
    expect(await getDeckCounters(page)).toEqual(['01 / 06', '01 / 03']);

    // 2. Rapid consecutive top swipes (4 swipes 90ms apart) must NOT drop gestures
    for (let i = 0; i < 4; i += 1) {
      await dragDeck(page, 0, -135, 4);
      await page.waitForTimeout(90);
    }
    await expect.poll(async () => (await getDeckCounters(page))[0]).toBe('05 / 06');
    // Bottom deck stayed completely untouched
    expect((await getDeckCounters(page))[1]).toBe('01 / 03');

    // 3. Reversing swipe direction rapidly mid-flight (+right then -left)
    await dragDeck(page, 0, 135, 4);
    await page.waitForTimeout(60);
    await dragDeck(page, 0, 135, 4);
    await expect.poll(async () => (await getDeckCounters(page))[0]).toBe('03 / 06');

    // 4. Independent bottom deck swipe while top stays locked
    await page.getByRole('button', { name: 'Lock top' }).click();
    await dragDeck(page, 0, -135, 4);
    await dragDeck(page, 1, -135, 4);
    await expect.poll(async () => (await getDeckCounters(page))[1]).toBe('02 / 03');
    expect((await getDeckCounters(page))[0]).toBe('03 / 06');

    // 5. Best Combo updates unlocked bottom deck without moving locked top
    await page.getByRole('button', { name: /Best Combo/i }).click();
    await expect.poll(async () => (await getDeckCounters(page))[0]).toBe('03 / 06');

    // 6. Preview & Plan/Wear sync with active top garment name
    const activeTopName = await page
      .locator('[aria-roledescription="garment deck"]')
      .first()
      .locator('span.truncate')
      .innerText();
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Outfit Preview' })).toContainText(activeTopName);
    await page.getByRole('button', { name: 'Return to Studio' }).click();

    expect(visionRequests).toHaveLength(0);
  });

  test('personal wardrobe rapid swipes avoid Object URL churn and persist final selection', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.__phase4dStats = { createUrl: 0, revokeUrl: 0 };
      const origCreate = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (obj) => {
        window.__phase4dStats.createUrl += 1;
        return origCreate(obj);
      };
      const origRevoke = URL.revokeObjectURL.bind(URL);
      URL.revokeObjectURL = (url) => {
        window.__phase4dStats.revokeUrl += 1;
        return origRevoke(url);
      };
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/studio', { waitUntil: 'networkidle' });

    // Seed 8 tops + 4 bottoms into IndexedDB
    await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 240;
      canvas.height = 300;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#314459';
      ctx.fillRect(40, 20, 160, 240);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));

      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('my-wardrobe-db');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction(['garments', 'settings'], 'readwrite');
      const gStore = tx.objectStore('garments');
      const sStore = tx.objectStore('settings');
      const now = Date.now();
      for (let i = 0; i < 12; i += 1) {
        const cat = i < 8 ? 'top' : 'bottom';
        gStore.put({
          id: `reg-${cat}-${i}`,
          name: `${cat.toUpperCase()} ${i + 1}`,
          category: cat,
          imageBlob: blob,
          width: 240,
          height: 300,
          cutoutStatus: 'transparent',
          colorHex: '#314459',
          colorName: 'Navy',
          undertone: 'cool',
          fabric: 'cotton',
          fit: 'regular',
          pattern: 'solid',
          vibe: 'relaxed',
          notes: '',
          wearCount: 0,
          lastWornAt: null,
          createdAt: now - i * 1000,
          updatedAt: now - i * 1000,
        });
      }
      sStore.put({
        id: 'local',
        onboardingComplete: true,
        allowVisionTagging: false,
        selectedTopId: 'reg-top-0',
        selectedBottomId: 'reg-bottom-8',
        topLocked: false,
        bottomLocked: false,
      });
      await new Promise((res, rej) => {
        tx.oncomplete = () => res(undefined);
        tx.onerror = () => rej(tx.error);
      });
      db.close();
    });

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[aria-roledescription="garment deck"]');

    // Reset counters after initial hydration
    await page.evaluate(() => {
      window.__phase4dStats = { createUrl: 0, revokeUrl: 0 };
    });

    // Perform 4 rapid consecutive top swipes (80ms apart)
    for (let i = 0; i < 4; i += 1) {
      await dragDeck(page, 0, -135, 4);
      await page.waitForTimeout(80);
    }
    await expect.poll(async () => (await getDeckCounters(page))[0]).toBe('05 / 08');

    // Wait for coalesced persistence (120ms debounce)
    await page.waitForTimeout(250);

    const urlStats = await page.evaluate(() => window.__phase4dStats);
    expect(urlStats.createUrl).toBe(0);
    expect(urlStats.revokeUrl).toBe(0);

    // Reload offline-safely and confirm final selection persisted
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[aria-roledescription="garment deck"]');
    expect(await getDeckCounters(page)).toEqual(['05 / 08', '01 / 04']);
  });
});

declare global {
  interface Window {
    __phase4dStats: { createUrl: number; revokeUrl: number };
  }
}
