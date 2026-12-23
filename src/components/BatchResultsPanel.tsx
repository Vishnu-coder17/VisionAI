import { memo } from 'react';
import { Download, FolderOpen, Layers, X } from 'lucide-react';
import type { ForensicReport } from '../types/forensics';
import { formatBatchResultsCsv, rankBatchReports } from '../utils/batchHelpers';
import { deriveVerdictBand } from '../utils/forensics';
import { downloadTextFile } from '../utils/mediaClient';

interface BatchResultsPanelProps {
  reports: ForensicReport[];
  progress: { done: number; total: number } | null;
  onOpenReport: (report: ForensicReport) => void;
  onDismiss: () => void;
}

export const BatchResultsPanel = memo(function BatchResultsPanel({
  reports,
  progress,
  onOpenReport,
  onDismiss,
}: BatchResultsPanelProps) {
  if (reports.length === 0 && !progress) return null;

  const ranked = rankBatchReports(reports);

  const handleExportCsv = () => {
    const csv = formatBatchResultsCsv(reports);
    downloadTextFile(
      csv,
      `visionai_batch_scan_${new Date().toISOString().slice(0, 10)}.csv`,
      'text/csv;charset=utf-8'
    );
  };

  return (
    <div
      data-testid="batch-results-panel"
      className="mx-auto mb-5 w-full max-w-3xl rounded-2xl border border-white/[0.1] bg-[#0F0F16]/90 p-4 shadow-xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.07]">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-[#FF8A4C]" aria-hidden="true" />
          <h3 className="font-display text-sm font-semibold text-white">
            Batch Scan Leaderboard
          </h3>
          {progress && progress.done < progress.total && (
            <span className="font-mono text-[11px] text-sky-300">
              Scanning {progress.done}/{progress.total}...
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {ranked.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/20 cursor-pointer"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss batch results"
            className="rounded-lg p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {progress && progress.done < progress.total && (
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
          <div
            className="h-full suno-gradient-warm transition-all duration-300"
            style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }}
          />
        </div>
      )}

      {ranked.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[11px] text-zinc-500 border-b border-white/[0.06]">
              <tr>
                <th className="py-1.5 pr-3 font-medium">#</th>
                <th className="py-1.5 pr-3 font-medium">File</th>
                <th className="py-1.5 pr-3 font-medium text-right">AI %</th>
                <th className="py-1.5 pr-3 font-medium">Verdict</th>
                <th className="py-1.5 text-right font-medium">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {ranked.map((row, idx) => {
                const report = reports.find((r) => r.reportId === row.reportId);
                const band = deriveVerdictBand(row.aiProbability);
                const toneClass =
                  band.tone === 'emerald'
                    ? 'text-emerald-400'
                    : band.tone === 'amber'
                    ? 'text-amber-300'
                    : 'text-[#FF479E]';
                return (
                  <tr key={row.reportId} className="hover:bg-white/[0.025]">
                    <td className="py-2 pr-3 font-mono text-zinc-500">{idx + 1}</td>
                    <td className="py-2 pr-3 max-w-[200px] truncate text-zinc-100">
                      {row.fileName}
                    </td>
                    <td className={`py-2 pr-3 text-right font-mono font-semibold ${toneClass}`}>
                      {row.aiProbability}%
                    </td>
                    <td className="py-2 pr-3 text-zinc-300">
                      {row.verdictLabel}
                      {row.cacheHit && (
                        <span className="ml-2 font-mono text-[10px] text-sky-400">
                          CACHED
                        </span>
                      )}
                    </td>
                    <td className="py-2 text-right">
                      {report && (
                        <button
                          type="button"
                          onClick={() => onOpenReport(report)}
                          className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.04] px-2 py-1 text-[11px] text-sky-300 hover:text-white cursor-pointer"
                        >
                          <FolderOpen className="h-3 w-3" aria-hidden="true" />
                          <span>Open</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
});
