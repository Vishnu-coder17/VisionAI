import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { motion } from 'motion/react';

const STAGES = [
  'Reading pixel & signal patterns',
  'Inspecting visual & structural clues',
  'Verifying final confidence score',
];

export function ScanningIndicator() {
  const [activeStage, setActiveStage] = useState(0);

  useEffect(() => {
    const t1 = setTimeout(() => setActiveStage(1), 800);
    const t2 = setTimeout(() => setActiveStage(2), 2100);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      data-testid="scanning-indicator"
      className="rounded-2xl border border-white/[0.08] bg-[#121219] p-5 space-y-4"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex items-end gap-1 h-4" aria-hidden="true">
            <motion.span
              animate={{ scaleY: [0.4, 1, 0.5] }}
              transition={{ repeat: Infinity, duration: 0.9, ease: 'easeInOut' }}
              className="w-1 h-4 origin-bottom rounded-full bg-[#FF6B2B]"
            />
            <motion.span
              animate={{ scaleY: [0.9, 0.45, 1] }}
              transition={{ repeat: Infinity, duration: 0.85, ease: 'easeInOut' }}
              className="w-1 h-4 origin-bottom rounded-full bg-[#FF2E93]"
            />
            <motion.span
              animate={{ scaleY: [0.5, 0.95, 0.4] }}
              transition={{ repeat: Infinity, duration: 0.95, ease: 'easeInOut' }}
              className="w-1 h-4 origin-bottom rounded-full bg-sky-400"
            />
          </div>
          <span className="font-display text-sm font-semibold text-white">
            Scanning media...
          </span>
        </div>
      </div>

      <div className="space-y-2">
        {STAGES.map((label, idx) => {
          const isDone = idx < activeStage;
          const isCurrent = idx === activeStage;
          return (
            <div
              key={label}
              className={`flex items-center gap-2.5 text-xs transition-opacity ${
                isDone
                  ? 'text-emerald-300'
                  : isCurrent
                  ? 'text-zinc-100 font-medium'
                  : 'text-zinc-500'
              }`}
            >
              {isDone ? (
                <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
              ) : (
                <span
                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                    isCurrent ? 'bg-[#FF6B2B]' : 'bg-zinc-700'
                  }`}
                  aria-hidden="true"
                />
              )}
              <span>{label}</span>
            </div>
          );
        })}
      </div>
    </motion.div>
  );
}
