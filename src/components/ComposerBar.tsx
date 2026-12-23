import { memo, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ClipboardEvent, DragEvent, KeyboardEvent } from 'react';
import { ArrowUp, Camera, Columns2, FileText, ImagePlus, Layers, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { PreparedEvidence } from '../utils/mediaClient';
import { extractClipboardImageFiles } from '../utils/mediaClient';
import { formatBytes } from '../utils/forensics';

interface ComposerBarProps {
  stagedFiles: PreparedEvidence[];
  isBusy: boolean;
  isFollowUpMode: boolean;
  resetKey?: number;
  onFilesSelected: (files: File[]) => void;
  onRemoveStagedAt: (index: number) => void;
  onSubmit: (instructionsText: string) => void;
  onOpenCamera?: () => void;
}

/**
 * Sleek, compact unified composer featuring ONLY:
 * 1. "Add your image" (supports 1 file scan OR 2 images for side-by-side compare + drag-and-drop + clipboard paste)
 * 2. "Instructions" (self-contained state so keystrokes never re-render parent thread, heatmaps, or panels)
 */
export const ComposerBar = memo(function ComposerBar({
  stagedFiles,
  isBusy,
  isFollowUpMode,
  resetKey = 0,
  onFilesSelected,
  onRemoveStagedAt,
  onSubmit,
  onOpenCamera,
}: ComposerBarProps) {
  const [instructions, setInstructions] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Clear local draft when parent resets thread / opens history / loads text sample
  useEffect(() => {
    if (resetKey > 0) {
      setInstructions('');
    }
  }, [resetKey]);

  const canSubmit =
    !isBusy && (stagedFiles.length > 0 || instructions.trim().length > 0);
  const isCompareReady =
    stagedFiles.length === 2 &&
    stagedFiles.every((item) => item.telemetry.modality === 'image');

  // Auto-size single-line textarea smoothly up to 108px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 108)}px`;
  }, [instructions]);

  const triggerSubmit = () => {
    if (!canSubmit) return;
    const currentText = instructions;
    setInstructions('');
    onSubmit(currentText);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) onFilesSelected(files);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) onFilesSelected(files);
    e.target.value = '';
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedImages = extractClipboardImageFiles(e.clipboardData?.items);
    if (pastedImages.length > 0) {
      e.preventDefault();
      onFilesSelected(pastedImages);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      triggerSubmit();
    }
  };

  const showAddSecondImage =
    stagedFiles.length === 1 && stagedFiles[0].telemetry.modality === 'image';

  return (
    <motion.div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      animate={{ scale: isDragging ? 1.01 : 1 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      className={`w-full rounded-2xl border studio-glass-chrome px-3 py-2 transition-colors duration-150 shadow-2xl shadow-black/55 ${
        isDragging
          ? 'border-[#FF2E93]/80 bg-[#FF2E93]/10'
          : 'border-white/[0.11] focus-within:border-[#FF6B2B]/65'
      }`}
    >
      <input
        ref={fileInputRef}
        id="composer-media-input"
        type="file"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        accept=".jpg,.jpeg,.png,.webp,.mp4,.webm,.mp3,.wav,.txt,.pdf,image/jpeg,image/png,image/webp,video/mp4,video/webm,audio/mpeg,audio/wav,text/plain,application/pdf"
        onChange={handleFileChange}
        className="sr-only"
      />

      <AnimatePresence initial={false}>
        {stagedFiles.length > 0 && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="mb-2 space-y-1.5 overflow-hidden"
          >
            {isCompareReady && (
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#FF8A4C]">
                <Columns2 className="h-3 w-3" aria-hidden="true" />
                <span>Side-by-Side Image Compare Ready</span>
              </div>
            )}
            {stagedFiles.length >= 3 && (
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-300">
                <Layers className="h-3 w-3" aria-hidden="true" />
                <span>Batch Scan Ready — {stagedFiles.length} files</span>
              </div>
            )}
            <div
              className={`grid gap-1.5 ${
                stagedFiles.length > 1 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {stagedFiles.map((stagedEvidence, idx) => (
                <motion.div
                  key={`${stagedEvidence.telemetry.fileName}-${idx}`}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.15 }}
                  className="flex items-center justify-between gap-2.5 rounded-xl border border-white/[0.08] bg-[#0B0B10]/90 px-2.5 py-1.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {stagedEvidence.telemetry.modality === 'image' &&
                    stagedEvidence.previewUrl ? (
                      <img
                        src={stagedEvidence.previewUrl}
                        alt={`Staged preview ${stagedEvidence.telemetry.fileName}`}
                        referrerPolicy="no-referrer"
                        decoding="async"
                        className="h-9 w-9 rounded-lg object-cover border border-white/[0.08] shrink-0"
                      />
                    ) : (
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] bg-[#16161F] shrink-0">
                        <FileText className="h-4 w-4 text-[#FF8A4C]" aria-hidden="true" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-white">
                        {stagedFiles.length === 2
                          ? `${idx === 0 ? 'A' : 'B'}: ${stagedEvidence.telemetry.fileName}`
                          : stagedEvidence.telemetry.fileName}
                      </div>
                      <div className="font-mono text-[10px] text-zinc-400">
                        {stagedEvidence.telemetry.modality.toUpperCase()} ·{' '}
                        {formatBytes(stagedEvidence.telemetry.fileSizeBytes)}
                        {stagedEvidence.telemetry.dimensions
                          ? ` · ${stagedEvidence.telemetry.dimensions.width}×${stagedEvidence.telemetry.dimensions.height}`
                          : ''}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onRemoveStagedAt(idx)}
                    aria-label={`Remove ${stagedEvidence.telemetry.fileName}`}
                    className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer shrink-0"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </motion.div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <label htmlFor="forensic-instructions-input" className="sr-only">
        Instructions
      </label>
      <textarea
        ref={textareaRef}
        id="forensic-instructions-input"
        rows={1}
        value={instructions}
        onChange={(e) => setInstructions(e.target.value)}
        onPaste={handlePaste}
        onKeyDown={handleKeyDown}
        placeholder={
          isCompareReady
            ? 'Instructions — compare lighting or edits...'
            : isFollowUpMode && stagedFiles.length === 0
            ? 'Instructions — follow up or paste media...'
            : 'Instructions — ask VisionAI or paste media'
        }
        className="w-full min-h-[28px] max-h-28 resize-none bg-transparent px-1 py-0.5 text-[13.5px] leading-snug text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
      />

      <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-1.5">
        <div className="flex items-center gap-1.5">
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-2.5 py-1 text-[11.5px] font-medium text-zinc-200 hover:border-[#FF6B2B]/55 hover:bg-white/[0.06] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ImagePlus className="h-3.5 w-3.5 text-[#FF8A4C] shrink-0" aria-hidden="true" />
            <span>{showAddSecondImage ? 'Add 2nd image to compare' : 'Add your image'}</span>
          </motion.button>

          {onOpenCamera && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={onOpenCamera}
              aria-label="Capture photo with camera"
              title="Live camera capture"
              data-testid="open-camera-btn"
              className="inline-flex items-center gap-1 rounded-lg border border-white/[0.09] bg-white/[0.03] px-2 py-1 text-[11.5px] font-medium text-zinc-300 hover:border-sky-400/55 hover:bg-white/[0.06] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Camera className="h-3.5 w-3.5 text-sky-300 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Camera</span>
            </motion.button>
          )}
        </div>

        <motion.button
          type="button"
          disabled={!canSubmit}
          whileHover={canSubmit ? { scale: 1.06 } : undefined}
          whileTap={canSubmit ? { scale: 0.94 } : undefined}
          transition={{ duration: 0.14 }}
          onClick={triggerSubmit}
          aria-label="Run forensic analysis"
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg suno-gradient-warm text-white hover:opacity-95 disabled:bg-zinc-800/90 disabled:bg-none disabled:text-zinc-600 transition-opacity shrink-0 cursor-pointer disabled:cursor-not-allowed"
        >
          <ArrowUp className="h-3.5 w-3.5 stroke-[2.5]" aria-hidden="true" />
        </motion.button>
      </div>
    </motion.div>
  );
});
