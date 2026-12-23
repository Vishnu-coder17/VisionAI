import { memo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FileText,
  Flame,
  Loader2,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { motion } from 'motion/react';
import type { SampleEvidenceItem } from '../types/forensics';
import { SAMPLE_EVIDENCE_ITEMS } from '../utils/sampleEvidence';
import { playGameResultChime } from '../utils/soundFx';

interface SampleLabTabProps {
  loadingSampleId?: string | null;
  onSelectSample: (sample: SampleEvidenceItem) => void;
}

interface GameRound {
  id: string;
  title: string;
  prompt: string;
  left: SampleEvidenceItem;
  right: SampleEvidenceItem;
  aiSide: 'left' | 'right';
  explanation: string;
}

const STREAK_KEY = 'visionai_spot_fake_streak_v1';

function buildGameRounds(): GameRound[] {
  const owl = SAMPLE_EVIDENCE_ITEMS.find((i) => i.id === 'sample-synthetic-art');
  const desk = SAMPLE_EVIDENCE_ITEMS.find((i) => i.id === 'sample-classroom-scene');
  const aiEssay = SAMPLE_EVIDENCE_ITEMS.find((i) => i.id === 'sample-ai-essay');
  const humanNotes = SAMPLE_EVIDENCE_ITEMS.find((i) => i.id === 'sample-human-notes');

  const rounds: GameRound[] = [];
  if (owl && desk) {
    rounds.push({
      id: 'round-image-1',
      title: 'Visual Round · Spot the AI Render',
      prompt: 'Which image is AI-generated?',
      left: owl,
      right: desk,
      aiSide: 'left',
      explanation:
        'The clockwork owl artwork shows surreal synthetic symmetry and stylized painterly texture, while the desk scene reflects natural classroom geometry and handwriting flaws.',
    });
  }
  if (aiEssay && humanNotes) {
    rounds.push({
      id: 'round-text-1',
      title: 'Writing Round · Spot the LLM Text',
      prompt: 'Which passage was written by AI?',
      left: humanNotes,
      right: aiEssay,
      aiSide: 'right',
      explanation:
        'The renewable energy essay relies on uniform sentence rhythm and transitions ("Furthermore", "Moreover", "Consequently"), whereas the lab notes show varied burstiness and messy real-world observations.',
    });
  }
  return rounds;
}

export const SampleLabTab = memo(function SampleLabTab({
  loadingSampleId,
  onSelectSample,
}: SampleLabTabProps) {
  const rounds = buildGameRounds();
  const [roundIdx, setRoundIdx] = useState(0);
  const [picked, setPicked] = useState<'left' | 'right' | null>(null);
  const [streak, setStreak] = useState<number>(() => {
    try {
      return Number(localStorage.getItem(STREAK_KEY) || '0') || 0;
    } catch {
      return 0;
    }
  });

  const activeRound = rounds[roundIdx % Math.max(1, rounds.length)];

  const handleGuess = (side: 'left' | 'right') => {
    if (!activeRound || picked) return;
    setPicked(side);
    const isCorrect = side === activeRound.aiSide;
    playGameResultChime(isCorrect);
    const nextStreak = isCorrect ? streak + 1 : 0;
    setStreak(nextStreak);
    try {
      localStorage.setItem(STREAK_KEY, String(nextStreak));
    } catch {
      // ignore storage errors
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 space-y-10"
    >
      {/* Interactive Spot the Fake Challenge */}
      {activeRound && (
        <section
          aria-labelledby="spot-fake-heading"
          data-testid="spot-the-fake-game"
          className="rounded-2xl border border-white/[0.09] studio-glass p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#FF8A4C]">
                {activeRound.title}
              </p>
              <h2 id="spot-fake-heading" className="mt-0.5 font-display text-xl font-bold text-white">
                Spot the Fake — {activeRound.prompt}
              </h2>
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-1 font-mono text-xs font-semibold text-amber-300">
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Streak: {streak}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(['left', 'right'] as const).map((side) => {
              const item = activeRound[side];
              const isAi = activeRound.aiSide === side;
              const isPicked = picked === side;
              const borderClass = picked
                ? isAi
                  ? 'border-[#FF2E93]/75 bg-[#FF2E93]/10'
                  : 'border-emerald-400/60 bg-emerald-500/10'
                : 'border-white/[0.09] hover:border-[#FF6B2B]/60';

              return (
                <button
                  key={side}
                  type="button"
                  disabled={Boolean(picked)}
                  data-testid={`spot-fake-${side}`}
                  onClick={() => handleGuess(side)}
                  className={`group overflow-hidden rounded-xl border text-left transition-colors cursor-pointer disabled:cursor-default ${borderClass}`}
                >
                  {item.assetUrl ? (
                    <div className="h-44 w-full overflow-hidden bg-black">
                      <img
                        src={item.assetUrl}
                        alt={item.label}
                        className="h-full w-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                      />
                    </div>
                  ) : (
                    <div className="h-44 w-full bg-[#0B0B10]/90 p-4 overflow-hidden">
                      <FileText className="h-4 w-4 text-sky-400 mb-2" aria-hidden="true" />
                      <p className="text-xs leading-relaxed text-zinc-200 line-clamp-6">
                        {item.textContent}
                      </p>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                    <span className="font-semibold text-white">
                      {picked ? item.label : `Option ${side === 'left' ? 'A' : 'B'}`}
                    </span>
                    {picked && (
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          isAi ? 'text-[#FF7AB8]' : 'text-emerald-300'
                        }`}
                      >
                        {isAi ? 'AI-GENERATED' : 'AUTHENTIC'}
                        {isPicked ? ' · YOUR PICK' : ''}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {picked && (
            <div className="mt-4 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0B0B12]/90 px-4 py-3 text-xs">
              <div className="flex items-start gap-2.5 max-w-2xl">
                {picked === activeRound.aiSide ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <XCircle className="h-4 w-4 text-[#FF479E] shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <div>
                  <span className="font-semibold text-white">
                    {picked === activeRound.aiSide
                      ? 'Sharp eye! You caught the synthetic sample.'
                      : 'Tricky one! Look closely at the forensic clue:'}
                  </span>{' '}
                  <span className="text-zinc-300">{activeRound.explanation}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPicked(null);
                  setRoundIdx((i) => (i + 1) % rounds.length);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg suno-gradient-warm px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 cursor-pointer shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Next Round</span>
              </button>
            </div>
          )}
        </section>
      )}

      {/* Existing Benchmark Samples Grid */}
      <section>
        <div className="mb-5">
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
      </section>
    </motion.div>
  );
});
