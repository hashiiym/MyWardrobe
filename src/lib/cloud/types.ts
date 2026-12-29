import { z } from 'zod';
import {
  FABRIC_OPTIONS,
  FIT_OPTIONS,
  PATTERN_OPTIONS,
  UNDERTONE_OPTIONS,
  VIBE_OPTIONS,
  COLLEGE_DAYS,
  type AppSettings,
  type WeekPlan,
  type WearEvent,
} from '@/types/wardrobe';

export type CloudProviderId = 'google-workspace' | 'supabase';

export interface CloudUserProfile {
  email: string;
  name?: string;
  picture?: string;
}

export interface CloudSessionState {
  configured: boolean;
  authenticated: boolean;
  provider: CloudProviderId;
  user?: CloudUserProfile;
  spreadsheetId?: string | null;
}

export const CloudGarmentRowSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(80),
  category: z.enum(['top', 'bottom']),
  colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  colorName: z.string().min(1).max(40),
  undertone: z.enum(UNDERTONE_OPTIONS),
  fabric: z.enum(FABRIC_OPTIONS),
  fit: z.enum(FIT_OPTIONS),
  pattern: z.enum(PATTERN_OPTIONS),
  vibe: z.enum(VIBE_OPTIONS),
  notes: z.string().max(160),
  width: z.number().int().positive().max(4096),
  height: z.number().int().positive().max(4096),
  cutoutStatus: z.enum(['transparent', 'original']),
  imageHash: z.string().max(128).optional().default(''),
  driveFileId: z.string().max(160).optional().default(''),
  thumbDriveFileId: z.string().max(160).optional().default(''),
  wearCount: z.number().int().nonnegative(),
  lastWornAt: z.number().nullable(),
  createdAt: z.number().nonnegative(),
  updatedAt: z.number().nonnegative(),
});

export type CloudGarmentRow = z.infer<typeof CloudGarmentRowSchema>;

const CloudDayOutfitSchema = z.object({
  dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  day: z.enum(COLLEGE_DAYS),
  topId: z.string().nullable(),
  bottomId: z.string().nullable(),
  locked: z.boolean(),
  worn: z.boolean(),
  wearEventId: z.string().optional(),
});

export const CloudWeekRowSchema = z.object({
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  days: z.array(CloudDayOutfitSchema).length(6),
  updatedAt: z.number().nonnegative(),
});

export const CloudWearEventRowSchema = z.object({
  id: z.string().min(1).max(120),
  dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  wornAt: z.number().nonnegative(),
  topId: z.string().min(1).max(120),
  bottomId: z.string().min(1).max(120),
  topName: z.string().min(1).max(80),
  bottomName: z.string().min(1).max(80),
  weekStart: z.string().optional(),
});

export const CloudPreferencesSchema = z.object({
  id: z.literal('local'),
  onboardingComplete: z.boolean(),
  allowVisionTagging: z.boolean(),
  selectedTopId: z.string().nullable(),
  selectedBottomId: z.string().nullable(),
  topLocked: z.boolean(),
  bottomLocked: z.boolean(),
  updatedAt: z.number().nonnegative().default(0),
});

export const CloudTombstoneRowSchema = z.object({
  id: z.string().min(1).max(120),
  entityType: z.enum(['garment', 'week', 'wearEvent']),
  deletedAt: z.number().nonnegative(),
});

export const CloudSnapshotSchema = z.object({
  schemaVersion: z.number().int().min(1).max(10).default(2),
  spreadsheetId: z.string().optional().nullable(),
  garments: z.array(CloudGarmentRowSchema),
  weeks: z.array(CloudWeekRowSchema),
  wearEvents: z.array(CloudWearEventRowSchema),
  preferences: CloudPreferencesSchema.nullable(),
  tombstones: z.array(CloudTombstoneRowSchema).default([]),
});

export interface CloudSnapshot {
  schemaVersion: number;
  spreadsheetId?: string | null;
  garments: CloudGarmentRow[];
  weeks: WeekPlan[];
  wearEvents: WearEvent[];
  preferences: AppSettings | null;
  tombstones: Array<{
    id: string;
    entityType: 'garment' | 'week' | 'wearEvent';
    deletedAt: number;
  }>;
}

/**
 * Backend-agnostic cloud storage contract so Google Workspace (Sheets + Drive)
 * can be swapped cleanly for Supabase (Postgres + Storage) without altering UI or sync logic.
 */
export interface WardrobeCloudAdapter {
  readonly providerId: CloudProviderId;
  getSession(): Promise<CloudSessionState>;
  signOut(): Promise<void>;
  pullSnapshot(): Promise<CloudSnapshot>;
  pushSnapshot(snapshot: CloudSnapshot): Promise<{ updatedAt: number; spreadsheetId?: string }>;
  uploadMedia(params: {
    garmentId: string;
    kind: 'master' | 'thumb';
    blob: Blob;
    existingFileId?: string;
  }): Promise<{ fileId: string }>;
  downloadMedia(fileId: string): Promise<Blob>;
  deleteMedia(fileId: string): Promise<void>;
}
