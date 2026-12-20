import { memo } from 'react';
import { ArrowRight, FileText, Loader2 } from 'lucide-react';
import { motion } from 'motion/react';
import type { SampleEvidenceItem } from '../types/forensics';
import { SAMPLE_EVIDENCE_ITEMS } from '../utils/sampleEvidence';

interface SampleLabTabProps {
  loadingSampleId?: string | null;
  onSelectSample: (sample: SampleEvidenceItem) => void;
}

export const SampleLabTab = memo(function SampleLabTab({
  loadingSampleId,
  onSelectSample,
}: SampleLabTabProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6"
    >
      <div className="mb-6">
        <p className="text-xs font-medium text-[#FF8A4C]">Benchmark Samples</p>
        <h2 className="mt-1 font-display text-2xl font-bold text-white">
          Sample Lab
        </h2>
        <p className="mt-1 text-sm text-zinc-400">
          Pick any sample below to stage it straight into the Analyze composer.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {SAMPLE_EVIDENCE_ITEMS.map((item, idx) => {
          const isLoading = loadingSampleId === item.id;
          return (
            <motion.button
              key={item.id}
              type="button"
              disabled={Boolean(loadingSampleId)}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: 0.24,
                delay: idx * 0.05,
                ease: [0.16, 1, 0.3, 1],
              }}
              whileHover={loadingSampleId ? undefined : { y: -3 }}
              whileTap={loadingSampleId ? undefined : { scale: 0.99 }}
              onClick={() => onSelectSample(item)}
              className="group flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] studio-glass text-left hover:border-[#FF6B2B]/55 disabled:opacity-75 transition-colors cursor-pointer disabled:cursor-wait"
            >
              {item.assetUrl ? (
                <div className="h-44 w-full overflow-hidden border-b border-white/[0.06] bg-black">
                  <img
                    src={item.assetUrl}
                    alt={item.label}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    className="h-full w-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                  />
                </div>
              ) : (
                <div className="flex h-44 w-full flex-col justify-between border-b border-white/[0.06] bg-[#0B0B10]/85 p-4">
                  <FileText className="h-5 w-5 text-sky-400" aria-hidden="true" />
                  <p className="text-xs leading-relaxed text-zinc-300 line-clamp-4">
                    {item.textContent}
                  </p>
                </div>
              )}

              <div className="flex flex-1 flex-col justify-between p-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-white">
                      {item.label}
                    </h3>
                    {isLoading ? (
                      <Loader2
                        className="h-4 w-4 animate-spin text-[#FF8A4C]"
                        aria-hidden="true"
                      />
                    ) : (
                      <ArrowRight
                        className="h-4 w-4 text-zinc-500 group-hover:text-[#FF8A4C] group-hover:translate-x-0.5 transition-all"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <p className="mt-1 text-xs text-zinc-400">
                    {isLoading ? 'Loading sample...' : item.description}
                  </p>
                </div>
                <div className="mt-3 font-mono text-[11px] text-sky-400">
                  {item.modality.toUpperCase()} · {item.fileName}
                </div>
              </div>
            </motion.button>
          );
        })}
      </div>
    </motion.div>
  );
});
