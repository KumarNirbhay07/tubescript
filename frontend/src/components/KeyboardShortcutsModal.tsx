"use client";

import { Keyboard, X } from "lucide-react";

interface KeyboardShortcutsModalProps {
  onClose: () => void;
}

const SHORTCUT_GROUPS: {
  title: string;
  items: { keys: string[]; description: string }[];
}[] = [
  {
    title: "Navigation & Command",
    items: [
      {
        keys: ["Ctrl", "K"],
        description: "Open Global Command Palette (also Cmd + K on macOS)",
      },
      { keys: ["/"], description: "Focus transcript search bar" },
      { keys: ["?"], description: "Open Keyboard Shortcuts cheatsheet" },
      {
        keys: ["Esc"],
        description: "Close active modal, exit Zen Reader, or clear search",
      },
    ],
  },
  {
    title: "Transcript & Study Workflow",
    items: [
      {
        keys: ["J"],
        description: "Step to next transcript segment & seek player",
      },
      {
        keys: ["K"],
        description: "Step to previous transcript segment & seek player",
      },
      {
        keys: ["B"],
        description: "Bookmark / unbookmark the active transcript segment",
      },
      {
        keys: ["Alt", "T"],
        description: "Insert live player [MM:SS] marker into My Notes",
      },
    ],
  },
];

export function KeyboardShortcutsModal({
  onClose,
}: KeyboardShortcutsModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts Cheatsheet"
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-zinc-200 pb-3 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400">
              <Keyboard className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Keyboard Shortcuts
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Shortcuts pause automatically when typing in inputs or notes.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Keyboard Shortcuts"
            className="rounded-lg border border-zinc-200 p-1.5 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title}>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                {group.title}
              </h3>
              <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 bg-zinc-50/70 dark:divide-zinc-800/80 dark:border-zinc-800 dark:bg-zinc-900/50">
                {group.items.map((item) => (
                  <div
                    key={item.description}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <span className="text-zinc-700 dark:text-zinc-300">
                      {item.description}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      {item.keys.map((k, i) => (
                        <span key={`${k}-${i}`} className="inline-flex items-center gap-1">
                          {i > 0 && (
                            <span className="text-[10px] text-zinc-400">+</span>
                          )}
                          <kbd className="min-w-[24px] rounded-md border border-zinc-300 bg-white px-1.5 py-0.5 text-center font-mono text-[11px] font-semibold text-zinc-800 shadow-2xs dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100">
                            {k}
                          </kbd>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
