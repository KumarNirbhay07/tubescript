"use client";

import { formatTimestamp } from "@/lib/api";
import type { TranscriptResponse, TranscriptSegment } from "@/types/transcript";

interface PrintableStudySheetProps {
  transcript: TranscriptResponse;
  starredSegments: TranscriptSegment[];
}

export default function PrintableStudySheet({
  transcript,
  starredSegments,
}: PrintableStudySheetProps) {
  const chapters = transcript.auto_chapters ?? [];
  const takeaways = transcript.key_takeaways ?? [];
  const keywords = transcript.top_keywords ?? [];
  const youtubeUrl = `https://www.youtube.com/watch?v=${transcript.video_id}`;

  return (
    <article
      className="print-only hidden bg-white text-zinc-950"
      aria-label="Printable PDF Study Sheet"
    >
      {/* Header */}
      <header className="border-b-2 border-zinc-900 pb-4">
        <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-widest text-zinc-600">
          <span>TubeScript Academic Study Handout</span>
          <span>
            {transcript.language} ({transcript.language_code}) ·{" "}
            {transcript.is_generated ? "Auto Captions" : "Manual Captions"}
          </span>
        </div>
        <h1 className="mt-2 text-2xl font-bold leading-snug text-black">
          {transcript.title}
        </h1>
        <p className="mt-1 text-sm font-medium text-zinc-800">
          Channel: {transcript.channel_name}
        </p>
        <p className="mt-0.5 font-mono text-xs text-zinc-600">{youtubeUrl}</p>

        {/* Stats Strip */}
        <div className="mt-3 grid grid-cols-4 gap-2 rounded-md border border-zinc-300 bg-zinc-50 p-2.5 text-xs">
          <div>
            <div className="text-[10px] font-semibold uppercase text-zinc-500">
              Duration
            </div>
            <div className="font-mono font-bold text-black">
              {formatTimestamp(transcript.duration_seconds)}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase text-zinc-500">
              Word Count
            </div>
            <div className="font-mono font-bold text-black">
              {transcript.word_count.toLocaleString()} words
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase text-zinc-500">
              Reading Time
            </div>
            <div className="font-mono font-bold text-black">
              {transcript.estimated_reading_time_minutes.toFixed(1)} min
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase text-zinc-500">
              Speaking Pace
            </div>
            <div className="font-mono font-bold text-black">
              {transcript.speaking_pace_wpm} WPM
            </div>
          </div>
        </div>

        {keywords.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-semibold text-zinc-700">Core Topics:</span>
            {keywords.map((kw) => (
              <span
                key={kw}
                className="rounded border border-zinc-300 bg-white px-2 py-0.5 text-[11px] font-medium text-zinc-800"
              >
                {kw}
              </span>
            ))}
          </div>
        )}
      </header>

      {/* Key Takeaways */}
      {takeaways.length > 0 && (
        <section className="print-avoid-break mt-5">
          <h2 className="border-b border-zinc-300 pb-1 text-sm font-bold uppercase tracking-wider text-black">
            Key Takeaways
          </h2>
          <ul className="mt-2.5 space-y-2 text-[13px] leading-relaxed text-zinc-900">
            {takeaways.map((tk, idx) => (
              <li key={`${tk.start}-${idx}`} className="flex gap-2.5">
                <span className="mt-0.5 shrink-0 font-mono text-[11px] font-bold text-zinc-700">
                  [{formatTimestamp(tk.start)}]
                </span>
                <span>{tk.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Chapters */}
      {chapters.length > 0 && (
        <section className="print-avoid-break mt-5">
          <h2 className="border-b border-zinc-300 pb-1 text-sm font-bold uppercase tracking-wider text-black">
            Lecture Outline & Chapters ({transcript.chapter_source ?? "auto"})
          </h2>
          <div className="mt-2.5 space-y-2 text-[13px]">
            {chapters.map((ch, idx) => (
              <div
                key={`${ch.start_time}-${idx}`}
                className="rounded border border-zinc-200 px-3 py-2"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold text-black">
                    {idx + 1}. {ch.title}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-zinc-600">
                    {formatTimestamp(ch.start_time)} – {formatTimestamp(ch.end_time)}
                  </span>
                </div>
                {ch.summary_snippet && (
                  <p className="mt-0.5 text-xs text-zinc-700">
                    {ch.summary_snippet}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Starred Highlights */}
      {starredSegments.length > 0 && (
        <section className="print-avoid-break mt-5">
          <h2 className="border-b border-zinc-300 pb-1 text-sm font-bold uppercase tracking-wider text-black">
            Starred Highlights ({starredSegments.length})
          </h2>
          <ul className="mt-2.5 space-y-1.5 text-[13px] leading-relaxed text-zinc-900">
            {starredSegments.map((seg, idx) => (
              <li key={`${seg.start}-${idx}`} className="flex gap-2.5">
                <span className="shrink-0 font-mono text-[11px] font-bold text-zinc-700">
                  [{formatTimestamp(seg.start)}]
                </span>
                <span>{seg.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Clean Transcript */}
      <section className="mt-6">
        <h2 className="border-b border-zinc-300 pb-1 text-sm font-bold uppercase tracking-wider text-black">
          Clean Study Transcript
        </h2>
        <div className="mt-3 space-y-2 text-[12.5px] leading-relaxed text-zinc-900">
          {transcript.segments.map((seg, idx) => (
            <p key={`${seg.start}-${idx}`} className="flex gap-2.5">
              <span className="shrink-0 font-mono text-[11px] text-zinc-500">
                [{formatTimestamp(seg.start)}]
              </span>
              <span>{seg.text}</span>
            </p>
          ))}
        </div>
      </section>

      <footer className="mt-8 border-t border-zinc-300 pt-2 text-center text-[10px] text-zinc-500">
        Generated with TubeScript · {youtubeUrl}
      </footer>
    </article>
  );
}
