"use client";

import { useId, useMemo, useState } from "react";
import { Activity, BookOpen, Globe, Search, Star } from "lucide-react";

import { formatTimestamp } from "@/lib/api";
import type { TimelineBin, TranscriptResponse } from "@/types/transcript";

interface LectureTimelineProps {
  transcript: TranscriptResponse;
  currentTime: number;
  bookmarkedTimestamps: number[];
  searchQuery: string;
  onSeekAndScroll: (seconds: number) => void;
}

function buildSmoothAreaPath(
  points: { x: number; y: number }[],
  height: number
): { linePath: string; areaPath: string } {
  if (points.length === 0) return { linePath: "", areaPath: "" };
  if (points.length === 1) {
    const p = points[0];
    return {
      linePath: `M 0 ${p.y} L 600 ${p.y}`,
      areaPath: `M 0 ${height} L 0 ${p.y} L 600 ${p.y} L 600 ${height} Z`,
    };
  }

  let line = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const midX = ((prev.x + curr.x) / 2).toFixed(2);
    line += ` Q ${prev.x.toFixed(2)} ${prev.y.toFixed(2)}, ${midX} ${(
      (prev.y + curr.y) /
      2
    ).toFixed(2)}`;
  }
  const last = points[points.length - 1];
  line += ` L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`;

  const area = `${line} L ${last.x.toFixed(2)} ${height} L ${points[0].x.toFixed(
    2
  )} ${height} Z`;
  return { linePath: line, areaPath: area };
}

export function LectureTimeline({
  transcript,
  currentTime,
  bookmarkedTimestamps,
  searchQuery,
  onSeekAndScroll,
}: LectureTimelineProps) {
  const gradientId = useId();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const bins: TimelineBin[] = useMemo(() => {
    if (
      transcript.analytics_timeline &&
      transcript.analytics_timeline.length > 0
    ) {
      return transcript.analytics_timeline;
    }
    // Lightweight fallback if restored from older localStorage history item
    const total = Math.max(1, transcript.duration_seconds || 60);
    const count = 24;
    const width = total / count;
    return Array.from({ length: count }, (_, idx) => {
      const start = Number((idx * width).toFixed(2));
      const end = Number(((idx + 1) * width).toFixed(2));
      const segs = transcript.segments.filter(
        (s) => s.start >= start && s.start < end
      );
      const words = segs.reduce((acc, s) => acc + s.text.split(/\s+/).length, 0);
      return {
        start_sec: start,
        end_sec: end,
        wpm: words > 0 ? Math.min(320, Math.round((words / width) * 60)) : 0,
        density_score: words > 0 ? Math.min(100, 30 + words * 3) : 10,
        dominant_topic: transcript.top_keywords[idx % Math.max(1, transcript.top_keywords.length)] || "Topic",
      };
    });
  }, [transcript]);

  const spanStart = bins[0]?.start_sec ?? 0;
  const spanEnd = Math.max(
    spanStart + 1,
    bins[bins.length - 1]?.end_sec ?? transcript.duration_seconds ?? 1
  );
  const totalSpan = spanEnd - spanStart;

  // Search match spikes per bin (updates live as user types in search bar)
  const searchMatchesByBin = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const counts = new Array<number>(bins.length).fill(0);
    if (!q || bins.length === 0) return counts;

    for (const seg of transcript.segments) {
      if (!seg.text.toLowerCase().includes(q)) continue;
      const idx = Math.min(
        bins.length - 1,
        Math.max(
          0,
          Math.floor(((seg.start - spanStart) / totalSpan) * bins.length)
        )
      );
      counts[idx] += 1;
    }
    return counts;
  }, [bins.length, searchQuery, spanStart, totalSpan, transcript.segments]);

  const maxSearchSpike = useMemo(
    () => Math.max(0, ...searchMatchesByBin),
    [searchMatchesByBin]
  );

  const maxWpm = useMemo(
    () => Math.max(120, ...bins.map((b) => b.wpm)),
    [bins]
  );

  const svgWidth = 600;
  const svgHeight = 96;

  const { linePath, areaPath, wpmLinePath } = useMemo(() => {
    if (bins.length === 0) {
      return { linePath: "", areaPath: "", wpmLinePath: "" };
    }
    const step = svgWidth / bins.length;
    const densityPts = bins.map((b, i) => ({
      x: i * step + step / 2,
      y: svgHeight - 8 - (Math.min(100, Math.max(0, b.density_score)) / 100) * (svgHeight - 18),
    }));
    const wpmPts = bins.map((b, i) => ({
      x: i * step + step / 2,
      y: svgHeight - 8 - (Math.min(maxWpm, Math.max(0, b.wpm)) / maxWpm) * (svgHeight - 24),
    }));

    const densityPaths = buildSmoothAreaPath(densityPts, svgHeight);
    const wpmPaths = buildSmoothAreaPath(wpmPts, svgHeight);
    return {
      linePath: densityPaths.linePath,
      areaPath: densityPaths.areaPath,
      wpmLinePath: wpmPaths.linePath,
    };
  }, [bins, maxWpm]);

  const playheadPct = useMemo(() => {
    if (currentTime < 0) return null;
    const pct = ((currentTime - spanStart) / totalSpan) * 100;
    return Math.min(100, Math.max(0, pct));
  }, [currentTime, spanStart, totalSpan]);

  const paceBadge = useMemo(() => {
    const wpm = transcript.speaking_pace_wpm;
    if (wpm <= 0) {
      return {
        label: "N/A",
        cls: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300",
      };
    }
    if (wpm < 130) {
      return {
        label: `Calm (${wpm} WPM)`,
        cls: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
      };
    }
    if (wpm <= 175) {
      return {
        label: `Balanced (${wpm} WPM)`,
        cls: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      };
    }
    return {
      label: `Fast (${wpm} WPM)`,
      cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
    };
  }, [transcript.speaking_pace_wpm]);

  const vocabRichness = useMemo(() => {
    if (
      typeof transcript.vocabulary_richness === "number" &&
      transcript.vocabulary_richness > 0
    ) {
      return transcript.vocabulary_richness;
    }
    const words = transcript.paragraph_text.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return 0;
    return Number(((new Set(words).size / words.length) * 100).toFixed(1));
  }, [transcript]);

  const hoveredBin = hoveredIdx !== null ? bins[hoveredIdx] : null;
  const hoveredSearchCount =
    hoveredIdx !== null ? searchMatchesByBin[hoveredIdx] || 0 : 0;

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-sm dark:border-zinc-800/80 dark:bg-zinc-900/70">
      {/* Header Row */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
          <Activity className="h-3.5 w-3.5 text-rose-500" />
          <span>Lecture Pulse &amp; Density</span>
        </div>

        <div className="flex items-center gap-3 text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            Density
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-3 bg-sky-400" />
            Pace
          </span>
          {maxSearchSpike > 0 && (
            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-300">
              <Search className="h-2.5 w-2.5" />
              Matches
            </span>
          )}
        </div>
      </div>

      {/* Interactive Sparkline Canvas */}
      <div
        className="relative h-24 w-full select-none rounded-xl border border-zinc-100 bg-zinc-50/70 dark:border-zinc-800/80 dark:bg-zinc-950/60"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {/* SVG Area + Pace Line + Search Spike Bars */}
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          preserveAspectRatio="none"
          className="h-full w-full overflow-hidden rounded-xl"
          aria-label="Lecture information density and speaking pace timeline"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#f43f5e" stopOpacity="0.03" />
            </linearGradient>
          </defs>

          {/* Subtle per-bin density bars */}
          {bins.map((b, i) => {
            const step = svgWidth / bins.length;
            const barH = (Math.min(100, Math.max(0, b.density_score)) / 100) * (svgHeight - 16);
            const isHovered = hoveredIdx === i;
            return (
              <rect
                key={`bar-${i}`}
                x={(i * step + step * 0.22).toFixed(2)}
                y={(svgHeight - barH).toFixed(2)}
                width={(step * 0.56).toFixed(2)}
                height={barH.toFixed(2)}
                rx="1.5"
                fill={isHovered ? "rgba(244,63,94,0.35)" : "rgba(244,63,94,0.12)"}
              />
            );
          })}

          {/* Density area & curve */}
          {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="#f43f5e"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          )}

          {/* Speaking pace secondary line */}
          {wpmLinePath && (
            <path
              d={wpmLinePath}
              fill="none"
              stroke="#38bdf8"
              strokeWidth="1.5"
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
              opacity="0.85"
            />
          )}

          {/* Live Search Match Spikes */}
          {maxSearchSpike > 0 &&
            searchMatchesByBin.map((count, i) => {
              if (count <= 0) return null;
              const step = svgWidth / bins.length;
              const spikeH = Math.max(12, (count / maxSearchSpike) * (svgHeight - 14));
              return (
                <rect
                  key={`spike-${i}`}
                  x={(i * step + step * 0.3).toFixed(2)}
                  y={(svgHeight - spikeH).toFixed(2)}
                  width={(step * 0.4).toFixed(2)}
                  height={spikeH.toFixed(2)}
                  rx="2"
                  fill="#f59e0b"
                  opacity="0.9"
                />
              );
            })}
        </svg>

        {/* Interactive Click/Hover Columns */}
        <div className="absolute inset-0 flex">
          {bins.map((bin, idx) => (
            <button
              key={`hit-${idx}`}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onFocus={() => setHoveredIdx(idx)}
              onClick={() => onSeekAndScroll(bin.start_sec)}
              aria-label={`Jump to ${formatTimestamp(bin.start_sec)} · ${bin.wpm} WPM · ${bin.dominant_topic}`}
              className="h-full flex-1 cursor-pointer bg-transparent focus:outline-none"
            />
          ))}
        </div>

        {/* User Bookmark Star Markers */}
        {bookmarkedTimestamps.map((ts) => {
          const pct = Math.min(
            98,
            Math.max(2, ((ts - spanStart) / totalSpan) * 100)
          );
          return (
            <button
              key={`bm-${ts}`}
              type="button"
              onClick={() => onSeekAndScroll(ts)}
              title={`Bookmarked at ${formatTimestamp(ts)}`}
              style={{ left: `${pct}%` }}
              className="absolute top-1.5 -translate-x-1/2 rounded-full bg-white/90 p-0.5 shadow-xs transition-transform hover:scale-125 dark:bg-zinc-900/90"
            >
              <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-500" />
            </button>
          );
        })}

        {/* Live Playback Playhead */}
        {playheadPct !== null && (
          <div
            style={{ left: `${playheadPct}%` }}
            className="pointer-events-none absolute inset-y-0 w-0.5 bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)]"
          >
            <div className="absolute -top-1 -left-1 h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-white dark:ring-zinc-950" />
          </div>
        )}

        {/* Hover Tooltip */}
        {hoveredBin && hoveredIdx !== null && (
          <div
            style={{
              left: `${Math.min(
                82,
                Math.max(18, ((hoveredIdx + 0.5) / bins.length) * 100)
              )}%`,
            }}
            className="pointer-events-none absolute -top-9 z-20 -translate-x-1/2 whitespace-nowrap rounded-lg border border-zinc-200 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-white shadow-lg dark:border-zinc-700 dark:bg-zinc-800"
          >
            <span className="font-mono text-rose-300">
              {formatTimestamp(hoveredBin.start_sec)}
            </span>{" "}
            • {hoveredBin.wpm} WPM • Topic: {hoveredBin.dominant_topic}
            {hoveredSearchCount > 0 ? ` • ${hoveredSearchCount} matches` : ""}
          </div>
        )}
      </div>

      {/* Mini Lecture DNA Bar */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-2.5 text-[11px] dark:border-zinc-800/80">
        <span className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-0.5 font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
          <BookOpen className="h-3 w-3 text-indigo-500" />
          Vocab Richness:{" "}
          <strong className="font-mono">{vocabRichness}%</strong>
        </span>

        <span
          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium ${paceBadge.cls}`}
        >
          {paceBadge.label}
        </span>

        <span className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-0.5 font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
          <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
          {bookmarkedTimestamps.length} Bookmarks
        </span>

        <span className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-0.5 font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
          <Globe className="h-3 w-3 text-emerald-500" />
          {transcript.language}
        </span>
      </div>
    </div>
  );
}
