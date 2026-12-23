import type { ForensicReport } from '../types/forensics';

export interface BatchScanSummaryRow {
  reportId: string;
  fileName: string;
  modality: string;
  aiProbability: number;
  verdictLabel: string;
  confidenceLevel: string;
  safeBadge: string;
  sha256Prefix: string;
  cacheHit: boolean;
}

export function rankBatchReports(reports: ForensicReport[]): BatchScanSummaryRow[] {
  return [...reports]
    .sort((a, b) => b.analysis.aiProbability - a.analysis.aiProbability)
    .map((r) => ({
      reportId: r.reportId,
      fileName: r.evidence.fileName,
      modality: r.evidence.modality,
      aiProbability: Math.max(0, Math.min(100, Math.round(r.analysis.aiProbability))),
      verdictLabel: r.analysis.verdictLabel,
      confidenceLevel: r.analysis.confidenceLevel,
      safeBadge: r.analysis.safeToShare?.badge || r.analysis.verdictLabel,
      sha256Prefix: r.evidence.sha256Prefix || r.evidence.sha256?.slice(0, 16) || '',
      cacheHit: Boolean(r.analysis.cacheHit),
    }));
}

function escapeCsvCell(value: string | number | boolean): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatBatchResultsCsv(reports: ForensicReport[]): string {
  const rows = rankBatchReports(reports);
  const header = [
    'Rank',
    'Report ID',
    'File Name',
    'Modality',
    'AI Probability (%)',
    'Verdict',
    'Confidence',
    'Safe To Share',
    'SHA-256 Prefix',
    'Edge Cache Hit',
  ];

  const lines = [header.join(',')];
  rows.forEach((row, idx) => {
    lines.push(
      [
        idx + 1,
        row.reportId,
        row.fileName,
        row.modality,
        row.aiProbability,
        row.verdictLabel,
        row.confidenceLevel,
        row.safeBadge,
        row.sha256Prefix,
        row.cacheHit ? 'YES' : 'NO',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  });

  return lines.join('\n');
}
