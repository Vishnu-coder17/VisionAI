/**
 * Cloudflare Worker entry point for VisionAI with Static Assets.
 * - Handles /api/analyze (plus /api/health, /api/compare, /api/chat, /api/chat/stream,
 *   /api/followup, /api/followup/stream, and /api/fetch-url) using env.GEMINI_API_KEY
 *   and the Gemini REST API (gemini-3.5-flash-lite).
 * - Serves all other routes via env.ASSETS.fetch(request).
 */

const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_UPLOAD_BYTES = 18 * 1024 * 1024;
const MAX_FETCH_BYTES = 15 * 1024 * 1024;
const CACHE_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days anonymous hash cache
const CACHE_SCHEMA_VERSION = 'v2';

// Free-tier per-IP sliding-window rate limiter (per Worker isolate)
const RATE_WINDOW_MS = 60_000;
const MAX_RATE_ENTRIES = 2000;
const rateBuckets = new Map();

const LANGUAGE_LABELS = {
  en: 'English',
  hi: 'Hindi (Devanagari script)',
  ta: 'Tamil (Tamil script)',
  es: 'Spanish',
};

function normalizeLanguage(input) {
  const raw = String(input || '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(LANGUAGE_LABELS, raw) ? raw : 'en';
}

function isValidSha256(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

function getClientIp(request) {
  const cfIp = request.headers.get('CF-Connecting-IP');
  if (cfIp) return cfIp.trim().slice(0, 64);
  const xff = request.headers.get('X-Forwarded-For');
  if (xff) return xff.split(',')[0].trim().slice(0, 64);
  return 'unknown';
}

function getRateLimitPolicy(pathname) {
  if (pathname === '/api/analyze' || pathname === '/api/compare') {
    return { bucket: 'scan', limit: 15 };
  }
  if (pathname === '/api/fetch-url') {
    return { bucket: 'fetch', limit: 20 };
  }
  return { bucket: 'chat', limit: 30 };
}

function checkRateLimit(request, pathname) {
  const policy = getRateLimitPolicy(pathname);
  const ip = getClientIp(request);
  const key = `${policy.bucket}:${ip}`;
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;

  if (rateBuckets.size > MAX_RATE_ENTRIES) {
    for (const [k, timestamps] of rateBuckets.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) rateBuckets.delete(k);
      else rateBuckets.set(k, fresh);
    }
    if (rateBuckets.size > MAX_RATE_ENTRIES) {
      const oldestKey = rateBuckets.keys().next().value;
      if (oldestKey) rateBuckets.delete(oldestKey);
    }
  }

  const hits = (rateBuckets.get(key) || []).filter((t) => t > cutoff);
  if (hits.length >= policy.limit) {
    const oldest = hits[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_WINDOW_MS - now) / 1000));
    return {
      allowed: false,
      limit: policy.limit,
      remaining: 0,
      retryAfterSec,
    };
  }

  hits.push(now);
  rateBuckets.set(key, hits);
  return {
    allowed: true,
    limit: policy.limit,
    remaining: Math.max(0, policy.limit - hits.length),
    retryAfterSec: 0,
  };
}

function buildEdgeCacheKey(sha256, modality, language) {
  return `https://visionai-edge-cache.internal/${CACHE_SCHEMA_VERSION}/${modality}/${language}/${sha256}`;
}

async function readEdgeVerdictCache(env, sha256, modality, language) {
  const key = buildEdgeCacheKey(sha256, modality, language);
  try {
    if (env?.VERDICT_CACHE && typeof env.VERDICT_CACHE.get === 'function') {
      const kvVal = await env.VERDICT_CACHE.get(key, 'json');
      if (kvVal && typeof kvVal === 'object') return kvVal;
    }
  } catch {
    // Fall through to caches.default
  }
  try {
    if (typeof caches !== 'undefined' && caches?.default) {
      const match = await caches.default.match(new Request(key, { method: 'GET' }));
      if (match && match.ok) {
        return await match.json();
      }
    }
  } catch {
    // Ignore cache read errors
  }
  return null;
}

async function writeEdgeVerdictCache(env, ctx, sha256, modality, language, payload) {
  const key = buildEdgeCacheKey(sha256, modality, language);
  const serialized = JSON.stringify(payload);
  const writePromise = (async () => {
    try {
      if (env?.VERDICT_CACHE && typeof env.VERDICT_CACHE.put === 'function') {
        await env.VERDICT_CACHE.put(key, serialized, { expirationTtl: CACHE_TTL_SECONDS });
      }
    } catch {
      // Optional KV fallback failure is non-fatal
    }
    try {
      if (typeof caches !== 'undefined' && caches?.default) {
        const cacheResponse = new Response(serialized, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': `public, max-age=${CACHE_TTL_SECONDS}`,
          },
        });
        await caches.default.put(new Request(key, { method: 'GET' }), cacheResponse);
      }
    } catch {
      // Ignore cache write errors
    }
  })();

  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(writePromise);
  } else {
    await writePromise;
  }
}

function calibrateProvenance(baseScore, provenance) {
  const score = clampScore(baseScore, 50);
  if (!provenance || typeof provenance !== 'object') return { score };
  const sigs = Array.isArray(provenance.aiGeneratorSignatures)
    ? provenance.aiGeneratorSignatures.filter(Boolean).map(String)
    : [];
  const toolLower = String(provenance.c2paTool || '').toLowerCase();
  const c2paAi =
    Boolean(provenance.hasC2pa) &&
    /(firefly|imagen|synthid|dall-e|midjourney|stable diffusion|sora|veo|runway|flux|ideogram|trainedalgorithmicmedia|ai)/i.test(
      toolLower
    );
  if (sigs.length > 0) {
    return {
      score: Math.min(98, Math.max(score + 8, 86)),
      appliedNote: `Verified AI generator signature detected (${sigs.slice(0, 2).join(', ')}).`,
    };
  }
  if (c2paAi) {
    return {
      score: Math.min(96, Math.max(score + 6, 80)),
      appliedNote: `Content Credentials (C2PA) reference an AI generation tool (${provenance.c2paTool}).`,
    };
  }
  return { score };
}

const PRIMARY_RESPONSE_SCHEMA = {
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

const COMPARE_RESPONSE_SCHEMA = {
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

const VISIONAI_CHAT_PERSONA = [
  'You are VisionAI — a warm, friendly, upbeat, and intuitive AI assistant built for analyzing images, media, deepfakes, and everyday questions.',
  'Identity Rule: Always identify yourself as VisionAI — never claim to be Gemini, Google AI, or a generic model.',
  'Use natural Markdown (**bold** highlights, crisp bullet lists, brief ### subheadings) and keep responses concise and helpful.',
  'When an image, screenshot, diagram, audio, video, or text file is attached, analyze it directly and enthusiastically. If asked about authenticity or if artifacts stand out, invite the user to run a full 3-layer forensic scan.',
].join('\n');

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function getApiKey(env) {
  const key = typeof env?.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : '';
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return key;
}

function missingKeyResponse() {
  return jsonResponse(
    {
      error:
        'GEMINI_API_KEY is not configured on the Worker. Add GEMINI_API_KEY as a secret in Cloudflare Workers settings.',
    },
    503
  );
}

function clampScore(value, fallback = 50) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function deriveVerdictBand(score) {
  if (score < 35) return { label: 'Likely Human', tone: 'emerald' };
  if (score < 65) return { label: 'Inconclusive / Mixed', tone: 'amber' };
  return { label: 'Likely AI-Generated', tone: 'crimson' };
}

function deriveSafeToShare(score, riskLevel) {
  if (score >= 65) {
    return {
      badge: 'Likely AI Synthetic',
      tone: 'crimson',
      headline:
        riskLevel === 'High Misinformation Risk'
          ? 'Do not share as real news or factual evidence'
          : 'Label clearly as AI-generated if sharing',
      advice:
        'Multiple visual or signal clues point toward AI generation. Confirm the original source or add disclosure before reposting.',
    };
  }
  if (score >= 35 || riskLevel === 'Moderate Caution') {
    return {
      badge: 'Edited / Mixed Signals',
      tone: 'amber',
      headline: 'Check context before reposting',
      advice:
        'Mixed signals or post-processing detected. Reverse-search the image or inspect the original source before sharing as proof.',
    };
  }
  return {
    badge: 'Likely Authentic',
    tone: 'emerald',
    headline: 'Consistent with natural camera or human creation',
    advice:
      'Physical noise, frequency, and visual checks align with real capture. Double-check date and caption context for viral posts.',
  };
}

function fuseLayers(localSignalScore, primaryScore, adversarialScore, localNeuralScore) {
  const p1 = clampScore(primaryScore, 50);
  const p2 = clampScore(adversarialScore, p1);
  const l1 =
    typeof localSignalScore === 'number' && Number.isFinite(localSignalScore)
      ? clampScore(localSignalScore)
      : null;
  const ln =
    typeof localNeuralScore === 'number' && Number.isFinite(localNeuralScore)
      ? clampScore(localNeuralScore)
      : null;

  const active = [
    { score: p1, weight: 0.45 },
    { score: p2, weight: 0.25 },
  ];
  if (l1 !== null) active.push({ score: l1, weight: 0.15 });
  if (ln !== null) active.push({ score: ln, weight: 0.15 });

  const totalW = active.reduce((sum, x) => sum + x.weight, 0);
  const fused = Math.round(
    active.reduce((sum, x) => sum + x.score * x.weight, 0) / Math.max(0.01, totalW)
  );
  const spread = Math.max(...active.map((x) => x.score)) - Math.min(...active.map((x) => x.score));
  const ensembleAgreement =
    spread <= 18 ? 'Strong Consensus' : spread <= 35 ? 'Moderate Split' : 'Conflicting Signals';

  return {
    fusedScore: clampScore(fused, p1),
    layers: {
      localSignalScore: l1,
      localNeuralScore: ln,
      primaryExaminerScore: p1,
      adversarialCrossCheckScore: p2,
      ensembleAgreement,
    },
  };
}

function normalizeSeverity(sev) {
  const s = String(sev || '').toLowerCase();
  if (s === 'high' || s === 'medium' || s === 'low') return s;
  return 'low';
}

function extractCandidateText(payload) {
  const parts = payload?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('');
}

function buildFriendlyError(status, rawText) {
  const detail = String(rawText || '').slice(0, 300);
  if (status === 503 || detail.includes('UNAVAILABLE')) {
    return jsonResponse(
      { error: 'VisionAI model is experiencing brief high demand (503). Please retry.', detail },
      503
    );
  }
  if (status === 429 || detail.includes('RESOURCE_EXHAUSTED')) {
    return jsonResponse(
      { error: 'Free-tier rate limit reached (429). Please wait a few seconds and retry.', detail },
      429
    );
  }
  if (status === 401 || status === 403 || detail.includes('API_KEY_INVALID')) {
    return jsonResponse(
      { error: 'Gemini API key was rejected. Verify GEMINI_API_KEY in Cloudflare Workers.', detail },
      403
    );
  }
  return jsonResponse({ error: `Request failed (HTTP ${status}): ${detail}`, detail }, status || 500);
}

async function callGemini(apiKey, body) {
  const res = await fetch(`${GEMINI_API_BASE}/${GEMINI_MODEL}:generateContent`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    return { ok: false, status: res.status, rawError: text };
  }
  try {
    const parsed = JSON.parse(text);
    return { ok: true, text: extractCandidateText(parsed).trim() };
  } catch {
    return { ok: false, status: 502, rawError: 'Malformed JSON response from Gemini API.' };
  }
}

function streamGeminiSse(apiKey, body) {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const stream = new ReadableStream({
    async start(controller) {
      const write = (payload) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };
      try {
        const upstream = await fetch(
          `${GEMINI_API_BASE}/${GEMINI_MODEL}:streamGenerateContent?alt=sse`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify(body),
          }
        );

        if (!upstream.ok || !upstream.body) {
          const errText = await upstream.text().catch(() => '');
          write({ error: `Gemini request failed (HTTP ${upstream.status}): ${errText.slice(0, 220)}` });
          controller.close();
          return;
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
              const delta = extractCandidateText(JSON.parse(jsonPart));
              if (delta) write({ delta });
            } catch {
              // Skip partial SSE frame
            }
          }
        }
        write({ done: true, modelUsed: GEMINI_MODEL });
      } catch (err) {
        write({ error: err instanceof Error ? err.message : 'Streaming request failed.' });
      } finally {
        controller.close();
      }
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

function buildPrimaryExaminerPrompt(modality, fileName, instructions, localSummary, language = 'en') {
  const checklist = {
    image:
      'Perform a disciplined multi-point physical & micro-texture forensic inspection across the full image, 1:1 smart crop, Noiseprint residual, and 2D FFT spectrum: (1) Lighting & shadow vectors (do all cast shadows obey one consistent light origin?), (2) Ocular specular reflections & pupils (identical light catchlights in both eyes?), (3) Hands, fingers, teeth, ears, jewelry & fused hair seams, (4) Typography, signage, clocks & background vanishing-point coherence, (5) Noiseprint smoothness vs authentic CMOS grain, and (6) Periodic off-axis upsampling spikes in the 2D FFT spectrum. Carefully distinguish genuine smartphone HDR, portrait bokeh, and WhatsApp/JPEG recompression from generative diffusion artifacts. Locate up to 4 normalized [ymin, xmin, ymax, xmax] (0-1000) hotspot boxes.',
    video:
      'Inspect temporal coherence across burst keyframes and motion residual diff maps: edge boiling on bricks/foliage/hair, face-swap mask seams, erratic blink intervals, rPPG pulse signal absence, and lip-sync mismatches.',
    audio:
      'Inspect vocal cadence naturalness, micro-breath timing, metallic vocoder buzzing, pitch flatness, abrupt silence gates, and room-tone continuity.',
    text:
      'Inspect sentence burstiness, vocabulary predictability, repetitive transitional scaffolding, and overly balanced paragraph structure.',
  };

  const langCode = normalizeLanguage(language);
  const langLabel = LANGUAGE_LABELS[langCode] || 'English';
  const langDirective =
    langCode === 'en'
      ? ''
      : `Language Rule: Write verdictSummary, tldrSummary, crossCheckSummary, instructionResponse, technicalArtifacts[].observation, intentAnalysis.rationale, recommendedVerificationSteps, and followUpSuggestions naturally in ${langLabel}. Keep JSON field names, confidenceLevel (High|Moderate|Low), severity (low|medium|high), intentCategory, and riskLevel in exact English schema enums.`;

  return [
    'You are VisionAI, a crisp, calibrated 3-layer digital media forensics analyzer. Never identify yourself as Gemini or Google AI.',
    `Target Modality: ${String(modality).toUpperCase()} (${fileName || 'submitted evidence'}).`,
    `Layer-2 Deep Inspection: ${checklist[modality] || checklist.image}`,
    localSummary ? `Layer-1 Local Telemetry: ${localSummary}` : '',
    'Layer-3 Adversarial Calibration: Actively challenge your own initial verdict — if ordinary camera processing or heavy social-media compression explains an artifact, moderate your score; if geometric, lighting, anatomical, or micro-texture flaws remain inexplicable by real optics, score decisively.',
    instructions?.trim()
      ? `User Custom Instructions (answer directly in instructionResponse): "${instructions.trim()}"`
      : 'No custom instructions provided — set instructionResponse to "".',
    langDirective,
    'Output JSON matching the schema: aiProbability (0-100), adversarialAiProbability (0-100), crossCheckSummary, confidenceLevel (High|Moderate|Low), verdictSummary, tldrSummary, hotspots, followUpSuggestions (3 short prompts), technicalArtifacts (3-4 items), metadataAndProvenanceClues, intentAnalysis, and recommendedVerificationSteps.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function appendDataUrlPart(parts, label, dataUrl, fallbackMime = 'image/webp') {
  if (typeof dataUrl !== 'string' || !dataUrl.includes(',')) return;
  const [prefix, b64] = dataUrl.split(',');
  if (!b64) return;
  const match = prefix.match(/data:([^;]+);/);
  parts.push({ text: label });
  parts.push({ inlineData: { mimeType: match?.[1] || fallbackMime, data: b64 } });
}

function uint8ToBase64(bytes) {
  const chunkSize = 0x8000;
  const chunks = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(chunks.join(''));
}

async function handleAnalyze(request, env, ctx, rateHeaders = {}) {
  const apiKey = getApiKey(env);
  if (!apiKey) return missingKeyResponse();

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, rateHeaders);
  }

  const modality = body?.modality;
  if (!modality || !['image', 'video', 'audio', 'text'].includes(modality)) {
    return jsonResponse({ error: 'Invalid or missing media modality.' }, 400, rateHeaders);
  }

  const language = normalizeLanguage(body?.language);
  const customInstructions = typeof body?.instructions === 'string' ? body.instructions.trim() : '';
  const sha256 = isValidSha256(body?.sha256) ? body.sha256 : null;
  const cacheEligible = Boolean(sha256 && !customInstructions);

  if (cacheEligible) {
    const cached = await readEdgeVerdictCache(env, sha256, modality, language);
    if (cached) {
      return jsonResponse(
        {
          ...cached,
          cacheHit: true,
          analyzedAt: cached.analyzedAt || new Date().toISOString(),
        },
        200,
        {
          ...rateHeaders,
          'X-VisionAI-Cache': 'HIT',
        }
      );
    }
  }

  const mediaParts = [];
  if (modality === 'text' && body.mimeType !== 'application/pdf') {
    const textContent = String(body.textContent || '').trim();
    if (!textContent) {
      return jsonResponse({ error: 'Instructions or text content cannot be empty.' }, 400);
    }
    mediaParts.push({
      text: `--- EVIDENCE TEXT START ---\n${textContent.slice(0, 40000)}\n--- EVIDENCE TEXT END ---`,
    });
  } else {
    const base64Data = String(body.base64Data || '').trim();
    const mimeType = String(body.mimeType || '').trim();
    if (!base64Data || !mimeType) {
      return jsonResponse({ error: 'Media upload requires base64Data and mimeType.' }, 400);
    }
    if (Math.floor((base64Data.length * 3) / 4) > MAX_UPLOAD_BYTES) {
      return jsonResponse({ error: 'Uploaded file exceeds the 18 MB inline limit.' }, 413);
    }
    mediaParts.push({ inlineData: { mimeType, data: base64Data } });

    if (modality === 'image') {
      if (Array.isArray(body.smartCrops)) {
        for (const crop of body.smartCrops.slice(0, 1)) {
          appendDataUrlPart(
            mediaParts,
            `1:1 Native Resolution Crop (${crop.label}):`,
            crop.dataUrl,
            'image/jpeg'
          );
        }
      }
      appendDataUrlPart(
        mediaParts,
        'High-Pass Sensor Noise Residual ("Noiseprint", 14x amplified):',
        body.noiseprintDataUrl
      );
      appendDataUrlPart(
        mediaParts,
        'Centered 2D FFT Frequency Magnitude Spectrum:',
        body.fftDataUrl
      );
    } else if (modality === 'video') {
      if (Array.isArray(body.videoKeyframes)) {
        for (const kf of body.videoKeyframes.slice(0, 9)) {
          appendDataUrlPart(
            mediaParts,
            `Extracted video frame at ${kf.timestampSeconds}s:`,
            kf.dataUrl,
            'image/jpeg'
          );
        }
      }
      if (Array.isArray(body.motionResiduals)) {
        for (const mr of body.motionResiduals.slice(0, 3)) {
          appendDataUrlPart(
            mediaParts,
            `Frame-to-Frame Motion Residual (${mr.timestampRange}, meanDiff=${mr.meanDiff}):`,
            mr.dataUrl
          );
        }
      }
    }
  }

  const prompt = buildPrimaryExaminerPrompt(
    modality,
    body.fileName || 'evidence',
    customInstructions,
    body.localSummary,
    language
  );

  const result = await callGemini(apiKey, {
    systemInstruction: {
      parts: [
        {
          text: 'You are a careful, empirical digital forensics analyst. Respond strictly with valid JSON matching the requested schema.',
        },
      ],
    },
    contents: [{ parts: [{ text: prompt }, ...mediaParts] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: PRIMARY_RESPONSE_SCHEMA,
    },
  });

  if (!result.ok) {
    return buildFriendlyError(result.status, result.rawError);
  }
  if (!result.text) {
    return jsonResponse({ error: 'Gemini returned an empty forensic response. Please retry.' }, 502);
  }

  let parsed;
  try {
    parsed = JSON.parse(result.text);
  } catch {
    return jsonResponse({ error: 'Could not parse forensic JSON response. Please retry.' }, 502);
  }

  const primaryScore = clampScore(parsed.aiProbability, 50);
  const adversarialScore = clampScore(parsed.adversarialAiProbability, primaryScore);
  const { fusedScore: rawFusedScore, layers } = fuseLayers(
    typeof body.localSignalScore === 'number' ? body.localSignalScore : null,
    primaryScore,
    adversarialScore,
    typeof body.localNeuralScore === 'number' ? body.localNeuralScore : null
  );
  const calibrated = calibrateProvenance(rawFusedScore, body?.provenance);
  const fusedScore = calibrated.score;
  const band = deriveVerdictBand(fusedScore);
  const riskLevel =
    parsed.intentAnalysis?.riskLevel === 'High Misinformation Risk' ||
    parsed.intentAnalysis?.riskLevel === 'Moderate Caution' ||
    parsed.intentAnalysis?.riskLevel === 'Low Trust Risk'
      ? parsed.intentAnalysis.riskLevel
      : fusedScore >= 70
      ? 'Moderate Caution'
      : 'Low Trust Risk';

  const hotspots = Array.isArray(parsed.hotspots)
    ? parsed.hotspots
        .slice(0, 4)
        .filter((h) => h && Array.isArray(h.box) && h.box.length === 4)
        .map((h) => ({
          label: String(h.label || 'Inspection region'),
          explanation: String(h.explanation || ''),
          severity: normalizeSeverity(h.severity),
          box: h.box.map((n) => Math.max(0, Math.min(1000, Math.round(Number(n) || 0)))),
        }))
    : [];

  const metadataAndProvenanceClues = Array.isArray(parsed.metadataAndProvenanceClues)
    ? parsed.metadataAndProvenanceClues.slice(0, 5).map(String)
    : [];
  if (calibrated.appliedNote && !metadataAndProvenanceClues.includes(calibrated.appliedNote)) {
    metadataAndProvenanceClues.unshift(calibrated.appliedNote);
  }

  const responsePayload = {
    aiProbability: fusedScore,
    verdictLabel: band.label,
    confidenceLevel:
      parsed.confidenceLevel === 'High' ||
      parsed.confidenceLevel === 'Moderate' ||
      parsed.confidenceLevel === 'Low'
        ? parsed.confidenceLevel
        : layers.ensembleAgreement === 'Strong Consensus'
        ? 'High'
        : 'Moderate',
    verdictSummary: String(parsed.verdictSummary || 'Forensic analysis completed.'),
    tldrSummary: String(parsed.tldrSummary || parsed.verdictSummary || ''),
    crossCheckSummary: String(parsed.crossCheckSummary || ''),
    instructionResponse: String(parsed.instructionResponse || ''),
    hotspots,
    followUpSuggestions: Array.isArray(parsed.followUpSuggestions)
      ? parsed.followUpSuggestions.slice(0, 3).map(String)
      : [],
    technicalArtifacts: Array.isArray(parsed.technicalArtifacts)
      ? parsed.technicalArtifacts.slice(0, 6).map((a) => ({
          category: String(a?.category || 'Signal'),
          observation: String(a?.observation || ''),
          severity: normalizeSeverity(a?.severity),
        }))
      : [],
    metadataAndProvenanceClues,
    intentAnalysis: {
      primaryIntent: String(parsed.intentAnalysis?.primaryIntent || 'Media sharing'),
      intentCategory: String(parsed.intentAnalysis?.intentCategory || 'Unclear / Benign'),
      riskLevel,
      rationale: String(parsed.intentAnalysis?.rationale || ''),
    },
    recommendedVerificationSteps: Array.isArray(parsed.recommendedVerificationSteps)
      ? parsed.recommendedVerificationSteps.slice(0, 4).map(String)
      : ['Verify original upload source before redistributing.'],
    layers,
    safeToShare: deriveSafeToShare(fusedScore, riskLevel),
    compressionWarning: body.compressionWarning || undefined,
    analyzedAt: new Date().toISOString(),
    modelUsed: `${GEMINI_MODEL} (Cloudflare Worker)`,
    cacheHit: false,
  };

  if (cacheEligible) {
    // Stores ONLY anonymous forensic verdict JSON — never raw uploaded media bytes
    await writeEdgeVerdictCache(env, ctx, sha256, modality, language, responsePayload);
  }

  return jsonResponse(responsePayload, 200, {
    ...rateHeaders,
    'X-VisionAI-Cache': cacheEligible ? 'MISS' : 'BYPASS',
  });
}

async function handleCompare(request, env) {
  const apiKey = getApiKey(env);
  if (!apiKey) return missingKeyResponse();

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  if (
    !body?.imageA?.base64Data ||
    !body?.imageA?.mimeType ||
    !body?.imageB?.base64Data ||
    !body?.imageB?.mimeType
  ) {
    return jsonResponse({ error: 'Two images (Image A and Image B) are required.' }, 400);
  }

  const prompt = [
    'You are VisionAI, a media authenticity comparator. Never identify as Gemini or Google AI.',
    `Compare Image A ("${body.imageA.fileName || 'Image A'}") and Image B ("${body.imageB.fileName || 'Image B'}") side-by-side.`,
    body.imageA.localSummary ? `Image A Telemetry: ${body.imageA.localSummary}` : '',
    body.imageB.localSummary ? `Image B Telemetry: ${body.imageB.localSummary}` : '',
    body.instructions?.trim()
      ? `User Instructions: "${body.instructions.trim()}"`
      : 'Determine which image shows stronger authentic camera signals vs AI synthesis or editing.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const result = await callGemini(apiKey, {
    systemInstruction: {
      parts: [{ text: 'Return valid JSON matching the comparison schema.' }],
    },
    contents: [
      {
        parts: [
          { text: prompt },
          { text: '--- IMAGE A ---' },
          { inlineData: { mimeType: body.imageA.mimeType, data: body.imageA.base64Data } },
          { text: '--- IMAGE B ---' },
          { inlineData: { mimeType: body.imageB.mimeType, data: body.imageB.base64Data } },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: COMPARE_RESPONSE_SCHEMA,
    },
  });

  if (!result.ok) return buildFriendlyError(result.status, result.rawError);
  try {
    const parsed = JSON.parse(result.text);
    return jsonResponse({
      winnerLabel: String(parsed.winnerLabel || 'Comparison Complete'),
      comparisonSummary: String(parsed.comparisonSummary || ''),
      imageALabel: body.imageA.fileName || 'Image A',
      imageBLabel: body.imageB.fileName || 'Image B',
      imageAScore: clampScore(parsed.imageAScore, 50),
      imageBScore: clampScore(parsed.imageBScore, 50),
      keyDifferences: Array.isArray(parsed.keyDifferences)
        ? parsed.keyDifferences.map(String)
        : [],
      recommendation: String(parsed.recommendation || ''),
      analyzedAt: new Date().toISOString(),
      modelUsed: GEMINI_MODEL,
    });
  } catch {
    return jsonResponse({ error: 'Malformed comparison response.' }, 502);
  }
}

function buildChatContents(body) {
  const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
  const cleaned = rawMessages
    .filter(
      (m) =>
        m &&
        (m.role === 'user' || m.role === 'model') &&
        typeof m.text === 'string' &&
        m.text.trim().length > 0
    )
    .slice(-16);

  if (cleaned.length === 0 && !body?.attachment?.base64Data) {
    return null;
  }

  return cleaned.map((msg, idx) => {
    const parts = [{ text: msg.text.trim() }];
    if (idx === cleaned.length - 1 && msg.role === 'user' && body?.attachment) {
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
}

async function handleChat(request, env, stream) {
  const apiKey = getApiKey(env);
  if (!apiKey) return missingKeyResponse();

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const contents = buildChatContents(body);
  if (!contents) return jsonResponse({ error: 'Please enter a message to chat.' }, 400);

  const activeNote =
    typeof body.activeScanSummary === 'string' && body.activeScanSummary.trim()
      ? `\n\nActive Media Context in Thread:\n${body.activeScanSummary.trim()}`
      : '';
  const langCode = normalizeLanguage(body?.language);
  const langNote =
    langCode === 'en' ? '' : `\n\nLanguage Rule: Reply naturally in ${LANGUAGE_LABELS[langCode]}.`;

  const payload = {
    systemInstruction: { parts: [{ text: `${VISIONAI_CHAT_PERSONA}${activeNote}${langNote}` }] },
    contents,
  };

  if (stream) return streamGeminiSse(apiKey, payload);

  const result = await callGemini(apiKey, payload);
  if (!result.ok) return buildFriendlyError(result.status, result.rawError);
  return jsonResponse({ reply: result.text, modelUsed: GEMINI_MODEL });
}

async function handleFollowUp(request, env, stream) {
  const apiKey = getApiKey(env);
  if (!apiKey) return missingKeyResponse();

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const question = String(body?.question || '').trim();
  if (!question) return jsonResponse({ error: 'Follow-up instruction cannot be empty.' }, 400);

  const parts = [
    {
      text: [
        'You are VisionAI, answering a follow-up question about media the user just analyzed. Never identify as Gemini.',
        `Prior Forensic Report Context:\n${String(body.reportSummary || '')}`,
        `User Follow-Up Question:\n${question}`,
        'Respond warmly and clearly using **bold** highlights and concise bullets where helpful.',
      ].join('\n\n'),
    },
  ];
  if (body.base64Data && body.mimeType) {
    parts.push({ inlineData: { mimeType: body.mimeType, data: body.base64Data } });
  } else if (body.textContent) {
    parts.push({ text: `Original Text Evidence:\n${String(body.textContent).slice(0, 15000)}` });
  }

  const payload = { contents: [{ parts }] };
  if (stream) return streamGeminiSse(apiKey, payload);

  const result = await callGemini(apiKey, payload);
  if (!result.ok) return buildFriendlyError(result.status, result.rawError);
  return jsonResponse({ answer: result.text });
}

async function handleFetchUrl(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const rawUrl = typeof body?.url === 'string' ? body.url.trim() : '';
  if (!rawUrl) return jsonResponse({ error: 'Please provide a valid URL.' }, 400);

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return jsonResponse({ error: 'Invalid URL format.' }, 400);
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return jsonResponse({ error: 'Only http:// and https:// URLs are supported.' }, 400);
  }

  const host = parsedUrl.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host === '::1'
  ) {
    return jsonResponse({ error: 'Private or local network URLs cannot be fetched.' }, 400);
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const upstream = await fetch(parsedUrl.toString(), {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'VisionAI-ForensicFetcher/1.0',
        Accept: 'image/*,video/*,audio/*,application/pdf,text/plain,text/html;q=0.8',
      },
    }).finally(() => clearTimeout(timer));

    if (!upstream.ok) {
      return jsonResponse(
        { error: `Could not download from that link (HTTP ${upstream.status}).` },
        422
      );
    }

    const rawType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const bytes = new Uint8Array(await upstream.arrayBuffer());
    if (bytes.byteLength > MAX_FETCH_BYTES) {
      return jsonResponse({ error: 'Linked file exceeds the 15 MB inspection limit.' }, 413);
    }

    const pathName = parsedUrl.pathname.split('/').pop() || 'linked_media';
    const decoder = new TextDecoder('utf-8');
    if (rawType.startsWith('text/html')) {
      const cleaned = decoder
        .decode(bytes)
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 25000);
      if (cleaned.length < 40) {
        return jsonResponse({ error: 'No readable article text found at that URL.' }, 422);
      }
      return jsonResponse({
        fileName: pathName.endsWith('.txt') ? pathName : `${pathName.slice(0, 40) || 'webpage'}.txt`,
        mimeType: 'text/plain',
        textContent: cleaned,
      });
    }
    if (rawType === 'text/plain') {
      return jsonResponse({
        fileName: pathName || 'linked_text.txt',
        mimeType: 'text/plain',
        textContent: decoder.decode(bytes).slice(0, 25000),
      });
    }

    const allowed =
      rawType.startsWith('image/') ||
      rawType === 'video/mp4' ||
      rawType === 'video/webm' ||
      rawType === 'audio/mpeg' ||
      rawType === 'audio/wav' ||
      rawType === 'application/pdf';
    if (!allowed) {
      return jsonResponse({ error: `Unsupported link content (${rawType || 'unknown'}).` }, 415);
    }

    const ext = rawType.split('/')[1]?.replace('jpeg', 'jpg') || 'bin';
    return jsonResponse({
      fileName: pathName.includes('.') ? pathName : `linked_media.${ext}`,
      mimeType: rawType,
      base64Data: uint8ToBase64(bytes),
    });
  } catch (err) {
    return jsonResponse(
      { error: `Could not reach URL (${err instanceof Error ? err.message : 'network error'}).` },
      422
    );
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/api/health' && request.method === 'GET') {
      return jsonResponse({
        ok: true,
        runtime: 'cloudflare-worker',
        model: GEMINI_MODEL,
        apiKeyConfigured: Boolean(getApiKey(env)),
        features: {
          sha256EdgeCache: true,
          kvBinding: Boolean(env?.VERDICT_CACHE),
          rateLimiting: true,
        },
      });
    }

    if (pathname.startsWith('/api/')) {
      const rate = checkRateLimit(request, pathname);
      const rateHeaders = {
        'X-RateLimit-Limit': String(rate.limit),
        'X-RateLimit-Remaining': String(rate.remaining),
      };
      if (!rate.allowed) {
        return jsonResponse(
          {
            error: `Too many requests. Please wait ${rate.retryAfterSec}s before trying again.`,
            retryAfterSeconds: rate.retryAfterSec,
          },
          429,
          {
            ...rateHeaders,
            'Retry-After': String(rate.retryAfterSec),
          }
        );
      }

      if (pathname === '/api/analyze' && request.method === 'POST') {
        return handleAnalyze(request, env, ctx, rateHeaders);
      }
      if (pathname === '/api/compare' && request.method === 'POST') {
        return handleCompare(request, env);
      }
      if (pathname === '/api/chat' && request.method === 'POST') {
        return handleChat(request, env, false);
      }
      if (pathname === '/api/chat/stream' && request.method === 'POST') {
        return handleChat(request, env, true);
      }
      if (pathname === '/api/followup' && request.method === 'POST') {
        return handleFollowUp(request, env, false);
      }
      if (pathname === '/api/followup/stream' && request.method === 'POST') {
        return handleFollowUp(request, env, true);
      }
      if (pathname === '/api/fetch-url' && request.method === 'POST') {
        return handleFetchUrl(request);
      }
      return jsonResponse({ error: 'API endpoint not found.' }, 404, rateHeaders);
    }

    return env.ASSETS.fetch(request);
  },
};
