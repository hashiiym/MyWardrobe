const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
export const SAFE_DRIVE_FILE_ID = /^[a-zA-Z0-9_-]{6,128}$/;

export async function uploadPrivateDriveMedia(
  accessToken: string,
  params: {
    fileName: string;
    mimeType: string;
    bytes: Uint8Array;
    garmentId: string;
    kind: 'master' | 'thumb';
    existingFileId?: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<{ fileId: string }> {
  if (params.existingFileId && SAFE_DRIVE_FILE_ID.test(params.existingFileId)) {
    const patchRes = await fetchImpl(
      `${DRIVE_UPLOAD_URL}/${encodeURIComponent(params.existingFileId)}?uploadType=media`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': params.mimeType,
        },
        body: Buffer.from(params.bytes),
      }
    );
    if (patchRes.ok) {
      const patched = (await patchRes.json().catch(() => null)) as { id?: string } | null;
      if (patched?.id) return { fileId: patched.id };
    }
  }

  const boundary = `mw_drive_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const metadata = JSON.stringify({
    name: params.fileName,
    parents: ['appDataFolder'],
    appProperties: {
      app: 'my-wardrobe',
      garmentId: params.garmentId,
      kind: params.kind,
    },
  });

  const headPart = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${params.mimeType}\r\n\r\n`,
    'utf8'
  );
  const tailPart = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  const body = Buffer.concat([headPart, Buffer.from(params.bytes), tailPart]);

  const res = await fetchImpl(`${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  const data = (await res.json().catch(() => null)) as {
    id?: string;
    error?: { message?: string };
  } | null;
  if (!res.ok || !data?.id) {
    throw new Error(data?.error?.message || `Google Drive upload failed (HTTP ${res.status}).`);
  }

  return { fileId: data.id };
}

export async function downloadPrivateDriveMedia(
  accessToken: string,
  fileId: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ bytes: ArrayBuffer; contentType: string }> {
  if (!SAFE_DRIVE_FILE_ID.test(fileId)) {
    throw new Error('Invalid Drive file ID.');
  }

  const res = await fetchImpl(
    `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    throw new Error(`Google Drive download failed (HTTP ${res.status}).`);
  }

  const bytes = await res.arrayBuffer();
  const contentType = res.headers.get('content-type') || 'image/webp';
  return { bytes, contentType };
}

export async function deletePrivateDriveMedia(
  accessToken: string,
  fileId: string,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  if (!SAFE_DRIVE_FILE_ID.test(fileId)) return;
  await fetchImpl(`${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  }).catch(() => {});
}
