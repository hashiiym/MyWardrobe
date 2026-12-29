import { getDb } from '@/lib/storage/db';
import { formatLocalDateKey, getCollegeWeekDates, getMondayOfWeek, parseLocalDateKey } from '@/lib/dates';
import type {
  AppSettings,
  DayOutfit,
  FabricType,
  FitType,
  Garment,
  GarmentCategory,
  PatternType,
  StyleVibe,
  SyncMetaRecord,
  TombstoneRecord,
  Undertone,
  WearEvent,
  WeekPlan,
} from '@/types/wardrobe';

export class StorageQuotaError extends Error {
  constructor(
    message = 'Browser storage is full. In Settings, clear the AI model cache or optimize wardrobe images without losing your clothes.'
  ) {
    super(message);
    this.name = 'StorageQuotaError';
  }
}

export class StorageUnavailableError extends Error {
  constructor(message = 'Local browser storage (IndexedDB) is unavailable.') {
    super(message);
    this.name = 'StorageUnavailableError';
  }
}

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'local',
  onboardingComplete: false,
  allowVisionTagging: false,
  selectedTopId: null,
  selectedBottomId: null,
  topLocked: false,
  bottomLocked: false,
};

export interface SaveGarmentInput {
  id?: string;
  name: string;
  category: GarmentCategory;
  imageBlob: Blob;
  thumbBlob?: Blob;
  width: number;
  height: number;
  cutoutStatus: 'transparent' | 'original';
  colorHex: string;
  colorName: string;
  undertone: Undertone;
  fabric: FabricType;
  fit: FitType;
  pattern: PatternType;
  vibe: StyleVibe;
  notes: string;
  imageHash?: string;
  driveFileId?: string;
  thumbDriveFileId?: string;
  syncStatus?: 'local' | 'synced' | 'pending';
  wearCount?: number;
  lastWornAt?: number | null;
  createdAt?: number;
  updatedAt?: number;
}

export type UpdateGarmentPatch = Partial<Omit<Garment, 'id' | 'createdAt' | 'wearCount' | 'lastWornAt'>>;

export type MarkWornResult =
  | { status: 'recorded'; event: WearEvent }
  | { status: 'already_recorded'; event: WearEvent }
  | { status: 'conflict'; existing: WearEvent };

export type RepoChangeScope = 'garments' | 'settings' | 'weeks' | 'wearEvents' | 'all';
type RepoListener = (scopes: ReadonlySet<RepoChangeScope>) => void;
const listeners = new Set<RepoListener>();

export function subscribeRepoChanges(listener: RepoListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyRepoChanged(
  scope: RepoChangeScope | RepoChangeScope[] = 'all'
): void {
  const scopes = new Set(Array.isArray(scope) ? scope : [scope]);
  for (const listener of listeners) {
    listener(scopes);
  }
}

function wrapStorageError(err: unknown): never {
  if (err instanceof StorageQuotaError || err instanceof StorageUnavailableError) {
    throw err;
  }
  const msg = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  if (
    name === 'QuotaExceededError' ||
    msg.includes('QuotaExceededError') ||
    msg.toLowerCase().includes('quota')
  ) {
    throw new StorageQuotaError();
  }
  if (msg.includes('IndexedDB is unavailable')) {
    throw new StorageUnavailableError();
  }
  throw err instanceof Error ? err : new Error(msg);
}

function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `g-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

async function rebuildWearStatsInTx(): Promise<void> {
  const db = getDb();
  const [garments, events] = await Promise.all([
    db.garments.toArray(),
    db.wearEvents.toArray(),
  ]);

  const counts = new Map<string, { count: number; lastWornAt: number | null }>();
  for (const g of garments) {
    counts.set(g.id, { count: 0, lastWornAt: null });
  }

  for (const ev of events) {
    for (const gId of [ev.topId, ev.bottomId]) {
      const entry = counts.get(gId);
      if (!entry) continue;
      entry.count += 1;
      if (entry.lastWornAt === null || ev.wornAt > entry.lastWornAt) {
        entry.lastWornAt = ev.wornAt;
      }
    }
  }

  for (const g of garments) {
    const next = counts.get(g.id) ?? { count: 0, lastWornAt: null };
    if (g.wearCount !== next.count || g.lastWornAt !== next.lastWornAt) {
      await db.garments.update(g.id, {
        wearCount: next.count,
        lastWornAt: next.lastWornAt,
      });
    }
  }
}

export async function getAllGarments(): Promise<Garment[]> {
  try {
    const db = getDb();
    return await db.garments.orderBy('createdAt').reverse().toArray();
  } catch (err) {
    wrapStorageError(err);
  }
}

export async function getGarment(id: string): Promise<Garment | undefined> {
  try {
    const db = getDb();
    return await db.garments.get(id);
  } catch (err) {
    wrapStorageError(err);
  }
}

export async function saveGarment(input: SaveGarmentInput): Promise<Garment> {
  try {
    const db = getDb();
    const now = Date.now();
    const createdAt = input.createdAt ?? now;
    const updatedAt = input.updatedAt ?? now;
    const garment: Garment = {
      id: input.id ?? createUuid(),
      name: input.name.trim().slice(0, 80) || 'Untitled Garment',
      category: input.category,
      imageBlob: input.imageBlob,
      ...(input.thumbBlob ? { thumbBlob: input.thumbBlob } : {}),
      width: input.width,
      height: input.height,
      cutoutStatus: input.cutoutStatus,
      colorHex: input.colorHex,
      colorName: input.colorName.trim().slice(0, 40) || 'Neutral',
      undertone: input.undertone,
      fabric: input.fabric,
      fit: input.fit,
      pattern: input.pattern,
      vibe: input.vibe,
      notes: input.notes.trim().slice(0, 160),
      wearCount: input.wearCount ?? 0,
      lastWornAt: input.lastWornAt ?? null,
      createdAt,
      updatedAt,
      ...(input.imageHash ? { imageHash: input.imageHash } : {}),
      ...(input.driveFileId ? { driveFileId: input.driveFileId } : {}),
      ...(input.thumbDriveFileId ? { thumbDriveFileId: input.thumbDriveFileId } : {}),
      syncStatus: input.syncStatus ?? 'pending',
    };

    let settingsTouched = false;
    await db.transaction('rw', db.garments, db.settings, db.tombstones, async () => {
      await db.garments.put(garment);
      await db.tombstones.delete(garment.id).catch(() => {});
      const settings = (await db.settings.get('local')) ?? { ...DEFAULT_SETTINGS };
      if (garment.category === 'top' && !settings.selectedTopId) {
        settings.selectedTopId = garment.id;
        settings.updatedAt = now;
        settingsTouched = true;
        await db.settings.put(settings);
      } else if (garment.category === 'bottom' && !settings.selectedBottomId) {
        settings.selectedBottomId = garment.id;
        settings.updatedAt = now;
        settingsTouched = true;
        await db.settings.put(settings);
      }
    });

    notifyRepoChanged(settingsTouched ? ['garments', 'settings'] : ['garments']);
    return garment;
  } catch (err) {
    wrapStorageError(err);
  }
}

export async function updateGarment(id: string, patch: UpdateGarmentPatch): Promise<Garment | null> {
  try {
    const db = getDb();
    let updated: Garment | null = null;

    let categoryWasChanged = false;
    await db.transaction('rw', db.garments, db.weeks, db.settings, async () => {
      const existing = await db.garments.get(id);
      if (!existing) return;

      const categoryChanged =
        patch.category !== undefined && patch.category !== existing.category;
      categoryWasChanged = categoryChanged;

      updated = {
        ...existing,
        ...patch,
        name: (patch.name ?? existing.name).trim().slice(0, 80) || existing.name,
        notes: (patch.notes ?? existing.notes).trim().slice(0, 160),
        updatedAt: Date.now(),
      };

      await db.garments.put(updated);

      if (categoryChanged) {
        // Reconcile Studio selection & locks
        const settings = await db.settings.get('local');
        if (settings) {
          let changed = false;
          if (existing.category === 'top' && settings.selectedTopId === id) {
            settings.selectedTopId = null;
            settings.topLocked = false;
            changed = true;
          }
          if (existing.category === 'bottom' && settings.selectedBottomId === id) {
            settings.selectedBottomId = null;
            settings.bottomLocked = false;
            changed = true;
          }
          if (changed) {
            await db.settings.put(settings);
          }
        }

        // Reconcile non-worn week plan slots referencing old category role
        const allWeeks = await db.weeks.toArray();
        for (const week of allWeeks) {
          let weekDirty = false;
          const nextDays = week.days.map((day) => {
            if (day.worn) return day;
            if (existing.category === 'top' && day.topId === id) {
              weekDirty = true;
              return { ...day, topId: null, locked: false };
            }
            if (existing.category === 'bottom' && day.bottomId === id) {
              weekDirty = true;
              return { ...day, bottomId: null, locked: false };
            }
            return day;
          });
          if (weekDirty) {
            await db.weeks.put({ ...week, days: nextDays, updatedAt: Date.now() });
          }
        }
      }
    });

    if (updated) {
      notifyRepoChanged(
        categoryWasChanged ? ['garments', 'settings', 'weeks'] : ['garments']
      );
    }
    return updated;
  } catch (err) {
    wrapStorageError(err);
  }
}

export async function deleteGarment(id: string): Promise<void> {
  try {
    const db = getDb();

    await db.transaction('rw', db.garments, db.weeks, db.settings, db.tombstones, async () => {
      const existing = await db.garments.get(id);
      if (!existing) return;

      await db.garments.delete(id);
      const driveFileIds = [existing.driveFileId, existing.thumbDriveFileId].filter(
        (fid): fid is string => Boolean(fid)
      );
      await db.tombstones.put({
        id,
        entityType: 'garment',
        deletedAt: Date.now(),
        ...(driveFileIds.length > 0 ? { driveFileIds } : {}),
      });

      // Reconcile settings & locks
      const settings = await db.settings.get('local');
      if (settings) {
        let changed = false;
        if (settings.selectedTopId === id) {
          settings.selectedTopId = null;
          settings.topLocked = false;
          changed = true;
        }
        if (settings.selectedBottomId === id) {
          settings.selectedBottomId = null;
          settings.bottomLocked = false;
          changed = true;
        }
        if (changed) {
          settings.updatedAt = Date.now();
          await db.settings.put(settings);
        }
      }

      // Reconcile non-worn week plan references; preserve historical WearEvents with snapshots intact
      const allWeeks = await db.weeks.toArray();
      for (const week of allWeeks) {
        let weekDirty = false;
        const nextDays = week.days.map((day) => {
          if (day.worn) return day;
          if (day.topId === id || day.bottomId === id) {
            weekDirty = true;
            return {
              ...day,
              topId: day.topId === id ? null : day.topId,
              bottomId: day.bottomId === id ? null : day.bottomId,
              locked: false,
            };
          }
          return day;
        });
        if (weekDirty) {
          await db.weeks.put({ ...week, days: nextDays, updatedAt: Date.now() });
        }
      }
    });

    notifyRepoChanged(['garments', 'settings', 'weeks']);
  } catch (err) {
    wrapStorageError(err);
  }
}

export function buildEmptyWeekPlan(weekStart: string): WeekPlan {
  const dates = getCollegeWeekDates(weekStart);
  return {
    weekStart,
    days: dates.map((d) => ({
      dateKey: d.dateKey,
      day: d.day,
      topId: null,
      bottomId: null,
      locked: false,
      worn: false,
    })),
    updatedAt: 0,
  };
}

export async function getWeekPlan(weekStart: string): Promise<WeekPlan> {
  try {
    const db = getDb();
    const existing = await db.weeks.get(weekStart);
    if (existing) return existing;
    return buildEmptyWeekPlan(weekStart);
  } catch (err) {
    wrapStorageError(err);
  }
}

export async function saveWeekPlan(plan: WeekPlan): Promise<WeekPlan> {
  try {
    const db = getDb();
    let savedPlan = plan;

    await db.transaction('rw', db.weeks, db.garments, async () => {
      const allGarments = await db.garments.toArray();
      const garmentById = new Map(allGarments.map((g) => [g.id, g]));

      const validatedDays: DayOutfit[] = plan.days.map((day) => {
        if (day.worn) return day;
        const top = day.topId ? garmentById.get(day.topId) : undefined;
        const bottom = day.bottomId ? garmentById.get(day.bottomId) : undefined;
        const validTopId = top && top.category === 'top' ? top.id : null;
        const validBottomId = bottom && bottom.category === 'bottom' ? bottom.id : null;

        return {
          ...day,
          topId: validTopId,
          bottomId: validBottomId,
          locked: Boolean(validTopId && validBottomId && day.locked),
        };
      });

      savedPlan = {
        ...plan,
        days: validatedDays,
        updatedAt: Date.now(),
      };
      await db.weeks.put(savedPlan);
    });

    notifyRepoChanged(['weeks']);
    return savedPlan;
  } catch (err) {
    wrapStorageError(err);
  }
}

export async function getWearEvents(): Promise<WearEvent[]> {
  try {
    const db = getDb();
    return await db.wearEvents.orderBy('wornAt').reverse().toArray();
  } catch (err) {
    wrapStorageError(err);
  }
}

export async function markWorn(params: {
  dateKey: string;
  topId: string;
  bottomId: string;
  weekStart?: string;
  replace?: boolean;
}): Promise<MarkWornResult> {
  const { dateKey, topId, bottomId, replace = false } = params;
  const todayKey = formatLocalDateKey(new Date());
  if (dateKey > todayKey) {
    throw new Error('Future dates cannot be marked as worn.');
  }

  try {
    const db = getDb();
    let result: MarkWornResult | null = null;

    await db.transaction('rw', db.garments, db.wearEvents, db.weeks, async () => {
      const [top, bottom] = await Promise.all([
        db.garments.get(topId),
        db.garments.get(bottomId),
      ]);

      if (!top || top.category !== 'top' || !bottom || bottom.category !== 'bottom') {
        throw new Error('Both a valid top and bottom from your wardrobe are required.');
      }

      const existing = await db.wearEvents.where('dateKey').equals(dateKey).first();
      if (existing) {
        if (existing.topId === topId && existing.bottomId === bottomId) {
          result = { status: 'already_recorded', event: existing };
          return;
        }
        if (!replace) {
          result = { status: 'conflict', existing };
          return;
        }
        await db.wearEvents.delete(existing.id);
      }

      const weekStart =
        params.weekStart ?? getMondayOfWeek(parseLocalDateKey(dateKey));
      const newEvent: WearEvent = {
        id: createUuid(),
        dateKey,
        wornAt: Date.now(),
        topId: top.id,
        bottomId: bottom.id,
        topName: top.name,
        bottomName: bottom.name,
        weekStart,
      };

      await db.wearEvents.put(newEvent);

      // Update matching WeekPlan row if present (Mon–Sat)
      const week = (await db.weeks.get(weekStart)) ?? buildEmptyWeekPlan(weekStart);
      const dayIdx = week.days.findIndex((d) => d.dateKey === dateKey);
      if (dayIdx >= 0) {
        const nextDays = week.days.map((d) =>
          d.dateKey === dateKey
            ? {
                ...d,
                topId: top.id,
                bottomId: bottom.id,
                worn: true,
                wearEventId: newEvent.id,
              }
            : d
        );
        await db.weeks.put({ ...week, days: nextDays, updatedAt: Date.now() });
      }

      await rebuildWearStatsInTx();
      result = { status: 'recorded', event: newEvent };
    });

    if (!result) {
      throw new Error('Unable to record wear event.');
    }
    notifyRepoChanged(['wearEvents', 'garments', 'weeks']);
    return result;
  } catch (err) {
    wrapStorageError(err);
  }
}

export async function undoWear(dateKeyOrEventId: string): Promise<boolean> {
  try {
    const db = getDb();
    let removed = false;

    await db.transaction('rw', db.garments, db.wearEvents, db.weeks, db.tombstones, async () => {
      const event =
        (await db.wearEvents.get(dateKeyOrEventId)) ??
        (await db.wearEvents.where('dateKey').equals(dateKeyOrEventId).first());

      if (!event) return;

      await db.wearEvents.delete(event.id);
      await db.tombstones.put({
        id: event.id,
        entityType: 'wearEvent',
        deletedAt: Date.now(),
      });
      removed = true;

      if (event.weekStart) {
        const week = await db.weeks.get(event.weekStart);
        if (week) {
          const nextDays = week.days.map((d) =>
            d.dateKey === event.dateKey || d.wearEventId === event.id
              ? { ...d, worn: false, wearEventId: undefined }
              : d
          );
          await db.weeks.put({ ...week, days: nextDays, updatedAt: Date.now() });
        }
      }

      await rebuildWearStatsInTx();
    });

    if (removed) notifyRepoChanged(['wearEvents', 'garments', 'weeks']);
    return removed;
  } catch (err) {
    wrapStorageError(err);
  }
}

export async function getSettings(): Promise<AppSettings> {
  try {
    const db = getDb();
    const existing = await db.settings.get('local');
    return existing ?? { ...DEFAULT_SETTINGS };
  } catch (err) {
    wrapStorageError(err);
  }
}

export async function saveSettings(
  patch: Partial<Omit<AppSettings, 'id'>>
): Promise<AppSettings> {
  try {
    const db = getDb();
    let next: AppSettings = { ...DEFAULT_SETTINGS };

    await db.transaction('rw', db.settings, async () => {
      const current = (await db.settings.get('local')) ?? { ...DEFAULT_SETTINGS };
      next = {
        ...current,
        ...patch,
        id: 'local',
        updatedAt: Date.now(),
      };
      await db.settings.put(next);
    });

    notifyRepoChanged(['settings']);
    return next;
  } catch (err) {
    wrapStorageError(err);
  }
}

export async function clearWearHistory(): Promise<void> {
  try {
    const db = getDb();
    await db.transaction('rw', db.wearEvents, db.weeks, db.garments, async () => {
      await db.wearEvents.clear();
      const allWeeks = await db.weeks.toArray();
      for (const week of allWeeks) {
        const nextDays = week.days.map((d) => ({
          ...d,
          worn: false,
          wearEventId: undefined,
        }));
        await db.weeks.put({ ...week, days: nextDays, updatedAt: Date.now() });
      }
      await rebuildWearStatsInTx();
    });
    notifyRepoChanged(['wearEvents', 'garments', 'weeks']);
  } catch (err) {
    wrapStorageError(err);
  }
}

export async function resetAll(): Promise<void> {
  try {
    const db = getDb();
    await db.transaction(
      'rw',
      [db.garments, db.weeks, db.wearEvents, db.settings, db.tombstones, db.syncMeta],
      async () => {
        await Promise.all([
          db.garments.clear(),
          db.weeks.clear(),
          db.wearEvents.clear(),
          db.settings.clear(),
          db.tombstones.clear(),
          db.syncMeta.clear(),
        ]);
      }
    );
    notifyRepoChanged();
  } catch (err) {
    wrapStorageError(err);
  }
}

export async function getAllWeekPlans(): Promise<WeekPlan[]> {
  try {
    const db = getDb();
    return await db.weeks.toArray();
  } catch (err) {
    wrapStorageError(err);
  }
}

export async function getTombstones(): Promise<TombstoneRecord[]> {
  try {
    const db = getDb();
    return await db.tombstones.toArray();
  } catch (err) {
    wrapStorageError(err);
  }
}

export async function getSyncMeta(): Promise<SyncMetaRecord | null> {
  try {
    const db = getDb();
    return (await db.syncMeta.get('cloud')) ?? null;
  } catch (err) {
    wrapStorageError(err);
  }
}

export async function saveSyncMeta(meta: SyncMetaRecord): Promise<void> {
  try {
    const db = getDb();
    await db.syncMeta.put(meta);
  } catch (err) {
    wrapStorageError(err);
  }
}

export function __notifyRepoChangedForBackup(): void {
  notifyRepoChanged();
}

export function __notifyRepoChangedForStorage(): void {
  notifyRepoChanged(['garments']);
}
