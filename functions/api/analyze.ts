import type { MediaModality } from '../../src/types/forensics.ts';
import {
  MAX_UPLOAD_BYTES,
  validateGeminiAnalysisResponse,
} from '../../src/utils/forensics.ts';
import {
  DEFENSE_RESPONSE_SCHEMA,
  PRIMARY_RESPONSE_SCHEMA,
  type GeminiPart,
  type PagesContext,
  buildGenerationConfig,
  buildPrimaryExaminerPrompt,
  callGeminiWithFallback,
  errorResponse,
  getApiKey,
  jsonResponse,
  missingKeyResponse,
} from '../_shared/gemini.ts';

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
  videoKeyframes?: Array<{ timestampSeconds: number; dataUrl: string }>;
  motionResiduals?: Array<{ timestampRange: string; dataUrl: string; meanDiff: number }>;
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const apiKey = getApiKey(context.env);
  if (!apiKey) {
    return missingKeyResponse();
  }

  let body: Partial<AnalyzeRequestBody>;
  try {
    body = (await context.request.json()) as Partial<AnalyzeRequestBody>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const modality = body.modality;
  if (!modality || !['image', 'video', 'audio', 'text'].includes(modality)) {
    return jsonResponse({ error: 'Invalid or missing media modality.' }, 400);
  }

  const mediaParts: GeminiPart[] = [];

  if (modality === 'text' && body.mimeType !== 'application/pdf') {
    const textContent = (body.textContent || '').trim();
    if (!textContent) {
      return jsonResponse({ error: 'Instructions or text content cannot be empty.' }, 400);
    }
    mediaParts.push({
      text: `--- EVIDENCE TEXT START ---\n${textContent.slice(0, 40000)}\n--- EVIDENCE TEXT END ---`,
    });
  } else {
    const base64Data = (body.base64Data || '').trim();
    const mimeType = (body.mimeType || '').trim();
    if (!base64Data || !mimeType) {
      return jsonResponse({ error: 'Media upload requires base64Data and mimeType.' }, 400);
    }

    const estimatedBytes = Math.floor((base64Data.length * 3) / 4);
    if (estimatedBytes > MAX_UPLOAD_BYTES) {
      return jsonResponse(
        { error: 'Uploaded file exceeds the 18 MB inline analysis limit.' },
        413
      );
    }

    mediaParts.push({
      inlineData: { mimeType, data: base64Data },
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
    body.instructions,
    body.localSummary
  );

  try {
    const { text: rawText, modelUsed } = await callGeminiWithFallback(apiKey, (model) => ({
      systemInstruction: {
        parts: [
          {
            text: 'You are a careful, empirical digital forensics analyst. Respond strictly with valid JSON matching the requested schema.',
          },
        ],
      },
      contents: [{ parts: [{ text: primaryPrompt }, ...mediaParts] }],
      generationConfig: buildGenerationConfig(
        model,
        {
          responseMimeType: 'application/json',
          responseSchema: PRIMARY_RESPONSE_SCHEMA,
        },
        {
          thinkingLevel: 'LOW',
          mediaResolution:
            modality === 'image' || modality === 'video' ? 'MEDIA_RESOLUTION_HIGH' : undefined,
        }
      ),
    }));

    if (!rawText) {
      return jsonResponse(
        { error: 'VisionAI returned an empty forensic response. Please retry.' },
        502
      );
    }

    const parsedPrimary = JSON.parse(rawText) as Record<string, unknown>;
    const primaryProb = Number(parsedPrimary.aiProbability) || 50;
    const neuralDiff =
      typeof body.localNeuralScore === 'number'
        ? Math.abs(primaryProb - body.localNeuralScore)
        : 0;

    let adversarialAiProbability = parsedPrimary.adversarialAiProbability;
    let crossCheckSummary = parsedPrimary.crossCheckSummary;
    let debateSummary: string | undefined;
    let usedDebatePass = false;

    const shouldRunDefenseDebate =
      (modality === 'image' || modality === 'video') &&
      ((primaryProb >= 28 && primaryProb <= 72) || neuralDiff >= 28);

    if (shouldRunDefenseDebate) {
      try {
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
        const { text: defenseText } = await callGeminiWithFallback(
          apiKey,
          (model) => ({
            contents: [{ parts: [{ text: defensePrompt }, ...defenseParts] }],
            generationConfig: buildGenerationConfig(
              model,
              {
                responseMimeType: 'application/json',
                responseSchema: DEFENSE_RESPONSE_SCHEMA,
              },
              {
                thinkingLevel: 'LOW',
                mediaResolution: modality === 'image' ? 'MEDIA_RESOLUTION_MEDIUM' : undefined,
              }
            ),
          }),
          { startFromModel: modelUsed }
        );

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
        // Graceful fallback to Pass 1 self-audit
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
    });

    return jsonResponse(normalized);
  } catch (err: unknown) {
    return errorResponse(err);
  }
}
