import { NextResponse } from 'next/server';
import { isCloudSameOriginAllowed } from '@/lib/cloud/cryptoSession';
import { uploadPrivateDriveMedia } from '@/lib/cloud/googleDrive';
import {
  attachEncryptedCloudSessionCookie,
  resolveValidGoogleSession,
} from '@/lib/cloud/googleOAuth';
import { detectImageSignature } from '@/lib/vision/schema';

export const runtime = 'nodejs';

const MAX_CLOUD_MEDIA_BYTES = 4 * 1024 * 1024; // Fits safely under Vercel serverless 4.5 MB cap

export async function POST(request: Request) {
  if (!isCloudSameOriginAllowed(request)) {
    return NextResponse.json(
      { error: 'FORBIDDEN_ORIGIN', message: 'Cross-origin upload rejected.' },
      { status: 403 }
    );
  }

  const { session, didRefresh } = await resolveValidGoogleSession(request);
  if (!session) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Google sign-in required for Drive uploads.' },
      { status: 401 }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: 'INVALID_UPLOAD', message: 'Expected multipart form-data.' },
      { status: 400 }
    );
  }

  const file = formData.get('file');
  const garmentId = String(formData.get('garmentId') || '').trim();
  const kind = formData.get('kind') === 'thumb' ? 'thumb' : 'master';
  const existingFileId = String(formData.get('existingFileId') || '').trim() || undefined;

  if (!/^[a-zA-Z0-9_-]{1,120}$/.test(garmentId)) {
    return NextResponse.json(
      { error: 'INVALID_GARMENT_ID', message: 'Valid garmentId is required.' },
      { status: 400 }
    );
  }

  if (!(file instanceof File) || file.size === 0 || file.size > MAX_CLOUD_MEDIA_BYTES) {
    return NextResponse.json(
      { error: 'INVALID_IMAGE', message: 'Image must be non-empty and <= 4 MB.' },
      { status: 400 }
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const detectedMime = detectImageSignature(bytes);
  if (!detectedMime) {
    return NextResponse.json(
      { error: 'INVALID_IMAGE', message: 'Image signature must be WebP, PNG, or JPEG.' },
      { status: 400 }
    );
  }

  const ext = detectedMime === 'image/webp' ? 'webp' : detectedMime === 'image/png' ? 'png' : 'jpg';
  try {
    const uploaded = await uploadPrivateDriveMedia(session.accessToken, {
      fileName: `mw-${garmentId}-${kind}.${ext}`,
      mimeType: detectedMime,
      bytes,
      garmentId,
      kind,
      existingFileId,
    });

    const response = NextResponse.json(uploaded, { status: 200 });
    if (didRefresh) {
      attachEncryptedCloudSessionCookie(response, session, request);
    }
    return response;
  } catch (err) {
    return NextResponse.json(
      {
        error: 'DRIVE_UPLOAD_FAILED',
        message: err instanceof Error ? err.message : 'Unable to upload image to Google Drive.',
      },
      { status: 502 }
    );
  }
}
