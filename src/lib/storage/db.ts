import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  Garment,
  SyncMetaRecord,
  TombstoneRecord,
  WearEvent,
  WeekPlan,
} from '@/types/wardrobe';

export class MyWardrobeDB extends Dexie {
  garments!: Table<Garment, string>;
  weeks!: Table<WeekPlan, string>;
  wearEvents!: Table<WearEvent, string>;
  settings!: Table<AppSettings, string>;
  tombstones!: Table<TombstoneRecord, string>;
  syncMeta!: Table<SyncMetaRecord, string>;

  constructor() {
    super('my-wardrobe-db');

    this.version(1).stores({
      garments: 'id, category, createdAt, lastWornAt',
      weeks: 'weekStart',
      wearEvents: 'id, &dateKey, topId, bottomId, wornAt',
      settings: 'id',
    });

    // Version 2 schema adds sync metadata, image deduplication hash, Drive file IDs, and deletion tombstones
    this.version(2).stores({
      garments: 'id, category, createdAt, lastWornAt, updatedAt, imageHash, driveFileId',
      weeks: 'weekStart, updatedAt',
      wearEvents: 'id, &dateKey, topId, bottomId, wornAt',
      settings: 'id',
      tombstones: 'id, entityType, deletedAt',
      syncMeta: 'id',
    });
  }
}

let dbInstance: MyWardrobeDB | null = null;

export function getDb(): MyWardrobeDB {
  if (typeof indexedDB === 'undefined') {
    throw new Error('IndexedDB is unavailable in this environment.');
  }
  if (!dbInstance) {
    dbInstance = new MyWardrobeDB();
  }
  return dbInstance;
}

export async function resetDbInstanceForTests(): Promise<void> {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
