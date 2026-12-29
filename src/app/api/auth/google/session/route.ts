import { NextResponse } from 'next/server';
import {
  attachEncryptedCloudSessionCookie,
  isGoogleOAuthConfigured,
  resolveValidGoogleSession,
} from '@/lib/cloud/googleOAuth';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const configured = isGoogleOAuthConfigured();
  if (!configured) {
    return NextResponse.json({
      configured: false,
      authenticated: false,
      provider: 'google-workspace',
    });
  }

  const { session, didRefresh } = await resolveValidGoogleSession(request);
  if (!session) {
    return NextResponse.json({
      configured: true,
      authenticated: false,
      provider: 'google-workspace',
    });
  }

  const response = NextResponse.json({
    configured: true,
    authenticated: true,
    provider: 'google-workspace',
    user: session.user,
    spreadsheetId: session.spreadsheetId ?? null,
  });

  if (didRefresh) {
    attachEncryptedCloudSessionCookie(response, session, request);
  }
  return response;
}
