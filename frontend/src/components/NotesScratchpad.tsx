"use client";

import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Clock,
  Columns2,
  Download,
  Eye,
  NotebookPen,
  PenLine,
  Play,
  Trash2,
} from "lucide-react";
import { exportPersonalNotesMarkdown, formatTimestamp } from "@/lib/api";
import { saveVideoNote } from "@/lib/storage";
import type { TranscriptResponse } from "@/types/transcript";

type ScratchpadMode = "write" | "split" | "preview";

export interface NotesScratchpadHandle {
  insertTimestampMarker: (seconds?: number) => void;
  focusEditor: () => void;
}

interface NotesScratchpadProps {
  transcript: TranscriptResponse;
  noteContent: string;
  getLiveTimeSeconds: () => number;
  onSeekAndScroll: (seconds: number) => void;
  onNotify: (msg: string, tone?: "success" | "info" | "warning") => void;
}

const TIMESTAMP_REGEX = /(\[(?:(\d+):)?(\d{1,2}):(\d{2})\])/g;

function parseTimestampSeconds(hrsRaw: string | undefined, minsRaw: string, secsRaw: string): number {
  const hrs = hrsRaw ? Number.parseInt(hrsRaw, 10) : 0;
  const mins = Number.parseInt(minsRaw, 10);
  const secs = Number.parseInt(secsRaw, 10);
  return hrs * 3600 + mins * 60 + secs;
}

function renderLineWithSeekableTimestamps(
  line: string,
  lineKey: string,
  onSeek: (seconds: number) => void
): ReactNode[] {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const regex = new RegExp(TIMESTAMP_REGEX.source, "g");

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(line.slice(lastIndex, match.index));
    }
    const label = match[1];
    const totalSec = parseTimestampSeconds(match[2], match[3], match[4]);
    parts.push(
      <button
        key={`${lineKey}-ts-${match.index}`}
        type="button"
        onClick={() => onSeek(totalSec)}
        title={`Jump video to ${label.slice(1, -1)}`}
        className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 align-baseline font-mono text-[11px] font-semibold text-rose-600 transition hover:bg-rose-600 hover:text-white active:scale-95 dark:text-rose-300"
      >
        <Play className="h-2.5 w-2.5 fill-current" />
        {label.slice(1, -1)}
      </button>
    );
    lastIndex = match.index + label.length;
  }

  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }

  return parts;
}

export const NotesScratchpad = forwardRef<
  NotesScratchpadHandle,
  NotesScratchpadProps
>(function NotesScratchpad(
  { transcript, noteContent, getLiveTimeSeconds, onSeekAndScroll, onNotify },
  ref
) {
  const [mode, setMode] = useState<ScratchpadMode>("split");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const insertMarker = useCallback(
    (explicitSeconds?: number) => {
      const seconds = Math.max(
        0,
        Math.floor(
          typeof explicitSeconds === "number"
            ? explicitSeconds
            : getLiveTimeSeconds()
        )
      );
      const marker = `[${formatTimestamp(seconds)}] `;
      const el = textareaRef.current;

      if (el && mode !== "preview") {
        const start = el.selectionStart ?? noteContent.length;
        const end = el.selectionEnd ?? noteContent.length;
        const needsLeadingSpace =
          start > 0 && !/[\s\n]/.test(noteContent[start - 1]);
        const prefix = needsLeadingSpace ? " " : "";
        const nextText =
          noteContent.slice(0, start) +
          prefix +
          marker +
          noteContent.slice(end);
        saveVideoNote(transcript.video_id, nextText);

        const nextCursor = start + prefix.length + marker.length;
        window.requestAnimationFrame(() => {
          el.focus();
          el.setSelectionRange(nextCursor, nextCursor);
        });
      } else {
        const sep =
          noteContent.trim().length > 0 && !noteContent.endsWith("\n")
            ? "\n"
            : "";
        const nextText = `${noteContent}${sep}${marker}`;
        saveVideoNote(transcript.video_id, nextText);
      }

      onNotify(`Inserted timestamp ${marker.trim()}`, "info");
    },
    [getLiveTimeSeconds, mode, noteContent, onNotify, transcript.video_id]
  );

  useImperativeHandle(
    ref,
    () => ({
      insertTimestampMarker: insertMarker,
      focusEditor: () => {
        if (mode === "preview") setMode("split");
        window.requestAnimationFrame(() => {
          textareaRef.current?.focus();
        });
      },
    }),
    [insertMarker, mode]
  );

  const wordCount = useMemo(() => {
    const trimmed = noteContent.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }, [noteContent]);

  const timestampCount = useMemo(() => {
    return noteContent.match(TIMESTAMP_REGEX)?.length ?? 0;
  }, [noteContent]);

  const handleExportNotes = () => {
    exportPersonalNotesMarkdown(transcript, noteContent);
    onNotify("Exported timestamped notes (.md)!");
  };

  const handleClearNotes = () => {
    if (!noteContent.trim()) return;
    saveVideoNote(transcript.video_id, "");
    onNotify("Cleared personal notes for this video.", "info");
  };

  const lines = useMemo(() => noteContent.split(/\r?\n/), [noteContent]);

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-zinc-50/80 p-2.5 dark:border-zinc-800 dark:bg-zinc-950/60">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => insertMarker()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-rose-500 active:scale-95"
          >
            <Clock className="h-3.5 w-3.5" />
            <span>+ Insert Timestamp</span>
            <kbd className="hidden rounded bg-rose-700/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-rose-100 sm:inline-block">
              Alt+T
            </kbd>
          </button>

          {/* Edit / Split / Preview Switcher */}
          <div className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
            <button
              type="button"
              onClick={() => setMode("write")}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                mode === "write"
                  ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              }`}
            >
              <PenLine className="h-3 w-3" />
              Edit
            </button>
            <button
              type="button"
              onClick={() => setMode("split")}
              className={`hidden items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition sm:inline-flex ${
                mode === "split"
                  ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              }`}
            >
              <Columns2 className="h-3 w-3" />
              Split
            </button>
            <button
              type="button"
              onClick={() => setMode("preview")}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                mode === "preview"
                  ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              }`}
            >
              <Eye className="h-3 w-3" />
              Preview
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
            {wordCount}w · {timestampCount} cues
          </span>

          {noteContent.trim() && (
            <button
              type="button"
              onClick={handleClearNotes}
              aria-label="Clear personal notes"
              title="Clear personal notes"
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-zinc-600 transition hover:border-red-500/40 hover:text-red-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-red-400"
            >
              <Trash2 className="h-3 w-3" />
              <span className="hidden sm:inline">Clear</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportNotes}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 active:scale-95 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Notes (.md)</span>
          </button>
        </div>
      </div>

      {/* Editor & Live Preview Grid */}
      <div
        className={`grid gap-3 ${
          mode === "split" ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1"
        }`}
      >
        {(mode === "write" || mode === "split") && (
          <div className="flex flex-col">
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              <span className="inline-flex items-center gap-1">
                <NotebookPen className="h-3 w-3" />
                Markdown Scratchpad (auto-saved locally)
              </span>
              <span className="hidden sm:inline">Press Alt+T to stamp time</span>
            </div>
            <textarea
              ref={textareaRef}
              value={noteContent}
              onChange={(e) => saveVideoNote(transcript.video_id, e.target.value)}
              onKeyDown={(e) => {
                if (e.altKey && (e.key === "t" || e.key === "T")) {
                  e.preventDefault();
                  e.stopPropagation();
                  insertMarker();
                }
              }}
              placeholder={
                "Capture key ideas while watching...\n\nExample:\n# Main Insight\n- [01:12] Core concept explained clearly\n- [04:35] Important formula / edge case to review"
              }
              rows={13}
              aria-label="Personal video study notes"
              className="min-h-[280px] w-full resize-y rounded-xl border border-zinc-200 bg-white p-3.5 font-mono text-xs leading-relaxed text-zinc-900 placeholder:text-zinc-400 focus:border-rose-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-100 dark:placeholder:text-zinc-600"
            />
          </div>
        )}

        {(mode === "preview" || mode === "split") && (
          <div className="flex flex-col">
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              <span className="inline-flex items-center gap-1">
                <Eye className="h-3 w-3" />
                Clickable Timestamp Preview
              </span>
              <span>Click any [MM:SS] badge to seek</span>
            </div>
            <div className="min-h-[280px] flex-1 overflow-y-auto rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 text-sm leading-relaxed text-zinc-800 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-200">
              {!noteContent.trim() ? (
                <div className="flex h-full min-h-[230px] flex-col items-center justify-center text-center text-xs text-zinc-500 dark:text-zinc-400">
                  <NotebookPen className="mb-2 h-6 w-6 opacity-40" />
                  <p className="font-medium">No personal notes for this video yet</p>
                  <p className="mt-1 max-w-xs text-[11px] text-zinc-400 dark:text-zinc-500">
                    Click &ldquo;+ Insert Timestamp&rdquo; or press{" "}
                    <kbd className="rounded border border-zinc-300 px-1 py-0.5 font-mono text-[10px] dark:border-zinc-700">
                      Alt+T
                    </kbd>{" "}
                    to insert clickable player markers.
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {lines.map((rawLine, idx) => {
                    const trimmed = rawLine.trim();
                    if (!trimmed) {
                      return <div key={`empty-${idx}`} className="h-2" />;
                    }
                    if (trimmed.startsWith("## ")) {
                      return (
                        <h3
                          key={`h2-${idx}`}
                          className="pt-1 text-sm font-bold text-zinc-950 dark:text-white"
                        >
                          {renderLineWithSeekableTimestamps(
                            trimmed.slice(3),
                            `h2-${idx}`,
                            onSeekAndScroll
                          )}
                        </h3>
                      );
                    }
                    if (trimmed.startsWith("# ")) {
                      return (
                        <h2
                          key={`h1-${idx}`}
                          className="border-b border-zinc-200 pb-1 pt-1 text-base font-bold text-zinc-950 dark:border-zinc-800 dark:text-white"
                        >
                          {renderLineWithSeekableTimestamps(
                            trimmed.slice(2),
                            `h1-${idx}`,
                            onSeekAndScroll
                          )}
                        </h2>
                      );
                    }
                    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
                      return (
                        <div key={`li-${idx}`} className="flex items-start gap-2 pl-1">
                          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
                          <p className="flex-1 text-[13px] leading-relaxed">
                            {renderLineWithSeekableTimestamps(
                              trimmed.slice(2),
                              `li-${idx}`,
                              onSeekAndScroll
                            )}
                          </p>
                        </div>
                      );
                    }
                    return (
                      <p key={`p-${idx}`} className="text-[13px] leading-relaxed">
                        {renderLineWithSeekableTimestamps(
                          rawLine,
                          `p-${idx}`,
                          onSeekAndScroll
                        )}
                      </p>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
