import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;

export const CLOUD_SESSION_COOKIE = 'mw_cloud_session';
export const OAUTH_TX_COOKIE = 'mw_oauth_tx';

function deriveAesKey(): Buffer | null {
  const rawSecret =
    process.env.CLOUD_SESSION_SECRET?.trim() || process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!rawSecret) return null;
  return crypto.createHash('sha256').update(`my-wardrobe-cloud:${rawSecret}`).digest();
}

export function encryptSessionPayload(data: unknown, overrideSecret?: string): string {
  const key = overrideSecret
    ? crypto.createHash('sha256').update(`my-wardrobe-cloud:${overrideSecret}`).digest()
    : deriveAesKey();
  if (!key) {
    throw new Error('Server session encryption secret is not configured.');
  }

  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const json = Buffer.from(JSON.stringify(data), 'utf8');
  const encrypted = Buffer.concat([cipher.update(json), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${authTag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptSessionPayload<T>(token: string | undefined, overrideSecret?: string): T | null {
  if (!token) return null;
  const key = overrideSecret
    ? crypto.createHash('sha256').update(`my-wardrobe-cloud:${overrideSecret}`).digest()
    : deriveAesKey();
  if (!key) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const iv = Buffer.from(parts[0]!, 'base64url');
    const authTag = Buffer.from(parts[1]!, 'base64url');
    const ciphertext = Buffer.from(parts[2]!, 'base64url');
    if (iv.length !== IV_BYTES || authTag.length !== 16 || ciphertext.length === 0) {
      return null;
    }

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    return JSON.parse(plain) as T;
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (name) {
      out[name] = decodeURIComponent(val);
    }
  }
  return out;
}

export function isHttpsRequest(request: Request): boolean {
  const proto = request.headers.get('x-forwarded-proto');
  if (proto) return proto.split(',')[0]?.trim().toLowerCase() === 'https';
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function isCloudSameOriginAllowed(request: Request): boolean {
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'same-site' && fetchSite !== 'none') {
    return false;
  }

  const origin = request.headers.get('origin');
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      const reqHost = request.headers.get('x-forwarded-host') || request.headers.get('host');
      if (reqHost && originHost !== reqHost) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}
