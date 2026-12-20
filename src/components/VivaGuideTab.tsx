import { memo, useState } from 'react';
import { BookOpen, Layers, MessageSquareQuote } from 'lucide-react';
import { motion } from 'motion/react';
import { getBrandMeta } from '../utils/appMode';

interface VivaGuideTabProps {
  isSchoolMode?: boolean;
}

export const VivaGuideTab = memo(function VivaGuideTab({
  isSchoolMode = false,
}: VivaGuideTabProps) {
  const brand = getBrandMeta(isSchoolMode);
  const [section, setSection] = useState<'pipeline' | 'signals' | 'viva'>('pipeline');

  const tabs = [
    { id: 'pipeline' as const, label: '3-Layer Pipeline', Icon: Layers },
    { id: 'signals' as const, label: 'Modality Signals', Icon: BookOpen },
    { id: 'viva' as const, label: brand.guideQaTabLabel, Icon: MessageSquareQuote },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6"
    >
      <div className="mb-6">
        <p className="text-xs font-medium text-[#FF8A4C]">
          {brand.guideEyebrow}
        </p>
        <h2 className="mt-1 font-display text-2xl font-bold text-white">
          {brand.guideTitle}
        </h2>
        <p className="mt-1 text-sm text-zinc-400">
          {brand.guideSubtitle}
        </p>
      </div>

      <div
        role="tablist"
        aria-label={brand.guideAriaLabel}
        className="mb-6 inline-flex flex-wrap gap-1 rounded-xl border border-white/[0.08] studio-glass p-1"
      >
        {tabs.map(({ id, label, Icon }) => {
          const selected = section === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setSection(id)}
              className={`relative inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                selected ? 'text-white' : 'text-zinc-300 hover:text-white'
              }`}
            >
              {selected && (
                <motion.span
                  layoutId="viva-section-tab"
                  transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                  className="absolute inset-0 rounded-lg suno-gradient-warm"
                  aria-hidden="true"
                />
              )}
              <Icon className="relative z-10 h-3.5 w-3.5" aria-hidden="true" />
              <span className="relative z-10">{label}</span>
            </button>
          );
        })}
      </div>

      {section === 'pipeline' && (
          <motion.div
            key="pipeline"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-3"
          >
            <div className="rounded-2xl border border-white/[0.08] studio-glass p-4">
              <div className="text-xs font-semibold text-[#FF8A4C]">
                Layer 1 · Local Pixel, FFT, Noiseprint &amp; ONNX ViT
              </div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                In the browser, Canvas DSP computes 2D FFT spatial spectra, high-pass
                Noiseprint residuals, JPEG 8×8 compression ceilings, and EXIF/DQT tags,
                paired with an in-browser quantized Vision Transformer ONNX classifier.
              </p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] studio-glass p-4">
              <div className="text-xs font-semibold text-[#FF479E]">
                Layer 2 · High-Resolution Multimodal Examiner
              </div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                Inspects the original upload alongside 1:1 native-resolution smart crops,
                Noiseprint maps, FFT spectra, and video burst motion residuals to examine
                lighting geometry, skin micro-texture, and structural flaws.
              </p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] studio-glass p-4">
              <div className="text-xs font-semibold text-sky-400">
                Layer 3 · Skeptical Defense Audit &amp; Fusion
              </div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                Runs an independent defense cross-check on borderline or split scores to
                avoid false positives on compressed camera photos before calibrating the
                final probabilistic confidence band.
              </p>
            </div>
          </motion.div>
        )}

        {section === 'signals' && (
          <motion.div
            key="signals"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2"
          >
            <div className="rounded-2xl border border-white/[0.08] studio-glass p-4">
              <h3 className="font-display text-sm font-semibold text-[#FF8A4C]">
                Images (.jpg, .png, .webp)
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                2D FFT upsampling spikes, Noiseprint chromatic grain, ELA heatmaps, 1:1
                native crops, JPEG DQT quantization tables, and optical EXIF consistency.
              </p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] studio-glass p-4">
              <h3 className="font-display text-sm font-semibold text-[#FF479E]">
                Video (.mp4, .webm)
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                Burst-frame motion residual diff maps, temporal edge jitter index, rPPG
                skin-pulse chrominance estimation, and lip-sync cues.
              </p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] studio-glass p-4">
              <h3 className="font-display text-sm font-semibold text-sky-400">
                Audio (.mp3, .wav)
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                Robotic prosody, missing micro-breaths, high-frequency spectral cutoff, and
                unnaturally flat room tone.
              </p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] studio-glass p-4">
              <h3 className="font-display text-sm font-semibold text-emerald-400">
                Text &amp; PDFs (.txt, .pdf)
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                Sentence burstiness, lexical diversity, perplexity, and repetitive LLM
                transitional scaffolding.
              </p>
            </div>
          </motion.div>
        )}

        {section === 'viva' && (
          <motion.div
            key="viva"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-3"
          >
            <div className="rounded-2xl border border-white/[0.08] studio-glass p-4">
              <h3 className="text-xs font-semibold text-[#FF8A4C]">
                Q1: Why combine local DSP, ONNX ViT, and multimodal defense layers?
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                Frequency spectra, Noiseprint residuals, and an in-browser ViT capture
                microscopic pixel signals invisible after downscaling, while multimodal
                reasoning + adversarial defense catch semantic physics flaws without
                penalizing normal smartphone compression.
              </p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] studio-glass p-4">
              <h3 className="text-xs font-semibold text-sky-400">
                Q2: Why is AI detection probabilistic instead of 100% certain?
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                Heavy social-media recompression strips fine noise, and generators evolve
                rapidly. Responsible forensics reports evidence fidelity grades, calibrated
                confidence bands, and verification steps.
              </p>
            </div>
          </motion.div>
        )}
    </motion.div>
  );
});
