import { NextResponse } from 'next/server';
import { isCloudSameOriginAllowed } from '@/lib/cloud/cryptoSession';
import {
  SAFE_DRIVE_FILE_ID,
  deletePrivateDriveMedia,
  downloadPrivateDriveMedia,
} from '@/lib/cloud/googleDrive';
import {
  attachEncryptedCloudSessionCookie,
  resolveValidGoogleSession,
} from '@/lib/cloud/googleOAuth';

export const runtime = 'nodejs';

export async function GET(
  request: Request,
  context: { params: Promise<{ fileId: string }> }
) {
  if (!isCloudSameOriginAllowed(request)) {
    return NextResponse.json({ error: 'FORBIDDEN_ORIGIN' }, { status: 403 });
  }

  const { fileId } = await context.params;
  if (!SAFE_DRIVE_FILE_ID.test(fileId)) {
    return NextResponse.json({ error: 'INVALID_FILE_ID' }, { status: 400 });
  }

  const { session, didRefresh } = await resolveValidGoogleSession(request);
  if (!session) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  try {
    const media = await downloadPrivateDriveMedia(session.accessToken, fileId);
    const response = new NextResponse(media.bytes, {
      status: 200,
      headers: {
        'Content-Type': media.contentType,
        'Cache-Control': 'private, max-age=86400',
      },
    });
    if (didRefresh) {
      attachEncryptedCloudSessionCookie(response, session, request);
    }
    return response;
  } catch (err) {
    return NextResponse.json(
      {
        error: 'DRIVE_DOWNLOAD_FAILED',
        message: err instanceof Error ? err.message : 'Unable to fetch Drive image.',
      },
      { status: 502 }
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ fileId: string }> }
) {
  if (!isCloudSameOriginAllowed(request)) {
    return NextResponse.json({ error: 'FORBIDDEN_ORIGIN' }, { status: 403 });
  }

  const { fileId } = await context.params;
  if (!SAFE_DRIVE_FILE_ID.test(fileId)) {
    return NextResponse.json({ error: 'INVALID_FILE_ID' }, { status: 400 });
  }

  const { session, didRefresh } = await resolveValidGoogleSession(request);
  if (!session) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  await deletePrivateDriveMedia(session.accessToken, fileId);
  const response = NextResponse.json({ deleted: true });
  if (didRefresh) {
    attachEncryptedCloudSessionCookie(response, session, request);
  }
  return response;
}
