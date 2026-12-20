import { memo, useState } from 'react';
import { Crosshair } from 'lucide-react';
import { motion } from 'motion/react';
import type { AnomalyHotspot } from '../types/forensics';

interface HotspotImageViewerProps {
  previewUrl: string;
  fileName: string;
  hotspots: AnomalyHotspot[];
}

export const HotspotImageViewer = memo(function HotspotImageViewer({
  previewUrl,
  fileName,
  hotspots,
}: HotspotImageViewerProps) {
  const [activeId, setActiveId] = useState<string>(hotspots[0]?.id || '');

  if (!previewUrl || hotspots.length === 0) return null;

  const activeSpot =
    hotspots.find((h) => h.id === activeId) ?? hotspots[0];

  const severityRing = (sev: AnomalyHotspot['severity'], isSelected: boolean) => {
    if (!isSelected) {
      return 'border-white/50 bg-[#08080C]/80 text-zinc-100 hover:border-[#FF6B2B]';
    }
    if (sev === 'high') {
      return 'border-[#FF2E93] bg-[#FF2E93] text-white shadow-lg shadow-[#FF2E93]/40';
    }
    if (sev === 'medium') {
      return 'border-[#FF6B2B] bg-[#FF6B2B] text-white shadow-lg shadow-[#FF6B2B]/40';
    }
    return 'border-sky-400 bg-sky-500 text-white shadow-lg shadow-sky-500/40';
  };

  return (
    <div className="space-y-3 border-t border-white/[0.06] pt-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
          <Crosshair className="h-3.5 w-3.5 text-[#FF8A4C]" aria-hidden="true" />
          <span>Visual Clue Pins ({hotspots.length})</span>
        </div>
        <span className="text-[11px] text-zinc-500">
          Tap a numbered pin on the image to inspect
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-start">
        <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-black/60 lg:col-span-7">
          <div className="relative mx-auto w-fit max-w-full transform-gpu">
            <img
              src={previewUrl}
              alt={`Inspected image ${fileName} with visual clue pins`}
              referrerPolicy="no-referrer"
              decoding="async"
              className="block max-h-72 w-auto object-contain"
            />

            {hotspots.map((spot, idx) => {
              const [ymin, xmin, ymax, xmax] = spot.box;
              const topPct = Math.max(0, Math.min(95, ymin / 10));
              const leftPct = Math.max(0, Math.min(95, xmin / 10));
              const heightPct = Math.max(4, Math.min(100 - topPct, (ymax - ymin) / 10));
              const widthPct = Math.max(4, Math.min(100 - leftPct, (xmax - xmin) / 10));
              const isSelected = spot.id === activeSpot.id;

              return (
                <div
                  key={spot.id}
                  style={{
                    top: `${topPct}%`,
                    left: `${leftPct}%`,
                    width: `${widthPct}%`,
                    height: `${heightPct}%`,
                  }}
                  className="pointer-events-none absolute"
                >
                  <div
                    className={`h-full w-full rounded-lg border-2 transition-[opacity,transform,border-color] duration-150 transform-gpu ${
                      isSelected
                        ? 'opacity-100 scale-100 border-[#FF6B2B] bg-[#FF6B2B]/10'
                        : 'opacity-45 scale-[0.98] border-dashed border-white/40'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setActiveId(spot.id)}
                    aria-label={`Inspect pin ${idx + 1}: ${spot.label}`}
                    aria-pressed={isSelected}
                    className={`pointer-events-auto absolute -top-2.5 -left-2.5 inline-flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-bold transition-transform duration-150 cursor-pointer hover:scale-110 transform-gpu ${severityRing(
                      spot.severity,
                      isSelected
                    )}`}
                  >
                    {idx + 1}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5 lg:col-span-5">
          {hotspots.map((spot, idx) => {
            const isSelected = spot.id === activeSpot.id;
            return (
              <button
                key={spot.id}
                type="button"
                onClick={() => setActiveId(spot.id)}
                className={`w-full rounded-xl border px-3 py-2 text-left transition-colors duration-150 cursor-pointer ${
                  isSelected
                    ? 'border-[#FF6B2B]/45 bg-[#FF6B2B]/[0.08]'
                    : 'border-white/[0.06] bg-white/[0.02] hover:border-white/[0.14]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                      isSelected
                        ? 'suno-gradient-warm text-white'
                        : 'bg-white/[0.08] text-zinc-300'
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <span className="truncate text-xs font-semibold text-white">
                    {spot.label}
                  </span>
                </div>
                {isSelected && (
                  <motion.p
                    key={spot.id}
                    initial={{ opacity: 0, y: 3 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                    className="mt-1.5 pl-7 text-xs leading-relaxed text-zinc-300"
                  >
                    {spot.explanation}
                  </motion.p>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});
