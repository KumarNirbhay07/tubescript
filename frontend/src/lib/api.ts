import type {
  AiChatMessage,
  AiPreset,
  AiProvider,
  BatchJobResponse,
  ExportFormat,
  ExportMode,
  FlashcardItem,
  PlaylistResolveResponse,
  PromptPresetKey,
  StudyDeckResponse,
  StudyRadarPayload,
  TranscriptResponse,
  TranscriptSegment,
  TranslationLanguageOption,
} from "@/types/transcript";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "") || "http://localhost:8000";

export const FALLBACK_TRANSLATION_LANGUAGES: TranslationLanguageOption[] = [
  { language: "English", language_code: "en" },
  { language: "Hindi", language_code: "hi" },
  { language: "Spanish", language_code: "es" },
  { language: "French", language_code: "fr" },
  { language: "German", language_code: "de" },
  { language: "Japanese", language_code: "ja" },
  { language: "Portuguese", language_code: "pt" },
  { language: "Arabic", language_code: "ar" },
  { language: "Korean", language_code: "ko" },
];

export class ApiError extends Error {
  status: number;
  errorCode: string;

  constructor(message: string, status: number, errorCode = "API_ERROR") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.errorCode = errorCode;
  }
}

async function parseErrorResponse(res: Response): Promise<ApiError> {
  try {
    const body = await res.json();
    const detail = body?.detail;
    if (typeof detail === "string") {
      return new ApiError(detail, res.status);
    }
    if (detail && typeof detail === "object") {
      return new ApiError(
        detail.message || "Request failed.",
        res.status,
        detail.error_code || "API_ERROR"
      );
    }
  } catch {
    // Ignore JSON parse errors on non-JSON responses
  }
  return new ApiError(`Request failed with status ${res.status}.`, res.status);
}

export async function fetchTranscript(
  url: string,
  lang?: string,
  translateTo?: string
): Promise<TranscriptResponse> {
  const res = await fetch(`${API_BASE}/api/transcript`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url,
      lang: lang || undefined,
      translate_to: translateTo || undefined,
    }),
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  return res.json();
}

export async function translateTranscript(
  url: string,
  translateTo: string,
  lang?: string
): Promise<TranscriptResponse> {
  const res = await fetch(`${API_BASE}/api/transcript/translate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url,
      lang: lang || undefined,
      translate_to: translateTo,
    }),
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  return res.json();
}

function triggerClientDownload(
  content: string,
  mimeType: string,
  filename: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}

function formatSrtTimestamp(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const hrs = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(
    2,
    "0"
  )}:${String(secs).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

function buildLocalExport(
  data: TranscriptResponse,
  format: ExportFormat,
  mode: ExportMode
): { content: string; mime: string; filename: string } {
  const translatedSegs = data.translated_segments || [];
  const effectiveMode: ExportMode =
    mode !== "original" && translatedSegs.length > 0 ? mode : "original";
  const suffix = effectiveMode === "original" ? "" : `-${effectiveMode}`;
  const base = `tubescript-${data.video_id}${suffix}`;

  if (format === "txt") {
    if (effectiveMode === "translated") {
      return {
        content: translatedSegs.map((s) => s.text).join(" "),
        mime: "text/plain;charset=utf-8",
        filename: `${base}.txt`,
      };
    }
    if (effectiveMode === "bilingual") {
      const blocks = data.segments.map((orig, i) => {
        const trans = translatedSegs[i];
        return `[${formatTimestamp(orig.start)}]\n${data.language_code}: ${orig.text}\n${
          data.translated_language_code || "tr"
        }: ${trans?.text || ""}`;
      });
      return {
        content: blocks.join("\n\n"),
        mime: "text/plain;charset=utf-8",
        filename: `${base}.txt`,
      };
    }
    return {
      content: data.paragraph_text,
      mime: "text/plain;charset=utf-8",
      filename: `${base}.txt`,
    };
  }

  if (format === "srt") {
    const srt = data.segments
      .map((orig, i) => {
        const start = formatSrtTimestamp(orig.start);
        const end = formatSrtTimestamp(orig.start + Math.max(0.5, orig.duration));
        const trans = translatedSegs[i];
        const body =
          effectiveMode === "translated"
            ? trans?.text || orig.text
            : effectiveMode === "bilingual"
            ? `${orig.text}\n${trans?.text || ""}`
            : orig.text;
        return `${i + 1}\n${start} --> ${end}\n${body}\n`;
      })
      .join("\n");
    return {
      content: srt,
      mime: "application/x-subrip;charset=utf-8",
      filename: `${base}.srt`,
    };
  }

  if (format === "md") {
    const header = [
      `# ${data.title}`,
      "",
      `- **Channel:** ${data.channel_name}`,
      `- **URL:** https://www.youtube.com/watch?v=${data.video_id}`,
      `- **Export Mode:** ${effectiveMode}`,
      `- **Speaking Pace:** ${data.speaking_pace_wpm} WPM`,
      "",
    ];
    if (effectiveMode === "bilingual") {
      const table = [
        "## Bilingual Side-by-Side Transcript",
        "",
        `| Time | ${data.language} | ${data.translated_language || "Translation"} |`,
        "| --- | --- | --- |",
        ...data.segments.map((orig, i) => {
          const trans = translatedSegs[i];
          return `| \`${formatTimestamp(orig.start)}\` | ${orig.text.replace(
            /\|/g,
            "/"
          )} | ${(trans?.text || "").replace(/\|/g, "/")} |`;
        }),
      ];
      return {
        content: [...header, ...table].join("\n"),
        mime: "text/markdown;charset=utf-8",
        filename: `${base}.md`,
      };
    }

    const activeSegs =
      effectiveMode === "translated" ? translatedSegs : data.segments;
    const md = [
      ...header,
      "## Chapters",
      ...(data.auto_chapters ?? []).map(
        (ch) =>
          `- **[${formatTimestamp(ch.start_time)} - ${formatTimestamp(
            ch.end_time
          )}] ${ch.title}:** ${ch.summary_snippet}`
      ),
      "",
      "## Key Takeaways",
      ...data.key_takeaways.map(
        (tk) => `- **[${formatTimestamp(tk.start)}]** ${tk.text}`
      ),
      "",
      "## Transcript",
      ...activeSegs.map(
        (seg) => `- **[${formatTimestamp(seg.start)}]** ${seg.text}`
      ),
    ].join("\n");
    return {
      content: md,
      mime: "text/markdown;charset=utf-8",
      filename: `${base}.md`,
    };
  }

  if (format === "notion_md") {
    const safeTitle = data.title.replace(/"/g, '\\"');
    const safeChannel = data.channel_name.replace(/"/g, '\\"');
    const ytUrl = `https://www.youtube.com/watch?v=${data.video_id}`;
    const tags = JSON.stringify(data.top_keywords.slice(0, 8));
    const activeSegs =
      effectiveMode === "translated" ? translatedSegs : data.segments;
    const notionMd = [
      "---",
      `title: "${safeTitle}"`,
      `channel: "${safeChannel}"`,
      `video_id: "${data.video_id}"`,
      `url: "${ytUrl}"`,
      `language: "${data.language_code}"`,
      `duration: "${formatTimestamp(data.duration_seconds)}"`,
      `word_count: ${data.word_count}`,
      `speaking_pace_wpm: ${data.speaking_pace_wpm}`,
      `tags: ${tags}`,
      "---",
      "",
      `# ${data.title}`,
      "",
      ytUrl,
      "",
      `> **Study Metadata** — ${data.channel_name} · ${formatTimestamp(
        data.duration_seconds
      )} · ${data.word_count} words · ${data.speaking_pace_wpm} WPM`,
      "",
      "## Key Takeaways",
      ...(data.key_takeaways.length > 0
        ? data.key_takeaways.map(
            (tk) =>
              `- **[${formatTimestamp(tk.start)}](${ytUrl}&t=${Math.floor(
                tk.start
              )}s)** ${tk.text}`
          )
        : ["- _No key takeaways extracted._"]),
      "",
      `## Chapters (${data.chapter_source ?? "auto"})`,
      ...((data.auto_chapters ?? []).length > 0
        ? (data.auto_chapters ?? []).map(
            (ch) =>
              `- **[${formatTimestamp(ch.start_time)} - ${formatTimestamp(
                ch.end_time
              )}] ${ch.title}** — ${ch.summary_snippet}`
          )
        : ["- _No chapters detected._"]),
      "",
      "## Full Transcript",
      "",
      activeSegs.map((s) => s.text).join(" "),
      "",
      "## Timestamped Segments",
      ...activeSegs.map(
        (seg) => `- **[${formatTimestamp(seg.start)}]** ${seg.text}`
      ),
      "",
    ].join("\n");
    return {
      content: notionMd,
      mime: "text/markdown;charset=utf-8",
      filename: `${base}-notion.md`,
    };
  }

  return {
    content: JSON.stringify(data, null, 2),
    mime: "application/json;charset=utf-8",
    filename: `${base}.json`,
  };
}

export async function downloadTranscriptExport(
  data: TranscriptResponse,
  format: ExportFormat,
  exportMode: ExportMode = "original"
): Promise<void> {
  if (data.source_engine === "sample-demo") {
    const local = buildLocalExport(data, format, exportMode);
    triggerClientDownload(local.content, local.mime, local.filename);
    return;
  }

  const params = new URLSearchParams({
    url: data.video_id,
    format,
    export_mode: exportMode,
  });
  if (data.language_code) {
    params.set("lang", data.language_code);
  }
  if (data.translated_language_code) {
    params.set("translate_to", data.translated_language_code);
  }

  const res = await fetch(`${API_BASE}/api/export?${params.toString()}`);
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition");
  const fallbackExt = format === "notion_md" ? "notion.md" : format;
  let filename = `tubescript-${data.video_id}.${fallbackExt}`;
  const match = disposition?.match(/filename="?([^"]+)"?/i);
  if (match?.[1]) {
    filename = match[1];
  }

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}

export function exportHighlightsMarkdown(
  data: TranscriptResponse,
  starredSegments: TranscriptSegment[]
): void {
  const lines = [
    `# Starred Highlights: ${data.title}`,
    "",
    `- **Channel:** ${data.channel_name}`,
    `- **Video URL:** https://www.youtube.com/watch?v=${data.video_id}`,
    `- **Language:** ${data.language} (${data.language_code})`,
    `- **Highlights Count:** ${starredSegments.length}`,
    "",
    "## Highlighted Moments",
    "",
    ...starredSegments.map(
      (seg) =>
        `- **[${formatTimestamp(seg.start)}](https://www.youtube.com/watch?v=${
          data.video_id
        }&t=${Math.floor(seg.start)}s)** — ${seg.text}`
    ),
    "",
  ];
  triggerClientDownload(
    lines.join("\n"),
    "text/markdown;charset=utf-8",
    `tubescript-highlights-${data.video_id}.md`
  );
}

export function exportPersonalNotesMarkdown(
  data: TranscriptResponse,
  noteBody: string
): void {
  const ytUrl = `https://www.youtube.com/watch?v=${data.video_id}`;
  // Turn inline [MM:SS] markers into clickable YouTube deep links in exported Markdown
  const linkedBody = noteBody.replace(
    /\[(?:(\d+):)?(\d{1,2}):(\d{2})\]/g,
    (match, hrsRaw, minsRaw, secsRaw) => {
      const hrs = hrsRaw ? Number.parseInt(hrsRaw, 10) : 0;
      const mins = Number.parseInt(minsRaw, 10);
      const secs = Number.parseInt(secsRaw, 10);
      const totalSec = hrs * 3600 + mins * 60 + secs;
      return `[${match}](${ytUrl}&t=${totalSec}s)`;
    }
  );

  const lines = [
    `# Notes: ${data.title}`,
    "",
    `- **Channel:** ${data.channel_name}`,
    `- **Video URL:** ${ytUrl}`,
    `- **Exported:** ${new Date().toISOString()}`,
    "",
    "---",
    "",
    linkedBody.trim() || "_No notes recorded yet._",
    "",
  ];
  triggerClientDownload(
    lines.join("\n"),
    "text/markdown;charset=utf-8",
    `tubescript-notes-${data.video_id}.md`
  );
}

export function formatTimestamp(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(
      2,
      "0"
    )}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export const AI_PROMPT_PRESETS: {
  key: PromptPresetKey;
  label: string;
  description: string;
  systemPrompt: string;
}[] = [
  {
    key: "study-notes",
    label: "Structured Study Notes",
    description: "Hierarchical outline, definitions & examples",
    systemPrompt:
      "You are an expert academic tutor. Transform this YouTube transcript into clean, structured study notes with hierarchical headings, key definitions, concrete examples mentioned by the speaker, and 3 self-check review questions at the end.",
  },
  {
    key: "exam-cheat-sheet",
    label: "Exam Revision Cheat Sheet",
    description: "High-yield facts, formulas & rapid recall bullets",
    systemPrompt:
      "You are creating a high-yield exam revision cheat sheet. Condense this YouTube transcript into ultra-concise bullet points covering core principles, must-know terms, common pitfalls, and rapid-recall flashcards (Q -> A).",
  },
  {
    key: "code-math-formula",
    label: "Code, Math & Formula Extractor",
    description: "Extract algorithms, equations & technical steps",
    systemPrompt:
      "You are a senior software & mathematics engineer. Extract every algorithm, equation, architectural pattern, technical parameter, and step-by-step workflow described in this transcript. Format equations in LaTeX and technical steps as clean numbered lists.",
  },
  {
    key: "executive-tldr",
    label: "60-Second Executive TL;DR",
    description: "Core thesis, 5 key insights & action items",
    systemPrompt:
      "You are an executive briefing analyst. Summarize this YouTube transcript so it can be read in 60 seconds: 1) One-sentence core thesis, 2) Top 5 strategic takeaways, and 3) Concrete next-step action items.",
  },
];

export function buildAiPromptWithPreset(
  data: TranscriptResponse,
  presetKey: PromptPresetKey
): string {
  const preset =
    AI_PROMPT_PRESETS.find((item) => item.key === presetKey) ??
    AI_PROMPT_PRESETS[0];

  return [
    preset.systemPrompt,
    "",
    `Title: ${data.title}`,
    `Channel: ${data.channel_name}`,
    `Video URL: https://www.youtube.com/watch?v=${data.video_id}`,
    `Language: ${data.language} (${data.language_code})`,
    `Word Count: ${data.word_count.toLocaleString()} | Speaking Pace: ${data.speaking_pace_wpm} WPM`,
    "",
    "--- TRANSCRIPT START ---",
    data.paragraph_text,
    "--- TRANSCRIPT END ---",
  ].join("\n");
}

export async function resolvePlaylist(
  url: string
): Promise<PlaylistResolveResponse> {
  const res = await fetch(`${API_BASE}/api/playlist/resolve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return res.json();
}

export async function startBatchExtract(
  urls: string[],
  lang?: string
): Promise<BatchJobResponse> {
  const res = await fetch(`${API_BASE}/api/batch/extract`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ urls, lang: lang || undefined }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return res.json();
}

export async function fetchBatchJob(jobId: string): Promise<BatchJobResponse> {
  const res = await fetch(`${API_BASE}/api/batch/${encodeURIComponent(jobId)}`);
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return res.json();
}

export async function retryBatchJobItem(
  jobId: string,
  index: number,
  lang?: string
): Promise<BatchJobResponse> {
  const params = new URLSearchParams();
  if (lang) params.set("lang", lang);
  const qs = params.toString();
  const res = await fetch(
    `${API_BASE}/api/batch/${encodeURIComponent(jobId)}/retry/${index}${
      qs ? `?${qs}` : ""
    }`,
    { method: "POST" }
  );
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return res.json();
}

export async function downloadBatchExport(
  jobId: string,
  format: "md" | "zip",
  playlistTitle?: string,
  zipFileFormat: "md" | "txt" | "srt" = "md"
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/batch/export`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      job_id: jobId,
      playlist_title: playlistTitle || undefined,
      format,
      zip_file_format: zipFileFormat,
    }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition");
  let filename =
    format === "zip" ? "tubescript-bundle.zip" : "tubescript-study-guide.md";
  const match = disposition?.match(/filename="?([^"]+)"?/i);
  if (match?.[1]) {
    filename = match[1];
  }

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}

export async function analyzeStudyRadar(
  segments: TranscriptSegment[]
): Promise<StudyRadarPayload> {
  const res = await fetch(`${API_BASE}/api/analyze/radar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ segments }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return res.json();
}

export function buildStudyRadarMarkdown(
  data: TranscriptResponse,
  radar: StudyRadarPayload
): string {
  const lines: string[] = [
    `# Study Radar: ${data.title}`,
    "",
    `- **Channel:** ${data.channel_name}`,
    `- **URL:** https://www.youtube.com/watch?v=${data.video_id}`,
    "",
    "## Concepts & Technical Entities",
    "",
    ...(radar.tech_entities.length > 0
      ? radar.tech_entities.map(
          (e) =>
            `- **${e.term}** (${e.category}, ×${e.count}) — first at [${formatTimestamp(
              e.first_timestamp
            )}]`
        )
      : ["- None detected"]),
    "",
    "## Key Definitions & Rules",
    "",
    ...(radar.definitions_and_rules.length > 0
      ? radar.definitions_and_rules.map(
          (d) => `- **[${formatTimestamp(d.start)}]** ${d.text}`
        )
      : ["- None detected"]),
    "",
    "## Stats, Complexities & Formulas",
    "",
    ...(radar.metrics_and_facts.length > 0
      ? radar.metrics_and_facts.map(
          (m) =>
            `- **[${formatTimestamp(m.start)}]${
              m.tag ? ` (${m.tag})` : ""
            }** ${m.text}`
        )
      : ["- None detected"]),
    "",
    "## Questions Raised in Lecture",
    "",
    ...(radar.questions_raised.length > 0
      ? radar.questions_raised.map(
          (q) => `- **[${formatTimestamp(q.start)}]** ${q.text}`
        )
      : ["- None detected"]),
    "",
  ];
  return lines.join("\n");
}

export async function fetchStudyDeck(
  transcript: TranscriptResponse
): Promise<StudyDeckResponse> {
  const res = await fetch(`${API_BASE}/api/study/deck`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ transcript }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return res.json();
}

export async function downloadAnkiExport(
  videoId: string,
  title: string,
  flashcards: FlashcardItem[]
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/study/export-anki`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      video_id: videoId,
      title,
      flashcards,
      delimiter: "csv",
    }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition");
  let filename = `tubescript-anki-${videoId}.csv`;
  const match = disposition?.match(/filename="?([^"]+)"?/i);
  if (match?.[1]) {
    filename = match[1];
  }

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}

async function consumeSseStream(
  res: Response,
  onToken: (text: string) => void
): Promise<void> {
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  const reader = res.body?.getReader();
  if (!reader) {
    throw new ApiError("Streaming response body is unavailable.", 500);
  }

  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const events = buffer.split("\n\n");
    buffer = events.pop() ?? "";

    for (const rawEvent of events) {
      const dataLine = rawEvent
        .split("\n")
        .find((line) => line.startsWith("data:"));
      if (!dataLine) continue;
      const payloadStr = dataLine.slice(5).trim();
      if (!payloadStr) continue;

      let parsed: { type?: string; text?: string; message?: string; status?: number };
      try {
        parsed = JSON.parse(payloadStr);
      } catch {
        continue;
      }

      if (parsed.type === "token" && parsed.text) {
        onToken(parsed.text);
      } else if (parsed.type === "error") {
        throw new ApiError(
          parsed.message || "AI stream error.",
          parsed.status || 500,
          "AI_STREAM_ERROR"
        );
      }
    }
  }
}

export async function streamAiGenerate(params: {
  provider: AiProvider;
  apiKey: string;
  model?: string;
  preset: AiPreset;
  transcript: TranscriptResponse;
  onToken: (text: string) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const res = await fetch(`${API_BASE}/api/ai/generate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-AI-Api-Key": params.apiKey,
    },
    body: JSON.stringify({
      provider: params.provider,
      model: params.model || undefined,
      preset: params.preset,
      video_id: params.transcript.video_id,
      title: params.transcript.title,
      language: params.transcript.language,
      segments: params.transcript.segments,
    }),
    signal: params.signal,
  });
  await consumeSseStream(res, params.onToken);
}

export async function streamAiChat(params: {
  provider: AiProvider;
  apiKey: string;
  model?: string;
  transcript: TranscriptResponse;
  messages: AiChatMessage[];
  onToken: (text: string) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const res = await fetch(`${API_BASE}/api/ai/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-AI-Api-Key": params.apiKey,
    },
    body: JSON.stringify({
      provider: params.provider,
      model: params.model || undefined,
      video_id: params.transcript.video_id,
      title: params.transcript.title,
      language: params.transcript.language,
      segments: params.transcript.segments,
      messages: params.messages,
    }),
    signal: params.signal,
  });
  await consumeSseStream(res, params.onToken);
}

export const COPILOT_PRESETS: {
  key: AiPreset;
  label: string;
  description: string;
  promptIntro: string;
}[] = [
  {
    key: "cornell_notes",
    label: "Cornell Notes",
    description: "Cue questions, detailed notes & synthesis",
    promptIntro:
      "Create structured Cornell Notes (Cue Questions, Detailed Notes with [MM:SS] citations, and a 3-sentence Summary) strictly from this transcript:",
  },
  {
    key: "exam_cheatsheet",
    label: "Exam Cheat Sheet",
    description: "Core definitions, formulas & rapid recall Q&A",
    promptIntro:
      "Create a high-yield Exam Revision Cheat Sheet (Core Definitions, Formulas/Metrics, Pitfalls, and 5 Rapid-Recall Q&As) strictly from this transcript:",
  },
  {
    key: "code_formula_extract",
    label: "Code & Formulas",
    description: "Algorithms, LaTeX equations & technical steps",
    promptIntro:
      "Extract every algorithm, code pattern, equation (in LaTeX), and technical parameter with [MM:SS] citations strictly from this transcript:",
  },
  {
    key: "eli5_summary",
    label: "ELI5 Summary",
    description: "Plain-language intuition & analogies",
    promptIntro:
      "Explain this video like I'm 5 with plain-language intuition, analogies, and [MM:SS] citations strictly from this transcript:",
  },
  {
    key: "action_items",
    label: "Action Items",
    description: "Step-by-step playbook & practical takeaways",
    promptIntro:
      "Extract concrete Action Items, tools referenced, and key takeaways with [MM:SS] citations strictly from this transcript:",
  },
];

export function buildZeroCostCopilotPrompt(
  data: TranscriptResponse,
  preset: AiPreset
): string {
  const chosen =
    COPILOT_PRESETS.find((p) => p.key === preset) ?? COPILOT_PRESETS[0];
  const timestamped = data.segments
    .map((seg) => `[${formatTimestamp(seg.start)}] ${seg.text}`)
    .join("\n");

  return [
    chosen.promptIntro,
    "",
    `Title: ${data.title}`,
    `Channel: ${data.channel_name}`,
    `URL: https://www.youtube.com/watch?v=${data.video_id}`,
    "",
    "--- TIMESTAMPED TRANSCRIPT ---",
    timestamped,
  ].join("\n");
}
