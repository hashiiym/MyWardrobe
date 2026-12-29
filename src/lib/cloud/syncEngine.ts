import {
  computeBlobSha256,
  reencodeStoredGarmentImages,
} from '@/lib/image/pipeline';
import { getDb } from '@/lib/storage/db';
import {
  DEFAULT_SETTINGS,
  __notifyRepoChangedForBackup,
  saveSyncMeta,
} from '@/lib/storage/wardrobeRepo';
import type {
  CloudGarmentRow,
  CloudSnapshot,
  WardrobeCloudAdapter,
} from '@/lib/cloud/types';
import { defaultCloudAdapter } from '@/lib/cloud/googleClientAdapter';
import type { AppSettings, Garment, TombstoneRecord, WeekPlan, WearEvent } from '@/types/wardrobe';

export interface SyncRunResult {
  status: 'synced' | 'restored' | 'unauthenticated' | 'offline' | 'error';
  syncedAt?: number;
  restoredCount?: number;
  pushedCount?: number;
  deletedCount?: number;
  message?: string;
}

function garmentToCloudRow(g: Garment, imageHash: string): CloudGarmentRow {
  return {
    id: g.id,
    name: g.name,
    category: g.category,
    colorHex: g.colorHex,
    colorName: g.colorName,
    undertone: g.undertone,
    fabric: g.fabric,
    fit: g.fit,
    pattern: g.pattern,
    vibe: g.vibe,
    notes: g.notes,
    width: g.width,
    height: g.height,
    cutoutStatus: g.cutoutStatus,
    imageHash,
    driveFileId: g.driveFileId ?? '',
    thumbDriveFileId: g.thumbDriveFileId ?? '',
    wearCount: g.wearCount,
    lastWornAt: g.lastWornAt,
    createdAt: g.createdAt,
    updatedAt: g.updatedAt,
  };
}

export interface MergeOutcome {
  mergedGarmentRows: CloudGarmentRow[];
  mergedWeeks: WeekPlan[];
  mergedWearEvents: WearEvent[];
  mergedPreferences: AppSettings;
  mergedTombstones: Array<{ id: string; entityType: 'garment' | 'week' | 'wearEvent'; deletedAt: number }>;
  garmentIdsToDownload: string[];
  garmentIdsToUploadMedia: string[];
  localIdsToDelete: string[];
  cloudChanged: boolean;
  localChanged: boolean;
}

export function mergeLocalAndCloudMetadata(params: {
  localGarments: Garment[];
  localWeeks: WeekPlan[];
  localWearEvents: WearEvent[];
  localSettings: AppSettings | null;
  localTombstones: TombstoneRecord[];
  cloud: CloudSnapshot;
}): MergeOutcome {
  const tombstoneMap = new Map<
    string,
    { id: string; entityType: 'garment' | 'week' | 'wearEvent'; deletedAt: number }
  >();
  for (const t of [...params.cloud.tombstones, ...params.localTombstones]) {
    const key = `${t.entityType}:${t.id}`;
    const prev = tombstoneMap.get(key);
    if (!prev || t.deletedAt > prev.deletedAt) {
      tombstoneMap.set(key, { id: t.id, entityType: t.entityType, deletedAt: t.deletedAt });
    }
  }

  const localGarmentMap = new Map(params.localGarments.map((g) => [g.id, g]));
  const cloudGarmentMap = new Map(params.cloud.garments.map((g) => [g.id, g]));
  const allGarmentIds = new Set([...localGarmentMap.keys(), ...cloudGarmentMap.keys()]);

  const mergedGarmentRows: CloudGarmentRow[] = [];
  const garmentIdsToDownload: string[] = [];
  const garmentIdsToUploadMedia: string[] = [];
  const localIdsToDelete: string[] = [];
  let cloudChanged = false;
  let localChanged = false;

  for (const id of allGarmentIds) {
    const local = localGarmentMap.get(id);
    const remote = cloudGarmentMap.get(id);
    const tomb = tombstoneMap.get(`garment:${id}`);

    const maxEntityTs = Math.max(local?.updatedAt ?? 0, remote?.updatedAt ?? 0);
    if (tomb && tomb.deletedAt >= maxEntityTs) {
      if (local) {
        localIdsToDelete.push(id);
        localChanged = true;
      }
      if (remote) {
        cloudChanged = true;
      }
      continue;
    }

    if (local && !remote) {
      mergedGarmentRows.push(garmentToCloudRow(local, local.imageHash ?? ''));
      garmentIdsToUploadMedia.push(id);
      cloudChanged = true;
      continue;
    }

    if (remote && !local) {
      mergedGarmentRows.push(remote);
      garmentIdsToDownload.push(id);
      localChanged = true;
      continue;
    }

    if (local && remote) {
      if (remote.updatedAt > local.updatedAt) {
        mergedGarmentRows.push(remote);
        if (
          remote.imageHash !== local.imageHash ||
          (remote.driveFileId && remote.driveFileId !== local.driveFileId)
        ) {
          garmentIdsToDownload.push(id);
        }
        localChanged = true;
      } else if (local.updatedAt > remote.updatedAt) {
        mergedGarmentRows.push(
          garmentToCloudRow(
            {
              ...local,
              driveFileId: local.driveFileId || remote.driveFileId || undefined,
              thumbDriveFileId: local.thumbDriveFileId || remote.thumbDriveFileId || undefined,
            },
            local.imageHash || remote.imageHash || ''
          )
        );
        if (!local.driveFileId || local.syncStatus === 'pending') {
          garmentIdsToUploadMedia.push(id);
        }
        cloudChanged = true;
      } else {
        const syncedRow = garmentToCloudRow(
          {
            ...local,
            driveFileId: local.driveFileId || remote.driveFileId || undefined,
            thumbDriveFileId: local.thumbDriveFileId || remote.thumbDriveFileId || undefined,
          },
          local.imageHash || remote.imageHash || ''
        );
        mergedGarmentRows.push(syncedRow);
        if (!syncedRow.driveFileId) {
          garmentIdsToUploadMedia.push(id);
          cloudChanged = true;
        }
      }
    }
  }

  // Merge WeeklyPlans by updatedAt
  const localWeekMap = new Map(params.localWeeks.map((w) => [w.weekStart, w]));
  const cloudWeekMap = new Map(params.cloud.weeks.map((w) => [w.weekStart, w]));
  const allWeekKeys = new Set([...localWeekMap.keys(), ...cloudWeekMap.keys()]);
  const mergedWeeks: WeekPlan[] = [];
  for (const key of allWeekKeys) {
    const l = localWeekMap.get(key);
    const r = cloudWeekMap.get(key);
    if (l && !r) {
      mergedWeeks.push(l);
      cloudChanged = true;
    } else if (r && !l) {
      mergedWeeks.push(r);
      localChanged = true;
    } else if (l && r) {
      if (r.updatedAt > l.updatedAt) {
        mergedWeeks.push(r);
        localChanged = true;
      } else {
        mergedWeeks.push(l);
        if (l.updatedAt > r.updatedAt) cloudChanged = true;
      }
    }
  }

  // Merge WearEvents respecting wearEvent tombstones
  const localEventMap = new Map(params.localWearEvents.map((e) => [e.id, e]));
  const cloudEventMap = new Map(params.cloud.wearEvents.map((e) => [e.id, e]));
  const allEventIds = new Set([...localEventMap.keys(), ...cloudEventMap.keys()]);
  const mergedWearEvents: WearEvent[] = [];
  const seenDates = new Set<string>();
  const combinedCandidates: Array<{ ev: WearEvent; fromLocal: boolean; fromCloud: boolean }> = [];

  for (const id of allEventIds) {
    const l = localEventMap.get(id);
    const r = cloudEventMap.get(id);
    const tomb = tombstoneMap.get(`wearEvent:${id}`);
    const ts = Math.max(l?.wornAt ?? 0, r?.wornAt ?? 0);
    if (tomb && tomb.deletedAt >= ts) {
      if (l) localChanged = true;
      if (r) cloudChanged = true;
      continue;
    }
    const chosen = l && r ? (r.wornAt > l.wornAt ? r : l) : (l ?? r)!;
    combinedCandidates.push({ ev: chosen, fromLocal: Boolean(l), fromCloud: Boolean(r) });
  }
  combinedCandidates.sort((a, b) => b.ev.wornAt - a.ev.wornAt);
  for (const item of combinedCandidates) {
    if (seenDates.has(item.ev.dateKey)) continue;
    seenDates.add(item.ev.dateKey);
    mergedWearEvents.push(item.ev);
    if (item.fromLocal && !item.fromCloud) cloudChanged = true;
    if (item.fromCloud && !item.fromLocal) localChanged = true;
  }

  // Preferences merge
  const localPrefs = params.localSettings ?? DEFAULT_SETTINGS;
  const remotePrefs = params.cloud.preferences;
  let mergedPreferences: AppSettings = localPrefs;
  if (remotePrefs) {
    const remoteTs = remotePrefs.updatedAt ?? 0;
    const localTs = localPrefs.updatedAt ?? 0;
    const localHasWork =
      params.localGarments.length > 0 || localPrefs.onboardingComplete;
    if ((!localHasWork && remotePrefs.onboardingComplete) || remoteTs > localTs) {
      mergedPreferences = remotePrefs;
      localChanged = true;
    } else if (localTs > remoteTs) {
      cloudChanged = true;
    }
  } else if (params.localSettings) {
    cloudChanged = true;
  }

  // Recalculate wear counts consistently on merged garments
  const counts = new Map<string, { count: number; lastWornAt: number | null }>();
  for (const ev of mergedWearEvents) {
    for (const gid of [ev.topId, ev.bottomId]) {
      const cur = counts.get(gid) ?? { count: 0, lastWornAt: null };
      cur.count += 1;
      cur.lastWornAt = cur.lastWornAt === null ? ev.wornAt : Math.max(cur.lastWornAt, ev.wornAt);
      counts.set(gid, cur);
    }
  }
  for (const g of mergedGarmentRows) {
    const stat = counts.get(g.id) ?? { count: 0, lastWornAt: null };
    g.wearCount = stat.count;
    g.lastWornAt = stat.lastWornAt;
  }

  return {
    mergedGarmentRows,
    mergedWeeks,
    mergedWearEvents,
    mergedPreferences,
    mergedTombstones: Array.from(tombstoneMap.values()),
    garmentIdsToDownload,
    garmentIdsToUploadMedia,
    localIdsToDelete,
    cloudChanged,
    localChanged,
  };
}

let activeSyncPromise: Promise<SyncRunResult> | null = null;

async function runBounded<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  const queue = [...items];
  const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length > 0) {
      const item = queue.shift();
      if (item !== undefined) {
        await worker(item);
      }
    }
  });
  await Promise.all(workers);
}

/**
 * Synchronizes local IndexedDB with Google Sheets + Private Google Drive (`appDataFolder`).
 * Automatically handles fresh-browser restoration when IndexedDB is empty.
 */
export async function syncWithCloud(
  adapter: WardrobeCloudAdapter = defaultCloudAdapter
): Promise<SyncRunResult> {
  if (activeSyncPromise) return activeSyncPromise;

  const task = (async (): Promise<SyncRunResult> => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { status: 'offline', message: 'Offline — local changes queued for sync.' };
    }

    const session = await adapter.getSession();
    if (!session.configured || !session.authenticated) {
      return { status: 'unauthenticated' };
    }

    const db = getDb();
    const [localGarments, localWeeks, localWearEvents, localSettings, localTombstones] =
      await Promise.all([
        db.garments.toArray(),
        db.weeks.toArray(),
        db.wearEvents.toArray(),
        db.settings.get('local').then((s) => s ?? null),
        db.tombstones.toArray(),
      ]);

    const isFreshLocalBrowser =
      localGarments.length === 0 &&
      localWeeks.length === 0 &&
      localWearEvents.length === 0 &&
      localTombstones.length === 0;

    // Ensure local garments have SHA-256 imageHash populated before merge
    for (const g of localGarments) {
      if (!g.imageHash && g.imageBlob && g.imageBlob.size > 0) {
        g.imageHash = await computeBlobSha256(g.imageBlob);
      }
    }

    const cloud = await adapter.pullSnapshot();
    const merge = mergeLocalAndCloudMetadata({
      localGarments,
      localWeeks,
      localWearEvents,
      localSettings,
      localTombstones,
      cloud,
    });

    const localGarmentById = new Map(localGarments.map((g) => [g.id, g]));
    const cloudRowById = new Map(merge.mergedGarmentRows.map((g) => [g.id, g]));
    const downloadedGarments = new Map<string, Garment>();

    // 1. Delete cloud Drive blobs for resolved deletions
    const deletedDriveIds = localTombstones.flatMap((t) => t.driveFileIds ?? []);
    if (deletedDriveIds.length > 0) {
      await runBounded(deletedDriveIds, 3, async (fileId) => {
        await adapter.deleteMedia(fileId);
      });
    }

    // 2. Upload local garments that don't yet have private Drive files
    await runBounded(merge.garmentIdsToUploadMedia, 3, async (id) => {
      const local = localGarmentById.get(id);
      const row = cloudRowById.get(id);
      if (!local || !row) return;

      const masterUpload = await adapter.uploadMedia({
        garmentId: id,
        kind: 'master',
        blob: local.imageBlob,
        existingFileId: row.driveFileId || undefined,
      });
      row.driveFileId = masterUpload.fileId;

      if (local.thumbBlob && local.thumbBlob.size > 0) {
        const thumbUpload = await adapter.uploadMedia({
          garmentId: id,
          kind: 'thumb',
          blob: local.thumbBlob,
          existingFileId: row.thumbDriveFileId || undefined,
        });
        row.thumbDriveFileId = thumbUpload.fileId;
      }

      row.imageHash = local.imageHash || (await computeBlobSha256(local.imageBlob));
      await db.garments.update(id, {
        imageHash: row.imageHash,
        driveFileId: row.driveFileId,
        ...(row.thumbDriveFileId ? { thumbDriveFileId: row.thumbDriveFileId } : {}),
        syncStatus: 'synced',
      });
    });

    // 3. Download remote garments into IndexedDB (fresh browser restore or remote additions)
    await runBounded(merge.garmentIdsToDownload, 3, async (id) => {
      const row = cloudRowById.get(id);
      if (!row || !row.driveFileId) return;

      const masterBlob = await adapter.downloadMedia(row.driveFileId);
      let thumbBlob: Blob | undefined;
      if (row.thumbDriveFileId) {
        thumbBlob = await adapter.downloadMedia(row.thumbDriveFileId).catch(() => undefined);
      }

      let finalMaster = masterBlob;
      let width = row.width;
      let height = row.height;

      // Auto-generate missing thumbnail if omitted in cloud
      if (!thumbBlob) {
        try {
          const reencoded = await reencodeStoredGarmentImages(masterBlob);
          thumbBlob = reencoded.thumbBlob;
          if (masterBlob.type !== 'image/webp' && reencoded.imageBlob.size < masterBlob.size) {
            finalMaster = reencoded.imageBlob;
            width = reencoded.width;
            height = reencoded.height;
          }
        } catch {
          // Non-fatal in environments without Canvas (master still usable)
        }
      }

      const imageHash = row.imageHash || (await computeBlobSha256(finalMaster));
      downloadedGarments.set(id, {
        id: row.id,
        name: row.name,
        category: row.category,
        imageBlob: finalMaster,
        ...(thumbBlob ? { thumbBlob } : {}),
        width,
        height,
        cutoutStatus: row.cutoutStatus,
        colorHex: row.colorHex,
        colorName: row.colorName,
        undertone: row.undertone,
        fabric: row.fabric,
        fit: row.fit,
        pattern: row.pattern,
        vibe: row.vibe,
        notes: row.notes,
        wearCount: row.wearCount,
        lastWornAt: row.lastWornAt,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        imageHash,
        driveFileId: row.driveFileId,
        ...(row.thumbDriveFileId ? { thumbDriveFileId: row.thumbDriveFileId } : {}),
        syncStatus: 'synced',
      });
    });

    // 4. Commit local updates transactionally
    if (
      downloadedGarments.size > 0 ||
      merge.localIdsToDelete.length > 0 ||
      merge.localChanged
    ) {
      await db.transaction(
        'rw',
        [db.garments, db.weeks, db.wearEvents, db.settings, db.tombstones],
        async () => {
          for (const delId of merge.localIdsToDelete) {
            await db.garments.delete(delId);
          }

          for (const row of merge.mergedGarmentRows) {
            const downloaded = downloadedGarments.get(row.id);
            if (downloaded) {
              await db.garments.put(downloaded);
            } else {
              const existing = await db.garments.get(row.id);
              if (existing) {
                await db.garments.put({
                  ...existing,
                  name: row.name,
                  category: row.category,
                  colorHex: row.colorHex,
                  colorName: row.colorName,
                  undertone: row.undertone,
                  fabric: row.fabric,
                  fit: row.fit,
                  pattern: row.pattern,
                  vibe: row.vibe,
                  notes: row.notes,
                  wearCount: row.wearCount,
                  lastWornAt: row.lastWornAt,
                  updatedAt: row.updatedAt,
                  driveFileId: row.driveFileId || existing.driveFileId,
                  thumbDriveFileId: row.thumbDriveFileId || existing.thumbDriveFileId,
                  syncStatus: 'synced',
                });
              }
            }
          }

          await db.weeks.clear();
          if (merge.mergedWeeks.length > 0) {
            await db.weeks.bulkPut(merge.mergedWeeks);
          }

          await db.wearEvents.clear();
          if (merge.mergedWearEvents.length > 0) {
            await db.wearEvents.bulkPut(merge.mergedWearEvents);
          }

          await db.settings.put(merge.mergedPreferences);
          await db.tombstones.clear();
        }
      );
      __notifyRepoChangedForBackup();
    } else if (deletedDriveIds.length > 0) {
      await db.tombstones.clear();
    }

    // 5. Push merged snapshot back to Google Sheets if cloud needs updates
    let finalSpreadsheetId = cloud.spreadsheetId ?? undefined;
    if (merge.cloudChanged || !cloud.spreadsheetId) {
      const pushRes = await adapter.pushSnapshot({
        schemaVersion: 2,
        spreadsheetId: cloud.spreadsheetId ?? null,
        garments: merge.mergedGarmentRows,
        weeks: merge.mergedWeeks,
        wearEvents: merge.mergedWearEvents,
        preferences: merge.mergedPreferences,
        tombstones: merge.mergedTombstones,
      });
      finalSpreadsheetId = pushRes.spreadsheetId ?? finalSpreadsheetId;
    }

    const syncedAt = Date.now();
    await saveSyncMeta({
      id: 'cloud',
      provider: adapter.providerId,
      lastSyncedAt: syncedAt,
      spreadsheetId: finalSpreadsheetId,
      userEmail: session.user?.email,
      lastError: null,
    });

    if (isFreshLocalBrowser && downloadedGarments.size > 0) {
      return {
        status: 'restored',
        syncedAt,
        restoredCount: downloadedGarments.size,
      };
    }

    return {
      status: 'synced',
      syncedAt,
      restoredCount: downloadedGarments.size,
      pushedCount: merge.garmentIdsToUploadMedia.length,
      deletedCount: merge.localIdsToDelete.length,
    };
  })()
    .catch(async (err) => {
      const message = err instanceof Error ? err.message : 'Cloud synchronization failed.';
      await saveSyncMeta({
        id: 'cloud',
        provider: adapter.providerId,
        lastSyncedAt: null,
        lastError: message,
      }).catch(() => {});
      return { status: 'error' as const, message };
    })
    .finally(() => {
      activeSyncPromise = null;
    });

  activeSyncPromise = task;
  return task;
}

/**
 * Forces a full local wipe + fresh restore from Google Sheets & Drive (requires explicit confirmation in UI).
 */
export async function forceRestoreFromCloud(
  adapter: WardrobeCloudAdapter = defaultCloudAdapter
): Promise<SyncRunResult> {
  const session = await adapter.getSession();
  if (!session.configured || !session.authenticated) {
    return { status: 'unauthenticated', message: 'Sign in with Google first.' };
  }

  const db = getDb();
  await db.transaction(
    'rw',
    [db.garments, db.weeks, db.wearEvents, db.settings, db.tombstones],
    async () => {
      await Promise.all([
        db.garments.clear(),
        db.weeks.clear(),
        db.wearEvents.clear(),
        db.settings.clear(),
        db.tombstones.clear(),
      ]);
    }
  );
  __notifyRepoChangedForBackup();
  return syncWithCloud(adapter);
}
