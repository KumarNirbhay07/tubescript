"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Archive,
  ArrowRight,
  BookOpen,
  Check,
  CheckSquare,
  Clock,
  FileText,
  FolderKanban,
  ListChecks,
  Loader2,
  Play,
  RefreshCw,
  Square,
  X,
} from "lucide-react";

import {
  API_BASE,
  ApiError,
  downloadBatchExport,
  fetchBatchJob,
  formatTimestamp,
  resolvePlaylist,
  retryBatchJobItem,
  startBatchExtract,
} from "@/lib/api";
import type {
  BatchItemStatus,
  BatchJobResponse,
  PlaylistResolveResponse,
  TranscriptResponse,
} from "@/types/transcript";

interface BatchWorkspaceProps {
  initialPlaylistUrl?: string;
  onOpenTranscript: (data: TranscriptResponse) => void;
  onNotify: (msg: string, tone?: "success" | "info" | "warning") => void;
}

const SAMPLE_PLAYLIST = {
  label: "3Blue1Brown · Neural Networks",
  url: "https://www.youtube.com/playlist?list=PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi",
};

const BATCH_LANG_OPTIONS = [
  { code: "", label: "Auto / English" },
  { code: "en", label: "English (en)" },
  { code: "hi", label: "Hindi (hi)" },
  { code: "es", label: "Spanish (es)" },
  { code: "fr", label: "French (fr)" },
  { code: "de", label: "German (de)" },
  { code: "ja", label: "Japanese (ja)" },
];

function StatusBadge({ status }: { status: BatchItemStatus }) {
  if (status === "queued") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-[11px] font-medium text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
        Queued
      </span>
    );
  }
  if (status === "extracting") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-700 dark:text-sky-300">
        <Loader2 className="h-3 w-3 animate-spin" />
        Extracting
      </span>
    );
  }
  if (status === "cached") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-teal-500/30 bg-teal-500/10 px-2.5 py-0.5 text-[11px] font-medium text-teal-700 dark:text-teal-300">
        <Check className="h-3 w-3" />
        Cached
      </span>
    );
  }
  if (status === "done") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
        <Check className="h-3 w-3" />
        Done
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-red-500/30 bg-red-500/10 px-2.5 py-0.5 text-[11px] font-medium text-red-700 dark:text-red-300">
      <AlertCircle className="h-3 w-3" />
      Failed
    </span>
  );
}

export function BatchWorkspace({
  initialPlaylistUrl,
  onOpenTranscript,
  onNotify,
}: BatchWorkspaceProps) {
  const [inputMode, setInputMode] = useState<"playlist" | "urls">("playlist");
  const [playlistUrl, setPlaylistUrl] = useState(initialPlaylistUrl || "");
  const [rawUrlsText, setRawUrlsText] = useState("");
  const [preferredLang, setPreferredLang] = useState("");
  const [zipFileFormat, setZipFileFormat] = useState<"md" | "txt" | "srt">("md");

  const [isResolving, setIsResolving] = useState(false);
  const [resolved, setResolved] = useState<PlaylistResolveResponse | null>(
    null
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [isStartingBatch, setIsStartingBatch] = useState(false);
  const [batchJob, setBatchJob] = useState<BatchJobResponse | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [exportingType, setExportingType] = useState<"md" | "zip" | null>(null);

  const eventSourceRef = useRef<EventSource | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const autoResolvedUrlRef = useRef<string | null>(null);

  const stopLiveListeners = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => stopLiveListeners();
  }, [stopLiveListeners]);

  const attachJobStream = useCallback(
    (jobId: string) => {
      stopLiveListeners();

      const startPollingFallback = () => {
        if (pollTimerRef.current !== null) return;
        pollTimerRef.current = window.setInterval(async () => {
          try {
            const latest = await fetchBatchJob(jobId);
            setBatchJob(latest);
            if (latest.status === "completed") {
              stopLiveListeners();
            }
          } catch {
            // Keep polling quietly on transient errors
          }
        }, 700);
      };

      if (typeof window !== "undefined" && "EventSource" in window) {
        const es = new EventSource(
          `${API_BASE}/api/batch/${encodeURIComponent(jobId)}/events`
        );
        eventSourceRef.current = es;

        es.onmessage = (event) => {
          try {
            const parsed: BatchJobResponse = JSON.parse(event.data);
            setBatchJob(parsed);
            if (parsed.status === "completed") {
              stopLiveListeners();
            }
          } catch {
            // Ignore malformed chunk
          }
        };

        es.addEventListener("done", (event) => {
          try {
            const parsed: BatchJobResponse = JSON.parse(
              (event as MessageEvent).data
            );
            setBatchJob(parsed);
          } catch {
            // Ignore
          }
          stopLiveListeners();
        });

        es.onerror = () => {
          es.close();
          eventSourceRef.current = null;
          startPollingFallback();
        };
      } else {
        startPollingFallback();
      }
    },
    [stopLiveListeners]
  );

  const handleResolvePlaylist = useCallback(
    async (targetUrl: string) => {
      const cleaned = targetUrl.trim();
      if (!cleaned) {
        setBatchError("Enter a YouTube Playlist URL containing ?list=...");
        return;
      }
      setBatchError(null);
      setIsResolving(true);
      setBatchJob(null);
      stopLiveListeners();

      try {
        const data = await resolvePlaylist(cleaned);
        setResolved(data);
        setSelectedIds(new Set(data.videos.map((v) => v.video_id)));
        onNotify(
          `Resolved "${data.title}" (${data.videos.length} videos)`,
          "info"
        );
      } catch (err) {
        if (err instanceof ApiError) {
          setBatchError(err.message);
        } else {
          setBatchError("Failed to resolve YouTube playlist.");
        }
      } finally {
        setIsResolving(false);
      }
    },
    [onNotify, stopLiveListeners]
  );

  // Auto-resolve when navigated via playlist detection from single-video bar
  useEffect(() => {
    if (
      initialPlaylistUrl &&
      initialPlaylistUrl !== autoResolvedUrlRef.current
    ) {
      autoResolvedUrlRef.current = initialPlaylistUrl;
      handleResolvePlaylist(initialPlaylistUrl);
    }
  }, [initialPlaylistUrl, handleResolvePlaylist]);

  const parsedManualUrls = useMemo(() => {
    return rawUrlsText
      .split(/[\n,]+/)
      .map((u) => u.trim())
      .filter(Boolean)
      .slice(0, 15);
  }, [rawUrlsText]);

  const handleStartBatch = async (urlsToRun: string[]) => {
    if (urlsToRun.length === 0) {
      setBatchError("Select or paste at least one video URL to extract.");
      return;
    }
    setBatchError(null);
    setIsStartingBatch(true);
    try {
      const initialJob = await startBatchExtract(
        urlsToRun.slice(0, 15),
        preferredLang || undefined
      );
      setBatchJob(initialJob);
      attachJobStream(initialJob.job_id);
      onNotify(
        `Started batch extraction for ${initialJob.total} videos`,
        "info"
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setBatchError(err.message);
      } else {
        setBatchError("Could not start batch extraction.");
      }
    } finally {
      setIsStartingBatch(false);
    }
  };

  const handleRetryItem = async (index: number) => {
    if (!batchJob) return;
    try {
      const updated = await retryBatchJobItem(
        batchJob.job_id,
        index,
        preferredLang || undefined
      );
      setBatchJob(updated);
      attachJobStream(batchJob.job_id);
      onNotify("Retrying video extraction...", "info");
    } catch (err) {
      onNotify(
        err instanceof ApiError ? err.message : "Failed to retry item.",
        "warning"
      );
    }
  };

  const handleBatchExport = async (fmt: "md" | "zip") => {
    if (!batchJob) return;
    setExportingType(fmt);
    try {
      await downloadBatchExport(
        batchJob.job_id,
        fmt,
        resolved?.title || "TubeScript Batch",
        zipFileFormat
      );
      onNotify(
        fmt === "md"
          ? "Downloaded Master Study Guide (.md)!"
          : "Downloaded Batch Archive (.zip)!"
      );
    } catch (err) {
      onNotify(
        err instanceof ApiError ? err.message : "Batch export failed.",
        "warning"
      );
    } finally {
      setExportingType(null);
    }
  };

  const toggleVideoCheck = (vid: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(vid)) {
        next.delete(vid);
      } else {
        next.add(vid);
      }
      return next;
    });
  };

  const videoTitleLookup = useMemo(() => {
    const map: Record<string, { title: string; thumb: string }> = {};
    if (resolved) {
      for (const v of resolved.videos) {
        map[v.video_id] = { title: v.title, thumb: v.thumbnail_url };
      }
    }
    return map;
  }, [resolved]);

  const progressPct = useMemo(() => {
    if (!batchJob || batchJob.total === 0) return 0;
    return Math.round(
      ((batchJob.completed_count + batchJob.failed_count) / batchJob.total) *
        100
    );
  }, [batchJob]);

  return (
    <div className="space-y-6">
      {/* Input Card */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5 dark:border-zinc-800 dark:bg-zinc-900/70">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-3.5 dark:border-zinc-800">
          <div className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100 p-1 dark:border-zinc-800 dark:bg-zinc-950/70">
            <button
              type="button"
              onClick={() => setInputMode("playlist")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                inputMode === "playlist"
                  ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                  : "text-zinc-600 dark:text-zinc-400"
              }`}
            >
              <FolderKanban className="h-3.5 w-3.5" />
              Playlist URL
            </button>
            <button
              type="button"
              onClick={() => setInputMode("urls")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                inputMode === "urls"
                  ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                  : "text-zinc-600 dark:text-zinc-400"
              }`}
            >
              <ListChecks className="h-3.5 w-3.5" />
              Paste URL List (up to 15)
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Preferred Lang:
            </span>
            <select
              aria-label="Preferred batch language"
              value={preferredLang}
              onChange={(e) => setPreferredLang(e.target.value)}
              className="rounded-xl border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs font-medium text-zinc-800 focus:border-rose-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            >
              {BATCH_LANG_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {inputMode === "playlist" ? (
          <div className="mt-4 space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleResolvePlaylist(playlistUrl);
              }}
              className="flex flex-col gap-2 sm:flex-row"
            >
              <input
                type="text"
                value={playlistUrl}
                onChange={(e) => setPlaylistUrl(e.target.value)}
                placeholder="Paste YouTube Playlist URL (https://www.youtube.com/playlist?list=PL...) or Playlist ID"
                className="flex-1 rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-rose-500 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500"
              />
              <button
                type="submit"
                disabled={isResolving || !playlistUrl.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-rose-500 active:scale-95 disabled:opacity-50"
              >
                {isResolving ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Resolving...</span>
                  </>
                ) : (
                  <>
                    <FolderKanban className="h-3.5 w-3.5" />
                    <span>Resolve Playlist</span>
                  </>
                )}
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-zinc-500">Try sample playlist:</span>
              <button
                type="button"
                disabled={isResolving}
                onClick={() => {
                  setPlaylistUrl(SAMPLE_PLAYLIST.url);
                  handleResolvePlaylist(SAMPLE_PLAYLIST.url);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs font-medium text-zinc-700 transition-all hover:border-rose-500/40 hover:text-rose-600 dark:border-zinc-800 dark:bg-zinc-800/80 dark:text-zinc-300 dark:hover:text-rose-400"
              >
                <Play className="h-2.5 w-2.5 fill-current" />
                {SAMPLE_PLAYLIST.label}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <textarea
              rows={5}
              value={rawUrlsText}
              onChange={(e) => setRawUrlsText(e.target.value)}
              placeholder={
                "Paste up to 15 YouTube video URLs or 11-char IDs (one per line or comma-separated):\nhttps://www.youtube.com/watch?v=aircAruvnKk\nhttps://youtu.be/arj7oStGLkU"
              }
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50 p-3 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-rose-500 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                {parsedManualUrls.length} / 15 videos queued
              </span>
              <button
                type="button"
                disabled={isStartingBatch || parsedManualUrls.length === 0}
                onClick={() => {
                  setResolved(null);
                  handleStartBatch(parsedManualUrls);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:bg-rose-500 active:scale-95 disabled:opacity-50"
              >
                {isStartingBatch ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ArrowRight className="h-3.5 w-3.5" />
                )}
                <span>Extract {parsedManualUrls.length} Videos</span>
              </button>
            </div>
          </div>
        )}

        {batchError && (
          <div
            role="alert"
            className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-500" />
              <span>{batchError}</span>
            </div>
            <button
              type="button"
              onClick={() => setBatchError(null)}
              aria-label="Dismiss batch error"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Resolved Playlist Checklist (before or alongside job) */}
      {resolved && !batchJob && (
        <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5 dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
            <div>
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                {resolved.title}
              </h3>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                {resolved.channel_name} • Showing {resolved.videos.length}{" "}
                videos
                {resolved.capped
                  ? ` (capped from ${resolved.total_found} at 15 per batch)`
                  : ""}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (selectedIds.size === resolved.videos.length) {
                    setSelectedIds(new Set());
                  } else {
                    setSelectedIds(
                      new Set(resolved.videos.map((v) => v.video_id))
                    );
                  }
                }}
                className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
              >
                {selectedIds.size === resolved.videos.length
                  ? "Deselect All"
                  : "Select All"}
              </button>

              <button
                type="button"
                disabled={isStartingBatch || selectedIds.size === 0}
                onClick={() =>
                  handleStartBatch(
                    resolved.videos
                      .filter((v) => selectedIds.has(v.video_id))
                      .map((v) => v.url)
                  )
                }
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:bg-rose-500 active:scale-95 disabled:opacity-50"
              >
                {isStartingBatch ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ArrowRight className="h-3.5 w-3.5" />
                )}
                <span>Extract Selected ({selectedIds.size})</span>
              </button>
            </div>
          </div>

          <div className="mt-3 divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {resolved.videos.map((video, idx) => {
              const checked = selectedIds.has(video.video_id);
              return (
                <button
                  key={video.video_id}
                  type="button"
                  onClick={() => toggleVideoCheck(video.video_id)}
                  className="flex w-full items-center gap-3 py-2.5 px-2 text-left transition-colors hover:bg-zinc-50 rounded-xl dark:hover:bg-zinc-800/40"
                >
                  {checked ? (
                    <CheckSquare className="h-4 w-4 shrink-0 text-rose-500" />
                  ) : (
                    <Square className="h-4 w-4 shrink-0 text-zinc-400" />
                  )}
                  <span className="w-5 font-mono text-xs text-zinc-400">
                    {idx + 1}.
                  </span>
                  <Image
                    src={video.thumbnail_url}
                    alt={video.title}
                    width={80}
                    height={45}
                    className="h-11 w-20 shrink-0 rounded-lg object-cover bg-zinc-800"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {video.title}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      {video.video_id}
                      {video.duration_seconds
                        ? ` • ${formatTimestamp(video.duration_seconds)}`
                        : ""}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Live Batch Progress & Export Workspace */}
      {batchJob && (
        <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5 dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  {resolved?.title || "Batch Transcript Extraction"}
                </h3>
                <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 font-mono text-[11px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                  {batchJob.completed_count}/{batchJob.total} ready
                  {batchJob.failed_count > 0
                    ? ` • ${batchJob.failed_count} failed`
                    : ""}
                </span>
              </div>
              <div className="mt-2 h-2 w-64 max-w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-rose-500 to-emerald-500 transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {/* Batch Export Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={
                  exportingType !== null || batchJob.completed_count === 0
                }
                onClick={() => handleBatchExport("md")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-700 transition-all hover:bg-rose-500/15 active:scale-95 disabled:opacity-50 dark:text-rose-300"
              >
                {exportingType === "md" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <BookOpen className="h-3.5 w-3.5" />
                )}
                <span>Download Master Study Guide (.md)</span>
              </button>

              <div className="inline-flex items-center overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-700">
                <select
                  aria-label="ZIP inner file format"
                  value={zipFileFormat}
                  onChange={(e) =>
                    setZipFileFormat(e.target.value as "md" | "txt" | "srt")
                  }
                  className="bg-zinc-100 px-2 py-2 text-xs font-medium text-zinc-700 focus:outline-none dark:bg-zinc-800 dark:text-zinc-200"
                >
                  <option value="md">.md</option>
                  <option value="txt">.txt</option>
                  <option value="srt">.srt</option>
                </select>
                <button
                  type="button"
                  disabled={
                    exportingType !== null || batchJob.completed_count === 0
                  }
                  onClick={() => handleBatchExport("zip")}
                  className="inline-flex items-center gap-1.5 bg-zinc-900 px-3 py-2 text-xs font-semibold text-white transition-all hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                >
                  {exportingType === "zip" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Archive className="h-3.5 w-3.5" />
                  )}
                  <span>Download All (.zip)</span>
                </button>
              </div>
            </div>
          </div>

          <div className="mt-3 divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {batchJob.items.map((item) => {
              const meta = item.video_id
                ? videoTitleLookup[item.video_id]
                : undefined;
              const title =
                item.result?.title ||
                meta?.title ||
                item.video_id ||
                item.input_url;
              const thumb =
                item.result?.thumbnail_url ||
                meta?.thumb ||
                (item.video_id
                  ? `https://i.ytimg.com/vi/${item.video_id}/hqdefault.jpg`
                  : "");
              const isClickable = item.result !== null;

              return (
                <div
                  key={`${item.index}-${item.input_url}`}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="w-5 shrink-0 font-mono text-xs text-zinc-400">
                      {item.index + 1}.
                    </span>
                    {thumb ? (
                      <Image
                        src={thumb}
                        alt={title}
                        width={80}
                        height={45}
                        className="h-11 w-20 shrink-0 rounded-lg object-cover bg-zinc-800"
                      />
                    ) : (
                      <div className="flex h-11 w-20 shrink-0 items-center justify-center rounded-lg bg-zinc-100 dark:bg-zinc-800">
                        <FileText className="h-4 w-4 text-zinc-400" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      {isClickable ? (
                        <button
                          type="button"
                          onClick={() =>
                            item.result && onOpenTranscript(item.result)
                          }
                          className="truncate text-left text-xs font-semibold text-zinc-900 underline-offset-2 hover:text-rose-600 hover:underline dark:text-zinc-100 dark:hover:text-rose-400"
                        >
                          {title}
                        </button>
                      ) : (
                        <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {title}
                        </p>
                      )}

                      {item.result ? (
                        <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                          <span>{item.result.channel_name}</span>
                          <span>•</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {formatTimestamp(item.result.duration_seconds)}
                          </span>
                          <span>•</span>
                          <span>
                            {item.result.word_count.toLocaleString()} words
                          </span>
                        </p>
                      ) : item.error ? (
                        <p className="mt-0.5 truncate text-[11px] text-red-600 dark:text-red-400">
                          {item.error}
                        </p>
                      ) : (
                        <p className="mt-0.5 truncate font-mono text-[11px] text-zinc-400">
                          {item.input_url}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <StatusBadge status={item.status} />
                    {item.status === "failed" && (
                      <button
                        type="button"
                        onClick={() => handleRetryItem(item.index)}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Retry
                      </button>
                    )}
                    {isClickable && (
                      <button
                        type="button"
                        onClick={() =>
                          item.result && onOpenTranscript(item.result)
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-700 transition-colors hover:bg-rose-500/20 dark:text-rose-300"
                      >
                        <span>Open Studio</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
