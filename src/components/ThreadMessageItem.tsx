import { memo, useCallback } from 'react';
import {
  AlertCircle,
  Aperture,
  Check,
  Copy,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { motion } from 'motion/react';
import type { ConversationTurn, ForensicReport } from '../types/forensics';
import { formatBytes } from '../utils/forensics';
import { ChatProse } from './ChatProse';
import { ComparisonBreakdown } from './ComparisonBreakdown';
import { ForensicBreakdown } from './ForensicBreakdown';

interface ThreadMessageItemProps {
  turn: ConversationTurn;
  isCopied: boolean;
  canUpgradeDeepfake: boolean;
  canRetry: boolean;
  onCopyTurn: (turnId: string, text: string) => void;
  onPrintReport: (report: ForensicReport, previewUrl?: string) => void;
  onFollowUpChip: (question: string, sourceReport?: ForensicReport) => void;
  onUpgradeToDeepfakeScan: () => void;
  onRetryErrorTurn: () => void;
  onReportFeedback?: (
    reportId: string,
    feedback: 'accurate' | 'actually_real' | 'actually_ai'
  ) => void;
}

export const ThreadMessageItem = memo(function ThreadMessageItem({
  turn,
  isCopied,
  canUpgradeDeepfake,
  canRetry,
  onCopyTurn,
  onPrintReport,
  onFollowUpChip,
  onUpgradeToDeepfakeScan,
  onRetryErrorTurn,
  onReportFeedback,
}: ThreadMessageItemProps) {
  const handleSelectFollowUp = useCallback(
    (question: string) => onFollowUpChip(question, turn.report),
    [onFollowUpChip, turn.report]
  );

  if (turn.role === 'user') {
    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.12 }}
        className="turn-contain flex justify-end"
      >
        <div className="max-w-[85%] sm:max-w-lg space-y-2">
          {turn.comparePreviews && turn.comparePreviews.length === 2 && (
            <div className="grid grid-cols-2 gap-2">
              {turn.comparePreviews.map((img, i) => (
                <div key={i} className="space-y-1 text-right">
                  {img.previewUrl && (
                    <img
                      src={img.previewUrl}
                      alt={img.fileName}
                      referrerPolicy="no-referrer"
                      decoding="async"
                      className="h-32 w-full rounded-xl object-cover bg-black/50"
                    />
                  )}
                  <div className="truncate font-mono text-[10px] text-zinc-500">
                    {i === 0 ? 'A' : 'B'}: {img.fileName}
                  </div>
                </div>
              ))}
            </div>
          )}

          {turn.evidencePreview && (
            <div className="space-y-1.5">
              {turn.evidencePreview.modality === 'image' &&
                turn.evidencePreview.previewUrl && (
                  <img
                    src={turn.evidencePreview.previewUrl}
                    alt={turn.evidencePreview.fileName}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    className="ml-auto max-h-60 rounded-2xl object-contain bg-black/50"
                  />
                )}
              {turn.evidencePreview.modality === 'video' &&
                turn.evidencePreview.previewUrl && (
                  <video
                    src={turn.evidencePreview.previewUrl}
                    controls
                    className="max-h-60 w-full rounded-2xl bg-black"
                  />
                )}
              {turn.evidencePreview.modality === 'audio' &&
                turn.evidencePreview.previewUrl && (
                  <audio
                    src={turn.evidencePreview.previewUrl}
                    controls
                    className="w-full"
                  />
                )}
              {turn.evidencePreview.modality === 'text' &&
                turn.evidencePreview.textSnippet && (
                  <p className="max-h-36 overflow-y-auto rounded-2xl bg-white/[0.06] px-4 py-3 text-xs leading-relaxed text-zinc-200 whitespace-pre-wrap">
                    {turn.evidencePreview.textSnippet}
                  </p>
                )}
              <div className="text-right font-mono text-[11px] text-zinc-500">
                {turn.evidencePreview.fileName} ·{' '}
                {formatBytes(turn.evidencePreview.fileSizeBytes)}
              </div>
            </div>
          )}

          {turn.instructions && (
            <div className="inline-block rounded-2xl bg-white/[0.08] px-4 py-2.5 text-[15px] leading-relaxed text-zinc-100 whitespace-pre-wrap">
              {turn.instructions}
            </div>
          )}
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="turn-contain flex items-start gap-3.5"
    >
      <div
        aria-hidden="true"
        className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg suno-gradient text-white"
      >
        <Aperture className="h-4 w-4" />
      </div>

      <div className="min-w-0 flex-1 space-y-2">
        {turn.report && (
          <ForensicBreakdown
            report={turn.report}
            visuals={turn.reportVisuals}
            onPrintReport={onPrintReport}
            onSelectFollowUp={handleSelectFollowUp}
            onReportFeedback={onReportFeedback}
          />
        )}

        {turn.comparison && (
          <ComparisonBreakdown
            comparison={turn.comparison}
            previews={turn.comparePreviews}
          />
        )}

        {turn.isStreaming && !turn.chatText && (
          <div
            data-testid="typing-indicator"
            className="flex items-center gap-2.5 py-1.5 text-xs text-zinc-400"
          >
            <div className="flex items-center gap-1" aria-hidden="true">
              <motion.span
                animate={{ y: [0, -4, 0], opacity: [0.55, 1, 0.55] }}
                transition={{
                  repeat: Infinity,
                  duration: 0.72,
                  delay: 0,
                  ease: 'easeInOut',
                }}
                className="h-1.5 w-1.5 rounded-full bg-[#FF6B2B]"
              />
              <motion.span
                animate={{ y: [0, -4, 0], opacity: [0.55, 1, 0.55] }}
                transition={{
                  repeat: Infinity,
                  duration: 0.72,
                  delay: 0.14,
                  ease: 'easeInOut',
                }}
                className="h-1.5 w-1.5 rounded-full bg-[#FF2E93]"
              />
              <motion.span
                animate={{ y: [0, -4, 0], opacity: [0.55, 1, 0.55] }}
                transition={{
                  repeat: Infinity,
                  duration: 0.72,
                  delay: 0.28,
                  ease: 'easeInOut',
                }}
                className="h-1.5 w-1.5 rounded-full bg-sky-400"
              />
            </div>
            <span>VisionAI is typing...</span>
          </div>
        )}

        {turn.chatText && (
          <div className="group space-y-2">
            <ChatProse
              text={turn.chatText}
              isStreaming={Boolean(turn.isStreaming)}
            />
            {!turn.isStreaming && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onCopyTurn(turn.id, turn.chatText || '')}
                  aria-label="Copy response"
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 transition-colors cursor-pointer"
                >
                  {isCopied ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>

                {canUpgradeDeepfake && (
                  <button
                    type="button"
                    onClick={onUpgradeToDeepfakeScan}
                    data-testid="upgrade-deepfake-scan-btn"
                    className="inline-flex items-center gap-1 rounded-lg border border-[#FF6B2B]/40 bg-[#FF6B2B]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#FF8A4C] hover:bg-[#FF6B2B]/20 transition-colors cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    <span>Check if AI-generated</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {turn.error && (
          <div
            role="alert"
            className="flex flex-wrap items-start justify-between gap-3 rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <AlertCircle
                className="h-4 w-4 text-rose-400 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold text-rose-100">
                  Unable to Complete Request
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-rose-200/90">
                  {turn.error}
                </p>
              </div>
            </div>
            {canRetry && (
              <button
                type="button"
                onClick={onRetryErrorTurn}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-100 hover:bg-rose-500/30 transition-colors cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
});
