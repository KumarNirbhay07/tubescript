"use client";

import { useEffect, useRef, useState } from "react";
import {
  Bot,
  Check,
  Copy,
  KeyRound,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Square,
  Trash2,
  User,
} from "lucide-react";

import {
  ApiError,
  COPILOT_PRESETS,
  buildZeroCostCopilotPrompt,
  streamAiChat,
  streamAiGenerate,
} from "@/lib/api";
import type {
  AiByokConfig,
  AiChatMessage,
  AiPreset,
  TranscriptResponse,
} from "@/types/transcript";

interface AiCopilotViewProps {
  transcript: TranscriptResponse;
  byok: AiByokConfig;
  onOpenSettings: () => void;
  onSeekAndScroll: (seconds: number) => void;
  onNotify: (msg: string, tone?: "success" | "info" | "warning") => void;
}

function parseTimestampSeconds(ts: string): number {
  const parts = ts.split(":").map((n) => Number.parseInt(n, 10));
  if (parts.some(Number.isNaN)) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return 0;
}

/**
 * Pure-React inline formatter turning **bold**, `code`, and [MM:SS] citations
 * into rich spans and clickable timestamp jump pills.
 */
function InlineFormattedText({
  text,
  onSeek,
}: {
  text: string;
  onSeek: (seconds: number) => void;
}) {
  const tokenRe =
    /(\[(?:\d{1,2}:)?\d{1,2}:\d{2}\]|\*\*[^*]+\*\*|`[^`]+`)/g;
  const parts = text.split(tokenRe);

  return (
    <>
      {parts.map((part, idx) => {
        if (!part) return null;
        if (/^\[(?:\d{1,2}:)?\d{1,2}:\d{2}\]$/.test(part)) {
          const inner = part.slice(1, -1);
          const secs = parseTimestampSeconds(inner);
          return (
            <button
              key={idx}
              type="button"
              onClick={() => onSeek(secs)}
              className="mx-0.5 inline-flex items-center rounded-md bg-rose-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-600 hover:text-white dark:text-rose-300"
            >
              {inner}
            </button>
          );
        }
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          return (
            <strong key={idx} className="font-semibold text-zinc-950 dark:text-white">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
          return (
            <code
              key={idx}
              className="rounded bg-zinc-200/70 px-1 py-0.5 font-mono text-[11px] text-zinc-900 dark:bg-zinc-800 dark:text-zinc-200"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </>
  );
}

function CitationMarkdown({
  content,
  onSeek,
}: {
  content: string;
  onSeek: (seconds: number) => void;
}) {
  const lines = content.split("\n");
  return (
    <div className="space-y-1.5 text-xs leading-relaxed text-zinc-800 sm:text-[13px] dark:text-zinc-200">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={idx} className="h-1" />;
        }
        if (line.startsWith("### ")) {
          return (
            <h4
              key={idx}
              className="pt-2 text-xs font-bold uppercase tracking-wide text-indigo-600 dark:text-indigo-400"
            >
              <InlineFormattedText text={line.slice(4)} onSeek={onSeek} />
            </h4>
          );
        }
        if (line.startsWith("## ") || line.startsWith("# ")) {
          const titleText = line.replace(/^#{1,2}\s+/, "");
          return (
            <h3
              key={idx}
              className="pt-2 text-sm font-bold text-zinc-950 dark:text-white"
            >
              <InlineFormattedText text={titleText} onSeek={onSeek} />
            </h3>
          );
        }
        if (line.startsWith("- ") || line.startsWith("* ")) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-2">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
              <div className="flex-1">
                <InlineFormattedText text={line.slice(2)} onSeek={onSeek} />
              </div>
            </div>
          );
        }
        return (
          <p key={idx}>
            <InlineFormattedText text={line} onSeek={onSeek} />
          </p>
        );
      })}
    </div>
  );
}

const STARTER_QUESTIONS = [
  "What is the core argument of this video?",
  "List the key formulas, definitions, or rules explained.",
  "What practical steps or examples did the speaker share?",
];

export function AiCopilotView({
  transcript,
  byok,
  onOpenSettings,
  onSeekAndScroll,
  onNotify,
}: AiCopilotViewProps) {
  const hasKey = Boolean(byok.apiKey && byok.apiKey.trim().length > 0);
  const [copilotMode, setCopilotMode] = useState<"notes" | "chat">("notes");
  const [activePreset, setActivePreset] = useState<AiPreset>("cornell_notes");
  const [notesOutput, setNotesOutput] = useState("");
  const [isStreamingNotes, setIsStreamingNotes] = useState(false);
  const [notesError, setNotesError] = useState<string | null>(null);
  const [copiedPreset, setCopiedPreset] = useState<AiPreset | null>(null);
  const [copiedNotes, setCopiedNotes] = useState(false);

  // Chat state
  const [chatMessages, setChatMessages] = useState<AiChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [isStreamingChat, setIsStreamingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chatMessages, isStreamingChat]);

  const handleCopyZeroCostPrompt = async (preset: AiPreset) => {
    const prompt = buildZeroCostCopilotPrompt(transcript, preset);
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPreset(preset);
      onNotify("Copied timestamped prompt! Paste into ChatGPT, Gemini, or Claude.");
      window.setTimeout(() => setCopiedPreset(null), 1800);
    } catch {
      onNotify("Unable to access clipboard.", "warning");
    }
  };

  const handleRunNotes = async (preset: AiPreset) => {
    if (!hasKey) {
      onOpenSettings();
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setActivePreset(preset);
    setNotesOutput("");
    setNotesError(null);
    setIsStreamingNotes(true);

    try {
      await streamAiGenerate({
        provider: byok.provider,
        apiKey: byok.apiKey,
        model: byok.model,
        preset,
        transcript,
        signal: controller.signal,
        onToken: (tok) => setNotesOutput((prev) => prev + tok),
      });
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setNotesError(
          err instanceof ApiError ? err.message : "Streaming request failed."
        );
      }
    } finally {
      setIsStreamingNotes(false);
    }
  };

  const handleSendChat = async (questionText: string) => {
    const cleaned = questionText.trim();
    if (!cleaned || isStreamingChat) return;
    if (!hasKey) {
      onOpenSettings();
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const userMsg: AiChatMessage = { role: "user", content: cleaned };
    const nextHistory = [...chatMessages, userMsg];
    setChatMessages([...nextHistory, { role: "assistant", content: "" }]);
    setChatInput("");
    setChatError(null);
    setIsStreamingChat(true);

    try {
      await streamAiChat({
        provider: byok.provider,
        apiKey: byok.apiKey,
        model: byok.model,
        transcript,
        messages: nextHistory,
        signal: controller.signal,
        onToken: (tok) => {
          setChatMessages((prev) => {
            if (prev.length === 0) return prev;
            const updated = [...prev];
            const last = updated[updated.length - 1];
            updated[updated.length - 1] = {
              ...last,
              content: last.content + tok,
            };
            return updated;
          });
        },
      });
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setChatError(
          err instanceof ApiError ? err.message : "Chat stream failed."
        );
      }
    } finally {
      setIsStreamingChat(false);
    }
  };

  // Without API Key: Zero-Cost Smart Prompt Studio + BYOK Unlock Banner
  if (!hasKey) {
    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-indigo-500/30 bg-indigo-500/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
                <Bot className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Zero-Cost Smart Prompt Studio
                </h3>
                <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-300">
                  Copy any timestamped prompt below to use in ChatGPT, Gemini,
                  or Claude — or add a free Gemini/Groq API key to stream notes
                  &amp; chat right inside TubeScript.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:bg-indigo-500 active:scale-95"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Configure AI Key (BYOK)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {COPILOT_PRESETS.map((preset) => {
            const isCopied = copiedPreset === preset.key;
            return (
              <div
                key={preset.key}
                className="flex flex-col justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/50"
              >
                <div>
                  <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {preset.label}
                  </h4>
                  <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                    {preset.description}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyZeroCostPrompt(preset.key)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-all hover:border-indigo-500/40 hover:text-indigo-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                >
                  {isCopied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                      <span>Prompt Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Timestamped Prompt</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // With BYOK Key: Streaming AI Notes + Chat with Video
  return (
    <div className="space-y-4">
      {/* Sub-mode Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-2 dark:border-zinc-800 dark:bg-zinc-950/50">
        <div className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
          <button
            type="button"
            onClick={() => setCopilotMode("notes")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all ${
              copilotMode === "notes"
                ? "bg-indigo-600 text-white"
                : "text-zinc-600 dark:text-zinc-400"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            One-Click AI Notes
          </button>
          <button
            type="button"
            onClick={() => setCopilotMode("chat")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all ${
              copilotMode === "chat"
                ? "bg-indigo-600 text-white"
                : "text-zinc-600 dark:text-zinc-400"
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Ask This Video
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
        >
          <KeyRound className="h-3 w-3" />
          <span className="uppercase">{byok.provider}</span> Connected
        </button>
      </div>

      {/* Mode 1: One-Click Streaming Notes */}
      {copilotMode === "notes" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {COPILOT_PRESETS.map((preset) => {
              const isSelected = activePreset === preset.key && notesOutput;
              return (
                <button
                  key={preset.key}
                  type="button"
                  disabled={isStreamingNotes}
                  onClick={() => handleRunNotes(preset.key)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-all active:scale-95 disabled:opacity-50 ${
                    isSelected
                      ? "border-indigo-500 bg-indigo-600 text-white"
                      : "border-zinc-200 bg-white text-zinc-700 hover:border-indigo-500/40 hover:text-indigo-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  {preset.label}
                </button>
              );
            })}
            {isStreamingNotes && (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="inline-flex items-center gap-1 rounded-xl border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-600 dark:text-red-400"
              >
                <Square className="h-3 w-3 fill-current" />
                Stop
              </button>
            )}
          </div>

          {notesError && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
              {notesError}
            </div>
          )}

          {notesOutput ? (
            <div className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950/60">
              <div className="mb-3 flex items-center justify-between border-b border-zinc-200 pb-2 dark:border-zinc-800">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  {isStreamingNotes && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
                  )}
                  {COPILOT_PRESETS.find((p) => p.key === activePreset)?.label}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(notesOutput);
                    setCopiedNotes(true);
                    onNotify("Copied AI notes to clipboard!");
                    window.setTimeout(() => setCopiedNotes(false), 1800);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                >
                  {copiedNotes ? (
                    <Check className="h-3 w-3 text-emerald-500" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copiedNotes ? "Copied" : "Copy"}</span>
                </button>
              </div>
              <CitationMarkdown content={notesOutput} onSeek={onSeekAndScroll} />
            </div>
          ) : (
            !isStreamingNotes && (
              <div className="rounded-2xl border border-dashed border-zinc-200 py-10 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                Select any preset above to stream timestamp-cited AI notes from
                this transcript.
              </div>
            )
          )}
        </div>
      )}

      {/* Mode 2: Multi-Turn Chat with Video */}
      {copilotMode === "chat" && (
        <div className="flex flex-col gap-3">
          {chatMessages.length === 0 ? (
            <div className="space-y-3 rounded-2xl border border-zinc-200 bg-zinc-50/60 p-4 dark:border-zinc-800 dark:bg-zinc-950/40">
              <p className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
                Ask any question about this lecture. Answers stay grounded in
                the transcript with clickable{" "}
                <code className="rounded bg-rose-500/15 px-1 font-mono text-rose-600 dark:text-rose-300">
                  [MM:SS]
                </code>{" "}
                citations:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {STARTER_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleSendChat(q)}
                    className="rounded-full border border-zinc-200 bg-white px-3 py-1 text-[11px] font-medium text-zinc-700 transition-colors hover:border-indigo-500/40 hover:text-indigo-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-h-72 space-y-3 overflow-y-auto rounded-2xl border border-zinc-200 bg-zinc-50/40 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/40">
              {chatMessages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`flex items-start gap-2.5 ${
                    msg.role === "user" ? "justify-end" : "justify-start"
                  }`}
                >
                  {msg.role === "assistant" && (
                    <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
                      <Bot className="h-3.5 w-3.5" />
                    </div>
                  )}
                  <div
                    className={`max-w-[88%] rounded-xl px-3 py-2 text-xs ${
                      msg.role === "user"
                        ? "bg-rose-600 text-white"
                        : "border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
                    }`}
                  >
                    {msg.role === "user" ? (
                      <span>{msg.content}</span>
                    ) : msg.content ? (
                      <CitationMarkdown
                        content={msg.content}
                        onSeek={onSeekAndScroll}
                      />
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-zinc-400">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Thinking...
                      </span>
                    )}
                  </div>
                  {msg.role === "user" && (
                    <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                      <User className="h-3.5 w-3.5" />
                    </div>
                  )}
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>
          )}

          {chatError && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {chatError}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendChat(chatInput);
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Ask anything about this video..."
              disabled={isStreamingChat}
              className="flex-1 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
            />
            {chatMessages.length > 0 && !isStreamingChat && (
              <button
                type="button"
                onClick={() => setChatMessages([])}
                title="Clear conversation"
                className="rounded-xl border border-zinc-200 bg-white p-2 text-zinc-500 hover:text-red-500 dark:border-zinc-800 dark:bg-zinc-900"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="submit"
              disabled={isStreamingChat || !chatInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition-all hover:bg-indigo-500 disabled:opacity-50"
            >
              {isStreamingChat ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>Ask</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
