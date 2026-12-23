import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, MediaResolution, ThinkingLevel, Type } from '@google/genai';
import {
  MAX_UPLOAD_BYTES,
  isValidSha256Hex,
  normalizeResponseLanguage,
  validateComparisonResponse,
  validateGeminiAnalysisResponse,
} from './src/utils/forensics.ts';
import type { MediaModality } from './src/types/forensics.ts';
import {
  NOT_FOUND_COOLDOWN_MS,
  TRANSIENT_COOLDOWN_MS,
  buildOrderedRetryAttempts,
  formatShortModelError,
  isMissingModelError,
  isTransientModelError,
} from './src/utils/modelRouter.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const PRIMARY_MODEL = 'gemini-helium';
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const FREE_TIER_MODEL_CHAIN = [
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
] as const;
const FAST_CHAT_MODEL_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-helium',
  'gemini-4-hydrogen',
] as const;

// Automatically skips temporarily overloaded (503/429) or missing (404) models
const modelCooldownUntil = new Map<string, number>();

function chatThinkingLevelForModel(model: string): ThinkingLevel {
  return model === 'gemini-3.5-flash-lite' || model === 'gemini-helium'
    ? ThinkingLevel.MINIMAL
    : ThinkingLevel.LOW;
}

function selectChatImageResolution(promptText: string): MediaResolution {
  return /\b(read|text|ocr|notes?|written|diagram|label|small|tiny|chart|code|zoom)\b/i.test(
    promptText
  )
    ? MediaResolution.MEDIA_RESOLUTION_HIGH
    : MediaResolution.MEDIA_RESOLUTION_MEDIUM;
}

function supportsGemini34Controls(model: string): boolean {
  return (
    model === 'gemini-helium' ||
    model.startsWith('gemini-3') ||
    model.startsWith('gemini-4')
  );
}

function buildModelConfig<T extends Record<string, unknown>>(
  model: string,
  baseConfig: T,
  options?: {
    thinkingLevel?: ThinkingLevel;
    mediaResolution?: MediaResolution;
  }
): T {
  const next: Record<string, unknown> = { ...baseConfig };
  if (supportsGemini34Controls(model)) {
    if (options?.thinkingLevel) {
      next.thinkingConfig = { thinkingLevel: options.thinkingLevel };
    }
    if (options?.mediaResolution) {
      next.mediaResolution = options.mediaResolution;
    }
  }
  return next as T;
}

interface AnalyzeRequestBody {
  modality: MediaModality;
  fileName?: string;
  mimeType?: string;
  base64Data?: string;
  textContent?: string;
  instructions?: string;
  localSummary?: string;
  localSignalScore?: number | null;
  localNeuralScore?: number | null;
  compressionWarning?: string;
  noiseprintDataUrl?: string;
  fftDataUrl?: string;
  smartCrops?: Array<{ label: string; dataUrl: string }>;
  sha256?: string;
  language?: string;
  provenance?: {
    aiGeneratorSignatures?: string[];
    c2paTool?: string;
    hasC2pa?: boolean;
  };
  videoKeyframes?: Array<{ timestampSeconds: number; dataUrl: string }>;
  motionResiduals?: Array<{ timestampRange: string; dataUrl: string; meanDiff: number }>;
}

interface CompareRequestBody {
  imageA: {
    fileName: string;
    mimeType: string;
    base64Data: string;
    localSummary?: string;
  };
  imageB: {
    fileName: string;
    mimeType: string;
    base64Data: string;
    localSummary?: string;
  };
  instructions?: string;
}

interface FollowUpRequestBody {
  question: string;
  reportSummary: string;
  modality?: MediaModality;
  mimeType?: string;
  base64Data?: string;
  textContent?: string;
  language?: string;
}

interface ChatRequestBody {
  messages: Array<{ role: 'user' | 'model'; text: string }>;
  activeScanSummary?: string;
  language?: string;
  attachment?: {
    mimeType: string;
    base64Data?: string;
    textContent?: string;
    fileName?: string;
  };
}

const SERVER_LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  hi: 'Hindi (Devanagari script)',
  ta: 'Tamil (Tamil script)',
  es: 'Spanish',
};

function buildPrimaryExaminerPrompt(
  modality: MediaModality,
  fileName: string,
  instructions?: string,
  localSummary?: string,
  language?: string
): string {
  const modalityChecklist: Record<MediaModality, string> = {
    image:
      'Examine scene physics and 1:1 micro-structure across the full photo AND attached 1:1 Native Smart Crops (including Face/Skin Micro-Detail when present), High-Pass Noiseprint map, and 2D FFT Spectrum: (1) inconsistent light sources & shadow vectors, (2) mismatched iris catchlights/pupils, (3) hands, fingers, teeth, jewelry & fused hair roots, (4) distorted tiny text/logos/clocks & background vanishing points, (5) waxy or unnaturally patchy Noiseprint residuals vs real CMOS grain, and (6) periodic off-axis upsampling spikes in the 2D FFT spectrum. Distinguish normal smartphone HDR/JPEG compression from genuine generative artifacts. Also locate up to 4 normalized [ymin, xmin, ymax, xmax] (0-1000 scale) hotspot regions where clues appear.',
    video:
      'Inspect temporal coherence across both the overview/burst keyframes AND the attached Motion Residual Diff Maps (|Frame[t+1] - Frame[t]|): look for edge boiling on bricks/foliage/hair, face-swap mask seams, erratic blink intervals, rPPG biological pulse absence, and lip-sync mismatches.',
    audio:
      'Inspect vocal cadence naturalness, micro-breath timing, metallic phase vocoder buzzing, pitch flatness, and room-tone continuity.',
    text:
      'Inspect sentence burstiness, vocabulary predictability, repetitive transitional scaffolding ("Furthermore", "Moreover", "In today\'s rapidly evolving..."), and overly balanced paragraph structure.',
  };

  const langCode = normalizeResponseLanguage(language);
  const langDirective =
    langCode === 'en'
      ? ''
      : `Language Rule: Write verdictSummary, tldrSummary, crossCheckSummary, instructionResponse, technicalArtifacts[].observation, intentAnalysis.rationale, recommendedVerificationSteps, and followUpSuggestions naturally in ${SERVER_LANGUAGE_LABELS[langCode]}. Keep JSON keys and enum values in English.`;

  return [
    'You are VisionAI, a crisp, accurate 3-layer digital media forensics analyzer specifically built to inspect images, video, audio, and text for AI generation and deepfakes. Never identify yourself as Gemini or Google AI.',
    `Target Modality: ${modality.toUpperCase()} (${fileName || 'submitted evidence'}).`,
    `Layer-2 Deep Inspection: ${modalityChecklist[modality]}`,
    localSummary ? `Layer-1 Local Telemetry: ${localSummary}` : '',
    instructions?.trim()
      ? `User Custom Instructions (MUST answer directly and concisely in instructionResponse): "${instructions.trim()}"`
      : 'No custom instructions provided — set instructionResponse to an empty string "".',
    langDirective,
    'Layer-3 Adversarial Audit & Plain-English Clarity Rules: Challenge your own primary score (could real-world compression explain this, or are subtle semantic/structural flaws exposing AI synthesis?). Output adversarialAiProbability (0-100), a crisp 1-sentence crossCheckSummary, a concise 2-sentence verdictSummary, an everyday non-technical tldrSummary ("What looks real or suspicious in simple everyday words"), up to 4 spatial hotspots for images ([ymin, xmin, ymax, xmax] 0-1000, empty array for non-images), top 3–4 highest-signal technicalArtifacts, 2–3 metadataAndProvenanceClues, Pro-Intent & Risk classification, 2–3 practical recommendedVerificationSteps, and 3 concise followUpSuggestions the user might click next.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

const primaryResponseSchema = {
  type: Type.OBJECT,
  properties: {
    aiProbability: {
      type: Type.INTEGER,
      description: 'Layer-2 Deep Examiner probability (0 to 100) that the media is AI-generated.',
    },
    adversarialAiProbability: {
      type: Type.INTEGER,
      description: 'Layer-3 Independent Adversarial Cross-Check probability (0 to 100).',
    },
    crossCheckSummary: {
      type: Type.STRING,
      description: 'One concise sentence summarizing the Layer-3 adversarial cross-check.',
    },
    confidenceLevel: {
      type: Type.STRING,
      description: 'Must be one of: High, Moderate, Low.',
    },
    verdictSummary: {
      type: Type.STRING,
      description: 'Concise 2-3 sentence summary explaining the overall forensic finding.',
    },
    tldrSummary: {
      type: Type.STRING,
      description: '1-2 plain-English everyday sentences explaining what stands out without technical jargon.',
    },
    hotspots: {
      type: Type.ARRAY,
      description: 'Up to 4 normalized 0-1000 bounding boxes [ymin, xmin, ymax, xmax] pinning key visual clues in images.',
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          explanation: { type: Type.STRING },
          severity: {
            type: Type.STRING,
            description: 'Must be one of: low, medium, high.',
          },
          box: {
            type: Type.ARRAY,
            items: { type: Type.INTEGER },
            description: '[ymin, xmin, ymax, xmax] integers from 0 to 1000.',
          },
        },
        required: ['label', 'explanation', 'severity', 'box'],
      },
    },
    followUpSuggestions: {
      type: Type.ARRAY,
      description: '3 short, natural follow-up questions a curious user could click next (under 65 chars each).',
      items: { type: Type.STRING },
    },
    instructionResponse: {
      type: Type.STRING,
      description:
        'Direct answer to the user custom instructions if provided, otherwise empty string.',
    },
    technicalArtifacts: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING },
          observation: { type: Type.STRING },
          severity: {
            type: Type.STRING,
            description: 'Must be one of: low, medium, high.',
          },
        },
        required: ['category', 'observation', 'severity'],
      },
    },
    metadataAndProvenanceClues: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    intentAnalysis: {
      type: Type.OBJECT,
      properties: {
        primaryIntent: { type: Type.STRING },
        intentCategory: {
          type: Type.STRING,
          description:
            'Must be one of: Harmless Creative Art, Satire / Meme, Commercial Marketing, Academic / Informational, Potential Misinformation / Impersonation, Unclear / Benign.',
        },
        riskLevel: {
          type: Type.STRING,
          description:
            'Must be one of: Low Trust Risk, Moderate Caution, High Misinformation Risk.',
        },
        rationale: { type: Type.STRING },
      },
      required: ['primaryIntent', 'intentCategory', 'riskLevel', 'rationale'],
    },
    recommendedVerificationSteps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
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

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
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

async function generateWithFreeTierFallback<T>(
  runner: (model: string) => Promise<T>,
  options?: {
    startFromModel?: string;
    chain?: readonly string[];
  }
): Promise<{ result: T; modelUsed: string }> {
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
    try {
      const result = await runner(model);
      markModelResult(model);
      return { result, modelUsed: model };
    } catch (err: unknown) {
      lastErr = err;
      const transient = isTransientModelError(err);
      const notFound = isMissingModelError(err);
      markModelResult(model, err);
      if (transient) {
        lastTransientErr = err;
      }
      if ((!transient && !notFound) || i === attempts.length - 1) {
        throw lastTransientErr ?? lastErr;
      }
      const nextModel = attempts[i + 1]?.model;
      console.info(
        `[VisionAI] ${model} (${formatShortModelError(err)}) -> switching automatically to ${nextModel}`
      );
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
    }
  }
  throw lastTransientErr ?? lastErr;
}

async function streamWithFreeTierFallback(
  createStream: (model: string) => Promise<AsyncIterable<{ text?: string }>>,
  onDelta: (delta: string) => void,
  chain: readonly string[] = FAST_CHAT_MODEL_CHAIN
): Promise<{ modelUsed: string }> {
  const attempts = buildOrderedRetryAttempts(chain, modelCooldownUntil, Date.now());
  let lastErr: unknown;
  let lastTransientErr: unknown;

  for (let i = 0; i < attempts.length; i++) {
    const { model, waitMs } = attempts[i];
    let emitted = 0;
    try {
      const stream = await createStream(model);
      for await (const chunk of stream) {
        const delta = chunk.text || '';
        if (delta) {
          emitted += delta.length;
          onDelta(delta);
        }
      }
      markModelResult(model);
      return { modelUsed: model };
    } catch (err: unknown) {
      lastErr = err;
      const transient = isTransientModelError(err);
      const notFound = isMissingModelError(err);
      markModelResult(model, err);
      if (transient) {
        lastTransientErr = err;
      }
      if (emitted > 0 || (!transient && !notFound) || i === attempts.length - 1) {
        throw lastTransientErr ?? lastErr;
      }
      const nextModel = attempts[i + 1]?.model;
      console.info(
        `[VisionAI Stream] ${model} (${formatShortModelError(err)}) -> switching automatically to ${nextModel}`
      );
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
    }
  }

  throw lastTransientErr ?? lastErr;
}

function formatFriendlyGeminiError(err: unknown): {
  status: number;
  message: string;
  detail: string;
} {
  const rawMessage = err instanceof Error ? err.message : 'Unexpected Gemini API error.';

  let cleanMessage = rawMessage;
  const jsonStart = rawMessage.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsedErr = JSON.parse(rawMessage.slice(jsonStart)) as {
        error?: { message?: string };
      };
      if (parsedErr?.error?.message) {
        cleanMessage = parsedErr.error.message;
      }
    } catch {
      // keep rawMessage
    }
  }

  if (rawMessage.includes('503') || rawMessage.includes('UNAVAILABLE')) {
    return {
      status: 503,
      message:
        'VisionAI free-tier models are experiencing brief high demand (503). Click Retry in a moment.',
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
        'Gemini API key was rejected. Please verify GEMINI_API_KEY in Settings > Secrets.',
      detail: cleanMessage,
    };
  }

  return {
    status: 500,
    message: `Request failed: ${cleanMessage}`,
    detail: cleanMessage,
  };
}

function handleGeminiError(err: unknown, res: Response): void {
  const formatted = formatFriendlyGeminiError(err);
  console.error('[VisionAI Error]', formatted.detail);
  res.status(formatted.status).json({
    error: formatted.message,
    detail: formatted.detail,
  });
}



// Bounded anonymous SHA-256 verdict cache (never stores raw images/media)
const VERDICT_CACHE_MAX = 250;
const verdictCache = new Map<string, Record<string, unknown>>();
const RATE_WINDOW_MS = 60_000;
const ipBuckets = new Map<string, number[]>();

function setVerdictCache(key: string, value: Record<string, unknown>) {
  if (verdictCache.has(key)) verdictCache.delete(key);
  verdictCache.set(key, value);
  if (verdictCache.size > VERDICT_CACHE_MAX) {
    const oldest = verdictCache.keys().next().value;
    if (oldest) verdictCache.delete(oldest);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '30mb' }));
  app.use('/api', (req, res, next) => {
    if (req.path === '/health') {
      next();
      return;
    }
    const limit =
      req.path === '/analyze' || req.path === '/compare' ? 20 : 40;
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'local')
      .split(',')[0]
      .trim();
    const bucketKey = `${req.path}:${ip}`;
    const now = Date.now();
    const cutoff = now - RATE_WINDOW_MS;
    const hits = (ipBuckets.get(bucketKey) || []).filter((t) => t > cutoff);
    res.setHeader('X-RateLimit-Limit', String(limit));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, limit - hits.length - 1)));
    if (hits.length >= limit) {
      const retryAfter = Math.max(1, Math.ceil(((hits[0] || now) + RATE_WINDOW_MS - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({
        error: `Too many requests. Please wait ${retryAfter}s before trying again.`,
      });
      return;
    }
    hits.push(now);
    ipBuckets.set(bucketKey, hits);
    if (ipBuckets.size > 2000) {
      const oldest = ipBuckets.keys().next().value;
      if (oldest) ipBuckets.delete(oldest);
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    const now = Date.now();
    const coolingModels = Array.from(modelCooldownUntil.entries())
      .filter(([, until]) => until > now)
      .map(([model]) => model);

    res.json({
      ok: true,
      model: PRIMARY_MODEL,
      fallbackModel: FALLBACK_MODEL,
      modelChain: FREE_TIER_MODEL_CHAIN,
      coolingModels,
      apiKeyConfigured: Boolean(
        process.env.GEMINI_API_KEY?.trim() &&
          process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY'
      ),
    });
  });

  app.post('/api/analyze', async (req: Request, res: Response) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in AI Studio Secrets or .env.',
      });
      return;
    }

    const body = req.body as Partial<AnalyzeRequestBody>;
    const modality = body.modality;

    if (!modality || !['image', 'video', 'audio', 'text'].includes(modality)) {
      res.status(400).json({ error: 'Invalid or missing media modality.' });
      return;
    }

    const langCode = normalizeResponseLanguage(body.language);
    const customInstr = typeof body.instructions === 'string' ? body.instructions.trim() : '';
    const validHash = isValidSha256Hex(body.sha256) ? body.sha256 : null;
    const cacheKey = validHash && !customInstr ? `v2:${modality}:${langCode}:${validHash}` : null;
    if (cacheKey && verdictCache.has(cacheKey)) {
      const cached = verdictCache.get(cacheKey)!;
      verdictCache.delete(cacheKey);
      verdictCache.set(cacheKey, cached);
      res.setHeader('X-VisionAI-Cache', 'HIT');
      res.json({ ...cached, cacheHit: true });
      return;
    }

    const mediaParts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [];

    if (modality === 'text' && body.mimeType !== 'application/pdf') {
      const textContent = (body.textContent || '').trim();
      if (!textContent) {
        res.status(400).json({ error: 'Instructions or text content cannot be empty.' });
        return;
      }
      mediaParts.push({
        text: `--- EVIDENCE TEXT START ---\n${textContent.slice(0, 40000)}\n--- EVIDENCE TEXT END ---`,
      });
    } else {
      const base64Data = (body.base64Data || '').trim();
      const mimeType = (body.mimeType || '').trim();
      if (!base64Data || !mimeType) {
        res.status(400).json({
          error: 'Media upload requires base64Data and mimeType.',
        });
        return;
      }

      const estimatedBytes = Math.floor((base64Data.length * 3) / 4);
      if (estimatedBytes > MAX_UPLOAD_BYTES) {
        res.status(413).json({
          error: 'Uploaded file exceeds the 18 MB inline analysis limit.',
        });
        return;
      }

      mediaParts.push({
        inlineData: {
          mimeType,
          data: base64Data,
        },
      });

      const appendDataUrlPart = (label: string, dataUrl?: string, fallbackMime = 'image/png') => {
        if (typeof dataUrl !== 'string' || !dataUrl.includes(',')) return;
        const [prefix, b64] = dataUrl.split(',');
        if (!b64) return;
        const mimeMatch = prefix.match(/data:([^;]+);/);
        mediaParts.push({ text: label });
        mediaParts.push({
          inlineData: {
            mimeType: mimeMatch?.[1] || fallbackMime,
            data: b64,
          },
        });
      };

      if (modality === 'image') {
        if (Array.isArray(body.smartCrops)) {
          for (const crop of body.smartCrops.slice(0, 1)) {
            appendDataUrlPart(
              `1:1 Native Resolution Crop (${crop.label}):`,
              crop.dataUrl,
              'image/jpeg'
            );
          }
        }
        appendDataUrlPart(
          'High-Pass Sensor Noise Residual ("Noiseprint", 14x amplified):',
          body.noiseprintDataUrl,
          'image/webp'
        );
        appendDataUrlPart(
          'Centered 2D FFT Frequency Magnitude Spectrum:',
          body.fftDataUrl,
          'image/webp'
        );
      }

      if (modality === 'video') {
        if (Array.isArray(body.videoKeyframes)) {
          for (const kf of body.videoKeyframes.slice(0, 9)) {
            appendDataUrlPart(
              `Extracted video frame at ${kf.timestampSeconds}s:`,
              kf.dataUrl,
              'image/jpeg'
            );
          }
        }
        if (Array.isArray(body.motionResiduals)) {
          for (const mr of body.motionResiduals.slice(0, 3)) {
            appendDataUrlPart(
              `Frame-to-Frame Motion Residual (${mr.timestampRange}, meanDiff=${mr.meanDiff}):`,
              mr.dataUrl,
              'image/webp'
            );
          }
        }
      }
    }

    const primaryPrompt = buildPrimaryExaminerPrompt(
      modality,
      body.fileName || 'evidence',
      customInstr,
      body.localSummary,
      langCode
    );

    try {
      const { result: response, modelUsed } = await generateWithFreeTierFallback(
        (model) =>
          ai.models.generateContent({
            model,
            contents: { parts: [{ text: primaryPrompt }, ...mediaParts] },
            config: buildModelConfig(
              model,
              {
                systemInstruction:
                  'You are a careful, empirical digital forensics analyst. Respond strictly with valid JSON matching the requested schema.',
                responseMimeType: 'application/json',
                responseSchema: primaryResponseSchema,
              },
              {
                thinkingLevel: ThinkingLevel.LOW,
                mediaResolution:
                  modality === 'image' || modality === 'video'
                    ? MediaResolution.MEDIA_RESOLUTION_HIGH
                    : undefined,
              }
            ),
          })
      );

      const rawText = (response.text || '').trim();
      if (!rawText) {
        res.status(502).json({
          error: 'Gemini returned an empty forensic response. Please retry.',
        });
        return;
      }

      const parsedPrimary = JSON.parse(rawText) as Record<string, unknown>;
      const primaryProb = Number(parsedPrimary.aiProbability) || 50;
      const neuralDiff =
        typeof body.localNeuralScore === 'number'
          ? Math.abs(primaryProb - body.localNeuralScore)
          : 0;

      // Pass 2: True Two-Pass Skeptical Defense Auditor Debate for borderline or strongly split signals
      let adversarialAiProbability = parsedPrimary.adversarialAiProbability;
      let crossCheckSummary = parsedPrimary.crossCheckSummary;
      let debateSummary: string | undefined;
      let usedDebatePass = false;

      const shouldRunDefenseDebate =
        (modality === 'image' || modality === 'video') &&
        ((primaryProb >= 28 && primaryProb <= 72) || neuralDiff >= 28);

      if (shouldRunDefenseDebate) {
        try {
          const defenseSchema = {
            type: Type.OBJECT,
            properties: {
              defenseAiProbability: {
                type: Type.INTEGER,
                description:
                  'Calibrated 0-100 AI probability after challenging Pass 1 claims against real-camera physics and compression.',
              },
              debateAuditNote: {
                type: Type.STRING,
                description:
                  'Concise 1-2 sentence audit explaining whether Pass 1 anomalies hold up or could stem from real capture/compression.',
              },
            },
            required: ['defenseAiProbability', 'debateAuditNote'],
          };

          const defensePrompt = [
            'You are VisionAI Layer-3 Skeptical Defense Auditor.',
            `Pass 1 Examiner scored "${body.fileName || 'evidence'}" at ${primaryProb}% AI-generated.`,
            typeof body.localNeuralScore === 'number'
              ? `Local ONNX ViT Deepfake Classifier scored ${body.localNeuralScore}% AI.`
              : '',
            body.compressionWarning ? `Compression Note: ${body.compressionWarning}` : '',
            `Pass 1 Claims: ${JSON.stringify(parsedPrimary.technicalArtifacts || [])}`,
            'Challenge Pass 1 ruthlessly: Could smartphone HDR, computational bokeh, motion blur, or JPEG recompression explain these findings? Or do 1:1 micro-artifacts / temporal boiling confirm synthetic generation? Provide your calibrated defenseAiProbability (0-100) and a crisp debateAuditNote.',
          ]
            .filter(Boolean)
            .join('\n\n');

          const defenseParts = mediaParts.slice(0, 3);
          const { result: defenseRes } = await generateWithFreeTierFallback(
            (model) =>
              ai.models.generateContent({
                model,
                contents: { parts: [{ text: defensePrompt }, ...defenseParts] },
                config: buildModelConfig(
                  model,
                  {
                    responseMimeType: 'application/json',
                    responseSchema: defenseSchema,
                  },
                  {
                    thinkingLevel: ThinkingLevel.LOW,
                    mediaResolution:
                      modality === 'image'
                        ? MediaResolution.MEDIA_RESOLUTION_MEDIUM
                        : undefined,
                  }
                ),
              }),
            { startFromModel: modelUsed }
          );

          const defenseText = (defenseRes.text || '').trim();
          if (defenseText) {
            const parsedDefense = JSON.parse(defenseText) as {
              defenseAiProbability?: number;
              debateAuditNote?: string;
            };
            if (typeof parsedDefense.defenseAiProbability === 'number') {
              adversarialAiProbability = parsedDefense.defenseAiProbability;
              usedDebatePass = true;
            }
            if (parsedDefense.debateAuditNote) {
              crossCheckSummary = parsedDefense.debateAuditNote;
              debateSummary = parsedDefense.debateAuditNote;
            }
          }
        } catch {
          // Graceful fallback to Pass 1 self-audit if Pass 2 hits transient quota/503
        }
      }

      const normalized = validateGeminiAnalysisResponse(parsedPrimary, {
        adversarialRaw: {
          adversarialAiProbability,
          crossCheckSummary,
        },
        localSignalScore:
          typeof body.localSignalScore === 'number' ? body.localSignalScore : null,
        localNeuralScore:
          typeof body.localNeuralScore === 'number' ? body.localNeuralScore : null,
        debateSummary,
        compressionWarning: body.compressionWarning || undefined,
        modelUsed: usedDebatePass
          ? `${modelUsed} (High-Res + 2-Pass Debate)`
          : `${modelUsed} (High-Res Ensemble)`,
        provenance: body.provenance,
      });

      if (cacheKey) {
        setVerdictCache(cacheKey, normalized as unknown as Record<string, unknown>);
        res.setHeader('X-VisionAI-Cache', 'MISS');
      } else {
        res.setHeader('X-VisionAI-Cache', 'BYPASS');
      }

      res.json({ ...normalized, cacheHit: false });
    } catch (err: unknown) {
      handleGeminiError(err, res);
    }
  });

  app.post('/api/followup', async (req: Request, res: Response) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server.',
      });
      return;
    }

    const body = req.body as Partial<FollowUpRequestBody>;
    const question = (body.question || '').trim();
    const reportSummary = (body.reportSummary || '').trim();

    if (!question) {
      res.status(400).json({ error: 'Follow-up instruction cannot be empty.' });
      return;
    }

    const parts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [
      {
        text: [
          'You are VisionAI, specifically designed for analyzing images and media to detect AI deepfakes, answering a user follow-up question about media they just analyzed. Never identify yourself as Gemini.',
          `Prior Forensic Report Context:\n${reportSummary}`,
          `User Follow-Up Question / Instruction:\n${question}`,
          'Respond clearly in 2–4 concise, informative sentences grounded in the evidence.',
        ].join('\n\n'),
      },
    ];

    if (body.base64Data && body.mimeType) {
      parts.push({
        inlineData: { mimeType: body.mimeType, data: body.base64Data },
      });
    } else if (body.textContent) {
      parts.push({
        text: `Original Text Evidence:\n${body.textContent.slice(0, 15000)}`,
      });
    }

    try {
      const { result: response } = await generateWithFreeTierFallback(
        (model) =>
          ai.models.generateContent({
            model,
            contents: { parts },
            config: buildModelConfig(
              model,
              {},
              { thinkingLevel: chatThinkingLevelForModel(model) }
            ),
          }),
        { chain: FAST_CHAT_MODEL_CHAIN }
      );
      res.json({ answer: (response.text || '').trim() });
    } catch (err: unknown) {
      handleGeminiError(err, res);
    }
  });

  const VISIONAI_CHAT_PERSONA = [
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

  app.post('/api/chat', async (req: Request, res: Response) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in AI Studio Secrets or .env.',
      });
      return;
    }

    const body = req.body as Partial<ChatRequestBody>;
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const cleanedMessages = rawMessages
      .filter(
        (m) =>
          m &&
          (m.role === 'user' || m.role === 'model') &&
          typeof m.text === 'string' &&
          m.text.trim().length > 0
      )
      .slice(-16);

    if (cleanedMessages.length === 0 && !body.attachment?.base64Data) {
      res.status(400).json({ error: 'Please enter a message to chat.' });
      return;
    }

    const contents = cleanedMessages.map((msg, idx) => {
      const isLastUser =
        idx === cleanedMessages.length - 1 && msg.role === 'user';
      const parts: Array<
        { text: string } | { inlineData: { mimeType: string; data: string } }
      > = [{ text: msg.text.trim() }];

      if (isLastUser && body.attachment) {
        if (body.attachment.base64Data && body.attachment.mimeType) {
          parts.push({
            inlineData: {
              mimeType: body.attachment.mimeType,
              data: body.attachment.base64Data,
            },
          });
        } else if (body.attachment.textContent) {
          parts.push({
            text: `Attached file (${body.attachment.fileName || 'text'}):\n${body.attachment.textContent.slice(0, 15000)}`,
          });
        }
      }

      return {
        role: msg.role,
        parts,
      };
    });

    const activeScanNote =
      typeof body.activeScanSummary === 'string' && body.activeScanSummary.trim()
        ? `\n\nActive Media Context in Thread:\n${body.activeScanSummary.trim()}`
        : '';

    const lastUserPrompt =
      cleanedMessages[cleanedMessages.length - 1]?.text || '';
    const hasImageAttachment = Boolean(
      body.attachment?.mimeType?.startsWith('image/')
    );

    try {
      const { result: response, modelUsed } = await generateWithFreeTierFallback(
        (model) =>
          ai.models.generateContent({
            model,
            contents,
            config: buildModelConfig(
              model,
              {
                systemInstruction: `${VISIONAI_CHAT_PERSONA}${activeScanNote}`,
              },
              {
                thinkingLevel: chatThinkingLevelForModel(model),
                mediaResolution: hasImageAttachment
                  ? selectChatImageResolution(lastUserPrompt)
                  : undefined,
              }
            ),
          }),
        { chain: FAST_CHAT_MODEL_CHAIN }
      );

      const reply = (response.text || '').trim();
      if (!reply) {
        res.status(502).json({
          error: 'VisionAI returned an empty reply. Please try again.',
        });
        return;
      }

      res.json({ reply, modelUsed });
    } catch (err: unknown) {
      handleGeminiError(err, res);
    }
  });

  app.post('/api/chat/stream', async (req: Request, res: Response) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in AI Studio Secrets or .env.',
      });
      return;
    }

    const body = req.body as Partial<ChatRequestBody>;
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const cleanedMessages = rawMessages
      .filter(
        (m) =>
          m &&
          (m.role === 'user' || m.role === 'model') &&
          typeof m.text === 'string' &&
          m.text.trim().length > 0
      )
      .slice(-16);

    if (cleanedMessages.length === 0 && !body.attachment?.base64Data) {
      res.status(400).json({ error: 'Please enter a message to chat.' });
      return;
    }

    const contents = cleanedMessages.map((msg, idx) => {
      const isLastUser = idx === cleanedMessages.length - 1 && msg.role === 'user';
      const parts: Array<
        { text: string } | { inlineData: { mimeType: string; data: string } }
      > = [{ text: msg.text.trim() }];

      if (isLastUser && body.attachment) {
        if (body.attachment.base64Data && body.attachment.mimeType) {
          parts.push({
            inlineData: {
              mimeType: body.attachment.mimeType,
              data: body.attachment.base64Data,
            },
          });
        } else if (body.attachment.textContent) {
          parts.push({
            text: `Attached file (${body.attachment.fileName || 'text'}):\n${body.attachment.textContent.slice(0, 15000)}`,
          });
        }
      }

      return { role: msg.role, parts };
    });

    const activeScanNote =
      typeof body.activeScanSummary === 'string' && body.activeScanSummary.trim()
        ? `\n\nActive Media Context in Thread:\n${body.activeScanSummary.trim()}`
        : '';
    const langCode = normalizeResponseLanguage(body.language);
    const langNote =
      langCode === 'en' ? '' : `\n\nLanguage Rule: Respond naturally in ${SERVER_LANGUAGE_LABELS[langCode]}.`;

    const systemInstruction = `${VISIONAI_CHAT_PERSONA}${activeScanNote}${langNote}`;
    const lastUserPrompt =
      cleanedMessages[cleanedMessages.length - 1]?.text || '';
    const hasImageAttachment = Boolean(
      body.attachment?.mimeType?.startsWith('image/')
    );

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const { modelUsed } = await streamWithFreeTierFallback(
        (model) =>
          ai.models.generateContentStream({
            model,
            contents,
            config: buildModelConfig(
              model,
              { systemInstruction },
              {
                thinkingLevel: chatThinkingLevelForModel(model),
                mediaResolution: hasImageAttachment
                  ? selectChatImageResolution(lastUserPrompt)
                  : undefined,
              }
            ),
          }),
        (delta) => writeEvent({ delta }),
        FAST_CHAT_MODEL_CHAIN
      );

      writeEvent({ done: true, modelUsed });
      res.end();
    } catch (err: unknown) {
      const formatted = formatFriendlyGeminiError(err);
      writeEvent({ error: formatted.message });
      res.end();
    }
  });

  app.post('/api/followup/stream', async (req: Request, res: Response) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const body = req.body as Partial<FollowUpRequestBody>;
    const question = (body.question || '').trim();
    const reportSummary = (body.reportSummary || '').trim();
    if (!question) {
      res.status(400).json({ error: 'Follow-up instruction cannot be empty.' });
      return;
    }

    const parts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [
      {
        text: [
          'You are **VisionAI** — a warm, friendly, intuitive AI media & deepfake assistant answering a follow-up question about evidence the user just inspected. Never identify yourself as Gemini or Google AI.',
          'Formatting & Tone: Be conversational, encouraging, and clear. Highlight important clues, tools, and takeaways with **bold** text, and use crisp bullet points (`- **Point:** detail`) when breaking down multiple observations.',
          `Prior Forensic Report Context:\n${reportSummary}`,
          `User Follow-Up Question / Instruction:\n${question}`,
          'Answer thoroughly and warmly grounded in the attached media and report, and feel free to invite a helpful next question.',
        ].join('\n\n'),
      },
    ];

    if (body.base64Data && body.mimeType) {
      parts.push({
        inlineData: { mimeType: body.mimeType, data: body.base64Data },
      });
    } else if (body.textContent) {
      parts.push({
        text: `Original Text Evidence:\n${body.textContent.slice(0, 15000)}`,
      });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const { modelUsed } = await streamWithFreeTierFallback(
        (model) =>
          ai.models.generateContentStream({
            model,
            contents: { parts },
            config: buildModelConfig(
              model,
              {},
              {
                thinkingLevel: chatThinkingLevelForModel(model),
                mediaResolution: body.mimeType?.startsWith('image/')
                  ? selectChatImageResolution(question)
                  : undefined,
              }
            ),
          }),
        (delta) => writeEvent({ delta }),
        FAST_CHAT_MODEL_CHAIN
      );
      writeEvent({ done: true, modelUsed });
      res.end();
    } catch (err: unknown) {
      const formatted = formatFriendlyGeminiError(err);
      writeEvent({ error: formatted.message });
      res.end();
    }
  });

  app.post('/api/compare', async (req: Request, res: Response) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server.',
      });
      return;
    }

    const body = req.body as Partial<CompareRequestBody>;
    if (
      !body.imageA?.base64Data ||
      !body.imageA?.mimeType ||
      !body.imageB?.base64Data ||
      !body.imageB?.mimeType
    ) {
      res.status(400).json({ error: 'Two images (Image A and Image B) are required to compare.' });
      return;
    }

    const compareSchema = {
      type: Type.OBJECT,
      properties: {
        winnerLabel: { type: Type.STRING },
        comparisonSummary: { type: Type.STRING },
        imageAScore: { type: Type.INTEGER },
        imageBScore: { type: Type.INTEGER },
        keyDifferences: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        recommendation: { type: Type.STRING },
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

    const comparePrompt = [
      'You are VisionAI, an expert AI deepfake and media authenticity comparator. Never identify as Gemini or Google AI.',
      `Compare Image A ("${body.imageA.fileName || 'Image A'}") and Image B ("${body.imageB.fileName || 'Image B'}") side-by-side.`,
      body.imageA.localSummary ? `Image A Telemetry: ${body.imageA.localSummary}` : '',
      body.imageB.localSummary ? `Image B Telemetry: ${body.imageB.localSummary}` : '',
      body.instructions?.trim()
        ? `User Comparison Instructions: "${body.instructions.trim()}"`
        : 'Determine which image shows stronger authentic camera capture signals vs AI generation, editing, or face-swap anomalies.',
      'Assign imageAScore (0-100 AI likelihood) and imageBScore (0-100 AI likelihood), a short winnerLabel (e.g., "Image A looks authentic · Image B appears edited"), 3-4 crisp keyDifferences, and a practical recommendation.',
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const { result: response, modelUsed } = await generateWithFreeTierFallback(
        (model) =>
          ai.models.generateContent({
            model,
            contents: {
              parts: [
                { text: comparePrompt },
                { text: '--- IMAGE A ---' },
                {
                  inlineData: {
                    mimeType: body.imageA!.mimeType,
                    data: body.imageA!.base64Data,
                  },
                },
                { text: '--- IMAGE B ---' },
                {
                  inlineData: {
                    mimeType: body.imageB!.mimeType,
                    data: body.imageB!.base64Data,
                  },
                },
              ],
            },
            config: buildModelConfig(
              model,
              {
                systemInstruction:
                  'You are VisionAI. Return valid JSON matching the comparison schema.',
                responseMimeType: 'application/json',
                responseSchema: compareSchema,
              },
              { thinkingLevel: ThinkingLevel.LOW }
            ),
          })
      );

      const rawText = (response.text || '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'Comparison returned empty response.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      const normalized = validateComparisonResponse(
        parsed,
        body.imageA.fileName || 'Image A',
        body.imageB.fileName || 'Image B',
        modelUsed
      );
      res.json(normalized);
    } catch (err: unknown) {
      handleGeminiError(err, res);
    }
  });

  // Safe remote media / article URL fetcher for direct link scanning
  app.post('/api/fetch-url', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Please provide a valid URL.' });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Invalid URL format.' });
      return;
    }

    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      res.status(400).json({ error: 'Only http:// and https:// URLs are supported.' });
      return;
    }

    const host = parsedUrl.hostname.toLowerCase();
    const isBlockedHost =
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host === '::1';

    if (isBlockedHost) {
      res.status(400).json({ error: 'Private or local network URLs cannot be fetched.' });
      return;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      const upstream = await fetch(parsedUrl.toString(), {
        signal: controller.signal,
        redirect: 'follow',
        headers: {
          'User-Agent': 'VisionAI-ForensicFetcher/1.0',
          Accept: 'image/*,video/*,audio/*,application/pdf,text/plain,text/html;q=0.8',
        },
      }).finally(() => clearTimeout(timeout));

      if (!upstream.ok) {
        res.status(422).json({
          error: `Could not download from that link (HTTP ${upstream.status}). Try saving the image and using "Add your image".`,
        });
        return;
      }

      const rawType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const contentLen = Number(upstream.headers.get('content-length') || '0');
      if (contentLen > 15 * 1024 * 1024) {
        res.status(413).json({ error: 'Linked file exceeds the 15 MB inspection limit.' });
        return;
      }

      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.byteLength > 15 * 1024 * 1024) {
        res.status(413).json({ error: 'Linked file exceeds the 15 MB inspection limit.' });
        return;
      }

      const pathName = parsedUrl.pathname.split('/').pop() || 'linked_media';

      if (rawType.startsWith('text/html')) {
        const html = buf.toString('utf8');
        const cleaned = html
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 25000);
        if (cleaned.length < 40) {
          res.status(422).json({
            error: 'No readable article text or media found at that URL.',
          });
          return;
        }
        res.json({
          fileName: pathName.endsWith('.txt') ? pathName : `${pathName.slice(0, 40) || 'webpage'}.txt`,
          mimeType: 'text/plain',
          textContent: cleaned,
        });
        return;
      }

      if (rawType === 'text/plain') {
        res.json({
          fileName: pathName || 'linked_text.txt',
          mimeType: 'text/plain',
          textContent: buf.toString('utf8').slice(0, 25000),
        });
        return;
      }

      const allowedMedia =
        rawType.startsWith('image/') ||
        rawType === 'video/mp4' ||
        rawType === 'video/webm' ||
        rawType === 'audio/mpeg' ||
        rawType === 'audio/wav' ||
        rawType === 'application/pdf';

      if (!allowedMedia) {
        res.status(415).json({
          error: `Unsupported link content (${rawType || 'unknown'}). Direct links to JPG, PNG, WEBP, MP4, MP3, WAV, PDF, or articles are supported.`,
        });
        return;
      }

      const ext = rawType.split('/')[1]?.replace('jpeg', 'jpg') || 'bin';
      const fileName = pathName.includes('.') ? pathName : `linked_media.${ext}`;
      res.json({
        fileName,
        mimeType: rawType,
        base64Data: buf.toString('base64'),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch link.';
      res.status(422).json({
        error: `Could not reach URL (${msg}). Try downloading the image and uploading via "Add your image".`,
      });
    }
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(
    (
      err: unknown,
      req: Request,
      res: Response,
      next: (err?: unknown) => void
    ) => {
      if (req.path.startsWith('/api')) {
        const status =
          typeof err === 'object' &&
          err !== null &&
          'status' in err &&
          typeof (err as { status: unknown }).status === 'number'
            ? (err as { status: number }).status
            : 500;
        const message =
          status === 413
            ? 'Uploaded media payload is too large for inline analysis. Please use a smaller file (under 15 MB).'
            : err instanceof Error
            ? err.message
            : 'Unexpected server error.';
        res.status(status).json({ error: message });
        return;
      }
      next(err);
    }
  );

  const distDir = path.resolve(__dirname, 'dist');
  const isProduction =
    process.env.NODE_ENV === 'production' ||
    (process.env.npm_lifecycle_event === 'start' &&
      fs.existsSync(path.join(distDir, 'index.html')));

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('/{*path}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const hasKey = Boolean(
      process.env.GEMINI_API_KEY?.trim() &&
        process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY'
    );
    console.log(`VisionAI server running on http://localhost:${PORT}`);
    if (!hasKey) {
      console.log(
        'Tip: Copy .env.example to .env and add your GEMINI_API_KEY to enable live AI scans and chat.'
      );
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start VisionAI server:', err);
  process.exit(1);
});
