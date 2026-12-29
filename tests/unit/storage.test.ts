import { beforeEach, describe, expect, it } from 'vitest';
import { getDb, resetDbInstanceForTests } from '@/lib/storage/db';
import {
  buildEmptyWeekPlan,
  deleteGarment,
  getAllGarments,
  getSettings,
  getWearEvents,
  getWeekPlan,
  markWorn,
  resetAll,
  saveGarment,
  saveSettings,
  saveWeekPlan,
  subscribeRepoChanges,
  undoWear,
  updateGarment,
  type RepoChangeScope,
} from '@/lib/storage/wardrobeRepo';
import { exportBackup, importBackup } from '@/lib/storage/backup';
import { getStorageBreakdown, isGarmentOptimizable } from '@/lib/storage/storageAudit';
import { StorageQuotaError } from '@/lib/storage/wardrobeRepo';
import { formatLocalDateKey, getMondayOfWeek } from '@/lib/dates';

function makePngBlob(label = 'png'): Blob {
  // Minimal valid PNG signature + IHDR chunk (400x400 RGBA) + label trailer
  const header = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x01, 0x90, 0x00, 0x00, 0x01, 0x90,
    0x08, 0x06, 0x00, 0x00, 0x00,
  ]);
  return new Blob([header, label], { type: 'image/png' });
}

describe('wardrobeRepo & backup', () => {
  beforeEach(async () => {
    await resetDbInstanceForTests();
    await getDb().delete();
    await resetDbInstanceForTests();
    await resetAll();
  });

  it('saves, updates, reconciles reclassification, and preserves wear snapshots on delete', async () => {
    const top = await saveGarment({
      name: 'Blush Oxford',
      category: 'top',
      imageBlob: makePngBlob('top'),
      width: 600,
      height: 600,
      cutoutStatus: 'transparent',
      colorHex: '#D8B7B4',
      colorName: 'Blush',
      undertone: 'warm',
      fabric: 'oxford',
      fit: 'regular',
      pattern: 'solid',
      vibe: 'smart-casual',
      notes: '',
    });

    const bottom = await saveGarment({
      name: 'Beige Cargo',
      category: 'bottom',
      imageBlob: makePngBlob('bottom'),
      width: 600,
      height: 700,
      cutoutStatus: 'transparent',
      colorHex: '#D5CBBF',
      colorName: 'Beige',
      undertone: 'warm',
      fabric: 'cargo',
      fit: 'relaxed',
      pattern: 'solid',
      vibe: 'streetwear',
      notes: '',
    });

    await saveSettings({
      selectedTopId: top.id,
      selectedBottomId: bottom.id,
      topLocked: true,
      bottomLocked: true,
    });

    const todayKey = formatLocalDateKey(new Date());
    const monday = getMondayOfWeek(new Date());
    const plan = buildEmptyWeekPlan(monday);
    plan.days[5] = { ...plan.days[5]!, topId: top.id, bottomId: bottom.id, locked: true };
    await saveWeekPlan(plan);

    // Record wear today
    const wearRes = await markWorn({
      dateKey: todayKey,
      topId: top.id,
      bottomId: bottom.id,
      weekStart: monday,
    });
    expect(wearRes.status).toBe('recorded');

    // Idempotent duplicate wear for same outfit today
    const dupRes = await markWorn({
      dateKey: todayKey,
      topId: top.id,
      bottomId: bottom.id,
      weekStart: monday,
    });
    expect(dupRes.status).toBe('already_recorded');

    // Reclassify top -> bottom clears selectedTopId, topLocked, and non-worn SAT slot
    await updateGarment(top.id, { category: 'bottom' });
    const afterReclassSettings = await getSettings();
    expect(afterReclassSettings.selectedTopId).toBeNull();
    expect(afterReclassSettings.topLocked).toBe(false);

    // Delete garment preserves historical WearEvent snapshot
    await deleteGarment(bottom.id);
    const remaining = await getAllGarments();
    expect(remaining.map((g) => g.id)).toEqual([top.id]);

    const events = await getWearEvents();
    expect(events).toHaveLength(1);
    expect(events[0]!.bottomName).toBe('Beige Cargo');

    const updatedPlan = await getWeekPlan(monday);
    if (!updatedPlan.days[5]!.worn) {
      expect(updatedPlan.days[5]!.bottomId).toBeNull();
    }
  });

  it('handles wear conflict, replacement, and undo recomputing garment wear stats', async () => {
    const top1 = await saveGarment({
      name: 'White Shirt',
      category: 'top',
      imageBlob: makePngBlob('t1'),
      width: 500,
      height: 500,
      cutoutStatus: 'transparent',
      colorHex: '#FAFAFA',
      colorName: 'White',
      undertone: 'neutral',
      fabric: 'cotton',
      fit: 'regular',
      pattern: 'solid',
      vibe: 'minimalist',
      notes: '',
    });
    const top2 = await saveGarment({
      name: 'Black Shirt',
      category: 'top',
      imageBlob: makePngBlob('t2'),
      width: 500,
      height: 500,
      cutoutStatus: 'transparent',
      colorHex: '#1D1D1F',
      colorName: 'Black',
      undertone: 'neutral',
      fabric: 'cotton',
      fit: 'regular',
      pattern: 'solid',
      vibe: 'minimalist',
      notes: '',
    });
    const bottom = await saveGarment({
      name: 'Blue Jeans',
      category: 'bottom',
      imageBlob: makePngBlob('b1'),
      width: 500,
      height: 600,
      cutoutStatus: 'transparent',
      colorHex: '#50647D',
      colorName: 'Blue',
      undertone: 'cool',
      fabric: 'denim',
      fit: 'regular',
      pattern: 'solid',
      vibe: 'relaxed',
      notes: '',
    });

    const todayKey = formatLocalDateKey(new Date());
    await markWorn({ dateKey: todayKey, topId: top1.id, bottomId: bottom.id });

    // Different outfit same date returns conflict
    const conflict = await markWorn({ dateKey: todayKey, topId: top2.id, bottomId: bottom.id });
    expect(conflict.status).toBe('conflict');

    // Replace updates stats accurately
    const replaced = await markWorn({
      dateKey: todayKey,
      topId: top2.id,
      bottomId: bottom.id,
      replace: true,
    });
    expect(replaced.status).toBe('recorded');

    let garments = await getAllGarments();
    expect(garments.find((g) => g.id === top1.id)?.wearCount).toBe(0);
    expect(garments.find((g) => g.id === top2.id)?.wearCount).toBe(1);
    expect(garments.find((g) => g.id === bottom.id)?.wearCount).toBe(1);

    // Undo resets wear counts back to 0
    await undoWear(todayKey);
    garments = await getAllGarments();
    expect(garments.find((g) => g.id === top2.id)?.wearCount).toBe(0);
    expect(garments.find((g) => g.id === bottom.id)?.wearCount).toBe(0);
  });

  it('exports/imports backups round-trip and rejects invalid imports without losing data', async () => {
    const top = await saveGarment({
      name: 'Olive Shirt',
      category: 'top',
      imageBlob: makePngBlob('olive'),
      width: 400,
      height: 400,
      cutoutStatus: 'transparent',
      colorHex: '#4E5542',
      colorName: 'Olive',
      undertone: 'warm',
      fabric: 'twill',
      fit: 'relaxed',
      pattern: 'solid',
      vibe: 'relaxed',
      notes: 'Keep safe',
    });

    const exported = await exportBackup();
    expect(exported.garments).toHaveLength(1);
    expect(exported.garments[0]!.imageBase64.length).toBeGreaterThan(0);

    // Invalid import must fail without wiping existing item
    await expect(importBackup('{"invalid": true}')).rejects.toThrow();
    expect(await getAllGarments()).toHaveLength(1);

    // Spoofed/corrupted PNG signature must be rejected before clearing DB
    const spoofed = {
      ...exported,
      garments: [
        {
          ...exported.garments[0]!,
          imageBase64: btoa('not-actually-a-png'),
        },
      ],
    };
    await expect(importBackup(JSON.stringify(spoofed))).rejects.toThrow(/image signature/i);
    expect(await getAllGarments()).toHaveLength(1);

    // Cross-record broken WeekPlan reference must be rejected before clearing DB
    const brokenRef = {
      ...exported,
      weeks: [
        {
          weekStart: '2026-12-07',
          updatedAt: Date.now(),
          days: [
            { dateKey: '2026-12-07', day: 'MON', topId: 'missing-id', bottomId: null, locked: false, worn: false },
            { dateKey: '2026-12-08', day: 'TUE', topId: null, bottomId: null, locked: false, worn: false },
            { dateKey: '2026-12-09', day: 'WED', topId: null, bottomId: null, locked: false, worn: false },
            { dateKey: '2026-12-10', day: 'THU', topId: null, bottomId: null, locked: false, worn: false },
            { dateKey: '2026-12-11', day: 'FRI', topId: null, bottomId: null, locked: false, worn: false },
            { dateKey: '2026-12-12', day: 'SAT', topId: null, bottomId: null, locked: false, worn: false },
          ],
        },
      ],
    };
    await expect(importBackup(JSON.stringify(brokenRef))).rejects.toThrow(/missing or non-top/i);
    expect(await getAllGarments()).toHaveLength(1);

    // Wipe and restore
    await resetAll();
    expect(await getAllGarments()).toHaveLength(0);

    const restored = await importBackup(JSON.stringify(exported));
    expect(restored.garmentsCount).toBe(1);
    const items = await getAllGarments();
    expect(items[0]!.id).toBe(top.id);
    expect(items[0]!.name).toBe('Olive Shirt');
    // Wear stats recalculated from validated wearEvents (0 here)
    expect(items[0]!.wearCount).toBe(0);
  });

  it('emits targeted repo change scopes so settings updates avoid garment reloads', async () => {
    const events: string[][] = [];
    const unsub = subscribeRepoChanges((scopes: ReadonlySet<RepoChangeScope>) => {
      events.push(Array.from(scopes).sort());
    });

    await saveSettings({ topLocked: true });
    expect(events[0]).toEqual(['settings']);

    const top = await saveGarment({
      name: 'First Top',
      category: 'top',
      imageBlob: makePngBlob('t1'),
      width: 500,
      height: 500,
      cutoutStatus: 'transparent',
      colorHex: '#223344',
      colorName: 'Navy',
      undertone: 'cool',
      fabric: 'cotton',
      fit: 'regular',
      pattern: 'solid',
      vibe: 'relaxed',
      notes: '',
    });
    // First top auto-populates selectedTopId so both garments & settings are notified
    expect(events[1]).toEqual(['garments', 'settings']);

    await saveGarment({
      name: 'Second Top',
      category: 'top',
      imageBlob: makePngBlob('t2'),
      width: 500,
      height: 500,
      cutoutStatus: 'transparent',
      colorHex: '#445566',
      colorName: 'Slate',
      undertone: 'cool',
      fabric: 'cotton',
      fit: 'regular',
      pattern: 'solid',
      vibe: 'relaxed',
      notes: '',
    });
    // Subsequent garment when selection already exists notifies garments only
    expect(events[2]).toEqual(['garments']);

    await deleteGarment(top.id);
    expect(events[3]).toEqual(['garments', 'settings', 'weeks']);

    unsub();
  });

  it('stores thumbBlob cleanly, excludes it from JSON backup, and computes wardrobe image breakdown', async () => {
    const masterBlob = makePngBlob('master-data-payload');
    const thumbBlob = makePngBlob('thumb');
    const saved = await saveGarment({
      name: 'Two-Tier Jacket',
      category: 'top',
      imageBlob: masterBlob,
      thumbBlob,
      width: 768,
      height: 768,
      cutoutStatus: 'transparent',
      colorHex: '#243447',
      colorName: 'Navy',
      undertone: 'cool',
      fabric: 'cotton',
      fit: 'regular',
      pattern: 'solid',
      vibe: 'relaxed',
      notes: '',
    });

    const items = await getAllGarments();
    expect(items[0]!.thumbBlob?.size).toBe(thumbBlob.size);

    const breakdown = await getStorageBreakdown();
    expect(breakdown.garmentCount).toBe(1);
    expect(breakdown.wardrobeImagesBytes).toBe(masterBlob.size + thumbBlob.size);

    const backup = await exportBackup();
    const exportedRecord = backup.garments.find((g) => g.id === saved.id) as Record<
      string,
      unknown
    >;
    expect(exportedRecord).toBeDefined();
    expect('thumbBlob' in exportedRecord).toBe(false);

    const quotaErr = new StorageQuotaError();
    expect(quotaErr.message).toMatch(/model cache|optimize wardrobe/i);
  });

  it('flags oversized WebP masters and thumbnails while sparing already-compact WebP items', () => {
    const compactMaster = new Blob([new Uint8Array(68_000)], { type: 'image/webp' });
    const compactThumb = new Blob([new Uint8Array(12_000)], { type: 'image/webp' });
    expect(
      isGarmentOptimizable({
        width: 700,
        height: 768,
        imageBlob: compactMaster,
        thumbBlob: compactThumb,
      })
    ).toBe(false);

    // Oversized > 120 KB WebP master MUST be flagged for optimization
    const oversizeWebpMaster = new Blob([new Uint8Array(165_000)], { type: 'image/webp' });
    expect(
      isGarmentOptimizable({
        width: 768,
        height: 768,
        imageBlob: oversizeWebpMaster,
        thumbBlob: compactThumb,
      })
    ).toBe(true);

    // Oversized > 25 KB WebP thumbnail MUST be flagged for optimization
    const oversizeWebpThumb = new Blob([new Uint8Array(40_000)], { type: 'image/webp' });
    expect(
      isGarmentOptimizable({
        width: 700,
        height: 768,
        imageBlob: compactMaster,
        thumbBlob: oversizeWebpThumb,
      })
    ).toBe(true);
  });
});
