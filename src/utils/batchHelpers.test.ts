import test from 'node:test';
import assert from 'node:assert/strict';
import { formatBatchResultsCsv, rankBatchReports } from './batchHelpers';
import { validateGeminiAnalysisResponse } from './forensics';
import type { ForensicReport } from '../types/forensics';

function makeReport(id: string, name: string, score: number, cacheHit = false): ForensicReport {
  return {
    reportId: id,
    projectTitle: 'VisionAI',
    evidence: {
      fileName: name,
      mimeType: 'image/jpeg',
      modality: 'image',
      fileSizeBytes: 1000,
      sha256Prefix: '0123456789abcdef',
    },
    analysis: {
      ...validateGeminiAnalysisResponse({
        aiProbability: score,
        confidenceLevel: 'Moderate',
        verdictSummary: 'Summary.',
        technicalArtifacts: [],
        metadataAndProvenanceClues: [],
        intentAnalysis: {
          primaryIntent: 'Test',
          intentCategory: 'Unclear / Benign',
          riskLevel: 'Low Trust Risk',
          rationale: 'Test.',
        },
        recommendedVerificationSteps: [],
      }),
      cacheHit,
    },
    disclaimer: 'Probabilistic.',
  };
}

test('rankBatchReports orders reports from highest to lowest AI probability', () => {
  const ranked = rankBatchReports([
    makeReport('r1', 'real.jpg', 12),
    makeReport('r2', 'synth.jpg', 91, true),
    makeReport('r3', 'mixed.jpg', 51),
  ]);
  assert.deepEqual(
    ranked.map((r) => r.fileName),
    ['synth.jpg', 'mixed.jpg', 'real.jpg']
  );
  assert.equal(ranked[0].cacheHit, true);
});

test('formatBatchResultsCsv escapes commas/quotes and includes header row', () => {
  const csv = formatBatchResultsCsv([
    makeReport('r1', 'photo, "final".jpg', 84, true),
  ]);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^Rank,Report ID,File Name/);
  assert.match(lines[1], /"photo, ""final"".jpg"/);
  assert.match(lines[1], /YES$/);
});
