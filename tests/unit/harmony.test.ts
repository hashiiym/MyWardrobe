import { describe, expect, it } from 'vitest';
import {
  circularHueDistance,
  findBestCombo,
  generateWeek,
  scoreColorHarmony,
  scorePair,
  type HarmonyGarment,
} from '@/lib/harmony/engine';
import { buildEmptyWeekPlan } from '@/lib/storage/wardrobeRepo';
import { formatLocalDateKey, getMondayOfWeek } from '@/lib/dates';
import type { WearEvent } from '@/types/wardrobe';

function makeGarment(overrides: Partial<HarmonyGarment> & { id: string; category: 'top' | 'bottom' }): HarmonyGarment {
  return {
    colorHex: '#FAFAFA',
    undertone: 'neutral',
    fabric: 'cotton',
    fit: 'regular',
    pattern: 'solid',
    vibe: 'minimalist',
    wearCount: 0,
    lastWornAt: null,
    ...overrides,
  };
}

describe('Harmony engine', () => {
  it('handles circular hue wraparound cleanly', () => {
    expect(circularHueDistance(355, 5)).toBe(10);
    expect(circularHueDistance(10, 350)).toBe(20);
  });

  it('rewards neutral colors without penalizing low-saturation hues', () => {
    const neutralScore = scoreColorHarmony('#1D1D1F', '#D5CBBF');
    expect(neutralScore).toBeGreaterThanOrEqual(29);
  });

  it('accepts unknown metadata with neutral mid-values rather than rejecting', () => {
    const unknownTop = makeGarment({
      id: 't-unk',
      category: 'top',
      fabric: 'unknown',
      fit: 'unknown',
      pattern: 'unknown',
      vibe: 'unknown',
      undertone: 'unknown',
    });
    const bottom = makeGarment({ id: 'b-1', category: 'bottom' });
    const score = scorePair(unknownTop, bottom, { history: [] });
    expect(score).toBeGreaterThan(60);
  });

  it('returns null when either category is empty or both decks are locked', () => {
    const tops = [makeGarment({ id: 't1', category: 'top' })];
    const bottoms = [makeGarment({ id: 'b1', category: 'bottom' })];

    expect(
      findBestCombo([], bottoms, { topLocked: false, bottomLocked: false }, [], {
        topId: null,
        bottomId: null,
      })
    ).toBeNull();

    expect(
      findBestCombo(tops, [], { topLocked: false, bottomLocked: false }, [], {
        topId: null,
        bottomId: null,
      })
    ).toBeNull();

    expect(
      findBestCombo(tops, bottoms, { topLocked: true, bottomLocked: true }, [], {
        topId: 't1',
        bottomId: 'b1',
      })
    ).toBeNull();
  });

  it('respects locked top or locked bottom and returns exact valid inventory IDs', () => {
    const tops = [
      makeGarment({ id: 't1', category: 'top', colorHex: '#D8B7B4' }),
      makeGarment({ id: 't2', category: 'top', colorHex: '#253143' }),
    ];
    const bottoms = [
      makeGarment({ id: 'b1', category: 'bottom', colorHex: '#D5CBBF' }),
      makeGarment({ id: 'b2', category: 'bottom', colorHex: '#2C2D30' }),
    ];

    const resTopLocked = findBestCombo(
      tops,
      bottoms,
      { topLocked: true, bottomLocked: false },
      [],
      { topId: 't1', bottomId: 'b1' }
    );
    expect(resTopLocked).not.toBeNull();
    expect(resTopLocked?.topId).toBe('t1');
    expect(['b1', 'b2']).toContain(resTopLocked?.bottomId);

    const resBottomLocked = findBestCombo(
      tops,
      bottoms,
      { topLocked: false, bottomLocked: true },
      [],
      { topId: 't1', bottomId: 'b2' }
    );
    expect(resBottomLocked).not.toBeNull();
    expect(resBottomLocked?.bottomId).toBe('b2');
    expect(['t1', 't2']).toContain(resBottomLocked?.topId);
  });

  it('returns the single available pair when only one pair exists', () => {
    const tops = [makeGarment({ id: 't-only', category: 'top' })];
    const bottoms = [makeGarment({ id: 'b-only', category: 'bottom' })];

    const res = findBestCombo(
      tops,
      bottoms,
      { topLocked: false, bottomLocked: false },
      [],
      { topId: 't-only', bottomId: 'b-only' }
    );
    expect(res).toEqual({ topId: 't-only', bottomId: 'b-only' });
  });

  it('penalizes recently worn exact pair and deterministically breaks ties', () => {
    const now = 1765000000000;
    const tops = [
      makeGarment({ id: 't-a', category: 'top', colorHex: '#EBEAE6' }),
      makeGarment({ id: 't-b', category: 'top', colorHex: '#EBEAE6' }),
    ];
    const bottoms = [makeGarment({ id: 'b-a', category: 'bottom', colorHex: '#2C2D30' })];

    // Tie without history -> deterministic lexicographical ID ('t-a')
    const tiePick = findBestCombo(
      tops,
      bottoms,
      { topLocked: false, bottomLocked: false },
      [],
      { topId: null, bottomId: null },
      now
    );
    expect(tiePick).toEqual({ topId: 't-a', bottomId: 'b-a' });

    // Recent wear on t-a + b-a shifts preference to t-b + b-a
    const history: WearEvent[] = [
      {
        id: 'w1',
        dateKey: '2026-12-06',
        wornAt: now - 3600 * 1000,
        topId: 't-a',
        bottomId: 'b-a',
        topName: 'White A',
        bottomName: 'Chinos',
      },
    ];
    const freshPick = findBestCombo(
      tops,
      bottoms,
      { topLocked: false, bottomLocked: false },
      history,
      { topId: null, bottomId: null },
      now
    );
    expect(freshPick).toEqual({ topId: 't-b', bottomId: 'b-a' });
  });

  it('generateWeek preserves locked, worn, and past days while balancing repeats', () => {
    // Reference Wednesday Dec 9, 2026 (Monday of week is Dec 7)
    const refWed = new Date(2026, 11, 9, 10, 0, 0);
    const weekStart = getMondayOfWeek(refWed);
    const plan = buildEmptyWeekPlan(weekStart);

    // MON (past): already unset; TUE (past): worn; THU (future): locked
    plan.days[1] = {
      ...plan.days[1]!,
      topId: 't1',
      bottomId: 'b1',
      worn: true,
    };
    plan.days[3] = {
      ...plan.days[3]!,
      topId: 't2',
      bottomId: 'b2',
      locked: true,
    };

    const inventory: HarmonyGarment[] = [
      makeGarment({ id: 't1', category: 'top', colorHex: '#EBEAE6' }),
      makeGarment({ id: 't2', category: 'top', colorHex: '#1D1D1F' }),
      makeGarment({ id: 't3', category: 'top', colorHex: '#253143' }),
      makeGarment({ id: 'b1', category: 'bottom', colorHex: '#D5CBBF' }),
      makeGarment({ id: 'b2', category: 'bottom', colorHex: '#2C2D30' }),
    ];

    const result = generateWeek(plan, inventory, [], refWed);
    const todayKey = formatLocalDateKey(refWed);

    // MON (past) stays null; TUE (worn) stays t1/b1; THU (locked) stays t2/b2
    expect(result.days[0]!.dateKey < todayKey).toBe(true);
    expect(result.days[0]!.topId).toBeNull();
    expect(result.days[1]!.topId).toBe('t1');
    expect(result.days[1]!.worn).toBe(true);
    expect(result.days[3]!.topId).toBe('t2');
    expect(result.days[3]!.locked).toBe(true);

    // WED, FRI, SAT (today/future unlocked) are populated with valid IDs
    expect(result.days[2]!.topId).toBeTruthy();
    expect(result.days[4]!.topId).toBeTruthy();
    expect(result.days[5]!.topId).toBeTruthy();
  });
});
