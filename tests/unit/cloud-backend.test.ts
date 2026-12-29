import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  decryptSessionPayload,
  encryptSessionPayload,
} from '@/lib/cloud/cryptoSession';
import {
  ensureWardrobeSpreadsheet,
  readCloudSnapshotFromSheets,
  writeCloudSnapshotToSheets,
} from '@/lib/cloud/googleSheets';
import {
  deletePrivateDriveMedia,
  downloadPrivateDriveMedia,
  uploadPrivateDriveMedia,
} from '@/lib/cloud/googleDrive';
import {
  forceRestoreFromCloud,
  mergeLocalAndCloudMetadata,
  syncWithCloud,
} from '@/lib/cloud/syncEngine';
import type { CloudSnapshot, WardrobeCloudAdapter } from '@/lib/cloud/types';
import { getDb, resetDbInstanceForTests } from '@/lib/storage/db';
import {
  DEFAULT_SETTINGS,
  deleteGarment,
  getAllGarments,
  getSettings,
  resetAll,
  saveGarment,
  saveSettings,
} from '@/lib/storage/wardrobeRepo';

function makePngBlob(label = 'png'): Blob {
  const header = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x01, 0x90, 0x00, 0x00, 0x01, 0x90,
    0x08, 0x06, 0x00, 0x00, 0x00,
  ]);
  return new Blob([header, label], { type: 'image/png' });
}

function createInMemoryCloudAdapter(): {
  adapter: WardrobeCloudAdapter;
  driveFiles: Map<string, Blob>;
  snapshot: CloudSnapshot;
} {
  const driveFiles = new Map<string, Blob>();
  let snapshot: CloudSnapshot = {
    schemaVersion: 2,
    spreadsheetId: 'sheet-12345678',
    garments: [],
    weeks: [],
    wearEvents: [],
    preferences: null,
    tombstones: [],
  };
  let fileSeq = 0;

  const adapter: WardrobeCloudAdapter = {
    providerId: 'google-workspace',
    async getSession() {
      return {
        configured: true,
        authenticated: true,
        provider: 'google-workspace',
        user: { email: 'owner@example.com', name: 'Owner' },
        spreadsheetId: snapshot.spreadsheetId,
      };
    },
    async signOut() {},
    async pullSnapshot() {
      return structuredClone(snapshot);
    },
    async pushSnapshot(next) {
      snapshot = structuredClone(next);
      return { updatedAt: Date.now(), spreadsheetId: snapshot.spreadsheetId ?? 'sheet-12345678' };
    },
    async uploadMedia(params) {
      const fileId = params.existingFileId || `drive_file_${++fileSeq}_${params.kind}`;
      driveFiles.set(fileId, params.blob);
      return { fileId };
    },
    async downloadMedia(fileId) {
      const found = driveFiles.get(fileId);
      if (!found) throw new Error(`Missing Drive file ${fileId}`);
      return found;
    },
    async deleteMedia(fileId) {
      driveFiles.delete(fileId);
    },
  };

  return {
    adapter,
    driveFiles,
    get snapshot() {
      return snapshot;
    },
  };
}

describe('Google Sheets, Drive & Cloud Sync Architecture', () => {
  beforeEach(async () => {
    await resetDbInstanceForTests();
    await getDb().delete();
    await resetDbInstanceForTests();
    await resetAll();
  });

  it('encrypts cloud session cookies with AES-256-GCM and rejects tampered payloads', () => {
    const secret = 'unit-test-cloud-secret-32-bytes-minimum!!';
    const token = encryptSessionPayload({ email: 'user@example.com', exp: 999999 }, secret);
    const decoded = decryptSessionPayload<{ email: string; exp: number }>(token, secret);
    expect(decoded).toEqual({ email: 'user@example.com', exp: 999999 });

    // Flip 1 byte in ciphertext -> GCM auth tag must fail
    const parts = token.split('.');
    const cipherBuf = Buffer.from(parts[2]!, 'base64url');
    cipherBuf[0] = cipherBuf[0]! ^ 0xff;
    const corrupted = `${parts[0]}.${parts[1]}.${cipherBuf.toString('base64url')}`;
    expect(decryptSessionPayload(corrupted, secret)).toBeNull();
  });

  it('creates Google Sheets tabs, writes with RAW input option, and reads structured state back', async () => {
    let writtenBatchBody: Record<string, unknown> | null = null;

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/drive/v3/files?q=')) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      if (url === 'https://sheets.googleapis.com/v4/spreadsheets' && init?.method === 'POST') {
        return new Response(JSON.stringify({ spreadsheetId: 'spreadsheet_abc123' }), { status: 200 });
      }
      if (url.includes('values:batchClear')) {
        return new Response(JSON.stringify({}), { status: 200 });
      }
      if (url.includes('values:batchUpdate')) {
        writtenBatchBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(JSON.stringify({}), { status: 200 });
      }
      if (url.includes('values:batchGet')) {
        return new Response(
          JSON.stringify({
            valueRanges: [
              {
                values: [
                  [
                    'g-1',
                    'Blush Oxford',
                    'top',
                    '#D8B7B4',
                    'Blush Pink',
                    'warm',
                    'oxford',
                    'regular',
                    'solid',
                    'smart-casual',
                    'Favorite shirt',
                    '750',
                    '768',
                    'transparent',
                    'hash123',
                    'driveMaster123',
                    'driveThumb123',
                    '2',
                    '1700000000000',
                    '1700000000000',
                    '1700000001000',
                  ],
                ],
              },
              { values: [] },
              { values: [] },
              {
                values: [
                  ['onboardingComplete', 'true', '1700000001000'],
                  ['selectedTopId', 'g-1', '1700000001000'],
                ],
              },
              { values: [] },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    const sheetId = await ensureWardrobeSpreadsheet('token-123', null, mockFetch);
    expect(sheetId).toBe('spreadsheet_abc123');

    await writeCloudSnapshotToSheets(
      'token-123',
      sheetId,
      {
        schemaVersion: 2,
        spreadsheetId: sheetId,
        garments: [
          {
            id: 'g-1',
            name: 'Blush Oxford',
            category: 'top',
            colorHex: '#D8B7B4',
            colorName: 'Blush Pink',
            undertone: 'warm',
            fabric: 'oxford',
            fit: 'regular',
            pattern: 'solid',
            vibe: 'smart-casual',
            notes: 'Favorite shirt',
            width: 750,
            height: 768,
            cutoutStatus: 'transparent',
            imageHash: 'hash123',
            driveFileId: 'driveMaster123',
            thumbDriveFileId: 'driveThumb123',
            wearCount: 2,
            lastWornAt: 1700000000000,
            createdAt: 1700000000000,
            updatedAt: 1700000001000,
          },
        ],
        weeks: [],
        wearEvents: [],
        preferences: { ...DEFAULT_SETTINGS, onboardingComplete: true, selectedTopId: 'g-1' },
        tombstones: [],
      },
      mockFetch
    );

    expect(writtenBatchBody).toMatchObject({ valueInputOption: 'RAW' });

    const pulled = await readCloudSnapshotFromSheets('token-123', sheetId, mockFetch);
    expect(pulled.garments).toHaveLength(1);
    expect(pulled.garments[0]!.colorHex).toBe('#D8B7B4');
    expect(pulled.garments[0]!.driveFileId).toBe('driveMaster123');
    expect(pulled.preferences?.onboardingComplete).toBe(true);
    expect(pulled.preferences?.selectedTopId).toBe('g-1');
  });

  it('uploads, downloads, and deletes private media inside Google Drive appDataFolder', async () => {
    let seenMultipartBody = '';
    const sampleBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/upload/drive/v3/files') && init?.method === 'POST') {
        seenMultipartBody = Buffer.from(init.body as Uint8Array).toString('utf8');
        return new Response(JSON.stringify({ id: 'drive_appdata_999' }), { status: 200 });
      }
      if (url.includes('/drive/v3/files/drive_appdata_999?alt=media')) {
        return new Response(sampleBytes, {
          status: 200,
          headers: { 'Content-Type': 'image/webp' },
        });
      }
      if (url.includes('/drive/v3/files/drive_appdata_999') && init?.method === 'DELETE') {
        return new Response('', { status: 204 });
      }
      return new Response('', { status: 404 });
    });

    const up = await uploadPrivateDriveMedia(
      'tok',
      {
        fileName: 'mw-g1-master.webp',
        mimeType: 'image/webp',
        bytes: sampleBytes,
        garmentId: 'g-1',
        kind: 'master',
      },
      mockFetch
    );
    expect(up.fileId).toBe('drive_appdata_999');
    expect(seenMultipartBody).toContain('"parents":["appDataFolder"]');

    const dl = await downloadPrivateDriveMedia('tok', up.fileId, mockFetch);
    expect(new Uint8Array(dl.bytes)).toEqual(sampleBytes);

    await deletePrivateDriveMedia('tok', up.fileId, mockFetch);
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it('syncs Device A -> Google Cloud -> fresh empty Device B with tombstone deletion propagation', async () => {
    const cloud = createInMemoryCloudAdapter();

    // Device A saves a top & bottom locally, then runs syncWithCloud
    const top = await saveGarment({
      name: 'Cloud Synced Oxford',
      category: 'top',
      imageBlob: makePngBlob('oxford-master'),
      thumbBlob: makePngBlob('oxford-thumb'),
      width: 600,
      height: 760,
      cutoutStatus: 'transparent',
      colorHex: '#D8B7B4',
      colorName: 'Blush',
      undertone: 'warm',
      fabric: 'oxford',
      fit: 'regular',
      pattern: 'solid',
      vibe: 'smart-casual',
      notes: 'Synced item',
    });
    await saveSettings({ onboardingComplete: true });

    const syncA = await syncWithCloud(cloud.adapter);
    expect(syncA.status).toBe('synced');
    expect(syncA.pushedCount).toBe(1);
    expect(cloud.driveFiles.size).toBe(2); // master + thumb in private Drive

    // Simulate opening a FRESH Browser (wipe IndexedDB completely!)
    await resetAll();
    expect(await getAllGarments()).toHaveLength(0);

    // Device B logs in and runs syncWithCloud -> automatically restores everything!
    const syncB = await syncWithCloud(cloud.adapter);
    expect(syncB.status).toBe('restored');
    expect(syncB.restoredCount).toBe(1);

    const restoredGarments = await getAllGarments();
    expect(restoredGarments).toHaveLength(1);
    expect(restoredGarments[0]!.id).toBe(top.id);
    expect(restoredGarments[0]!.name).toBe('Cloud Synced Oxford');
    expect(restoredGarments[0]!.imageBlob.size).toBeGreaterThan(0);
    expect((await getSettings()).onboardingComplete).toBe(true);

    // Device B deletes garment -> next sync removes it from Sheets & Drive appDataFolder
    await deleteGarment(top.id);
    const syncDelete = await syncWithCloud(cloud.adapter);
    expect(syncDelete.status).toBe('synced');
    expect(cloud.driveFiles.size).toBe(0);

    // Verify forceRestoreFromCloud leaves fresh empty state consistent
    const forced = await forceRestoreFromCloud(cloud.adapter);
    expect(forced.status).toBe('synced');
    expect(await getAllGarments()).toHaveLength(0);
  });

  it('resolves concurrent updates cleanly via updatedAt LWW merge', () => {
    const outcome = mergeLocalAndCloudMetadata({
      localGarments: [
        {
          id: 'g-conflict',
          name: 'Local Older Name',
          category: 'top',
          imageBlob: makePngBlob('a'),
          width: 400,
          height: 400,
          cutoutStatus: 'transparent',
          colorHex: '#111111',
          colorName: 'Black',
          undertone: 'neutral',
          fabric: 'cotton',
          fit: 'regular',
          pattern: 'solid',
          vibe: 'minimalist',
          notes: '',
          wearCount: 0,
          lastWornAt: null,
          createdAt: 100,
          updatedAt: 200,
        },
      ],
      localWeeks: [],
      localWearEvents: [],
      localSettings: DEFAULT_SETTINGS,
      localTombstones: [],
      cloud: {
        schemaVersion: 2,
        garments: [
          {
            id: 'g-conflict',
            name: 'Cloud Newer Name',
            category: 'top',
            colorHex: '#111111',
            colorName: 'Black',
            undertone: 'neutral',
            fabric: 'cotton',
            fit: 'regular',
            pattern: 'solid',
            vibe: 'minimalist',
            notes: '',
            width: 400,
            height: 400,
            cutoutStatus: 'transparent',
            imageHash: 'hash-remote',
            driveFileId: 'drive-99',
            thumbDriveFileId: '',
            wearCount: 0,
            lastWornAt: null,
            createdAt: 100,
            updatedAt: 500,
          },
        ],
        weeks: [],
        wearEvents: [],
        preferences: null,
        tombstones: [],
      },
    });

    expect(outcome.localChanged).toBe(true);
    expect(outcome.mergedGarmentRows[0]!.name).toBe('Cloud Newer Name');
    expect(outcome.garmentIdsToDownload).toContain('g-conflict');
  });
});
