import { memo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileCode2,
  Fingerprint,
  Flame,
  ImageDown,
  Layers,
  Lock,
  MessageSquareText,
  Printer,
  Scale,
  Share2,
  ShieldAlert,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  AudioForensicMetrics,
  ForensicReport,
  MotionResidualFrame,
  SmartCropPatch,
  VideoKeyframe,
} from '../types/forensics';
import {
  deriveSafeToShareVerdict,
  formatForensicReportJson,
  formatForensicReportText,
} from '../utils/forensics';
import { downloadTextFile } from '../utils/mediaClient';
import { playSubtleClick } from '../utils/soundFx';
import { shareOrDownloadVerdictCard } from '../utils/verdictCard';
import { HotspotImageViewer } from './HotspotImageViewer';
import { MetricExplainer } from './MetricExplainer';
import { VerdictGauge } from './VerdictGauge';
import { VisualProofPanel } from './VisualProofPanel';

interface ForensicBreakdownProps {
  report: ForensicReport;
  visuals?: {
    previewUrl?: string;
    elaPreviewUrl?: string;
    noiseprintPreviewUrl?: string;
    fftPreviewUrl?: string;
    smartCrops?: SmartCropPatch[];
    videoKeyframes?: VideoKeyframe[];
    motionResiduals?: MotionResidualFrame[];
    audioMetrics?: AudioForensicMetrics;
  };
  onPrintReport?: (report: ForensicReport, previewUrl?: string) => void;
  onSelectFollowUp?: (question: string) => void;
  onReportFeedback?: (
    reportId: string,
    feedback: 'accurate' | 'actually_real' | 'actually_ai'
  ) => void;
}

type DetailTab = 'overview' | 'visual' | 'details';

export const ForensicBreakdown = memo(function ForensicBreakdown({
  report,
  visuals,
  onPrintReport,
  onSelectFollowUp,
  onReportFeedback,
}: ForensicBreakdownProps) {
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');
  const [visitedTabs, setVisitedTabs] = useState<Record<DetailTab, boolean>>({
    overview: true,
    visual: false,
    details: false,
  });
  const [showTechDetails, setShowTechDetails] = useState(false);
  const [cardStatus, setCardStatus] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const { analysis, evidence } = report;

  const handleVerdictCard = async (preferShare: boolean) => {
    if (cardStatus === 'busy') return;
    playSubtleClick();
    setCardStatus('busy');
    try {
      await shareOrDownloadVerdictCard(report, visuals?.previewUrl, preferShare);
      setCardStatus('done');
      setTimeout(() => setCardStatus('idle'), 2000);
    } catch {
      setCardStatus('error');
      setTimeout(() => setCardStatus('idle'), 2500);
    }
  };

  const handleSelectDetailTab = (tab: DetailTab) => {
    setDetailTab(tab);
    setVisitedTabs((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
  };

  const safeVerdict =
    analysis.safeToShare ??
    deriveSafeToShareVerdict(
      analysis.aiProbability,
      analysis.intentAnalysis.riskLevel,
      evidence.metadata?.hasC2pa
    );

  const hasVisualProof = Boolean(
    (visuals?.previewUrl &&
      (visuals?.elaPreviewUrl ||
        visuals?.noiseprintPreviewUrl ||
        visuals?.fftPreviewUrl)) ||
      (visuals?.smartCrops && visuals.smartCrops.length > 0) ||
      evidence.metadata ||
      evidence.compressionCeiling ||
      evidence.localNeural ||
      (visuals?.videoKeyframes && visuals.videoKeyframes.length > 0) ||
      (visuals?.motionResiduals && visuals.motionResiduals.length > 0) ||
      evidence.videoMetrics ||
      visuals?.audioMetrics ||
      evidence.audioMetrics
  );

  const riskToneText =
    analysis.intentAnalysis.riskLevel === 'High Misinformation Risk'
      ? 'text-[#FF479E]'
      : analysis.intentAnalysis.riskLevel === 'Moderate Caution'
      ? 'text-amber-300'
      : 'text-emerald-400';

  const severityLabel = (sev: 'low' | 'medium' | 'high') => {
    if (sev === 'high') return { text: 'High', color: 'text-[#FF479E]' };
    if (sev === 'medium') return { text: 'Medium', color: 'text-[#FF8A4C]' };
    return { text: 'Low', color: 'text-sky-400' };
  };

  const handleDownloadTxt = () => {
    const content = formatForensicReportText(report);
    const safeName = evidence.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    downloadTextFile(
      content,
      `visionai_${safeName}_report.txt`,
      'text/plain;charset=utf-8'
    );
  };

  const handleDownloadJson = () => {
    const content = formatForensicReportJson(report);
    const safeName = evidence.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    downloadTextFile(
      content,
      `visionai_${safeName}_report.json`,
      'application/json;charset=utf-8'
    );
  };

  const tabs: Array<{ id: DetailTab; label: string; Icon: typeof Fingerprint }> = [
    { id: 'overview', label: 'Overview & Signals', Icon: Fingerprint },
    ...(hasVisualProof
      ? [{ id: 'visual' as const, label: 'Visual Proof & Lab', Icon: Flame }]
      : []),
    { id: 'details', label: 'AI Layers & Export', Icon: Layers },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-4 pt-1"
    >
      <VerdictGauge analysis={analysis} />

      {/* Quick "Safe to Share?" Takeaway Strip */}
      <div
        className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
          safeVerdict.tone === 'crimson'
            ? 'border-[#FF2E93]/35 bg-[#FF2E93]/[0.07] text-zinc-100'
            : safeVerdict.tone === 'amber'
            ? 'border-amber-400/35 bg-amber-500/[0.07] text-zinc-100'
            : 'border-emerald-400/35 bg-emerald-500/[0.07] text-zinc-100'
        }`}
      >
        {safeVerdict.tone === 'emerald' ? (
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-400" aria-hidden="true" />
        ) : safeVerdict.tone === 'amber' ? (
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-300" aria-hidden="true" />
        ) : (
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-[#FF479E]" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">
              <span>Safe to Share?</span>
              {analysis.cacheHit && (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-sky-300">
                  <Zap className="h-3 w-3" aria-hidden="true" />
                  Edge Cache Hit
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="share-verdict-card-btn"
                disabled={cardStatus === 'busy'}
                onClick={() => void handleVerdictCard(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] bg-white/[0.05] px-2.5 py-1 text-[11px] font-semibold text-zinc-100 hover:border-[#FF6B2B]/55 hover:bg-white/[0.09] transition-colors cursor-pointer disabled:opacity-60"
              >
                <Share2 className="h-3 w-3 text-[#FF8A4C]" aria-hidden="true" />
                <span>
                  {cardStatus === 'busy'
                    ? 'Rendering...'
                    : cardStatus === 'done'
                    ? 'Card Ready'
                    : cardStatus === 'error'
                    ? 'Retry Card'
                    : 'Share Card'}
                </span>
              </button>
              <button
                type="button"
                data-testid="download-verdict-card-btn"
                disabled={cardStatus === 'busy'}
                onClick={() => void handleVerdictCard(false)}
                aria-label="Download PNG verdict card"
                title="Download 1080×1350 PNG verdict card"
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] bg-white/[0.05] px-2 py-1 text-[11px] font-semibold text-zinc-200 hover:border-sky-400/55 hover:text-white transition-colors cursor-pointer disabled:opacity-60"
              >
                <ImageDown className="h-3 w-3 text-sky-300" aria-hidden="true" />
                <span className="hidden sm:inline">PNG</span>
              </button>
            </div>
          </div>
          <div className="flex flex-col gap-0.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
            <span className="font-semibold text-white">{safeVerdict.badge}</span>
            <span className="hidden sm:inline text-zinc-500" aria-hidden="true">
              ·
            </span>
            <span className="text-zinc-300">{safeVerdict.headline}</span>
          </div>
          <p className="text-[11.5px] leading-relaxed text-zinc-400">
            {safeVerdict.advice}
          </p>
        </div>
      </div>

      {analysis.compressionWarning && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-400" aria-hidden="true" />
          <span>{analysis.compressionWarning}</span>
        </div>
      )}

      {analysis.instructionResponse && (
        <div className="border-b border-white/[0.06] pb-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-sky-300">
            <MessageSquareText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Answer to Your Instructions</span>
          </div>
          <p className="mt-1.5 text-[15px] leading-relaxed text-zinc-200">
            {analysis.instructionResponse}
          </p>
        </div>
      )}

      {/* Fluid Shared-Element Tab Switcher */}
      <div
        role="tablist"
        aria-label="Scan result sections"
        className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.07] bg-white/[0.03] p-1"
      >
        {tabs.map(({ id, label, Icon }) => {
          const isActive = detailTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => handleSelectDetailTab(id)}
              className={`relative inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                isActive ? 'text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId={`forensic-detail-tab-${report.reportId}`}
                  transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                  className="absolute inset-0 rounded-lg suno-gradient-warm"
                  aria-hidden="true"
                />
              )}
              <Icon className="relative z-10 h-3.5 w-3.5" aria-hidden="true" />
              <span className="relative z-10">{label}</span>
            </button>
          );
        })}
      </div>

      {visitedTabs.overview && (
        <motion.div
          animate={{ opacity: detailTab === 'overview' ? 1 : 0 }}
          transition={{ duration: 0.14 }}
          className={detailTab === 'overview' ? 'space-y-4' : 'hidden'}
        >
            {/* Everyday Plain-English TL;DR */}
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] font-semibold text-[#FF8A4C]">
                  In Simple Terms
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <MetricExplainer metricId="ela" align="right" />
                  <MetricExplainer metricId="noiseprint" align="right" />
                  <MetricExplainer metricId="fft" align="right" />
                </div>
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-zinc-200">
                {analysis.tldrSummary || analysis.verdictSummary}
              </p>
            </div>

            {/* Interactive Anomaly Hotspot Pins on Image */}
            {visuals?.previewUrl && analysis.hotspots && analysis.hotspots.length > 0 && (
              <HotspotImageViewer
                previewUrl={visuals.previewUrl}
                fileName={evidence.fileName}
                hotspots={analysis.hotspots}
              />
            )}

            {/* Simple Beginner Disclosure for Technical Details */}
            <div className="border-t border-white/[0.06] pt-3">
              <button
                type="button"
                aria-expanded={showTechDetails}
                onClick={() => setShowTechDetails((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-white/[0.18] hover:text-white transition-colors cursor-pointer"
              >
                {showTechDetails ? (
                  <ChevronUp className="h-3.5 w-3.5 text-[#FF8A4C]" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-[#FF8A4C]" aria-hidden="true" />
                )}
                <span>
                  {showTechDetails
                    ? 'Hide Technical Details'
                    : 'Show Technical Details & Verification Tips'}
                </span>
              </button>

              <AnimatePresence initial={false}>
                {showTechDetails && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className="mt-4 space-y-4 overflow-hidden"
                  >
                    {analysis.debateSummary && (
                      <div className="rounded-xl border border-sky-400/20 bg-sky-500/[0.06] px-3.5 py-2.5 text-xs leading-relaxed text-sky-100">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-sky-300 mr-1.5">
                          <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                          Defense Audit Debate:
                        </span>
                        {analysis.debateSummary}
                      </div>
                    )}

                    {analysis.technicalArtifacts.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="font-display text-xs font-semibold text-zinc-400">
                          Key Observations
                        </h3>
                        <ul className="space-y-2.5">
                          {analysis.technicalArtifacts.slice(0, 4).map((artifact, idx) => {
                            const sev = severityLabel(artifact.severity);
                            return (
                              <li key={idx} className="text-sm leading-relaxed text-zinc-200">
                                <span className="font-semibold text-white">
                                  {artifact.category}
                                </span>{' '}
                                <span className={`font-mono text-[11px] font-semibold ${sev.color}`}>
                                  ({sev.text})
                                </span>
                                <span className="text-zinc-500"> — </span>
                                <span className="text-zinc-300">{artifact.observation}</span>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-4 border-t border-white/[0.06] pt-3.5 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-[#FF8A4C]">
                            {analysis.intentAnalysis.intentCategory}
                          </span>
                          <span className="text-zinc-600" aria-hidden="true">
                            ·
                          </span>
                          <span className={`inline-flex items-center gap-1 font-semibold ${riskToneText}`}>
                            <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{analysis.intentAnalysis.riskLevel}</span>
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-zinc-400">
                          {analysis.intentAnalysis.rationale}
                        </p>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-300">
                          <CheckSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Quick Verification Tips</span>
                        </div>
                        <ul className="space-y-1 text-xs text-zinc-400 list-disc list-inside">
                          {analysis.recommendedVerificationSteps.slice(0, 3).map((step, idx) => (
                            <li key={idx} className="leading-relaxed">
                              {step}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}

      {visitedTabs.visual && hasVisualProof && (
        <motion.div
          animate={{ opacity: detailTab === 'visual' ? 1 : 0 }}
          transition={{ duration: 0.14 }}
          className={detailTab === 'visual' ? 'block' : 'hidden'}
        >
          <VisualProofPanel
            previewUrl={visuals?.previewUrl}
            elaPreviewUrl={visuals?.elaPreviewUrl}
            noiseprintPreviewUrl={visuals?.noiseprintPreviewUrl}
            fftPreviewUrl={visuals?.fftPreviewUrl}
            smartCrops={visuals?.smartCrops}
            elaMetrics={evidence.elaMetrics}
            frequencyMetrics={evidence.frequencyMetrics}
            noiseprintMetrics={evidence.noiseprintMetrics}
            compressionCeiling={evidence.compressionCeiling}
            localNeural={evidence.localNeural}
            metadata={evidence.metadata}
            videoKeyframes={visuals?.videoKeyframes}
            motionResiduals={visuals?.motionResiduals}
            videoMetrics={evidence.videoMetrics}
            audioMetrics={visuals?.audioMetrics || evidence.audioMetrics}
            fileName={evidence.fileName}
          />
        </motion.div>
      )}

      {visitedTabs.details && (
        <motion.div
          animate={{ opacity: detailTab === 'details' ? 1 : 0 }}
          transition={{ duration: 0.14 }}
          className={detailTab === 'details' ? 'space-y-4' : 'hidden'}
        >
            <div className="flex flex-wrap gap-6 border-b border-white/[0.06] pb-3.5">
              <div>
                <div className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                  <span>Layer 1A · DSP / FFT</span>
                  <MetricExplainer metricId="layer1a" compact />
                </div>
                <div className="mt-0.5 font-mono text-lg font-bold text-white">
                  {analysis.layers.localSignalScore !== null
                    ? `${analysis.layers.localSignalScore}%`
                    : 'N/A'}
                </div>
                <div className="text-[11px] text-zinc-500">
                  {evidence.frequencyMetrics
                    ? `FFT Spikes ${evidence.frequencyMetrics.periodicPeakScore} · RollOff ${evidence.frequencyMetrics.highFreqRollOffRatio}`
                    : evidence.pixelMetrics
                    ? `Laplacian ${evidence.pixelMetrics.laplacianVariance} · Smooth ${evidence.pixelMetrics.smoothnessRatio}`
                    : evidence.textHeuristics
                    ? `Burstiness ${evidence.textHeuristics.sentenceLengthStdDev} · TTR ${evidence.textHeuristics.lexicalDiversity}`
                    : 'Metadata & hash check'}
                </div>
              </div>

              {typeof analysis.layers.localNeuralScore === 'number' && (
                <div>
                  <div className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                    <span>Layer 1B · ONNX ViT</span>
                    <MetricExplainer metricId="layer1b" compact />
                  </div>
                  <div className="mt-0.5 font-mono text-lg font-bold text-[#FF479E]">
                    {analysis.layers.localNeuralScore}%
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    In-browser neural detector
                  </div>
                </div>
              )}

              <div>
                <div className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                  <span>Layer 2 · High-Res Examiner</span>
                  <MetricExplainer metricId="layer2" compact />
                </div>
                <div className="mt-0.5 font-mono text-lg font-bold text-[#FF8A4C]">
                  {analysis.layers.primaryExaminerScore}%
                </div>
                <div className="text-[11px] text-zinc-500">1:1 crops + deep pass</div>
              </div>

              <div>
                <div className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                  <span>Layer 3 · Defense Audit</span>
                  <MetricExplainer metricId="layer3" compact />
                </div>
                <div className="mt-0.5 font-mono text-lg font-bold text-sky-400">
                  {analysis.layers.adversarialCrossCheckScore}%
                </div>
                <div className="text-[11px] text-zinc-500">Adversarial cross-check</div>
              </div>
            </div>

            {analysis.metadataAndProvenanceClues.length > 0 && (
              <ul className="space-y-1 text-xs text-zinc-400">
                {analysis.metadataAndProvenanceClues.map((clue, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="text-[#FF6B2B]" aria-hidden="true">
                      •
                    </span>
                    <span>{clue}</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <span className="font-mono text-[11px] text-zinc-500">
                ID: {report.reportId}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleVerdictCard(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-zinc-100 hover:border-sky-400/50 hover:text-white transition-colors cursor-pointer"
                >
                  <ImageDown className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
                  <span>Card .PNG</span>
                </button>
                {onPrintReport && (
                  <button
                    type="button"
                    onClick={() => onPrintReport(report, visuals?.previewUrl)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#FF2E93]/40 bg-[#FF2E93]/10 px-3 py-1.5 text-xs font-semibold text-zinc-100 hover:bg-[#FF2E93]/20 transition-colors cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5 text-[#FF479E]" aria-hidden="true" />
                    <span>Print / Save PDF</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDownloadTxt}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-[#FF6B2B]/50 hover:text-white transition-colors cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-[#FF8A4C]" aria-hidden="true" />
                  <span>Export .TXT</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/20 transition-colors cursor-pointer"
                >
                  <FileCode2 className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
                  <span>Export .JSON</span>
                </button>
              </div>
            </div>

            {evidence.modality === 'image' && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3 text-[11px] text-zinc-400">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-zinc-300">Reverse source search:</span>
                  <a
                    href="https://lens.google.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-sky-300 hover:text-white underline-offset-2 hover:underline"
                  >
                    <span>Google Lens</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                  <a
                    href="https://tineye.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-sky-300 hover:text-white underline-offset-2 hover:underline"
                  >
                    <span>TinEye</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                  <a
                    href="https://www.bing.com/visualsearch"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-sky-300 hover:text-white underline-offset-2 hover:underline"
                  >
                    <span>Bing Visual</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
                <span className="inline-flex items-center gap-1 text-zinc-500">
                  <Lock className="h-3 w-3 text-emerald-400/80" aria-hidden="true" />
                  <span>Processed locally · Images never stored on disk</span>
                </span>
              </div>
            )}
        </motion.div>
      )}

      {/* Calibration Feedback Strip */}
      {onReportFeedback && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
          <span className="text-[11px] text-zinc-500">
            How accurate was this scan?
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                {
                  id: 'accurate' as const,
                  label: 'Looks Right',
                  Icon: ThumbsUp,
                  activeClass:
                    'border-emerald-400/55 bg-emerald-500/15 text-emerald-200',
                },
                {
                  id: 'actually_real' as const,
                  label: 'Actually Real',
                  Icon: CheckCircle2,
                  activeClass: 'border-sky-400/55 bg-sky-500/15 text-sky-200',
                },
                {
                  id: 'actually_ai' as const,
                  label: 'Actually AI',
                  Icon: ThumbsDown,
                  activeClass:
                    'border-[#FF2E93]/55 bg-[#FF2E93]/15 text-[#FF99C8]',
                },
              ]
            ).map(({ id, label, Icon, activeClass }) => {
              const isSelected = report.userFeedback === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`feedback-btn-${id}`}
                  aria-pressed={isSelected}
                  onClick={() => {
                    playSubtleClick();
                    onReportFeedback(report.reportId, id);
                  }}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    isSelected
                      ? activeClass
                      : 'border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:border-white/[0.18] hover:text-zinc-200'
                  }`}
                >
                  <Icon className="h-3 w-3" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Clickable Smart Follow-Up Chips */}
      {onSelectFollowUp &&
        analysis.followUpSuggestions &&
        analysis.followUpSuggestions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500">
              <Sparkles className="h-3 w-3 text-[#FF8A4C]" aria-hidden="true" />
              <span>Ask next:</span>
            </span>
            {analysis.followUpSuggestions.slice(0, 3).map((suggestion, idx) => (
              <button
                key={idx}
                type="button"
                data-testid="followup-chip"
                onClick={() => onSelectFollowUp(suggestion)}
                className="rounded-xl border border-white/[0.09] bg-white/[0.03] px-2.5 py-1 text-xs text-zinc-300 hover:border-[#FF6B2B]/55 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer text-left"
              >
                {suggestion}
              </button>
            ))}
          </div>
        )}
    </motion.div>
  );
});
