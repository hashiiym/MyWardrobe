import { NextResponse } from 'next/server';
import { isCloudSameOriginAllowed } from '@/lib/cloud/cryptoSession';
import {
  attachEncryptedCloudSessionCookie,
  resolveValidGoogleSession,
} from '@/lib/cloud/googleOAuth';
import {
  ensureWardrobeSpreadsheet,
  readCloudSnapshotFromSheets,
  writeCloudSnapshotToSheets,
} from '@/lib/cloud/googleSheets';
import { CloudSnapshotSchema } from '@/lib/cloud/types';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  if (!isCloudSameOriginAllowed(request)) {
    return NextResponse.json(
      { error: 'FORBIDDEN_ORIGIN', message: 'Cross-origin request rejected.' },
      { status: 403 }
    );
  }

  const { session, didRefresh } = await resolveValidGoogleSession(request);
  if (!session) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Google sign-in required for cloud sync.' },
      { status: 401 }
    );
  }

  try {
    const spreadsheetId = await ensureWardrobeSpreadsheet(
      session.accessToken,
      session.spreadsheetId
    );
    const snapshot = await readCloudSnapshotFromSheets(session.accessToken, spreadsheetId);

    const response = NextResponse.json(snapshot, { status: 200 });
    if (didRefresh || spreadsheetId !== session.spreadsheetId) {
      attachEncryptedCloudSessionCookie(
        response,
        { ...session, spreadsheetId },
        request
      );
    }
    return response;
  } catch (err) {
    return NextResponse.json(
      {
        error: 'CLOUD_READ_FAILED',
        message: err instanceof Error ? err.message : 'Unable to read Google Sheets database.',
      },
      { status: 502 }
    );
  }
}

export async function PUT(request: Request) {
  if (!isCloudSameOriginAllowed(request)) {
    return NextResponse.json(
      { error: 'FORBIDDEN_ORIGIN', message: 'Cross-origin request rejected.' },
      { status: 403 }
    );
  }

  const { session, didRefresh } = await resolveValidGoogleSession(request);
  if (!session) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Google sign-in required for cloud sync.' },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'INVALID_PAYLOAD', message: 'Expected valid JSON snapshot.' },
      { status: 400 }
    );
  }

  const parsed = CloudSnapshotSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'INVALID_PAYLOAD', message: 'Cloud snapshot failed validation.' },
      { status: 400 }
    );
  }

  try {
    const spreadsheetId = await ensureWardrobeSpreadsheet(
      session.accessToken,
      parsed.data.spreadsheetId || session.spreadsheetId
    );
    await writeCloudSnapshotToSheets(session.accessToken, spreadsheetId, parsed.data);

    const response = NextResponse.json(
      { updatedAt: Date.now(), spreadsheetId },
      { status: 200 }
    );
    if (didRefresh || spreadsheetId !== session.spreadsheetId) {
      attachEncryptedCloudSessionCookie(
        response,
        { ...session, spreadsheetId },
        request
      );
    }
    return response;
  } catch (err) {
    return NextResponse.json(
      {
        error: 'CLOUD_WRITE_FAILED',
        message: err instanceof Error ? err.message : 'Unable to save to Google Sheets.',
      },
      { status: 502 }
    );
  }
}
