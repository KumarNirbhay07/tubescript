"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  Code2,
  Copy,
  ExternalLink,
  FileCode2,
  Loader2,
  Play,
  Server,
  Terminal,
} from "lucide-react";
import { API_BASE } from "@/lib/api";

type EndpointKey =
  | "transcript"
  | "export"
  | "playlist"
  | "study_deck";

type CodeLang = "curl" | "python" | "javascript";

interface EndpointSpec {
  id: EndpointKey;
  method: "GET" | "POST";
  path: string;
  tag: string;
  summary: string;
  description: string;
  defaultParams: Record<string, string>;
  fields: {
    name: string;
    label: string;
    placeholder: string;
    type: "text" | "select";
    options?: string[];
  }[];
  sampleResponse: string;
}

const ENDPOINTS: EndpointSpec[] = [
  {
    id: "transcript",
    method: "POST",
    path: "/api/transcript",
    tag: "Transcripts",
    summary: "Extract Transcript + NLP Takeaways + Chapters",
    description:
      "Runs the 3-tier extraction fallback pipeline (youtube-transcript-api, yt-dlp, Innertube), computes multilingual NLP takeaways, topic-shift chapters, Study Radar, and 24-bin lecture pace analytics.",
    defaultParams: {
      url: "https://www.youtube.com/watch?v=aircAruvnKk",
      lang: "en",
      translate_to: "",
    },
    fields: [
      {
        name: "url",
        label: "YouTube URL or Video ID",
        placeholder: "https://www.youtube.com/watch?v=aircAruvnKk",
        type: "text",
      },
      {
        name: "lang",
        label: "Source Language (optional ISO code)",
        placeholder: "en",
        type: "text",
      },
      {
        name: "translate_to",
        label: "Translate To (optional ISO code)",
        placeholder: "hi",
        type: "text",
      },
    ],
    sampleResponse: JSON.stringify(
      {
        video_id: "aircAruvnKk",
        title: "But what is a neural network? | Deep learning chapter 1",
        channel_name: "3Blue1Brown",
        source_engine: "youtube-transcript-api",
        cached: false,
        word_count: 2742,
        speaking_pace_wpm: 146,
        top_keywords: ["neural", "network", "layer", "weights", "activations"],
        key_takeaways: [{ text: "...", start: 42.5 }],
        auto_chapters: [
          {
            title: "What are neurons?",
            start_time: 0,
            end_time: 185,
            summary_snippet: "...",
          },
        ],
        analytics_timeline: [
          {
            start_sec: 0,
            end_sec: 48,
            wpm: 142,
            density_score: 0.74,
            dominant_topic: "network",
          },
        ],
      },
      null,
      2
    ),
  },
  {
    id: "export",
    method: "GET",
    path: "/api/export",
    tag: "Transcripts",
    summary: "Download Formatted Study Export (TXT, SRT, MD, Notion MD, JSON)",
    description:
      "Generates ready-to-use files directly from any video ID/URL. Use format=notion_md for Notion YAML frontmatter, embedded URL, takeaways, chapters, and timestamped transcript.",
    defaultParams: {
      url: "aircAruvnKk",
      format: "notion_md",
      lang: "en",
      export_mode: "original",
    },
    fields: [
      {
        name: "url",
        label: "url (URL or Video ID)",
        placeholder: "aircAruvnKk",
        type: "text",
      },
      {
        name: "format",
        label: "format",
        placeholder: "notion_md",
        type: "select",
        options: ["txt", "srt", "md", "notion_md", "json"],
      },
      {
        name: "export_mode",
        label: "export_mode",
        placeholder: "original",
        type: "select",
        options: ["original", "translated", "bilingual"],
      },
      {
        name: "lang",
        label: "lang (optional)",
        placeholder: "en",
        type: "text",
      },
    ],
    sampleResponse: `---\ntitle: "But what is a neural network?"\nchannel: "3Blue1Brown"\nvideo_id: "aircAruvnKk"\nurl: "https://www.youtube.com/watch?v=aircAruvnKk"\nlanguage: "en"\nduration: "19:13"\nword_count: 2742\nspeaking_pace_wpm: 146\ntags: ["neural", "network", "layer", "weights"]\n---\n\n# But what is a neural network?\n\nhttps://www.youtube.com/watch?v=aircAruvnKk`,
  },
  {
    id: "playlist",
    method: "POST",
    path: "/api/playlist/resolve",
    tag: "Batch & Playlists",
    summary: "Resolve YouTube Playlist into Video Metadata (Max 15)",
    description:
      "Resolves any YouTube playlist URL (list=...) via yt-dlp flat extraction into video IDs, titles, durations, and thumbnails cleanly capped at 15 videos before batch extraction.",
    defaultParams: {
      url: "https://www.youtube.com/playlist?list=PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi",
    },
    fields: [
      {
        name: "url",
        label: "Playlist URL or ID",
        placeholder:
          "https://www.youtube.com/playlist?list=PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi",
        type: "text",
      },
    ],
    sampleResponse: JSON.stringify(
      {
        playlist_id: "PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi",
        title: "Neural networks",
        channel_name: "3Blue1Brown",
        total_found: 4,
        capped: false,
        videos: [
          {
            video_id: "aircAruvnKk",
            title: "But what is a neural network?",
            duration_seconds: 1153,
            thumbnail_url: "https://i.ytimg.com/vi/aircAruvnKk/hqdefault.jpg",
            url: "https://www.youtube.com/watch?v=aircAruvnKk",
          },
        ],
      },
      null,
      2
    ),
  },
  {
    id: "study_deck",
    method: "POST",
    path: "/api/study/deck",
    tag: "Study & Analytics",
    summary: "Generate Active Recall Flashcards & MCQ Quiz",
    description:
      "Deterministically builds Cloze deletion flashcards, Concept Q&A recall cards, and plausible multi-choice quiz questions grounded strictly in the lecture transcript — $0 LLM cost.",
    defaultParams: {
      url: "aircAruvnKk",
      lang: "en",
    },
    fields: [
      {
        name: "url",
        label: "YouTube URL or Video ID",
        placeholder: "aircAruvnKk",
        type: "text",
      },
      {
        name: "lang",
        label: "Language (optional)",
        placeholder: "en",
        type: "text",
      },
    ],
    sampleResponse: JSON.stringify(
      {
        video_id: "aircAruvnKk",
        title: "But what is a neural network?",
        flashcards: [
          {
            id: "cloze-1",
            card_type: "cloze",
            front: "Each neuron in the [____] layer holds a number between 0 and 1.",
            back: "input",
            timestamp: 112.0,
            tags: ["neural", "layer"],
          },
        ],
        quiz_questions: [
          {
            id: "mcq-1",
            question: "Which mechanism adjusts weights during training?",
            options: [
              "Backpropagation",
              "Tokenization",
              "Hashing",
              "Quantization",
            ],
            correct_index: 0,
            explanation: "Mentioned around 04:12 in the lecture.",
            timestamp: 252.0,
          },
        ],
      },
      null,
      2
    ),
  },
];

function buildRequestTarget(spec: EndpointSpec, params: Record<string, string>) {
  if (spec.method === "GET") {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v.trim()) qs.set(k, v.trim());
    });
    const query = qs.toString();
    return {
      url: `${API_BASE}${spec.path}${query ? `?${query}` : ""}`,
      bodyObj: null,
    };
  }

  const bodyObj: Record<string, string> = {};
  Object.entries(params).forEach(([k, v]) => {
    if (v.trim()) bodyObj[k] = v.trim();
  });
  return {
    url: `${API_BASE}${spec.path}`,
    bodyObj,
  };
}

function generateSnippet(
  lang: CodeLang,
  spec: EndpointSpec,
  params: Record<string, string>
): string {
  const { url, bodyObj } = buildRequestTarget(spec, params);

  if (lang === "curl") {
    if (spec.method === "GET") {
      return `curl -X GET "${url}"`;
    }
    const jsonStr = JSON.stringify(bodyObj, null, 2);
    return `curl -X POST "${url}" \\\n  -H "Content-Type: application/json" \\\n  -d '${jsonStr}'`;
  }

  if (lang === "python") {
    if (spec.method === "GET") {
      const cleanParams = Object.fromEntries(
        Object.entries(params).filter(([, v]) => v.trim())
      );
      return `import requests\n\nres = requests.get(\n    "${API_BASE}${spec.path}",\n    params=${JSON.stringify(
        cleanParams,
        null,
        4
      )},\n    timeout=30,\n)\nres.raise_for_status()\nprint(res.text[:500])`;
    }
    return `import requests\n\npayload = ${JSON.stringify(
      bodyObj,
      null,
      4
    )}\nres = requests.post("${url}", json=payload, timeout=30)\nres.raise_for_status()\ndata = res.json()\nprint(data)`;
  }

  // javascript
  if (spec.method === "GET") {
    return `const res = await fetch("${url}");\nif (!res.ok) throw new Error(\`HTTP \${res.status}\`);\nconst output = await res.text();\nconsole.log(output.slice(0, 500));`;
  }

  return `const res = await fetch("${url}", {\n  method: "POST",\n  headers: { "Content-Type": "application/json" },\n  body: JSON.stringify(${JSON.stringify(
    bodyObj,
    null,
    2
  )}),\n});\nif (!res.ok) throw new Error(\`HTTP \${res.status}\`);\nconst data = await res.json();\nconsole.log(data);`;
}

export default function DevelopersPage() {
  const [selectedId, setSelectedId] = useState<EndpointKey>("transcript");
  const [codeLang, setCodeLang] = useState<CodeLang>("python");
  const [formValues, setFormValues] = useState<
    Record<EndpointKey, Record<string, string>>
  >({
    transcript: { ...ENDPOINTS[0].defaultParams },
    export: { ...ENDPOINTS[1].defaultParams },
    playlist: { ...ENDPOINTS[2].defaultParams },
    study_deck: { ...ENDPOINTS[3].defaultParams },
  });

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedResp, setCopiedResp] = useState(false);

  const [testing, setTesting] = useState(false);
  const [liveResult, setLiveResult] = useState<{
    status: number;
    ok: boolean;
    durationMs: number;
    contentType: string;
    body: string;
  } | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);

  const activeSpec = useMemo(
    () => ENDPOINTS.find((e) => e.id === selectedId) ?? ENDPOINTS[0],
    [selectedId]
  );

  const activeParams = formValues[activeSpec.id];
  const snippet = useMemo(
    () => generateSnippet(codeLang, activeSpec, activeParams),
    [codeLang, activeSpec, activeParams]
  );

  const handleFieldChange = (field: string, value: string) => {
    setFormValues((prev) => ({
      ...prev,
      [activeSpec.id]: {
        ...prev[activeSpec.id],
        [field]: value,
      },
    }));
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCopyResponse = async () => {
    const text = liveResult ? liveResult.body : activeSpec.sampleResponse;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedResp(true);
      setTimeout(() => setCopiedResp(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleRunLiveRequest = async () => {
    setTesting(true);
    setLiveError(null);
    const { url, bodyObj } = buildRequestTarget(activeSpec, activeParams);
    const started = performance.now();

    try {
      const res = await fetch(url, {
        method: activeSpec.method,
        headers:
          activeSpec.method === "POST"
            ? { "Content-Type": "application/json" }
            : undefined,
        body:
          activeSpec.method === "POST" ? JSON.stringify(bodyObj) : undefined,
      });

      const elapsed = Math.round(performance.now() - started);
      const contentType = res.headers.get("content-type") || "text/plain";
      const rawText = await res.text();

      let formattedBody = rawText;
      if (contentType.includes("application/json")) {
        try {
          formattedBody = JSON.stringify(JSON.parse(rawText), null, 2);
        } catch {
          formattedBody = rawText;
        }
      }

      setLiveResult({
        status: res.status,
        ok: res.ok,
        durationMs: elapsed,
        contentType,
        body: formattedBody,
      });
    } catch (err) {
      setLiveError(
        err instanceof Error
          ? err.message
          : "Network request failed. Ensure the TubeScript FastAPI backend is running."
      );
      setLiveResult(null);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/80 backdrop-blur-md dark:border-zinc-800/80 dark:bg-zinc-950/80">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Workspace
            </Link>
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
                <Code2 className="h-4 w-4" />
              </div>
              <div>
                <h1 className="text-sm font-semibold tracking-tight">
                  TubeScript Developer API Playground
                </h1>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Interactive REST Reference & Live Tester
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-mono text-[11px] text-emerald-700 dark:text-emerald-300 sm:inline-flex">
              <Server className="h-3 w-3" />
              {API_BASE}
            </span>
            <a
              href={`${API_BASE}/docs`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Swagger UI
              <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href={`${API_BASE}/redoc`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              ReDoc
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {/* Hero Intro */}
        <section className="mb-8 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-300">
                <Terminal className="h-3 w-3" />
                OpenAPI v2.0.0 · Zero API Key Required for Core Extraction
              </div>
              <h2 className="mt-3 text-2xl font-bold tracking-tight">
                Plug TubeScript&apos;s YouTube Intelligence Directly into Your App
              </h2>
              <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-400">
                Test live extraction, Notion Markdown exports, playlist resolution,
                and active-recall Anki deck generation below. Copy ready-to-run
                Python, JavaScript, or cURL snippets pre-configured for your backend.
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 font-mono text-xs dark:border-zinc-800 dark:bg-zinc-950">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Active Base URL
              </div>
              <div className="mt-1 font-semibold text-indigo-600 dark:text-indigo-400">
                {API_BASE}
              </div>
            </div>
          </div>
        </section>

        {/* Main 2-column Playground */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Endpoint Selector Sidebar */}
          <aside className="space-y-2.5 lg:col-span-4">
            <div className="px-1 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Core Endpoints
            </div>
            {ENDPOINTS.map((ep) => {
              const active = ep.id === activeSpec.id;
              return (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(ep.id);
                    setLiveResult(null);
                    setLiveError(null);
                  }}
                  className={`w-full rounded-xl border p-4 text-left transition ${
                    active
                      ? "border-indigo-500 bg-indigo-50/70 shadow-sm dark:border-indigo-500/70 dark:bg-indigo-950/35"
                      : "border-zinc-200 bg-white hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900/50 dark:hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${
                          ep.method === "GET"
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300"
                        }`}
                      >
                        {ep.method}
                      </span>
                      <span className="font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {ep.path}
                      </span>
                    </div>
                    <span className="text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                      {ep.tag}
                    </span>
                  </div>
                  <p className="mt-2 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    {ep.summary}
                  </p>
                </button>
              );
            })}
          </aside>

          {/* Interactive Try-It Panel + Snippets + Output */}
          <div className="space-y-6 lg:col-span-8">
            {/* Endpoint Details & Live Tester */}
            <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-md px-2.5 py-0.5 font-mono text-xs font-bold ${
                        activeSpec.method === "GET"
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300"
                      }`}
                    >
                      {activeSpec.method}
                    </span>
                    <code className="font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {activeSpec.path}
                    </code>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                    {activeSpec.description}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleRunLiveRequest}
                  disabled={testing}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-60"
                >
                  {testing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  {testing ? "Executing..." : "Send Live Request"}
                </button>
              </div>

              {/* Parameters Form */}
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {activeSpec.fields.map((field) => {
                  const val = activeParams[field.name] ?? "";
                  return (
                    <label key={field.name} className="block space-y-1">
                      <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                        {field.label}
                      </span>
                      {field.type === "select" ? (
                        <select
                          value={val}
                          onChange={(e) =>
                            handleFieldChange(field.name, e.target.value)
                          }
                          className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-xs text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
                        >
                          {field.options?.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={val}
                          onChange={(e) =>
                            handleFieldChange(field.name, e.target.value)
                          }
                          placeholder={field.placeholder}
                          className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-xs text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
                        />
                      )}
                    </label>
                  );
                })}
              </div>
            </section>

            {/* Code Snippets Card */}
            <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50 px-4 py-2.5 dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex items-center gap-1.5">
                  <FileCode2 className="mr-1 h-4 w-4 text-indigo-500" />
                  {(["python", "javascript", "curl"] as CodeLang[]).map((l) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => setCodeLang(l)}
                      className={`rounded-lg px-3 py-1 text-xs font-medium capitalize transition ${
                        codeLang === l
                          ? "bg-indigo-600 text-white"
                          : "text-zinc-600 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      }`}
                    >
                      {l === "javascript" ? "JavaScript (fetch)" : l === "python" ? "Python (requests)" : "cURL"}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleCopySnippet}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                >
                  {copiedCode ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedCode ? "Copied" : "Copy Snippet"}
                </button>
              </div>
              <pre className="overflow-x-auto bg-zinc-950 p-4 font-mono text-xs leading-relaxed text-zinc-100">
                <code>{snippet}</code>
              </pre>
            </section>

            {/* Live Response / Sample Output */}
            <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50 px-4 py-2.5 dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <span>
                    {liveResult ? "Live Response" : "Example Response"}
                  </span>
                  {liveResult && (
                    <>
                      <span
                        className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${
                          liveResult.ok
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                        }`}
                      >
                        HTTP {liveResult.status}
                      </span>
                      <span className="font-mono text-[11px] font-normal text-zinc-500 dark:text-zinc-400">
                        {liveResult.durationMs} ms · {liveResult.contentType.split(";")[0]}
                      </span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleCopyResponse}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                >
                  {copiedResp ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedResp ? "Copied" : "Copy Output"}
                </button>
              </div>

              {liveError ? (
                <div className="bg-rose-500/10 p-4 text-xs text-rose-600 dark:text-rose-300">
                  {liveError}
                </div>
              ) : (
                <pre className="max-h-96 overflow-auto bg-zinc-950 p-4 font-mono text-xs leading-relaxed text-emerald-300">
                  <code>
                    {liveResult ? liveResult.body : activeSpec.sampleResponse}
                  </code>
                </pre>
              )}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
