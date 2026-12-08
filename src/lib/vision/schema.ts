import { z } from 'zod';
import {
  FABRIC_OPTIONS,
  FIT_OPTIONS,
  PATTERN_OPTIONS,
  UNDERTONE_OPTIONS,
  VIBE_OPTIONS,
} from '@/types/wardrobe';

export const VisionTagResponseSchema = z.object({
  name: z.string().trim().min(1).max(80),
  category: z.enum(['top', 'bottom']),
  colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  colorName: z.string().trim().min(1).max(40),
  undertone: z.enum(UNDERTONE_OPTIONS),
  fabric: z.enum(FABRIC_OPTIONS),
  fit: z.enum(FIT_OPTIONS),
  pattern: z.enum(PATTERN_OPTIONS),
  vibe: z.enum(VIBE_OPTIONS),
  notes: z.string().trim().max(160),
});

export type VisionTagResult = z.infer<typeof VisionTagResponseSchema>;

export const MAX_VISION_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2 MB

export function detectImageSignature(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('No JSON object in provider output.');
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
}
