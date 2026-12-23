import type { ForensicReport } from '../types/forensics';
import { deriveSafeToShareVerdict, deriveVerdictBand } from './forensics';

export interface VerdictCardSummaryData {
  score: number;
  verdictLabel: string;
  tone: 'emerald' | 'amber' | 'crimson';
  safeBadge: string;
  headline: string;
  fileName: string;
  reportId: string;
  shaPrefix: string;
  dateLabel: string;
  findings: string[];
  cacheHit: boolean;
}

/**
 * Pure helper to wrap text cleanly into lines fitting a character budget.
 * Exported separately so layout logic is unit-testable in Node.
 */
export function wrapCardText(
  text: string,
  maxCharsPerLine: number,
  maxLines: number
): string[] {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned || maxLines <= 0) return [];
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length === maxLines) {
          lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[.,;:!?-]*$/, '')}…`;
          return lines;
        }
      }
      current =
        word.length > maxCharsPerLine
          ? `${word.slice(0, Math.max(1, maxCharsPerLine - 1))}…`
          : word;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

export function buildVerdictCardData(report: ForensicReport): VerdictCardSummaryData {
  const { analysis, evidence, reportId } = report;
  const band = deriveVerdictBand(analysis.aiProbability);
  const safe =
    analysis.safeToShare ??
    deriveSafeToShareVerdict(
      analysis.aiProbability,
      analysis.intentAnalysis.riskLevel,
      evidence.metadata?.hasC2pa
    );
  const dateObj = new Date(analysis.analyzedAt || Date.now());
  const dateLabel = Number.isNaN(dateObj.getTime())
    ? 'Verified Scan'
    : dateObj.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });

  const findings = (analysis.technicalArtifacts || [])
    .slice(0, 3)
    .map((a) => `${a.category}: ${a.observation}`);
  if (findings.length === 0 && analysis.tldrSummary) {
    findings.push(analysis.tldrSummary);
  }

  return {
    score: Math.max(0, Math.min(100, Math.round(analysis.aiProbability))),
    verdictLabel: analysis.verdictLabel || band.label,
    tone: band.tone,
    safeBadge: safe.badge,
    headline: safe.headline,
    fileName: evidence.fileName || 'verified_media',
    reportId,
    shaPrefix: (evidence.sha256Prefix || evidence.sha256?.slice(0, 16) || 'LOCAL').toUpperCase(),
    dateLabel,
    findings,
    cacheHit: Boolean(analysis.cacheHit),
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function loadOptionalImage(src?: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Generates an Obsidian 1080×1350 (4:5 social-ready) PNG verdict card blob.
 */
export async function renderVerdictCardBlob(
  report: ForensicReport,
  previewUrl?: string
): Promise<Blob> {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const data = buildVerdictCardData(report);
  const accent =
    data.tone === 'emerald'
      ? { start: '#10B981', end: '#38BDF8', soft: 'rgba(16,185,129,0.16)', text: '#6EE7B7' }
      : data.tone === 'amber'
      ? { start: '#F59E0B', end: '#FF8A4C', soft: 'rgba(245,158,11,0.16)', text: '#FCD34D' }
      : { start: '#FF6B2B', end: '#FF2E93', soft: 'rgba(255,46,147,0.18)', text: '#FF7AB8' };

  // Background Obsidian gradient + subtle radial aurora
  ctx.fillStyle = '#09090D';
  ctx.fillRect(0, 0, W, H);

  const glow1 = ctx.createRadialGradient(220, 180, 40, 220, 180, 620);
  glow1.addColorStop(0, accent.soft);
  glow1.addColorStop(1, 'rgba(9,9,13,0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, W, H);

  const glow2 = ctx.createRadialGradient(880, 1120, 40, 880, 1120, 560);
  glow2.addColorStop(0, 'rgba(56,189,248,0.13)');
  glow2.addColorStop(1, 'rgba(9,9,13,0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, W, H);

  // Outer frame
  drawRoundedRect(ctx, 42, 42, W - 84, H - 84, 36);
  ctx.fillStyle = 'rgba(18,18,26,0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header brand mark
  const logoGrad = ctx.createLinearGradient(88, 92, 140, 144);
  logoGrad.addColorStop(0, '#FF6B2B');
  logoGrad.addColorStop(0.55, '#FF2E93');
  logoGrad.addColorStop(1, '#38BDF8');

  ctx.save();
  ctx.translate(114, 118);
  ctx.strokeStyle = logoGrad;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 22, -Math.PI * 0.1, Math.PI * 1.65);
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 12, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = logoGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 34px "Outfit", "Inter", system-ui, sans-serif';
  ctx.fillText('VisionAI', 156, 122);
  ctx.fillStyle = '#A1A1AA';
  ctx.font = '500 20px "Plus Jakarta Sans", "Inter", system-ui, sans-serif';
  ctx.fillText('VERIFIED FORENSIC CARD', 156, 150);

  // Date badge on right
  ctx.textAlign = 'right';
  ctx.fillStyle = '#D4D4D8';
  ctx.font = '500 22px "JetBrains Mono", monospace';
  ctx.fillText(data.dateLabel, W - 92, 124);
  if (data.cacheHit) {
    ctx.fillStyle = '#38BDF8';
    ctx.font = '600 18px "JetBrains Mono", monospace';
    ctx.fillText('EDGE CACHED', W - 92, 152);
  }
  ctx.textAlign = 'left';

  // Thumbnail + Score Ring side by side
  const thumbImg = await loadOptionalImage(previewUrl);
  const topSectionY = 210;

  if (thumbImg) {
    const tx = 88;
    const ty = topSectionY;
    const tw = 420;
    const th = 360;
    ctx.save();
    drawRoundedRect(ctx, tx, ty, tw, th, 28);
    ctx.clip();
    const scale = Math.max(tw / thumbImg.width, th / thumbImg.height);
    const dw = thumbImg.width * scale;
    const dh = thumbImg.height * scale;
    ctx.drawImage(thumbImg, tx + (tw - dw) / 2, ty + (th - dh) / 2, dw, dh);
    ctx.restore();
    drawRoundedRect(ctx, tx, ty, tw, th, 28);
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Score Gauge Ring
  const cx = thumbImg ? 765 : W / 2;
  const cy = topSectionY + 180;
  const ringR = 138;

  ctx.beginPath();
  ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 24;
  ctx.stroke();

  const ringGrad = ctx.createLinearGradient(cx - ringR, cy - ringR, cx + ringR, cy + ringR);
  ringGrad.addColorStop(0, accent.start);
  ringGrad.addColorStop(1, accent.end);

  const startAngle = -Math.PI / 2;
  const endAngle = startAngle + (Math.PI * 2 * Math.max(2, data.score)) / 100;
  ctx.beginPath();
  ctx.arc(cx, cy, ringR, startAngle, endAngle);
  ctx.strokeStyle = ringGrad;
  ctx.lineWidth = 24;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 76px "JetBrains Mono", monospace';
  ctx.fillText(`${data.score}%`, cx, cy + 16);
  ctx.fillStyle = '#A1A1AA';
  ctx.font = '600 20px "Plus Jakarta Sans", "Inter", system-ui, sans-serif';
  ctx.fillText('AI PROBABILITY', cx, cy + 54);
  ctx.textAlign = 'left';

  // Verdict Banner
  const bannerY = 626;
  drawRoundedRect(ctx, 88, bannerY, W - 176, 152, 26);
  ctx.fillStyle = accent.soft;
  ctx.fill();
  ctx.strokeStyle = accent.start;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.fillStyle = accent.text;
  ctx.font = '700 24px "JetBrains Mono", monospace';
  ctx.fillText(data.safeBadge.toUpperCase(), 126, bannerY + 54);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 40px "Outfit", "Inter", system-ui, sans-serif';
  const verdictLine = wrapCardText(data.verdictLabel, 34, 1)[0] || data.verdictLabel;
  ctx.fillText(verdictLine, 126, bannerY + 104);

  ctx.fillStyle = '#E4E4E7';
  ctx.font = '400 22px "Plus Jakarta Sans", "Inter", system-ui, sans-serif';
  const headlineLine = wrapCardText(data.headline, 62, 1)[0] || data.headline;
  ctx.fillText(headlineLine, 126, bannerY + 136);

  // Top 3 Key Signals
  let y = 842;
  ctx.fillStyle = '#A1A1AA';
  ctx.font = '600 20px "JetBrains Mono", monospace';
  ctx.fillText('TOP FORENSIC SIGNALS', 92, y);
  y += 32;

  for (const finding of data.findings.slice(0, 3)) {
    const wrapped = wrapCardText(finding, 62, 2);
    const boxH = Math.max(78, 30 + wrapped.length * 32);
    drawRoundedRect(ctx, 88, y, W - 176, boxH, 18);
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = accent.start;
    ctx.beginPath();
    ctx.arc(120, y + 36, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#F4F4F5';
    ctx.font = '500 22px "Plus Jakarta Sans", "Inter", system-ui, sans-serif';
    wrapped.forEach((line, idx) => {
      ctx.fillText(line, 144, y + 43 + idx * 32);
    });
    y += boxH + 16;
  }

  // Footer with SHA-256 + Report ID + domain
  const footerY = H - 150;
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(88, footerY);
  ctx.lineTo(W - 88, footerY);
  ctx.stroke();

  ctx.fillStyle = '#71717A';
  ctx.font = '500 18px "JetBrains Mono", monospace';
  ctx.fillText(`REPORT: ${data.reportId}  ·  SHA-256: ${data.shaPrefix}`, 88, footerY + 46);
  const safeFile = wrapCardText(data.fileName, 44, 1)[0] || data.fileName;
  ctx.fillStyle = '#A1A1AA';
  ctx.font = '400 18px "Plus Jakarta Sans", "Inter", system-ui, sans-serif';
  ctx.fillText(`Evidence: ${safeFile}`, 88, footerY + 78);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 24px "Outfit", "Inter", system-ui, sans-serif';
  ctx.fillText('visionai.dpdns.org', W - 88, footerY + 48);
  ctx.fillStyle = '#71717A';
  ctx.font = '400 17px "Plus Jakarta Sans", "Inter", system-ui, sans-serif';
  ctx.fillText('Verify What’s Real', W - 88, footerY + 78);
  ctx.textAlign = 'left';

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not export verdict card PNG.'));
      },
      'image/png',
      1
    );
  });
}

export async function shareOrDownloadVerdictCard(
  report: ForensicReport,
  previewUrl?: string,
  preferShare = false
): Promise<'shared' | 'downloaded'> {
  const blob = await renderVerdictCardBlob(report, previewUrl);
  const safeName = report.evidence.fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 40);
  const fileName = `visionai_verdict_${safeName || 'scan'}.png`;

  if (preferShare && typeof navigator !== 'undefined' && 'share' in navigator) {
    const file = new File([blob], fileName, { type: 'image/png' });
    const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
    if (!nav.canShare || nav.canShare({ files: [file] })) {
      try {
        await navigator.share({
          title: `VisionAI Verdict: ${report.analysis.aiProbability}% AI Probability`,
          text: `${report.analysis.verdictLabel} — Checked on visionai.dpdns.org`,
          files: [file],
        });
        return 'shared';
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return 'shared';
        }
        // Fallback to download if share fails
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}
