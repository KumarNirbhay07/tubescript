"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AlertCircle,
  AlignLeft,
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Bookmark,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Clock,
  Code2,
  Command,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  FolderKanban,
  Gauge,
  Globe,
  GraduationCap,
  Hash,
  History,
  Keyboard,
  KeyRound,
  Languages,
  Lightbulb,
  ListVideo,
  Loader2,
  Maximize2,
  Minimize2,
  Moon,
  NotebookPen,
  Play,
  Printer,
  Radar,
  Radio,
  Search,
  Share2,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Tv,
  WifiOff,
  X,
} from "lucide-react";

import { AiCopilotView } from "@/components/AiCopilotView";
import { AiSettingsModal } from "@/components/AiSettingsModal";
import { BatchWorkspace } from "@/components/BatchWorkspace";
import {
  CommandPaletteModal,
  type CommandPaletteAction,
} from "@/components/CommandPaletteModal";
import { KeyboardShortcutsModal } from "@/components/KeyboardShortcutsModal";
import { LectureTimeline } from "@/components/LectureTimeline";
import {
  NotesScratchpad,
  type NotesScratchpadHandle,
} from "@/components/NotesScratchpad";
import PrintableStudySheet from "@/components/PrintableStudySheet";
import QuoteCardModal, { type QuoteCardData } from "@/components/QuoteCardModal";
import { StudyQuizView } from "@/components/StudyQuizView";
import { StudyRadarView } from "@/components/StudyRadarView";
import { TranscriptSkeleton } from "@/components/TranscriptSkeleton";
import {
  YouTubePlayer,
  type YouTubePlayerHandle,
} from "@/components/YouTubePlayer";
import {
  AI_PROMPT_PRESETS,
  ApiError,
  FALLBACK_TRANSLATION_LANGUAGES,
  analyzeStudyRadar,
  buildAiPromptWithPreset,
  downloadAnkiExport,
  downloadTranscriptExport,
  exportHighlightsMarkdown,
  exportPersonalNotesMarkdown,
  fetchStudyDeck,
  fetchTranscript,
  formatTimestamp,
  translateTranscript,
} from "@/lib/api";
import {
  SAMPLE_TRANSCRIPT_DATA,
  buildSampleTranslatedResponse,
} from "@/lib/sampleTranscript";
import {
  clearHistoryEntries,
  getBookmarksSnapshot,
  getByokSnapshot,
  getHistorySnapshot,
  getNotesSnapshot,
  getServerBookmarksSnapshot,
  getServerByokSnapshot,
  getServerHistorySnapshot,
  getServerNotesSnapshot,
  removeHistoryEntry,
  saveTranscriptToHistory,
  subscribeBookmarks,
  subscribeByok,
  subscribeHistory,
  subscribeNotes,
  toggleBookmarkTimestamp,
} from "@/lib/storage";
import type {
  ChapterItem,
  ExportFormat,
  ExportMode,
  HistoryItem,
  PromptPresetKey,
  StudyDeckResponse,
  TranscriptResponse,
} from "@/types/transcript";

type ViewMode =
  | "timestamped"
  | "chapters"
  | "radar"
  | "study"
  | "copilot"
  | "notes"
  | "paragraph";
type FontSizeOption = "sm" | "md" | "lg";

interface ToastMessage {
  id: number;
  text: string;
  tone?: "success" | "info" | "warning";
}

const SAMPLE_VIDEOS = [
  {
    label: "3Blue1Brown · Neural Networks",
    url: "https://www.youtube.com/watch?v=aircAruvnKk",
  },
  {
    label: "TED · Master Procrastinator",
    url: "https://youtu.be/arj7oStGLkU",
  },
  {
    label: "Python in 1 Hour",
    url: "https://www.youtube.com/watch?v=kqtD5dpn9C8",
  },
  {
    label: "Me at the zoo (Raw ID)",
    url: "jNQXAC9IVRw",
  },
];

const EXPORT_FORMATS: { format: ExportFormat; label: string; hint: string }[] = [
  { format: "txt", label: ".TXT", hint: "Plain text" },
  { format: "srt", label: ".SRT", hint: "Subtitles" },
  { format: "md", label: ".MD", hint: "Markdown" },
  { format: "notion_md", label: "Notion MD", hint: "YAML + embed" },
  { format: "json", label: ".JSON", hint: "Structured" },
];

const THEME_STORAGE_KEY = "tubescript-theme";
const THEME_EVENT = "tubescript-theme-change";

function subscribeToTheme(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(THEME_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(THEME_EVENT, callback);
  };
}

function getThemeSnapshot(): "dark" | "light" {
  return window.localStorage.getItem(THEME_STORAGE_KEY) === "light"
    ? "light"
    : "dark";
}

function getServerThemeSnapshot(): "dark" | "light" {
  return "dark";
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function formatSavedDate(isoString: string): string {
  try {
    const date = new Date(isoString);
    return date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "Recently";
  }
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  const trimmed = query.trim();
  if (!trimmed) {
    return <>{text}</>;
  }

  const regex = new RegExp(`(${escapeRegExp(trimmed)})`, "gi");
  const parts = text.split(regex);
  const lowerQuery = trimmed.toLowerCase();

  return (
    <>
      {parts.map((part, idx) =>
        part.toLowerCase() === lowerQuery ? (
          <mark
            key={idx}
            className="rounded bg-amber-300/80 px-0.5 text-zinc-950 dark:bg-amber-400/30 dark:text-amber-200"
          >
            {part}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        )
      )}
    </>
  );
}

export function TubeScriptApp() {
  const theme = useSyncExternalStore(
    subscribeToTheme,
    getThemeSnapshot,
    getServerThemeSnapshot
  );
  const historyItems = useSyncExternalStore(
    subscribeHistory,
    getHistorySnapshot,
    getServerHistorySnapshot
  );
  const bookmarksMap = useSyncExternalStore(
    subscribeBookmarks,
    getBookmarksSnapshot,
    getServerBookmarksSnapshot
  );
  const byokConfig = useSyncExternalStore(
    subscribeByok,
    getByokSnapshot,
    getServerByokSnapshot
  );
  const notesMap = useSyncExternalStore(
    subscribeNotes,
    getNotesSnapshot,
    getServerNotesSnapshot
  );
  const router = useRouter();
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const [appMode, setAppMode] = useState<"single" | "batch">("single");
  const [detectedPlaylistUrl, setDetectedPlaylistUrl] = useState<
    string | undefined
  >(undefined);
  const [openedFromBatch, setOpenedFromBatch] = useState(false);

  const [inputUrl, setInputUrl] = useState("");
  const [activeUrl, setActiveUrl] = useState("");
  const [transcript, setTranscript] = useState<TranscriptResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSwitchingLang, setIsSwitchingLang] = useState(false);
  const [errorState, setErrorState] = useState<{
    message: string;
    code: string;
  } | null>(null);

  const [viewMode, setViewMode] = useState<ViewMode>("timestamped");
  const [searchQuery, setSearchQuery] = useState("");
  const [highlightsOnly, setHighlightsOnly] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [autoSync, setAutoSync] = useState(true);

  const [dualLanguage, setDualLanguage] = useState(false);
  const [targetLang, setTargetLang] = useState("en");
  const [isTranslating, setIsTranslating] = useState(false);
  const [fontSize, setFontSize] = useState<FontSizeOption>("md");
  const [relaxedSpacing, setRelaxedSpacing] = useState(false);
  const [showTimestamps, setShowTimestamps] = useState(true);
  const [zenMode, setZenMode] = useState(false);
  const [exportMode, setExportMode] = useState<ExportMode>("original");
  const [isLoadingRadar, setIsLoadingRadar] = useState(false);
  const [studyDeck, setStudyDeck] = useState<StudyDeckResponse | null>(null);
  const [isLoadingDeck, setIsLoadingDeck] = useState(false);
  const [deckError, setDeckError] = useState<string | null>(null);

  const [copiedText, setCopiedText] = useState(false);
  const [exportingFmt, setExportingFmt] = useState<ExportFormat | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [promptMenuOpen, setPromptMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [activeQuoteCard, setActiveQuoteCard] = useState<QuoteCardData | null>(null);

  const [currentTime, setCurrentTime] = useState<number>(-1);
  const [steppedSegmentIndex, setSteppedSegmentIndex] = useState<number>(-1);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const playerRef = useRef<YouTubePlayerHandle | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const notesScratchpadRef = useRef<NotesScratchpadHandle | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const promptMenuRef = useRef<HTMLDivElement | null>(null);
  const activeSegmentBtnRef = useRef<HTMLButtonElement | null>(null);
  const segmentButtonRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const pendingScrollRef = useRef<number | null>(null);
  const toastCounterRef = useRef(0);

  const pushToast = useCallback(
    (text: string, tone: ToastMessage["tone"] = "success") => {
      const id = ++toastCounterRef.current;
      setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 2600);
    },
    []
  );

  // Sync <html> dark class with current theme
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
    window.dispatchEvent(new Event(THEME_EVENT));
  };

  // Close popovers on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (exportMenuRef.current && !exportMenuRef.current.contains(target)) {
        setExportMenuOpen(false);
      }
      if (promptMenuRef.current && !promptMenuRef.current.contains(target)) {
        setPromptMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Global keyboard shortcuts handled below derived transcript state & handlers

  const loadTranscript = useCallback(
    async (targetUrl: string, lang?: string, isLanguageChange = false) => {
      const cleaned = targetUrl.trim();
      if (!cleaned) {
        setErrorState({
          code: "INVALID_URL",
          message: "Please enter a YouTube URL or 11-character video ID.",
        });
        return;
      }

      setErrorState(null);
      if (isLanguageChange) {
        setIsSwitchingLang(true);
      } else {
        setIsLoading(true);
        setCurrentTime(-1);
        setSteppedSegmentIndex(-1);
        setSearchQuery("");
        setHighlightsOnly(false);
      }

      try {
        const data = await fetchTranscript(cleaned, lang);
        setTranscript(data);
        setActiveUrl(cleaned);
        setDualLanguage(false);
        setExportMode("original");
        setStudyDeck(null);
        setDeckError(null);
        setTargetLang(data.language_code.startsWith("en") ? "hi" : "en");
        saveTranscriptToHistory(data);
      } catch (err) {
        if (err instanceof ApiError) {
          setErrorState({ code: err.errorCode, message: err.message });
        } else {
          setErrorState({
            code: "NETWORK_ERROR",
            message:
              "Unable to reach the TubeScript backend. Ensure FastAPI is running on port 8000.",
          });
        }
      } finally {
        setIsLoading(false);
        setIsSwitchingLang(false);
      }
    },
    []
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inputUrl.trim();
    if (/youtube\.com\/playlist\?.*list=/i.test(cleaned)) {
      setDetectedPlaylistUrl(cleaned);
      setAppMode("batch");
      return;
    }
    setOpenedFromBatch(false);
    loadTranscript(inputUrl);
  };

  const handleAutoPaste = async () => {
    if (!navigator.clipboard?.readText) {
      pushToast("Clipboard API unavailable in this browser.", "warning");
      return;
    }
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        pushToast("Clipboard is empty.", "warning");
        return;
      }
      setInputUrl(text);
      if (/youtube\.com\/playlist\?.*list=/i.test(text)) {
        setDetectedPlaylistUrl(text);
        setAppMode("batch");
        pushToast("Detected playlist URL — switched to Batch Mode!", "info");
        return;
      }
      setOpenedFromBatch(false);
      await loadTranscript(text);
    } catch {
      pushToast("Clipboard permission denied. Paste manually with Ctrl+V.", "warning");
    }
  };

  const handleSampleClick = (sampleUrl: string) => {
    setInputUrl(sampleUrl);
    loadTranscript(sampleUrl);
  };

  const handleLoadDemoSample = () => {
    setErrorState(null);
    setInputUrl(`https://www.youtube.com/watch?v=${SAMPLE_TRANSCRIPT_DATA.video_id}`);
    setActiveUrl(SAMPLE_TRANSCRIPT_DATA.video_id);
    setTranscript(SAMPLE_TRANSCRIPT_DATA);
    setDualLanguage(false);
    setExportMode("original");
    setStudyDeck(null);
    setDeckError(null);
    setTargetLang("hi");
    setCurrentTime(-1);
    setSearchQuery("");
    setHighlightsOnly(false);
    pushToast("Loaded offline sample transcript for interactive preview.", "info");
  };

  const runTranslation = useCallback(
    async (nextTargetLang: string) => {
      if (!transcript) return;
      setTargetLang(nextTargetLang);

      if (transcript.source_engine === "sample-demo") {
        const translatedSample = buildSampleTranslatedResponse(
          transcript,
          nextTargetLang
        );
        setTranscript(translatedSample);
        setDualLanguage(true);
        setViewMode("timestamped");
        pushToast(
          `Dual language enabled (${translatedSample.translated_language})`,
          "info"
        );
        return;
      }

      setIsTranslating(true);
      try {
        const updated = await translateTranscript(
          activeUrl || transcript.video_id,
          nextTargetLang,
          transcript.language_code
        );
        setTranscript(updated);
        setDualLanguage(true);
        setViewMode("timestamped");
        if (updated.translation_error) {
          pushToast(updated.translation_error, "warning");
        } else {
          pushToast(
            `Translated to ${updated.translated_language || nextTargetLang}!`
          );
        }
      } catch (err) {
        if (err instanceof ApiError) {
          pushToast(err.message, "warning");
        } else {
          pushToast("Translation request failed.", "warning");
        }
      } finally {
        setIsTranslating(false);
      }
    },
    [transcript, activeUrl, pushToast]
  );

  const handleToggleDualLanguage = () => {
    if (!transcript) return;
    if (dualLanguage) {
      setDualLanguage(false);
      return;
    }
    const desired =
      targetLang || (transcript.language_code.startsWith("en") ? "hi" : "en");
    if (
      transcript.translated_segments &&
      transcript.translated_segments.length > 0 &&
      transcript.translated_language_code?.toLowerCase() === desired.toLowerCase()
    ) {
      setDualLanguage(true);
      setViewMode("timestamped");
      return;
    }
    runTranslation(desired);
  };

  const handleLanguageChange = (langCode: string) => {
    if (!transcript) return;
    loadTranscript(activeUrl || transcript.video_id, langCode, true);
  };

  const handleSeek = (seconds: number) => {
    playerRef.current?.seekTo(seconds);
    setCurrentTime(seconds);
  };

  const handleSeekAndScroll = (seconds: number) => {
    handleSeek(seconds);
    if (!transcript || transcript.segments.length === 0) return;

    let targetIdx = transcript.segments.findIndex((seg) => seg.start >= seconds);
    if (targetIdx === -1) targetIdx = transcript.segments.length - 1;
    else if (targetIdx > 0 && transcript.segments[targetIdx].start - seconds > 2) {
      targetIdx -= 1;
    }

    if (viewMode === "timestamped" && !highlightsOnly) {
      window.requestAnimationFrame(() => {
        segmentButtonRefs.current[targetIdx]?.scrollIntoView({
          block: "center",
          behavior: "smooth",
        });
      });
    } else {
      pendingScrollRef.current = targetIdx;
      setHighlightsOnly(false);
      setViewMode("timestamped");
    }
  };

  const handleSelectRadarTab = async () => {
    setViewMode("radar");
    if (!transcript || transcript.study_radar || isLoadingRadar) {
      return;
    }
    setIsLoadingRadar(true);
    try {
      const radar = await analyzeStudyRadar(transcript.segments);
      setTranscript((prev) => (prev ? { ...prev, study_radar: radar } : prev));
    } catch {
      // Keep UI graceful if backend unavailable
    } finally {
      setIsLoadingRadar(false);
    }
  };

  const handleSelectStudyTab = async (forceRefresh = false) => {
    setViewMode("study");
    if (!transcript || isLoadingDeck) return;
    if (studyDeck && studyDeck.video_id === transcript.video_id && !forceRefresh) {
      return;
    }
    setIsLoadingDeck(true);
    setDeckError(null);
    try {
      const deck = await fetchStudyDeck(transcript);
      setStudyDeck(deck);
    } catch (err) {
      setDeckError(
        err instanceof ApiError
          ? err.message
          : "Failed to generate flashcards & quiz."
      );
    } finally {
      setIsLoadingDeck(false);
    }
  };

  const handleJumpToChapter = (chapter: ChapterItem) => {
    if (!transcript) return;
    handleSeek(chapter.start_time);

    let targetIdx = chapter.segment_indices[0];
    if (targetIdx === undefined) {
      targetIdx = transcript.segments.findIndex(
        (seg) => seg.start >= chapter.start_time
      );
      if (targetIdx === -1) targetIdx = 0;
    }

    if (viewMode === "timestamped" && !highlightsOnly && !searchQuery) {
      window.requestAnimationFrame(() => {
        segmentButtonRefs.current[targetIdx]?.scrollIntoView({
          block: "start",
          behavior: "smooth",
        });
      });
    } else {
      pendingScrollRef.current = targetIdx;
      setHighlightsOnly(false);
      setSearchQuery("");
      setViewMode("timestamped");
    }
  };

  const handleCopyPlain = async () => {
    if (!transcript) return;
    const translatedSegs = transcript.translated_segments || [];
    const content =
      dualLanguage && translatedSegs.length > 0 && viewMode === "timestamped"
        ? transcript.segments
            .map((seg, idx) => {
              const trans = translatedSegs[idx];
              return `[${formatTimestamp(seg.start)}]\n${transcript.language_code}: ${seg.text}\n${
                transcript.translated_language_code || targetLang
              }: ${trans?.text || ""}`;
            })
            .join("\n\n")
        : viewMode === "paragraph"
        ? transcript.paragraph_text
        : transcript.segments
            .map((seg) => `[${formatTimestamp(seg.start)}] ${seg.text}`)
            .join("\n");

    try {
      await navigator.clipboard.writeText(content);
      setCopiedText(true);
      pushToast("Transcript copied to clipboard!");
      window.setTimeout(() => setCopiedText(false), 1800);
    } catch {
      pushToast("Unable to access clipboard.", "warning");
    }
  };

  const handleCopyPromptPreset = async (presetKey: PromptPresetKey) => {
    if (!transcript) return;
    const presetLabel =
      AI_PROMPT_PRESETS.find((p) => p.key === presetKey)?.label || "AI Prompt";
    const prompt = buildAiPromptWithPreset(transcript, presetKey);
    try {
      await navigator.clipboard.writeText(prompt);
      setPromptMenuOpen(false);
      pushToast(`Copied "${presetLabel}" prompt + transcript!`);
    } catch {
      pushToast("Unable to access clipboard.", "warning");
    }
  };

  const handleExport = async (fmt: ExportFormat) => {
    if (!transcript) return;
    setExportingFmt(fmt);
    setExportMenuOpen(false);
    setErrorState(null);
    try {
      await downloadTranscriptExport(transcript, fmt, exportMode);
      pushToast(
        `Exported ${exportMode !== "original" ? `${exportMode} ` : ""}.${fmt.toUpperCase()} file!`
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorState({ code: err.errorCode, message: err.message });
      } else {
        pushToast("Failed to export transcript.", "warning");
      }
    } finally {
      setExportingFmt(null);
    }
  };

  const handleToggleStar = (startSeconds: number) => {
    if (!transcript) return;
    const added = toggleBookmarkTimestamp(transcript.video_id, startSeconds);
    pushToast(
      added ? "Saved highlight bookmark" : "Removed highlight bookmark",
      "info"
    );
  };

  const handleRestoreHistory = (item: HistoryItem) => {
    setErrorState(null);
    setTranscript(item.data);
    setInputUrl(`https://www.youtube.com/watch?v=${item.video_id}`);
    setActiveUrl(item.video_id);
    setDualLanguage(false);
    setExportMode("original");
    setStudyDeck(null);
    setDeckError(null);
    setSearchQuery("");
    setHighlightsOnly(false);
    setCurrentTime(-1);
    setHistoryOpen(false);
    pushToast(`Restored "${item.title}" from local history`, "info");
  };

  const handleKeywordClick = (keyword: string) => {
    setSearchQuery((prev) =>
      prev.trim().toLowerCase() === keyword.toLowerCase() ? "" : keyword
    );
  };

  const starredTimestampSet = useMemo(() => {
    if (!transcript) return new Set<number>();
    return new Set(bookmarksMap[transcript.video_id] || []);
  }, [transcript, bookmarksMap]);

  const starredSegments = useMemo(() => {
    if (!transcript) return [];
    return transcript.segments.filter((seg) =>
      starredTimestampSet.has(seg.start)
    );
  }, [transcript, starredTimestampSet]);

  const translationOptions = useMemo(() => {
    const fromApi = transcript?.translation_languages || [];
    return fromApi.length > 0 ? fromApi : FALLBACK_TRANSLATION_LANGUAGES;
  }, [transcript]);

  const hasTranslation = Boolean(
    transcript?.translated_segments && transcript.translated_segments.length > 0
  );

  const filteredSegments = useMemo(() => {
    if (!transcript) return [];
    const q = searchQuery.trim().toLowerCase();
    const translatedSegs = transcript.translated_segments || [];
    return transcript.segments.filter((seg, idx) => {
      if (highlightsOnly && !starredTimestampSet.has(seg.start)) return false;
      if (q) {
        const inOrig = seg.text.toLowerCase().includes(q);
        const inTrans =
          dualLanguage &&
          (translatedSegs[idx]?.text || "").toLowerCase().includes(q);
        if (!inOrig && !inTrans) return false;
      }
      return true;
    });
  }, [transcript, searchQuery, highlightsOnly, starredTimestampSet, dualLanguage]);

  const textSizeClass =
    fontSize === "sm"
      ? "text-xs sm:text-[13px]"
      : fontSize === "lg"
      ? "text-base sm:text-[17px]"
      : "text-sm sm:text-[15px]";

  const lineSpacingClass = relaxedSpacing ? "leading-loose" : "leading-relaxed";

  const totalMatches = useMemo(() => {
    if (!transcript) return 0;
    const q = searchQuery.trim();
    if (!q) return 0;
    const regex = new RegExp(escapeRegExp(q), "gi");
    const source =
      viewMode === "paragraph"
        ? transcript.paragraph_text
        : filteredSegments.map((s) => s.text).join("\n");
    return source.match(regex)?.length ?? 0;
  }, [transcript, searchQuery, viewMode, filteredSegments]);

  const paragraphs = useMemo(() => {
    if (!transcript?.paragraph_text) return [];
    return transcript.paragraph_text
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
  }, [transcript]);

  const activeSegmentIndex = useMemo(() => {
    if (!transcript || currentTime < 0) return -1;
    for (let i = transcript.segments.length - 1; i >= 0; i--) {
      if (currentTime >= transcript.segments[i].start) {
        return i;
      }
    }
    return -1;
  }, [transcript, currentTime]);

  // Smoothly scroll the active spoken line into view when Auto-Sync is enabled
  useEffect(() => {
    if (!autoSync || activeSegmentIndex < 0 || viewMode !== "timestamped") {
      return;
    }
    activeSegmentBtnRef.current?.scrollIntoView({
      block: "nearest",
      behavior: "smooth",
    });
  }, [activeSegmentIndex, autoSync, viewMode]);

  // Scroll transcript to exact chapter start segment after switching view/filters
  useEffect(() => {
    if (viewMode !== "timestamped" || pendingScrollRef.current === null) {
      return;
    }
    const targetIdx = pendingScrollRef.current;
    pendingScrollRef.current = null;
    const rafId = window.requestAnimationFrame(() => {
      segmentButtonRefs.current[targetIdx]?.scrollIntoView({
        block: "start",
        behavior: "smooth",
      });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [viewMode, highlightsOnly, searchQuery]);

  const chapters = useMemo(() => transcript?.auto_chapters ?? [], [transcript]);

  const activeChapterIndex = useMemo(() => {
    if (!chapters.length || currentTime < 0) return -1;
    for (let i = chapters.length - 1; i >= 0; i--) {
      if (currentTime >= chapters[i].start_time) {
        return i;
      }
    }
    return -1;
  }, [chapters, currentTime]);

  const openQuoteCard = useCallback(
    (quote: string, startSeconds: number) => {
      if (!transcript) return;
      setActiveQuoteCard({
        quote,
        startSeconds,
        videoTitle: transcript.title,
        channelName: transcript.channel_name,
        videoId: transcript.video_id,
      });
    },
    [transcript]
  );

  const handlePrintStudySheet = useCallback(() => {
    setExportMenuOpen(false);
    window.setTimeout(() => {
      window.print();
    }, 60);
  }, []);

  const currentVideoNote = transcript ? notesMap[transcript.video_id] || "" : "";

  const getLivePlayerTimeSeconds = useCallback(() => {
    const live = playerRef.current?.getCurrentTime() ?? 0;
    if (live > 0) return live;
    return Math.max(0, currentTime);
  }, [currentTime]);

  const handleStepSegment = useCallback(
    (delta: 1 | -1) => {
      if (!transcript || transcript.segments.length === 0) return;
      const baseIdx =
        steppedSegmentIndex >= 0
          ? steppedSegmentIndex
          : activeSegmentIndex >= 0
          ? activeSegmentIndex
          : delta > 0
          ? -1
          : 1;
      const nextIdx = Math.max(
        0,
        Math.min(transcript.segments.length - 1, baseIdx + delta)
      );
      const targetSeg = transcript.segments[nextIdx];
      if (!targetSeg) return;

      setSteppedSegmentIndex(nextIdx);
      playerRef.current?.seekTo(targetSeg.start);
      setCurrentTime(targetSeg.start);
      if (viewMode !== "timestamped") {
        pendingScrollRef.current = nextIdx;
        setHighlightsOnly(false);
        setViewMode("timestamped");
      } else {
        window.requestAnimationFrame(() => {
          segmentButtonRefs.current[nextIdx]?.scrollIntoView({
            block: "center",
            behavior: "smooth",
          });
        });
      }
    },
    [transcript, steppedSegmentIndex, activeSegmentIndex, viewMode]
  );

  const handleExportAnkiCommand = async () => {
    if (!transcript) return;
    try {
      const deck =
        studyDeck && studyDeck.video_id === transcript.video_id
          ? studyDeck
          : await fetchStudyDeck(transcript);
      setStudyDeck(deck);
      await downloadAnkiExport(deck.video_id, deck.title, deck.flashcards);
      pushToast(`Exported ${deck.flashcards.length} Anki flashcards (.csv)!`);
    } catch {
      pushToast("Failed to export Anki flashcards.", "warning");
    }
  };

  // Global Power-User Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const keyLower = event.key.toLowerCase();

      // Ctrl+K / Cmd+K opens Command Palette from anywhere
      if ((event.metaKey || event.ctrlKey) && keyLower === "k") {
        event.preventDefault();
        setShortcutsOpen(false);
        setCommandPaletteOpen((prev) => !prev);
        return;
      }

      // Alt+T inserts live player timestamp into My Notes while watching a video
      if (event.altKey && keyLower === "t" && transcript) {
        event.preventDefault();
        const seconds = getLivePlayerTimeSeconds();
        if (viewMode !== "notes") {
          setViewMode("notes");
          window.requestAnimationFrame(() => {
            notesScratchpadRef.current?.insertTimestampMarker(seconds);
          });
        } else {
          notesScratchpadRef.current?.insertTimestampMarker(seconds);
        }
        return;
      }

      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;

      if (event.key === "Escape") {
        if (
          commandPaletteOpen ||
          shortcutsOpen ||
          activeQuoteCard ||
          exportMenuOpen ||
          promptMenuOpen ||
          historyOpen ||
          aiSettingsOpen
        ) {
          setCommandPaletteOpen(false);
          setShortcutsOpen(false);
          setActiveQuoteCard(null);
          setExportMenuOpen(false);
          setPromptMenuOpen(false);
          setHistoryOpen(false);
          setAiSettingsOpen(false);
          return;
        }
        if (zenMode) {
          setZenMode(false);
          return;
        }
        if (searchQuery) {
          setSearchQuery("");
          searchInputRef.current?.blur();
        }
        return;
      }

      if (isTyping || commandPaletteOpen) {
        return;
      }

      if (event.key === "?" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        if (transcript) {
          searchInputRef.current?.focus();
        } else {
          setAppMode("single");
          urlInputRef.current?.focus();
        }
        return;
      }

      if (!transcript || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      if (keyLower === "j") {
        event.preventDefault();
        handleStepSegment(1);
        return;
      }

      if (keyLower === "k") {
        event.preventDefault();
        handleStepSegment(-1);
        return;
      }

      if (keyLower === "b") {
        event.preventDefault();
        const targetIdx =
          steppedSegmentIndex >= 0
            ? steppedSegmentIndex
            : activeSegmentIndex >= 0
            ? activeSegmentIndex
            : 0;
        const seg = transcript.segments[targetIdx];
        if (!seg) return;
        const added = toggleBookmarkTimestamp(transcript.video_id, seg.start);
        pushToast(
          added
            ? `Bookmarked [${formatTimestamp(seg.start)}]`
            : `Removed bookmark [${formatTimestamp(seg.start)}]`,
          "info"
        );
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    transcript,
    viewMode,
    getLivePlayerTimeSeconds,
    commandPaletteOpen,
    shortcutsOpen,
    activeQuoteCard,
    exportMenuOpen,
    promptMenuOpen,
    historyOpen,
    aiSettingsOpen,
    zenMode,
    searchQuery,
    handleStepSegment,
    steppedSegmentIndex,
    activeSegmentIndex,
    pushToast,
  ]);

  const buildCommandActions = (): CommandPaletteAction[] => {
    const list: CommandPaletteAction[] = [
      {
        id: "cmd-paste-url",
        label: "Paste & Extract New YouTube URL",
        hint: "Focus URL bar or extract clipboard link",
        group: "Workspace",
        icon: <ClipboardPaste className="h-3.5 w-3.5" />,
        keywords: "url youtube extract new paste input",
      },
      {
        id: "cmd-toggle-theme",
        label: `Switch to ${theme === "dark" ? "Light" : "Dark"} Theme`,
        hint: "Toggle workspace appearance",
        group: "Workspace",
        icon: theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />,
        keywords: "theme dark light mode appearance",
      },
      {
        id: "cmd-history",
        label: "Open Local History",
        hint: `${historyItems.length} saved transcript${historyItems.length === 1 ? "" : "s"}`,
        group: "Workspace",
        icon: <History className="h-3.5 w-3.5" />,
        keywords: "history recent saved videos",
      },
      {
        id: "cmd-batch",
        label: appMode === "batch" ? "Switch to Single Video Mode" : "Open Playlist / Batch Mode",
        hint: "Extract up to 15 playlist videos concurrently",
        group: "Workspace",
        icon: <FolderKanban className="h-3.5 w-3.5" />,
        keywords: "playlist batch bulk extract",
      },
      {
        id: "cmd-byok",
        label: "Configure AI API Key (BYOK)",
        hint: "Gemini, Groq, or OpenAI key settings",
        group: "Workspace",
        icon: <KeyRound className="h-3.5 w-3.5" />,
        keywords: "ai key gemini groq openai settings byok",
      },
      {
        id: "cmd-developers",
        label: "Open Developer API Playground",
        hint: "Interactive REST tester, Swagger UI & code snippets",
        group: "Workspace",
        icon: <Code2 className="h-3.5 w-3.5" />,
        keywords: "api developer docs swagger playground",
      },
      {
        id: "cmd-shortcuts",
        label: "Show Keyboard Shortcuts",
        hint: "View all navigation & study hotkeys",
        group: "Workspace",
        shortcut: "?",
        icon: <Keyboard className="h-3.5 w-3.5" />,
        keywords: "keyboard shortcuts hotkeys help cheatsheet",
      },
    ];

    if (transcript) {
      list.push(
        {
          id: "view-timestamped",
          label: "Switch Tab: Timestamped Transcript",
          group: "Views & Tools",
          icon: <ListVideo className="h-3.5 w-3.5" />,
          keywords: "tab view timestamped segments",
        },
        {
          id: "view-chapters",
          label: "Switch Tab: Chapters",
          hint: `${chapters.length} chapters`,
          group: "Views & Tools",
          icon: <Bookmark className="h-3.5 w-3.5" />,
          keywords: "tab view chapters outline",
        },
        {
          id: "view-radar",
          label: "Switch Tab: Study Radar",
          hint: "Entities, formulas, questions & definitions",
          group: "Views & Tools",
          icon: <Radar className="h-3.5 w-3.5" />,
          keywords: "tab view study radar technical concepts",
        },
        {
          id: "view-study",
          label: "Switch Tab: Study & Quiz",
          hint: "Active recall flashcards & MCQ quiz",
          group: "Views & Tools",
          icon: <GraduationCap className="h-3.5 w-3.5" />,
          keywords: "tab view flashcards quiz anki study",
        },
        {
          id: "view-copilot",
          label: "Switch Tab: AI Copilot",
          hint: "Streaming Cornell notes & grounded chat",
          group: "Views & Tools",
          icon: <Bot className="h-3.5 w-3.5" />,
          keywords: "tab view ai copilot chat summary",
        },
        {
          id: "view-notes",
          label: "Switch Tab: My Notes Scratchpad",
          hint: "Personal timestamped Markdown study notes",
          group: "Views & Tools",
          icon: <NotebookPen className="h-3.5 w-3.5" />,
          keywords: "tab view my notes scratchpad markdown",
        },
        {
          id: "view-paragraph",
          label: "Switch Tab: Clean Paragraph",
          group: "Views & Tools",
          icon: <AlignLeft className="h-3.5 w-3.5" />,
          keywords: "tab view clean prose paragraph reader",
        },
        {
          id: "tool-insert-timestamp",
          label: "Insert Current Timestamp into My Notes",
          hint: `Stamp [${formatTimestamp(Math.max(0, currentTime))}]`,
          group: "Views & Tools",
          shortcut: "Alt+T",
          icon: <Clock className="h-3.5 w-3.5" />,
          keywords: "insert timestamp marker note",
        },
        {
          id: "tool-zen-reader",
          label: zenMode ? "Exit Zen Reader Mode" : "Enter Zen Reader Mode",
          hint: "Distraction-free full-width reading",
          group: "Views & Tools",
          icon: zenMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />,
          keywords: "zen reader distraction free focus",
        },
        {
          id: "tool-dual-lang",
          label: dualLanguage ? "Disable Dual Language View" : "Enable Dual Language View",
          group: "Views & Tools",
          icon: <Languages className="h-3.5 w-3.5" />,
          keywords: "dual language translate bilingual compare",
        },
        {
          id: "export-txt",
          label: "Export Transcript as .TXT",
          group: "Export",
          icon: <Download className="h-3.5 w-3.5" />,
          keywords: "export download txt plain text",
        },
        {
          id: "export-srt",
          label: "Export Subtitles as .SRT",
          group: "Export",
          icon: <Download className="h-3.5 w-3.5" />,
          keywords: "export download srt captions subtitles",
        },
        {
          id: "export-md",
          label: "Export Transcript as .MD",
          group: "Export",
          icon: <Download className="h-3.5 w-3.5" />,
          keywords: "export download md markdown",
        },
        {
          id: "export-notion-md",
          label: "Export Notion-Ready Markdown (.md)",
          hint: "YAML frontmatter + embed + takeaways",
          group: "Export",
          icon: <Download className="h-3.5 w-3.5" />,
          keywords: "export download notion markdown frontmatter",
        },
        {
          id: "export-json",
          label: "Export Transcript as .JSON",
          group: "Export",
          icon: <Download className="h-3.5 w-3.5" />,
          keywords: "export download json structured",
        },
        {
          id: "export-anki",
          label: "Export Anki Flashcards (.CSV)",
          group: "Export",
          icon: <GraduationCap className="h-3.5 w-3.5" />,
          keywords: "export anki csv flashcards deck",
        },
        {
          id: "export-pdf",
          label: "Export PDF Study Sheet (Print)",
          group: "Export",
          icon: <Printer className="h-3.5 w-3.5" />,
          keywords: "export pdf print study handout",
        },
        {
          id: "export-notes-md",
          label: "Export Personal Notes (.MD)",
          group: "Export",
          icon: <NotebookPen className="h-3.5 w-3.5" />,
          keywords: "export notes markdown personal",
        }
      );

      chapters.forEach((ch, idx) => {
        list.push({
          id: `chapter-${idx}`,
          label: `Chapter ${idx + 1}: ${ch.title}`,
          hint: `Jump to ${formatTimestamp(ch.start_time)}`,
          group: "Chapters",
          icon: <Play className="h-3.5 w-3.5" />,
          keywords: `chapter jump seek ${ch.title}`,
        });
      });
    }

    return list;
  };

  const handleExecuteCommand = (actionId: string) => {
    if (actionId === "cmd-paste-url") {
      setAppMode("single");
      if (transcript) {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      window.requestAnimationFrame(() => urlInputRef.current?.focus());
      return;
    }
    if (actionId === "cmd-toggle-theme") {
      toggleTheme();
      return;
    }
    if (actionId === "cmd-history") {
      setHistoryOpen(true);
      return;
    }
    if (actionId === "cmd-batch") {
      setAppMode(appMode === "batch" ? "single" : "batch");
      return;
    }
    if (actionId === "cmd-byok") {
      setAiSettingsOpen(true);
      return;
    }
    if (actionId === "cmd-developers") {
      router.push("/developers");
      return;
    }
    if (actionId === "cmd-shortcuts") {
      setShortcutsOpen(true);
      return;
    }

    if (!transcript) return;

    if (actionId === "view-timestamped") setViewMode("timestamped");
    else if (actionId === "view-chapters") setViewMode("chapters");
    else if (actionId === "view-radar") handleSelectRadarTab();
    else if (actionId === "view-study") handleSelectStudyTab(false);
    else if (actionId === "view-copilot") setViewMode("copilot");
    else if (actionId === "view-notes") {
      setViewMode("notes");
      window.requestAnimationFrame(() =>
        notesScratchpadRef.current?.focusEditor()
      );
    } else if (actionId === "view-paragraph") setViewMode("paragraph");
    else if (actionId === "tool-insert-timestamp") {
      const seconds = getLivePlayerTimeSeconds();
      setViewMode("notes");
      window.requestAnimationFrame(() => {
        notesScratchpadRef.current?.insertTimestampMarker(seconds);
      });
    } else if (actionId === "tool-zen-reader") setZenMode((prev) => !prev);
    else if (actionId === "tool-dual-lang") handleToggleDualLanguage();
    else if (actionId === "export-txt") handleExport("txt");
    else if (actionId === "export-srt") handleExport("srt");
    else if (actionId === "export-md") handleExport("md");
    else if (actionId === "export-notion-md") handleExport("notion_md");
    else if (actionId === "export-json") handleExport("json");
    else if (actionId === "export-anki") handleExportAnkiCommand();
    else if (actionId === "export-pdf") handlePrintStudySheet();
    else if (actionId === "export-notes-md") {
      exportPersonalNotesMarkdown(transcript, currentVideoNote);
      pushToast("Exported personal notes (.md)!");
    } else if (actionId.startsWith("chapter-")) {
      const idx = Number.parseInt(actionId.slice("chapter-".length), 10);
      const ch = chapters[idx];
      if (ch) handleJumpToChapter(ch);
    }
  };

  return (
    <>
    <div className="no-print min-h-screen overflow-x-hidden bg-zinc-50 text-zinc-900 transition-colors duration-200 dark:bg-[#09090b] dark:text-zinc-100">
      {/* Subtle ambient top glow in dark mode */}
      <div className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-72 bg-gradient-to-b from-rose-500/10 via-transparent to-transparent opacity-0 dark:opacity-100" />

      {/* Top Navigation */}
      <header
        className={`sticky top-0 z-30 border-b border-zinc-200/80 bg-white/80 backdrop-blur-md dark:border-zinc-800/80 dark:bg-[#09090b]/80 ${
          zenMode ? "hidden" : ""
        }`}
      >
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-rose-500 to-red-600 text-white shadow-sm shadow-rose-500/25">
              <FileText className="h-4 w-4" />
            </div>
            <span className="truncate text-sm font-semibold tracking-tight sm:text-base">
              TubeScript
            </span>
            <span className="hidden rounded-full border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 lg:inline-flex dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
              Pro Transcript Studio
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Open Command Palette (Ctrl+K)"
              title="Open Command Palette (Ctrl+K)"
              className="inline-flex h-8 w-8 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-medium text-zinc-700 transition-all hover:border-zinc-300 hover:bg-zinc-100 active:scale-95 sm:h-9 sm:w-auto sm:px-2.5 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
            >
              <Command className="h-3.5 w-3.5 text-rose-500" />
              <span className="hidden md:inline text-zinc-500 dark:text-zinc-400">
                Commands
              </span>
              <kbd className="hidden rounded border border-zinc-200 bg-zinc-100 px-1 py-0.2 font-mono text-[10px] text-zinc-500 sm:inline-block dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              aria-label="Keyboard Shortcuts (?)"
              title="Keyboard Shortcuts (?)"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 transition-all hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 active:scale-95 sm:h-9 sm:w-9 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <Keyboard className="h-3.5 w-3.5" />
            </button>

            <Link
              href="/developers"
              aria-label="Developer API Playground"
              title="Developer API Playground"
              className="inline-flex h-8 w-8 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-medium text-zinc-700 transition-all hover:border-zinc-300 hover:bg-zinc-100 active:scale-95 sm:h-9 sm:w-auto sm:px-3 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
            >
              <Code2 className="h-3.5 w-3.5 text-indigo-500" />
              <span className="hidden sm:inline">API</span>
            </Link>

            <button
              type="button"
              onClick={() => setAiSettingsOpen(true)}
              aria-label="Configure AI API Key"
              title="Configure AI API Key"
              className={`inline-flex h-8 w-8 items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition-all active:scale-95 sm:h-9 sm:w-auto sm:px-3 ${
                byokConfig.apiKey
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {byokConfig.apiKey
                  ? `AI: ${byokConfig.provider.toUpperCase()}`
                  : "AI Key"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              aria-label="Open Transcript History"
              title="Open Transcript History"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2 text-xs font-medium text-zinc-700 transition-all hover:border-zinc-300 hover:bg-zinc-100 active:scale-95 sm:h-9 sm:px-3 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
            >
              <History className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">History</span>
              {historyItems.length > 0 && (
                <span className="rounded-full bg-rose-500/15 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                  {historyItems.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === "dark"
                  ? "Switch to light mode"
                  : "Switch to dark mode"
              }
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 transition-all hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 active:scale-95 sm:h-9 sm:w-9 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:py-10">
        {/* Hero Input Section */}
        <section
          className={`mx-auto transition-all duration-300 ${
            zenMode ? "hidden" : ""
          } ${
            appMode === "batch" || transcript || isLoading
              ? "max-w-7xl mb-6"
              : "max-w-3xl py-8 sm:py-14"
          }`}
        >
          {/* Single Video | Playlist / Batch Mode Switcher */}
          <div
            className={`mb-5 flex ${
              appMode === "batch" || transcript || isLoading
                ? "justify-start"
                : "justify-center"
            }`}
          >
            <div className="inline-flex rounded-xl border border-zinc-200 bg-white p-1 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
              <button
                type="button"
                onClick={() => setAppMode("single")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  appMode === "single"
                    ? "bg-rose-600 text-white shadow-xs"
                    : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                }`}
              >
                <Play className="h-3 w-3 fill-current" />
                Single Video
              </button>
              <button
                type="button"
                onClick={() => setAppMode("batch")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  appMode === "batch"
                    ? "bg-rose-600 text-white shadow-xs"
                    : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                }`}
              >
                <FolderKanban className="h-3.5 w-3.5" />
                Playlist / Batch
              </button>
            </div>
          </div>

          {appMode === "single" && (
            <>
              {!transcript && !isLoading && (
                <div className="mb-8 text-center">
                  <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-rose-500/20 bg-rose-500/10 px-3 py-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                    <Sparkles className="h-3.5 w-3.5" />
                    3-Tier Resilient Extraction + Smart NLP Insights
                  </div>
                  <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">
                    Turn any YouTube video into{" "}
                    <span className="bg-gradient-to-r from-rose-500 to-orange-500 bg-clip-text text-transparent">
                      searchable study notes
                    </span>
                  </h1>
                  <p className="mx-auto mt-3 max-w-xl text-sm text-zinc-600 sm:text-base dark:text-zinc-400">
                    Extract clean transcripts, bilingual side-by-side views,
                    auto-chapters, and AI-ready study prompts in one click.
                  </p>
                </div>
              )}

              <form onSubmit={handleSubmit} className="relative">
                <div className="flex flex-col gap-2 rounded-2xl border border-zinc-200 bg-white p-2 shadow-sm transition-all focus-within:border-rose-500/60 focus-within:ring-2 focus-within:ring-rose-500/15 sm:flex-row sm:items-center dark:border-zinc-800 dark:bg-zinc-900/90 dark:shadow-lg dark:shadow-black/20">
                  <div className="relative flex flex-1 items-center">
                    <Search className="pointer-events-none ml-3 h-4 w-4 shrink-0 text-zinc-400" />
                    <input
                      ref={urlInputRef}
                      type="text"
                      value={inputUrl}
                      onChange={(e) => setInputUrl(e.target.value)}
                      placeholder="Paste YouTube URL (watch, youtu.be, shorts, embed, playlist) or 11-char ID..."
                      className="w-full bg-transparent px-3 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none dark:text-zinc-100 dark:placeholder:text-zinc-500"
                      aria-label="YouTube URL or Video ID"
                    />
                    {inputUrl && (
                      <button
                        type="button"
                        onClick={() => setInputUrl("")}
                        aria-label="Clear URL input"
                        className="mr-1 rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2 border-t border-zinc-100 pt-2 sm:border-t-0 sm:pt-0 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={handleAutoPaste}
                      disabled={isLoading}
                      title="Paste from clipboard and extract"
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-xs font-medium text-zinc-700 transition-all hover:bg-zinc-100 active:scale-[0.98] disabled:opacity-50 sm:flex-initial dark:border-zinc-700/80 dark:bg-zinc-800/80 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5" />
                      <span>Auto-Paste</span>
                    </button>

                    <button
                      type="submit"
                      disabled={isLoading || !inputUrl.trim()}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-rose-600/20 transition-all hover:bg-rose-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-initial"
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Extracting...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>Extract</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </form>

              {/* Automatic Playlist Detection Banner */}
              {/[?&]list=([A-Za-z0-9_-]{10,})/i.test(inputUrl) && (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2 text-xs text-indigo-800 dark:text-indigo-200">
                  <span className="font-medium">
                    Playlist detected in URL! Extract up to 15 videos in one
                    batch.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDetectedPlaylistUrl(inputUrl.trim());
                      setAppMode("batch");
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 font-semibold text-white transition-colors hover:bg-indigo-500"
                  >
                    <FolderKanban className="h-3 w-3" />
                    Open in Batch Mode
                  </button>
                </div>
              )}

              {/* Sample Video Pills */}
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <span className="text-xs font-medium text-zinc-500">
                  Try a sample:
                </span>
                {SAMPLE_VIDEOS.map((sample) => (
                  <button
                    key={sample.url}
                    type="button"
                    disabled={isLoading}
                    onClick={() => {
                      setOpenedFromBatch(false);
                      handleSampleClick(sample.url);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-700 transition-all hover:border-rose-500/40 hover:bg-rose-50/60 hover:text-rose-700 active:scale-95 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-300 dark:hover:border-rose-500/40 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
                  >
                    <Play className="h-2.5 w-2.5 fill-current" />
                    {sample.label}
                  </button>
                ))}
              </div>
            </>
          )}

          {/* Error / Graceful Rate-Limit UX */}
          {appMode === "single" && errorState && (
            <div
              role="alert"
              className="mt-4 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-800 dark:text-red-200"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  {errorState.code === "RATE_LIMITED" ? (
                    <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
                  )}
                  <div className="space-y-2">
                    <p className="font-medium">{errorState.message}</p>
                    {errorState.code === "RATE_LIMITED" && (
                      <div className="space-y-2 text-xs text-red-700/90 dark:text-red-200/80">
                        <p>
                          YouTube occasionally throttles shared or cloud IPs
                          across all 3 extractors. You can switch networks, set{" "}
                          <code className="rounded bg-red-500/15 px-1 py-0.5 font-mono">
                            YOUTUBE_PROXY_URL
                          </code>{" "}
                          in{" "}
                          <code className="rounded bg-red-500/15 px-1 py-0.5 font-mono">
                            backend/.env
                          </code>
                          , or inspect every TubeScript feature immediately using
                          the built-in demo:
                        </p>
                        <button
                          type="button"
                          onClick={handleLoadDemoSample}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-rose-500 active:scale-95"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          Load Sample Transcript
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setErrorState(null)}
                  aria-label="Dismiss error"
                  className="rounded p-1 text-red-500/80 transition-colors hover:bg-red-500/15 hover:text-red-600 dark:hover:text-red-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Playlist / Batch Workspace (kept mounted so progress persists across mode switches) */}
        <div className={appMode === "batch" && !zenMode ? "" : "hidden"}>
          <BatchWorkspace
            initialPlaylistUrl={detectedPlaylistUrl}
            onNotify={pushToast}
            onOpenTranscript={(data) => {
              setErrorState(null);
              setTranscript(data);
              setInputUrl(`https://www.youtube.com/watch?v=${data.video_id}`);
              setActiveUrl(data.video_id);
              setDualLanguage(false);
              setExportMode("original");
              setStudyDeck(null);
              setDeckError(null);
              setSearchQuery("");
              setHighlightsOnly(false);
              setCurrentTime(-1);
              setOpenedFromBatch(true);
              setAppMode("single");
              saveTranscriptToHistory(data);
              pushToast(`Opened "${data.title}" in Studio`, "info");
            }}
          />
        </div>

        {/* Loading Skeleton */}
        {appMode === "single" && isLoading && <TranscriptSkeleton />}

        {/* Back to Batch Queue Banner */}
        {appMode === "single" && !isLoading && transcript && openedFromBatch && !zenMode && (
          <div className="mb-4">
            <button
              type="button"
              onClick={() => setAppMode("batch")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 shadow-xs transition-all hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Batch Queue
            </button>
          </div>
        )}

        {/* Split-Screen Workspace */}
        {appMode === "single" && !isLoading && transcript && (
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left Panel: Metadata Header + Player + Stats */}
            <div className={zenMode ? "hidden" : "lg:col-span-5"}>
              <div className="space-y-4 lg:sticky lg:top-20">
                {/* Video Metadata Header */}
                <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800/80 dark:bg-zinc-900/70">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2.5 py-0.5 text-rose-600 dark:text-rose-400">
                      <Tv className="h-3 w-3" />
                      {transcript.channel_name}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-100 px-2 py-0.5 font-mono text-zinc-600 dark:border-zinc-700/80 dark:bg-zinc-800 dark:text-zinc-300">
                      {transcript.source_engine}
                    </span>
                    {transcript.cached && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-emerald-600 dark:text-emerald-400">
                        Cached
                      </span>
                    )}
                  </div>
                  <h2 className="mt-2 text-base font-semibold leading-snug text-zinc-900 sm:text-lg dark:text-zinc-100">
                    {transcript.title}
                  </h2>
                </div>

                <YouTubePlayer
                  ref={playerRef}
                  videoId={transcript.video_id}
                  onTimeUpdate={setCurrentTime}
                />

                <LectureTimeline
                  transcript={transcript}
                  currentTime={currentTime}
                  bookmarkedTimestamps={bookmarksMap[transcript.video_id] || []}
                  searchQuery={searchQuery}
                  onSeekAndScroll={handleSeekAndScroll}
                />

                {/* Metadata Grid (4 Cards) */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-2">
                  <div className="rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800/80 dark:bg-zinc-900/70">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                      <Hash className="h-3.5 w-3.5 text-rose-500" />
                      Words
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold">
                      {transcript.word_count.toLocaleString()}
                    </div>
                  </div>

                  <div className="rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800/80 dark:bg-zinc-900/70">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                      <Clock className="h-3.5 w-3.5 text-sky-500" />
                      Duration
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold">
                      {formatTimestamp(transcript.duration_seconds)}
                    </div>
                  </div>

                  <div className="rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800/80 dark:bg-zinc-900/70">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                      <BookOpen className="h-3.5 w-3.5 text-emerald-500" />
                      Read Time
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold">
                      {transcript.estimated_reading_time_minutes}m
                    </div>
                  </div>

                  <div className="rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800/80 dark:bg-zinc-900/70">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                      <Gauge className="h-3.5 w-3.5 text-amber-500" />
                      Pace
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold">
                      {transcript.speaking_pace_wpm}{" "}
                      <span className="text-xs font-normal text-zinc-500">
                        WPM
                      </span>
                    </div>
                  </div>
                </div>

                {/* Video Info Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-3 text-xs dark:border-zinc-800/80 dark:bg-zinc-900/70">
                  <div className="flex items-center gap-2 text-zinc-600 dark:text-zinc-300">
                    <span className="font-mono text-zinc-500 dark:text-zinc-400">
                      {transcript.video_id}
                    </span>
                    <span className="text-zinc-300 dark:text-zinc-700">•</span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-0.5 font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                      {transcript.language}
                      {transcript.is_generated ? " (Auto)" : " (Manual)"}
                    </span>
                  </div>
                  <a
                    href={`https://www.youtube.com/watch?v=${transcript.video_id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-rose-600 transition-colors hover:text-rose-500 dark:text-rose-400"
                  >
                    Open on YouTube
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            </div>

            {/* Right Panel: Compact 1-Line Smart Insights + Transcript Workspace (or Zen Reader) */}
            <div
              className={
                zenMode
                  ? "fixed inset-0 z-40 overflow-y-auto bg-zinc-50 px-4 py-6 sm:px-8 dark:bg-[#09090b]"
                  : "lg:col-span-7"
              }
            >
              <div
                className={
                  zenMode ? "mx-auto max-w-5xl space-y-3" : "space-y-3"
                }
              >
                {zenMode && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/90">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {transcript.title}
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Zen Reader • {transcript.channel_name} •{" "}
                        {transcript.language}
                        {dualLanguage && hasTranslation
                          ? ` ↔ ${transcript.translated_language || targetLang}`
                          : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setZenMode(false)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition-all hover:bg-zinc-800 active:scale-95 dark:border-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                    >
                      <Minimize2 className="h-3.5 w-3.5" />
                      <span>Exit Zen (Esc)</span>
                    </button>
                  </div>
                )}

                {/* Compact 1-line Smart Insights Bar (collapsed by default) */}
              {(transcript.top_keywords.length > 0 ||
                transcript.key_takeaways.length > 0) && (
                <div className="rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800/80 dark:bg-zinc-900/60">
                  <div className="flex items-center gap-2.5 px-3.5 py-2.5">
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="flex h-6 w-6 items-center justify-center rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400">
                        <Lightbulb className="h-3.5 w-3.5" />
                      </span>
                      <span className="hidden text-xs font-semibold sm:inline">
                        Insights
                      </span>
                    </div>

                    {/* 1-line scrollable keyword pills */}
                    <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5 [scrollbar-width:none]">
                      {transcript.top_keywords.map((kw) => {
                        const isSelected =
                          searchQuery.trim().toLowerCase() === kw.toLowerCase();
                        return (
                          <button
                            key={kw}
                            type="button"
                            onClick={() => handleKeywordClick(kw)}
                            className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-all active:scale-95 ${
                              isSelected
                                ? "border-rose-500 bg-rose-600 text-white"
                                : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-rose-500/40 hover:text-rose-600 dark:border-zinc-800 dark:bg-zinc-800/80 dark:text-zinc-300 dark:hover:text-rose-400"
                            }`}
                          >
                            #{kw}
                          </button>
                        );
                      })}
                    </div>

                    {transcript.key_takeaways.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setInsightsOpen((prev) => !prev)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700/80 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                      >
                        <span>
                          {insightsOpen
                            ? "Hide Takeaways"
                            : `Expand Takeaways (${transcript.key_takeaways.length})`}
                        </span>
                        {insightsOpen ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>

                  {insightsOpen && transcript.key_takeaways.length > 0 && (
                    <div className="border-t border-zinc-200 px-3.5 py-3 dark:border-zinc-800">
                      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                        Key Takeaways Across Full Video (click timestamp to jump)
                      </p>
                      <div className="space-y-1.5">
                        {transcript.key_takeaways.map((tk, idx) => (
                          <button
                            key={`${tk.start}-${idx}`}
                            type="button"
                            onClick={() => handleSeek(tk.start)}
                            className="group flex w-full items-start gap-2.5 rounded-xl border border-zinc-100 bg-zinc-50/70 px-3 py-2 text-left transition-all hover:border-rose-500/30 hover:bg-rose-50/40 dark:border-zinc-800/80 dark:bg-zinc-950/40 dark:hover:border-rose-500/30 dark:hover:bg-rose-500/10"
                          >
                            <span className="mt-0.5 shrink-0 rounded bg-zinc-200/80 px-1.5 py-0.5 font-mono text-[11px] font-medium text-zinc-700 transition-colors group-hover:bg-rose-600 group-hover:text-white dark:bg-zinc-800 dark:text-zinc-300">
                              {formatTimestamp(tk.start)}
                            </span>
                            <span className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
                              {tk.text}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Transcript Panel */}
              <div className="flex flex-col rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800/80 dark:bg-zinc-900/60">
                {/* Controls Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 p-4 dark:border-zinc-800">
                  <div className="flex max-w-full flex-wrap items-center gap-2">
                    {/* View Mode Toggle */}
                    <div className="inline-flex max-w-full items-center overflow-x-auto rounded-xl border border-zinc-200 bg-zinc-100 p-1 [scrollbar-width:none] dark:border-zinc-800 dark:bg-zinc-950/70">
                      <button
                        type="button"
                        onClick={() => setViewMode("timestamped")}
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                          viewMode === "timestamped"
                            ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
                            : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                        }`}
                      >
                        <ListVideo className="h-3.5 w-3.5" />
                        Timestamped
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode("chapters")}
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                          viewMode === "chapters"
                            ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
                            : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                        }`}
                      >
                        <Bookmark className="h-3.5 w-3.5" />
                        Chapters
                        {chapters.length > 0 && (
                          <span className="rounded bg-zinc-200/80 px-1 py-0.2 font-mono text-[10px] dark:bg-zinc-700">
                            {chapters.length}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={handleSelectRadarTab}
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                          viewMode === "radar"
                            ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
                            : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                        }`}
                      >
                        <Radar className="h-3.5 w-3.5" />
                        Study Radar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectStudyTab(false)}
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                          viewMode === "study"
                            ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
                            : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                        }`}
                      >
                        <GraduationCap className="h-3.5 w-3.5" />
                        Study &amp; Quiz
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode("copilot")}
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                          viewMode === "copilot"
                            ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
                            : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                        }`}
                      >
                        <Bot className="h-3.5 w-3.5" />
                        AI Copilot
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode("notes")}
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                          viewMode === "notes"
                            ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
                            : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                        }`}
                      >
                        <NotebookPen className="h-3.5 w-3.5" />
                        My Notes
                        {currentVideoNote.trim().length > 0 && (
                          <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode("paragraph")}
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                          viewMode === "paragraph"
                            ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
                            : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                        }`}
                      >
                        <AlignLeft className="h-3.5 w-3.5" />
                        Clean Paragraph
                      </button>
                    </div>

                    {/* Auto-Sync Toggle */}
                    {viewMode === "timestamped" && (
                      <button
                        type="button"
                        onClick={() => setAutoSync((prev) => !prev)}
                        title="Auto-scroll transcript to active spoken line"
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-all ${
                          autoSync
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                            : "border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400"
                        }`}
                      >
                        <Radio className="h-3.5 w-3.5" />
                        <span>Auto-Sync</span>
                      </button>
                    )}

                    {/* Compare / Dual Language Toggle */}
                    <button
                      type="button"
                      onClick={handleToggleDualLanguage}
                      disabled={isTranslating}
                      title="Compare original and translated transcript side by side"
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-all active:scale-95 disabled:opacity-60 ${
                        dualLanguage
                          ? "border-indigo-500/40 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300"
                          : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      }`}
                    >
                      {isTranslating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Languages className="h-3.5 w-3.5" />
                      )}
                      <span>Dual Language</span>
                    </button>

                    {/* Target Translation Language Picker */}
                    <select
                      aria-label="Target translation language"
                      value={targetLang}
                      disabled={isTranslating}
                      onChange={(e) => runTranslation(e.target.value)}
                      className="max-w-[140px] rounded-xl border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs font-medium text-zinc-800 transition-colors focus:border-indigo-500 focus:outline-none disabled:opacity-60 dark:border-zinc-700/80 dark:bg-zinc-800 dark:text-zinc-100"
                    >
                      {translationOptions.map((tl) => (
                        <option key={tl.language_code} value={tl.language_code}>
                          → {tl.language}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Source Language Selector */}
                  <div className="flex items-center gap-2">
                    <Globe className="h-4 w-4 text-zinc-400" />
                    <select
                      aria-label="Transcript language"
                      value={transcript.language_code}
                      disabled={isSwitchingLang}
                      onChange={(e) => handleLanguageChange(e.target.value)}
                      className="max-w-[190px] rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-800 transition-colors focus:border-rose-500 focus:outline-none disabled:opacity-60 dark:border-zinc-700/80 dark:bg-zinc-800 dark:text-zinc-100"
                    >
                      {transcript.available_languages.map((langOpt) => (
                        <option
                          key={`${langOpt.language_code}-${langOpt.is_generated}`}
                          value={langOpt.language_code}
                        >
                          {langOpt.language} ({langOpt.language_code})
                          {langOpt.is_generated ? " · Auto" : ""}
                        </option>
                      ))}
                    </select>
                    {isSwitchingLang && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-rose-500" />
                    )}
                  </div>
                </div>

                {/* Search + Action Toolbar */}
                <div className="space-y-3 border-b border-zinc-200 p-4 dark:border-zinc-800">
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                    {/* Real-time Search */}
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search transcript... (Press /)"
                        aria-label="Search transcript"
                        className="w-full rounded-xl border border-zinc-200 bg-zinc-50 py-2 pl-8 pr-24 text-xs text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-rose-500 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:bg-zinc-950"
                      />
                      {searchQuery.trim() && (
                        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
                          <span className="rounded bg-zinc-200/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                            {totalMatches}{" "}
                            {totalMatches === 1 ? "match" : "matches"}
                          </span>
                          <button
                            type="button"
                            onClick={() => setSearchQuery("")}
                            aria-label="Clear search"
                            className="rounded p-0.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Copy, AI Prompt Presets & Export */}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyPlain}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 transition-all hover:bg-zinc-50 active:scale-95 dark:border-zinc-700/80 dark:bg-zinc-800/80 dark:text-zinc-200 dark:hover:bg-zinc-800"
                      >
                        {copiedText ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                            <span>Copied!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>

                      {/* Pro AI Prompt Selector */}
                      <div ref={promptMenuRef} className="relative">
                        <button
                          type="button"
                          onClick={() => setPromptMenuOpen((prev) => !prev)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-700 transition-all hover:bg-rose-500/15 active:scale-95 dark:text-rose-300"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>AI Prompt</span>
                          <ChevronDown className="h-3 w-3" />
                        </button>

                        {promptMenuOpen && (
                          <div className="absolute right-0 z-20 mt-2 w-72 overflow-hidden rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
                            <p className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                              Copy Transcript With Preset
                            </p>
                            {AI_PROMPT_PRESETS.map((preset) => (
                              <button
                                key={preset.key}
                                type="button"
                                onClick={() =>
                                  handleCopyPromptPreset(preset.key)
                                }
                                className="flex w-full flex-col rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                  {preset.label}
                                </span>
                                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                  {preset.description}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Export Dropdown */}
                      <div ref={exportMenuRef} className="relative">
                        <button
                          type="button"
                          onClick={() => setExportMenuOpen((prev) => !prev)}
                          disabled={exportingFmt !== null}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-900 px-3 py-2 text-xs font-medium text-white transition-all hover:bg-zinc-800 active:scale-95 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                        >
                          {exportingFmt ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {exportingFmt
                              ? `Exporting ${exportingFmt.toUpperCase()}...`
                              : "Export"}
                          </span>
                        </button>

                        {exportMenuOpen && (
                          <div className="absolute right-0 z-20 mt-2 w-60 overflow-hidden rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
                            <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                              Content Mode
                            </p>
                            <div className="mb-1.5 grid grid-cols-3 gap-1 rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-950">
                              {(
                                [
                                  { id: "original", label: "Original" },
                                  { id: "translated", label: "Trans." },
                                  { id: "bilingual", label: "Dual" },
                                ] as const
                              ).map((m) => {
                                const disabled =
                                  m.id !== "original" && !hasTranslation;
                                return (
                                  <button
                                    key={m.id}
                                    type="button"
                                    disabled={disabled}
                                    onClick={() => setExportMode(m.id)}
                                    title={
                                      disabled
                                        ? "Enable Dual Language first to export translated/bilingual"
                                        : undefined
                                    }
                                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition-all disabled:cursor-not-allowed disabled:opacity-40 ${
                                      exportMode === m.id
                                        ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                                        : "text-zinc-600 dark:text-zinc-400"
                                    }`}
                                  >
                                    {m.label}
                                  </button>
                                );
                              })}
                            </div>
                            <div className="border-t border-zinc-200 pt-1 dark:border-zinc-800">
                              {EXPORT_FORMATS.map((item) => (
                                <button
                                  key={item.format}
                                  type="button"
                                  onClick={() => handleExport(item.format)}
                                  className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800"
                                >
                                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                                    {item.label}
                                  </span>
                                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                    {item.hint}
                                  </span>
                                </button>
                              ))}
                              <div className="mt-1 border-t border-zinc-200 pt-1 dark:border-zinc-800">
                                <button
                                  type="button"
                                  onClick={handlePrintStudySheet}
                                  className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                                >
                                  <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-600 dark:text-indigo-300">
                                    <Printer className="h-3.5 w-3.5" />
                                    PDF Study Sheet
                                  </span>
                                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                    Print
                                  </span>
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Reading Comfort & Highlights Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {viewMode === "timestamped" && (
                        <button
                          type="button"
                          onClick={() => setHighlightsOnly((prev) => !prev)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-all ${
                            highlightsOnly
                              ? "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-400 dark:hover:text-zinc-200"
                          }`}
                        >
                          <Star
                            className={`h-3.5 w-3.5 ${
                              highlightsOnly || starredSegments.length > 0
                                ? "fill-amber-400 text-amber-500"
                                : ""
                            }`}
                          />
                          <span>
                            Highlights Only ({starredSegments.length})
                          </span>
                        </button>
                      )}

                      {starredSegments.length > 0 && viewMode === "timestamped" && (
                        <button
                          type="button"
                          onClick={() => {
                            exportHighlightsMarkdown(transcript, starredSegments);
                            pushToast("Exported highlights as Markdown!");
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 transition-all hover:bg-zinc-100 active:scale-95 dark:border-zinc-700/80 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                        >
                          <Download className="h-3 w-3" />
                          <span>Export Highlights (.md)</span>
                        </button>
                      )}
                    </div>

                    {/* Reading Comfort Controls + Zen Reader */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div
                        aria-label="Font size"
                        className="inline-flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950/60"
                      >
                        {(["sm", "md", "lg"] as const).map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => setFontSize(sz)}
                            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase transition-all ${
                              fontSize === sz
                                ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                                : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                            }`}
                          >
                            {sz === "sm" ? "S" : sz === "md" ? "M" : "L"}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() => setRelaxedSpacing((prev) => !prev)}
                        title="Toggle line spacing"
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-all ${
                          relaxedSpacing
                            ? "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                            : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400 dark:hover:text-zinc-200"
                        }`}
                      >
                        {relaxedSpacing ? "Relaxed" : "Compact"}
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowTimestamps((prev) => !prev)}
                        title="Show or hide timestamps"
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-all ${
                          showTimestamps
                            ? "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-300"
                            : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                        }`}
                      >
                        {showTimestamps ? (
                          <Eye className="h-3 w-3" />
                        ) : (
                          <EyeOff className="h-3 w-3" />
                        )}
                        <span>Times</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setZenMode((prev) => !prev)}
                        title="Toggle distraction-free Zen Reader mode"
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-all active:scale-95 ${
                          zenMode
                            ? "border-rose-500 bg-rose-600 text-white"
                            : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-rose-500/40 hover:text-rose-600 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-300 dark:hover:text-rose-400"
                        }`}
                      >
                        {zenMode ? (
                          <Minimize2 className="h-3 w-3" />
                        ) : (
                          <Maximize2 className="h-3 w-3" />
                        )}
                        <span>{zenMode ? "Exit Zen" : "Zen Reader"}</span>
                      </button>
                    </div>
                  </div>

                  {/* Quick Chapters Strip */}
                  {chapters.length > 0 && viewMode !== "chapters" && (
                    <div className="flex items-center gap-2 pt-1">
                      <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                        {transcript.chapter_source === "official"
                          ? "Official"
                          : "Auto"}
                      </span>
                      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5 [scrollbar-width:none]">
                        {chapters.map((ch, idx) => {
                          const isCurrent = idx === activeChapterIndex;
                          return (
                            <button
                              key={`${ch.start_time}-${idx}`}
                              type="button"
                              onClick={() => handleJumpToChapter(ch)}
                              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-all active:scale-95 ${
                                isCurrent
                                  ? "border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                  : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-rose-500/40 hover:text-rose-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:text-rose-400"
                              }`}
                            >
                              <span className="font-mono text-[10px] opacity-75">
                                {formatTimestamp(ch.start_time)}
                              </span>
                              <span className="max-w-[160px] truncate">
                                {ch.title}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Transcript Content Area */}
                <div
                  className={`overflow-y-auto p-4 sm:p-5 ${
                    zenMode ? "max-h-[calc(100vh-290px)]" : "max-h-[62vh]"
                  }`}
                >
                  {dualLanguage && transcript.translation_error && (
                    <div className="mb-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200">
                      {transcript.translation_error}
                    </div>
                  )}

                  {viewMode === "notes" ? (
                    <NotesScratchpad
                      ref={notesScratchpadRef}
                      transcript={transcript}
                      noteContent={currentVideoNote}
                      getLiveTimeSeconds={getLivePlayerTimeSeconds}
                      onSeekAndScroll={handleSeekAndScroll}
                      onNotify={pushToast}
                    />
                  ) : viewMode === "copilot" ? (
                    <AiCopilotView
                      key={transcript.video_id}
                      transcript={transcript}
                      byok={byokConfig}
                      onOpenSettings={() => setAiSettingsOpen(true)}
                      onSeekAndScroll={handleSeekAndScroll}
                      onNotify={pushToast}
                    />
                  ) : viewMode === "study" ? (
                    <StudyQuizView
                      deck={studyDeck}
                      isLoading={isLoadingDeck}
                      errorMsg={deckError}
                      onRetryGenerate={() => handleSelectStudyTab(true)}
                      onSeek={handleSeek}
                      onNotify={pushToast}
                    />
                  ) : viewMode === "radar" ? (
                    <StudyRadarView
                      transcript={transcript}
                      radar={transcript.study_radar}
                      isLoadingRadar={isLoadingRadar}
                      onSeek={handleSeek}
                      onNotify={pushToast}
                    />
                  ) : viewMode === "chapters" ? (
                    chapters.length === 0 ? (
                      <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                        No chapters available for this transcript.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <div className="mb-2 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                          <span>
                            {chapters.length} chapters (
                            {transcript.chapter_source === "official"
                              ? "Official YouTube Chapters"
                              : "Auto-Detected Topic Shifts"}
                            )
                          </span>
                          <span>Click any chapter to jump &amp; scroll</span>
                        </div>
                        {chapters.map((ch, idx) => {
                          const isCurrent = idx === activeChapterIndex;
                          return (
                            <button
                              key={`${ch.start_time}-${idx}`}
                              type="button"
                              onClick={() => handleJumpToChapter(ch)}
                              className={`group flex w-full flex-col gap-1.5 rounded-xl border p-3.5 text-left transition-all ${
                                isCurrent
                                  ? "border-rose-500/50 bg-rose-500/10"
                                  : "border-zinc-200 bg-zinc-50/70 hover:border-rose-500/40 hover:bg-white dark:border-zinc-800 dark:bg-zinc-950/40 dark:hover:bg-zinc-900"
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="rounded-md bg-rose-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                    {formatTimestamp(ch.start_time)} –{" "}
                                    {formatTimestamp(ch.end_time)}
                                  </span>
                                  <span className="text-sm font-semibold text-zinc-900 group-hover:text-rose-600 dark:text-zinc-100 dark:group-hover:text-rose-400">
                                    {idx + 1}. {ch.title}
                                  </span>
                                </div>
                                <span className="text-[11px] text-zinc-400">
                                  {ch.segment_indices.length} segments
                                </span>
                              </div>
                              {ch.summary_snippet && (
                                <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                                  {ch.summary_snippet}
                                </p>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )
                  ) : viewMode === "timestamped" ? (
                    filteredSegments.length === 0 ? (
                      <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                        {highlightsOnly
                          ? "No starred highlights yet. Click the star icon on any segment to bookmark it."
                          : `No segments match "${searchQuery}".`}
                      </div>
                    ) : dualLanguage && hasTranslation ? (
                      <div className="space-y-2">
                        {/* Bilingual Column Headers */}
                        <div className="grid grid-cols-1 gap-3 border-b border-zinc-200 pb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 md:grid-cols-2 dark:border-zinc-800 dark:text-zinc-400">
                          <div>
                            Original · {transcript.language} (
                            {transcript.language_code})
                          </div>
                          <div>
                            Translation ·{" "}
                            {transcript.translated_language || targetLang} (
                            {transcript.translated_language_code || targetLang})
                          </div>
                        </div>

                        {filteredSegments.map((seg, idx) => {
                          const originalIdx = transcript.segments.indexOf(seg);
                          const transSeg =
                            transcript.translated_segments?.[originalIdx];
                          const isActive =
                            activeSegmentIndex !== -1 &&
                            originalIdx === activeSegmentIndex;
                          const isStarred = starredTimestampSet.has(seg.start);

                          return (
                            <div
                              key={`${seg.start}-${idx}`}
                              className={`group flex items-start gap-2 rounded-xl border p-2.5 transition-all ${
                                isActive
                                  ? "border-rose-500/40 bg-rose-500/10"
                                  : "border-zinc-100 hover:border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800/60 dark:hover:border-zinc-700 dark:hover:bg-zinc-800/40"
                              }`}
                            >
                              {showTimestamps && (
                                <button
                                  type="button"
                                  onClick={() => handleSeek(seg.start)}
                                  className={`mt-0.5 shrink-0 rounded-md px-2 py-0.5 font-mono text-xs font-medium transition-colors ${
                                    isActive
                                      ? "bg-rose-600 text-white"
                                      : "bg-zinc-100 text-zinc-600 hover:bg-rose-500/15 hover:text-rose-600 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:text-rose-400"
                                  }`}
                                >
                                  {formatTimestamp(seg.start)}
                                </button>
                              )}

                              <div className="grid flex-1 grid-cols-1 gap-2 md:grid-cols-2 md:gap-4">
                                {/* Original Column */}
                                <button
                                  ref={(el) => {
                                    segmentButtonRefs.current[originalIdx] = el;
                                    if (isActive) {
                                      activeSegmentBtnRef.current = el;
                                    }
                                  }}
                                  type="button"
                                  onClick={() => handleSeek(seg.start)}
                                  className={`text-left ${textSizeClass} ${lineSpacingClass} ${
                                    isActive
                                      ? "font-medium text-zinc-950 dark:text-white"
                                      : "text-zinc-800 dark:text-zinc-200"
                                  }`}
                                >
                                  <HighlightedText
                                    text={seg.text}
                                    query={searchQuery}
                                  />
                                </button>

                                {/* Translated Column */}
                                <button
                                  type="button"
                                  onClick={() => handleSeek(seg.start)}
                                  className={`border-t border-zinc-100 pt-1.5 text-left md:border-t-0 md:border-l md:pt-0 md:pl-4 dark:border-zinc-800 ${textSizeClass} ${lineSpacingClass} ${
                                    isActive
                                      ? "font-medium text-indigo-950 dark:text-indigo-200"
                                      : "text-zinc-700 dark:text-zinc-300"
                                  }`}
                                >
                                  <HighlightedText
                                    text={transSeg?.text || "—"}
                                    query={searchQuery}
                                  />
                                </button>
                              </div>

                              <div className="flex shrink-0 items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => openQuoteCard(seg.text, seg.start)}
                                  aria-label="Share Quote Card"
                                  title="Share Quote Card"
                                  className="mt-0.5 shrink-0 rounded-lg p-1.5 text-zinc-400 opacity-0 transition-all hover:bg-zinc-200/70 hover:text-indigo-500 group-hover:opacity-100 focus:opacity-100 active:scale-90 dark:hover:bg-zinc-700/70 dark:hover:text-indigo-400"
                                >
                                  <Share2 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleStar(seg.start)}
                                  aria-label={
                                    isStarred
                                      ? "Remove bookmark"
                                      : "Bookmark segment"
                                  }
                                  className={`mt-0.5 shrink-0 rounded-lg p-1.5 transition-all active:scale-90 ${
                                    isStarred
                                      ? "text-amber-500 opacity-100"
                                      : "text-zinc-400 opacity-0 hover:bg-zinc-200/70 hover:text-amber-500 group-hover:opacity-100 focus:opacity-100 dark:hover:bg-zinc-700/70"
                                  }`}
                                >
                                  <Star
                                    className={`h-3.5 w-3.5 ${
                                      isStarred ? "fill-amber-400" : ""
                                    }`}
                                  />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {filteredSegments.map((seg, idx) => {
                          const originalIdx = transcript.segments.indexOf(seg);
                          const isActive =
                            activeSegmentIndex !== -1 &&
                            originalIdx === activeSegmentIndex;
                          const isStarred = starredTimestampSet.has(seg.start);

                          return (
                            <div
                              key={`${seg.start}-${idx}`}
                              className={`group flex items-start gap-2 rounded-xl border px-2.5 py-2 transition-all ${
                                isActive
                                  ? "border-rose-500/40 bg-rose-500/10 dark:bg-rose-500/10"
                                  : "border-transparent hover:border-zinc-200 hover:bg-zinc-50 dark:hover:border-zinc-800 dark:hover:bg-zinc-800/50"
                              }`}
                            >
                              <button
                                ref={(el) => {
                                  segmentButtonRefs.current[originalIdx] = el;
                                  if (isActive) {
                                    activeSegmentBtnRef.current = el;
                                  }
                                }}
                                type="button"
                                onClick={() => handleSeek(seg.start)}
                                className="flex flex-1 items-start gap-3 text-left"
                              >
                                {showTimestamps && (
                                  <span
                                    className={`mt-0.5 shrink-0 rounded-md px-2 py-0.5 font-mono text-xs font-medium transition-colors ${
                                      isActive
                                        ? "bg-rose-600 text-white"
                                        : "bg-zinc-100 text-zinc-600 group-hover:bg-rose-500/15 group-hover:text-rose-600 dark:bg-zinc-800 dark:text-zinc-400 dark:group-hover:text-rose-400"
                                    }`}
                                  >
                                    {formatTimestamp(seg.start)}
                                  </span>
                                )}
                                <span
                                  className={`${textSizeClass} ${lineSpacingClass} text-zinc-800 dark:text-zinc-200`}
                                >
                                  <HighlightedText
                                    text={seg.text}
                                    query={searchQuery}
                                  />
                                </span>
                              </button>

                              <div className="flex shrink-0 items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => openQuoteCard(seg.text, seg.start)}
                                  aria-label="Share Quote Card"
                                  title="Share Quote Card"
                                  className="mt-0.5 shrink-0 rounded-lg p-1.5 text-zinc-400 opacity-0 transition-all hover:bg-zinc-200/70 hover:text-indigo-500 group-hover:opacity-100 focus:opacity-100 active:scale-90 dark:hover:bg-zinc-700/70 dark:hover:text-indigo-400"
                                >
                                  <Share2 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleStar(seg.start)}
                                  aria-label={
                                    isStarred
                                      ? "Remove bookmark"
                                      : "Bookmark segment"
                                  }
                                  title={
                                    isStarred
                                      ? "Remove highlight"
                                      : "Star highlight"
                                  }
                                  className={`mt-0.5 shrink-0 rounded-lg p-1.5 transition-all active:scale-90 ${
                                    isStarred
                                      ? "text-amber-500 opacity-100"
                                      : "text-zinc-400 opacity-0 hover:bg-zinc-200/70 hover:text-amber-500 group-hover:opacity-100 focus:opacity-100 dark:hover:bg-zinc-700/70"
                                  }`}
                                >
                                  <Star
                                    className={`h-3.5 w-3.5 ${
                                      isStarred ? "fill-amber-400" : ""
                                    }`}
                                  />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )
                  ) : paragraphs.length === 0 ? (
                    <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                      Transcript text is empty.
                    </div>
                  ) : (
                    <div
                      className={`space-y-4 text-zinc-800 dark:text-zinc-200 ${textSizeClass} ${lineSpacingClass}`}
                    >
                      {paragraphs.map((para, idx) => (
                        <p key={idx}>
                          <HighlightedText text={para} query={searchQuery} />
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Local History Slide-Over Drawer */}
      {historyOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-md flex-col border-l border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-rose-500" />
                <h3 className="text-sm font-semibold">
                  Recent Transcripts ({historyItems.length}/15)
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {historyItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      clearHistoryEntries();
                      pushToast("Cleared local transcript history", "info");
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-zinc-500 hover:bg-zinc-100 hover:text-red-600 dark:hover:bg-zinc-800"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  aria-label="Close history drawer"
                  className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {historyItems.length === 0 ? (
                <div className="py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
                  Your last 15 extracted transcripts will appear here for
                  instant offline access.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {historyItems.map((item) => (
                    <div
                      key={`${item.video_id}-${item.language_code}`}
                      className="group flex items-start gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5 transition-all hover:border-rose-500/40 hover:bg-white dark:border-zinc-800 dark:bg-zinc-900/60 dark:hover:bg-zinc-900"
                    >
                      <button
                        type="button"
                        onClick={() => handleRestoreHistory(item)}
                        className="flex flex-1 items-start gap-3 text-left"
                      >
                        <Image
                          src={item.thumbnail_url}
                          alt={item.title}
                          width={96}
                          height={54}
                          className="h-14 w-24 shrink-0 rounded-lg object-cover bg-zinc-800"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                            {item.title}
                          </p>
                          <p className="mt-1 truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                            {item.channel_name} • {item.language_code}
                          </p>
                          <p className="mt-0.5 text-[10px] text-zinc-400 dark:text-zinc-500">
                            {formatSavedDate(item.saved_at)}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          removeHistoryEntry(item.video_id, item.language_code)
                        }
                        aria-label="Delete history entry"
                        className="rounded-md p-1 text-zinc-400 opacity-0 transition-opacity hover:text-red-500 group-hover:opacity-100"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* AI BYOK Settings Modal */}
      {aiSettingsOpen && (
        <AiSettingsModal
          open={aiSettingsOpen}
          currentConfig={byokConfig}
          onClose={() => setAiSettingsOpen(false)}
          onNotify={pushToast}
        />
      )}

      {/* Visual Quote Card Generator Modal */}
      {activeQuoteCard && (
        <QuoteCardModal
          card={activeQuoteCard}
          onClose={() => setActiveQuoteCard(null)}
        />
      )}

      {/* Global Command Palette (Ctrl+K / Cmd+K) */}
      {commandPaletteOpen && (
        <CommandPaletteModal
          actions={buildCommandActions()}
          onExecute={handleExecuteCommand}
          onClose={() => setCommandPaletteOpen(false)}
        />
      )}

      {/* Power-User Keyboard Shortcuts Cheatsheet (?) */}
      {shortcutsOpen && (
        <KeyboardShortcutsModal onClose={() => setShortcutsOpen(false)} />
      )}

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-5 right-5 z-50 flex flex-col gap-2"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="pointer-events-auto flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-xs font-medium text-zinc-900 shadow-lg dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
            >
              <Check
                className={`h-3.5 w-3.5 shrink-0 ${
                  toast.tone === "warning"
                    ? "text-amber-500"
                    : toast.tone === "info"
                    ? "text-sky-500"
                    : "text-emerald-500"
                }`}
              />
              <span>{toast.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
    {transcript && (
      <PrintableStudySheet
        transcript={transcript}
        starredSegments={starredSegments}
      />
    )}
    </>
  );
}
