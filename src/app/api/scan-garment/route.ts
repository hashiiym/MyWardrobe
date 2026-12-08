import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { detectImageSignature, MAX_VISION_PAYLOAD_BYTES } from '@/lib/vision/schema';
import { tagWithGemini, tagWithGroq } from '@/lib/vision/providers';
import {
  checkAndIncrementClientLimits,
  coalesceInFlightTagging,
  computeImageFingerprint,
  getCachedTagByFingerprint,
  hashClientIdentifier,
  isQuotaEnforcementAvailable,
  reserveGlobalProviderAttempt,
  storeTagByFingerprint,
} from '@/lib/vision/quota';
import { emitVisionDiagnostic } from '@/lib/vision/diagnostics';

export const runtime = 'nodejs';

class QuotaExhaustedError extends Error {
  constructor() {
    super('Daily automatic tagging quota reached.');
    this.name = 'QuotaExhaustedError';
  }
}

class ProvidersUnavailableError extends Error {
  constructor() {
    super('Automatic tagging failed on configured providers.');
    this.name = 'ProvidersUnavailableError';
  }
}

function isOriginAllowed(request: Request): boolean {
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

function verifyOwnerTokenIfConfigured(request: Request): boolean {
  const expected = process.env.VISION_OWNER_TOKEN?.trim();
  if (!expected) return true;

  const headerToken = request.headers.get('x-wardrobe-token')?.trim();
  const authHeader = request.headers.get('authorization')?.trim();
  const bearer = authHeader?.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : undefined;
  const provided = headerToken || bearer;
  if (!provided) return false;

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export async function POST(request: Request) {
  const startedAt = Date.now();

  if (!isOriginAllowed(request)) {
    emitVisionDiagnostic({ event: 'auth_rejected', status: 403, errorCode: 'FORBIDDEN_ORIGIN' });
    return NextResponse.json(
      { error: 'FORBIDDEN_ORIGIN', message: 'Cross-origin tagging requests are not permitted.' },
      { status: 403 }
    );
  }

  if (!verifyOwnerTokenIfConfigured(request)) {
    emitVisionDiagnostic({ event: 'auth_rejected', status: 401, errorCode: 'OWNER_AUTH_REQUIRED' });
    return NextResponse.json(
      {
        error: 'OWNER_AUTH_REQUIRED',
        message: 'Owner passcode required for automatic tagging. You can enter details manually.',
      },
      { status: 401 }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: 'INVALID_IMAGE', message: 'Expected multipart/form-data upload.' },
      { status: 400 }
    );
  }

  const fileEntry = formData.get('image');
  if (!(fileEntry instanceof File)) {
    return NextResponse.json(
      { error: 'INVALID_IMAGE', message: 'Image file is required.' },
      { status: 400 }
    );
  }

  if (fileEntry.size === 0 || fileEntry.size > MAX_VISION_PAYLOAD_BYTES) {
    return NextResponse.json(
      {
        error: 'INVALID_IMAGE',
        message: 'Image must be non-empty and at most 2 MB for tagging.',
      },
      { status: 400 }
    );
  }

  const buffer = new Uint8Array(await fileEntry.arrayBuffer());
  const detectedMime = detectImageSignature(buffer);
  if (!detectedMime) {
    return NextResponse.json(
      {
        error: 'INVALID_IMAGE',
        message: 'Unsupported or corrupted image data. Use JPEG, PNG, or WebP.',
      },
      { status: 400 }
    );
  }

  const categoryHintRaw = formData.get('categoryHint');
  const categoryHint =
    typeof categoryHintRaw === 'string' && (categoryHintRaw === 'top' || categoryHintRaw === 'bottom')
      ? categoryHintRaw
      : null;

  const geminiConfigured = Boolean(
    process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_MODEL?.trim()
  );
  const groqConfigured = Boolean(
    process.env.GROQ_API_KEY?.trim() && process.env.GROQ_VISION_MODEL?.trim()
  );

  if (!geminiConfigured && !groqConfigured) {
    return NextResponse.json(
      {
        error: 'TAGGING_UNAVAILABLE',
        message: 'Automatic tagging is not configured on this server. Enter details manually.',
      },
      { status: 503 }
    );
  }

  // Fail closed in deployed environments if distributed quota enforcement is unavailable
  if (!isQuotaEnforcementAvailable()) {
    emitVisionDiagnostic({
      event: 'quota_blocked',
      status: 503,
      errorCode: 'QUOTA_UNAVAILABLE',
    });
    return NextResponse.json(
      {
        error: 'QUOTA_UNAVAILABLE',
        message: 'Automatic tagging quota service is unavailable. Please enter details manually.',
      },
      { status: 503 }
    );
  }

  const fingerprint = computeImageFingerprint(buffer, categoryHint);

  // Reuse cached fingerprint result before counting client/global quota
  const cached = await getCachedTagByFingerprint(fingerprint);
  if (cached) {
    emitVisionDiagnostic({
      event: 'cache_hit',
      status: 200,
      latencyMs: Date.now() - startedAt,
    });
    return NextResponse.json({ tags: cached, provider: 'cache', cached: true }, { status: 200 });
  }

  const rawIp =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'local';
  const clientHash = hashClientIdentifier(rawIp);

  try {
    const clientLimit = await checkAndIncrementClientLimits(clientHash);
    if (!clientLimit.allowed) {
      emitVisionDiagnostic({ event: 'quota_blocked', status: 429, errorCode: 'RATE_LIMITED' });
      return NextResponse.json(
        {
          error: 'RATE_LIMITED',
          message: 'Too many tagging requests from this device. Please enter details manually.',
        },
        {
          status: 429,
          headers: clientLimit.retryAfterSeconds
            ? { 'Retry-After': String(clientLimit.retryAfterSeconds) }
            : undefined,
        }
      );
    }
  } catch {
    emitVisionDiagnostic({ event: 'quota_blocked', status: 503, errorCode: 'QUOTA_UNAVAILABLE' });
    return NextResponse.json(
      {
        error: 'QUOTA_UNAVAILABLE',
        message: 'Automatic tagging quota service is unavailable. Please enter details manually.',
      },
      { status: 503 }
    );
  }

  const base64 = Buffer.from(buffer).toString('base64');

  try {
    const { result, deduped } = await coalesceInFlightTagging(fingerprint, async () => {
      if (request.signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      if (geminiConfigured) {
        const reservation = await reserveGlobalProviderAttempt();
        if (!reservation.allowed) {
          throw new QuotaExhaustedError();
        }
        emitVisionDiagnostic({
          event: 'provider_attempt',
          provider: 'gemini',
          remainingDailyQuota: reservation.remaining,
        });
        try {
          const tags = await tagWithGemini({
            base64,
            mimeType: detectedMime,
            categoryHint,
            signal: request.signal,
          });
          await storeTagByFingerprint(fingerprint, tags);
          emitVisionDiagnostic({
            event: 'provider_success',
            provider: 'gemini',
            status: 200,
            remainingDailyQuota: reservation.remaining,
            latencyMs: Date.now() - startedAt,
          });
          return { tags, provider: 'gemini' as const };
        } catch (err) {
          if (request.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
            throw err;
          }
          emitVisionDiagnostic({
            event: 'provider_failure',
            provider: 'gemini',
            errorCode: err instanceof Error ? err.message.slice(0, 48) : 'GEMINI_ERROR',
            remainingDailyQuota: reservation.remaining,
          });
        }
      }

      if (groqConfigured) {
        if (request.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const reservation = await reserveGlobalProviderAttempt();
        if (!reservation.allowed) {
          throw new QuotaExhaustedError();
        }
        emitVisionDiagnostic({
          event: 'provider_attempt',
          provider: 'groq',
          remainingDailyQuota: reservation.remaining,
        });
        try {
          const tags = await tagWithGroq({
            base64,
            mimeType: detectedMime,
            categoryHint,
            signal: request.signal,
          });
          await storeTagByFingerprint(fingerprint, tags);
          emitVisionDiagnostic({
            event: 'provider_success',
            provider: 'groq',
            status: 200,
            remainingDailyQuota: reservation.remaining,
            latencyMs: Date.now() - startedAt,
          });
          return { tags, provider: 'groq' as const };
        } catch (err) {
          if (request.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
            throw err;
          }
          emitVisionDiagnostic({
            event: 'provider_failure',
            provider: 'groq',
            errorCode: err instanceof Error ? err.message.slice(0, 48) : 'GROQ_ERROR',
            remainingDailyQuota: reservation.remaining,
          });
        }
      }

      throw new ProvidersUnavailableError();
    });

    if (deduped) {
      emitVisionDiagnostic({
        event: 'deduped_inflight',
        provider: result.provider,
        status: 200,
      });
    }

    return NextResponse.json(
      { tags: result.tags, provider: result.provider, deduped },
      { status: 200 }
    );
  } catch (err) {
    if (request.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      emitVisionDiagnostic({ event: 'request_aborted', status: 499 });
      return NextResponse.json(
        { error: 'REQUEST_CANCELLED', message: 'Tagging request was cancelled.' },
        { status: 499 }
      );
    }

    if (err instanceof QuotaExhaustedError) {
      emitVisionDiagnostic({ event: 'quota_blocked', status: 429, errorCode: 'QUOTA_EXHAUSTED' });
      return NextResponse.json(
        {
          error: 'QUOTA_EXHAUSTED',
          message:
            'Daily automatic tagging quota (20/day) reached. Please enter garment details manually.',
        },
        { status: 429 }
      );
    }

    if (err instanceof ProvidersUnavailableError) {
      return NextResponse.json(
        {
          error: 'TAGGING_UNAVAILABLE',
          message: 'Could not extract garment details automatically. Please review manually.',
        },
        { status: 502 }
      );
    }

    emitVisionDiagnostic({ event: 'quota_blocked', status: 503, errorCode: 'QUOTA_UNAVAILABLE' });
    return NextResponse.json(
      {
        error: 'QUOTA_UNAVAILABLE',
        message: 'Automatic tagging quota service is unavailable. Please enter details manually.',
      },
      { status: 503 }
    );
  }
}
