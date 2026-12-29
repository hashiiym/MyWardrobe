import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  OAUTH_TX_COOKIE,
  decryptSessionPayload,
  parseCookieHeader,
} from '@/lib/cloud/cryptoSession';
import {
  attachEncryptedCloudSessionCookie,
  exchangeGoogleCodeForTokens,
  fetchGoogleUserInfo,
  isGoogleOAuthConfigured,
  resolveRequestOrigin,
  type GoogleOAuthTransaction,
} from '@/lib/cloud/googleOAuth';

export const runtime = 'nodejs';

function safeTimingEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

export async function GET(request: Request) {
  const origin = resolveRequestOrigin(request);
  const url = new URL(request.url);
  const errorParam = url.searchParams.get('error');
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');

  const cookies = parseCookieHeader(request.headers.get('cookie'));
  const tx = decryptSessionPayload<GoogleOAuthTransaction>(cookies[OAUTH_TX_COOKIE]);
  const returnTo =
    tx?.returnTo && tx.returnTo.startsWith('/') && !tx.returnTo.startsWith('//')
      ? tx.returnTo
      : '/settings';

  const failRedirect = (reason: string) => {
    const dest = new URL(returnTo, origin);
    dest.searchParams.set('cloudError', reason);
    const res = NextResponse.redirect(dest);
    res.cookies.delete(OAUTH_TX_COOKIE);
    return res;
  };

  if (!isGoogleOAuthConfigured()) {
    return failRedirect('google_not_configured');
  }
  if (errorParam) {
    return failRedirect('access_denied');
  }
  if (!tx || !code || !state || !safeTimingEqual(state, tx.state)) {
    return failRedirect('invalid_oauth_state');
  }
  if (Date.now() - tx.createdAt > 10 * 60 * 1000) {
    return failRedirect('oauth_expired');
  }

  try {
    const redirectUri = `${origin}/api/auth/google/callback`;
    const tokens = await exchangeGoogleCodeForTokens({
      code,
      codeVerifier: tx.codeVerifier,
      redirectUri,
    });
    const user = await fetchGoogleUserInfo(tokens.accessToken);

    const dest = new URL(returnTo, origin);
    dest.searchParams.set('cloud', 'connected');
    const response = NextResponse.redirect(dest);
    response.cookies.delete(OAUTH_TX_COOKIE);
    attachEncryptedCloudSessionCookie(
      response,
      {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt: tokens.expiresAt,
        user,
        spreadsheetId: null,
      },
      request
    );
    return response;
  } catch {
    return failRedirect('token_exchange_failed');
  }
}
