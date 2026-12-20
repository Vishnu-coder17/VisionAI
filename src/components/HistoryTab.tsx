import { memo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  FolderOpen,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import { motion } from 'motion/react';
import type { ForensicReport, MediaModality, VerdictBandLabel } from '../types/forensics';
import { deriveVerdictBand } from '../utils/forensics';

interface HistoryTabProps {
  history: ForensicReport[];
  onOpenReport: (report: ForensicReport) => void;
  onPrintReport: (report: ForensicReport) => void;
  onToggleArchiveReport: (reportId: string) => void;
  onDeleteReport: (reportId: string) => void;
  onArchiveAllActive: () => void;
  onDeleteArchived: () => void;
  onClearAllHistory: () => void;
  onStartNewScan: () => void;
}

type HistoryFilter = 'all' | 'active' | 'archived';

export const HistoryTab = memo(function HistoryTab({
  history,
  onOpenReport,
  onPrintReport,
  onToggleArchiveReport,
  onDeleteReport,
  onArchiveAllActive,
  onDeleteArchived,
  onClearAllHistory,
  onStartNewScan,
}: HistoryTabProps) {
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [verdictFilter, setVerdictFilter] = useState<'all' | VerdictBandLabel>('all');
  const [modalityFilter, setModalityFilter] = useState<'all' | MediaModality>('all');

  const activeCount = history.filter((r) => !r.archived).length;
  const archivedCount = history.filter((r) => Boolean(r.archived)).length;

  const q = searchQuery.trim().toLowerCase();
  const visibleHistory = history.filter((r) => {
    if (filter === 'active' && r.archived) return false;
    if (filter === 'archived' && !r.archived) return false;
    if (verdictFilter !== 'all' && r.analysis.verdictLabel !== verdictFilter) return false;
    if (modalityFilter !== 'all' && r.evidence.modality !== modalityFilter) return false;
    if (q) {
      const hay = `${r.evidence.fileName} ${r.analysis.verdictLabel} ${r.evidence.modality} ${r.analysis.intentAnalysis.intentCategory}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6"
    >
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#FF8A4C]">Session Archive</p>
          <h2 className="mt-1 font-display text-2xl font-bold text-white">
            Scan History
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            Search, filter, print PDF dossiers, archive, or delete completed checks.
          </p>
        </div>

        {history.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {activeCount > 0 && (
              <button
                type="button"
                onClick={onArchiveAllActive}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] studio-glass px-3 py-2 text-xs font-semibold text-zinc-200 hover:border-amber-400/50 hover:text-amber-300 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Archive All</span>
              </button>
            )}
            {archivedCount > 0 && (
              <button
                type="button"
                onClick={onDeleteArchived}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] studio-glass px-3 py-2 text-xs font-semibold text-zinc-200 hover:border-rose-400/50 hover:text-rose-300 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Delete Archived</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClearAllHistory}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Delete All</span>
            </button>
          </div>
        )}
      </div>

      {history.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Filter scan history"
            className="inline-flex items-center gap-1 rounded-xl border border-white/[0.08] studio-glass p-1"
          >
            {(
              [
                { id: 'all', label: `All (${history.length})` },
                { id: 'active', label: `Active (${activeCount})` },
                { id: 'archived', label: `Archived (${archivedCount})` },
              ] as const
            ).map((tab) => {
              const selected = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setFilter(tab.id)}
                  className={`relative rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    selected ? 'text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {selected && (
                    <motion.span
                      layoutId="history-filter-tab"
                      transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                      className="absolute inset-0 rounded-lg suno-gradient-warm"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 flex-1 sm:justify-end">
            <div className="relative min-w-[180px] flex-1 sm:max-w-[220px]">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search scan history"
                placeholder="Filter by file or verdict..."
                className="w-full rounded-xl border border-white/[0.08] studio-glass py-2 pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-[#FF6B2B]/55 focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter by verdict"
              value={verdictFilter}
              onChange={(e) =>
                setVerdictFilter(e.target.value as 'all' | VerdictBandLabel)
              }
              className="rounded-xl border border-white/[0.08] bg-[#121219] px-3 py-2 text-xs text-zinc-200 focus:border-[#FF6B2B]/55 focus:outline-none cursor-pointer"
            >
              <option value="all" className="bg-[#121219] text-zinc-100">
                All Verdicts
              </option>
              <option value="Likely AI-Generated" className="bg-[#121219] text-zinc-100">
                Likely AI-Generated
              </option>
              <option value="Inconclusive / Mixed" className="bg-[#121219] text-zinc-100">
                Inconclusive / Mixed
              </option>
              <option value="Likely Human" className="bg-[#121219] text-zinc-100">
                Likely Human
              </option>
            </select>

            <select
              aria-label="Filter by media type"
              value={modalityFilter}
              onChange={(e) =>
                setModalityFilter(e.target.value as 'all' | MediaModality)
              }
              className="rounded-xl border border-white/[0.08] bg-[#121219] px-3 py-2 text-xs text-zinc-200 focus:border-[#FF6B2B]/55 focus:outline-none cursor-pointer"
            >
              <option value="all" className="bg-[#121219] text-zinc-100">
                All Types
              </option>
              <option value="image" className="bg-[#121219] text-zinc-100">
                Image
              </option>
              <option value="video" className="bg-[#121219] text-zinc-100">
                Video
              </option>
              <option value="audio" className="bg-[#121219] text-zinc-100">
                Audio
              </option>
              <option value="text" className="bg-[#121219] text-zinc-100">
                Text
              </option>
            </select>
          </div>
        </div>
      )}

      {visibleHistory.length === 0 ? (
        <div className="rounded-2xl border border-white/[0.08] studio-glass p-8 text-center">
          <p className="text-sm font-medium text-zinc-200">
            {history.length === 0
              ? 'No scans recorded yet.'
              : 'No scans match the active search or filters.'}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            {history.length === 0
              ? 'Submit an image, video, audio clip, or text on Analyze & Chat to keep results here.'
              : 'Clear filters or archive tabs to inspect all saved scans.'}
          </p>
          {history.length === 0 && (
            <button
              type="button"
              onClick={onStartNewScan}
              className="mt-4 inline-flex items-center justify-center rounded-xl suno-gradient-warm px-4 py-2 text-xs font-semibold text-white hover:opacity-95 transition-opacity cursor-pointer"
            >
              Start a Scan
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-white/[0.08] studio-glass">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/[0.08] bg-[#0B0B10]/85 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Evidence</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium text-right">AI Score</th>
                <th className="px-4 py-3 font-medium">Verdict</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {visibleHistory.map((item) => {
                const band = deriveVerdictBand(item.analysis.aiProbability);
                const scoreClass =
                  band.tone === 'emerald'
                    ? 'text-emerald-400'
                    : band.tone === 'amber'
                    ? 'text-amber-400'
                    : 'text-[#FF479E]';

                return (
                  <tr
                    key={item.reportId}
                    className="hover:bg-white/[0.03] transition-colors"
                  >
                    <td className="px-4 py-3 font-medium text-zinc-100 max-w-[200px] truncate">
                      {item.evidence.fileName}
                    </td>
                    <td className="px-4 py-3 font-mono uppercase text-zinc-400">
                      {item.evidence.modality}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono font-semibold ${scoreClass}`}
                    >
                      {item.analysis.aiProbability}%
                    </td>
                    <td className="px-4 py-3 text-zinc-300">
                      {item.analysis.verdictLabel}
                    </td>
                    <td className="px-4 py-3 text-zinc-400">
                      {item.archived ? 'Archived' : 'Active'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenReport(item)}
                          aria-label={`Open ${item.evidence.fileName}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-sky-300 hover:border-sky-400/50 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <FolderOpen className="h-3 w-3" aria-hidden="true" />
                          <span>Open</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onPrintReport(item)}
                          aria-label={`Print PDF ${item.evidence.fileName}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:border-[#FF2E93]/50 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Printer className="h-3 w-3 text-[#FF479E]" aria-hidden="true" />
                          <span>PDF</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onToggleArchiveReport(item.reportId)}
                          aria-label={
                            item.archived
                              ? `Unarchive ${item.evidence.fileName}`
                              : `Archive ${item.evidence.fileName}`
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:border-amber-400/50 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {item.archived ? (
                            <>
                              <ArchiveRestore className="h-3 w-3" aria-hidden="true" />
                              <span>Restore</span>
                            </>
                          ) : (
                            <>
                              <Archive className="h-3 w-3" aria-hidden="true" />
                              <span>Archive</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => onDeleteReport(item.reportId)}
                          aria-label={`Delete ${item.evidence.fileName}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </motion.div>
  );
});
