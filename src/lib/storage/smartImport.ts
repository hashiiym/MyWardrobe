import { unzipSync, zipSync, type Zippable } from 'fflate';
import { z } from 'zod';
import { computeBlobSha256, prepareImportedGarmentImage } from '@/lib/image/pipeline';
import {
  WardrobeBackupSchema,
  inspectImageDimensions,
  type WardrobeBackupPayload,
} from '@/lib/storage/backup';
import { getDb } from '@/lib/storage/db';
import {
  DEFAULT_SETTINGS,
  StorageQuotaError,
  __notifyRepoChangedForBackup,
} from '@/lib/storage/wardrobeRepo';
import { getCollegeWeekDates, getMondayOfWeek, parseLocalDateKey } from '@/lib/dates';
import { detectImageSignature } from '@/lib/vision/schema';
import {
  FABRIC_OPTIONS,
  FIT_OPTIONS,
  PATTERN_OPTIONS,
  UNDERTONE_OPTIONS,
  VIBE_OPTIONS,
  type FabricType,
  type FitType,
  type Garment,
  type GarmentCategory,
  type PatternType,
  type StyleVibe,
  type Undertone,
  type WearEvent,
  type WeekPlan,
} from '@/types/wardrobe';

const MAX_ZIP_ARCHIVE_BYTES = 50 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 600;
const MAX_ZIP_UNCOMPRESSED_BYTES = 80 * 1024 * 1024;
const MAX_SINGLE_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_IMPORT_DIMENSION = 4096;
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,120}$/;

function createImportUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `imp-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function normalizeEnum<T extends string>(
  raw: unknown,
  allowed: readonly T[],
  fallback: T
): T {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().toLowerCase().replace(/[\s_]+/g, '-');
  if ((allowed as readonly string[]).includes(cleaned)) {
    return cleaned as T;
  }
  return fallback;
}

function normalizeCategory(raw: unknown): GarmentCategory | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === 'top' || cleaned === 'tops' || cleaned === 'shirt') return 'top';
  if (cleaned === 'bottom' || cleaned === 'bottoms' || cleaned === 'pants' || cleaned === 'trousers') {
    return 'bottom';
  }
  return null;
}

function normalizeHex(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toUpperCase();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean.toUpperCase()}`;
  return null;
}

function base64ToUint8Array(raw: string): Uint8Array {
  const cleaned = raw.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function slugifyFileName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'garment';
}

const FlexibleImportItemSchema = z.object({
  id: z.string().regex(SAFE_ID_REGEX).optional(),
  name: z.string().trim().min(1).max(80),
  category: z.string(),
  image: z.string().min(1).optional(),
  imagePath: z.string().min(1).optional(),
  imageBase64: z.string().min(1).optional(),
  imageDataUrl: z.string().min(1).optional(),
  imageMimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']).optional(),
  thumb: z.string().min(1).optional(),
  thumbPath: z.string().min(1).optional(),
  thumbBase64: z.string().min(1).optional(),
  cutoutStatus: z.string().optional(),
  colorHex: z.string().optional(),
  colorName: z.string().optional(),
  undertone: z.string().optional(),
  fabric: z.string().optional(),
  fit: z.string().optional(),
  pattern: z.string().optional(),
  vibe: z.string().optional(),
  notes: z.string().max(160).optional(),
  createdAt: z.number().nonnegative().optional(),
  updatedAt: z.number().nonnegative().optional(),
});

const FlexibleManifestSchema = z.object({
  app: z.string().optional(),
  schemaVersion: z.union([z.literal(1), z.literal(2)]).optional(),
  version: z.number().optional(),
  garments: z.array(FlexibleImportItemSchema).min(1),
});

export interface PreparedImportCandidate {
  garment: Garment;
  isDuplicate: boolean;
  duplicateReason?: 'id' | 'image_hash';
  generatedThumb: boolean;
}

export interface SmartImportPreview {
  format: 'backup-json' | 'ai-json' | 'zip-package';
  candidates: PreparedImportCandidate[];
  duplicateCount: number;
  skippedErrors: string[];
  weeks: WeekPlan[];
  wearEvents: WearEvent[];
  settings?: WardrobeBackupPayload['settings'];
}

export type SmartImportMode = 'append' | 'replace';

export interface SmartImportCommitResult {
  mode: SmartImportMode;
  addedCount: number;
  skippedDuplicates: number;
  thumbnailsGenerated: number;
  weeksCount: number;
  wearEventsCount: number;
}

function validateSafeZipPath(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, '/').trim();
  if (
    !normalized ||
    normalized.includes('\0') ||
    normalized.startsWith('/') ||
    /^[a-zA-Z]:/.test(normalized) ||
    normalized.split('/').some((seg) => seg === '..')
  ) {
    throw new Error(`Unsafe file path inside ZIP archive: "${rawPath}".`);
  }
  return normalized.replace(/^\.\//, '');
}

async function decodeAndPrepareCandidate(params: {
  rawItem: z.infer<typeof FlexibleImportItemSchema>;
  imageBytes: Uint8Array;
  thumbBytes?: Uint8Array | null;
  existingIds: Set<string>;
  existingHashes: Set<string>;
  batchIds: Set<string>;
  batchHashes: Set<string>;
}): Promise<PreparedImportCandidate> {
  if (params.imageBytes.byteLength === 0 || params.imageBytes.byteLength > MAX_SINGLE_IMAGE_BYTES) {
    throw new Error(`Image size out of bounds for "${params.rawItem.name}".`);
  }

  const mime = detectImageSignature(params.imageBytes);
  if (!mime) {
    throw new Error(`Unsupported or corrupted image signature for "${params.rawItem.name}".`);
  }

  const headerDims = inspectImageDimensions(params.imageBytes, mime);
  if (
    !headerDims ||
    headerDims.width <= 0 ||
    headerDims.height <= 0 ||
    headerDims.width > MAX_IMPORT_DIMENSION ||
    headerDims.height > MAX_IMPORT_DIMENSION
  ) {
    throw new Error(`Invalid image dimensions for "${params.rawItem.name}".`);
  }

  const category = normalizeCategory(params.rawItem.category);
  if (!category) {
    throw new Error(`Invalid category "${params.rawItem.category}" on "${params.rawItem.name}".`);
  }

  const masterInputBlob = new Blob([params.imageBytes.buffer as ArrayBuffer], { type: mime });
  let thumbInputBlob: Blob | null = null;
  if (params.thumbBytes && params.thumbBytes.byteLength > 0) {
    const thumbMime = detectImageSignature(params.thumbBytes);
    if (thumbMime) {
      thumbInputBlob = new Blob([params.thumbBytes.buffer as ArrayBuffer], { type: thumbMime });
    }
  }

  let preparedImageBlob: Blob = masterInputBlob;
  let preparedThumbBlob: Blob | undefined = thumbInputBlob ?? undefined;
  let finalW = headerDims.width;
  let finalH = headerDims.height;
  let detectedCutout: 'transparent' | 'original' =
    params.rawItem.cutoutStatus === 'original' ? 'original' : 'transparent';
  let extractedHex = '#888888';
  let extractedColorName = 'Neutral';
  let extractedUndertone: Undertone = 'unknown';
  let imageHash = '';

  const hasBrowserCanvas = typeof document !== 'undefined';
  if (hasBrowserCanvas) {
    const processed = await prepareImportedGarmentImage(masterInputBlob, thumbInputBlob);
    preparedImageBlob = processed.imageBlob;
    preparedThumbBlob = processed.thumbBlob;
    finalW = processed.width;
    finalH = processed.height;
    detectedCutout =
      params.rawItem.cutoutStatus === 'original' || params.rawItem.cutoutStatus === 'transparent'
        ? (params.rawItem.cutoutStatus as 'transparent' | 'original')
        : processed.cutoutStatus;
    extractedHex = processed.colorHex;
    extractedColorName = processed.colorName;
    extractedUndertone = processed.undertone;
    imageHash = processed.imageHash;
  } else {
    imageHash = await computeBlobSha256(masterInputBlob);
  }

  const suppliedHex = normalizeHex(params.rawItem.colorHex);
  const suppliedColorName = params.rawItem.colorName?.trim().slice(0, 40);
  const now = Date.now();
  const id = params.rawItem.id ?? createImportUuid();

  const garment: Garment = {
    id,
    name: params.rawItem.name.trim().slice(0, 80) || 'Imported Garment',
    category,
    imageBlob: preparedImageBlob,
    ...(preparedThumbBlob ? { thumbBlob: preparedThumbBlob } : {}),
    width: finalW,
    height: finalH,
    cutoutStatus: detectedCutout,
    colorHex: suppliedHex ?? extractedHex,
    colorName: suppliedColorName || extractedColorName,
    undertone: normalizeEnum<Undertone>(
      params.rawItem.undertone,
      UNDERTONE_OPTIONS,
      extractedUndertone
    ),
    fabric: normalizeEnum<FabricType>(params.rawItem.fabric, FABRIC_OPTIONS, 'unknown'),
    fit: normalizeEnum<FitType>(params.rawItem.fit, FIT_OPTIONS, 'unknown'),
    pattern: normalizeEnum<PatternType>(params.rawItem.pattern, PATTERN_OPTIONS, 'unknown'),
    vibe: normalizeEnum<StyleVibe>(params.rawItem.vibe, VIBE_OPTIONS, 'unknown'),
    notes: (params.rawItem.notes ?? '').trim().slice(0, 160),
    wearCount: 0,
    lastWornAt: null,
    createdAt: params.rawItem.createdAt ?? now,
    updatedAt: params.rawItem.updatedAt ?? now,
    imageHash,
    syncStatus: 'pending',
  };

  let duplicateReason: 'id' | 'image_hash' | undefined;
  if (params.rawItem.id && (params.existingIds.has(id) || params.batchIds.has(id))) {
    duplicateReason = 'id';
  } else if (params.existingHashes.has(imageHash) || params.batchHashes.has(imageHash)) {
    duplicateReason = 'image_hash';
  }

  params.batchIds.add(id);
  params.batchHashes.add(imageHash);

  return {
    garment,
    isDuplicate: Boolean(duplicateReason),
    duplicateReason,
    generatedThumb: !thumbInputBlob && Boolean(preparedThumbBlob),
  };
}

async function getExistingDedupeSets(): Promise<{
  existingIds: Set<string>;
  existingHashes: Set<string>;
}> {
  const existingIds = new Set<string>();
  const existingHashes = new Set<string>();
  try {
    const db = getDb();
    const existing = await db.garments.toArray();
    for (const g of existing) {
      existingIds.add(g.id);
      if (g.imageHash) {
        existingHashes.add(g.imageHash);
      } else if (g.imageBlob && g.imageBlob.size > 0) {
        existingHashes.add(await computeBlobSha256(g.imageBlob));
      }
    }
  } catch {
    // Allow inspection in pure unit contexts if needed
  }
  return { existingIds, existingHashes };
}

export async function inspectSmartImportFile(file: File): Promise<SmartImportPreview> {
  if (!file || file.size === 0) {
    throw new Error('Selected import file is empty.');
  }
  if (file.size > MAX_ZIP_ARCHIVE_BYTES) {
    throw new Error('Import file exceeds the 50 MB limit.');
  }

  const lowerName = file.name.toLowerCase();
  const isZip =
    lowerName.endsWith('.zip') ||
    file.type === 'application/zip' ||
    file.type === 'application/x-zip-compressed';

  if (isZip) {
    return inspectZipImportBytes(new Uint8Array(await file.arrayBuffer()));
  }
  return inspectJsonImportText(await file.text());
}

export async function inspectJsonImportText(rawJson: string): Promise<SmartImportPreview> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Import file is not valid JSON.');
  }

  const { existingIds, existingHashes } = await getExistingDedupeSets();
  const batchIds = new Set<string>();
  const batchHashes = new Set<string>();

  // 1. Check Full My Wardrobe Backup format first
  const fullBackup = WardrobeBackupSchema.safeParse(parsed);
  if (fullBackup.success) {
    const payload = fullBackup.data;
    const candidates: PreparedImportCandidate[] = [];
    for (const item of payload.garments) {
      const imageBytes = base64ToUint8Array(item.imageBase64);
      const mime = detectImageSignature(imageBytes);
      if (!mime || mime !== item.imageMimeType) {
        throw new Error(`Invalid or mismatched image signature for "${item.name}".`);
      }
      const candidate = await decodeAndPrepareCandidate({
        rawItem: {
          ...item,
          imageBase64: undefined,
        },
        imageBytes,
        existingIds,
        existingHashes,
        batchIds,
        batchHashes,
      });
      candidates.push(candidate);
    }

    // Validate week/wear alignment strictly for full backup imports
    const validIds = new Set(candidates.map((c) => c.garment.id));
    for (const week of payload.weeks) {
      const monday = getMondayOfWeek(parseLocalDateKey(week.weekStart));
      if (monday !== week.weekStart) {
        throw new Error(`Week start "${week.weekStart}" is not a Monday.`);
      }
      const expectedDays = getCollegeWeekDates(week.weekStart);
      for (let i = 0; i < 6; i += 1) {
        const slot = week.days[i]!;
        if (slot.dateKey !== expectedDays[i]!.dateKey) {
          throw new Error(`Misaligned day slot "${slot.dateKey}" in week ${week.weekStart}.`);
        }
        if (!slot.worn) {
          if (slot.topId && !validIds.has(slot.topId)) {
            throw new Error(`Week references missing top "${slot.topId}".`);
          }
          if (slot.bottomId && !validIds.has(slot.bottomId)) {
            throw new Error(`Week references missing bottom "${slot.bottomId}".`);
          }
        }
      }
    }

    return {
      format: 'backup-json',
      candidates,
      duplicateCount: candidates.filter((c) => c.isDuplicate).length,
      skippedErrors: [],
      weeks: payload.weeks,
      wearEvents: payload.wearEvents,
      settings: payload.settings,
    };
  }

  // 2. Flexible / ChatGPT JSON array or { garments: [...] } format
  const normalizedObj = Array.isArray(parsed) ? { garments: parsed } : parsed;
  const flex = FlexibleManifestSchema.safeParse(normalizedObj);
  if (!flex.success) {
    throw new Error(
      'JSON structure does not match My Wardrobe backup or IMPORT_FORMAT.md schema.'
    );
  }

  const candidates: PreparedImportCandidate[] = [];
  const skippedErrors: string[] = [];

  for (const item of flex.data.garments) {
    const b64Source = item.imageBase64 ?? item.imageDataUrl ?? item.image;
    if (!b64Source || (!b64Source.startsWith('data:image/') && !/^[A-Za-z0-9+/=\r\n]+$/.test(b64Source.trim()))) {
      skippedErrors.push(
        `"${item.name}" is missing inline base64 image data (use ZIP package for file path images).`
      );
      continue;
    }

    try {
      const imageBytes = base64ToUint8Array(b64Source);
      const thumbBytes = item.thumbBase64 ? base64ToUint8Array(item.thumbBase64) : null;
      const candidate = await decodeAndPrepareCandidate({
        rawItem: item,
        imageBytes,
        thumbBytes,
        existingIds,
        existingHashes,
        batchIds,
        batchHashes,
      });
      candidates.push(candidate);
    } catch (err) {
      skippedErrors.push(err instanceof Error ? err.message : `Invalid entry "${item.name}".`);
    }
  }

  if (candidates.length === 0) {
    throw new Error(skippedErrors[0] || 'No valid garments found in JSON import.');
  }

  return {
    format: 'ai-json',
    candidates,
    duplicateCount: candidates.filter((c) => c.isDuplicate).length,
    skippedErrors,
    weeks: [],
    wearEvents: [],
  };
}

export async function inspectZipImportBytes(zipBytes: Uint8Array): Promise<SmartImportPreview> {
  if (zipBytes.byteLength === 0 || zipBytes.byteLength > MAX_ZIP_ARCHIVE_BYTES) {
    throw new Error('ZIP archive is empty or exceeds 50 MB.');
  }

  let entryCount = 0;
  let totalUncompressed = 0;
  const unzipped = unzipSync(zipBytes, {
    filter: (info) => {
      entryCount += 1;
      totalUncompressed += info.originalSize;
      if (entryCount > MAX_ZIP_ENTRIES) {
        throw new Error('ZIP archive contains too many files.');
      }
      if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
        throw new Error('ZIP archive uncompressed size exceeds safety limit (80 MB).');
      }
      return true;
    },
  });

  const fileMap = new Map<string, Uint8Array>();
  for (const [rawPath, bytes] of Object.entries(unzipped)) {
    const clean = validateSafeZipPath(rawPath);
    if (
      clean.startsWith('__MACOSX/') ||
      clean.endsWith('/') ||
      clean.endsWith('/.DS_Store') ||
      clean === '.DS_Store' ||
      clean.endsWith('/Thumbs.db')
    ) {
      continue;
    }
    fileMap.set(clean, bytes);
  }

  const manifestNames = ['manifest.json', 'wardrobe.json', 'garments.json'];
  let manifestPath: string | null = null;
  let basePrefix = '';

  for (const name of manifestNames) {
    if (fileMap.has(name)) {
      manifestPath = name;
      basePrefix = '';
      break;
    }
  }

  if (!manifestPath) {
    for (const key of fileMap.keys()) {
      const parts = key.split('/');
      if (parts.length === 2 && manifestNames.includes(parts[1]!)) {
        manifestPath = key;
        basePrefix = `${parts[0]}/`;
        break;
      }
    }
  }

  if (!manifestPath) {
    throw new Error(
      'ZIP archive is missing manifest.json (see IMPORT_FORMAT.md for the required structure).'
    );
  }

  const manifestBytes = fileMap.get(manifestPath)!;
  let parsedManifest: unknown;
  try {
    parsedManifest = JSON.parse(new TextDecoder().decode(manifestBytes));
  } catch {
    throw new Error('manifest.json inside ZIP archive is not valid JSON.');
  }

  const flex = FlexibleManifestSchema.safeParse(
    Array.isArray(parsedManifest) ? { garments: parsedManifest } : parsedManifest
  );
  if (!flex.success) {
    throw new Error('manifest.json does not match the My Wardrobe import schema.');
  }

  const resolveArchiveBytes = (relPath: string): Uint8Array | null => {
    const cleanRel = validateSafeZipPath(relPath);
    return fileMap.get(`${basePrefix}${cleanRel}`) ?? fileMap.get(cleanRel) ?? null;
  };

  const { existingIds, existingHashes } = await getExistingDedupeSets();
  const batchIds = new Set<string>();
  const batchHashes = new Set<string>();
  const candidates: PreparedImportCandidate[] = [];
  const skippedErrors: string[] = [];

  for (const item of flex.data.garments) {
    const imgRef = item.image ?? item.imagePath;
    let imageBytes: Uint8Array | null = null;
    if (imgRef) {
      if (imgRef.startsWith('data:image/')) {
        imageBytes = base64ToUint8Array(imgRef);
      } else {
        imageBytes = resolveArchiveBytes(imgRef);
      }
    } else if (item.imageBase64 || item.imageDataUrl) {
      imageBytes = base64ToUint8Array((item.imageBase64 ?? item.imageDataUrl)!);
    }

    if (!imageBytes) {
      skippedErrors.push(
        `Missing image file "${imgRef ?? '(none)'}" referenced by garment "${item.name}".`
      );
      continue;
    }

    let thumbBytes: Uint8Array | null = null;
    const thumbRef = item.thumb ?? item.thumbPath;
    if (thumbRef) {
      thumbBytes = thumbRef.startsWith('data:image/')
        ? base64ToUint8Array(thumbRef)
        : resolveArchiveBytes(thumbRef);
    } else if (item.thumbBase64) {
      thumbBytes = base64ToUint8Array(item.thumbBase64);
    }

    try {
      const candidate = await decodeAndPrepareCandidate({
        rawItem: item,
        imageBytes,
        thumbBytes,
        existingIds,
        existingHashes,
        batchIds,
        batchHashes,
      });
      candidates.push(candidate);
    } catch (err) {
      skippedErrors.push(err instanceof Error ? err.message : `Invalid garment "${item.name}".`);
    }
  }

  if (candidates.length === 0) {
    throw new Error(skippedErrors[0] || 'ZIP package contained no valid garments.');
  }

  const backupFull = WardrobeBackupSchema.safeParse(parsedManifest);

  return {
    format: 'zip-package',
    candidates,
    duplicateCount: candidates.filter((c) => c.isDuplicate).length,
    skippedErrors,
    weeks: backupFull.success ? backupFull.data.weeks : [],
    wearEvents: backupFull.success ? backupFull.data.wearEvents : [],
    settings: backupFull.success ? backupFull.data.settings : undefined,
  };
}

export async function commitSmartImport(
  preview: SmartImportPreview,
  mode: SmartImportMode
): Promise<SmartImportCommitResult> {
  const db = getDb();

  if (mode === 'append') {
    const existingIds = new Set((await db.garments.toArray()).map((g) => g.id));
    const nonDuplicates = preview.candidates.filter((c) => !c.isDuplicate);

    const toInsert = nonDuplicates.map((c) => {
      const safeId = existingIds.has(c.garment.id) ? createImportUuid() : c.garment.id;
      existingIds.add(safeId);
      return {
        ...c.garment,
        id: safeId,
        syncStatus: 'pending' as const,
      };
    });

    try {
      await db.transaction('rw', db.garments, db.settings, db.tombstones, async () => {
        if (toInsert.length > 0) {
          await db.garments.bulkPut(toInsert);
          for (const g of toInsert) {
            await db.tombstones.delete(g.id).catch(() => {});
          }

          const settings = (await db.settings.get('local')) ?? { ...DEFAULT_SETTINGS };
          let settingsChanged = false;
          if (!settings.selectedTopId) {
            const firstTop = toInsert.find((g) => g.category === 'top');
            if (firstTop) {
              settings.selectedTopId = firstTop.id;
              settingsChanged = true;
            }
          }
          if (!settings.selectedBottomId) {
            const firstBottom = toInsert.find((g) => g.category === 'bottom');
            if (firstBottom) {
              settings.selectedBottomId = firstBottom.id;
              settingsChanged = true;
            }
          }
          if (settingsChanged) {
            settings.updatedAt = Date.now();
            await db.settings.put(settings);
          }
        }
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
      mode: 'append',
      addedCount: toInsert.length,
      skippedDuplicates: preview.duplicateCount,
      thumbnailsGenerated: nonDuplicates.filter((c) => c.generatedThumb).length,
      weeksCount: 0,
      wearEventsCount: 0,
    };
  }

  // Replace entire wardrobe (deduplicate only within incoming batch)
  const batchSeenHashes = new Set<string>();
  const batchSeenIds = new Set<string>();
  const finalGarments: Garment[] = [];
  let batchDupes = 0;

  for (const c of preview.candidates) {
    const hash = c.garment.imageHash ?? '';
    if (batchSeenIds.has(c.garment.id) || (hash && batchSeenHashes.has(hash))) {
      batchDupes += 1;
      continue;
    }
    batchSeenIds.add(c.garment.id);
    if (hash) batchSeenHashes.add(hash);
    finalGarments.push({ ...c.garment, syncStatus: 'pending' });
  }

  // Recalculate wear stats if full backup wearEvents exist
  const garmentMap = new Map(finalGarments.map((g) => [g.id, g]));
  for (const ev of preview.wearEvents) {
    for (const gid of [ev.topId, ev.bottomId]) {
      const g = garmentMap.get(gid);
      if (!g) continue;
      g.wearCount += 1;
      if (g.lastWornAt === null || ev.wornAt > g.lastWornAt) {
        g.lastWornAt = ev.wornAt;
      }
    }
  }

  const nextSettings = preview.settings ?? {
    ...DEFAULT_SETTINGS,
    onboardingComplete: true,
    selectedTopId: finalGarments.find((g) => g.category === 'top')?.id ?? null,
    selectedBottomId: finalGarments.find((g) => g.category === 'bottom')?.id ?? null,
    updatedAt: Date.now(),
  };

  try {
    const previousGarments = await db.garments.toArray();
    const previousEvents = await db.wearEvents.toArray();
    const now = Date.now();
    await db.transaction(
      'rw',
      [db.garments, db.weeks, db.wearEvents, db.settings, db.tombstones],
      async () => {
        // Record tombstones for previously cloud-synced items that are no longer in replacement set
        for (const oldG of previousGarments) {
          if (!garmentMap.has(oldG.id) && oldG.driveFileId) {
            const driveFileIds = [oldG.driveFileId, oldG.thumbDriveFileId].filter(
              (f): f is string => Boolean(f)
            );
            await db.tombstones.put({
              id: oldG.id,
              entityType: 'garment',
              deletedAt: now,
              ...(driveFileIds.length > 0 ? { driveFileIds } : {}),
            });
          }
        }
        const incomingEventIds = new Set(preview.wearEvents.map((e) => e.id));
        for (const oldE of previousEvents) {
          if (!incomingEventIds.has(oldE.id)) {
            await db.tombstones.put({
              id: oldE.id,
              entityType: 'wearEvent',
              deletedAt: now,
            });
          }
        }

        await Promise.all([
          db.garments.clear(),
          db.weeks.clear(),
          db.wearEvents.clear(),
          db.settings.clear(),
        ]);
        if (finalGarments.length > 0) await db.garments.bulkPut(finalGarments);
        if (preview.weeks.length > 0) await db.weeks.bulkPut(preview.weeks);
        if (preview.wearEvents.length > 0) await db.wearEvents.bulkPut(preview.wearEvents);
        await db.settings.put(nextSettings);
      }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('QuotaExceededError') || msg.toLowerCase().includes('quota')) {
      throw new StorageQuotaError();
    }
    throw err;
  }

  __notifyRepoChangedForBackup();

  return {
    mode: 'replace',
    addedCount: finalGarments.length,
    skippedDuplicates: batchDupes,
    thumbnailsGenerated: preview.candidates.filter((c) => c.generatedThumb).length,
    weeksCount: preview.weeks.length,
    wearEventsCount: preview.wearEvents.length,
  };
}

/**
 * Exports entire wardrobe + weekly plans + wear history into a compact ZIP archive
 * (`manifest.json` + binary `images/*.webp` + `thumbs/*.webp`).
 */
export async function exportWardrobeZipBlob(): Promise<{
  blob: Blob;
  garmentsCount: number;
}> {
  const db = getDb();
  const [garments, weeks, wearEvents, settings] = await Promise.all([
    db.garments.toArray(),
    db.weeks.toArray(),
    db.wearEvents.toArray(),
    db.settings.get('local'),
  ]);

  const files: Zippable = {};
  const manifestGarments = [];

  for (const g of garments) {
    const slug = slugifyFileName(g.name);
    const ext =
      g.imageBlob.type === 'image/png'
        ? 'png'
        : g.imageBlob.type === 'image/jpeg'
          ? 'jpg'
          : 'webp';
    const imageRel = `images/${g.id}-${slug}.${ext}`;
    files[imageRel] = new Uint8Array(await g.imageBlob.arrayBuffer());

    let thumbRel: string | undefined;
    if (g.thumbBlob && g.thumbBlob.size > 0) {
      const thumbExt =
        g.thumbBlob.type === 'image/png'
          ? 'png'
          : g.thumbBlob.type === 'image/jpeg'
            ? 'jpg'
            : 'webp';
      thumbRel = `thumbs/${g.id}-${slug}.${thumbExt}`;
      files[thumbRel] = new Uint8Array(await g.thumbBlob.arrayBuffer());
    }

    manifestGarments.push({
      id: g.id,
      name: g.name,
      category: g.category,
      image: imageRel,
      ...(thumbRel ? { thumb: thumbRel } : {}),
      width: g.width,
      height: g.height,
      cutoutStatus: g.cutoutStatus,
      colorHex: g.colorHex,
      colorName: g.colorName,
      undertone: g.undertone,
      fabric: g.fabric,
      fit: g.fit,
      pattern: g.pattern,
      vibe: g.vibe,
      notes: g.notes,
      createdAt: g.createdAt,
      updatedAt: g.updatedAt,
    });
  }

  const manifest = {
    app: 'My Wardrobe',
    schemaVersion: 2,
    exportedAt: Date.now(),
    garments: manifestGarments,
    weeks,
    wearEvents,
    settings: settings ?? { ...DEFAULT_SETTINGS },
  };

  files['manifest.json'] = new TextEncoder().encode(JSON.stringify(manifest, null, 2));

  // Level 0 Store for already compressed WebP/PNG/JPEG, Deflate for JSON
  const zipped = zipSync(files, { level: 0 });
  return {
    blob: new Blob([zipped.buffer as ArrayBuffer], { type: 'application/zip' }),
    garmentsCount: garments.length,
  };
}
