import { GoogleGenAI, Type } from '@google/genai';
import Groq from 'groq-sdk';
import {
  extractJsonObject,
  VisionTagResponseSchema,
  type VisionTagResult,
} from '@/lib/vision/schema';
import {
  FABRIC_OPTIONS,
  FIT_OPTIONS,
  PATTERN_OPTIONS,
  UNDERTONE_OPTIONS,
  VIBE_OPTIONS,
} from '@/types/wardrobe';

const PROVIDER_TIMEOUT_MS = 12000;

function buildTaggingPrompt(categoryHint?: string | null): string {
  const hintLine =
    categoryHint === 'top' || categoryHint === 'bottom'
      ? `Category hint from user: ${categoryHint}.`
      : 'Category must be "top" or "bottom".';

  return [
    'Identify the single clothing garment in this image and return ONLY a compact JSON object.',
    hintLine,
    'Use "unknown" when fabric, fit, pattern, vibe, or undertone cannot be determined reliably.',
    `Allowed values:`,
    `- category: "top" | "bottom"`,
    `- undertone: ${UNDERTONE_OPTIONS.join(' | ')}`,
    `- fabric: ${FABRIC_OPTIONS.join(' | ')}`,
    `- fit: ${FIT_OPTIONS.join(' | ')}`,
    `- pattern: ${PATTERN_OPTIONS.join(' | ')}`,
    `- vibe: ${VIBE_OPTIONS.join(' | ')}`,
    `- colorHex: 6-digit hex like "#D8B7B4"`,
    `- name: concise garment name <= 40 chars`,
    `- colorName: short color name <= 24 chars`,
    `- notes: short styling note <= 80 chars or ""`,
  ].join('\n');
}

function buildCombinedSignal(parentSignal?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(PROVIDER_TIMEOUT_MS);
  if (!parentSignal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([parentSignal, timeoutSignal]);
  }
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (parentSignal.aborted) {
    controller.abort();
  } else {
    parentSignal.addEventListener('abort', onAbort, { once: true });
    timeoutSignal.addEventListener('abort', onAbort, { once: true });
  }
  return controller.signal;
}

export async function tagWithGemini(params: {
  base64: string;
  mimeType: string;
  categoryHint?: string | null;
  signal?: AbortSignal;
}): Promise<VisionTagResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_MODEL?.trim();
  if (!apiKey || !model) {
    throw new Error('GEMINI_NOT_CONFIGURED');
  }

  const abortSignal = buildCombinedSignal(params.signal);
  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: 'user',
        parts: [
          { text: buildTaggingPrompt(params.categoryHint) },
          {
            inlineData: {
              mimeType: params.mimeType,
              data: params.base64,
            },
          },
        ],
      },
    ],
    config: {
      temperature: 0.1,
      maxOutputTokens: 220,
      abortSignal,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          category: { type: Type.STRING, enum: ['top', 'bottom'] },
          colorHex: { type: Type.STRING },
          colorName: { type: Type.STRING },
          undertone: { type: Type.STRING, enum: [...UNDERTONE_OPTIONS] },
          fabric: { type: Type.STRING, enum: [...FABRIC_OPTIONS] },
          fit: { type: Type.STRING, enum: [...FIT_OPTIONS] },
          pattern: { type: Type.STRING, enum: [...PATTERN_OPTIONS] },
          vibe: { type: Type.STRING, enum: [...VIBE_OPTIONS] },
          notes: { type: Type.STRING },
        },
        required: [
          'name',
          'category',
          'colorHex',
          'colorName',
          'undertone',
          'fabric',
          'fit',
          'pattern',
          'vibe',
          'notes',
        ],
      },
    },
  });

  const text = response.text;
  if (!text) throw new Error('EMPTY_GEMINI_RESPONSE');
  const parsed = extractJsonObject(text);
  return VisionTagResponseSchema.parse(parsed);
}

export async function tagWithGroq(params: {
  base64: string;
  mimeType: string;
  categoryHint?: string | null;
  signal?: AbortSignal;
}): Promise<VisionTagResult> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  const model = process.env.GROQ_VISION_MODEL?.trim();
  if (!apiKey || !model) {
    throw new Error('GROQ_NOT_CONFIGURED');
  }

  const signal = buildCombinedSignal(params.signal);
  // maxRetries: 0 ensures every provider attempt is explicitly counted by our quota layer
  const client = new Groq({ apiKey, timeout: PROVIDER_TIMEOUT_MS, maxRetries: 0 });
  const completion = await client.chat.completions.create(
    {
      model,
      temperature: 0.1,
      max_tokens: 220,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: buildTaggingPrompt(params.categoryHint) },
            {
              type: 'image_url',
              image_url: {
                url: `data:${params.mimeType};base64,${params.base64}`,
              },
            },
          ],
        },
      ],
    },
    { signal, maxRetries: 0 }
  );

  const text = completion.choices[0]?.message?.content;
  if (!text) throw new Error('EMPTY_GROQ_RESPONSE');
  const parsed = extractJsonObject(text);
  return VisionTagResponseSchema.parse(parsed);
}
