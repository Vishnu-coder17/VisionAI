import {
  FALLBACK_MODEL,
  FREE_TIER_MODEL_CHAIN,
  PRIMARY_MODEL,
  type PagesContext,
  getApiKey,
  getCoolingModels,
  jsonResponse,
} from '../_shared/gemini.ts';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  return jsonResponse({
    ok: true,
    runtime: 'cloudflare-pages',
    model: PRIMARY_MODEL,
    fallbackModel: FALLBACK_MODEL,
    modelChain: FREE_TIER_MODEL_CHAIN,
    coolingModels: getCoolingModels(),
    apiKeyConfigured: Boolean(getApiKey(context.env)),
  });
}
