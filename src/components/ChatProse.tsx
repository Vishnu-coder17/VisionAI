import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { computeTypewriterStep } from '../utils/forensics';

function TypingCaret() {
  return (
    <span
      aria-hidden="true"
      data-testid="typing-caret"
      className="ml-0.5 inline-block h-[1.05em] w-[2px] translate-y-[2px] rounded-full bg-gradient-to-b from-[#FF6B2B] via-[#FF2E93] to-[#38BDF8] animate-pulse"
    />
  );
}

function renderInlineFormatting(text: string): ReactNode[] {
  // Match **bold**, *italic*, and `code` cleanly without unsafe HTML injection
  const tokens = text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      return (
        <em key={idx} className="italic text-zinc-100">
          {token.slice(1, -1)}
        </em>
      );
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-white/[0.09] px-1.5 py-0.5 font-mono text-[12px] text-sky-300"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{token}</span>;
  });
}

interface ParsedSegment {
  type: 'heading' | 'paragraph' | 'ul' | 'ol' | 'blockquote' | 'codeblock' | 'hr';
  lines: string[];
  level?: number;
  lang?: string;
}

function parseMarkdownSegments(markdown: string): ParsedSegment[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const segments: ParsedSegment[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Horizontal rule (---, ***, ___)
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      segments.push({ type: 'hr', lines: [] });
      i++;
      continue;
    }

    // Fenced code block ```...```
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      segments.push({ type: 'codeblock', lines: codeLines, lang });
      continue;
    }

    // Headings (#, ##, ###, ####)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      segments.push({
        type: 'heading',
        level: headingMatch[1].length,
        lines: [headingMatch[2].trim()],
      });
      i++;
      continue;
    }

    // Blockquotes (> ...)
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      segments.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // Unordered list (- , * , • )
    if (/^[-*•]\s+/.test(trimmed)) {
      const listLines: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        listLines.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i++;
      }
      segments.push({ type: 'ul', lines: listLines });
      continue;
    }

    // Ordered list (1. , 2. )
    if (/^\d+\.\s+/.test(trimmed)) {
      const listLines: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        listLines.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      segments.push({ type: 'ol', lines: listLines });
      continue;
    }

    // Regular paragraph until blank line or structural block starts
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(cur) ||
        cur.startsWith('```') ||
        /^#{1,4}\s+/.test(cur) ||
        cur.startsWith('>') ||
        /^[-*•]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur)
      ) {
        break;
      }
      paraLines.push(lines[i]);
      i++;
    }
    if (paraLines.length > 0) {
      segments.push({ type: 'paragraph', lines: paraLines });
    }
  }

  return segments;
}

export const ChatProse = memo(function ChatProse({
  text,
  isStreaming = false,
}: {
  text: string;
  isStreaming?: boolean;
}) {
  const [revealedLength, setRevealedLength] = useState(() =>
    isStreaming ? 0 : text.length
  );
  const revealedRef = useRef(revealedLength);
  revealedRef.current = revealedLength;

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      setRevealedLength(text.length);
      return;
    }

    if (revealedRef.current > text.length) {
      setRevealedLength(isStreaming ? 0 : text.length);
      return;
    }

    if (!isStreaming && revealedRef.current >= text.length) {
      return;
    }

    if (revealedRef.current >= text.length) {
      return;
    }

    let rafId = 0;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dt = now - lastTime;
      lastTime = now;
      const next = computeTypewriterStep(revealedRef.current, text.length, dt);
      revealedRef.current = next;
      setRevealedLength(next);
      if (next < text.length) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [text, isStreaming]);

  const showCaret = isStreaming || revealedLength < text.length;
  const visibleText = showCaret ? text.slice(0, revealedLength) : text;
  const segments = useMemo(() => parseMarkdownSegments(visibleText), [visibleText]);

  return (
    <div className="space-y-3 text-[15px] leading-[1.68] text-zinc-200 max-w-[68ch]">
      {segments.length === 0 && showCaret && (
        <p>
          <TypingCaret />
        </p>
      )}

      {segments.map((seg, idx) => {
        const isLastSegment = idx === segments.length - 1;
        const caret = isLastSegment && showCaret ? <TypingCaret /> : null;

        if (seg.type === 'hr') {
          return <hr key={idx} className="my-2 border-white/[0.08]" />;
        }
        if (seg.type === 'heading') {
          const sizeClass =
            seg.level === 1
              ? 'text-lg'
              : seg.level === 2
              ? 'text-base'
              : 'text-[15px] text-[#FF9B6A]';
          return (
            <h3
              key={idx}
              className={`font-display font-semibold tracking-tight text-white pt-1 ${sizeClass}`}
            >
              {renderInlineFormatting(seg.lines[0])}
              {caret}
            </h3>
          );
        }

        if (seg.type === 'blockquote') {
          return (
            <blockquote
              key={idx}
              className="border-l-2 border-[#FF6B2B]/70 bg-white/[0.025] rounded-r-lg px-3.5 py-2 text-sm text-zinc-300"
            >
              {seg.lines.map((line, lIdx) => (
                <p key={lIdx}>
                  {renderInlineFormatting(line)}
                  {lIdx === seg.lines.length - 1 ? caret : null}
                </p>
              ))}
            </blockquote>
          );
        }

        if (seg.type === 'codeblock') {
          return (
            <pre
              key={idx}
              className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#0B0B11] px-3.5 py-2.5 font-mono text-xs leading-relaxed text-sky-200"
            >
              <code>
                {seg.lines.join('\n')}
                {caret}
              </code>
            </pre>
          );
        }

        if (seg.type === 'ul') {
          return (
            <ul key={idx} className="space-y-1.5 pl-5 list-disc marker:text-[#FF8A4C]">
              {seg.lines.map((line, lIdx) => (
                <li key={lIdx}>
                  {renderInlineFormatting(line)}
                  {lIdx === seg.lines.length - 1 ? caret : null}
                </li>
              ))}
            </ul>
          );
        }

        if (seg.type === 'ol') {
          return (
            <ol
              key={idx}
              className="space-y-1.5 pl-5 list-decimal marker:text-sky-400 marker:font-semibold"
            >
              {seg.lines.map((line, lIdx) => (
                <li key={lIdx}>
                  {renderInlineFormatting(line)}
                  {lIdx === seg.lines.length - 1 ? caret : null}
                </li>
              ))}
            </ol>
          );
        }

        return (
          <p key={idx} className="whitespace-pre-wrap">
            {renderInlineFormatting(seg.lines.join('\n'))}
            {caret}
          </p>
        );
      })}
    </div>
  );
});
