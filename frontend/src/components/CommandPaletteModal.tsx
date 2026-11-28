"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CornerDownLeft, Search, X } from "lucide-react";

export type CommandGroup =
  | "Workspace"
  | "Views & Tools"
  | "Export"
  | "Chapters";

export interface CommandPaletteAction {
  id: string;
  label: string;
  hint?: string;
  group: CommandGroup;
  shortcut?: string;
  keywords?: string;
  icon: ReactNode;
}

interface CommandPaletteModalProps {
  actions: CommandPaletteAction[];
  onExecute: (actionId: string) => void;
  onClose: () => void;
}

const GROUP_ORDER: CommandGroup[] = [
  "Workspace",
  "Views & Tools",
  "Export",
  "Chapters",
];

export function CommandPaletteModal({
  actions,
  onExecute,
  onClose,
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    const tokens = q.split(/\s+/).filter(Boolean);
    return actions.filter((action) => {
      const haystack = `${action.label} ${action.hint || ""} ${
        action.group
      } ${action.keywords || ""}`.toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [actions, query]);

  const clampedIndex =
    filtered.length === 0 ? -1 : Math.min(selectedIndex, filtered.length - 1);

  const grouped = useMemo(() => {
    const sections: { group: CommandGroup; items: CommandPaletteAction[] }[] = [];
    for (const grp of GROUP_ORDER) {
      const items = filtered.filter((a) => a.group === grp);
      if (items.length > 0) sections.push({ group: grp, items });
    }
    return sections;
  }, [filtered]);

  useEffect(() => {
    const activeItem = clampedIndex >= 0 ? filtered[clampedIndex] : null;
    if (!activeItem) return;
    itemRefs.current[activeItem.id]?.scrollIntoView({ block: "nearest" });
  }, [clampedIndex, filtered]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }

    if (filtered.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % filtered.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedIndex((prev) =>
        prev <= 0 ? filtered.length - 1 : prev - 1
      );
    } else if (event.key === "Enter" && clampedIndex >= 0) {
      event.preventDefault();
      const target = filtered[clampedIndex];
      onClose();
      onExecute(target.id);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[10vh] backdrop-blur-sm"
      onClick={onClose}
      onKeyDown={handleKeyDown}
      role="dialog"
      aria-modal="true"
      aria-label="Global Command Palette"
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-3 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <Search className="h-4 w-4 shrink-0 text-zinc-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Type a command, view, export format, or chapter..."
            aria-label="Search commands"
            className="w-full bg-transparent text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none dark:text-zinc-100 dark:placeholder:text-zinc-500"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setSelectedIndex(0);
                inputRef.current?.focus();
              }}
              aria-label="Clear command search"
              className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <kbd className="hidden rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 sm:inline-block dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
            Esc
          </kbd>
        </div>

        {/* Results List */}
        <div className="max-h-[58vh] overflow-y-auto p-2">
          {grouped.length === 0 ? (
            <div className="py-12 text-center text-xs text-zinc-500 dark:text-zinc-400">
              No matching commands for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <div className="space-y-3">
              {grouped.map((section) => (
                <div key={section.group}>
                  <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                    {section.group}
                  </div>
                  <div className="space-y-0.5">
                    {section.items.map((action) => {
                      const flatIndex = filtered.indexOf(action);
                      const isSelected = flatIndex === clampedIndex;
                      return (
                        <button
                          key={action.id}
                          ref={(el) => {
                            itemRefs.current[action.id] = el;
                          }}
                          type="button"
                          onMouseEnter={() => setSelectedIndex(flatIndex)}
                          onClick={() => {
                            onClose();
                            onExecute(action.id);
                          }}
                          className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                            isSelected
                              ? "bg-rose-500/12 text-zinc-950 dark:bg-rose-500/15 dark:text-white"
                              : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-900"
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                                isSelected
                                  ? "border-rose-500/30 bg-rose-500/15 text-rose-600 dark:text-rose-300"
                                  : "border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400"
                              }`}
                            >
                              {action.icon}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate font-medium">
                                {action.label}
                              </div>
                              {action.hint && (
                                <div className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                                  {action.hint}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {action.shortcut && (
                              <kbd className="rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                                {action.shortcut}
                              </kbd>
                            )}
                            {isSelected && (
                              <CornerDownLeft className="h-3 w-3 text-rose-500" />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 bg-zinc-50/80 px-4 py-2 text-[11px] text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-400">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border border-zinc-200 bg-white px-1 font-mono text-[10px] dark:border-zinc-700 dark:bg-zinc-800">
                ↑↓
              </kbd>{" "}
              Navigate
            </span>
            <span>
              <kbd className="rounded border border-zinc-200 bg-white px-1 font-mono text-[10px] dark:border-zinc-700 dark:bg-zinc-800">
                ↵
              </kbd>{" "}
              Execute
            </span>
          </div>
          <span>TubeScript Command Palette</span>
        </div>
      </div>
    </div>
  );
}
