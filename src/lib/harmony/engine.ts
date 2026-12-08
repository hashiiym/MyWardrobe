import { formatLocalDateKey, parseLocalDateKey } from '@/lib/dates';
import type {
  FabricType,
  FitType,
  Garment,
  PatternType,
  StyleVibe,
  WearEvent,
  WeekPlan,
} from '@/types/wardrobe';

export type HarmonyGarment = Pick<
  Garment,
  | 'id'
  | 'category'
  | 'colorHex'
  | 'undertone'
  | 'fabric'
  | 'fit'
  | 'pattern'
  | 'vibe'
  | 'wearCount'
  | 'lastWornAt'
>;

export const HARMONY_WEIGHTS = {
  color: 35,
  fit: 20,
  fabric: 15,
  pattern: 15,
  vibe: 15,
} as const;

export const FRESHNESS_LIMITS = {
  maxExactPairPenalty: 25,
  maxTopPenalty: 10,
  maxBottomPenalty: 8,
  maxRepeatPenalty: 7,
  maxTotalPenalty: 50,
} as const;

interface HslColor {
  h: number; // 0..360
  s: number; // 0..100
  l: number; // 0..100
}

export function hexToHsl(hex: string): HslColor {
  const clean = hex.replace('#', '');
  const valid = /^[0-9a-fA-F]{6}$/.test(clean);
  if (!valid) return { h: 0, s: 0, l: 50 };

  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;

  if (d !== 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h *= 60;
  }

  return {
    h: Math.round(h) % 360,
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

export function circularHueDistance(h1: number, h2: number): number {
  const diff = Math.abs((h1 % 360) - (h2 % 360));
  return Math.min(diff, 360 - diff);
}

function isNeutralColor(hsl: HslColor): boolean {
  if (hsl.s < 16 || hsl.l <= 14 || hsl.l >= 88) return true;
  // Muted beige / taupe / stone / khaki neutrals
  if (hsl.s <= 28 && hsl.h >= 22 && hsl.h <= 55 && hsl.l >= 35) return true;
  // Deep navy / dark olive-slate near-neutrals
  if (hsl.s <= 24 && hsl.l <= 28) return true;
  return false;
}

export function scoreColorHarmony(topHex: string, bottomHex: string): number {
  const top = hexToHsl(topHex);
  const bottom = hexToHsl(bottomHex);
  const topNeutral = isNeutralColor(top);
  const bottomNeutral = isNeutralColor(bottom);
  const lightDiff = Math.abs(top.l - bottom.l);

  if (topNeutral && bottomNeutral) {
    // Classic monochrome / neutral pairing; reward crisp contrast or clean tonal difference
    return lightDiff >= 20 ? 33 : 29;
  }

  if (topNeutral || bottomNeutral) {
    return 32;
  }

  const dist = circularHueDistance(top.h, bottom.h);
  let base = 20;

  if (dist <= 18) {
    // Tonal pairing works best when lightness differs noticeably
    base = lightDiff >= 15 ? 31 : 23;
  } else if (dist <= 45) {
    base = 28; // Analogous
  } else if (dist >= 145) {
    base = 29; // Complementary
  } else if (dist >= 100) {
    base = 25; // Split-complementary / triadic
  } else {
    // Mid-angle chromatic clash unless one is muted
    base = Math.min(top.s, bottom.s) < 40 ? 22 : 14;
  }

  return Math.min(HARMONY_WEIGHTS.color, base);
}

const FIT_MATRIX: Record<Exclude<FitType, 'unknown'>, Record<Exclude<FitType, 'unknown'>, number>> = {
  slim: { slim: 14, regular: 17, relaxed: 18, oversized: 17, wide: 19 },
  regular: { slim: 16, regular: 17, relaxed: 18, oversized: 16, wide: 18 },
  relaxed: { slim: 17, regular: 18, relaxed: 17, oversized: 15, wide: 16 },
  oversized: { slim: 18, regular: 19, relaxed: 16, oversized: 12, wide: 14 },
  wide: { slim: 17, regular: 16, relaxed: 15, oversized: 13, wide: 13 },
};

export function scoreFitBalance(topFit: FitType, bottomFit: FitType): number {
  if (topFit === 'unknown' || bottomFit === 'unknown') return 12;
  return FIT_MATRIX[topFit][bottomFit];
}

const FABRIC_COMPAT: Partial<Record<Exclude<FabricType, 'unknown'>, Partial<Record<Exclude<FabricType, 'unknown'>, number>>>> = {
  oxford: { chino: 15, denim: 14, twill: 14, cargo: 11, cotton: 13, linen: 12, knit: 13, fleece: 8, synthetic: 10 },
  cotton: { denim: 14, chino: 14, cargo: 14, twill: 14, cotton: 13, linen: 13, knit: 13, fleece: 12, synthetic: 12 },
  linen: { chino: 14, linen: 15, cotton: 14, twill: 13, denim: 12, cargo: 11, knit: 10, fleece: 7, synthetic: 9 },
  knit: { denim: 14, chino: 15, twill: 14, cargo: 12, cotton: 13, linen: 11, knit: 12, fleece: 10, synthetic: 10 },
  fleece: { cargo: 14, denim: 14, cotton: 13, twill: 12, chino: 10, synthetic: 13, fleece: 12, linen: 7, oxford: 8 },
  denim: { denim: 11, chino: 13, cotton: 14, oxford: 14, knit: 14, fleece: 14, cargo: 12, twill: 13, linen: 12 },
  chino: { oxford: 15, cotton: 14, knit: 15, linen: 14, twill: 13, denim: 13, cargo: 11, fleece: 10 },
  twill: { oxford: 14, cotton: 14, knit: 14, chino: 13, denim: 13, linen: 13, cargo: 12 },
  cargo: { cotton: 14, fleece: 14, knit: 12, denim: 12, oxford: 11, synthetic: 13, twill: 12 },
  synthetic: { cargo: 13, fleece: 13, cotton: 12, denim: 11, chino: 10, synthetic: 11 },
};

export function scoreFabricCompatibility(topFabric: FabricType, bottomFabric: FabricType): number {
  if (topFabric === 'unknown' || bottomFabric === 'unknown') return 10;
  return (
    FABRIC_COMPAT[topFabric]?.[bottomFabric] ??
    FABRIC_COMPAT[bottomFabric]?.[topFabric] ??
    11
  );
}

const PROMINENT_PATTERNS = new Set<PatternType>(['striped', 'checked', 'graphic']);

export function scorePatternBalance(topPattern: PatternType, bottomPattern: PatternType): number {
  if (topPattern === 'unknown' || bottomPattern === 'unknown') return 10;
  if (topPattern === 'solid' && bottomPattern === 'solid') return 14;
  if (topPattern === 'solid' || bottomPattern === 'solid') return 15;
  if (
    (topPattern === 'textured' && !PROMINENT_PATTERNS.has(bottomPattern)) ||
    (bottomPattern === 'textured' && !PROMINENT_PATTERNS.has(topPattern))
  ) {
    return 13;
  }
  if (topPattern === 'textured' || bottomPattern === 'textured') return 11;
  return 6;
}

const VIBE_COMPAT: Record<Exclude<StyleVibe, 'unknown'>, Record<Exclude<StyleVibe, 'unknown'>, number>> = {
  minimalist: { minimalist: 15, 'smart-casual': 13, relaxed: 13, streetwear: 12 },
  'smart-casual': { minimalist: 13, 'smart-casual': 15, relaxed: 11, streetwear: 8 },
  relaxed: { minimalist: 13, 'smart-casual': 11, relaxed: 15, streetwear: 13 },
  streetwear: { minimalist: 12, 'smart-casual': 8, relaxed: 13, streetwear: 15 },
};

export function scoreVibeCompatibility(topVibe: StyleVibe, bottomVibe: StyleVibe): number {
  if (topVibe === 'unknown' || bottomVibe === 'unknown') return 10;
  return VIBE_COMPAT[topVibe][bottomVibe];
}

export interface ScoreContext {
  history: WearEvent[];
  referenceNow?: number;
  /** Optional projected wear counts / recent dates during multi-day week planning */
  projectedItemUsage?: Map<string, number>;
  projectedPairUsage?: Map<string, number>;
}

export function computeFreshnessPenalty(
  topId: string,
  bottomId: string,
  context: ScoreContext
): number {
  const now = context.referenceNow ?? Date.now();
  const dayMs = 86400000;

  let exactPairPenalty = 0;
  let topPenalty = 0;
  let bottomPenalty = 0;
  let recentTopCount = 0;
  let recentBottomCount = 0;

  for (const ev of context.history) {
    const ageDays = Math.max(0, (now - ev.wornAt) / dayMs);
    if (ageDays <= 14) {
      if (ev.topId === topId) recentTopCount += 1;
      if (ev.bottomId === bottomId) recentBottomCount += 1;
    }

    if (ev.topId === topId && ev.bottomId === bottomId && ageDays <= 3) {
      const p = ageDays <= 1 ? 25 : ageDays <= 2 ? 18 : 11;
      exactPairPenalty = Math.max(exactPairPenalty, p);
    }
    if (ev.topId === topId && ageDays <= 5) {
      const p = Math.max(2, Math.round(10 - ageDays * 1.6));
      topPenalty = Math.max(topPenalty, p);
    }
    if (ev.bottomId === bottomId && ageDays <= 5) {
      const p = Math.max(2, Math.round(8 - ageDays * 1.3));
      bottomPenalty = Math.max(bottomPenalty, p);
    }
  }

  // Projected weekly repeats (used during generateWeek without altering actual WearEvents)
  const pairKey = `${topId}::${bottomId}`;
  const projectedPairCount = context.projectedPairUsage?.get(pairKey) ?? 0;
  const projectedTopCount = context.projectedItemUsage?.get(topId) ?? 0;
  const projectedBottomCount = context.projectedItemUsage?.get(bottomId) ?? 0;

  if (projectedPairCount > 0) {
    exactPairPenalty = Math.min(
      FRESHNESS_LIMITS.maxExactPairPenalty,
      exactPairPenalty + projectedPairCount * 22
    );
  }
  if (projectedTopCount > 0) {
    topPenalty = Math.min(FRESHNESS_LIMITS.maxTopPenalty, topPenalty + projectedTopCount * 6);
  }
  if (projectedBottomCount > 0) {
    bottomPenalty = Math.min(
      FRESHNESS_LIMITS.maxBottomPenalty,
      bottomPenalty + projectedBottomCount * 6
    );
  }

  const repeatPenalty = Math.min(
    FRESHNESS_LIMITS.maxRepeatPenalty,
    Math.max(0, recentTopCount + recentBottomCount - 1) * 2
  );

  return Math.min(
    FRESHNESS_LIMITS.maxTotalPenalty,
    exactPairPenalty + topPenalty + bottomPenalty + repeatPenalty
  );
}

/**
 * Internal compatibility score (never exposed in UI).
 */
export function scorePair(
  top: HarmonyGarment,
  bottom: HarmonyGarment,
  context: ScoreContext
): number {
  const base =
    scoreColorHarmony(top.colorHex, bottom.colorHex) +
    scoreFitBalance(top.fit, bottom.fit) +
    scoreFabricCompatibility(top.fabric, bottom.fabric) +
    scorePatternBalance(top.pattern, bottom.pattern) +
    scoreVibeCompatibility(top.vibe, bottom.vibe);

  const penalty = computeFreshnessPenalty(top.id, bottom.id, context);
  return base - penalty;
}

export interface ComboLocks {
  topLocked: boolean;
  bottomLocked: boolean;
}

export interface ComboSelection {
  topId: string;
  bottomId: string;
}

interface Candidate {
  top: HarmonyGarment;
  bottom: HarmonyGarment;
  score: number;
  combinedWearCount: number;
  newestWearAt: number;
}

function compareCandidates(a: Candidate, b: Candidate): number {
  if (Math.abs(b.score - a.score) > 0.5) {
    return b.score - a.score;
  }
  if (a.combinedWearCount !== b.combinedWearCount) {
    return a.combinedWearCount - b.combinedWearCount;
  }
  if (a.newestWearAt !== b.newestWearAt) {
    return a.newestWearAt - b.newestWearAt;
  }
  const idCmp = a.top.id.localeCompare(b.top.id);
  if (idCmp !== 0) return idCmp;
  return a.bottom.id.localeCompare(b.bottom.id);
}

/**
 * Deterministic exact-inventory Best Combo selector honoring locks and recent wears.
 */
export function findBestCombo(
  tops: HarmonyGarment[],
  bottoms: HarmonyGarment[],
  locks: ComboLocks,
  history: WearEvent[],
  currentPair: { topId: string | null; bottomId: string | null },
  referenceNow?: number
): ComboSelection | null {
  if (tops.length === 0 || bottoms.length === 0) return null;
  if (locks.topLocked && locks.bottomLocked) return null;

  const eligibleTops = locks.topLocked
    ? tops.filter((t) => t.id === currentPair.topId)
    : tops;
  const eligibleBottoms = locks.bottomLocked
    ? bottoms.filter((b) => b.id === currentPair.bottomId)
    : bottoms;

  if (eligibleTops.length === 0 || eligibleBottoms.length === 0) return null;

  const context: ScoreContext = { history, referenceNow };
  const candidates: Candidate[] = [];

  for (const top of eligibleTops) {
    for (const bottom of eligibleBottoms) {
      candidates.push({
        top,
        bottom,
        score: scorePair(top, bottom, context),
        combinedWearCount: top.wearCount + bottom.wearCount,
        newestWearAt: Math.max(top.lastWornAt ?? 0, bottom.lastWornAt ?? 0),
      });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort(compareCandidates);

  const best = candidates[0]!;
  const isSameAsCurrent =
    best.top.id === currentPair.topId && best.bottom.id === currentPair.bottomId;

  if (isSameAsCurrent && candidates.length > 1) {
    const alternative = candidates.find(
      (c) =>
        (c.top.id !== currentPair.topId || c.bottom.id !== currentPair.bottomId) &&
        best.score - c.score <= 3
    );
    if (alternative) {
      return { topId: alternative.top.id, bottomId: alternative.bottom.id };
    }
  }

  return { topId: best.top.id, bottomId: best.bottom.id };
}

/**
 * Generates Mon–Sat plan slots for a week, preserving locked/worn rows and never altering past dates.
 */
export function generateWeek(
  week: WeekPlan,
  inventory: HarmonyGarment[],
  history: WearEvent[],
  referenceDate: Date = new Date()
): WeekPlan {
  const tops = inventory.filter((g) => g.category === 'top');
  const bottoms = inventory.filter((g) => g.category === 'bottom');
  if (tops.length === 0 || bottoms.length === 0) {
    return week;
  }

  const todayKey = formatLocalDateKey(referenceDate);
  const referenceNow = referenceDate.getTime();
  const projectedItemUsage = new Map<string, number>();
  const projectedPairUsage = new Map<string, number>();

  // Seed projected usage with existing locked/worn/past days so new picks balance around them
  for (const day of week.days) {
    if ((day.locked || day.worn || day.dateKey < todayKey) && day.topId && day.bottomId) {
      projectedItemUsage.set(day.topId, (projectedItemUsage.get(day.topId) ?? 0) + 1);
      projectedItemUsage.set(day.bottomId, (projectedItemUsage.get(day.bottomId) ?? 0) + 1);
      const pk = `${day.topId}::${day.bottomId}`;
      projectedPairUsage.set(pk, (projectedPairUsage.get(pk) ?? 0) + 1);
    }
  }

  const nextDays = week.days.map((day) => {
    if (day.locked || day.worn || day.dateKey < todayKey) {
      return day;
    }

    const dayDate = parseLocalDateKey(day.dateKey);
    const context: ScoreContext = {
      history,
      referenceNow: Math.max(referenceNow, dayDate.getTime()),
      projectedItemUsage,
      projectedPairUsage,
    };

    const candidates: Candidate[] = [];
    for (const top of tops) {
      for (const bottom of bottoms) {
        candidates.push({
          top,
          bottom,
          score: scorePair(top, bottom, context),
          combinedWearCount: top.wearCount + bottom.wearCount,
          newestWearAt: Math.max(top.lastWornAt ?? 0, bottom.lastWornAt ?? 0),
        });
      }
    }

    candidates.sort(compareCandidates);
    const chosen = candidates[0];
    if (!chosen) return day;

    projectedItemUsage.set(
      chosen.top.id,
      (projectedItemUsage.get(chosen.top.id) ?? 0) + 1
    );
    projectedItemUsage.set(
      chosen.bottom.id,
      (projectedItemUsage.get(chosen.bottom.id) ?? 0) + 1
    );
    const pk = `${chosen.top.id}::${chosen.bottom.id}`;
    projectedPairUsage.set(pk, (projectedPairUsage.get(pk) ?? 0) + 1);

    return {
      ...day,
      topId: chosen.top.id,
      bottomId: chosen.bottom.id,
    };
  });

  return {
    ...week,
    days: nextDays,
    updatedAt: Date.now(),
  };
}
