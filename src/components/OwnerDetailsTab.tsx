import { memo } from 'react';
import { Calendar, ShieldCheck, User } from 'lucide-react';
import { motion } from 'motion/react';
import { OWNER_PROFILE } from '../utils/appMode';

export const OwnerDetailsTab = memo(function OwnerDetailsTab() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      data-testid="owner-details-view"
      className="mx-auto w-full max-w-2xl px-4 py-10 sm:px-6"
    >
      <div className="mb-6">
        <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#FF8A4C]">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Owner Mode</span>
        </p>
        <h2 className="mt-1 font-display text-2xl font-bold text-white">
          Owner Details
        </h2>
        <p className="mt-1 text-sm text-zinc-400">
          Creator profile for VisionAI.
        </p>
      </div>

      <section className="overflow-hidden rounded-2xl border border-white/[0.09] studio-glass shadow-2xl shadow-black/40">
        <div className="flex items-center gap-4 border-b border-white/[0.07] bg-white/[0.02] px-6 py-5">
          <div
            aria-hidden="true"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl suno-gradient-warm font-display text-2xl font-bold text-white shadow-lg shadow-[#FF2E93]/20"
          >
            V
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-xl font-bold tracking-tight text-white">
              {OWNER_PROFILE.name}
            </h3>
            <p className="text-xs font-medium text-sky-300">
              Creator &amp; Owner · VisionAI
            </p>
          </div>
        </div>

        <dl className="divide-y divide-white/[0.06] px-6">
          <div className="flex items-center justify-between gap-4 py-4">
            <dt className="inline-flex items-center gap-2 text-xs font-medium text-zinc-400">
              <User className="h-4 w-4 text-[#FF8A4C]" aria-hidden="true" />
              <span>Name</span>
            </dt>
            <dd
              data-testid="owner-name"
              className="font-display text-sm font-semibold text-white"
            >
              {OWNER_PROFILE.name}
            </dd>
          </div>

          <div className="flex items-center justify-between gap-4 py-4">
            <dt className="inline-flex items-center gap-2 text-xs font-medium text-zinc-400">
              <Calendar className="h-4 w-4 text-sky-400" aria-hidden="true" />
              <span>DOB</span>
            </dt>
            <dd
              data-testid="owner-dob"
              className="font-mono text-sm font-semibold text-white"
            >
              {OWNER_PROFILE.dob}
            </dd>
          </div>
        </dl>
      </section>
    </motion.div>
  );
});
