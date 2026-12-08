import Dexie, { type Table } from 'dexie';
import type { AppSettings, Garment, WearEvent, WeekPlan } from '@/types/wardrobe';

export class MyWardrobeDB extends Dexie {
  garments!: Table<Garment, string>;
  weeks!: Table<WeekPlan, string>;
  wearEvents!: Table<WearEvent, string>;
  settings!: Table<AppSettings, string>;

  constructor() {
    super('my-wardrobe-db');

    // Version 1 schema per PRD Section 5.1 (never index imageBlob)
    this.version(1).stores({
      garments: 'id, category, createdAt, lastWornAt',
      weeks: 'weekStart',
      wearEvents: 'id, &dateKey, topId, bottomId, wornAt',
      settings: 'id',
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
