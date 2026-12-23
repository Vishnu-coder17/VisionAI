import { memo, useState } from 'react';
import { Download, PlusSquare, Share, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton = memo(function PWAInstallButton({
  compact = false,
}: {
  compact?: boolean;
}) {
  const { isInstallable, isInstalled, canShowIosGuide, promptInstall } =
    usePWAInstall();
  const [showIosModal, setShowIosModal] = useState(false);

  if (isInstalled || (!isInstallable && !canShowIosGuide)) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (isInstallable) {
            void promptInstall();
          } else {
            setShowIosModal(true);
          }
        }}
        data-testid="pwa-install-btn"
        className={
          compact
            ? 'inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/20 transition-colors whitespace-nowrap cursor-pointer'
            : 'flex w-full items-center justify-center gap-2 rounded-xl border border-sky-400/30 bg-sky-500/10 px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/20 transition-colors whitespace-nowrap cursor-pointer'
        }
      >
        <Download className="h-3.5 w-3.5 shrink-0 text-sky-300" aria-hidden="true" />
        <span>{compact ? 'Install App' : 'Install VisionAI App'}</span>
      </button>

      <AnimatePresence>
        {showIosModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowIosModal(false)}
              className="fixed inset-0 bg-black/80"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="ios-install-title"
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              className="relative z-10 w-full max-w-sm rounded-2xl border border-white/[0.12] bg-[#111119] p-5 text-zinc-200 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 id="ios-install-title" className="font-display text-base font-bold text-white">
                    Add VisionAI to Home Screen
                  </h3>
                  <p className="mt-1 text-xs text-zinc-400">
                    Install for instant app launch and faster checks.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIosModal(false)}
                  aria-label="Close install guide"
                  className="rounded-lg p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <ol className="mt-4 space-y-3 text-xs text-zinc-300">
                <li className="flex items-center gap-2.5">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-300">
                    <Share className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span>
                    Tap the <strong className="text-white">Share</strong> button in Safari.
                  </span>
                </li>
                <li className="flex items-center gap-2.5">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#FF6B2B]/15 text-[#FF8A4C]">
                    <PlusSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span>
                    Choose <strong className="text-white">Add to Home Screen</strong>.
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIosModal(false)}
                className="mt-5 w-full rounded-xl suno-gradient-warm py-2 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
              >
                Got it
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
});
