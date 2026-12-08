import { NextResponse } from 'next/server';
import {
  detectImageSignature,
  MAX_VISION_PAYLOAD_BYTES,
} from '@/lib/vision/schema';
import { tagWithGemini, tagWithGroq } from '@/lib/vision/providers';

export const runtime = 'nodejs';

// Simple per-IP sliding window rate limiter (20 requests / 5 min)
const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX_REQUESTS = 20;
const rateBuckets = new Map<string, number[]>();

function isRateLimited(ipKey: string, now: number): boolean {
  const timestamps = (rateBuckets.get(ipKey) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (timestamps.length >= RATE_MAX_REQUESTS) {
    rateBuckets.set(ipKey, timestamps);
    return true;
  }
  timestamps.push(now);
  rateBuckets.set(ipKey, timestamps);
  return false;
}

export async function POST(request: Request) {
  const ipKey =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'local';

  if (isRateLimited(ipKey, Date.now())) {
    return NextResponse.json(
      {
        error: 'RATE_LIMITED',
        message: 'Too many tagging requests. Please wait a few minutes or enter details manually.',
      },
      { status: 429 }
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

  const base64 = Buffer.from(buffer).toString('base64');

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

  if (geminiConfigured) {
    try {
      const tags = await tagWithGemini({ base64, mimeType: detectedMime, categoryHint });
      return NextResponse.json({ tags, provider: 'gemini' }, { status: 200 });
    } catch {
      // Fall through to Groq if configured; never log image bytes or keys
    }
  }

  if (groqConfigured) {
    try {
      const tags = await tagWithGroq({ base64, mimeType: detectedMime, categoryHint });
      return NextResponse.json({ tags, provider: 'groq' }, { status: 200 });
    } catch {
      // Both providers failed
    }
  }

  return NextResponse.json(
    {
      error: 'TAGGING_UNAVAILABLE',
      message: 'Could not extract garment details automatically. Please review manually.',
    },
    { status: 502 }
  );
}
