import type {
  CloudSessionState,
  CloudSnapshot,
  WardrobeCloudAdapter,
} from '@/lib/cloud/types';

/**
 * Future Migration Blueprint: Supabase Backend Adapter.
 *
 * Switching My Wardrobe from Google Sheets + Drive to Supabase requires ONLY:
 * 1) Implementing these 7 methods against Supabase Postgres tables (`garments`, `weekly_plans`,
 *    `wear_events`, `user_preferences`, `tombstones`) and private Supabase Storage bucket (`wardrobe-media`).
 * 2) Returning this adapter from `src/lib/cloud/syncEngine.ts`.
 *
 * IndexedDB, Studio decks, harmony engine, camera/background removal, and Smart ZIP/JSON import
 * require zero UI or schema rewrites.
 */
export class SupabaseBackendAdapter implements WardrobeCloudAdapter {
  readonly providerId = 'supabase' as const;

  async getSession(): Promise<CloudSessionState> {
    return { configured: false, authenticated: false, provider: this.providerId };
  }

  async signOut(): Promise<void> {
    throw new Error('Supabase adapter is not active.');
  }

  async pullSnapshot(): Promise<CloudSnapshot> {
    throw new Error('Supabase adapter is not active.');
  }

  async pushSnapshot(): Promise<{ updatedAt: number; spreadsheetId?: string }> {
    throw new Error('Supabase adapter is not active.');
  }

  async uploadMedia(): Promise<{ fileId: string }> {
    throw new Error('Supabase adapter is not active.');
  }

  async downloadMedia(): Promise<Blob> {
    throw new Error('Supabase adapter is not active.');
  }

  async deleteMedia(): Promise<void> {
    throw new Error('Supabase adapter is not active.');
  }
}
