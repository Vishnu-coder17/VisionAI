import {
  FAST_CHAT_MODEL_CHAIN,
  VISIONAI_CHAT_PERSONA,
  type GeminiPart,
  type PagesContext,
  buildGenerationConfig,
  callGeminiWithFallback,
  chatThinkingLevelForModel,
  errorResponse,
  getApiKey,
  jsonResponse,
  missingKeyResponse,
  selectChatImageResolution,
} from '../_shared/gemini.ts';

interface ChatRequestBody {
  messages: Array<{ role: 'user' | 'model'; text: string }>;
  activeScanSummary?: string;
  attachment?: {
    fileName?: string;
    mimeType?: string;
    base64Data?: string;
    textContent?: string;
  };
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const apiKey = getApiKey(context.env);
  if (!apiKey) {
    return missingKeyResponse();
  }

  let body: Partial<ChatRequestBody>;
  try {
    body = (await context.request.json()) as Partial<ChatRequestBody>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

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
    return jsonResponse({ error: 'Please enter a message to chat.' }, 400);
  }

  const contents = cleanedMessages.map((msg, idx) => {
    const isLastUser = idx === cleanedMessages.length - 1 && msg.role === 'user';
    const parts: GeminiPart[] = [{ text: msg.text.trim() }];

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
  const lastUserPrompt = cleanedMessages[cleanedMessages.length - 1]?.text || '';
  const hasImageAttachment = Boolean(body.attachment?.mimeType?.startsWith('image/'));

  try {
    const { text: reply, modelUsed } = await callGeminiWithFallback(
      apiKey,
      (model) => ({
        systemInstruction: {
          parts: [{ text: `${VISIONAI_CHAT_PERSONA}${activeScanNote}` }],
        },
        contents,
        generationConfig: buildGenerationConfig(
          model,
          {},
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

    if (!reply) {
      return jsonResponse({ error: 'VisionAI returned an empty reply. Please try again.' }, 502);
    }

    return jsonResponse({ reply, modelUsed });
  } catch (err: unknown) {
    return errorResponse(err);
  }
}
