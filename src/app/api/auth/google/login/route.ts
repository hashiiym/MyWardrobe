import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  OAUTH_TX_COOKIE,
  encryptSessionPayload,
  isHttpsRequest,
} from '@/lib/cloud/cryptoSession';
import {
  buildGoogleAuthUrl,
  createPkcePair,
  isGoogleOAuthConfigured,
  resolveRequestOrigin,
} from '@/lib/cloud/googleOAuth';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const origin = resolveRequestOrigin(request);
  const url = new URL(request.url);
  const rawReturnTo = url.searchParams.get('returnTo') || '/settings';
  const returnTo = rawReturnTo.startsWith('/') && !rawReturnTo.startsWith('//')
    ? rawReturnTo
    : '/settings';

  if (!isGoogleOAuthConfigured()) {
    const redirectUrl = new URL(returnTo, origin);
    redirectUrl.searchParams.set('cloudError', 'google_not_configured');
    return NextResponse.redirect(redirectUrl);
  }

  const state = crypto.randomBytes(24).toString('base64url');
  const { codeVerifier, codeChallenge } = createPkcePair();
  const redirectUri = `${origin}/api/auth/google/callback`;

  const authUrl = buildGoogleAuthUrl({
    redirectUri,
    state,
    codeChallenge,
  });

  const response = NextResponse.redirect(authUrl);
  response.cookies.set(
    OAUTH_TX_COOKIE,
    encryptSessionPayload({
      state,
      codeVerifier,
      returnTo,
      createdAt: Date.now(),
    }),
    {
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttpsRequest(request),
      path: '/',
      maxAge: 600,
    }
  );
  return response;
}
