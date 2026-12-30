import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Aperture,
  Globe,
  Lock,
  Menu,
  MessageSquarePlus,
  PanelLeftOpen,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { BatchResultsPanel } from './components/BatchResultsPanel';
import { CameraCaptureModal } from './components/CameraCaptureModal';
import { ComposerBar } from './components/ComposerBar';
import { CursorDotGrid } from './components/CursorDotGrid';
import { HistoryTab } from './components/HistoryTab';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PrintReportView } from './components/PrintReportView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SampleLabTab } from './components/SampleLabTab';
import { ScanningIndicator } from './components/ScanningIndicator';
import { SidebarNav } from './components/SidebarNav';
import { ThreadMessageItem } from './components/ThreadMessageItem';
import { VivaGuideTab } from './components/VivaGuideTab';
import type {
  ConversationTurn,
  ForensicAnalysisResult,
  ForensicReport,
  ImageComparisonResult,
  SampleEvidenceItem,
  WorkspaceTab,
} from './types/forensics';
import {
  classifyMediaSubmissionIntent,
  classifyTextSubmissionIntent,
  deriveSafeToShareVerdict,
  deriveVerdictBand,
  extractMediaUrlCandidate,
  formatBytes,
  normalizeResponseLanguage,
  PROBABILISTIC_DISCLAIMER,
  SUPPORTED_LANGUAGES,
} from './utils/forensics';
import type { SupportedLanguageCode } from './utils/forensics';
import { getBrandMeta, isSchoolModeFromSearch } from './utils/appMode';
import { isNearScrollBottom } from './utils/performanceHelpers';
import { SAMPLE_EVIDENCE_ITEMS } from './utils/sampleEvidence';
import {
  isSoundEnabled,
  playScanCompleteChime,
  setSoundEnabled,
} from './utils/soundFx';
import {
  ensureForensicSignals,
  extractClipboardImageFiles,
  prepareAssetUrlEvidence,
  prepareFileEvidence,
  prepareRemoteUrlEvidence,
  prepareTextEvidence,
} from './utils/mediaClient';
import type { PreparedEvidence } from './utils/mediaClient';

const HISTORY_STORAGE_KEY = 'visionai_session_history_v1';
const LANGUAGE_STORAGE_KEY = 'visionai_lang_v1';
const SHARE_CACHE_NAME = 'visionai-share-inbox-v1';
const LEGACY_HISTORY_KEYS = [
  'vera_session_history_v1',
  'veritaslens_session_history_v2',
];

function buildLocalSummary(evidence: PreparedEvidence): string {
  const { telemetry } = evidence;
  const parts = [
    `File: ${telemetry.fileName}`,
    `MIME: ${telemetry.mimeType}`,
    `Size: ${formatBytes(telemetry.fileSizeBytes)}`,
  ];
  if (telemetry.dimensions) {
    parts.push(
      `Dimensions: ${telemetry.dimensions.width}x${telemetry.dimensions.height}`
    );
  }
  if (telemetry.pixelMetrics) {
    const p = telemetry.pixelMetrics;
    parts.push(
      `PixelSignals(LaplacianVar=${p.laplacianVariance}, SmoothnessRatio=${p.smoothnessRatio}, RGBCorr=${p.rgbChannelCorrelation}, PatchVarSpread=${p.patchVarianceSpread}, LocalSignal=${p.localSyntheticSignal}%)`
    );
  }
  if (telemetry.frequencyMetrics) {
    const f = telemetry.frequencyMetrics;
    parts.push(
      `2D_FFT(RollOff=${f.highFreqRollOffRatio}, PeriodicSpikes=${f.periodicPeakScore}, Slope=${f.radialSlope}, FFTSignal=${f.fftSyntheticSignal}%)`
    );
  }
  if (telemetry.noiseprintMetrics) {
    const n = telemetry.noiseprintMetrics;
    parts.push(
      `Noiseprint(Uniformity=${n.noiseUniformity}, ChromaSpread=${n.chromaticNoiseSpread}, NoiseSignal=${n.noiseSyntheticSignal}%)`
    );
  }
  if (telemetry.compressionCeiling) {
    const c = telemetry.compressionCeiling;
    parts.push(
      `EvidenceGrade(${c.evidenceGrade}, Quality=${c.effectiveQualityScore}/100, Blockiness=${c.blockinessRatio})`
    );
  }
  if (telemetry.localNeural) {
    const ln = telemetry.localNeural;
    parts.push(
      `LocalONNX_ViT(${ln.aiScore}% AI, label=${ln.predictedLabel}, model=${ln.modelId})`
    );
  }
  if (telemetry.elaMetrics) {
    const e = telemetry.elaMetrics;
    parts.push(
      `ELA(MeanErr=${e.meanError}, MaxErr=${e.maxError}, AnomalyArea=${(e.highAnomalyRatio * 100).toFixed(1)}%)`
    );
  }
  if (telemetry.metadata) {
    parts.push(`Metadata(${telemetry.metadata.highlights.join(' ; ')})`);
  }
  if (typeof telemetry.durationSeconds === 'number') {
    parts.push(`Duration: ${telemetry.durationSeconds.toFixed(1)}s`);
  }
  if (telemetry.audioMetrics) {
    parts.push(
      `AudioSpectrum(Rate=${telemetry.audioMetrics.sampleRate}Hz, Cutoff=~${telemetry.audioMetrics.estimatedCutoffHz}Hz, Flatness=${telemetry.audioMetrics.spectralFlatness})`
    );
  }
  if (telemetry.videoKeyframeCount) {
    parts.push(`ExtractedKeyframes=${telemetry.videoKeyframeCount}`);
  }
  if (telemetry.videoMetrics) {
    const v = telemetry.videoMetrics;
    parts.push(
      `TemporalVideo(BurstFrames=${v.burstFrameCount}, MeanDelta=${v.meanTemporalDiff}, Jitter=${v.temporalJitterIndex}, rPPG_Pulse=${v.rppgPulseStrength}, BPM=${v.rppgDominantBpm}, ${v.audioSyncCorrelationHint})`
    );
  }
  if (telemetry.textHeuristics) {
    const h = telemetry.textHeuristics;
    parts.push(
      `Words=${h.wordCount}, Sentences=${h.sentenceCount}, AvgLen=${h.avgSentenceLength}, BurstinessStdDev=${h.sentenceLengthStdDev}, LexicalDiversity=${h.lexicalDiversity}`
    );
  }
  return parts.join(' | ');
}

function getLocalSignalScore(evidence: PreparedEvidence): number | null {
  const t = evidence.telemetry;
  if (t.pixelMetrics) {
    const scores = [t.pixelMetrics.localSyntheticSignal];
    if (t.frequencyMetrics) scores.push(t.frequencyMetrics.fftSyntheticSignal);
    if (t.noiseprintMetrics) scores.push(t.noiseprintMetrics.noiseSyntheticSignal);
    return Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
  }
  if (t.videoMetrics) {
    let vScore = 46;
    if (t.videoMetrics.temporalJitterIndex > 0.55) vScore += 18;
    if (t.videoMetrics.rppgPulseStrength < 0.18 && t.videoMetrics.burstFrameCount >= 6) {
      vScore += 12;
    } else if (t.videoMetrics.rppgPulseStrength >= 0.4) {
      vScore -= 14;
    }
    return Math.max(15, Math.min(88, Math.round(vScore)));
  }
  if (t.textHeuristics) {
    const h = t.textHeuristics;
    if (h.wordCount < 15) return null;
    let score = 45;
    if (h.sentenceLengthStdDev < 3.5) score += 20;
    else if (h.sentenceLengthStdDev > 7) score -= 18;
    if (h.repeatedBigramRatio > 0.08) score += 10;
    return Math.max(10, Math.min(90, score));
  }
  return null;
}

async function parseJsonSafely<T>(response: Response): Promise<T | { error?: string }> {
  const rawText = await response.text();
  try {
    return JSON.parse(rawText) as T | { error?: string };
  } catch {
    if (response.status === 413) {
      throw new Error(
        'The uploaded file exceeded the server request size limit. Try a smaller file under 15 MB.'
      );
    }
    const trimmed = rawText.trim().toLowerCase();
    if (trimmed.startsWith('<!doctype') || trimmed.startsWith('<html')) {
      throw new Error(
        `The server returned an HTML page (HTTP ${response.status}) instead of JSON. Refresh the page and ensure the Express backend is running.`
      );
    }
    throw new Error(`Unexpected response from server (HTTP ${response.status}).`);
  }
}

async function streamSseEndpoint(
  url: string,
  body: Record<string, unknown>,
  onDelta: (delta: string) => void
): Promise<{ modelUsed?: string }> {
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errPayload = await parseJsonSafely<{ error?: string }>(response);
    throw new Error(
      'error' in errPayload && errPayload.error
        ? errPayload.error
        : `Request failed (HTTP ${response.status}).`
    );
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('Streaming response body unavailable.');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let modelUsed: string | undefined;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const jsonPart = line.slice(5).trim();
      if (!jsonPart) continue;
      try {
        const evt = JSON.parse(jsonPart) as {
          delta?: string;
          done?: boolean;
          modelUsed?: string;
          error?: string;
        };
        if (evt.error) {
          throw new Error(evt.error);
        }
        if (evt.delta) {
          onDelta(evt.delta);
        }
        if (evt.modelUsed) {
          modelUsed = evt.modelUsed;
        }
      } catch (parseErr) {
        if (parseErr instanceof Error && parseErr.message !== 'Unexpected end of JSON input') {
          throw parseErr;
        }
      }
    }
  }

  return { modelUsed };
}

const HOME_STARTER_PROMPTS = [
  'What can you help me with?',
  'How do I spot an AI photo?',
  'Explain ELA & Noiseprint simply',
];

export default function App() {
  const isSchoolMode = useMemo(
    () => (typeof window === 'undefined' ? false : isSchoolModeFromSearch(window.location.search)),
    []
  );
  const brand = useMemo(() => getBrandMeta(isSchoolMode), [isSchoolMode]);

  useEffect(() => {
    document.title = brand.publicTagline;
  }, [brand.publicTagline]);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('analyze');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarOpen, setIsDesktopSidebarOpen] = useState(true);

  const [stagedFiles, setStagedFiles] = useState<PreparedEvidence[]>([]);
  const [composerResetKey, setComposerResetKey] = useState(0);
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [activeEvidenceContext, setActiveEvidenceContext] =
    useState<PreparedEvidence | null>(null);
  const [activeReportContext, setActiveReportContext] =
    useState<ForensicReport | null>(null);
  const [busyMode, setBusyMode] = useState<'idle' | 'scan' | 'chat'>('idle');
  const [loadingSampleId, setLoadingSampleId] = useState<string | null>(null);
  const [stagingError, setStagingError] = useState<string | null>(null);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundEnabled());
  const [language, setLanguage] = useState<SupportedLanguageCode>(() => {
    try {
      return normalizeResponseLanguage(localStorage.getItem(LANGUAGE_STORAGE_KEY));
    } catch {
      return 'en';
    }
  });
  const [batchReports, setBatchReports] = useState<ForensicReport[]>([]);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [printData, setPrintData] = useState<{
    report: ForensicReport;
    previewUrl?: string;
  } | null>(null);

  const [history, setHistory] = useState<ForensicReport[]>(() => {
    try {
      let saved = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!saved) {
        for (const legacyKey of LEGACY_HISTORY_KEYS) {
          const val = localStorage.getItem(legacyKey);
          if (val) {
            saved = val;
            break;
          }
        }
      }
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const threadScrollRef = useRef<HTMLDivElement>(null);
  const [retryAction, setRetryAction] = useState<{
    errorTurnId: string;
    run: () => Promise<void>;
  } | null>(null);
  const isBusy = busyMode !== 'idle';

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
    } catch {
      // ignore storage quota errors
    }
  }, [history]);

  const lastTurnTextLen = turns[turns.length - 1]?.chatText?.length ?? 0;
  const prevTurnCountRef = useRef(0);

  useEffect(() => {
    if (turns.length === 0 && !isBusy) {
      prevTurnCountRef.current = 0;
      return;
    }
    const isNewTurnAdded = turns.length > prevTurnCountRef.current;
    prevTurnCountRef.current = turns.length;

    const el = threadScrollRef.current;
    if (!el) return;

    const raf = window.requestAnimationFrame(() => {
      // Always follow new user/assistant turn cards or scan start; during streaming only follow if near bottom
      if (isNewTurnAdded || busyMode === 'scan' || isNearScrollBottom(el.scrollTop, el.clientHeight, el.scrollHeight, 140)) {
        if (busyMode === 'chat' && !isNewTurnAdded) {
          el.scrollTop = el.scrollHeight;
        } else {
          el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
        }
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [turns.length, isBusy, busyMode, lastTurnTextLen]);

  const handleToggleSound = useCallback(() => {
    setSoundOn((prev) => {
      const next = !prev;
      setSoundEnabled(next);
      return next;
    });
  }, []);

  const handleLanguageChange = useCallback((nextLang: SupportedLanguageCode) => {
    setLanguage(nextLang);
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, nextLang);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleFilesSelected = useCallback(async (files: File[]) => {
    setStagingError(null);
    try {
      const limited = files.slice(0, 8);
      const preparedList = await Promise.all(limited.map(prepareFileEvidence));
      setStagedFiles((prev) => {
        if (preparedList.length >= 2) {
          return preparedList;
        }
        const incoming = preparedList[0];
        if (!incoming) return prev;
        if (
          prev.length === 1 &&
          prev[0].telemetry.modality === 'image' &&
          incoming.telemetry.modality === 'image'
        ) {
          return [prev[0], incoming];
        }
        return [incoming];
      });
      setActiveTab('analyze');
    } catch (err) {
      setStagingError(
        err instanceof Error ? err.message : 'Unable to load selected file(s).'
      );
    }
  }, []);

  // Consume incoming Web Share Target payloads (/?shared=1) from Cache API
  useEffect(() => {
    if (typeof window === 'undefined' || !('caches' in window)) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('shared') !== '1') return;

    let cancelled = false;
    void (async () => {
      try {
        const cache = await caches.open(SHARE_CACHE_NAME);
        const metaRes = await cache.match('/__shared_meta');
        if (!metaRes) return;
        const meta = (await metaRes.json()) as {
          hasFile?: boolean;
          fileName?: string;
          mimeType?: string;
          text?: string;
          url?: string;
        };
        const fileRes = meta.hasFile ? await cache.match('/__shared_file') : null;
        await cache.delete('/__shared_meta');
        await cache.delete('/__shared_file');

        if (cancelled) return;
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('shared');
        window.history.replaceState({}, '', cleanUrl.toString());

        if (fileRes) {
          const blob = await fileRes.blob();
          const sharedFile = new File([blob], meta.fileName || 'shared_media', {
            type: meta.mimeType || blob.type || 'image/jpeg',
          });
          await handleFilesSelected([sharedFile]);
        } else if (meta.url || meta.text) {
          const candidate = [meta.url, meta.text].filter(Boolean).join('\n');
          const urlHit = extractMediaUrlCandidate(candidate);
          if (urlHit) {
            await fetchAndScanRemoteUrl(urlHit.url, urlHit.remainingInstructions);
          } else if (candidate.trim()) {
            const prepared = prepareTextEvidence(candidate, 'shared_text.txt');
            setStagedFiles([prepared]);
            setActiveTab('analyze');
          }
        }
      } catch {
        // Ignore share inbox read errors
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handleFilesSelected]);

  // Global clipboard paste support for screenshots & copied images on Analyze tab
  useEffect(() => {
    const onWindowPaste = (e: globalThis.ClipboardEvent) => {
      if (activeTab !== 'analyze') return;
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'TEXTAREA' || activeTag === 'INPUT') return;
      const images = extractClipboardImageFiles(e.clipboardData?.items);
      if (images.length > 0) {
        e.preventDefault();
        void handleFilesSelected(images);
      }
    };
    window.addEventListener('paste', onWindowPaste);
    return () => window.removeEventListener('paste', onWindowPaste);
  }, [activeTab, handleFilesSelected]);

  const handleSampleSelected = useCallback(async (sample: SampleEvidenceItem) => {
    setStagingError(null);
    setLoadingSampleId(sample.id);
    try {
      let prepared: PreparedEvidence;
      if (sample.modality === 'text' && sample.textContent) {
        prepared = prepareTextEvidence(sample.textContent, sample.fileName);
        setComposerResetKey((k) => k + 1);
      } else if (sample.assetUrl) {
        prepared = await prepareAssetUrlEvidence(
          sample.assetUrl,
          sample.fileName,
          sample.mimeType,
          sample.modality
        );
      } else {
        throw new Error('Invalid sample item.');
      }
      setStagedFiles((prev) => {
        if (
          prev.length === 1 &&
          prev[0].telemetry.modality === 'image' &&
          prepared.telemetry.modality === 'image'
        ) {
          return [prev[0], prepared];
        }
        return [prepared];
      });
      setActiveTab('analyze');
    } catch (err) {
      setStagingError(
        err instanceof Error ? err.message : 'Failed to load sample evidence.'
      );
    } finally {
      setLoadingSampleId(null);
    }
  }, []);

  const handleNewThread = useCallback(() => {
    setRetryAction(null);
    setStagedFiles([]);
    setComposerResetKey((k) => k + 1);
    setTurns([]);
    setActiveEvidenceContext(null);
    setActiveReportContext(null);
    setStagingError(null);
    setActiveTab('analyze');
  }, []);

  const handleOpenHistoryReport = useCallback((report: ForensicReport) => {
    setTurns([
      {
        id: `user-${report.reportId}`,
        role: 'user',
        timestamp: report.analysis.analyzedAt,
        instructions: report.instructionsUsed,
        evidencePreview: {
          fileName: report.evidence.fileName,
          modality: report.evidence.modality,
          audioMetrics: report.evidence.audioMetrics,
          fileSizeBytes: report.evidence.fileSizeBytes,
        },
      },
      {
        id: `assistant-${report.reportId}`,
        role: 'assistant',
        timestamp: report.analysis.analyzedAt,
        report,
        reportVisuals: {
          audioMetrics: report.evidence.audioMetrics,
        },
      },
    ]);
    setActiveReportContext(report);
    setActiveEvidenceContext(null);
    setStagedFiles([]);
    setComposerResetKey((k) => k + 1);
    setActiveTab('analyze');
  }, []);

  const handlePrintReport = useCallback((report: ForensicReport, previewUrl?: string) => {
    setPrintData({ report, previewUrl });
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print();
      });
    });
  }, []);

  const handleToggleArchiveReport = useCallback((reportId: string) => {
    setHistory((prev) =>
      prev.map((item) =>
        item.reportId === reportId
          ? { ...item, archived: !item.archived }
          : item
      )
    );
  }, []);

  const handleDeleteReport = useCallback((reportId: string) => {
    setHistory((prev) => prev.filter((item) => item.reportId !== reportId));
  }, []);

  const handleArchiveAllActive = useCallback(() => {
    setHistory((prev) => prev.map((item) => ({ ...item, archived: true })));
  }, []);

  const handleDeleteArchived = useCallback(() => {
    setHistory((prev) => prev.filter((item) => !item.archived));
  }, []);

  const handleClearRecentNonArchived = useCallback(() => {
    setHistory((prev) => prev.filter((item) => Boolean(item.archived)));
  }, []);

  const handleClearAllHistory = useCallback(() => {
    setHistory([]);
  }, []);

  const handleReportFeedback = useCallback(
    (reportId: string, feedback: 'accurate' | 'actually_real' | 'actually_ai') => {
      setHistory((prev) =>
        prev.map((item) =>
          item.reportId === reportId
            ? {
                ...item,
                userFeedback: item.userFeedback === feedback ? undefined : feedback,
              }
            : item
        )
      );
      setTurns((prev) =>
        prev.map((turn) =>
          turn.report?.reportId === reportId
            ? {
                ...turn,
                report: {
                  ...turn.report,
                  userFeedback:
                    turn.report.userFeedback === feedback ? undefined : feedback,
                },
              }
            : turn
        )
      );
    },
    []
  );

  const handleCopyTurn = useCallback(async (turnId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTurnId(turnId);
      setTimeout(() => setCopiedTurnId(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  }, []);

  const executeCompare = async (
    imgA: PreparedEvidence,
    imgB: PreparedEvidence,
    compareInstructions: string,
    comparePreviews: NonNullable<ConversationTurn['comparePreviews']>,
    replaceErrorTurnId?: string
  ) => {
    setRetryAction(null);
    if (replaceErrorTurnId) {
      setTurns((prev) => prev.filter((t) => t.id !== replaceErrorTurnId));
    }
    setBusyMode('scan');

    try {
      await Promise.all([
        ensureForensicSignals(imgA),
        ensureForensicSignals(imgB),
      ]);
      const res = await fetch('/api/compare', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          imageA: {
            fileName: imgA.telemetry.fileName,
            mimeType: imgA.telemetry.mimeType,
            base64Data: imgA.base64Data || '',
            localSummary: buildLocalSummary(imgA),
          },
          imageB: {
            fileName: imgB.telemetry.fileName,
            mimeType: imgB.telemetry.mimeType,
            base64Data: imgB.base64Data || '',
            localSummary: buildLocalSummary(imgB),
          },
          instructions: compareInstructions || undefined,
        }),
      });

      const payload = await parseJsonSafely<ImageComparisonResult>(res);
      if (!res.ok) {
        throw new Error(
          'error' in payload && payload.error
            ? payload.error
            : `Image comparison failed (HTTP ${res.status}).`
        );
      }

      setTurns((prev) => [
        ...prev,
        {
          id: `assistant-cmp-${Date.now()}`,
          role: 'assistant',
          timestamp: new Date().toISOString(),
          comparison: payload as ImageComparisonResult,
          comparePreviews,
        },
      ]);
    } catch (err) {
      const errId = `err-${Date.now()}`;
      setRetryAction({
        errorTurnId: errId,
        run: () =>
          executeCompare(imgA, imgB, compareInstructions, comparePreviews, errId),
      });
      setTurns((prev) => [
        ...prev,
        {
          id: errId,
          role: 'assistant',
          timestamp: new Date().toISOString(),
          error:
            err instanceof Error ? err.message : 'Unable to compare images.',
        },
      ]);
    } finally {
      setBusyMode('idle');
    }
  };

  const executeStreamingChat = async (
    nextTurnsSnapshot: ConversationTurn[],
    questionText: string,
    reportSnapshot: ForensicReport | null,
    evidenceSnapshot: PreparedEvidence | null,
    assistantTurnId: string,
    isRetry = false,
    directAttachment?: PreparedEvidence | null
  ) => {
    setRetryAction(null);
    if (isRetry) {
      setTurns((prev) =>
        prev.map((t) =>
          t.id === assistantTurnId
            ? { ...t, chatText: '', isStreaming: true, error: undefined }
            : t
        )
      );
    }
    setBusyMode('chat');

    try {
      const appendDelta = (delta: string) => {
        setTurns((prev) =>
          prev.map((t) =>
            t.id === assistantTurnId
              ? { ...t, chatText: `${t.chatText || ''}${delta}` }
              : t
          )
        );
      };

      let meta: { modelUsed?: string } = {};

      if (reportSnapshot && evidenceSnapshot && !directAttachment) {
        meta = await streamSseEndpoint(
          '/api/followup/stream',
          {
            question: questionText,
            reportSummary: `${reportSnapshot.analysis.verdictLabel} (${reportSnapshot.analysis.aiProbability}% AI Probability). ${reportSnapshot.analysis.verdictSummary}`,
            modality: evidenceSnapshot.telemetry.modality,
            mimeType: evidenceSnapshot.telemetry.mimeType,
            base64Data: evidenceSnapshot.base64Data,
            textContent: evidenceSnapshot.textContent,
            language,
          },
          appendDelta
        );
      } else {
        const chatHistory = nextTurnsSnapshot
          .filter((t, idx, arr) => {
            if (t.error) return false;
            if (
              t.role === 'user' &&
              idx < arr.length - 1 &&
              arr[idx + 1]?.error
            ) {
              return false;
            }
            return true;
          })
          .map((t) => ({
            role: t.role === 'user' ? ('user' as const) : ('model' as const),
            text:
              t.role === 'user'
                ? t.instructions ||
                  (t.evidencePreview
                    ? `Analyze ${t.evidencePreview.fileName}`
                    : '')
                : t.chatText ||
                  (t.report
                    ? `Scan Verdict for ${t.report.evidence.fileName}: ${t.report.analysis.verdictLabel} (${t.report.analysis.aiProbability}% AI Probability). ${t.report.analysis.verdictSummary}`
                    : t.comparison
                    ? `Comparison (${t.comparison.imageALabel} vs ${t.comparison.imageBLabel}): ${t.comparison.comparisonSummary}`
                    : ''),
          }))
          .filter((m) => m.text.trim().length > 0);

        const attachmentSource = directAttachment ?? evidenceSnapshot;
        const attachmentPayload =
          attachmentSource &&
          (attachmentSource.base64Data || attachmentSource.textContent)
            ? {
                fileName: attachmentSource.telemetry.fileName,
                mimeType: attachmentSource.telemetry.mimeType,
                base64Data: attachmentSource.base64Data,
                textContent: attachmentSource.textContent,
              }
            : undefined;

        meta = await streamSseEndpoint(
          '/api/chat/stream',
          {
            messages: chatHistory,
            activeScanSummary: reportSnapshot
              ? `${reportSnapshot.evidence.fileName}: ${reportSnapshot.analysis.verdictLabel} (${reportSnapshot.analysis.aiProbability}%). ${reportSnapshot.analysis.verdictSummary}`
              : undefined,
            attachment: attachmentPayload,
            language,
          },
          appendDelta
        );
      }

      setTurns((prev) =>
        prev.map((t) =>
          t.id === assistantTurnId
            ? {
                ...t,
                isStreaming: false,
                modelUsed: meta.modelUsed,
                chatText: t.chatText?.trim()
                  ? t.chatText
                  : 'No additional details returned.',
              }
            : t
        )
      );
    } catch (err) {
      setRetryAction({
        errorTurnId: assistantTurnId,
        run: () =>
          executeStreamingChat(
            nextTurnsSnapshot,
            questionText,
            reportSnapshot,
            evidenceSnapshot,
            assistantTurnId,
            true,
            directAttachment
          ),
      });
      setTurns((prev) =>
        prev.map((t) =>
          t.id === assistantTurnId
            ? {
                ...t,
                chatText: undefined,
                isStreaming: false,
                error:
                  err instanceof Error
                    ? err.message
                    : 'Unable to complete response.',
              }
            : t
        )
      );
    } finally {
      setBusyMode('idle');
    }
  };

  const executeSingleScan = async (
    targetEvidence: PreparedEvidence,
    customInstructions: string,
    replaceErrorTurnId?: string
  ) => {
    setRetryAction(null);
    if (replaceErrorTurnId) {
      setTurns((prev) => prev.filter((t) => t.id !== replaceErrorTurnId));
    }
    setBusyMode('scan');

    try {
      await ensureForensicSignals(targetEvidence);

      const compressionWarning =
        targetEvidence.telemetry.compressionCeiling?.evidenceGrade ===
        'Heavily Recompressed'
          ? targetEvidence.telemetry.compressionCeiling.ceilingNote
          : undefined;

      const response = await fetch('/api/analyze', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          modality: targetEvidence.telemetry.modality,
          fileName: targetEvidence.telemetry.fileName,
          mimeType: targetEvidence.telemetry.mimeType,
          base64Data: targetEvidence.base64Data,
          textContent: targetEvidence.textContent,
          instructions: customInstructions || undefined,
          localSummary: buildLocalSummary(targetEvidence),
          localSignalScore: getLocalSignalScore(targetEvidence),
          localNeuralScore: targetEvidence.telemetry.localNeural?.aiScore ?? null,
          compressionWarning,
          sha256: targetEvidence.telemetry.sha256,
          language,
          provenance: targetEvidence.telemetry.metadata
            ? {
                aiGeneratorSignatures:
                  targetEvidence.telemetry.metadata.aiGeneratorSignatures,
                c2paTool: targetEvidence.telemetry.metadata.c2paTool,
                hasC2pa: targetEvidence.telemetry.metadata.hasC2pa,
              }
            : undefined,
          noiseprintDataUrl: targetEvidence.noiseprintPreviewUrl,
          fftDataUrl: targetEvidence.fftPreviewUrl,
          smartCrops: targetEvidence.smartCrops?.map((c) => ({
            label: c.label,
            dataUrl: c.dataUrl,
          })),
          videoKeyframes: targetEvidence.videoKeyframes,
          motionResiduals: targetEvidence.motionResiduals,
        }),
      });

      const payload = await parseJsonSafely<ForensicAnalysisResult>(response);

      if (!response.ok) {
        throw new Error(
          'error' in payload && payload.error
            ? payload.error
            : `Forensic request failed (HTTP ${response.status}).`
        );
      }

      const rawAnalysis = payload as ForensicAnalysisResult;
      const cacheHitHeader = response.headers.get('X-VisionAI-Cache') === 'HIT';
      const hasC2pa = Boolean(targetEvidence.telemetry.metadata?.hasC2pa);
      const analysis: ForensicAnalysisResult = {
        ...rawAnalysis,
        cacheHit: Boolean(rawAnalysis.cacheHit || cacheHitHeader),
        safeToShare: deriveSafeToShareVerdict(
          rawAnalysis.aiProbability,
          rawAnalysis.intentAnalysis.riskLevel,
          hasC2pa
        ),
      };

      const report: ForensicReport = {
        reportId: `VA-${Date.now().toString(36).toUpperCase()}`,
        projectTitle: brand.reportProjectTitle,
        instructionsUsed: customInstructions || undefined,
        archived: false,
        evidence: targetEvidence.telemetry,
        analysis,
        disclaimer: PROBABILISTIC_DISCLAIMER,
      };

      playScanCompleteChime(deriveVerdictBand(analysis.aiProbability).tone);
      setActiveEvidenceContext(targetEvidence);
      setActiveReportContext(report);
      setHistory((prev) => [report, ...prev].slice(0, 20));

      setTurns((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          timestamp: new Date().toISOString(),
          report,
          reportVisuals: {
            previewUrl: targetEvidence.previewUrl,
            elaPreviewUrl: targetEvidence.elaPreviewUrl,
            noiseprintPreviewUrl: targetEvidence.noiseprintPreviewUrl,
            fftPreviewUrl: targetEvidence.fftPreviewUrl,
            smartCrops: targetEvidence.smartCrops,
            videoKeyframes: targetEvidence.videoKeyframes,
            motionResiduals: targetEvidence.motionResiduals,
            audioMetrics: targetEvidence.telemetry.audioMetrics,
          },
        },
      ]);
      return report;
    } catch (err) {
      const errId = `err-${Date.now()}`;
      setRetryAction({
        errorTurnId: errId,
        run: async () => {
          await executeSingleScan(targetEvidence, customInstructions, errId);
        },
      });
      setTurns((prev) => [
        ...prev,
        {
          id: errId,
          role: 'assistant',
          timestamp: new Date().toISOString(),
          error:
            err instanceof Error
              ? err.message
              : 'Unable to complete forensic analysis.',
        },
      ]);
    } finally {
      setBusyMode('idle');
    }
  };

  const handleTrySamplePhoto = async () => {
    if (isBusy) return;
    const sample = SAMPLE_EVIDENCE_ITEMS.find((item) => item.modality === 'image' && item.assetUrl);
    if (!sample || !sample.assetUrl) return;
    setStagingError(null);
    setLoadingSampleId(sample.id);
    try {
      const prepared = await prepareAssetUrlEvidence(
        sample.assetUrl,
        sample.fileName,
        sample.mimeType,
        sample.modality
      );
      const userTurn: ConversationTurn = {
        id: `user-sample-${Date.now()}`,
        role: 'user',
        timestamp: new Date().toISOString(),
        instructions: `Analyze sample: ${sample.label}`,
        evidencePreview: {
          fileName: prepared.telemetry.fileName,
          modality: prepared.telemetry.modality,
          previewUrl: prepared.previewUrl,
          fileSizeBytes: prepared.telemetry.fileSizeBytes,
        },
      };
      setStagedFiles([]);
      setTurns((prev) => [...prev, userTurn]);
      setActiveTab('analyze');
      await executeSingleScan(prepared, '');
    } catch (err) {
      setStagingError(
        err instanceof Error ? err.message : 'Unable to load sample photo.'
      );
    } finally {
      setLoadingSampleId(null);
    }
  };

  const fetchAndScanRemoteUrl = async (
    url: string,
    remainingInstructions: string,
    replaceErrorTurnId?: string
  ) => {
    setRetryAction(null);
    if (replaceErrorTurnId) {
      setTurns((prev) => prev.filter((t) => t.id !== replaceErrorTurnId));
    }
    setBusyMode('scan');
    try {
      const fetchedEvidence = await prepareRemoteUrlEvidence(url);
      await executeSingleScan(fetchedEvidence, remainingInstructions);
    } catch (err) {
      const errId = `err-${Date.now()}`;
      setRetryAction({
        errorTurnId: errId,
        run: () => fetchAndScanRemoteUrl(url, remainingInstructions, errId),
      });
      setTurns((prev) => [
        ...prev,
        {
          id: errId,
          role: 'assistant',
          timestamp: new Date().toISOString(),
          error:
            err instanceof Error
              ? err.message
              : 'Unable to fetch remote media URL.',
        },
      ]);
      setBusyMode('idle');
    }
  };

  const sendStreamingChatTurn = async (
    questionText: string,
    targetReport?: ForensicReport,
    directAttachment?: PreparedEvidence | null
  ) => {
    const userTurn: ConversationTurn = {
      id: `user-${Date.now()}`,
      role: 'user',
      timestamp: new Date().toISOString(),
      instructions: questionText,
      evidencePreview: directAttachment
        ? {
            fileName: directAttachment.telemetry.fileName,
            modality: directAttachment.telemetry.modality,
            previewUrl: directAttachment.previewUrl,
            elaPreviewUrl: directAttachment.elaPreviewUrl,
            noiseprintPreviewUrl: directAttachment.noiseprintPreviewUrl,
            fftPreviewUrl: directAttachment.fftPreviewUrl,
            smartCrops: directAttachment.smartCrops,
            videoKeyframes: directAttachment.videoKeyframes,
            motionResiduals: directAttachment.motionResiduals,
            audioMetrics: directAttachment.telemetry.audioMetrics,
            textSnippet: directAttachment.textContent,
            fileSizeBytes: directAttachment.telemetry.fileSizeBytes,
          }
        : undefined,
    };
    const assistantTurnId = `assistant-${Date.now() + 1}`;
    const nextTurns = [...turns, userTurn];

    if (directAttachment) {
      setActiveEvidenceContext(directAttachment);
      setActiveReportContext(null);
    }

    setTurns([
      ...nextTurns,
      {
        id: assistantTurnId,
        role: 'assistant',
        timestamp: new Date().toISOString(),
        chatText: '',
        isStreaming: true,
        canRunDeepfakeScan: Boolean(directAttachment),
      },
    ]);

    const resolvedReport = directAttachment
      ? null
      : targetReport ?? activeReportContext;
    const resolvedEvidence = directAttachment
      ? directAttachment
      : resolvedReport
      ? activeReportContext && resolvedReport.reportId === activeReportContext.reportId
        ? activeEvidenceContext
        : null
      : activeEvidenceContext;

    await executeStreamingChat(
      nextTurns,
      questionText,
      resolvedReport,
      resolvedEvidence,
      assistantTurnId,
      false,
      directAttachment
    );
  };

  const followUpRunnerRef = useRef(
    (question: string, sourceReport?: ForensicReport) => {
      if (isBusy || !question.trim()) return;
      void sendStreamingChatTurn(question.trim(), sourceReport);
    }
  );
  followUpRunnerRef.current = (question: string, sourceReport?: ForensicReport) => {
    if (isBusy || !question.trim()) return;
    void sendStreamingChatTurn(question.trim(), sourceReport);
  };

  const handleFollowUpChip = useCallback(
    (question: string, sourceReport?: ForensicReport) => {
      followUpRunnerRef.current(question, sourceReport);
    },
    []
  );

  const upgradeScanRunnerRef = useRef(() => {
    if (isBusy || !activeEvidenceContext) return;
    void executeSingleScan(activeEvidenceContext, '');
  });
  upgradeScanRunnerRef.current = () => {
    if (isBusy || !activeEvidenceContext) return;
    void executeSingleScan(activeEvidenceContext, '');
  };

  const handleUpgradeToDeepfakeScan = useCallback(() => {
    upgradeScanRunnerRef.current();
  }, []);

  const handleRemoveStagedAt = useCallback((idx: number) => {
    setStagedFiles((prev) => prev.filter((_, i) => i !== idx));
  }, []);

  const handleCloseMobileSidebar = useCallback(() => {
    setIsMobileSidebarOpen(false);
  }, []);

  const handleToggleDesktopSidebar = useCallback(() => {
    setIsDesktopSidebarOpen((prev) => !prev);
  }, []);

  const handleRetryActiveError = useCallback(() => {
    if (retryAction) void retryAction.run();
  }, [retryAction]);

  const handleSubmit = async (rawInstructions: string) => {
    if (isBusy) return;
    setStagingError(null);
    setRetryAction(null);

    const trimmedInstructions = rawInstructions.trim();

    if (stagedFiles.length === 0 && !trimmedInstructions) {
      setStagingError('Add an image or type a message to start.');
      return;
    }

    // 0. Batch Drop Mode (3+ staged files)
    if (stagedFiles.length >= 3) {
      const queue = [...stagedFiles];
      setStagedFiles([]);
      setBatchReports([]);
      setBatchProgress({ done: 0, total: queue.length });
      const collected: ForensicReport[] = [];
      for (let i = 0; i < queue.length; i++) {
        const item = queue[i];
        setTurns((prev) => [
          ...prev,
          {
            id: `user-batch-${Date.now()}-${i}`,
            role: 'user',
            timestamp: new Date().toISOString(),
            instructions: trimmedInstructions || undefined,
            evidencePreview: {
              fileName: item.telemetry.fileName,
              modality: item.telemetry.modality,
              previewUrl: item.previewUrl,
              fileSizeBytes: item.telemetry.fileSizeBytes,
            },
          },
        ]);
        const rep = await executeSingleScan(item, trimmedInstructions);
        if (rep) {
          collected.push(rep);
          setBatchReports([...collected]);
        }
        setBatchProgress({ done: i + 1, total: queue.length });
      }
      return;
    }

    // 1. Side-by-Side Image Compare Mode (2 staged images)
    if (
      stagedFiles.length === 2 &&
      stagedFiles.every((f) => f.telemetry.modality === 'image')
    ) {
      const [imgA, imgB] = stagedFiles;
      const comparePreviews: NonNullable<ConversationTurn['comparePreviews']> = [
        {
          fileName: imgA.telemetry.fileName,
          previewUrl: imgA.previewUrl,
          elaPreviewUrl: imgA.elaPreviewUrl,
          fileSizeBytes: imgA.telemetry.fileSizeBytes,
          metadata: imgA.telemetry.metadata,
        },
        {
          fileName: imgB.telemetry.fileName,
          previewUrl: imgB.previewUrl,
          elaPreviewUrl: imgB.elaPreviewUrl,
          fileSizeBytes: imgB.telemetry.fileSizeBytes,
          metadata: imgB.telemetry.metadata,
        },
      ];
      const userTurn: ConversationTurn = {
        id: `user-cmp-${Date.now()}`,
        role: 'user',
        timestamp: new Date().toISOString(),
        instructions:
          trimmedInstructions || `Compare ${imgA.telemetry.fileName} vs ${imgB.telemetry.fileName}`,
        comparePreviews,
      };

      setTurns((prev) => [...prev, userTurn]);
      setStagedFiles([]);
      await executeCompare(imgA, imgB, trimmedInstructions, comparePreviews);
      return;
    }

    const stagedEvidence = stagedFiles[0] ?? null;

    // 1b. Multimodal Visual Image-Analysis Chat Mode (e.g., "Describe this photo", "Read the notes")
    if (
      stagedEvidence &&
      classifyMediaSubmissionIntent(trimmedInstructions) === 'visual_chat'
    ) {
      setStagedFiles([]);
      await sendStreamingChatTurn(trimmedInstructions, undefined, stagedEvidence);
      return;
    }

    // 1c. Remote URL Paste Mode (public image, audio, video, PDF, or webpage URL)
    if (!stagedEvidence) {
      const urlCandidate = extractMediaUrlCandidate(trimmedInstructions);
      if (urlCandidate) {
        const userTurn: ConversationTurn = {
          id: `user-url-${Date.now()}`,
          role: 'user',
          timestamp: new Date().toISOString(),
          instructions: trimmedInstructions,
        };
        setTurns((prev) => [...prev, userTurn]);
        await fetchAndScanRemoteUrl(
          urlCandidate.url,
          urlCandidate.remainingInstructions
        );
        return;
      }
    }

    // 2. Determine routing inside the unified chat + analyzer thread
    const shouldRunTextScan =
      !stagedEvidence &&
      classifyTextSubmissionIntent(
        trimmedInstructions,
        Boolean(activeReportContext)
      ) === 'forensic_text_scan';

    // 3. Unified Streaming Conversational Chat Mode (or streaming follow-up on scanned media)
    if (!stagedEvidence && !shouldRunTextScan) {
      await sendStreamingChatTurn(trimmedInstructions);
      return;
    }

    // 4. Single-Evidence Forensic Scan Mode (media file staged OR long/explicit text scan)
    let targetEvidence = stagedEvidence;
    let customInstructions = trimmedInstructions;

    if (!targetEvidence) {
      targetEvidence = prepareTextEvidence(trimmedInstructions, 'pasted_text.txt');
      customInstructions = '';
    }

    const userTurn: ConversationTurn = {
      id: `user-${Date.now()}`,
      role: 'user',
      timestamp: new Date().toISOString(),
      instructions: customInstructions || undefined,
      evidencePreview: {
        fileName: targetEvidence.telemetry.fileName,
        modality: targetEvidence.telemetry.modality,
        previewUrl: targetEvidence.previewUrl,
        elaPreviewUrl: targetEvidence.elaPreviewUrl,
        noiseprintPreviewUrl: targetEvidence.noiseprintPreviewUrl,
        fftPreviewUrl: targetEvidence.fftPreviewUrl,
        smartCrops: targetEvidence.smartCrops,
        videoKeyframes: targetEvidence.videoKeyframes,
        motionResiduals: targetEvidence.motionResiduals,
        audioMetrics: targetEvidence.telemetry.audioMetrics,
        textSnippet: targetEvidence.textContent,
        fileSizeBytes: targetEvidence.telemetry.fileSizeBytes,
      },
    };

    setTurns((prev) => [...prev, userTurn]);
    setStagedFiles([]);
    await executeSingleScan(targetEvidence, customInstructions);
  };

  const tabTitles: Record<WorkspaceTab, string> = {
    analyze: 'VisionAI',
    samples: 'Sample Lab',
    history: 'Scan History',
    viva: brand.guideNavLabel,
  };

  return (
    <MotionConfig reducedMotion="user">
      <OfflineIndicator />
      <CameraCaptureModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCapture={(file) => void handleFilesSelected([file])}
      />
      <PrintReportView
        report={printData?.report ?? activeReportContext}
        previewUrl={printData?.previewUrl}
        isSchoolMode={isSchoolMode}
      />

      <div className="relative flex h-[100dvh] overflow-hidden studio-canvas-bg text-zinc-100 print:hidden">
        <CursorDotGrid />

        <SidebarNav
          activeTab={activeTab}
          history={history}
          isOpenMobile={isMobileSidebarOpen}
          isOpenDesktop={isDesktopSidebarOpen}
          onSelectTab={setActiveTab}
          onNewScan={handleNewThread}
          onOpenReport={handleOpenHistoryReport}
          onToggleArchiveReport={handleToggleArchiveReport}
          onDeleteReport={handleDeleteReport}
          onArchiveAllRecent={handleArchiveAllActive}
          onClearRecent={handleClearRecentNonArchived}
          onCloseMobile={handleCloseMobileSidebar}
          onToggleDesktop={handleToggleDesktopSidebar}
          isSchoolMode={isSchoolMode}
        />

        <div className="relative z-10 flex min-w-0 min-h-0 flex-1 flex-col">
          {/* Clean Single-Row Top Bar with Full-Screen Sidebar Toggle */}
          <header className="shrink-0 z-20 flex items-center justify-between gap-4 border-b border-white/[0.06] bg-[#08080C]/96 px-4 py-2.5 sm:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setIsMobileSidebarOpen(true)}
                aria-label="Open navigation menu"
                className="rounded-lg border border-white/[0.08] bg-white/[0.04] p-2 text-zinc-300 hover:border-white/[0.16] hover:text-white transition-colors lg:hidden cursor-pointer"
              >
                <Menu className="h-4 w-4" aria-hidden="true" />
              </button>

              <AnimatePresence initial={false}>
                {!isDesktopSidebarOpen && (
                  <motion.button
                    key="desktop-open-sidebar"
                    type="button"
                    initial={{ opacity: 0, scale: 0.9, x: -6 }}
                    animate={{ opacity: 1, scale: 1, x: 0 }}
                    exit={{ opacity: 0, scale: 0.9, x: -6 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    onClick={() => setIsDesktopSidebarOpen(true)}
                    aria-label="Show navigation sidebar"
                    title="Show sidebar"
                    className="hidden lg:inline-flex rounded-lg border border-white/[0.08] bg-white/[0.04] p-2 text-zinc-300 hover:border-[#FF6B2B]/50 hover:text-white transition-colors cursor-pointer"
                  >
                    <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
                  </motion.button>
                )}
              </AnimatePresence>

              <div className="flex items-center gap-2 min-w-0">
                <h1 className="font-display truncate text-sm font-semibold tracking-tight text-white">
                  {tabTitles[activeTab]}
                </h1>
                {activeTab === 'analyze' && (
                  <span className="hidden md:inline truncate text-xs font-normal text-zinc-400">
                    — {brand.brandSubtitle}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {brand.badgeLabel && (
                <span
                  data-testid="school-mode-header-badge"
                  className="hidden sm:inline-flex items-center rounded-md border border-[#FF6B2B]/40 bg-[#FF6B2B]/12 px-2.5 py-1 text-[11px] font-medium text-[#FF9D6E] whitespace-nowrap"
                >
                  {brand.badgeLabel}
                </span>
              )}

              <div className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-1.5 py-1 sm:px-2">
                <Globe className="h-3.5 w-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
                <label htmlFor="visionai-lang-select" className="sr-only">
                  Response language
                </label>
                <select
                  id="visionai-lang-select"
                  value={language}
                  onChange={(e) =>
                    handleLanguageChange(normalizeResponseLanguage(e.target.value))
                  }
                  data-testid="language-selector"
                  className="bg-transparent text-[11px] font-medium text-zinc-200 focus:outline-none cursor-pointer"
                >
                  {SUPPORTED_LANGUAGES.map((lang) => (
                    <option
                      key={lang.code}
                      value={lang.code}
                      className="bg-[#111119] text-zinc-100"
                    >
                      {lang.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleToggleSound}
                aria-label={soundOn ? 'Mute sound effects' : 'Enable subtle sound effects'}
                title={soundOn ? 'Sound effects on' : 'Sound effects muted'}
                data-testid="sound-toggle-btn"
                className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-1.5 text-zinc-300 hover:border-white/[0.18] hover:text-white transition-colors cursor-pointer"
              >
                {soundOn ? (
                  <Volume2 className="h-3.5 w-3.5 text-[#FF8A4C]" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
                )}
              </button>

              <div className="sm:hidden empty:hidden">
                <PWAInstallButton compact />
              </div>

              <AnimatePresence initial={false}>
                {turns.length > 0 && activeTab === 'analyze' && (
                  <motion.button
                    key="new-thread-header-btn"
                    type="button"
                    initial={{ opacity: 0, scale: 0.94 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.94 }}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={handleNewThread}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#FF6B2B]/40 bg-[#FF6B2B]/10 px-3 py-1.5 text-xs font-medium text-[#FF8A4C] hover:bg-[#FF6B2B]/20 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">New Thread</span>
                  </motion.button>
                )}
              </AnimatePresence>
            </div>
          </header>

          <main className="flex-1 min-h-0 flex flex-col overflow-y-auto">
              {activeTab === 'analyze' && (
                <motion.div
                  key="analyze-tab"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.13, ease: [0.22, 1, 0.36, 1] }}
                  className="flex flex-1 min-h-0 flex-col"
                >
                  {turns.length === 0 ? (
                    /* Ultra-Clean Unified Home Screen */
                    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-4 py-8">
                      <motion.div
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
                        className="w-full text-center mb-7"
                      >
                        <div className="relative mx-auto mb-5 flex h-14 w-14 items-center justify-center">
                          <div
                            aria-hidden="true"
                            className="optical-sweep absolute inset-0 rounded-2xl bg-gradient-to-tr from-[#FF6B2B]/40 via-[#FF2E93]/35 to-[#38BDF8]/40 p-[1px]"
                          >
                            <div className="h-full w-full rounded-[15px] bg-[#0B0B11]" />
                          </div>
                          <svg
                            viewBox="0 0 40 40"
                            fill="none"
                            aria-hidden="true"
                            className="relative h-8 w-8"
                          >
                            <defs>
                              <linearGradient id="vaMarkGrad" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
                                <stop offset="0%" stopColor="#FF6B2B" />
                                <stop offset="55%" stopColor="#FF2E93" />
                                <stop offset="100%" stopColor="#38BDF8" />
                              </linearGradient>
                            </defs>
                            <circle cx="20" cy="20" r="14" stroke="url(#vaMarkGrad)" strokeWidth="2" strokeDasharray="66 12" />
                            <circle cx="20" cy="20" r="8" stroke="url(#vaMarkGrad)" strokeWidth="1.5" strokeOpacity="0.85" />
                            <circle cx="20" cy="20" r="3" fill="url(#vaMarkGrad)" />
                          </svg>
                        </div>

                        <p className="mb-2 text-xs font-medium tracking-wide text-zinc-400">
                          {brand.publicTagline}
                        </p>
                        <h2 className="font-display text-3xl font-bold tracking-tight text-white sm:text-[2.5rem] sm:leading-[1.1] text-balance">
                          Verify what’s <span className="suno-text-gradient">real</span>.
                        </h2>
                        <p className="mt-2.5 text-sm text-zinc-400">
                          Check if media is AI-made, analyze any image, or chat with VisionAI.
                        </p>
                        {brand.badgeLabel && (
                          <div className="mt-3 flex justify-center sm:hidden">
                            <span
                              data-testid="school-mode-hero-badge"
                              className="inline-flex items-center rounded-md border border-[#FF6B2B]/40 bg-[#FF6B2B]/12 px-2.5 py-1 text-[11px] font-medium text-[#FF9D6E]"
                            >
                              {brand.badgeLabel}
                            </span>
                          </div>
                        )}
                      </motion.div>

                      <motion.div
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.36, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
                        className="w-full"
                      >
                        <ComposerBar
                          stagedFiles={stagedFiles}
                          isBusy={isBusy}
                          isFollowUpMode={false}
                          resetKey={composerResetKey}
                          onFilesSelected={handleFilesSelected}
                          onRemoveStagedAt={handleRemoveStagedAt}
                          onSubmit={handleSubmit}
                          onOpenCamera={() => setIsCameraOpen(true)}
                        />

                        {stagingError && (
                          <div
                            role="alert"
                            className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs text-rose-200"
                          >
                            {stagingError}
                          </div>
                        )}

                        <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy || Boolean(loadingSampleId)}
                            onClick={() => void handleTrySamplePhoto()}
                            data-testid="try-sample-photo-btn"
                            className="inline-flex items-center gap-1.5 rounded-xl border border-[#FF6B2B]/45 bg-[#FF6B2B]/12 px-3 py-1.5 text-xs font-semibold text-[#FFB088] hover:bg-[#FF6B2B]/22 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Sparkles className="h-3.5 w-3.5 text-[#FF8A4C]" aria-hidden="true" />
                            <span>
                              {loadingSampleId ? 'Loading sample...' : 'Try a Sample Photo'}
                            </span>
                          </button>
                          {HOME_STARTER_PROMPTS.map((starter) => (
                            <button
                              key={starter}
                              type="button"
                              disabled={isBusy}
                              onClick={() => void sendStreamingChatTurn(starter)}
                              data-testid="home-starter-chip"
                              className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs text-zinc-300 hover:border-[#FF6B2B]/50 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {starter}
                            </button>
                          ))}
                        </div>

                        <p className="mt-3.5 text-center text-[11px] leading-relaxed text-zinc-400">
                          <Lock className="mr-1.5 inline-block h-3 w-3 -translate-y-[1px] text-emerald-400" aria-hidden="true" />
                          <span>Local forensics run on your device · Uploaded files are never stored on disk</span>
                        </p>
                        <p className="mt-1.5 text-center text-[11px] text-zinc-500">
                          {PROBABILISTIC_DISCLAIMER}
                        </p>
                        {brand.academicFooter && (
                          <footer
                            data-testid="academic-footer"
                            className="mt-3 border-t border-white/[0.06] pt-3 text-center text-[11px] font-medium text-zinc-400"
                          >
                            {brand.academicFooter}
                          </footer>
                        )}
                      </motion.div>
                    </div>
                  ) : (
                    /* Fluid, Un-Blocky ChatGPT-Style Unified Conversation Thread */
                    <>
                      <div
                        ref={threadScrollRef}
                        className="gpu-scroll flex-1 overflow-y-auto overscroll-contain"
                      >
                        <div className="mx-auto w-full max-w-3xl space-y-7 px-4 py-7 sm:px-6">
                        <BatchResultsPanel
                          reports={batchReports}
                          progress={batchProgress}
                          onOpenReport={handleOpenHistoryReport}
                          onDismiss={() => {
                            setBatchReports([]);
                            setBatchProgress(null);
                          }}
                        />
                        {turns.map((turn) => (
                          <ThreadMessageItem
                            key={turn.id}
                            turn={turn}
                            isCopied={copiedTurnId === turn.id}
                            canUpgradeDeepfake={Boolean(
                              turn.canRunDeepfakeScan &&
                                activeEvidenceContext &&
                                !activeReportContext &&
                                !isBusy
                            )}
                            canRetry={Boolean(retryAction?.errorTurnId === turn.id && !isBusy)}
                            onCopyTurn={handleCopyTurn}
                            onPrintReport={handlePrintReport}
                            onFollowUpChip={handleFollowUpChip}
                            onUpgradeToDeepfakeScan={handleUpgradeToDeepfakeScan}
                            onRetryErrorTurn={handleRetryActiveError}
                            onReportFeedback={handleReportFeedback}
                          />
                        ))}

                        {busyMode === 'scan' && (
                          <div className="flex items-start gap-3.5">
                            <div
                              aria-hidden="true"
                              className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg suno-gradient text-white"
                            >
                              <Aperture className="h-4 w-4" />
                            </div>
                            <div className="flex-1">
                              <ScanningIndicator />
                            </div>
                          </div>
                        )}
                        </div>
                      </div>

                      <div className="shrink-0 z-10 border-t border-white/[0.06] bg-[#08080C]/96 px-4 py-2 sm:py-2.5">
                        <div className="mx-auto max-w-2xl">
                          {stagingError && (
                            <div
                              role="alert"
                              className="mb-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-1.5 text-xs text-rose-200"
                            >
                              {stagingError}
                            </div>
                          )}
                          <ComposerBar
                            stagedFiles={stagedFiles}
                            isBusy={isBusy}
                            isFollowUpMode={Boolean(activeReportContext)}
                            resetKey={composerResetKey}
                            onFilesSelected={handleFilesSelected}
                            onRemoveStagedAt={handleRemoveStagedAt}
                            onSubmit={handleSubmit}
                            onOpenCamera={() => setIsCameraOpen(true)}
                          />
                          <p className="mt-1.5 hidden text-center text-[10.5px] leading-tight text-zinc-500 sm:block">
                            {PROBABILISTIC_DISCLAIMER}
                          </p>
                          {brand.academicFooter && (
                            <p
                              data-testid="thread-academic-footer"
                              className="mt-1 hidden text-center text-[10.5px] font-medium leading-tight text-zinc-400 sm:block"
                            >
                              {brand.academicFooter}
                            </p>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </motion.div>
              )}

              {activeTab === 'samples' && (
                <SampleLabTab
                  key="samples-tab"
                  loadingSampleId={loadingSampleId}
                  onSelectSample={handleSampleSelected}
                />
              )}

              {activeTab === 'history' && (
                <HistoryTab
                  key="history-tab"
                  history={history}
                  onOpenReport={handleOpenHistoryReport}
                  onPrintReport={(report) => handlePrintReport(report)}
                  onToggleArchiveReport={handleToggleArchiveReport}
                  onDeleteReport={handleDeleteReport}
                  onArchiveAllActive={handleArchiveAllActive}
                  onDeleteArchived={handleDeleteArchived}
                  onClearAllHistory={handleClearAllHistory}
                  onStartNewScan={handleNewThread}
                />
              )}

              {activeTab === 'viva' && (
                <VivaGuideTab key="viva-tab" isSchoolMode={isSchoolMode} />
              )}
          </main>
        </div>
      </div>
    </MotionConfig>
  );
}
