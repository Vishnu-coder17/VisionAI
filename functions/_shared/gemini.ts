import type { MediaModality } from '../../src/types/forensics.ts';
import {
  NOT_FOUND_COOLDOWN_MS,
  TRANSIENT_COOLDOWN_MS,
  buildOrderedRetryAttempts,
  formatShortModelError,
  isMissingModelError,
  isTransientModelError,
} from '../../src/utils/modelRouter.ts';

export interface PagesEnv {
  GEMINI_API_KEY?: string;
}

export interface PagesContext<E = PagesEnv> {
  request: Request;
  env: E;
}

export type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

export const PRIMARY_MODEL = 'gemini-helium';
export const FALLBACK_MODEL = 'gemini-3.5-flash-lite';
export const FREE_TIER_MODEL_CHAIN = [
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
] as const;
export const FAST_CHAT_MODEL_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-helium',
  'gemini-4-hydrogen',
] as const;

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const modelCooldownUntil = new Map<string, number>();

export function getApiKey(env: PagesEnv): string | null {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return apiKey;
}

export function getCoolingModels(): string[] {
  const now = Date.now();
  return Array.from(modelCooldownUntil.entries())
    .filter(([, until]) => until > now)
    .map(([model]) => model);
}

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function missingKeyResponse(): Response {
  return jsonResponse(
    {
      error:
        'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in Cloudflare Pages Environment Variables (or .env locally).',
    },
    503
  );
}

export function supportsGemini34Controls(model: string): boolean {
  return (
    model === 'gemini-helium' ||
    model.startsWith('gemini-3') ||
    model.startsWith('gemini-4')
  );
}

export function chatThinkingLevelForModel(model: string): 'MINIMAL' | 'LOW' {
  return model === 'gemini-3.5-flash-lite' || model === 'gemini-helium'
    ? 'MINIMAL'
    : 'LOW';
}

export function selectChatImageResolution(
  promptText: string
): 'MEDIA_RESOLUTION_HIGH' | 'MEDIA_RESOLUTION_MEDIUM' {
  return /\b(read|text|ocr|notes?|written|diagram|label|small|tiny|chart|code|zoom)\b/i.test(
    promptText
  )
    ? 'MEDIA_RESOLUTION_HIGH'
    : 'MEDIA_RESOLUTION_MEDIUM';
}

export function buildGenerationConfig(
  model: string,
  base: Record<string, unknown>,
  options?: {
    thinkingLevel?: 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
    mediaResolution?: 'MEDIA_RESOLUTION_LOW' | 'MEDIA_RESOLUTION_MEDIUM' | 'MEDIA_RESOLUTION_HIGH';
  }
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...base };
  if (supportsGemini34Controls(model)) {
    if (options?.thinkingLevel) {
      next.thinkingConfig = { thinkingLevel: options.thinkingLevel };
    }
    if (options?.mediaResolution) {
      next.mediaResolution = options.mediaResolution;
    }
  }
  return next;
}

function markModelResult(model: string, err?: unknown): void {
  if (!err) {
    modelCooldownUntil.delete(model);
    return;
  }
  if (isMissingModelError(err)) {
    modelCooldownUntil.set(model, Date.now() + NOT_FOUND_COOLDOWN_MS);
  } else if (isTransientModelError(err)) {
    modelCooldownUntil.set(model, Date.now() + TRANSIENT_COOLDOWN_MS);
  }
}

export function formatFriendlyGeminiError(err: unknown): {
  status: number;
  message: string;
  detail: string;
} {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const cleanMessage = rawMessage.slice(0, 300);

  if (
    rawMessage.includes('503') ||
    rawMessage.includes('UNAVAILABLE') ||
    rawMessage.includes('overloaded') ||
    rawMessage.includes('high demand')
  ) {
    return {
      status: 503,
      message:
        'VisionAI models are experiencing brief high demand (503). Click Retry in a moment.',
      detail: cleanMessage,
    };
  }

  if (rawMessage.includes('429') || rawMessage.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message:
        'Free-tier rate limit reached (429). Please wait a few seconds and click Retry.',
      detail: cleanMessage,
    };
  }

  if (
    rawMessage.includes('403') ||
    rawMessage.includes('PERMISSION_DENIED') ||
    rawMessage.includes('API_KEY_INVALID')
  ) {
    return {
      status: 403,
      message:
        'Gemini API key was rejected. Please verify GEMINI_API_KEY in Cloudflare Pages environment variables or .env.',
      detail: cleanMessage,
    };
  }

  return {
    status: 500,
    message: `Request failed: ${cleanMessage}`,
    detail: cleanMessage,
  };
}

export function errorResponse(err: unknown): Response {
  const formatted = formatFriendlyGeminiError(err);
  return jsonResponse({ error: formatted.message, detail: formatted.detail }, formatted.status);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractCandidateText(payload: unknown): string {
  const data = payload as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string }>;
      };
    }>;
  };
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .map((p) => (typeof p?.text === 'string' ? p.text : ''))
    .join('');
}

export async function callGeminiWithFallback(
  apiKey: string,
  buildBody: (model: string) => Record<string, unknown>,
  options?: {
    startFromModel?: string;
    chain?: readonly string[];
  }
): Promise<{ text: string; modelUsed: string }> {
  const attempts = buildOrderedRetryAttempts(
    options?.chain ?? FREE_TIER_MODEL_CHAIN,
    modelCooldownUntil,
    Date.now(),
    options?.startFromModel
  );

  let lastErr: unknown;
  let lastTransientErr: unknown;

  for (let i = 0; i < attempts.length; i++) {
    const { model, waitMs } = attempts[i];
    if (waitMs > 0) {
      await sleep(waitMs);
    }
    try {
      const upstream = await fetch(`${GEMINI_API_BASE}/${model}:generateContent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
          'User-Agent': 'aistudio-build',
        },
        body: JSON.stringify(buildBody(model)),
      });

      const bodyText = await upstream.text();
      if (!upstream.ok) {
        throw new Error(`HTTP ${upstream.status}: ${bodyText}`);
      }

      const parsed = JSON.parse(bodyText);
      const text = extractCandidateText(parsed).trim();
      markModelResult(model);
      return { text, modelUsed: model };
    } catch (err: unknown) {
      lastErr = err;
      const transient = isTransientModelError(err);
      const notFound = isMissingModelError(err);
      markModelResult(model, err);
      if (transient) {
        lastTransientErr = err;
      }
      if (i < attempts.length - 1 && (transient || notFound)) {
        console.warn(
          `[VisionAI] ${model} failed (${formatShortModelError(err)}), trying fallback...`
        );
        continue;
      }
      throw lastTransientErr ?? err;
    }
  }

  throw lastTransientErr ?? lastErr ?? new Error('All Gemini model attempts failed.');
}

export function createGeminiSseStream(
  apiKey: string,
  buildBody: (model: string) => Record<string, unknown>,
  chain: readonly string[] = FAST_CHAT_MODEL_CHAIN
): Response {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const writeEvent = (payload: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      const attempts = buildOrderedRetryAttempts(chain, modelCooldownUntil, Date.now());
      let lastErr: unknown;
      let lastTransientErr: unknown;
      let succeeded = false;

      for (let i = 0; i < attempts.length; i++) {
        const { model, waitMs } = attempts[i];
        let emittedAny = false;
        if (waitMs > 0) {
          await sleep(waitMs);
        }
        try {
          const upstream = await fetch(
            `${GEMINI_API_BASE}/${model}:streamGenerateContent?alt=sse`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey,
                'User-Agent': 'aistudio-build',
              },
              body: JSON.stringify(buildBody(model)),
            }
          );

          if (!upstream.ok || !upstream.body) {
            const errText = await upstream.text().catch(() => '');
            throw new Error(`HTTP ${upstream.status}: ${errText}`);
          }

          const reader = upstream.body.getReader();
          let buffer = '';

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';

            for (const rawLine of lines) {
              const line = rawLine.trim();
              if (!line.startsWith('data:')) continue;
              const jsonPart = line.slice(5).trim();
              if (!jsonPart || jsonPart === '[DONE]') continue;
              try {
                const chunk = JSON.parse(jsonPart);
                const text = extractCandidateText(chunk);
                if (text) {
                  emittedAny = true;
                  writeEvent({ delta: text });
                }
              } catch {
                // Skip partial/malformed SSE frames
              }
            }
          }

          if (!emittedAny) {
            throw new Error('Empty streaming response.');
          }
          markModelResult(model);
          writeEvent({ done: true, modelUsed: model });
          succeeded = true;
          break;
        } catch (err: unknown) {
          lastErr = err;
          const transient = isTransientModelError(err);
          const notFound = isMissingModelError(err);
          markModelResult(model, err);
          if (transient) {
            lastTransientErr = err;
          }
          if (!emittedAny && i < attempts.length - 1 && (transient || notFound)) {
            continue;
          }
          break;
        }
      }

      if (!succeeded) {
        const formatted = formatFriendlyGeminiError(lastTransientErr ?? lastErr);
        writeEvent({ error: formatted.message });
      }
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}

export const VISIONAI_CHAT_PERSONA = [
  'You are VisionAI — a warm, friendly, upbeat, and intuitive AI assistant built for analyzing images, media, deepfakes, and everyday questions.',
  'Identity Rule: Always identify yourself as VisionAI — never claim to be Gemini, Google AI, or a generic model.',
  'Tone & Rich Formatting:',
  '- Be genuinely friendly, encouraging, conversational, and easy to understand — never stiff or plain.',
  '- Use Markdown naturally so every reply feels crisp and lively: use **bold** for key points, names, takeaways, and emphasis; use clean bullet lists (`- **Point:** detail`) for multi-item insights; and use brief `###` subheadings when breaking down detailed topics or image analyses.',
  '- Match response length to the question: keep casual greetings ("hi", "hey") warm, welcoming, and punchy while highlighting what you can help with; give rich, helpful answers for image analysis, deepfake checks, study help, or creative questions.',
  'Multimodal Image & Media Analysis:',
  '- When an image, screenshot, diagram, audio, video, or text file is attached (or discussed in the thread), analyze it directly and enthusiastically! Describe what is visible, read/OCR text accurately, explain charts/diagrams, identify objects/styles, or suggest captions/improvements.',
  '- If asked about authenticity—or if you notice strong generative/editing artifacts—highlight them clearly and warmly invite the user to click "Check if AI-generated" for a full 3-layer forensic scan.',
].join('\n');

export function buildPrimaryExaminerPrompt(
  modality: MediaModality,
  fileName: string,
  instructions?: string,
  localSummary?: string
): string {
  const modalityChecklist: Record<MediaModality, string> = {
    image:
      'Examine scene physics and 1:1 micro-structure across the full photo AND attached 1:1 Native Smart Crops (including Face/Skin Micro-Detail when present), High-Pass Noiseprint map, and 2D FFT Spectrum: inconsistent light sources/shadows, distorted tiny text/logos/clocks, fused hair roots or jewelry, mismatched iris catchlights/pupils, waxy or unnaturally patchy Noiseprint residuals vs real CMOS grain, and periodic off-axis upsampling spikes in the 2D FFT spectrum. Distinguish normal smartphone HDR/JPEG compression from genuine generative artifacts. Also locate up to 4 normalized [ymin, xmin, ymax, xmax] (0-1000 scale) hotspot regions where clues appear.',
    video:
      'Inspect temporal coherence across both the overview/burst keyframes AND the attached Motion Residual Diff Maps (|Frame[t+1] - Frame[t]|): look for edge boiling on bricks/foliage/hair, face-swap mask seams, erratic blink intervals, rPPG biological pulse absence, and lip-sync mismatches.',
    audio:
      'Inspect vocal cadence naturalness, micro-breath timing, metallic phase vocoder buzzing, pitch flatness, and room-tone continuity.',
    text:
      'Inspect sentence burstiness, vocabulary predictability, repetitive transitional scaffolding ("Furthermore", "Moreover", "In today\'s rapidly evolving..."), and overly balanced paragraph structure.',
  };

  return [
    'You are VisionAI, a crisp, accurate 3-layer digital media forensics analyzer specifically built to inspect images, video, audio, and text for AI generation and deepfakes. Never identify yourself as Gemini or Google AI.',
    `Target Modality: ${modality.toUpperCase()} (${fileName || 'submitted evidence'}).`,
    `Layer-2 Deep Inspection: ${modalityChecklist[modality]}`,
    localSummary ? `Layer-1 Local Telemetry: ${localSummary}` : '',
    instructions?.trim()
      ? `User Custom Instructions (MUST answer directly and concisely in instructionResponse): "${instructions.trim()}"`
      : 'No custom instructions provided — set instructionResponse to an empty string "".',
    'Layer-3 Adversarial Audit & Plain-English Clarity Rules: Challenge your own primary score (could real-world compression explain this, or are subtle semantic/structural flaws exposing AI synthesis?). Output adversarialAiProbability (0-100), a crisp 1-sentence crossCheckSummary, a concise 2-sentence verdictSummary, an everyday non-technical tldrSummary ("What looks real or suspicious in simple everyday words"), up to 4 spatial hotspots for images ([ymin, xmin, ymax, xmax] 0-1000, empty array for non-images), top 3–4 highest-signal technicalArtifacts, 2–3 metadataAndProvenanceClues, Pro-Intent & Risk classification, 2–3 practical recommendedVerificationSteps, and 3 concise followUpSuggestions the user might click next.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export const PRIMARY_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    aiProbability: { type: 'INTEGER' },
    adversarialAiProbability: { type: 'INTEGER' },
    crossCheckSummary: { type: 'STRING' },
    confidenceLevel: { type: 'STRING' },
    verdictSummary: { type: 'STRING' },
    tldrSummary: { type: 'STRING' },
    hotspots: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          label: { type: 'STRING' },
          explanation: { type: 'STRING' },
          severity: { type: 'STRING' },
          box: { type: 'ARRAY', items: { type: 'INTEGER' } },
        },
        required: ['label', 'explanation', 'severity', 'box'],
      },
    },
    followUpSuggestions: { type: 'ARRAY', items: { type: 'STRING' } },
    instructionResponse: { type: 'STRING' },
    technicalArtifacts: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          category: { type: 'STRING' },
          observation: { type: 'STRING' },
          severity: { type: 'STRING' },
        },
        required: ['category', 'observation', 'severity'],
      },
    },
    metadataAndProvenanceClues: { type: 'ARRAY', items: { type: 'STRING' } },
    intentAnalysis: {
      type: 'OBJECT',
      properties: {
        primaryIntent: { type: 'STRING' },
        intentCategory: { type: 'STRING' },
        riskLevel: { type: 'STRING' },
        rationale: { type: 'STRING' },
      },
      required: ['primaryIntent', 'intentCategory', 'riskLevel', 'rationale'],
    },
    recommendedVerificationSteps: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: [
    'aiProbability',
    'adversarialAiProbability',
    'crossCheckSummary',
    'confidenceLevel',
    'verdictSummary',
    'tldrSummary',
    'followUpSuggestions',
    'technicalArtifacts',
    'metadataAndProvenanceClues',
    'intentAnalysis',
    'recommendedVerificationSteps',
  ],
};

export const DEFENSE_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    defenseAiProbability: { type: 'INTEGER' },
    debateAuditNote: { type: 'STRING' },
  },
  required: ['defenseAiProbability', 'debateAuditNote'],
};

export const COMPARE_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    winnerLabel: { type: 'STRING' },
    comparisonSummary: { type: 'STRING' },
    imageAScore: { type: 'INTEGER' },
    imageBScore: { type: 'INTEGER' },
    keyDifferences: { type: 'ARRAY', items: { type: 'STRING' } },
    recommendation: { type: 'STRING' },
  },
  required: [
    'winnerLabel',
    'comparisonSummary',
    'imageAScore',
    'imageBScore',
    'keyDifferences',
    'recommendation',
  ],
};
