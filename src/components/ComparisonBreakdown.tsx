import { memo, useState } from 'react';
import { Columns2, Flame, ShieldCheck } from 'lucide-react';
import { motion } from 'motion/react';
import type { ImageComparisonResult, MetadataInspectionResult } from '../types/forensics';
import { deriveVerdictBand } from '../utils/forensics';

interface ComparePreviewItem {
  fileName: string;
  previewUrl?: string;
  elaPreviewUrl?: string;
  fileSizeBytes: number;
  metadata?: MetadataInspectionResult;
}

interface ComparisonBreakdownProps {
  comparison: ImageComparisonResult;
  previews?: ComparePreviewItem[];
}

export const ComparisonBreakdown = memo(function ComparisonBreakdown({
  comparison,
  previews,
}: ComparisonBreakdownProps) {
  const [showEla, setShowEla] = useState(false);

  const bandA = deriveVerdictBand(comparison.imageAScore);
  const bandB = deriveVerdictBand(comparison.imageBScore);

  const toneClass = (tone: 'emerald' | 'amber' | 'crimson') =>
    tone === 'emerald'
      ? 'text-emerald-400'
      : tone === 'amber'
      ? 'text-amber-400'
      : 'text-[#FF479E]';

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-4 pt-1"
    >
      <div className="border-b border-white/[0.06] pb-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#FF8A4C]">
            <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Side-by-Side Image Comparison</span>
          </div>
          {previews?.some((p) => p.elaPreviewUrl) && (
            <button
              type="button"
              onClick={() => setShowEla((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                showEla
                  ? 'border-[#FF2E93]/60 bg-[#FF2E93]/15 text-white'
                  : 'border-white/[0.1] bg-white/[0.04] text-zinc-300 hover:text-white'
              }`}
            >
              <Flame className="h-3 w-3 text-[#FF479E]" aria-hidden="true" />
              <span>{showEla ? 'Showing ELA Heatmaps' : 'Compare ELA Heatmaps'}</span>
            </button>
          )}
        </div>

        <h3 className="mt-1.5 font-display text-lg font-bold text-white">
          {comparison.winnerLabel}
        </h3>
        <p className="mt-1.5 text-[15px] leading-relaxed text-zinc-200">
          {comparison.comparisonSummary}
        </p>
      </div>

      {/* Dual Image Columns */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {[
          {
            slot: 'Image A',
            label: comparison.imageALabel,
            score: comparison.imageAScore,
            band: bandA,
            preview: previews?.[0],
          },
          {
            slot: 'Image B',
            label: comparison.imageBLabel,
            score: comparison.imageBScore,
            band: bandB,
            preview: previews?.[1],
          },
        ].map((item) => {
          const imgSrc =
            showEla && item.preview?.elaPreviewUrl
              ? item.preview.elaPreviewUrl
              : item.preview?.previewUrl;

          return (
            <div
              key={item.slot}
              className="space-y-2 rounded-xl border border-white/[0.08] bg-[#121219]/80 p-3"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-zinc-200 truncate">
                  {item.slot}: {item.label}
                </span>
                <span className={`font-mono font-bold shrink-0 ${toneClass(item.band.tone)}`}>
                  {item.score}% AI
                </span>
              </div>

              {imgSrc && (
                <img
                  src={imgSrc}
                  alt={`${item.slot} ${showEla ? 'ELA heatmap' : 'preview'}`}
                  referrerPolicy="no-referrer"
                  decoding="async"
                  className="h-44 w-full rounded-lg bg-black/60 object-contain"
                />
              )}

              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>{item.band.label}</span>
                {item.preview?.metadata && (
                  <span className="font-mono">
                    {item.preview.metadata.hasExif ? 'EXIF Present' : 'No EXIF'}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {comparison.keyDifferences.length > 0 && (
        <div className="space-y-1.5 border-t border-white/[0.06] pt-3">
          <div className="text-xs font-semibold text-zinc-400">Key Differences Observed</div>
          <ul className="space-y-1.5 text-sm text-zinc-200 list-disc pl-5">
            {comparison.keyDifferences.map((diff, idx) => (
              <li key={idx}>{diff}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex items-start gap-2 border-t border-white/[0.06] pt-3 text-xs text-zinc-300">
        <ShieldCheck className="h-4 w-4 shrink-0 text-sky-400 mt-0.5" aria-hidden="true" />
        <p>{comparison.recommendation}</p>
      </div>
    </motion.div>
  );
});
