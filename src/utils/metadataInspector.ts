import type { MetadataInspectionResult } from '../types/forensics';

const KNOWN_AI_SIGNATURE_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'C2PA / Content Credentials', regex: /c2pa|contentcredentials|jumbf/i },
  {
    label: 'IPTC Trained Algorithmic Media',
    regex: /trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia/i,
  },
  { label: 'Midjourney', regex: /midjourney/i },
  { label: 'DALL-E / OpenAI', regex: /dall[-_\s]?e|openai/i },
  { label: 'Stable Diffusion / ComfyUI', regex: /stable\s?diffusion|comfyui|automatic1111|a1111|sdxl/i },
  { label: 'Adobe Firefly', regex: /adobe\s?firefly|firefly/i },
  { label: 'Google Imagen / SynthID', regex: /imagen|synthid|made\s?with\s?google\s?ai/i },
  { label: 'Flux / Black Forest Labs', regex: /black\s?forest\s?labs|flux\.1/i },
  { label: 'AI Generation Prompt Metadata', regex: /negative\s?prompt|cfg\s?scale|sampler\s?:/i },
];

function readUint16(view: DataView, offset: number, littleEndian: boolean): number {
  if (offset < 0 || offset + 2 > view.byteLength) return 0;
  return view.getUint16(offset, littleEndian);
}

function readUint32(view: DataView, offset: number, littleEndian: boolean): number {
  if (offset < 0 || offset + 4 > view.byteLength) return 0;
  return view.getUint32(offset, littleEndian);
}

function readRational(
  view: DataView,
  tiffStart: number,
  offsetVal: number,
  littleEndian: boolean
): number | undefined {
  const pos = tiffStart + offsetVal;
  if (pos < 0 || pos + 8 > view.byteLength) return undefined;
  const num = readUint32(view, pos, littleEndian);
  const den = readUint32(view, pos + 4, littleEndian);
  if (!den) return undefined;
  return num / den;
}

function readAscii(bytes: Uint8Array, start: number, maxLen: number): string {
  if (start < 0 || start >= bytes.length) return '';
  const end = Math.min(bytes.length, start + maxLen);
  let out = '';
  for (let i = start; i < end; i++) {
    const code = bytes[i];
    if (code === 0) break;
    if (code >= 32 && code <= 126) {
      out += String.fromCharCode(code);
    }
  }
  return out.trim();
}

function scanAsciiForAiSignatures(text: string): {
  signatures: string[];
  hasC2pa: boolean;
} {
  const found = new Set<string>();
  let hasC2pa = false;

  for (const item of KNOWN_AI_SIGNATURE_PATTERNS) {
    if (item.regex.test(text)) {
      found.add(item.label);
      if (item.label.startsWith('C2PA')) {
        hasC2pa = true;
      }
    }
  }

  return { signatures: Array.from(found), hasC2pa };
}

function parseTiffIfd(
  bytes: Uint8Array,
  view: DataView,
  tiffStart: number
): Partial<MetadataInspectionResult> {
  if (tiffStart + 8 > bytes.length) return {};

  const byteOrder = readUint16(view, tiffStart, false);
  const littleEndian = byteOrder === 0x4949;
  if (!littleEndian && byteOrder !== 0x4d4d) return {};

  const magic = readUint16(view, tiffStart + 2, littleEndian);
  if (magic !== 42) return {};

  const ifd0Offset = tiffStart + readUint32(view, tiffStart + 4, littleEndian);
  const out: Partial<MetadataInspectionResult> = {
    hasExif: true,
    hasGps: false,
  };

  const readIfdEntries = (offset: number, depth = 0) => {
    if (depth > 2 || offset < tiffStart || offset + 2 > bytes.length) return;
    const count = readUint16(view, offset, littleEndian);
    const maxEntries = Math.min(count, 80);

    for (let i = 0; i < maxEntries; i++) {
      const entryOffset = offset + 2 + i * 12;
      if (entryOffset + 12 > bytes.length) break;

      const tag = readUint16(view, entryOffset, littleEndian);
      const type = readUint16(view, entryOffset + 2, littleEndian);
      const valueCount = readUint32(view, entryOffset + 4, littleEndian);
      const valueOrOffset = readUint32(view, entryOffset + 8, littleEndian);

      const getStringVal = (): string => {
        if (type !== 2 || valueCount === 0 || valueCount > 512) return '';
        if (valueCount <= 4) {
          return readAscii(bytes, entryOffset + 8, valueCount);
        }
        const strPos = tiffStart + valueOrOffset;
        return readAscii(bytes, strPos, valueCount);
      };

      const getShortVal = (): number | undefined => {
        if (type !== 3 || valueCount === 0) return undefined;
        return readUint16(view, entryOffset + 8, littleEndian);
      };

      if (tag === 0x010f) {
        const val = getStringVal();
        if (val) out.cameraMake = val;
      } else if (tag === 0x0110) {
        const val = getStringVal();
        if (val) out.cameraModel = val;
      } else if (tag === 0x0131) {
        const val = getStringVal();
        if (val) out.software = val;
      } else if (tag === 0x0132 && !out.capturedAt) {
        const val = getStringVal();
        if (val) out.capturedAt = val;
      } else if (tag === 0x9003) {
        const val = getStringVal();
        if (val) out.capturedAt = val;
      } else if (tag === 0xa434) {
        const val = getStringVal();
        if (val) out.lensModel = val;
      } else if (tag === 0x8827) {
        const iso = getShortVal();
        if (iso && iso > 0) out.isoSpeed = iso;
      } else if (tag === 0x829d && type === 5) {
        const fNum = readRational(view, tiffStart, valueOrOffset, littleEndian);
        if (fNum && fNum > 0 && fNum < 64) out.fNumber = Number(fNum.toFixed(1));
      } else if (tag === 0x920a && type === 5) {
        const fl = readRational(view, tiffStart, valueOrOffset, littleEndian);
        if (fl && fl > 0 && fl < 2000) out.focalLengthMm = Number(fl.toFixed(1));
      } else if (tag === 0x829a && type === 5) {
        const exp = readRational(view, tiffStart, valueOrOffset, littleEndian);
        if (exp && exp > 0 && exp < 3600) out.exposureTimeSec = Number(exp.toFixed(5));
      } else if (tag === 0x8769) {
        readIfdEntries(tiffStart + valueOrOffset, depth + 1);
      } else if (tag === 0x8825) {
        out.hasGps = true;
      }
    }
  };

  readIfdEntries(ifd0Offset, 0);
  return out;
}

function classifyDqtProfile(
  dqtAverages: number[],
  tableCount: number
): { fingerprint: string; avgStep: number } {
  if (tableCount === 0 || dqtAverages.length === 0) {
    return { fingerprint: 'Unavailable', avgStep: 0 };
  }
  const avgStep = Number(
    (dqtAverages.reduce((a, b) => a + b, 0) / dqtAverages.length).toFixed(1)
  );
  let fingerprint = `Generic JPEG (${tableCount} tables, step ${avgStep})`;
  if (avgStep <= 6) {
    fingerprint = `Ultra-Low Quantization / Studio Export (step ${avgStep})`;
  } else if (avgStep <= 16) {
    fingerprint = `Standard High-Quality Camera / IJG Q85–95 (step ${avgStep})`;
  } else if (avgStep <= 35) {
    fingerprint = `Medium Social / Web Recompression (step ${avgStep})`;
  } else {
    fingerprint = `Heavy Compression Quantization (step ${avgStep})`;
  }
  return { fingerprint, avgStep };
}

function evaluateExifPlausibility(meta: MetadataInspectionResult): {
  status: 'plausible' | 'suspicious' | 'stripped';
  note: string;
} {
  if (meta.aiGeneratorSignatures.length > 0) {
    return {
      status: 'suspicious',
      note: `Embedded generator/provenance tag(s): ${meta.aiGeneratorSignatures.join(', ')}.`,
    };
  }
  if (!meta.hasExif) {
    return {
      status: 'stripped',
      note: 'No hardware EXIF tags found (typical of AI generators or stripped social exports).',
    };
  }
  if (meta.software && /photoshop|gimp|lightroom|pillow|lavc|ffmpeg|comfy/i.test(meta.software)) {
    return {
      status: 'suspicious',
      note: `Post-processing software "${meta.software}" touched this file after capture.`,
    };
  }
  if (
    (meta.cameraMake || meta.cameraModel) &&
    (meta.isoSpeed || meta.fNumber || meta.focalLengthMm)
  ) {
    return {
      status: 'plausible',
      note: 'Coherent camera make/model + optical exposure telemetry present.',
    };
  }
  if (meta.cameraMake || meta.cameraModel) {
    return {
      status: 'plausible',
      note: 'Camera hardware Make/Model tags present without optical lens telemetry.',
    };
  }
  return {
    status: 'stripped',
    note: 'Minimal EXIF shell without genuine camera hardware identifiers.',
  };
}

/**
 * Pure binary metadata, JPEG DQT quantization table, and EXIF physics inspector
 * for JPEG, PNG, and WebP buffers.
 */
export function inspectBinaryMetadata(
  buffer: ArrayBuffer | Uint8Array
): MetadataInspectionResult {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const result: MetadataInspectionResult = {
    hasExif: false,
    hasXmpOrTextChunks: false,
    hasC2pa: false,
    hasGps: false,
    aiGeneratorSignatures: [],
    highlights: [],
  };

  if (bytes.length < 16) {
    result.highlights.push('File header too short for EXIF/XMP metadata inspection.');
    return result;
  }

  let collectedText = '';
  const dqtAverages: number[] = [];
  let dqtTableCount = 0;

  // 1. JPEG segment parser (SOI = 0xFF 0xD8)
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let pos = 2;
    let segments = 0;
    while (pos + 4 < bytes.length && segments < 240) {
      if (bytes[pos] !== 0xff) break;
      const marker = bytes[pos + 1];
      if (marker === 0xda || marker === 0xd9) break;

      if (marker >= 0xd0 && marker <= 0xd8) {
        pos += 2;
        continue;
      }

      const segLen = readUint16(view, pos + 2, false);
      if (segLen < 2 || pos + 2 + segLen > bytes.length) break;

      const payloadStart = pos + 4;
      const payloadLen = segLen - 2;

      if (marker === 0xdb && payloadLen >= 65) {
        // DQT (Define Quantization Table)
        let qPos = payloadStart;
        const qEnd = payloadStart + payloadLen;
        while (qPos < qEnd) {
          const pqTq = bytes[qPos++];
          const precision = (pqTq >> 4) & 0x0f; // 0 = 8-bit, 1 = 16-bit
          const entrySize = precision === 0 ? 1 : 2;
          const tableBytes = 64 * entrySize;
          if (qPos + tableBytes > qEnd) break;
          let sum = 0;
          for (let k = 0; k < 64; k++) {
            const val =
              entrySize === 1
                ? bytes[qPos + k]
                : readUint16(view, qPos + k * 2, false);
            sum += val;
          }
          dqtAverages.push(sum / 64);
          dqtTableCount++;
          qPos += tableBytes;
        }
      } else if (marker === 0xe1 && payloadLen > 6) {
        const header = readAscii(bytes, payloadStart, 32);
        if (
          bytes[payloadStart] === 0x45 &&
          bytes[payloadStart + 1] === 0x78 &&
          bytes[payloadStart + 2] === 0x69 &&
          bytes[payloadStart + 3] === 0x66
        ) {
          const exifFields = parseTiffIfd(bytes, view, payloadStart + 6);
          Object.assign(result, exifFields);
        } else if (header.includes('http://ns.adobe.com/xap') || header.includes('xmp')) {
          result.hasXmpOrTextChunks = true;
          collectedText +=
            ' ' + readAscii(bytes, payloadStart, Math.min(payloadLen, 16000));
        }
      } else if (marker === 0xeb || marker === 0xfe) {
        const segText = readAscii(bytes, payloadStart, Math.min(payloadLen, 12000));
        if (segText) {
          result.hasXmpOrTextChunks = true;
          collectedText += ' ' + segText;
        }
      }

      pos += 2 + segLen;
      segments++;
    }
  }

  // 2. PNG chunk parser
  else if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    let pos = 8;
    let chunks = 0;
    while (pos + 12 <= bytes.length && chunks < 250) {
      const chunkLen = readUint32(view, pos, false);
      const chunkType = readAscii(bytes, pos + 4, 4);
      if (pos + 12 + chunkLen > bytes.length) break;

      if (
        chunkType === 'tEXt' ||
        chunkType === 'iTXt' ||
        chunkType === 'zTXt' ||
        chunkType === 'caBX'
      ) {
        result.hasXmpOrTextChunks = true;
        const snippet = readAscii(
          bytes,
          pos + 8,
          Math.min(chunkLen, 12000)
        );
        if (snippet) collectedText += ' ' + snippet;
      } else if (chunkType === 'eXIf' && chunkLen >= 8) {
        const exifFields = parseTiffIfd(bytes, view, pos + 8);
        Object.assign(result, exifFields);
      } else if (chunkType === 'IEND') {
        break;
      }

      pos += 12 + chunkLen;
      chunks++;
    }
  }

  if (dqtTableCount > 0) {
    const dqtInfo = classifyDqtProfile(dqtAverages, dqtTableCount);
    result.dqtTableCount = dqtTableCount;
    result.dqtAverageStep = dqtInfo.avgStep;
    result.dqtFingerprint = dqtInfo.fingerprint;
  }

  const sampleLimit = Math.min(bytes.length, 65536);
  let fallbackAscii = '';
  for (let i = 0; i < sampleLimit; i++) {
    const c = bytes[i];
    fallbackAscii += c >= 32 && c <= 126 ? String.fromCharCode(c) : ' ';
  }

  const combinedText = [
    result.software || '',
    result.cameraMake || '',
    result.cameraModel || '',
    collectedText,
    fallbackAscii,
  ].join(' ');

  const { signatures, hasC2pa } = scanAsciiForAiSignatures(combinedText);
  result.aiGeneratorSignatures = signatures;
  if (hasC2pa) result.hasC2pa = true;

  if (result.hasC2pa || /c2pa|jumbf|claim_generator|trainedAlgorithmicMedia/i.test(combinedText)) {
    result.hasC2pa = true;
    const issuerRules: Array<{ label: string; regex: RegExp }> = [
      { label: 'Adobe Content Credentials', regex: /adobe\s?(firefly|photoshop|lightroom|inc)/i },
      { label: 'OpenAI', regex: /openai|dall[-_\s]?e|chatgpt/i },
      { label: 'Google / Pixel', regex: /google|pixel|imagen|synthid/i },
      { label: 'Microsoft', regex: /microsoft|bing\s?image/i },
      { label: 'Sony Camera Authenticity', regex: /sony/i },
      { label: 'Leica Camera', regex: /leica/i },
      { label: 'Nikon', regex: /nikon/i },
      { label: 'Truepic', regex: /truepic/i },
    ];
    const matchedIssuer = issuerRules.find((r) => r.regex.test(combinedText));
    if (matchedIssuer) {
      result.c2paIssuer = matchedIssuer.label;
    }

    if (/trainedAlgorithmicMedia/i.test(combinedText)) {
      result.c2paTool = 'Generative AI (trainedAlgorithmicMedia)';
    } else if (/compositeWithTrainedAlgorithmicMedia/i.test(combinedText)) {
      result.c2paTool = 'AI-Edited Composite';
    } else if (/digitalCapture/i.test(combinedText)) {
      result.c2paTool = 'Hardware Camera Capture';
    } else if (/c2pa\.edited/i.test(combinedText)) {
      result.c2paTool = 'Post-Capture Edited';
    }

    const parts = [
      result.c2paIssuer ? `Signer/Claim: ${result.c2paIssuer}` : 'Signed C2PA/JUMBF manifest detected',
      result.c2paTool ? `Origin: ${result.c2paTool}` : undefined,
    ].filter(Boolean);
    result.c2paSummary = parts.join(' · ');
  }

  const plausibility = evaluateExifPlausibility(result);
  result.exifPlausibilityStatus = plausibility.status;
  result.exifPlausibilityNote = plausibility.note;

  if (result.cameraMake || result.cameraModel) {
    const device = [result.cameraMake, result.cameraModel].filter(Boolean).join(' ');
    result.highlights.push(`Camera hardware tag: ${device}`);
  }
  if (result.lensModel) {
    result.highlights.push(`Lens metadata: ${result.lensModel}`);
  }
  if (result.focalLengthMm || result.fNumber || result.isoSpeed) {
    const optical: string[] = [];
    if (result.focalLengthMm) optical.push(`${result.focalLengthMm}mm`);
    if (result.fNumber) optical.push(`f/${result.fNumber}`);
    if (result.isoSpeed) optical.push(`ISO ${result.isoSpeed}`);
    result.highlights.push(`Optical exposure: ${optical.join(' · ')}`);
  }
  if (result.software) {
    result.highlights.push(`Software tag: ${result.software}`);
  }
  if (result.dqtFingerprint) {
    result.highlights.push(`JPEG DQT profile: ${result.dqtFingerprint}`);
  }
  if (result.capturedAt) {
    result.highlights.push(`Capture timestamp: ${result.capturedAt}`);
  }
  if (result.hasGps) {
    result.highlights.push('Embedded GPS coordinate IFD detected.');
  }
  if (result.hasC2pa) {
    result.highlights.push(
      result.c2paSummary
        ? `C2PA Content Credentials: ${result.c2paSummary}`
        : 'C2PA / Content Credentials manifest markers detected.'
    );
  }
  if (result.aiGeneratorSignatures.length > 0) {
    result.highlights.push(
      `AI tool signature(s): ${result.aiGeneratorSignatures.join(', ')}`
    );
  }
  if (result.exifPlausibilityNote) {
    result.highlights.push(`EXIF check: ${result.exifPlausibilityNote}`);
  }

  return result;
}
