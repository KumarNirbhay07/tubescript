"use client";

import Image from "next/image";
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
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Clock,
  Copy,
  Download,
  FileText,
  Gauge,
  Globe,
  Hash,
  History,
  Lightbulb,
  ListVideo,
  Loader2,
  Moon,
  Play,
  Radio,
  Search,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Tv,
  WifiOff,
  X,
} from "lucide-react";

import { TranscriptSkeleton } from "@/components/TranscriptSkeleton";
import {
  YouTubePlayer,
  type YouTubePlayerHandle,
} from "@/components/YouTubePlayer";
import {
  AI_PROMPT_PRESETS,
  ApiError,
  buildAiPromptWithPreset,
  downloadTranscriptExport,
  exportHighlightsMarkdown,
  fetchTranscript,
  formatTimestamp,
} from "@/lib/api";
import { SAMPLE_TRANSCRIPT_DATA } from "@/lib/sampleTranscript";
import {
  clearHistoryEntries,
  getBookmarksSnapshot,
  getHistorySnapshot,
  getServerBookmarksSnapshot,
  getServerHistorySnapshot,
  removeHistoryEntry,
  saveTranscriptToHistory,
  subscribeBookmarks,
  subscribeHistory,
  toggleBookmarkTimestamp,
} from "@/lib/storage";
import type {
  ExportFormat,
  HistoryItem,
  PromptPresetKey,
  TranscriptResponse,
} from "@/types/transcript";

type ViewMode = "timestamped" | "paragraph";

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
  { format: "txt", label: "TXT", hint: "Plain text" },
  { format: "srt", label: "SRT", hint: "Subtitles" },
  { format: "md", label: "MD", hint: "Markdown" },
  { format: "json", label: "JSON", hint: "Structured" },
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
  const [insightsOpen, setInsightsOpen] = useState(true);
  const [autoSync, setAutoSync] = useState(true);

  const [copiedText, setCopiedText] = useState(false);
  const [exportingFmt, setExportingFmt] = useState<ExportFormat | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [promptMenuOpen, setPromptMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const [currentTime, setCurrentTime] = useState<number>(-1);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const playerRef = useRef<YouTubePlayerHandle | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const promptMenuRef = useRef<HTMLDivElement | null>(null);
  const activeSegmentBtnRef = useRef<HTMLButtonElement | null>(null);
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

  // Global keyboard shortcuts: '/' focuses transcript search, 'Esc' clears search or closes overlays
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;

      if (event.key === "/" && !isTyping && transcript) {
        event.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (event.key === "Escape") {
        if (exportMenuOpen || promptMenuOpen || historyOpen) {
          setExportMenuOpen(false);
          setPromptMenuOpen(false);
          setHistoryOpen(false);
          return;
        }
        if (searchQuery) {
          setSearchQuery("");
          searchInputRef.current?.blur();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [transcript, exportMenuOpen, promptMenuOpen, historyOpen, searchQuery]);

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
        setSearchQuery("");
        setHighlightsOnly(false);
      }

      try {
        const data = await fetchTranscript(cleaned, lang);
        setTranscript(data);
        setActiveUrl(cleaned);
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
    setCurrentTime(-1);
    setSearchQuery("");
    setHighlightsOnly(false);
    pushToast("Loaded offline sample transcript for interactive preview.", "info");
  };

  const handleLanguageChange = (langCode: string) => {
    if (!transcript) return;
    loadTranscript(activeUrl || transcript.video_id, langCode, true);
  };

  const handleSeek = (seconds: number) => {
    playerRef.current?.seekTo(seconds);
    setCurrentTime(seconds);
  };

  const handleCopyPlain = async () => {
    if (!transcript) return;
    const content =
      viewMode === "paragraph"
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
      await downloadTranscriptExport(transcript, fmt);
      pushToast(`Exported .${fmt.toUpperCase()} file!`);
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

  const filteredSegments = useMemo(() => {
    if (!transcript) return [];
    const q = searchQuery.trim().toLowerCase();
    return transcript.segments.filter((seg) => {
      if (highlightsOnly && !starredTimestampSet.has(seg.start)) return false;
      if (q && !seg.text.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [transcript, searchQuery, highlightsOnly, starredTimestampSet]);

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

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 transition-colors duration-200 dark:bg-[#09090b] dark:text-zinc-100">
      {/* Subtle ambient top glow in dark mode */}
      <div className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-72 bg-gradient-to-b from-rose-500/10 via-transparent to-transparent opacity-0 dark:opacity-100" />

      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/80 backdrop-blur-md dark:border-zinc-800/80 dark:bg-[#09090b]/80">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-rose-500 to-red-600 text-white shadow-sm shadow-rose-500/25">
              <FileText className="h-4 w-4" />
            </div>
            <span className="text-base font-semibold tracking-tight">
              TubeScript
            </span>
            <span className="hidden rounded-full border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 sm:inline-flex dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
              Pro Transcript Studio
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 transition-all hover:border-zinc-300 hover:bg-zinc-100 active:scale-95 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
            >
              <History className="h-3.5 w-3.5" />
              <span>History</span>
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
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 transition-all hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 active:scale-95 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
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
            transcript || isLoading
              ? "max-w-7xl mb-8"
              : "max-w-3xl py-8 sm:py-14"
          }`}
        >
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
                Extract clean transcripts, auto-generated key takeaways,
                starred lecture highlights, and AI-ready study prompts in one
                click.
              </p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="relative">
            <div className="flex flex-col gap-2 rounded-2xl border border-zinc-200 bg-white p-2 shadow-sm transition-all focus-within:border-rose-500/60 focus-within:ring-2 focus-within:ring-rose-500/15 sm:flex-row sm:items-center dark:border-zinc-800 dark:bg-zinc-900/90 dark:shadow-lg dark:shadow-black/20">
              <div className="relative flex flex-1 items-center">
                <Search className="pointer-events-none ml-3 h-4 w-4 shrink-0 text-zinc-400" />
                <input
                  type="text"
                  value={inputUrl}
                  onChange={(e) => setInputUrl(e.target.value)}
                  placeholder="Paste YouTube URL (watch, youtu.be, shorts, embed) or 11-char ID..."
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
                onClick={() => handleSampleClick(sample.url)}
                className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-700 transition-all hover:border-rose-500/40 hover:bg-rose-50/60 hover:text-rose-700 active:scale-95 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-300 dark:hover:border-rose-500/40 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
              >
                <Play className="h-2.5 w-2.5 fill-current" />
                {sample.label}
              </button>
            ))}
          </div>

          {/* Error / Graceful Rate-Limit UX */}
          {errorState && (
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

        {/* Loading Skeleton */}
        {isLoading && <TranscriptSkeleton />}

        {/* Split-Screen Workspace */}
        {!isLoading && transcript && (
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left Panel: Metadata Header + Player + Stats */}
            <div className="lg:col-span-5">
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

            {/* Right Panel: Smart Insights + Transcript Workspace */}
            <div className="lg:col-span-7 space-y-4">
              {/* Collapsible Smart Insights Card */}
              {(transcript.top_keywords.length > 0 ||
                transcript.key_takeaways.length > 0) && (
                <div className="rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800/80 dark:bg-zinc-900/60">
                  <button
                    type="button"
                    onClick={() => setInsightsOpen((prev) => !prev)}
                    className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-zinc-50/80 rounded-2xl dark:hover:bg-zinc-800/40"
                  >
                    <div className="flex items-center gap-2">
                      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
                        <Lightbulb className="h-4 w-4" />
                      </div>
                      <div>
                        <span className="text-sm font-semibold">
                          Smart Insights
                        </span>
                        <span className="ml-2 text-xs text-zinc-500 dark:text-zinc-400">
                          {transcript.top_keywords.length} keywords •{" "}
                          {transcript.key_takeaways.length} takeaways
                        </span>
                      </div>
                    </div>
                    {insightsOpen ? (
                      <ChevronUp className="h-4 w-4 text-zinc-400" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-zinc-400" />
                    )}
                  </button>

                  {insightsOpen && (
                    <div className="space-y-4 border-t border-zinc-200 px-4 py-4 dark:border-zinc-800">
                      {/* Top Keywords */}
                      {transcript.top_keywords.length > 0 && (
                        <div>
                          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                            Top Keywords (click to filter)
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {transcript.top_keywords.map((kw) => {
                              const isSelected =
                                searchQuery.trim().toLowerCase() ===
                                kw.toLowerCase();
                              return (
                                <button
                                  key={kw}
                                  type="button"
                                  onClick={() => handleKeywordClick(kw)}
                                  className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-all active:scale-95 ${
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
                        </div>
                      )}

                      {/* Key Takeaways */}
                      {transcript.key_takeaways.length > 0 && (
                        <div>
                          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                            Key Takeaways (click timestamp to jump)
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
                </div>
              )}

              {/* Transcript Panel */}
              <div className="flex flex-col rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800/80 dark:bg-zinc-900/60">
                {/* Controls Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 p-4 dark:border-zinc-800">
                  <div className="flex flex-wrap items-center gap-2">
                    {/* View Mode Toggle */}
                    <div className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100 p-1 dark:border-zinc-800 dark:bg-zinc-950/70">
                      <button
                        type="button"
                        onClick={() => setViewMode("timestamped")}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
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
                        onClick={() => setViewMode("paragraph")}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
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
                  </div>

                  {/* Language Selector */}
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
                          <div className="absolute right-0 z-20 mt-2 w-48 overflow-hidden rounded-xl border border-zinc-200 bg-white p-1 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
                            {EXPORT_FORMATS.map((item) => (
                              <button
                                key={item.format}
                                type="button"
                                onClick={() => handleExport(item.format)}
                                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                                  .{item.label}
                                </span>
                                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                  {item.hint}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Bookmarks / Highlights Filter Bar */}
                  {viewMode === "timestamped" && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-2">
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
                      </div>

                      {starredSegments.length > 0 && (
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
                  )}
                </div>

                {/* Transcript Content Area */}
                <div className="max-h-[60vh] overflow-y-auto p-4 sm:p-5">
                  {viewMode === "timestamped" ? (
                    filteredSegments.length === 0 ? (
                      <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                        {highlightsOnly
                          ? "No starred highlights yet. Click the star icon on any segment to bookmark it."
                          : `No segments match "${searchQuery}".`}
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
                                ref={isActive ? activeSegmentBtnRef : null}
                                type="button"
                                onClick={() => handleSeek(seg.start)}
                                className="flex flex-1 items-start gap-3 text-left"
                              >
                                <span
                                  className={`mt-0.5 shrink-0 rounded-md px-2 py-0.5 font-mono text-xs font-medium transition-colors ${
                                    isActive
                                      ? "bg-rose-600 text-white"
                                      : "bg-zinc-100 text-zinc-600 group-hover:bg-rose-500/15 group-hover:text-rose-600 dark:bg-zinc-800 dark:text-zinc-400 dark:group-hover:text-rose-400"
                                  }`}
                                >
                                  {formatTimestamp(seg.start)}
                                </span>
                                <span className="text-sm leading-relaxed text-zinc-800 dark:text-zinc-200">
                                  <HighlightedText
                                    text={seg.text}
                                    query={searchQuery}
                                  />
                                </span>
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
                          );
                        })}
                      </div>
                    )
                  ) : paragraphs.length === 0 ? (
                    <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                      Transcript text is empty.
                    </div>
                  ) : (
                    <div className="space-y-4 text-sm leading-7 text-zinc-800 sm:text-[15px] dark:text-zinc-200">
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
  );
}
