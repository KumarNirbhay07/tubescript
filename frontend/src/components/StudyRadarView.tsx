"use client";

import { useMemo, useState } from "react";
import {
  BarChart3,
  BookMarked,
  Check,
  Copy,
  Cpu,
  HelpCircle,
  Loader2,
  Radar,
  Search,
  X,
} from "lucide-react";

import { buildStudyRadarMarkdown, formatTimestamp } from "@/lib/api";
import type { StudyRadarPayload, TranscriptResponse } from "@/types/transcript";

type RadarCategoryFilter =
  | "all"
  | "entities"
  | "definitions"
  | "metrics"
  | "questions";

interface StudyRadarViewProps {
  transcript: TranscriptResponse;
  radar: StudyRadarPayload | null | undefined;
  isLoadingRadar?: boolean;
  onSeek: (seconds: number) => void;
  onNotify: (msg: string, tone?: "success" | "info" | "warning") => void;
}

export function StudyRadarView({
  transcript,
  radar,
  isLoadingRadar = false,
  onSeek,
  onNotify,
}: StudyRadarViewProps) {
  const [filterCat, setFilterCat] = useState<RadarCategoryFilter>("all");
  const [radarQuery, setRadarQuery] = useState("");
  const [copiedMd, setCopiedMd] = useState(false);

  const q = radarQuery.trim().toLowerCase();

  const filteredEntities = useMemo(() => {
    const items = radar?.tech_entities ?? [];
    if (!q) return items;
    return items.filter(
      (e) =>
        e.term.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q)
    );
  }, [radar, q]);

  const filteredDefinitions = useMemo(() => {
    const items = radar?.definitions_and_rules ?? [];
    if (!q) return items;
    return items.filter(
      (d) =>
        d.text.toLowerCase().includes(q) ||
        (d.tag || "").toLowerCase().includes(q)
    );
  }, [radar, q]);

  const filteredMetrics = useMemo(() => {
    const items = radar?.metrics_and_facts ?? [];
    if (!q) return items;
    return items.filter(
      (m) =>
        m.text.toLowerCase().includes(q) ||
        (m.tag || "").toLowerCase().includes(q)
    );
  }, [radar, q]);

  const filteredQuestions = useMemo(() => {
    const items = radar?.questions_raised ?? [];
    if (!q) return items;
    return items.filter((item) => item.text.toLowerCase().includes(q));
  }, [radar, q]);

  const handleCopyMarkdown = async () => {
    if (!radar) return;
    const md = buildStudyRadarMarkdown(transcript, radar);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedMd(true);
      onNotify("Copied Study Radar Summary (Markdown)!");
      window.setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      onNotify("Unable to copy to clipboard.", "warning");
    }
  };

  if (isLoadingRadar) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-14 text-xs text-zinc-500 dark:text-zinc-400">
        <Loader2 className="h-5 w-5 animate-spin text-rose-500" />
        <span>Scanning lecture for concepts, formulas, definitions &amp; questions...</span>
      </div>
    );
  }

  if (!radar) {
    return (
      <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
        Study Radar data is unavailable for this transcript.
      </div>
    );
  }

  const showEntities = filterCat === "all" || filterCat === "entities";
  const showDefinitions = filterCat === "all" || filterCat === "definitions";
  const showMetrics = filterCat === "all" || filterCat === "metrics";
  const showQuestions = filterCat === "all" || filterCat === "questions";

  return (
    <div className="space-y-4">
      {/* Radar Filter & Copy Bar */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-950/50">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            <Radar className="h-4 w-4 text-rose-500" />
            <span>Study Radar</span>
            <span className="text-[11px] font-normal text-zinc-500 dark:text-zinc-400">
              • Zero-cost lecture knowledge extractor
            </span>
          </div>

          <button
            type="button"
            onClick={handleCopyMarkdown}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-700 transition-all hover:bg-rose-500/15 active:scale-95 dark:text-rose-300"
          >
            {copiedMd ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500" />
                <span>Copied Markdown!</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Copy Radar Summary (Markdown)</span>
              </>
            )}
          </button>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1">
            {(
              [
                { id: "all", label: "All" },
                {
                  id: "entities",
                  label: `Entities (${radar.tech_entities.length})`,
                },
                {
                  id: "definitions",
                  label: `Definitions (${radar.definitions_and_rules.length})`,
                },
                {
                  id: "metrics",
                  label: `Stats & Formulas (${radar.metrics_and_facts.length})`,
                },
                {
                  id: "questions",
                  label: `Questions (${radar.questions_raised.length})`,
                },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilterCat(chip.id)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-all ${
                  filterCat === chip.id
                    ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    : "border border-zinc-200 bg-white text-zinc-600 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="relative sm:w-52">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={radarQuery}
              onChange={(e) => setRadarQuery(e.target.value)}
              placeholder="Filter radar..."
              aria-label="Filter Study Radar items"
              className="w-full rounded-lg border border-zinc-200 bg-white py-1.5 pl-7 pr-7 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-rose-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
            />
            {radarQuery && (
              <button
                type="button"
                onClick={() => setRadarQuery("")}
                aria-label="Clear radar filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 4 Study Radar Cards */}
      <div className="grid grid-cols-1 gap-3.5">
        {/* 1. Concepts & Entities */}
        {showEntities && (
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/40 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/30">
            <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              <Cpu className="h-4 w-4 text-indigo-500" />
              <span>Concepts &amp; Entities ({filteredEntities.length})</span>
            </div>
            {filteredEntities.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                No technical concepts or entities matched.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {filteredEntities.map((entity) => (
                  <div
                    key={entity.term}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                  >
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {entity.term}
                    </span>
                    <span className="rounded bg-zinc-100 px-1.5 py-0.2 font-mono text-[10px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                      ×{entity.count}
                    </span>
                    <div className="flex items-center gap-1">
                      {(entity.timestamps.length > 0
                        ? entity.timestamps.slice(0, 3)
                        : [entity.first_timestamp]
                      ).map((ts) => (
                        <button
                          key={ts}
                          type="button"
                          onClick={() => onSeek(ts)}
                          className="rounded bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-indigo-700 transition-colors hover:bg-indigo-600 hover:text-white dark:text-indigo-300"
                        >
                          {formatTimestamp(ts)}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 2. Key Definitions & Rules */}
        {showDefinitions && (
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/40 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/30">
            <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              <BookMarked className="h-4 w-4 text-emerald-500" />
              <span>Key Definitions &amp; Rules ({filteredDefinitions.length})</span>
            </div>
            {filteredDefinitions.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                No explicit definitions or rule patterns detected.
              </p>
            ) : (
              <div className="space-y-1.5">
                {filteredDefinitions.map((item, idx) => (
                  <button
                    key={`${item.start}-${idx}`}
                    type="button"
                    onClick={() => onSeek(item.start)}
                    className="group flex w-full items-start gap-2.5 rounded-lg border border-zinc-200/80 bg-white px-3 py-2 text-left transition-all hover:border-emerald-500/40 dark:border-zinc-800 dark:bg-zinc-900"
                  >
                    <span className="mt-0.5 shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[11px] font-medium text-emerald-700 transition-colors group-hover:bg-emerald-600 group-hover:text-white dark:text-emerald-300">
                      {formatTimestamp(item.start)}
                    </span>
                    <div className="min-w-0 flex-1 text-xs leading-relaxed text-zinc-800 dark:text-zinc-200">
                      {item.tag && (
                        <span className="mr-1.5 inline-block rounded bg-zinc-100 px-1.5 py-0.2 text-[10px] font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                          {item.tag}
                        </span>
                      )}
                      {item.text}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 3. Stats & Formulas */}
        {showMetrics && (
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/40 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/30">
            <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              <BarChart3 className="h-4 w-4 text-sky-500" />
              <span>Stats, Complexities &amp; Formulas ({filteredMetrics.length})</span>
            </div>
            {filteredMetrics.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                No quantitative metrics, complexities, or formulas detected.
              </p>
            ) : (
              <div className="space-y-1.5">
                {filteredMetrics.map((item, idx) => (
                  <button
                    key={`${item.start}-${idx}`}
                    type="button"
                    onClick={() => onSeek(item.start)}
                    className="group flex w-full items-start gap-2.5 rounded-lg border border-zinc-200/80 bg-white px-3 py-2 text-left transition-all hover:border-sky-500/40 dark:border-zinc-800 dark:bg-zinc-900"
                  >
                    <span className="mt-0.5 shrink-0 rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[11px] font-medium text-sky-700 transition-colors group-hover:bg-sky-600 group-hover:text-white dark:text-sky-300">
                      {formatTimestamp(item.start)}
                    </span>
                    <div className="min-w-0 flex-1 text-xs leading-relaxed text-zinc-800 dark:text-zinc-200">
                      {item.tag && (
                        <span className="mr-1.5 inline-block rounded bg-sky-500/10 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                          {item.tag}
                        </span>
                      )}
                      {item.text}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 4. Questions in Lecture */}
        {showQuestions && (
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/40 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/30">
            <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              <HelpCircle className="h-4 w-4 text-amber-500" />
              <span>Questions in Lecture ({filteredQuestions.length})</span>
            </div>
            {filteredQuestions.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                No interrogative questions detected in this transcript.
              </p>
            ) : (
              <div className="space-y-1.5">
                {filteredQuestions.map((item, idx) => (
                  <button
                    key={`${item.start}-${idx}`}
                    type="button"
                    onClick={() => onSeek(item.start)}
                    className="group flex w-full items-start gap-2.5 rounded-lg border border-zinc-200/80 bg-white px-3 py-2 text-left transition-all hover:border-amber-500/40 dark:border-zinc-800 dark:bg-zinc-900"
                  >
                    <span className="mt-0.5 shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] font-medium text-amber-700 transition-colors group-hover:bg-amber-600 group-hover:text-white dark:text-amber-300">
                      {formatTimestamp(item.start)}
                    </span>
                    <span className="min-w-0 flex-1 text-xs leading-relaxed text-zinc-800 dark:text-zinc-200">
                      {item.text}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
