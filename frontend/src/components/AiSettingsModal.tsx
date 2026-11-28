"use client";

import { useState } from "react";
import { Eye, EyeOff, KeyRound, ShieldCheck, Trash2, X } from "lucide-react";

import { clearByokConfig, saveByokConfig } from "@/lib/storage";
import type { AiByokConfig, AiProvider } from "@/types/transcript";

interface AiSettingsModalProps {
  open: boolean;
  currentConfig: AiByokConfig;
  onClose: () => void;
  onNotify: (msg: string, tone?: "success" | "info" | "warning") => void;
}

const PROVIDERS: {
  id: AiProvider;
  name: string;
  badge: string;
  defaultModel: string;
  keyHint: string;
}[] = [
  {
    id: "gemini",
    name: "Google Gemini",
    badge: "Free Tier",
    defaultModel: "gemini-2.5-flash",
    keyHint: "AIza...",
  },
  {
    id: "groq",
    name: "Groq",
    badge: "Ultra-Fast Free Tier",
    defaultModel: "llama-3.3-70b-versatile",
    keyHint: "gsk_...",
  },
  {
    id: "openai",
    name: "OpenAI",
    badge: "GPT-4o Mini",
    defaultModel: "gpt-4o-mini",
    keyHint: "sk-...",
  },
];

export function AiSettingsModal({
  open,
  currentConfig,
  onClose,
  onNotify,
}: AiSettingsModalProps) {
  const [provider, setProvider] = useState<AiProvider>(currentConfig.provider);
  const [apiKey, setApiKey] = useState(currentConfig.apiKey);
  const [model, setModel] = useState(currentConfig.model || "");
  const [showKey, setShowKey] = useState(false);

  if (!open) return null;

  const selectedMeta =
    PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = apiKey.trim();
    if (!cleaned) {
      onNotify("Paste an API key or click Clear Key.", "warning");
      return;
    }
    saveByokConfig({
      provider,
      apiKey: cleaned,
      model: model.trim() || undefined,
    });
    onNotify(`Saved ${selectedMeta.name} key in browser storage.`);
    onClose();
  };

  const handleClear = () => {
    clearByokConfig();
    setApiKey("");
    setModel("");
    onNotify("Cleared AI key from browser.", "info");
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="AI Settings (BYOK)"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200 pb-3.5 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                AI Settings (Bring Your Own Key)
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Unlock live streaming AI notes &amp; Chat with Video
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Settings"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Privacy Badge */}
        <div className="mt-3.5 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>
            <strong>Stored only in your browser</strong> (localStorage). Sent
            via request header and never logged or stored on the server.
          </span>
        </div>

        <form onSubmit={handleSave} className="mt-4 space-y-4">
          {/* Provider Selector */}
          <div>
            <label className="mb-2 block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              Provider
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {PROVIDERS.map((p) => {
                const active = provider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setProvider(p.id)}
                    className={`flex flex-col rounded-xl border p-2.5 text-left transition-all ${
                      active
                        ? "border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500/30"
                        : "border-zinc-200 bg-zinc-50 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900"
                    }`}
                  >
                    <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {p.name}
                    </span>
                    <span className="mt-0.5 text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                      {p.badge}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* API Key Input */}
          <div>
            <label
              htmlFor="byok-api-key"
              className="mb-1.5 block text-xs font-semibold text-zinc-700 dark:text-zinc-300"
            >
              {selectedMeta.name} API Key
            </label>
            <div className="relative">
              <input
                id="byok-api-key"
                type={showKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={`Paste key (${selectedMeta.keyHint})`}
                autoComplete="off"
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50 py-2.5 pl-3 pr-10 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                aria-label={showKey ? "Hide API key" : "Show API key"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                {showKey ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {/* Optional Model Override */}
          <div>
            <label
              htmlFor="byok-model"
              className="mb-1.5 block text-xs font-semibold text-zinc-700 dark:text-zinc-300"
            >
              Model (Optional — defaults to{" "}
              <code className="font-mono">{selectedMeta.defaultModel}</code>)
            </label>
            <input
              id="byok-model"
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={selectedMeta.defaultModel}
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-red-400 dark:hover:bg-red-950/30"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Key
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500"
              >
                Save Key
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
