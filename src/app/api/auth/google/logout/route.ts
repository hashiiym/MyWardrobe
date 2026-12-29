import { NextResponse } from 'next/server';
import {
  CLOUD_SESSION_COOKIE,
  OAUTH_TX_COOKIE,
  isCloudSameOriginAllowed,
} from '@/lib/cloud/cryptoSession';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (!isCloudSameOriginAllowed(request)) {
    return NextResponse.json(
      { error: 'FORBIDDEN_ORIGIN', message: 'Cross-origin sign-out rejected.' },
      { status: 403 }
    );
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.delete(CLOUD_SESSION_COOKIE);
  response.cookies.delete(OAUTH_TX_COOKIE);
  return response;
}
