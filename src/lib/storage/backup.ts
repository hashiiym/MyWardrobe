import { z } from 'zod';
import { getDb } from '@/lib/storage/db';
import {
  DEFAULT_SETTINGS,
  StorageQuotaError,
  __notifyRepoChangedForBackup,
} from '@/lib/storage/wardrobeRepo';
import { getCollegeWeekDates, getMondayOfWeek, parseLocalDateKey } from '@/lib/dates';
import { detectImageSignature } from '@/lib/vision/schema';
import {
  COLLEGE_DAYS,
  FABRIC_OPTIONS,
  FIT_OPTIONS,
  PATTERN_OPTIONS,
  UNDERTONE_OPTIONS,
  VIBE_OPTIONS,
  type Garment,
} from '@/types/wardrobe';

const MAX_IMPORT_BYTES = 50 * 1024 * 1024; // 50 MB guard
const MAX_IMAGE_DIMENSION = 4096;
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,120}$/;
const SUPPORTED_IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp'] as const;

function isValidCalendarDateKey(dateKey: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  const [yStr, mStr, dStr] = dateKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/**
 * Extracts width & height directly from PNG, JPEG, or WebP binary headers.
 * Rejects malformed or truncated headers before any database write.
 */
export function inspectImageDimensions(
  bytes: Uint8Array,
  mime: 'image/png' | 'image/jpeg' | 'image/webp'
): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (mime === 'image/png') {
    if (bytes.length < 24) return null;
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    return width > 0 && height > 0 ? { width, height } : null;
  }

  if (mime === 'image/webp') {
    if (bytes.length < 30) return null;
    const chunk = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
    if (chunk === 'VP8X') {
      const w = 1 + (bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16));
      const h = 1 + (bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16));
      return w > 0 && h > 0 ? { width: w, height: h } : null;
    }
    if (chunk === 'VP8 ') {
      const w = view.getUint16(26, true) & 0x3fff;
      const h = view.getUint16(28, true) & 0x3fff;
      return w > 0 && h > 0 ? { width: w, height: h } : null;
    }
    if (chunk === 'VP8L') {
      const bits = view.getUint32(21, true);
      const w = (bits & 0x3fff) + 1;
      const h = ((bits >> 14) & 0x3fff) + 1;
      return w > 0 && h > 0 ? { width: w, height: h } : null;
    }
    return null;
  }

  // JPEG SOF0/SOF2 marker scan
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1]!;
    if (marker === 0xd9 || marker === 0xda) break;
    const segLen = view.getUint16(offset + 2, false);
    if (segLen < 2 || offset + 2 + segLen > bytes.length) break;
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (offset + 9 <= bytes.length) {
        const height = view.getUint16(offset + 5, false);
        const width = view.getUint16(offset + 7, false);
        return width > 0 && height > 0 ? { width, height } : null;
      }
      return null;
    }
    offset += 2 + segLen;
  }
  return null;
}

const SerializedGarmentSchema = z.object({
  id: z.string().regex(SAFE_ID_REGEX),
  name: z.string().trim().min(1).max(80),
  category: z.enum(['top', 'bottom']),
  imageBase64: z.string().min(1),
  imageMimeType: z.enum(SUPPORTED_IMAGE_MIMES).default('image/png'),
  width: z.number().int().positive().max(MAX_IMAGE_DIMENSION),
  height: z.number().int().positive().max(MAX_IMAGE_DIMENSION),
  cutoutStatus: z.enum(['transparent', 'original']),
  colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  colorName: z.string().trim().min(1).max(40),
  undertone: z.enum(UNDERTONE_OPTIONS),
  fabric: z.enum(FABRIC_OPTIONS),
  fit: z.enum(FIT_OPTIONS),
  pattern: z.enum(PATTERN_OPTIONS),
  vibe: z.enum(VIBE_OPTIONS),
  notes: z.string().max(160),
  wearCount: z.number().int().nonnegative(),
  lastWornAt: z.number().nullable(),
  createdAt: z.number().nonnegative(),
  updatedAt: z.number().nonnegative(),
});

const DayOutfitSchema = z.object({
  dateKey: z.string().refine(isValidCalendarDateKey, 'Invalid calendar dateKey'),
  day: z.enum(COLLEGE_DAYS),
  topId: z.string().regex(SAFE_ID_REGEX).nullable(),
  bottomId: z.string().regex(SAFE_ID_REGEX).nullable(),
  locked: z.boolean(),
  worn: z.boolean(),
  wearEventId: z.string().regex(SAFE_ID_REGEX).optional(),
});

const WeekPlanSchema = z.object({
  weekStart: z.string().refine(isValidCalendarDateKey, 'Invalid weekStart calendar date'),
  days: z.array(DayOutfitSchema).length(6),
  updatedAt: z.number().nonnegative(),
});

const WearEventSchema = z.object({
  id: z.string().regex(SAFE_ID_REGEX),
  dateKey: z.string().refine(isValidCalendarDateKey, 'Invalid wear event dateKey'),
  wornAt: z.number().nonnegative(),
  topId: z.string().regex(SAFE_ID_REGEX),
  bottomId: z.string().regex(SAFE_ID_REGEX),
  topName: z.string().trim().min(1).max(80),
  bottomName: z.string().trim().min(1).max(80),
  weekStart: z.string().refine(isValidCalendarDateKey, 'Invalid weekStart').optional(),
});

const SettingsSchema = z.object({
  id: z.literal('local'),
  onboardingComplete: z.boolean(),
  allowVisionTagging: z.boolean(),
  selectedTopId: z.string().regex(SAFE_ID_REGEX).nullable(),
  selectedBottomId: z.string().regex(SAFE_ID_REGEX).nullable(),
  topLocked: z.boolean(),
  bottomLocked: z.boolean(),
});

export const WardrobeBackupSchema = z.object({
  app: z.literal('My Wardrobe'),
  schemaVersion: z.literal(1),
  exportedAt: z.number().nonnegative(),
  garments: z.array(SerializedGarmentSchema),
  weeks: z.array(WeekPlanSchema),
  wearEvents: z.array(WearEventSchema),
  settings: SettingsSchema.optional(),
});

export type WardrobeBackupPayload = z.infer<typeof WardrobeBackupSchema>;

async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function exportBackup(): Promise<WardrobeBackupPayload> {
  const db = getDb();
  const [garments, weeks, wearEvents, settings] = await Promise.all([
    db.garments.toArray(),
    db.weeks.toArray(),
    db.wearEvents.toArray(),
    db.settings.get('local'),
  ]);

  const serializedGarments = await Promise.all(
    garments.map(async (g) => {
      const { imageBlob, thumbBlob: _omitThumb, ...rest } = g;
      void _omitThumb;
      const mime = SUPPORTED_IMAGE_MIMES.includes(
        imageBlob.type as (typeof SUPPORTED_IMAGE_MIMES)[number]
      )
        ? (imageBlob.type as (typeof SUPPORTED_IMAGE_MIMES)[number])
        : 'image/png';
      const imageBase64 = await blobToBase64(imageBlob);
      return {
        ...rest,
        imageBase64,
        imageMimeType: mime,
      };
    })
  );

  return {
    app: 'My Wardrobe',
    schemaVersion: 1,
    exportedAt: Date.now(),
    garments: serializedGarments,
    weeks,
    wearEvents,
    settings: settings ?? { ...DEFAULT_SETTINGS },
  };
}

export async function importBackup(rawJson: string): Promise<{
  garmentsCount: number;
  weeksCount: number;
  wearEventsCount: number;
}> {
  if (rawJson.length > MAX_IMPORT_BYTES) {
    throw new Error('Backup file exceeds maximum supported size (50 MB).');
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJson);
  } catch {
    throw new Error('Backup file is not valid JSON.');
  }

  const validation = WardrobeBackupSchema.safeParse(parsedJson);
  if (!validation.success) {
    throw new Error('Backup file structure is invalid or unsupported.');
  }

  const payload = validation.data;

  // Validate uniqueness & cross-record integrity BEFORE touching IndexedDB
  const garmentMap = new Map<string, Garment>();
  for (const item of payload.garments) {
    if (garmentMap.has(item.id)) {
      throw new Error(`Duplicate garment ID "${item.id}" in backup.`);
    }

    let bytes: Uint8Array;
    try {
      bytes = base64ToBytes(item.imageBase64);
    } catch {
      throw new Error(`Invalid base64 image data for garment "${item.name}".`);
    }

    const actualMime = detectImageSignature(bytes);
    if (!actualMime || actualMime !== item.imageMimeType) {
      throw new Error(
        `Invalid or mismatched image signature for garment "${item.name}".`
      );
    }

    const headerDims = inspectImageDimensions(bytes, actualMime);
    if (
      !headerDims ||
      headerDims.width > MAX_IMAGE_DIMENSION ||
      headerDims.height > MAX_IMAGE_DIMENSION
    ) {
      throw new Error(`Invalid image dimensions for garment "${item.name}".`);
    }

    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: actualMime });
    if (blob.size === 0) {
      throw new Error(`Empty image data for garment "${item.name}".`);
    }

    garmentMap.set(item.id, {
      id: item.id,
      name: item.name,
      category: item.category,
      imageBlob: blob,
      width: headerDims.width,
      height: headerDims.height,
      cutoutStatus: item.cutoutStatus,
      colorHex: item.colorHex,
      colorName: item.colorName,
      undertone: item.undertone,
      fabric: item.fabric,
      fit: item.fit,
      pattern: item.pattern,
      vibe: item.vibe,
      notes: item.notes,
      wearCount: 0,
      lastWornAt: null,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    });
  }

  // Validate WearEvents uniqueness
  const eventIds = new Set<string>();
  const eventDates = new Set<string>();
  for (const ev of payload.wearEvents) {
    if (eventIds.has(ev.id)) {
      throw new Error(`Duplicate wear event ID "${ev.id}" in backup.`);
    }
    if (eventDates.has(ev.dateKey)) {
      throw new Error(`Duplicate wear event for date ${ev.dateKey} in backup.`);
    }
    eventIds.add(ev.id);
    eventDates.add(ev.dateKey);
  }

  // Validate WeekPlans alignment & cross-record garment category references
  const weekStarts = new Set<string>();
  for (const week of payload.weeks) {
    if (weekStarts.has(week.weekStart)) {
      throw new Error(`Duplicate week plan "${week.weekStart}" in backup.`);
    }
    weekStarts.add(week.weekStart);

    const expectedMonday = getMondayOfWeek(parseLocalDateKey(week.weekStart));
    if (expectedMonday !== week.weekStart) {
      throw new Error(`Week start "${week.weekStart}" is not a Monday.`);
    }

    const expectedDays = getCollegeWeekDates(week.weekStart);
    for (let i = 0; i < 6; i++) {
      const slot = week.days[i]!;
      const expected = expectedDays[i]!;
      if (slot.dateKey !== expected.dateKey || slot.day !== expected.day) {
        throw new Error(`Week ${week.weekStart} contains misaligned day slot "${slot.dateKey}".`);
      }

      if (!slot.worn) {
        if (slot.topId !== null) {
          const g = garmentMap.get(slot.topId);
          if (!g || g.category !== 'top') {
            throw new Error(`Week ${week.weekStart} references missing or non-top garment "${slot.topId}".`);
          }
        }
        if (slot.bottomId !== null) {
          const g = garmentMap.get(slot.bottomId);
          if (!g || g.category !== 'bottom') {
            throw new Error(
              `Week ${week.weekStart} references missing or non-bottom garment "${slot.bottomId}".`
            );
          }
        }
      }
      if (slot.wearEventId && !eventIds.has(slot.wearEventId)) {
        throw new Error(`Week ${week.weekStart} references missing wear event "${slot.wearEventId}".`);
      }
    }
  }

  // Recalculate wear stats from validated wearEvents
  for (const ev of payload.wearEvents) {
    for (const gId of [ev.topId, ev.bottomId]) {
      const g = garmentMap.get(gId);
      if (!g) continue;
      g.wearCount += 1;
      if (g.lastWornAt === null || ev.wornAt > g.lastWornAt) {
        g.lastWornAt = ev.wornAt;
      }
    }
  }

  const garments = Array.from(garmentMap.values());

  // Validate/reconcile settings references
  const importedSettings = payload.settings ?? { ...DEFAULT_SETTINGS, onboardingComplete: true };
  if (importedSettings.selectedTopId) {
    const g = garmentMap.get(importedSettings.selectedTopId);
    if (!g || g.category !== 'top') {
      throw new Error(`Settings selectedTopId "${importedSettings.selectedTopId}" is invalid.`);
    }
  }
  if (importedSettings.selectedBottomId) {
    const g = garmentMap.get(importedSettings.selectedBottomId);
    if (!g || g.category !== 'bottom') {
      throw new Error(
        `Settings selectedBottomId "${importedSettings.selectedBottomId}" is invalid.`
      );
    }
  }

  const cleanSettings = {
    ...importedSettings,
    topLocked: importedSettings.selectedTopId ? importedSettings.topLocked : false,
    bottomLocked: importedSettings.selectedBottomId ? importedSettings.bottomLocked : false,
  };

  try {
    const db = getDb();
    await db.transaction('rw', db.garments, db.weeks, db.wearEvents, db.settings, async () => {
      await Promise.all([
        db.garments.clear(),
        db.weeks.clear(),
        db.wearEvents.clear(),
        db.settings.clear(),
      ]);
      if (garments.length > 0) await db.garments.bulkPut(garments);
      if (payload.weeks.length > 0) await db.weeks.bulkPut(payload.weeks);
      if (payload.wearEvents.length > 0) await db.wearEvents.bulkPut(payload.wearEvents);
      await db.settings.put(cleanSettings);
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('QuotaExceededError') || msg.toLowerCase().includes('quota')) {
      throw new StorageQuotaError();
    }
    throw err;
  }

  __notifyRepoChangedForBackup();

  return {
    garmentsCount: garments.length,
    weeksCount: payload.weeks.length,
    wearEventsCount: payload.wearEvents.length,
  };
}
