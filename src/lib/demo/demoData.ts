import { getCollegeWeekDates, getMondayOfWeek } from '@/lib/dates';
import type { DisplayGarment, WeekPlan } from '@/types/wardrobe';

const DEMO_TIMESTAMP = 1765000000000;

/**
 * Isolated bundled sample garments for opt-in Demo Mode and visual QA only.
 * Never persisted into the user's personal IndexedDB wardrobe.
 */
export const DEMO_GARMENTS: readonly DisplayGarment[] = [
  {
    id: 'demo-top-blush-oxford',
    name: 'Blush Pink Oxford',
    category: 'top',
    imageUrl: '/assets/garments/blush-oxford.png',
    width: 800,
    height: 800,
    cutoutStatus: 'transparent',
    colorHex: '#D8B7B4',
    colorName: 'Blush Pink',
    undertone: 'warm',
    fabric: 'oxford',
    fit: 'regular',
    pattern: 'solid',
    vibe: 'smart-casual',
    notes: 'Sample studio top',
    wearCount: 3,
    lastWornAt: DEMO_TIMESTAMP - 4 * 86400000,
    createdAt: DEMO_TIMESTAMP,
    updatedAt: DEMO_TIMESTAMP,
    isDemo: true,
  },
  {
    id: 'demo-top-olive-shirt',
    name: 'Olive Overshirt',
    category: 'top',
    imageUrl: '/assets/garments/olive-shirt.png',
    width: 800,
    height: 800,
    cutoutStatus: 'transparent',
    colorHex: '#4E5542',
    colorName: 'Olive Green',
    undertone: 'warm',
    fabric: 'twill',
    fit: 'relaxed',
    pattern: 'solid',
    vibe: 'relaxed',
    notes: 'Sample studio top',
    wearCount: 2,
    lastWornAt: DEMO_TIMESTAMP - 2 * 86400000,
    createdAt: DEMO_TIMESTAMP + 1,
    updatedAt: DEMO_TIMESTAMP + 1,
    isDemo: true,
  },
  {
    id: 'demo-top-white-shirt',
    name: 'Crisp White Shirt',
    category: 'top',
    imageUrl: '/assets/garments/white-shirt.png',
    width: 800,
    height: 800,
    cutoutStatus: 'transparent',
    colorHex: '#EBEAE6',
    colorName: 'Off White',
    undertone: 'neutral',
    fabric: 'cotton',
    fit: 'regular',
    pattern: 'solid',
    vibe: 'minimalist',
    notes: 'Sample studio top',
    wearCount: 4,
    lastWornAt: DEMO_TIMESTAMP - 5 * 86400000,
    createdAt: DEMO_TIMESTAMP + 2,
    updatedAt: DEMO_TIMESTAMP + 2,
    isDemo: true,
  },
  {
    id: 'demo-top-navy-shirt',
    name: 'Navy Oxford Shirt',
    category: 'top',
    imageUrl: '/assets/garments/navy-shirt.png',
    width: 800,
    height: 800,
    cutoutStatus: 'transparent',
    colorHex: '#253143',
    colorName: 'Deep Navy',
    undertone: 'cool',
    fabric: 'oxford',
    fit: 'regular',
    pattern: 'solid',
    vibe: 'smart-casual',
    notes: 'Sample studio top',
    wearCount: 2,
    lastWornAt: DEMO_TIMESTAMP - 7 * 86400000,
    createdAt: DEMO_TIMESTAMP + 3,
    updatedAt: DEMO_TIMESTAMP + 3,
    isDemo: true,
  },
  {
    id: 'demo-top-checked-shirt',
    name: 'Charcoal Checked Shirt',
    category: 'top',
    imageUrl: '/assets/garments/checked-shirt.png',
    width: 800,
    height: 800,
    cutoutStatus: 'transparent',
    colorHex: '#3B3D40',
    colorName: 'Charcoal Check',
    undertone: 'neutral',
    fabric: 'cotton',
    fit: 'relaxed',
    pattern: 'checked',
    vibe: 'streetwear',
    notes: 'Sample studio top',
    wearCount: 1,
    lastWornAt: null,
    createdAt: DEMO_TIMESTAMP + 4,
    updatedAt: DEMO_TIMESTAMP + 4,
    isDemo: true,
  },
  {
    id: 'demo-top-black-shirt',
    name: 'Matte Black Shirt',
    category: 'top',
    imageUrl: '/assets/garments/black-shirt.png',
    width: 800,
    height: 800,
    cutoutStatus: 'transparent',
    colorHex: '#1D1D1F',
    colorName: 'Matte Black',
    undertone: 'neutral',
    fabric: 'cotton',
    fit: 'regular',
    pattern: 'solid',
    vibe: 'minimalist',
    notes: 'Sample studio top',
    wearCount: 3,
    lastWornAt: DEMO_TIMESTAMP - 6 * 86400000,
    createdAt: DEMO_TIMESTAMP + 5,
    updatedAt: DEMO_TIMESTAMP + 5,
    isDemo: true,
  },
  {
    id: 'demo-bottom-beige-cargo',
    name: 'Beige Cargo Trousers',
    category: 'bottom',
    imageUrl: '/assets/garments/beige-cargo.png',
    width: 800,
    height: 800,
    cutoutStatus: 'transparent',
    colorHex: '#D5CBBF',
    colorName: 'Stone Beige',
    undertone: 'warm',
    fabric: 'cargo',
    fit: 'relaxed',
    pattern: 'solid',
    vibe: 'streetwear',
    notes: 'Sample studio bottom',
    wearCount: 3,
    lastWornAt: DEMO_TIMESTAMP - 3 * 86400000,
    createdAt: DEMO_TIMESTAMP + 6,
    updatedAt: DEMO_TIMESTAMP + 6,
    isDemo: true,
  },
  {
    id: 'demo-bottom-blue-jeans',
    name: 'Classic Blue Jeans',
    category: 'bottom',
    imageUrl: '/assets/garments/blue-jeans.png',
    width: 800,
    height: 800,
    cutoutStatus: 'transparent',
    colorHex: '#50647D',
    colorName: 'Mid Indigo',
    undertone: 'cool',
    fabric: 'denim',
    fit: 'regular',
    pattern: 'solid',
    vibe: 'relaxed',
    notes: 'Sample studio bottom',
    wearCount: 4,
    lastWornAt: DEMO_TIMESTAMP - 5 * 86400000,
    createdAt: DEMO_TIMESTAMP + 7,
    updatedAt: DEMO_TIMESTAMP + 7,
    isDemo: true,
  },
  {
    id: 'demo-bottom-charcoal-chinos',
    name: 'Charcoal Chinos',
    category: 'bottom',
    imageUrl: '/assets/garments/charcoal-chinos.png',
    width: 800,
    height: 800,
    cutoutStatus: 'transparent',
    colorHex: '#2C2D30',
    colorName: 'Charcoal Gray',
    undertone: 'neutral',
    fabric: 'chino',
    fit: 'regular',
    pattern: 'solid',
    vibe: 'smart-casual',
    notes: 'Sample studio bottom',
    wearCount: 2,
    lastWornAt: DEMO_TIMESTAMP - 8 * 86400000,
    createdAt: DEMO_TIMESTAMP + 8,
    updatedAt: DEMO_TIMESTAMP + 8,
    isDemo: true,
  },
];

export const DEMO_TOPS = DEMO_GARMENTS.filter((g) => g.category === 'top');
export const DEMO_BOTTOMS = DEMO_GARMENTS.filter((g) => g.category === 'bottom');

/**
 * Curated deterministic pairings for Phase 1 Demo Studio Best Combo (respects locks; no scores exposed).
 */
const DEMO_PAIR_PREFERENCES: Array<[string, string]> = [
  ['demo-top-blush-oxford', 'demo-bottom-beige-cargo'],
  ['demo-top-olive-shirt', 'demo-bottom-charcoal-chinos'],
  ['demo-top-white-shirt', 'demo-bottom-blue-jeans'],
  ['demo-top-navy-shirt', 'demo-bottom-beige-cargo'],
  ['demo-top-checked-shirt', 'demo-bottom-blue-jeans'],
  ['demo-top-black-shirt', 'demo-bottom-beige-cargo'],
  ['demo-top-white-shirt', 'demo-bottom-charcoal-chinos'],
  ['demo-top-olive-shirt', 'demo-bottom-beige-cargo'],
];

export function findDemoBestCombo(
  currentTopId: string | null,
  currentBottomId: string | null,
  topLocked: boolean,
  bottomLocked: boolean
): { topId: string; bottomId: string } | null {
  if (topLocked && bottomLocked) return null;

  const eligible = DEMO_PAIR_PREFERENCES.filter(([tId, bId]) => {
    if (topLocked && tId !== currentTopId) return false;
    if (bottomLocked && bId !== currentBottomId) return false;
    return !(tId === currentTopId && bId === currentBottomId);
  });

  if (eligible.length > 0) {
    const first = eligible[0];
    if (first) return { topId: first[0], bottomId: first[1] };
  }

  // Fallback across demo tops/bottoms
  for (const top of DEMO_TOPS) {
    if (topLocked && top.id !== currentTopId) continue;
    for (const bottom of DEMO_BOTTOMS) {
      if (bottomLocked && bottom.id !== currentBottomId) continue;
      if (top.id !== currentTopId || bottom.id !== currentBottomId) {
        return { topId: top.id, bottomId: bottom.id };
      }
    }
  }
  return null;
}

export function createDemoWeekPlan(referenceDate: Date = new Date()): WeekPlan {
  const weekStart = getMondayOfWeek(referenceDate);
  const dates = getCollegeWeekDates(weekStart);
  const pairs: Array<[string, string, boolean, boolean]> = [
    ['demo-top-blush-oxford', 'demo-bottom-beige-cargo', true, true],
    ['demo-top-olive-shirt', 'demo-bottom-beige-cargo', true, true],
    ['demo-top-white-shirt', 'demo-bottom-blue-jeans', false, false],
    ['demo-top-checked-shirt', 'demo-bottom-charcoal-chinos', false, false],
    ['demo-top-black-shirt', 'demo-bottom-beige-cargo', false, false],
    ['demo-top-white-shirt', 'demo-bottom-charcoal-chinos', false, false],
  ];

  return {
    weekStart,
    days: dates.map((d, idx) => {
      const preset = pairs[idx];
      return {
        dateKey: d.dateKey,
        day: d.day,
        topId: preset ? preset[0] : null,
        bottomId: preset ? preset[1] : null,
        locked: preset ? preset[2] : false,
        worn: preset ? preset[3] : false,
      };
    }),
    updatedAt: DEMO_TIMESTAMP,
  };
}
