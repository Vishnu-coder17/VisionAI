import { memo, useEffect, useId, useRef, useState } from 'react';
import { HelpCircle, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { METRIC_EXPLAINERS } from '../utils/metricExplainers';

interface MetricExplainerProps {
  metricId: keyof typeof METRIC_EXPLAINERS;
  compact?: boolean;
  align?: 'left' | 'right';
}

export const MetricExplainer = memo(function MetricExplainer({
  metricId,
  compact = false,
  align = 'left',
}: MetricExplainerProps) {
  const info = METRIC_EXPLAINERS[metricId];
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLSpanElement>(null);
  const popoverId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!info) return null;

  return (
    <span ref={containerRef} className="relative inline-flex items-center align-middle">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label={`Explain ${info.label}`}
        data-testid={`metric-explainer-${metricId}`}
        className={
          compact
            ? 'inline-flex items-center justify-center rounded-full p-0.5 text-zinc-500 hover:text-sky-300 transition-colors cursor-pointer'
            : 'inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[11px] font-medium text-zinc-300 hover:border-sky-400/45 hover:text-white transition-colors cursor-pointer'
        }
      >
        <HelpCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
        {!compact && <span>{info.label}</span>}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            id={popoverId}
            role="dialog"
            aria-label={info.title}
            initial={{ opacity: 0, y: 4, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.97 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            className={`absolute top-full z-40 mt-2 w-64 max-w-[calc(100vw-2.5rem)] rounded-xl border border-white/[0.12] bg-[#12121B] p-3 text-left shadow-2xl shadow-black/60 ${
              align === 'right' ? 'right-0' : 'left-0'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="font-display text-xs font-semibold text-white">
                {info.title}
              </p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close explanation"
                className="rounded p-0.5 text-zinc-500 hover:text-white cursor-pointer"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-zinc-300">
              {info.summary}
            </p>
            <p className="mt-2 border-t border-white/[0.06] pt-1.5 text-[11px] leading-relaxed text-sky-300/95">
              {info.tip}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  );
});
