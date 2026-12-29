import {
  CloudGarmentRowSchema,
  CloudPreferencesSchema,
  CloudTombstoneRowSchema,
  CloudWearEventRowSchema,
  CloudWeekRowSchema,
  type CloudSnapshot,
} from '@/lib/cloud/types';
import { DEFAULT_SETTINGS } from '@/lib/storage/wardrobeRepo';
import type { AppSettings, WeekPlan, WearEvent } from '@/types/wardrobe';

const SPREADSHEET_TITLE = 'My Wardrobe Database';
const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const SHEETS_API_URL = 'https://sheets.googleapis.com/v4/spreadsheets';

export const SHEET_TABS = {
  garments: 'Garments',
  weeks: 'WeeklyPlans',
  wearEvents: 'WearHistory',
  preferences: 'Preferences',
  tombstones: 'Tombstones',
} as const;

const GARMENT_HEADERS = [
  'id',
  'name',
  'category',
  'colorHex',
  'colorName',
  'undertone',
  'fabric',
  'fit',
  'pattern',
  'vibe',
  'notes',
  'width',
  'height',
  'cutoutStatus',
  'imageHash',
  'driveFileId',
  'thumbDriveFileId',
  'wearCount',
  'lastWornAt',
  'createdAt',
  'updatedAt',
];

const WEEK_HEADERS = ['weekStart', 'daysJson', 'updatedAt'];
const WEAR_HEADERS = ['id', 'dateKey', 'wornAt', 'topId', 'bottomId', 'topName', 'bottomName', 'weekStart'];
const PREF_HEADERS = ['key', 'value', 'updatedAt'];
const TOMBSTONE_HEADERS = ['id', 'entityType', 'deletedAt'];

async function googleJson<T>(
  url: string,
  accessToken: string,
  init?: RequestInit,
  fetchImpl: typeof fetch = fetch
): Promise<T> {
  const res = await fetchImpl(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (!res.ok) {
    throw new Error(body?.error?.message || `Google API request failed (HTTP ${res.status}).`);
  }
  return body as T;
}

export async function ensureWardrobeSpreadsheet(
  accessToken: string,
  knownSpreadsheetId?: string | null,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  const requiredTabs = Object.values(SHEET_TABS);

  const ensureTabsExist = async (spreadsheetId: string): Promise<string> => {
    const meta = await googleJson<{
      spreadsheetId: string;
      sheets?: Array<{ properties?: { title?: string } }>;
    }>(
      `${SHEETS_API_URL}/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,sheets.properties.title`,
      accessToken,
      { method: 'GET' },
      fetchImpl
    );

    const existingTitles = new Set(
      (meta.sheets ?? []).map((s) => s.properties?.title).filter((t): t is string => Boolean(t))
    );
    const missing = requiredTabs.filter((title) => !existingTitles.has(title));

    if (missing.length > 0) {
      await googleJson(
        `${SHEETS_API_URL}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify({
            requests: missing.map((title) => ({
              addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } },
            })),
          }),
        },
        fetchImpl
      );
    }
    return meta.spreadsheetId;
  };

  if (knownSpreadsheetId && /^[a-zA-Z0-9-_]{12,128}$/.test(knownSpreadsheetId)) {
    try {
      return await ensureTabsExist(knownSpreadsheetId);
    } catch {
      // Fall through to Drive lookup if sheet was deleted in Drive
    }
  }

  // Search existing app-created spreadsheet via drive.file scope
  const q = encodeURIComponent(
    `name='${SPREADSHEET_TITLE}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`
  );
  const found = await googleJson<{ files?: Array<{ id: string }> }>(
    `${DRIVE_FILES_URL}?q=${q}&spaces=drive&fields=files(id,name)&orderBy=modifiedTime desc`,
    accessToken,
    { method: 'GET' },
    fetchImpl
  );

  const existingId = found.files?.[0]?.id;
  if (existingId) {
    return await ensureTabsExist(existingId);
  }

  // Create fresh spreadsheet cleanly with 5 frozen header tabs
  const created = await googleJson<{ spreadsheetId: string }>(
    SHEETS_API_URL,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        properties: { title: SPREADSHEET_TITLE },
        sheets: requiredTabs.map((title) => ({
          properties: { title, gridProperties: { frozenRowCount: 1 } },
        })),
      }),
    },
    fetchImpl
  );

  const createdId = created.spreadsheetId;
  await googleJson(
    `${SHEETS_API_URL}/${encodeURIComponent(createdId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: [
          { range: `${SHEET_TABS.garments}!A1:U1`, values: [GARMENT_HEADERS] },
          { range: `${SHEET_TABS.weeks}!A1:C1`, values: [WEEK_HEADERS] },
          { range: `${SHEET_TABS.wearEvents}!A1:H1`, values: [WEAR_HEADERS] },
          { range: `${SHEET_TABS.preferences}!A1:C1`, values: [PREF_HEADERS] },
          { range: `${SHEET_TABS.tombstones}!A1:C1`, values: [TOMBSTONE_HEADERS] },
        ],
      }),
    },
    fetchImpl
  );

  return createdId;
}

function asString(val: unknown): string {
  return val === null || val === undefined ? '' : String(val).trim();
}

function asInt(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

export async function readCloudSnapshotFromSheets(
  accessToken: string,
  spreadsheetId: string,
  fetchImpl: typeof fetch = fetch
): Promise<CloudSnapshot> {
  const ranges = [
    `${SHEET_TABS.garments}!A2:U`,
    `${SHEET_TABS.weeks}!A2:C`,
    `${SHEET_TABS.wearEvents}!A2:H`,
    `${SHEET_TABS.preferences}!A2:C`,
    `${SHEET_TABS.tombstones}!A2:C`,
  ]
    .map((r) => `ranges=${encodeURIComponent(r)}`)
    .join('&');

  const res = await googleJson<{
    valueRanges?: Array<{ values?: unknown[][] }>;
  }>(
    `${SHEETS_API_URL}/${encodeURIComponent(spreadsheetId)}/values:batchGet?${ranges}`,
    accessToken,
    { method: 'GET' },
    fetchImpl
  );

  const [garmentRows, weekRows, wearRows, prefRows, tombstoneRows] = (res.valueRanges ?? []).map(
    (v) => v.values ?? []
  );

  const garments = [];
  for (const row of garmentRows ?? []) {
    if (!row[0] || !row[1]) continue;
    const candidate = {
      id: asString(row[0]),
      name: asString(row[1]),
      category: asString(row[2]),
      colorHex: asString(row[3]) || '#888888',
      colorName: asString(row[4]) || 'Neutral',
      undertone: asString(row[5]) || 'unknown',
      fabric: asString(row[6]) || 'unknown',
      fit: asString(row[7]) || 'unknown',
      pattern: asString(row[8]) || 'unknown',
      vibe: asString(row[9]) || 'unknown',
      notes: asString(row[10]),
      width: asInt(row[11], 768),
      height: asInt(row[12], 768),
      cutoutStatus: asString(row[13]) === 'original' ? 'original' : 'transparent',
      imageHash: asString(row[14]),
      driveFileId: asString(row[15]),
      thumbDriveFileId: asString(row[16]),
      wearCount: asInt(row[17], 0),
      lastWornAt: row[18] ? asInt(row[18], 0) : null,
      createdAt: asInt(row[19], Date.now()),
      updatedAt: asInt(row[20], Date.now()),
    };
    const parsed = CloudGarmentRowSchema.safeParse(candidate);
    if (parsed.success) {
      garments.push(parsed.data);
    }
  }

  const weeks: WeekPlan[] = [];
  for (const row of weekRows ?? []) {
    if (!row[0] || !row[1]) continue;
    try {
      const days = JSON.parse(asString(row[1])) as unknown;
      const parsed = CloudWeekRowSchema.safeParse({
        weekStart: asString(row[0]),
        days,
        updatedAt: asInt(row[2], 0),
      });
      if (parsed.success) weeks.push(parsed.data);
    } catch {
      // Skip corrupted week JSON row without breaking full restore
    }
  }

  const wearEvents: WearEvent[] = [];
  for (const row of wearRows ?? []) {
    if (!row[0] || !row[1]) continue;
    const parsed = CloudWearEventRowSchema.safeParse({
      id: asString(row[0]),
      dateKey: asString(row[1]),
      wornAt: asInt(row[2], Date.now()),
      topId: asString(row[3]),
      bottomId: asString(row[4]),
      topName: asString(row[5]),
      bottomName: asString(row[6]),
      ...(row[7] ? { weekStart: asString(row[7]) } : {}),
    });
    if (parsed.success) wearEvents.push(parsed.data);
  }

  let preferences: AppSettings | null = null;
  if ((prefRows ?? []).length > 0) {
    const prefMap = new Map<string, string>();
    let maxUpdatedAt = 0;
    for (const row of prefRows ?? []) {
      const key = asString(row[0]);
      const value = asString(row[1]);
      if (key) {
        prefMap.set(key, value);
        maxUpdatedAt = Math.max(maxUpdatedAt, asInt(row[2], 0));
      }
    }
    const candidatePrefs = {
      id: 'local' as const,
      onboardingComplete: prefMap.get('onboardingComplete') === 'true',
      allowVisionTagging: prefMap.get('allowVisionTagging') === 'true',
      selectedTopId: prefMap.get('selectedTopId') || null,
      selectedBottomId: prefMap.get('selectedBottomId') || null,
      topLocked: prefMap.get('topLocked') === 'true',
      bottomLocked: prefMap.get('bottomLocked') === 'true',
      updatedAt: maxUpdatedAt,
    };
    const parsedPrefs = CloudPreferencesSchema.safeParse(candidatePrefs);
    preferences = parsedPrefs.success ? parsedPrefs.data : { ...DEFAULT_SETTINGS };
  }

  const tombstones = [];
  for (const row of tombstoneRows ?? []) {
    if (!row[0] || !row[1]) continue;
    const parsed = CloudTombstoneRowSchema.safeParse({
      id: asString(row[0]),
      entityType: asString(row[1]),
      deletedAt: asInt(row[2], 0),
    });
    if (parsed.success) tombstones.push(parsed.data);
  }

  return {
    schemaVersion: 2,
    spreadsheetId,
    garments,
    weeks,
    wearEvents,
    preferences,
    tombstones,
  };
}

export async function writeCloudSnapshotToSheets(
  accessToken: string,
  spreadsheetId: string,
  snapshot: CloudSnapshot,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  await googleJson(
    `${SHEETS_API_URL}/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: [
          `${SHEET_TABS.garments}!A1:U`,
          `${SHEET_TABS.weeks}!A1:C`,
          `${SHEET_TABS.wearEvents}!A1:H`,
          `${SHEET_TABS.preferences}!A1:C`,
          `${SHEET_TABS.tombstones}!A1:C`,
        ],
      }),
    },
    fetchImpl
  );

  const garmentValues = [
    GARMENT_HEADERS,
    ...snapshot.garments.map((g) => [
      g.id,
      g.name,
      g.category,
      g.colorHex,
      g.colorName,
      g.undertone,
      g.fabric,
      g.fit,
      g.pattern,
      g.vibe,
      g.notes,
      g.width,
      g.height,
      g.cutoutStatus,
      g.imageHash ?? '',
      g.driveFileId ?? '',
      g.thumbDriveFileId ?? '',
      g.wearCount,
      g.lastWornAt ?? '',
      g.createdAt,
      g.updatedAt,
    ]),
  ];

  const weekValues = [
    WEEK_HEADERS,
    ...snapshot.weeks.map((w) => [w.weekStart, JSON.stringify(w.days), w.updatedAt]),
  ];

  const wearValues = [
    WEAR_HEADERS,
    ...snapshot.wearEvents.map((e) => [
      e.id,
      e.dateKey,
      e.wornAt,
      e.topId,
      e.bottomId,
      e.topName,
      e.bottomName,
      e.weekStart ?? '',
    ]),
  ];

  const pref = snapshot.preferences ?? DEFAULT_SETTINGS;
  const prefTs = pref.updatedAt ?? Date.now();
  const prefValues = [
    PREF_HEADERS,
    ['onboardingComplete', String(Boolean(pref.onboardingComplete)), prefTs],
    ['allowVisionTagging', String(Boolean(pref.allowVisionTagging)), prefTs],
    ['selectedTopId', pref.selectedTopId ?? '', prefTs],
    ['selectedBottomId', pref.selectedBottomId ?? '', prefTs],
    ['topLocked', String(Boolean(pref.topLocked)), prefTs],
    ['bottomLocked', String(Boolean(pref.bottomLocked)), prefTs],
  ];

  const tombstoneValues = [
    TOMBSTONE_HEADERS,
    ...snapshot.tombstones.map((t) => [t.id, t.entityType, t.deletedAt]),
  ];

  await googleJson(
    `${SHEETS_API_URL}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: [
          { range: `${SHEET_TABS.garments}!A1`, values: garmentValues },
          { range: `${SHEET_TABS.weeks}!A1`, values: weekValues },
          { range: `${SHEET_TABS.wearEvents}!A1`, values: wearValues },
          { range: `${SHEET_TABS.preferences}!A1`, values: prefValues },
          { range: `${SHEET_TABS.tombstones}!A1`, values: tombstoneValues },
        ],
      }),
    },
    fetchImpl
  );
}
