import type { MediaModality } from '../types/forensics';

export const MAX_GEMINI_IMAGE_DIMENSION = 1024;
export const MAX_GEMINI_IMAGE_QUALITY = 0.82;
export const MAX_GEMINI_IMAGE_BYTES = 900 * 1024;
export const MAX_VIDEO_DURATION_SECONDS = 60;
export const MAX_AUDIO_DURATION_SECONDS = 120;
export const MAX_VIDEO_PAYLOAD_BYTES = 12 * 1024 * 1024;
export const MAX_AUDIO_PAYLOAD_BYTES = 8 * 1024 * 1024;

export function shouldCompressImageForApi(
  width: number,
  height: number,
  fileSizeBytes: number
): boolean {
  return (
    Math.max(width, height) > MAX_GEMINI_IMAGE_DIMENSION ||
    fileSizeBytes > MAX_GEMINI_IMAGE_BYTES
  );
}

export function computeTargetDimensions(
  width: number,
  height: number,
  maxDimension = MAX_GEMINI_IMAGE_DIMENSION
): { width: number; height: number } {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const longest = Math.max(safeW, safeH);
  const scale = Math.min(1, maxDimension / longest);
  return {
    width: Math.max(32, Math.round(safeW * scale)),
    height: Math.max(32, Math.round(safeH * scale)),
  };
}

export function validateMediaPayloadSize(
  modality: MediaModality,
  fileSizeBytes: number,
  fileName: string
): string | null {
  const mb = (fileSizeBytes / (1024 * 1024)).toFixed(1);
  if (modality === 'video' && fileSizeBytes > MAX_VIDEO_PAYLOAD_BYTES) {
    return `Video "${fileName}" is ${mb} MB. To keep analysis fast on the free tier, please upload a clip under 12 MB (up to 60 seconds).`;
  }
  if (modality === 'audio' && fileSizeBytes > MAX_AUDIO_PAYLOAD_BYTES) {
    return `Audio "${fileName}" is ${mb} MB. To keep analysis fast on the free tier, please upload a clip under 8 MB (up to 2 minutes).`;
  }
  return null;
}

export function validateMediaDuration(
  modality: MediaModality,
  durationSeconds: number | undefined,
  fileName: string
): string | null {
  if (typeof durationSeconds !== 'number' || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return null;
  }
  if (modality === 'video' && durationSeconds > MAX_VIDEO_DURATION_SECONDS) {
    const rounded = Math.ceil(durationSeconds);
    return `Video "${fileName}" is ${rounded}s long. For fast free-tier inspection, please trim it to 60 seconds or shorter and try again.`;
  }
  if (modality === 'audio' && durationSeconds > MAX_AUDIO_DURATION_SECONDS) {
    const rounded = Math.ceil(durationSeconds);
    return `Audio "${fileName}" is ${rounded}s long. For fast free-tier inspection, please trim it to 2 minutes (120s) or shorter and try again.`;
  }
  return null;
}
