import { memo, useState } from 'react';
import {
  Aperture,
  Archive,
  ArchiveRestore,
  BookOpen,
  FlaskConical,
  History,
  MessageSquarePlus,
  PanelLeftClose,
  ScanSearch,
  Search,
  Trash2,
  User,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ForensicReport, WorkspaceTab } from '../types/forensics';
import { getBrandMeta } from '../utils/appMode';
import { deriveVerdictBand } from '../utils/forensics';
import { PWAInstallButton } from './PWAInstallButton';

interface SidebarNavProps {
  activeTab: WorkspaceTab;
  history: ForensicReport[];
  isOpenMobile: boolean;
  isOpenDesktop: boolean;
  onSelectTab: (tab: WorkspaceTab) => void;
  onNewScan: () => void;
  onOpenReport: (report: ForensicReport) => void;
  onToggleArchiveReport: (reportId: string) => void;
  onDeleteReport: (reportId: string) => void;
  onArchiveAllRecent: () => void;
  onClearRecent: () => void;
  onCloseMobile: () => void;
  onToggleDesktop: () => void;
  isSchoolMode?: boolean;
  isOwnerMode?: boolean;
}

const BASE_NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  Icon: typeof ScanSearch;
}> = [
  { id: 'analyze', label: 'Analyze & Chat', Icon: ScanSearch },
  { id: 'samples', label: 'Sample Lab', Icon: FlaskConical },
  { id: 'history', label: 'History', Icon: History },
  { id: 'viva', label: 'How It Works', Icon: BookOpen },
];

export const SidebarNav = memo(function SidebarNav({
  activeTab,
  history,
  isOpenMobile,
  isOpenDesktop,
  onSelectTab,
  onNewScan,
  onOpenReport,
  onToggleArchiveReport,
  onDeleteReport,
  onArchiveAllRecent,
  onClearRecent,
  onCloseMobile,
  onToggleDesktop,
  isSchoolMode = false,
  isOwnerMode = false,
}: SidebarNavProps) {
  const brand = getBrandMeta(isSchoolMode);
  const navItems = [
    ...BASE_NAV_ITEMS.map((item) =>
      item.id === 'viva' ? { ...item, label: brand.guideNavLabel } : item
    ),
    ...(isOwnerMode
      ? [{ id: 'owner' as WorkspaceTab, label: 'Owner Details', Icon: User }]
      : []),
  ];
  const [recentView, setRecentView] = useState<'active' | 'archived'>('active');
  const [searchQuery, setSearchQuery] = useState('');

  const activeScans = history.filter((item) => !item.archived);
  const archivedScans = history.filter((item) => Boolean(item.archived));
  const baseScans = recentView === 'active' ? activeScans : archivedScans;

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const displayedScans = trimmedQuery
    ? baseScans.filter(
        (item) =>
          item.evidence.fileName.toLowerCase().includes(trimmedQuery) ||
          item.analysis.verdictLabel.toLowerCase().includes(trimmedQuery) ||
          item.evidence.modality.toLowerCase().includes(trimmedQuery)
      )
    : baseScans;

  const renderSidebarBody = (scope: 'desktop' | 'mobile') => (
    <div className="flex h-full w-68 flex-col bg-[#08080E]/96 border-r border-white/[0.07] text-zinc-200">
      {/* Sleek VisionAI Brand Header + Collapse Toggle */}
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/[0.06]">
        <button
          type="button"
          onClick={() => {
            onSelectTab('analyze');
            onCloseMobile();
          }}
          className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer group"
        >
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg suno-gradient text-white shadow-sm group-hover:scale-105 transition-transform duration-150">
            <Aperture className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="font-display text-base font-bold tracking-tight text-white">
            VisionAI
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors lg:hidden cursor-pointer"
        >
          <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onToggleDesktop}
          aria-label="Hide navigation sidebar"
          title="Hide sidebar"
          className="hidden lg:inline-flex rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
        >
          <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* New Chat / Scan CTA */}
      <div className="p-3">
        <motion.button
          type="button"
          whileHover={{ scale: 1.01 }}
          whileTap={{ scale: 0.98 }}
          transition={{ duration: 0.14 }}
          onClick={() => {
            onNewScan();
            onCloseMobile();
          }}
          className="flex w-full items-center justify-center gap-2 rounded-xl suno-gradient-warm px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 transition-opacity whitespace-nowrap shadow-md shadow-[#FF2E93]/15 cursor-pointer"
        >
          <MessageSquarePlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>New Thread</span>
        </motion.button>
      </div>

      {/* Primary Workspace Tabs with Smooth Sliding Indicator */}
      <nav aria-label="Workspace tabs" className="px-3 space-y-1">
        {navItems.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                onSelectTab(id);
                onCloseMobile();
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                isActive ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId={`sidebar-active-tab-${scope}`}
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-xl bg-white/[0.08] border border-white/[0.06]"
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-2.5">
                <Icon
                  className={`h-4 w-4 shrink-0 transition-colors ${
                    isActive ? 'text-[#FF6B2B]' : 'text-zinc-500'
                  }`}
                  aria-hidden="true"
                />
                <span>{label}</span>
              </span>
              {id === 'history' && history.length > 0 && (
                <span className="relative z-10 font-mono text-[11px] text-zinc-400">
                  {history.length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Recent Scans Tab Section with Live Search + Archive & Delete Controls */}
      <div className="mt-5 flex flex-1 flex-col overflow-hidden px-3">
        {history.length > 0 && (
          <div className="px-1 pb-2">
            <label htmlFor={`sidebar-scan-search-${scope}`} className="sr-only">
              Search recent scans
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500"
                aria-hidden="true"
              />
              <input
                id={`sidebar-scan-search-${scope}`}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search scans..."
                className="w-full rounded-lg border border-white/[0.08] bg-[#111118]/90 py-1.5 pl-8 pr-2.5 text-[11px] text-zinc-200 placeholder:text-zinc-500 focus:border-[#FF6B2B]/50 focus:outline-none transition-colors"
              />
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 px-1 pb-2">
          <div className="relative flex items-center gap-0.5 rounded-lg bg-[#111118] p-0.5 border border-white/[0.06]">
            {(
              [
                { key: 'active', label: `Recent (${activeScans.length})` },
                { key: 'archived', label: `Archived (${archivedScans.length})` },
              ] as const
            ).map((opt) => {
              const selected = recentView === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setRecentView(opt.key)}
                  className={`relative rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    selected ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {selected && (
                    <motion.span
                      layoutId={`sidebar-recent-pill-${scope}`}
                      transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                      className="absolute inset-0 rounded-md bg-white/[0.11]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>

          {displayedScans.length > 0 && (
            <div className="flex items-center gap-0.5 shrink-0">
              {recentView === 'active' && (
                <button
                  type="button"
                  onClick={onArchiveAllRecent}
                  aria-label="Archive all recent scans"
                  title="Archive all recent scans"
                  className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-amber-300 transition-colors cursor-pointer"
                >
                  <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={onClearRecent}
                aria-label={
                  recentView === 'active'
                    ? 'Delete all recent scans'
                    : 'Delete all archived scans'
                }
                title={
                  recentView === 'active'
                    ? 'Delete all recent scans'
                    : 'Delete all archived scans'
                }
                className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-rose-400 transition-colors cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto pr-0.5">
          {displayedScans.length === 0 ? (
            <p className="px-2 py-2 text-xs text-zinc-500">
              {trimmedQuery
                ? 'No matching scans.'
                : recentView === 'active'
                ? 'No recent scans yet.'
                : 'No archived scans.'}
            </p>
          ) : (
            <ul className="space-y-1">
              <AnimatePresence initial={false}>
                {displayedScans.slice(0, 12).map((item) => {
                  const band = deriveVerdictBand(item.analysis.aiProbability);
                  const scoreColor =
                    band.tone === 'emerald'
                      ? 'text-emerald-400'
                      : band.tone === 'amber'
                      ? 'text-amber-400'
                      : 'text-[#FF479E]';

                  return (
                    <motion.li
                      key={item.reportId}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: -10 }}
                      transition={{ duration: 0.14 }}
                      className="group flex items-center gap-1 rounded-xl px-2 py-1.5 hover:bg-white/[0.05] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onOpenReport(item);
                          onCloseMobile();
                        }}
                        className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left text-xs text-zinc-300 hover:text-white cursor-pointer"
                      >
                        <span className="truncate">{item.evidence.fileName}</span>
                        <span
                          className={`font-mono text-[11px] font-semibold shrink-0 ${scoreColor}`}
                        >
                          {item.analysis.aiProbability}%
                        </span>
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0 opacity-85 group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={() => onToggleArchiveReport(item.reportId)}
                          aria-label={
                            item.archived
                              ? `Unarchive ${item.evidence.fileName}`
                              : `Archive ${item.evidence.fileName}`
                          }
                          title={item.archived ? 'Restore scan' : 'Archive scan'}
                          className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-amber-300 transition-colors cursor-pointer"
                        >
                          {item.archived ? (
                            <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => onDeleteReport(item.reportId)}
                          aria-label={`Delete ${item.evidence.fileName}`}
                          title="Delete scan"
                          className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-rose-400 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ul>
          )}
        </div>
      </div>

      {/* PWA Install Button */}
      <div className="px-3 pb-3 empty:hidden">
        <PWAInstallButton />
      </div>

      {/* Academic Capstone Footer (only visible when ?mode=school) */}
      {brand.sidebarFooter && (
        <div
          data-testid="sidebar-school-footer"
          className="border-t border-white/[0.06] px-4 py-3 text-[11px] font-medium text-zinc-300"
        >
          {brand.sidebarFooter}
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Fluid Toggleable Desktop Sidebar */}
      <AnimatePresence initial={false}>
        {isOpenDesktop && (
          <motion.aside
            key="desktop-sidebar"
            aria-label="Primary sidebar"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 272, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="hidden lg:block lg:shrink-0 lg:h-screen lg:sticky lg:top-0 overflow-hidden z-20 print:hidden"
          >
            {renderSidebarBody('desktop')}
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Fluid Mobile Slide-Over Sidebar */}
      <AnimatePresence>
        {isOpenMobile && (
          <div className="fixed inset-0 z-50 flex lg:hidden print:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="fixed inset-0 bg-black/80"
              onClick={onCloseMobile}
            />
            <motion.aside
              initial={{ x: -272 }}
              animate={{ x: 0 }}
              exit={{ x: -272 }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              className="relative z-10 h-full w-68 max-w-[84vw] transform-gpu"
            >
              {renderSidebarBody('mobile')}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
});
