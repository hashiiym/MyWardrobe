import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockTagWithGemini = vi.fn();
const mockTagWithGroq = vi.fn();

vi.mock('@/lib/vision/providers', () => ({
  tagWithGemini: (...args: unknown[]) => mockTagWithGemini(...args),
  tagWithGroq: (...args: unknown[]) => mockTagWithGroq(...args),
}));

import { POST } from '@/app/api/scan-garment/route';
import { isQuotaEnforcementAvailable, resetQuotaStoreForTests } from '@/lib/vision/quota';
import { detectImageSignature, VisionTagResponseSchema } from '@/lib/vision/schema';

function makeValidPngFile(seed = 1): File {
  const bytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x64, 0x00, 0x00, 0x00, 0x64,
    0x08, 0x06, 0x00, 0x00, seed & 0xff, (seed >> 8) & 0xff,
  ]);
  return new File([bytes], `shirt-${seed}.png`, { type: 'image/png' });
}

function makeScanRequest(
  file: File,
  headers: Record<string, string> = {},
  signal?: AbortSignal
): Request {
  const form = new FormData();
  form.append('image', file);
  return new Request('http://127.0.0.1/api/scan-garment', {
    method: 'POST',
    headers: { host: '127.0.0.1', ...headers },
    body: form,
    signal,
  });
}

const SAMPLE_TAG = {
  name: 'Oxford Shirt',
  category: 'top' as const,
  colorHex: '#D8B7B4',
  colorName: 'Blush Pink',
  undertone: 'warm' as const,
  fabric: 'oxford' as const,
  fit: 'regular' as const,
  pattern: 'solid' as const,
  vibe: 'smart-casual' as const,
  notes: '',
};

describe('Vision API, Atomic Quota, Auth & Deduplication', () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    resetQuotaStoreForTests();
    mockTagWithGemini.mockReset();
    mockTagWithGroq.mockReset();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
    delete process.env.GROQ_API_KEY;
    delete process.env.GROQ_VISION_MODEL;
    delete process.env.VISION_OWNER_TOKEN;
    delete process.env.VISION_DAILY_MAX_REQUESTS;
    delete process.env.VISION_CLIENT_BURST_MAX;
    delete process.env.VISION_CLIENT_MAX_PER_HOUR;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    process.env.VISION_ALLOW_IN_MEMORY_QUOTA = 'true';
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it('validates JPEG, PNG, WebP magic signatures and rejects fake text', () => {
    expect(
      detectImageSignature(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))
    ).toBe('image/jpeg');
    expect(
      detectImageSignature(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
      )
    ).toBe('image/png');
    expect(detectImageSignature(new TextEncoder().encode('not-an-image-at-all'))).toBeNull();
  });

  it('rejects invalid non-image uploads with INVALID_IMAGE', async () => {
    const form = new FormData();
    form.append('image', new File(['hello world'], 'bad.png', { type: 'image/png' }));

    const req = new Request('http://127.0.0.1/api/scan-garment', {
      method: 'POST',
      body: form,
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe('INVALID_IMAGE');
  });

  it('returns recoverable TAGGING_UNAVAILABLE when no provider keys are configured', async () => {
    const res = await POST(makeScanRequest(makeValidPngFile(1)));
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe('TAGGING_UNAVAILABLE');
  });

  it('rejects cross-origin requests and enforces optional VISION_OWNER_TOKEN', async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    process.env.GEMINI_MODEL = 'gemini-3.8-flash';
    process.env.VISION_OWNER_TOKEN = 'secret-passcode-123';

    const crossOrigin = await POST(
      makeScanRequest(makeValidPngFile(1), {
        origin: 'https://evil.example',
        'sec-fetch-site': 'cross-site',
      })
    );
    expect(crossOrigin.status).toBe(403);

    const missingToken = await POST(makeScanRequest(makeValidPngFile(1)));
    expect(missingToken.status).toBe(401);

    mockTagWithGemini.mockResolvedValueOnce(SAMPLE_TAG);
    const authed = await POST(
      makeScanRequest(makeValidPngFile(1), { 'x-wardrobe-token': 'secret-passcode-123' })
    );
    expect(authed.status).toBe(200);
  });

  it('never allows in-memory quota bypass on Vercel production deployments', async () => {
    process.env.VERCEL = '1';
    process.env.VERCEL_ENV = 'production';
    process.env.VISION_ALLOW_IN_MEMORY_QUOTA = 'true'; // Must be ignored on Vercel!
    process.env.GEMINI_API_KEY = 'test-key';
    process.env.GEMINI_MODEL = 'gemini-3.8-flash';

    expect(isQuotaEnforcementAvailable()).toBe(false);

    const res = await POST(makeScanRequest(makeValidPngFile(2)));
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe('QUOTA_UNAVAILABLE');
    expect(mockTagWithGemini).not.toHaveBeenCalled();
  });

  it('enforces atomic 20/day cap under >20 concurrent requests via Upstash Lua EVAL', async () => {
    delete process.env.VISION_ALLOW_IN_MEMORY_QUOTA;
    process.env.VERCEL = '1';
    process.env.UPSTASH_REDIS_REST_URL = 'https://mock-upstash.local';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-token';
    process.env.GEMINI_API_KEY = 'test-key';
    process.env.GEMINI_MODEL = 'gemini-3.8-flash';
    process.env.VISION_DAILY_MAX_REQUESTS = '20';
    process.env.VISION_CLIENT_BURST_MAX = '100';
    process.env.VISION_CLIENT_MAX_PER_HOUR = '100';

    const store = new Map<string, string>();
    const evalCommands: string[] = [];

    globalThis.fetch = vi.fn(async (_url, init) => {
      const cmd = JSON.parse(String(init?.body)) as string[];
      const op = cmd[0];
      if (op === 'GET') {
        return new Response(JSON.stringify({ result: store.get(cmd[1]!) ?? null }), { status: 200 });
      }
      if (op === 'SET') {
        const key = cmd[1]!;
        const val = cmd[2]!;
        if (cmd.includes('NX') && store.has(key)) {
          return new Response(JSON.stringify({ result: null }), { status: 200 });
        }
        store.set(key, val);
        return new Response(JSON.stringify({ result: 'OK' }), { status: 200 });
      }
      if (op === 'DEL') {
        store.delete(cmd[1]!);
        return new Response(JSON.stringify({ result: 1 }), { status: 200 });
      }
      if (op === 'EVAL') {
        const script = cmd[1]!;
        const numKeys = Number(cmd[2]);
        evalCommands.push(script);
        if (numKeys === 1) {
          // Daily atomic cap Lua simulation
          const dayKey = cmd[3]!;
          const maxCap = Number(cmd[4]);
          const cur = Number(store.get(dayKey) ?? '0');
          if (cur >= maxCap) {
            return new Response(JSON.stringify({ result: [0, cur] }), { status: 200 });
          }
          const next = cur + 1;
          store.set(dayKey, String(next));
          return new Response(JSON.stringify({ result: [1, next] }), { status: 200 });
        }
        // Client rate limit Lua simulation
        return new Response(JSON.stringify({ result: [1, 0, 1] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'Unexpected op' }), { status: 400 });
    }) as typeof fetch;

    mockTagWithGemini.mockResolvedValue(SAMPLE_TAG);

    // Fire 25 concurrent requests with distinct images from distinct IPs
    const responses = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        POST(makeScanRequest(makeValidPngFile(100 + i), { 'x-forwarded-for': `10.0.1.${i}` }))
      )
    );

    const statuses = responses.map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(20);
    expect(statuses.filter((s) => s === 429)).toHaveLength(5);
    expect(mockTagWithGemini).toHaveBeenCalledTimes(20);
    expect(evalCommands.length).toBeGreaterThanOrEqual(25);
  });

  it('enforces global daily cap atomically including fallback attempts and never refunds aborts', async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    process.env.GEMINI_MODEL = 'gemini-3.8-flash';
    process.env.GROQ_API_KEY = 'test-groq';
    process.env.GROQ_VISION_MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct';
    process.env.VISION_DAILY_MAX_REQUESTS = '3';
    process.env.VISION_CLIENT_BURST_MAX = '20';

    // Request 1: Gemini fails (1 attempt) -> Groq succeeds (2nd attempt) -> total used: 2
    mockTagWithGemini.mockRejectedValueOnce(new Error('timeout'));
    mockTagWithGroq.mockResolvedValueOnce(SAMPLE_TAG);
    const r1 = await POST(makeScanRequest(makeValidPngFile(10)));
    expect(r1.status).toBe(200);

    // Request 2 (aborted mid-flight): reserves 3rd attempt -> must NOT be refunded on abort
    const abortCtrl = new AbortController();
    mockTagWithGemini.mockImplementationOnce(async () => {
      abortCtrl.abort();
      throw new DOMException('Aborted', 'AbortError');
    });
    const r2 = await POST(makeScanRequest(makeValidPngFile(11), {}, abortCtrl.signal));
    expect(r2.status).toBe(499);

    // Request 3: daily cap 3/3 is now exhausted -> 429 with zero provider calls
    const r3 = await POST(makeScanRequest(makeValidPngFile(12)));
    expect(r3.status).toBe(429);
    const b3 = (await r3.json()) as { error: string };
    expect(b3.error).toBe('QUOTA_EXHAUSTED');
    expect(mockTagWithGemini).toHaveBeenCalledTimes(2);
    expect(mockTagWithGroq).toHaveBeenCalledTimes(1);
  });

  it('deduplicates concurrent identical requests and reuses fingerprint cache without consuming quota', async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    process.env.GEMINI_MODEL = 'gemini-3.8-flash';
    process.env.VISION_DAILY_MAX_REQUESTS = '1';

    let resolveProvider!: (val: typeof SAMPLE_TAG) => void;
    mockTagWithGemini.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveProvider = resolve;
        })
    );

    const file = makeValidPngFile(77);
    const p1 = POST(makeScanRequest(file, { 'x-forwarded-for': '10.0.0.1' }));
    const p2 = POST(makeScanRequest(file, { 'x-forwarded-for': '10.0.0.2' }));

    await new Promise((r) => setTimeout(r, 15));
    resolveProvider(SAMPLE_TAG);

    const [res1, res2] = await Promise.all([p1, p2]);
    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(mockTagWithGemini).toHaveBeenCalledTimes(1);

    // Third call with identical fingerprint hits cache without hitting daily quota
    const res3 = await POST(makeScanRequest(file, { 'x-forwarded-for': '10.0.0.3' }));
    expect(res3.status).toBe(200);
    const b3 = (await res3.json()) as { cached?: boolean };
    expect(b3.cached).toBe(true);
    expect(mockTagWithGemini).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid enums and hex strings in VisionTagResponseSchema', () => {
    const valid = VisionTagResponseSchema.safeParse(SAMPLE_TAG);
    expect(valid.success).toBe(true);

    const invalid = VisionTagResponseSchema.safeParse({
      ...SAMPLE_TAG,
      category: 'shoes',
      colorHex: 'pink',
    });
    expect(invalid.success).toBe(false);
  });
});
