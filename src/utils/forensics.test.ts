import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyMediaType,
  computeTextHeuristics,
  deriveVerdictBand,
  formatBytes,
  formatForensicReportJson,
  formatForensicReportText,
  fuseEnsembleScores,
  resolveCanonicalMimeType,
  validateComparisonResponse,
  validateGeminiAnalysisResponse,
} from './forensics';
import type { ForensicReport } from '../types/forensics';

test('classifyMediaType identifies supported image, video, audio, and text/pdf formats', () => {
  assert.equal(classifyMediaType('image/jpeg', 'photo.jpg'), 'image');
  assert.equal(classifyMediaType('', 'render.webp'), 'image');
  assert.equal(classifyMediaType('video/mp4', 'clip.mp4'), 'video');
  assert.equal(classifyMediaType('', 'recording.webm'), 'video');
  assert.equal(classifyMediaType('audio/mpeg', 'voice.mp3'), 'audio');
  assert.equal(classifyMediaType('audio/x-wav', 'sample.wav'), 'audio');
  assert.equal(classifyMediaType('text/plain', 'essay.txt'), 'text');
  assert.equal(classifyMediaType('application/pdf', 'paper.pdf'), 'text');
  assert.equal(classifyMediaType('application/zip', 'archive.zip'), null);
});

test('resolveCanonicalMimeType normalizes browser MIME quirks and empty MIME types', () => {
  assert.equal(resolveCanonicalMimeType('audio/mp3', 'voice.mp3'), 'audio/mpeg');
  assert.equal(resolveCanonicalMimeType('audio/x-wav', 'tone.wav'), 'audio/wav');
  assert.equal(resolveCanonicalMimeType('', 'essay.pdf'), 'application/pdf');
});

test('formatBytes formats byte sizes cleanly', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(2 * 1024 * 1024), '2.00 MB');
});

test('computeTextHeuristics calculates burstiness and lexical metrics accurately', () => {
  const sample =
    'AI tools reshape classrooms. They offer rapid feedback, structured outlines, and clear examples! However, students must think critically.';
  const stats = computeTextHeuristics(sample);

  assert.equal(stats.sentenceCount, 3);
  assert.ok(stats.wordCount >= 18);
  assert.ok(stats.avgSentenceLength > 5);
  assert.ok(stats.sentenceLengthStdDev > 0);
  assert.ok(stats.lexicalDiversity > 0.7);
});

test('deriveVerdictBand maps AI probability scores to accurate semantic labels', () => {
  assert.equal(deriveVerdictBand(12).label, 'Likely Human');
  assert.equal(deriveVerdictBand(12).tone, 'emerald');
  assert.equal(deriveVerdictBand(50).label, 'Inconclusive / Mixed');
  assert.equal(deriveVerdictBand(50).tone, 'amber');
  assert.equal(deriveVerdictBand(88).label, 'Likely AI-Generated');
  assert.equal(deriveVerdictBand(88).tone, 'crimson');
});

test('fuseEnsembleScores weights 3 forensic layers and detects agreement vs split signals', () => {
  const strong = fuseEnsembleScores(80, 90, 86);
  assert.equal(strong.layers.ensembleAgreement, 'Strong Agreement');
  assert.ok(strong.fusedScore >= 85);

  const split = fuseEnsembleScores(null, 85, 40);
  assert.equal(split.layers.ensembleAgreement, 'Split Signals');
  assert.equal(split.layers.localSignalScore, null);
  assert.ok(split.fusedScore > 60 && split.fusedScore < 80);

  const decisiveAiWithGrain = fuseEnsembleScores(23, 92, 88);
  assert.equal(decisiveAiWithGrain.layers.ensembleAgreement, 'Strong Agreement');
  assert.ok(decisiveAiWithGrain.fusedScore >= 84);

  const neuralBoosted = fuseEnsembleScores(45, 78, 80, 94);
  assert.equal(neuralBoosted.layers.localNeuralScore, 94);
  assert.ok(neuralBoosted.fusedScore >= 78);
});

test('validateGeminiAnalysisResponse fuses primary + adversarial passes and normalizes fields', () => {
  const normalized = validateGeminiAnalysisResponse(
    {
      aiProbability: 92,
      confidenceLevel: 'High',
      verdictSummary: 'Consistent diffusion lighting artifacts detected.',
      instructionResponse: 'Looked closely at the hands: six fingers appear on the left hand.',
      technicalArtifacts: [
        {
          category: 'Lighting Consistency',
          observation: 'Asymmetric specular highlights on pupils.',
          severity: 'high',
        },
      ],
      metadataAndProvenanceClues: ['Smooth high-frequency skin gradient'],
      intentAnalysis: {
        primaryIntent: 'Illustrative digital artwork',
        intentCategory: 'Harmless Creative Art',
        riskLevel: 'Low Trust Risk',
        rationale: 'Stylized fantasy aesthetic with no deceptive framing.',
      },
      recommendedVerificationSteps: ['Perform reverse image search'],
    },
    {
      localSignalScore: 76,
      localNeuralScore: 91,
      debateSummary: 'Defense audit upheld AI classification after inspecting 1:1 eye crops.',
      compressionWarning: 'Heavy recompression stripped fine sensor grain.',
      adversarialRaw: {
        adversarialAiProbability: 88,
        crossCheckSummary: 'Confirmed synthetic anatomy and lighting.',
      },
    }
  );

  assert.equal(normalized.layers.localSignalScore, 76);
  assert.equal(normalized.layers.localNeuralScore, 91);
  assert.equal(normalized.layers.primaryExaminerScore, 92);
  assert.equal(normalized.layers.adversarialCrossCheckScore, 88);
  assert.equal(normalized.layers.ensembleAgreement, 'Strong Agreement');
  assert.equal(normalized.verdictLabel, 'Likely AI-Generated');
  assert.ok(normalized.instructionResponse?.includes('six fingers'));
  assert.ok(normalized.debateSummary?.includes('Defense audit'));
  assert.ok(normalized.compressionWarning?.includes('recompression'));
});

test('formatForensicReportText and formatForensicReportJson produce valid structured exports', () => {
  const report: ForensicReport = {
    reportId: 'VL-2026-001',
    projectTitle: 'VeritasLens AI Capstone',
    instructionsUsed: 'Focus on background text',
    evidence: {
      fileName: 'sample.jpg',
      mimeType: 'image/jpeg',
      modality: 'image',
      fileSizeBytes: 102400,
      dimensions: { width: 1024, height: 768 },
    },
    analysis: validateGeminiAnalysisResponse({
      aiProbability: 82,
      confidenceLevel: 'High',
      verdictSummary: 'Synthetic lighting and edge blending detected.',
      technicalArtifacts: [
        {
          category: 'Edge Blending',
          observation: 'Feathered boundary around foreground subject.',
          severity: 'medium',
        },
      ],
      metadataAndProvenanceClues: ['Uniform background noise floor'],
      intentAnalysis: {
        primaryIntent: 'Creative fantasy artwork',
        intentCategory: 'Harmless Creative Art',
        riskLevel: 'Low Trust Risk',
        rationale: 'Clearly stylized digital illustration.',
      },
      recommendedVerificationSteps: ['Check creator attribution'],
    }),
    disclaimer: 'Probabilistic forensic estimate only.',
  };

  const txt = formatForensicReportText(report);
  assert.match(txt, /VL-2026-001/);
  assert.match(txt, /Focus on background text/);
  assert.match(txt, /Harmless Creative Art/);

  const parsed = JSON.parse(formatForensicReportJson(report)) as ForensicReport;
  assert.equal(parsed.reportId, 'VL-2026-001');
  assert.equal(parsed.analysis.aiProbability, 82);
});

test('classifyTextSubmissionIntent routes conversational prompts to chat and long prose/explicit scans to forensic scan', async () => {
  const { classifyTextSubmissionIntent } = await import('./forensics');
  assert.equal(classifyTextSubmissionIntent('Who are you?', false), 'chat');
  assert.equal(
    classifyTextSubmissionIntent('What about the mug text in the corner?', true),
    'chat'
  );
  assert.equal(
    classifyTextSubmissionIntent('Check this essay for AI writing: Today technology moves fast.', false),
    'forensic_text_scan'
  );
  const longEssay = Array.from({ length: 75 }, () => 'word').join(' ') + '.';
  assert.equal(classifyTextSubmissionIntent(longEssay, false), 'forensic_text_scan');
});

test('validateComparisonResponse clamps scores and normalizes fields', () => {
  const res = validateComparisonResponse(
    {
      winnerLabel: 'Image A looks authentic',
      comparisonSummary: 'Image A has natural grain while Image B shows smoothed skin.',
      imageAScore: 12,
      imageBScore: 140,
      keyDifferences: ['Natural film grain in A', 'Plastic highlights in B'],
      recommendation: 'Treat Image B as synthetic.',
    },
    'real.jpg',
    'ai.jpg',
    'gemini-4-hydrogen'
  );
  assert.equal(res.imageAScore, 12);
  assert.equal(res.imageBScore, 100);
  assert.equal(res.imageALabel, 'real.jpg');
  assert.equal(res.imageBLabel, 'ai.jpg');
  assert.equal(res.keyDifferences.length, 2);
});

test('deriveSafeToShareVerdict produces user-friendly guidance across bands', async () => {
  const { deriveSafeToShareVerdict } = await import('./forensics');
  const synth = deriveSafeToShareVerdict(84, 'High Misinformation Risk', false);
  assert.equal(synth.badge, 'Likely AI Synthetic');
  assert.equal(synth.tone, 'crimson');

  const mixed = deriveSafeToShareVerdict(48, 'Moderate Caution', true);
  assert.equal(mixed.badge, 'Edited / Mixed Signals');
  assert.equal(mixed.tone, 'amber');
  assert.match(mixed.advice, /Content Credentials/);

  const real = deriveSafeToShareVerdict(14, 'Low Trust Risk', false);
  assert.equal(real.badge, 'Likely Authentic');
  assert.equal(real.tone, 'emerald');
});

test('extractMediaUrlCandidate extracts direct media/scan URLs while leaving normal chat untouched', async () => {
  const { extractMediaUrlCandidate } = await import('./forensics');
  const direct = extractMediaUrlCandidate('https://example.com/photo.jpg');
  assert.deepEqual(direct, {
    url: 'https://example.com/photo.jpg',
    remainingInstructions: '',
  });

  const prompted = extractMediaUrlCandidate('Check this https://example.com/clip.mp4 for blur');
  assert.equal(prompted?.url, 'https://example.com/clip.mp4');
  assert.equal(prompted?.remainingInstructions, 'for blur');

  assert.equal(
    extractMediaUrlCandidate('What is https://en.wikipedia.org about?'),
    null
  );
});

test('validateGeminiAnalysisResponse normalizes hotspots, tldrSummary, safeToShare, and followUpSuggestions', () => {
  const res = validateGeminiAnalysisResponse({
    aiProbability: 81,
    confidenceLevel: 'High',
    verdictSummary: 'Consistent diffusion skin smoothing.',
    tldrSummary: 'The skin and iris reflections look overly smooth and mismatched.',
    hotspots: [
      {
        label: 'Left Iris',
        explanation: 'Catchlight angle disagrees with window key light.',
        severity: 'high',
        box: [220, 340, 310, 420],
      },
      {
        label: 'Invalid',
        explanation: '',
        severity: 'low',
        box: [10, 10, 20, 20],
      },
    ],
    followUpSuggestions: ['Explain the eye reflection clue', 'Check metadata'],
    technicalArtifacts: [],
    metadataAndProvenanceClues: [],
    intentAnalysis: {
      primaryIntent: 'Portrait demo',
      intentCategory: 'Harmless Creative Art',
      riskLevel: 'Low Trust Risk',
      rationale: 'Demo artwork.',
    },
    recommendedVerificationSteps: [],
  });

  assert.equal(res.tldrSummary, 'The skin and iris reflections look overly smooth and mismatched.');
  assert.equal(res.hotspots?.length, 1);
  assert.deepEqual(res.hotspots?.[0].box, [220, 340, 310, 420]);
  assert.equal(res.safeToShare?.badge, 'Likely AI Synthetic');
  assert.equal(res.followUpSuggestions?.length, 2);
});

test('classifyMediaSubmissionIntent routes visual image questions to chat and authenticity checks to forensic scan', async () => {
  const { classifyMediaSubmissionIntent } = await import('./forensics');
  assert.equal(classifyMediaSubmissionIntent(''), 'forensic_scan');
  assert.equal(classifyMediaSubmissionIntent('Is this image AI generated?'), 'forensic_scan');
  assert.equal(classifyMediaSubmissionIntent('Check for deepfake face swap'), 'forensic_scan');
  assert.equal(
    classifyMediaSubmissionIntent('Describe what is on this desk and read any notes'),
    'visual_chat'
  );
  assert.equal(classifyMediaSubmissionIntent('What is written in this screenshot?'), 'visual_chat');
  assert.equal(classifyMediaSubmissionIntent('Explain this science diagram simply'), 'visual_chat');
});

test('computeTypewriterStep advances smoothly and scales speed proportionally on large SSE chunks', async () => {
  const { computeTypewriterStep } = await import('./forensics');
  assert.equal(computeTypewriterStep(0, 0, 16), 0);
  assert.equal(computeTypewriterStep(50, 50, 16), 50);

  const smallAdvance = computeTypewriterStep(10, 20, 16);
  assert.ok(smallAdvance > 10 && smallAdvance <= 20);

  const burstAdvance = computeTypewriterStep(0, 250, 16);
  assert.ok(burstAdvance > smallAdvance);
  assert.ok(burstAdvance < 250);
});

test('calibrateProvenanceBoost elevates score for verified AI signatures without touching ordinary photos', async () => {
  const { calibrateProvenanceBoost } = await import('./forensics');
  const normal = calibrateProvenanceBoost(24, {
    aiGeneratorSignatures: [],
    hasC2pa: false,
  });
  assert.equal(normal.score, 24);
  assert.equal(normal.appliedNote, undefined);

  const midjourney = calibrateProvenanceBoost(60, {
    aiGeneratorSignatures: ['Midjourney v6'],
    hasC2pa: false,
  });
  assert.ok(midjourney.score >= 86);
  assert.match(midjourney.appliedNote || '', /Midjourney/);

  const c2paFirefly = calibrateProvenanceBoost(55, {
    hasC2pa: true,
    c2paTool: 'Adobe Firefly Generative Fill',
  });
  assert.ok(c2paFirefly.score >= 80);
  assert.match(c2paFirefly.appliedNote || '', /C2PA/);
});

test('normalizeResponseLanguage and isValidSha256Hex enforce strict allow-lists', async () => {
  const { isValidSha256Hex, normalizeResponseLanguage } = await import('./forensics');
  assert.equal(normalizeResponseLanguage('hi'), 'hi');
  assert.equal(normalizeResponseLanguage('TA'), 'ta');
  assert.equal(normalizeResponseLanguage('es'), 'es');
  assert.equal(normalizeResponseLanguage('fr'), 'en');
  assert.equal(normalizeResponseLanguage(''), 'en');

  assert.equal(isValidSha256Hex('a'.repeat(64)), true);
  assert.equal(isValidSha256Hex('A'.repeat(64)), false);
  assert.equal(isValidSha256Hex('abc123'), false);
});

