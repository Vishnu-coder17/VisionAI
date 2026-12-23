import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVerdictCardData, wrapCardText } from './verdictCard';
import { validateGeminiAnalysisResponse } from './forensics';
import type { ForensicReport } from '../types/forensics';

test('wrapCardText wraps text neatly and appends ellipsis when truncated', () => {
  const short = wrapCardText('Natural camera noise detected', 40, 2);
  assert.deepEqual(short, ['Natural camera noise detected']);

  const multi = wrapCardText(
    'This is a deliberately long forensic finding that should wrap cleanly across two lines and truncate gracefully',
    32,
    2
  );
  assert.equal(multi.length, 2);
  assert.ok(multi[1].endsWith('…'));
  assert.ok(multi[0].length <= 32);
});

test('buildVerdictCardData derives consistent card display fields', () => {
  const report: ForensicReport = {
    reportId: 'VA-CARD-1',
    projectTitle: 'VisionAI',
    evidence: {
      fileName: 'portrait_check.jpg',
      mimeType: 'image/jpeg',
      modality: 'image',
      fileSizeBytes: 240000,
      sha256Prefix: 'deadbeef12345678',
    },
    analysis: {
      ...validateGeminiAnalysisResponse({
        aiProbability: 88,
        confidenceLevel: 'High',
        verdictSummary: 'Strong diffusion artifacts found around iris catchlights.',
        technicalArtifacts: [
          {
            category: 'Lighting',
            observation: 'Mismatched shadow angles on background wall.',
            severity: 'high',
          },
        ],
        metadataAndProvenanceClues: ['Missing camera EXIF'],
        intentAnalysis: {
          primaryIntent: 'Illustration',
          intentCategory: 'Harmless Creative Art',
          riskLevel: 'Low Trust Risk',
          rationale: 'Stylized render.',
        },
        recommendedVerificationSteps: ['Reverse search source'],
      }),
      cacheHit: true,
    },
    disclaimer: 'Probabilistic.',
  };

  const data = buildVerdictCardData(report);
  assert.equal(data.score, 88);
  assert.equal(data.tone, 'crimson');
  assert.equal(data.shaPrefix, 'DEADBEEF12345678');
  assert.equal(data.cacheHit, true);
  assert.equal(data.findings.length, 1);
});
