import { validateComparisonResponse } from '../../src/utils/forensics.ts';
import {
  COMPARE_RESPONSE_SCHEMA,
  type PagesContext,
  buildGenerationConfig,
  callGeminiWithFallback,
  errorResponse,
  getApiKey,
  jsonResponse,
  missingKeyResponse,
} from '../_shared/gemini.ts';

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

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const apiKey = getApiKey(context.env);
  if (!apiKey) {
    return missingKeyResponse();
  }

  let body: Partial<CompareRequestBody>;
  try {
    body = (await context.request.json()) as Partial<CompareRequestBody>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  if (
    !body.imageA?.base64Data ||
    !body.imageA?.mimeType ||
    !body.imageB?.base64Data ||
    !body.imageB?.mimeType
  ) {
    return jsonResponse(
      { error: 'Two images (Image A and Image B) are required to compare.' },
      400
    );
  }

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
    const { text: rawText, modelUsed } = await callGeminiWithFallback(apiKey, (model) => ({
      systemInstruction: {
        parts: [
          {
            text: 'You are VisionAI. Return valid JSON matching the comparison schema.',
          },
        ],
      },
      contents: [
        {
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
      ],
      generationConfig: buildGenerationConfig(
        model,
        {
          responseMimeType: 'application/json',
          responseSchema: COMPARE_RESPONSE_SCHEMA,
        },
        { thinkingLevel: 'LOW' }
      ),
    }));

    if (!rawText) {
      return jsonResponse({ error: 'Comparison returned empty response.' }, 502);
    }

    const parsed = JSON.parse(rawText);
    const normalized = validateComparisonResponse(
      parsed,
      body.imageA.fileName || 'Image A',
      body.imageB.fileName || 'Image B',
      modelUsed
    );
    return jsonResponse(normalized);
  } catch (err: unknown) {
    return errorResponse(err);
  }
}
