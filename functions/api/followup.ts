import {
  FAST_CHAT_MODEL_CHAIN,
  type GeminiPart,
  type PagesContext,
  buildGenerationConfig,
  callGeminiWithFallback,
  chatThinkingLevelForModel,
  errorResponse,
  getApiKey,
  jsonResponse,
  missingKeyResponse,
} from '../_shared/gemini.ts';

interface FollowUpRequestBody {
  question: string;
  reportSummary: string;
  mimeType?: string;
  base64Data?: string;
  textContent?: string;
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const apiKey = getApiKey(context.env);
  if (!apiKey) {
    return missingKeyResponse();
  }

  let body: Partial<FollowUpRequestBody>;
  try {
    body = (await context.request.json()) as Partial<FollowUpRequestBody>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const question = (body.question || '').trim();
  const reportSummary = (body.reportSummary || '').trim();
  if (!question) {
    return jsonResponse({ error: 'Follow-up instruction cannot be empty.' }, 400);
  }

  const parts: GeminiPart[] = [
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
    parts.push({ inlineData: { mimeType: body.mimeType, data: body.base64Data } });
  } else if (body.textContent) {
    parts.push({
      text: `Original Text Evidence:\n${body.textContent.slice(0, 15000)}`,
    });
  }

  try {
    const { text } = await callGeminiWithFallback(
      apiKey,
      (model) => ({
        contents: [{ parts }],
        generationConfig: buildGenerationConfig(
          model,
          {},
          { thinkingLevel: chatThinkingLevelForModel(model) }
        ),
      }),
      { chain: FAST_CHAT_MODEL_CHAIN }
    );
    return jsonResponse({ answer: text });
  } catch (err: unknown) {
    return errorResponse(err);
  }
}
