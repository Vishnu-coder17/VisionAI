import { memo, useEffect, useId, useRef } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { motion } from 'motion/react';
import type { ForensicAnalysisResult } from '../types/forensics';
import { deriveVerdictBand } from '../utils/forensics';

interface VerdictGaugeProps {
  analysis: ForensicAnalysisResult;
}

export const VerdictGauge = memo(function VerdictGauge({
  analysis,
}: VerdictGaugeProps) {
  const band = deriveVerdictBand(analysis.aiProbability);
  const gradId = useId();
  const scoreTextRef = useRef<HTMLDivElement>(null);

  const radius = 76;
  const circumference = Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, analysis.aiProbability));
  const strokeDashoffset = circumference * (1 - clamped / 100);

  useEffect(() => {
    const node = scoreTextRef.current;
    if (!node) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      node.textContent = `${clamped}%`;
      return;
    }
    let raf = 0;
    const duration = 680;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      node.textContent = `${Math.round(clamped * eased)}%`;
      if (progress < 1) {
        raf = window.requestAnimationFrame(tick);
      }
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [clamped]);

  const toneStyles = {
    emerald: {
      start: '#10B981',
      end: '#38BDF8',
      text: 'text-emerald-400',
      Icon: CheckCircle2,
    },
    amber: {
      start: '#F59E0B',
      end: '#FF8A4C',
      text: 'text-amber-300',
      Icon: AlertTriangle,
    },
    crimson: {
      start: '#FF6B2B',
      end: '#FF2E93',
      text: 'text-[#FF479E]',
      Icon: ShieldAlert,
    },
  }[band.tone];

  const VerdictIcon = toneStyles.Icon;

  return (
    <div
      data-testid="verdict-gauge"
      className="flex flex-col items-center justify-between gap-6 border-b border-white/[0.07] pb-5 sm:flex-row sm:items-center"
    >
      <div className="relative flex flex-col items-center shrink-0">
        <svg
          width="192"
          height="112"
          viewBox="0 0 192 112"
          role="img"
          aria-label={`Forensic score: ${clamped}% AI probability, ${band.label}`}
        >
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={toneStyles.start} />
              <stop offset="100%" stopColor={toneStyles.end} />
            </linearGradient>
          </defs>
          <path
            d="M 20 96 A 76 76 0 0 1 172 96"
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="12"
            strokeLinecap="round"
          />
          <motion.path
            d="M 20 96 A 76 76 0 0 1 172 96"
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            animate={{ strokeDashoffset }}
            transition={{ duration: 0.72, ease: [0.16, 1, 0.3, 1] }}
          />
        </svg>

        <div className="-mt-11 text-center">
          <div ref={scoreTextRef} className="font-mono text-3xl font-bold text-white">
            {clamped}%
          </div>
          <div className="text-[11px] font-medium text-zinc-400">
            AI Probability
          </div>
        </div>
      </div>

      <div className="flex-1 space-y-2.5 text-center sm:text-left">
        <div className="flex flex-wrap items-center justify-center gap-2 text-xs sm:justify-start">
          <span className={`inline-flex items-center gap-1.5 font-semibold ${toneStyles.text}`}>
            <VerdictIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{analysis.verdictLabel}</span>
          </span>
          <span className="text-zinc-600" aria-hidden="true">
            ·
          </span>
          <span className="text-zinc-400">
            {analysis.confidenceLevel} confidence
          </span>
          <span className="text-zinc-600" aria-hidden="true">
            ·
          </span>
          <span className="text-sky-400">
            {analysis.layers.ensembleAgreement}
          </span>
        </div>

        <p className="text-sm leading-relaxed text-zinc-200">
          {analysis.verdictSummary}
        </p>

        <div className="flex flex-col items-center gap-0.5 text-[11px] text-zinc-500 sm:flex-row sm:flex-wrap sm:justify-start sm:gap-2">
          <span className="font-mono">{analysis.modelUsed}</span>
          <span className="hidden sm:inline" aria-hidden="true">
            ·
          </span>
          <span className="font-mono">
            {new Date(analysis.analyzedAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
        </div>
      </div>
    </div>
  );
});
