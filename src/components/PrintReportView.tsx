import type { ForensicReport } from '../types/forensics';
import { getBrandMeta } from '../utils/appMode';
import { formatBytes } from '../utils/forensics';

interface PrintReportViewProps {
  report: ForensicReport | null;
  previewUrl?: string;
  isSchoolMode?: boolean;
}

/**
 * Clean, print-only forensic dossier report sheet.
 * Hidden on screen, formatted crisply on white paper when printing / saving PDF.
 */
export function PrintReportView({
  report,
  previewUrl,
  isSchoolMode = false,
}: PrintReportViewProps) {
  if (!report) return null;

  const { evidence, analysis } = report;
  const brand = getBrandMeta(isSchoolMode);

  return (
    <section className="print-only-dossier hidden print:block text-black bg-white p-6">
      <header className="border-b-2 border-slate-900 pb-4 mb-5 flex items-start justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            {brand.printHeaderSubtitle}
          </p>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            VisionAI Forensic Verification Report
          </h1>
        </div>
        <div className="text-right font-mono text-xs text-slate-700">
          <div>Report ID: {report.reportId}</div>
          <div>{new Date(analysis.analyzedAt).toLocaleString()}</div>
        </div>
      </header>

      <div className="grid grid-cols-3 gap-4 border border-slate-300 rounded-lg p-4 mb-5">
        <div>
          <div className="text-[11px] font-semibold uppercase text-slate-500">Verdict</div>
          <div className="text-lg font-bold text-slate-900 mt-0.5">
            {analysis.verdictLabel}
          </div>
        </div>
        <div>
          <div className="text-[11px] font-semibold uppercase text-slate-500">
            AI Likelihood Score
          </div>
          <div className="text-lg font-mono font-bold text-slate-900 mt-0.5">
            {analysis.aiProbability}% ({analysis.confidenceLevel})
          </div>
        </div>
        <div>
          <div className="text-[11px] font-semibold uppercase text-slate-500">
            Evidence File
          </div>
          <div className="text-sm font-medium text-slate-900 mt-0.5 truncate">
            {evidence.fileName}
          </div>
          <div className="text-xs font-mono text-slate-600">
            {evidence.modality.toUpperCase()} · {formatBytes(evidence.fileSizeBytes)}
          </div>
        </div>
      </div>

      {previewUrl && evidence.modality === 'image' && (
        <div className="mb-5 text-center">
          <img
            src={previewUrl}
            alt={evidence.fileName}
            className="mx-auto max-h-56 border border-slate-300 rounded object-contain"
          />
        </div>
      )}

      <div className="mb-4">
        <h2 className="text-sm font-bold uppercase tracking-wide text-slate-800 border-b border-slate-300 pb-1 mb-2">
          1. Executive Summary
        </h2>
        <p className="text-sm leading-relaxed text-slate-800">{analysis.verdictSummary}</p>
        {analysis.instructionResponse && (
          <p className="text-sm leading-relaxed text-slate-800 mt-2">
            <strong>Instruction Answer:</strong> {analysis.instructionResponse}
          </p>
        )}
      </div>

      <div className="mb-4">
        <h2 className="text-sm font-bold uppercase tracking-wide text-slate-800 border-b border-slate-300 pb-1 mb-2">
          2. Multi-Layer Ensemble Breakdown
        </h2>
        <p className="text-xs font-mono text-slate-800">
          Layer 1A (DSP/FFT): {analysis.layers.localSignalScore ?? 'N/A'}% | Layer 1B (ONNX ViT):{' '}
          {analysis.layers.localNeuralScore ?? 'N/A'}% | Layer 2 (High-Res Examiner):{' '}
          {analysis.layers.primaryExaminerScore}% | Layer 3 (Defense Audit):{' '}
          {analysis.layers.adversarialCrossCheckScore}% ({analysis.layers.ensembleAgreement})
        </p>
        {evidence.compressionCeiling && (
          <p className="text-xs text-slate-700 mt-1.5">
            <strong>Evidence Quality:</strong> {evidence.compressionCeiling.evidenceGrade} (
            {evidence.compressionCeiling.effectiveQualityScore}/100) —{' '}
            {evidence.compressionCeiling.ceilingNote}
          </p>
        )}
        {evidence.metadata && (
          <p className="text-xs text-slate-700 mt-1.5">
            <strong>EXIF, DQT &amp; Metadata:</strong> {evidence.metadata.highlights.join(' · ')}
          </p>
        )}
        {(evidence.elaMetrics || evidence.frequencyMetrics || evidence.noiseprintMetrics) && (
          <p className="text-xs font-mono text-slate-700 mt-1">
            {evidence.elaMetrics
              ? `ELA Mean=${evidence.elaMetrics.meanError} Max=${evidence.elaMetrics.maxError} `
              : ''}
            {evidence.frequencyMetrics
              ? `| FFT Spikes=${evidence.frequencyMetrics.periodicPeakScore} RollOff=${evidence.frequencyMetrics.highFreqRollOffRatio} `
              : ''}
            {evidence.noiseprintMetrics
              ? `| Noiseprint Uniformity=${evidence.noiseprintMetrics.noiseUniformity}`
              : ''}
          </p>
        )}
      </div>

      <div className="mb-4">
        <h2 className="text-sm font-bold uppercase tracking-wide text-slate-800 border-b border-slate-300 pb-1 mb-2">
          3. Key Forensic Signals &amp; Intent
        </h2>
        <ul className="list-disc pl-5 text-xs space-y-1 text-slate-800">
          {analysis.technicalArtifacts.map((a, idx) => (
            <li key={idx}>
              <strong>{a.category}</strong> ({a.severity}): {a.observation}
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate-800 mt-2">
          <strong>Intent &amp; Risk:</strong> {analysis.intentAnalysis.intentCategory} —{' '}
          {analysis.intentAnalysis.riskLevel}. {analysis.intentAnalysis.rationale}
        </p>
      </div>

      <div className="mb-5">
        <h2 className="text-sm font-bold uppercase tracking-wide text-slate-800 border-b border-slate-300 pb-1 mb-2">
          4. Recommended Verification Steps
        </h2>
        <ol className="list-decimal pl-5 text-xs space-y-1 text-slate-800">
          {analysis.recommendedVerificationSteps.map((step, idx) => (
            <li key={idx}>{step}</li>
          ))}
        </ol>
      </div>

      <footer className="border-t border-slate-300 pt-3 text-[11px] text-slate-600 flex items-center justify-between gap-4">
        <span>{report.disclaimer}</span>
        {brand.printFooterLabel && (
          <span className="font-semibold text-slate-700 shrink-0">
            {brand.printFooterLabel}
          </span>
        )}
      </footer>
    </section>
  );
}
