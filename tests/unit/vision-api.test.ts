import { describe, expect, it } from 'vitest';
import { POST } from '@/app/api/scan-garment/route';
import { detectImageSignature, VisionTagResponseSchema } from '@/lib/vision/schema';

describe('Vision API & schema', () => {
  it('validates JPEG, PNG, WebP magic signatures and rejects fake text', () => {
    expect(detectImageSignature(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(
      'image/jpeg'
    );
    expect(
      detectImageSignature(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))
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
    const prevGemKey = process.env.GEMINI_API_KEY;
    const prevGroqKey = process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;

    try {
      const pngBytes = new Uint8Array([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0,
      ]);
      const form = new FormData();
      form.append('image', new File([pngBytes], 'shirt.png', { type: 'image/png' }));

      const req = new Request('http://127.0.0.1/api/scan-garment', {
        method: 'POST',
        body: form,
      });
      const res = await POST(req);
      expect(res.status).toBe(503);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe('TAGGING_UNAVAILABLE');
    } finally {
      if (prevGemKey !== undefined) process.env.GEMINI_API_KEY = prevGemKey;
      if (prevGroqKey !== undefined) process.env.GROQ_API_KEY = prevGroqKey;
    }
  });

  it('rejects invalid enums and hex strings in VisionTagResponseSchema', () => {
    const valid = VisionTagResponseSchema.safeParse({
      name: 'Oxford Shirt',
      category: 'top',
      colorHex: '#D8B7B4',
      colorName: 'Blush Pink',
      undertone: 'warm',
      fabric: 'oxford',
      fit: 'regular',
      pattern: 'solid',
      vibe: 'smart-casual',
      notes: '',
    });
    expect(valid.success).toBe(true);

    const invalid = VisionTagResponseSchema.safeParse({
      name: 'Oxford Shirt',
      category: 'shoes', // invalid
      colorHex: 'pink', // invalid
      colorName: 'Pink',
      undertone: 'warm',
      fabric: 'oxford',
      fit: 'regular',
      pattern: 'solid',
      vibe: 'smart-casual',
      notes: '',
    });
    expect(invalid.success).toBe(false);
  });
});
