import { type PagesContext, jsonResponse } from '../_shared/gemini.ts';

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    chunks.push(String.fromCharCode(...slice));
  }
  return btoa(chunks.join(''));
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  let body: { url?: unknown };
  try {
    body = (await context.request.json()) as { url?: unknown };
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const rawUrl = typeof body?.url === 'string' ? body.url.trim() : '';
  if (!rawUrl) {
    return jsonResponse({ error: 'Please provide a valid URL.' }, 400);
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return jsonResponse({ error: 'Invalid URL format.' }, 400);
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return jsonResponse({ error: 'Only http:// and https:// URLs are supported.' }, 400);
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
    return jsonResponse({ error: 'Private or local network URLs cannot be fetched.' }, 400);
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
      return jsonResponse(
        {
          error: `Could not download from that link (HTTP ${upstream.status}). Try saving the image and using "Add your image".`,
        },
        422
      );
    }

    const rawType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const contentLen = Number(upstream.headers.get('content-length') || '0');
    if (contentLen > 15 * 1024 * 1024) {
      return jsonResponse({ error: 'Linked file exceeds the 15 MB inspection limit.' }, 413);
    }

    const bytes = new Uint8Array(await upstream.arrayBuffer());
    if (bytes.byteLength > 15 * 1024 * 1024) {
      return jsonResponse({ error: 'Linked file exceeds the 15 MB inspection limit.' }, 413);
    }

    const pathName = parsedUrl.pathname.split('/').pop() || 'linked_media';
    const decoder = new TextDecoder('utf-8');

    if (rawType.startsWith('text/html')) {
      const html = decoder.decode(bytes);
      const cleaned = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 25000);
      if (cleaned.length < 40) {
        return jsonResponse({ error: 'No readable article text or media found at that URL.' }, 422);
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

    const allowedMedia =
      rawType.startsWith('image/') ||
      rawType === 'video/mp4' ||
      rawType === 'video/webm' ||
      rawType === 'audio/mpeg' ||
      rawType === 'audio/wav' ||
      rawType === 'application/pdf';

    if (!allowedMedia) {
      return jsonResponse(
        {
          error: `Unsupported link content (${rawType || 'unknown'}). Direct links to JPG, PNG, WEBP, MP4, MP3, WAV, PDF, or articles are supported.`,
        },
        415
      );
    }

    const ext = rawType.split('/')[1]?.replace('jpeg', 'jpg') || 'bin';
    const fileName = pathName.includes('.') ? pathName : `linked_media.${ext}`;
    return jsonResponse({
      fileName,
      mimeType: rawType,
      base64Data: uint8ToBase64(bytes),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to fetch link.';
    return jsonResponse(
      {
        error: `Could not reach URL (${msg}). Try downloading the image and uploading via "Add your image".`,
      },
      422
    );
  }
}
