'use client';

import type {
  CloudSessionState,
  CloudSnapshot,
  WardrobeCloudAdapter,
} from '@/lib/cloud/types';

export class GoogleWorkspaceClientAdapter implements WardrobeCloudAdapter {
  readonly providerId = 'google-workspace' as const;

  async getSession(): Promise<CloudSessionState> {
    const res = await fetch('/api/auth/google/session', {
      method: 'GET',
      cache: 'no-store',
    });
    if (!res.ok) {
      return { configured: false, authenticated: false, provider: this.providerId };
    }
    return (await res.json()) as CloudSessionState;
  }

  async signOut(): Promise<void> {
    await fetch('/api/auth/google/logout', { method: 'POST' });
  }

  async pullSnapshot(): Promise<CloudSnapshot> {
    const res = await fetch('/api/cloud/state', {
      method: 'GET',
      cache: 'no-store',
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { message?: string } | null;
      throw new Error(err?.message || `Cloud read failed (HTTP ${res.status}).`);
    }
    return (await res.json()) as CloudSnapshot;
  }

  async pushSnapshot(
    snapshot: CloudSnapshot
  ): Promise<{ updatedAt: number; spreadsheetId?: string }> {
    const res = await fetch('/api/cloud/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshot),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { message?: string } | null;
      throw new Error(err?.message || `Cloud save failed (HTTP ${res.status}).`);
    }
    return (await res.json()) as { updatedAt: number; spreadsheetId?: string };
  }

  async uploadMedia(params: {
    garmentId: string;
    kind: 'master' | 'thumb';
    blob: Blob;
    existingFileId?: string;
  }): Promise<{ fileId: string }> {
    const ext = params.blob.type === 'image/png' ? 'png' : 'webp';
    const form = new FormData();
    form.append(
      'file',
      new File([params.blob], `${params.garmentId}-${params.kind}.${ext}`, {
        type: params.blob.type || 'image/webp',
      })
    );
    form.append('garmentId', params.garmentId);
    form.append('kind', params.kind);
    if (params.existingFileId) {
      form.append('existingFileId', params.existingFileId);
    }

    const res = await fetch('/api/cloud/media', {
      method: 'POST',
      body: form,
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { message?: string } | null;
      throw new Error(err?.message || `Drive upload failed (HTTP ${res.status}).`);
    }
    return (await res.json()) as { fileId: string };
  }

  async downloadMedia(fileId: string): Promise<Blob> {
    const res = await fetch(`/api/cloud/media/${encodeURIComponent(fileId)}`, {
      method: 'GET',
    });
    if (!res.ok) {
      throw new Error(`Drive download failed (HTTP ${res.status}).`);
    }
    return await res.blob();
  }

  async deleteMedia(fileId: string): Promise<void> {
    await fetch(`/api/cloud/media/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
    }).catch(() => {});
  }
}

export const defaultCloudAdapter = new GoogleWorkspaceClientAdapter();
