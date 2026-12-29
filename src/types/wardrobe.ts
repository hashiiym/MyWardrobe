export type GarmentCategory = 'top' | 'bottom';

export type FabricType =
  | 'cotton'
  | 'oxford'
  | 'linen'
  | 'denim'
  | 'chino'
  | 'twill'
  | 'cargo'
  | 'knit'
  | 'fleece'
  | 'synthetic'
  | 'unknown';

export type FitType = 'slim' | 'regular' | 'relaxed' | 'oversized' | 'wide' | 'unknown';

export type PatternType = 'solid' | 'striped' | 'checked' | 'graphic' | 'textured' | 'unknown';

export type StyleVibe = 'minimalist' | 'smart-casual' | 'streetwear' | 'relaxed' | 'unknown';

export type Undertone = 'warm' | 'cool' | 'neutral' | 'unknown';

export type CollegeDay = 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT';

export interface Garment {
  id: string;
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
  wearCount: number;
  lastWornAt: number | null;
  createdAt: number;
  updatedAt: number;
  imageHash?: string;
  driveFileId?: string;
  thumbDriveFileId?: string;
  syncStatus?: 'local' | 'synced' | 'pending';
}

export interface TombstoneRecord {
  id: string;
  entityType: 'garment' | 'week' | 'wearEvent';
  deletedAt: number;
  driveFileIds?: string[];
}

export interface SyncMetaRecord {
  id: 'cloud';
  provider: 'google-workspace' | 'supabase';
  lastSyncedAt: number | null;
  spreadsheetId?: string;
  userEmail?: string;
  lastError?: string | null;
}

/**
 * UI display garment used in Phase 1 / isolated Demo Mode (backed by URL instead of IndexedDB Blob).
 * In Phase 2, real garments stored in IndexedDB are adapted to object URLs cleanly and revoked on unmount.
 */
export interface DisplayGarment extends Omit<Garment, 'imageBlob' | 'thumbBlob'> {
  imageUrl: string;
  thumbUrl?: string;
  isDemo?: boolean;
}

export interface DayOutfit {
  dateKey: string; // local YYYY-MM-DD
  day: CollegeDay;
  topId: string | null;
  bottomId: string | null;
  locked: boolean;
  worn: boolean;
  wearEventId?: string;
}

export interface WeekPlan {
  weekStart: string; // local Monday YYYY-MM-DD, primary key
  days: DayOutfit[];
  updatedAt: number;
}

export interface WearEvent {
  id: string;
  dateKey: string;
  wornAt: number;
  topId: string;
  bottomId: string;
  topName: string;
  bottomName: string;
  weekStart?: string;
}

export interface AppSettings {
  id: 'local';
  onboardingComplete: boolean;
  allowVisionTagging: boolean;
  selectedTopId: string | null;
  selectedBottomId: string | null;
  topLocked: boolean;
  bottomLocked: boolean;
  updatedAt?: number;
}

export const COLLEGE_DAYS: readonly CollegeDay[] = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export const FABRIC_OPTIONS: readonly FabricType[] = [
  'cotton',
  'oxford',
  'linen',
  'denim',
  'chino',
  'twill',
  'cargo',
  'knit',
  'fleece',
  'synthetic',
  'unknown',
];

export const FIT_OPTIONS: readonly FitType[] = [
  'slim',
  'regular',
  'relaxed',
  'oversized',
  'wide',
  'unknown',
];

export const PATTERN_OPTIONS: readonly PatternType[] = [
  'solid',
  'striped',
  'checked',
  'graphic',
  'textured',
  'unknown',
];

export const VIBE_OPTIONS: readonly StyleVibe[] = [
  'minimalist',
  'smart-casual',
  'streetwear',
  'relaxed',
  'unknown',
];

export const UNDERTONE_OPTIONS: readonly Undertone[] = ['warm', 'cool', 'neutral', 'unknown'];
