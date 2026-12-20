import {
  FAST_CHAT_MODEL_CHAIN,
  type GeminiPart,
  type PagesContext,
  buildGenerationConfig,
  chatThinkingLevelForModel,
  createGeminiSseStream,
  getApiKey,
  jsonResponse,
  missingKeyResponse,
  selectChatImageResolution,
} from '../../_shared/gemini.ts';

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
        'You are **VisionAI** — a warm, friendly, intuitive AI media & deepfake assistant answering a follow-up question about evidence the user just inspected. Never identify yourself as Gemini or Google AI.',
        'Formatting & Tone: Be conversational, encouraging, and clear. Highlight important clues, tools, and takeaways with **bold** text, and use crisp bullet points (`- **Point:** detail`) when breaking down multiple observations.',
        `Prior Forensic Report Context:\n${reportSummary}`,
        `User Follow-Up Question / Instruction:\n${question}`,
        'Answer thoroughly and warmly grounded in the attached media and report, and feel free to invite a helpful next question.',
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

  return createGeminiSseStream(
    apiKey,
    (model) => ({
      contents: [{ parts }],
      generationConfig: buildGenerationConfig(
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
    FAST_CHAT_MODEL_CHAIN
  );
}
