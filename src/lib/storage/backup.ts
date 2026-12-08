import { z } from 'zod';
import { getDb } from '@/lib/storage/db';
import {
  DEFAULT_SETTINGS,
  StorageQuotaError,
  __notifyRepoChangedForBackup,
} from '@/lib/storage/wardrobeRepo';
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

const SerializedGarmentSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(80),
  category: z.enum(['top', 'bottom']),
  imageBase64: z.string().min(1),
  imageMimeType: z.string().min(1).default('image/png'),
  width: z.number().int().positive().max(4096),
  height: z.number().int().positive().max(4096),
  cutoutStatus: z.enum(['transparent', 'original']),
  colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  colorName: z.string().min(1).max(40),
  undertone: z.enum(UNDERTONE_OPTIONS),
  fabric: z.enum(FABRIC_OPTIONS),
  fit: z.enum(FIT_OPTIONS),
  pattern: z.enum(PATTERN_OPTIONS),
  vibe: z.enum(VIBE_OPTIONS),
  notes: z.string().max(160),
  wearCount: z.number().int().nonnegative(),
  lastWornAt: z.number().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

const DayOutfitSchema = z.object({
  dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  day: z.enum(COLLEGE_DAYS),
  topId: z.string().nullable(),
  bottomId: z.string().nullable(),
  locked: z.boolean(),
  worn: z.boolean(),
  wearEventId: z.string().optional(),
});

const WeekPlanSchema = z.object({
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  days: z.array(DayOutfitSchema).length(6),
  updatedAt: z.number(),
});

const WearEventSchema = z.object({
  id: z.string().min(1),
  dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  wornAt: z.number(),
  topId: z.string().min(1),
  bottomId: z.string().min(1),
  topName: z.string().min(1),
  bottomName: z.string().min(1),
  weekStart: z.string().optional(),
});

const SettingsSchema = z.object({
  id: z.literal('local'),
  onboardingComplete: z.boolean(),
  allowVisionTagging: z.boolean(),
  selectedTopId: z.string().nullable(),
  selectedBottomId: z.string().nullable(),
  topLocked: z.boolean(),
  bottomLocked: z.boolean(),
});

export const WardrobeBackupSchema = z.object({
  app: z.literal('My Wardrobe'),
  schemaVersion: z.literal(1),
  exportedAt: z.number(),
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

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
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
      const { imageBlob, ...rest } = g;
      const imageBase64 = await blobToBase64(imageBlob);
      return {
        ...rest,
        imageBase64,
        imageMimeType: imageBlob.type || 'image/png',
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

  // Decode & verify all blobs before opening the destructive replacement transaction
  const garments: Garment[] = payload.garments.map((item) => {
    const { imageBase64, imageMimeType, ...rest } = item;
    let blob: Blob;
    try {
      blob = base64ToBlob(imageBase64, imageMimeType);
    } catch {
      throw new Error(`Invalid image data for garment "${item.name}".`);
    }
    if (blob.size === 0) {
      throw new Error(`Empty image data for garment "${item.name}".`);
    }
    return {
      ...rest,
      imageBlob: blob,
    };
  });

  // Reconcile dangling selection IDs on imported settings
  const garmentMap = new Map(garments.map((g) => [g.id, g]));
  const importedSettings = payload.settings ?? { ...DEFAULT_SETTINGS, onboardingComplete: true };
  const validTop = importedSettings.selectedTopId
    ? garmentMap.get(importedSettings.selectedTopId)
    : undefined;
  const validBottom = importedSettings.selectedBottomId
    ? garmentMap.get(importedSettings.selectedBottomId)
    : undefined;

  const cleanSettings = {
    ...importedSettings,
    selectedTopId: validTop?.category === 'top' ? validTop.id : null,
    topLocked: validTop?.category === 'top' ? importedSettings.topLocked : false,
    selectedBottomId: validBottom?.category === 'bottom' ? validBottom.id : null,
    bottomLocked: validBottom?.category === 'bottom' ? importedSettings.bottomLocked : false,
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
