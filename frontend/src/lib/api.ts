import type {
  ExportFormat,
  PromptPresetKey,
  TranscriptResponse,
  TranscriptSegment,
} from "@/types/transcript";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "") || "http://localhost:8000";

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
  lang?: string
): Promise<TranscriptResponse> {
  const res = await fetch(`${API_BASE}/api/transcript`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, lang: lang || undefined }),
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

export async function downloadTranscriptExport(
  data: TranscriptResponse,
  format: ExportFormat
): Promise<void> {
  // Handle sample demo or offline cached fallback cleanly if backend is rate-limited
  if (data.source_engine === "sample-demo") {
    const base = `tubescript-${data.video_id}`;
    if (format === "txt") {
      triggerClientDownload(
        data.paragraph_text,
        "text/plain;charset=utf-8",
        `${base}.txt`
      );
      return;
    }
    if (format === "srt") {
      const srt = data.segments
        .map((seg, i) => {
          const start = formatSrtTimestamp(seg.start);
          const end = formatSrtTimestamp(seg.start + Math.max(0.5, seg.duration));
          return `${i + 1}\n${start} --> ${end}\n${seg.text}\n`;
        })
        .join("\n");
      triggerClientDownload(srt, "application/x-subrip;charset=utf-8", `${base}.srt`);
      return;
    }
    if (format === "md") {
      const md = [
        `# ${data.title}`,
        "",
        `- **Channel:** ${data.channel_name}`,
        `- **URL:** https://www.youtube.com/watch?v=${data.video_id}`,
        `- **Speaking Pace:** ${data.speaking_pace_wpm} WPM`,
        "",
        "## Key Takeaways",
        ...data.key_takeaways.map(
          (tk) => `- **[${formatTimestamp(tk.start)}]** ${tk.text}`
        ),
        "",
        "## Transcript",
        ...data.segments.map(
          (seg) => `- **[${formatTimestamp(seg.start)}]** ${seg.text}`
        ),
      ].join("\n");
      triggerClientDownload(md, "text/markdown;charset=utf-8", `${base}.md`);
      return;
    }
    triggerClientDownload(
      JSON.stringify(data, null, 2),
      "application/json;charset=utf-8",
      `${base}.json`
    );
    return;
  }

  const params = new URLSearchParams({
    url: data.video_id,
    format,
  });
  if (data.language_code) {
    params.set("lang", data.language_code);
  }

  const res = await fetch(`${API_BASE}/api/export?${params.toString()}`);
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition");
  let filename = `tubescript-${data.video_id}.${format}`;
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
        `- **[${formatTimestamp(seg.start)}](https://www.youtube.com/watch?v=${data.video_id}&t=${Math.floor(seg.start)}s)** — ${seg.text}`
    ),
    "",
  ];
  triggerClientDownload(
    lines.join("\n"),
    "text/markdown;charset=utf-8",
    `tubescript-highlights-${data.video_id}.md`
  );
}

export function formatTimestamp(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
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
