import crypto from 'node:crypto';
import type { NextResponse } from 'next/server';
import {
  CLOUD_SESSION_COOKIE,
  decryptSessionPayload,
  encryptSessionPayload,
  isHttpsRequest,
  parseCookieHeader,
} from '@/lib/cloud/cryptoSession';
import type { CloudUserProfile } from '@/lib/cloud/types';

export const GOOGLE_OAUTH_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.appdata',
].join(' ');

export interface GoogleStoredSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user: CloudUserProfile;
  spreadsheetId?: string | null;
}

export interface GoogleOAuthTransaction {
  state: string;
  codeVerifier: string;
  returnTo: string;
  createdAt: number;
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()
  );
}

export function getGoogleOAuthCredentials(): { clientId: string; clientSecret: string } {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error('Google OAuth credentials are not configured on the server.');
  }
  return { clientId, clientSecret };
}

export function resolveRequestOrigin(request: Request): string {
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || request.headers.get('host');
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  if (host) {
    const proto = forwardedProto || (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');
    return `${proto}://${host}`;
  }
  return new URL(request.url).origin;
}

export function createPkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge };
}

export function buildGoogleAuthUrl(params: {
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const { clientId } = getGoogleOAuthCredentials();
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', GOOGLE_OAUTH_SCOPES);
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

export async function exchangeGoogleCodeForTokens(
  params: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<{ accessToken: string; refreshToken: string; expiresAt: number }> {
  const { clientId, clientSecret } = getGoogleOAuthCredentials();
  const body = new URLSearchParams({
    code: params.code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: params.redirectUri,
    grant_type: 'authorization_code',
    code_verifier: params.codeVerifier,
  });

  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = (await res.json().catch(() => null)) as
    | {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
        error_description?: string;
      }
    | null;

  if (!res.ok || !data?.access_token) {
    throw new Error(data?.error_description || data?.error || 'Google OAuth code exchange failed.');
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? '',
    expiresAt: Date.now() + Math.max(60, Number(data.expires_in ?? 3600)) * 1000,
  };
}

export async function refreshGoogleAccessToken(
  refreshToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ accessToken: string; expiresAt: number }> {
  const { clientId, clientSecret } = getGoogleOAuthCredentials();
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });

  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = (await res.json().catch(() => null)) as
    | { access_token?: string; expires_in?: number; error?: string }
    | null;

  if (!res.ok || !data?.access_token) {
    throw new Error(data?.error || 'Google OAuth session expired. Please sign in again.');
  }

  return {
    accessToken: data.access_token,
    expiresAt: Date.now() + Math.max(60, Number(data.expires_in ?? 3600)) * 1000,
  };
}

export async function fetchGoogleUserInfo(
  accessToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<CloudUserProfile> {
  const res = await fetchImpl('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = (await res.json().catch(() => null)) as
    | { email?: string; name?: string; picture?: string }
    | null;

  if (!res.ok || !data?.email) {
    throw new Error('Could not retrieve Google account profile.');
  }

  return {
    email: data.email,
    ...(data.name ? { name: data.name } : {}),
    ...(data.picture ? { picture: data.picture } : {}),
  };
}

export function attachEncryptedCloudSessionCookie(
  response: NextResponse,
  session: GoogleStoredSession,
  request: Request
): void {
  const encrypted = encryptSessionPayload(session);
  response.cookies.set(CLOUD_SESSION_COOKIE, encrypted, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(request),
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function resolveValidGoogleSession(
  request: Request,
  fetchImpl: typeof fetch = fetch
): Promise<{
  session: GoogleStoredSession | null;
  didRefresh: boolean;
}> {
  if (!isGoogleOAuthConfigured()) {
    return { session: null, didRefresh: false };
  }

  const cookies = parseCookieHeader(request.headers.get('cookie'));
  const session = decryptSessionPayload<GoogleStoredSession>(cookies[CLOUD_SESSION_COOKIE]);
  if (!session || !session.accessToken) {
    return { session: null, didRefresh: false };
  }

  if (session.expiresAt - 60_000 > Date.now()) {
    return { session, didRefresh: false };
  }

  if (!session.refreshToken) {
    return { session: null, didRefresh: false };
  }

  try {
    const refreshed = await refreshGoogleAccessToken(session.refreshToken, fetchImpl);
    return {
      session: {
        ...session,
        accessToken: refreshed.accessToken,
        expiresAt: refreshed.expiresAt,
      },
      didRefresh: true,
    };
  } catch {
    return { session: null, didRefresh: false };
  }
}
