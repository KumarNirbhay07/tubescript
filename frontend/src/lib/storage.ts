import type { AiByokConfig, HistoryItem, TranscriptResponse } from "@/types/transcript";

const HISTORY_KEY = "tubescript-history";
const HISTORY_EVENT = "tubescript-history-change";
const BOOKMARKS_KEY = "tubescript-bookmarks";
const BOOKMARKS_EVENT = "tubescript-bookmarks-change";
const BYOK_KEY = "tubescript-byok-ai";
const BYOK_EVENT = "tubescript-byok-change";
const NOTES_KEY = "tubescript-notes";
const NOTES_EVENT = "tubescript-notes-change";

const MAX_HISTORY_ITEMS = 15;

const EMPTY_HISTORY: HistoryItem[] = [];
const EMPTY_BOOKMARKS: Record<string, number[]> = {};
const EMPTY_BYOK: AiByokConfig = { provider: "gemini", apiKey: "" };
const EMPTY_NOTES: Record<string, string> = {};

let cachedHistoryRaw: string | null = null;
let cachedHistoryParsed: HistoryItem[] = EMPTY_HISTORY;

let cachedBookmarksRaw: string | null = null;
let cachedBookmarksParsed: Record<string, number[]> = EMPTY_BOOKMARKS;

let cachedByokRaw: string | null = null;
let cachedByokParsed: AiByokConfig = EMPTY_BYOK;

let cachedNotesRaw: string | null = null;
let cachedNotesParsed: Record<string, string> = EMPTY_NOTES;

export function subscribeHistory(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(HISTORY_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(HISTORY_EVENT, callback);
  };
}

export function getHistorySnapshot(): HistoryItem[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (raw === cachedHistoryRaw) return cachedHistoryParsed;
    cachedHistoryRaw = raw;
    if (!raw) {
      cachedHistoryParsed = EMPTY_HISTORY;
      return cachedHistoryParsed;
    }
    const parsed = JSON.parse(raw);
    cachedHistoryParsed = Array.isArray(parsed) ? parsed : EMPTY_HISTORY;
    return cachedHistoryParsed;
  } catch {
    return EMPTY_HISTORY;
  }
}

export function getServerHistorySnapshot(): HistoryItem[] {
  return EMPTY_HISTORY;
}

export function saveTranscriptToHistory(data: TranscriptResponse): void {
  if (data.source_engine === "sample-demo") return;
  try {
    const current = getHistorySnapshot();
    const filtered = current.filter(
      (item) =>
        !(
          item.video_id === data.video_id &&
          item.language_code === data.language_code
        )
    );
    const nextItem: HistoryItem = {
      video_id: data.video_id,
      title: data.title,
      channel_name: data.channel_name,
      thumbnail_url: data.thumbnail_url,
      language_code: data.language_code,
      saved_at: new Date().toISOString(),
      data: { ...data, cached: true },
    };
    const next = [nextItem, ...filtered].slice(0, MAX_HISTORY_ITEMS);
    const serialized = JSON.stringify(next);
    cachedHistoryRaw = serialized;
    cachedHistoryParsed = next;
    window.localStorage.setItem(HISTORY_KEY, serialized);
    window.dispatchEvent(new Event(HISTORY_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

export function removeHistoryEntry(videoId: string, languageCode: string): void {
  try {
    const current = getHistorySnapshot();
    const next = current.filter(
      (item) =>
        !(item.video_id === videoId && item.language_code === languageCode)
    );
    const serialized = JSON.stringify(next);
    cachedHistoryRaw = serialized;
    cachedHistoryParsed = next;
    window.localStorage.setItem(HISTORY_KEY, serialized);
    window.dispatchEvent(new Event(HISTORY_EVENT));
  } catch {
    // Ignore errors
  }
}

export function clearHistoryEntries(): void {
  try {
    cachedHistoryRaw = null;
    cachedHistoryParsed = EMPTY_HISTORY;
    window.localStorage.removeItem(HISTORY_KEY);
    window.dispatchEvent(new Event(HISTORY_EVENT));
  } catch {
    // Ignore errors
  }
}

export function subscribeBookmarks(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(BOOKMARKS_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(BOOKMARKS_EVENT, callback);
  };
}

export function getBookmarksSnapshot(): Record<string, number[]> {
  try {
    const raw = window.localStorage.getItem(BOOKMARKS_KEY);
    if (raw === cachedBookmarksRaw) return cachedBookmarksParsed;
    cachedBookmarksRaw = raw;
    if (!raw) {
      cachedBookmarksParsed = EMPTY_BOOKMARKS;
      return cachedBookmarksParsed;
    }
    const parsed = JSON.parse(raw);
    cachedBookmarksParsed =
      parsed && typeof parsed === "object" ? parsed : EMPTY_BOOKMARKS;
    return cachedBookmarksParsed;
  } catch {
    return EMPTY_BOOKMARKS;
  }
}

export function getServerBookmarksSnapshot(): Record<string, number[]> {
  return EMPTY_BOOKMARKS;
}

export function toggleBookmarkTimestamp(
  videoId: string,
  startSeconds: number
): boolean {
  const current = getBookmarksSnapshot();
  const existing = current[videoId] || [];
  const isStarred = existing.includes(startSeconds);
  const nextList = isStarred
    ? existing.filter((val) => val !== startSeconds)
    : [...existing, startSeconds].sort((a, b) => a - b);

  const nextMap = { ...current, [videoId]: nextList };
  try {
    const serialized = JSON.stringify(nextMap);
    cachedBookmarksRaw = serialized;
    cachedBookmarksParsed = nextMap;
    window.localStorage.setItem(BOOKMARKS_KEY, serialized);
    window.dispatchEvent(new Event(BOOKMARKS_EVENT));
  } catch {
    // Ignore errors
  }
  return !isStarred;
}

export function subscribeByok(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(BYOK_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(BYOK_EVENT, callback);
  };
}

export function getByokSnapshot(): AiByokConfig {
  try {
    const raw = window.localStorage.getItem(BYOK_KEY);
    if (raw === cachedByokRaw) return cachedByokParsed;
    cachedByokRaw = raw;
    if (!raw) {
      cachedByokParsed = EMPTY_BYOK;
      return cachedByokParsed;
    }
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && typeof parsed.apiKey === "string") {
      cachedByokParsed = {
        provider:
          parsed.provider === "groq" || parsed.provider === "openai"
            ? parsed.provider
            : "gemini",
        apiKey: parsed.apiKey,
        model: typeof parsed.model === "string" ? parsed.model : "",
      };
      return cachedByokParsed;
    }
    return EMPTY_BYOK;
  } catch {
    return EMPTY_BYOK;
  }
}

export function getServerByokSnapshot(): AiByokConfig {
  return EMPTY_BYOK;
}

export function saveByokConfig(config: AiByokConfig): void {
  try {
    const serialized = JSON.stringify(config);
    cachedByokRaw = serialized;
    cachedByokParsed = config;
    window.localStorage.setItem(BYOK_KEY, serialized);
    window.dispatchEvent(new Event(BYOK_EVENT));
  } catch {
    // Ignore storage errors
  }
}

export function clearByokConfig(): void {
  try {
    cachedByokRaw = null;
    cachedByokParsed = EMPTY_BYOK;
    window.localStorage.removeItem(BYOK_KEY);
    window.dispatchEvent(new Event(BYOK_EVENT));
  } catch {
    // Ignore errors
  }
}

export function subscribeNotes(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(NOTES_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(NOTES_EVENT, callback);
  };
}

export function getNotesSnapshot(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(NOTES_KEY);
    if (raw === cachedNotesRaw) return cachedNotesParsed;
    cachedNotesRaw = raw;
    if (!raw) {
      cachedNotesParsed = EMPTY_NOTES;
      return cachedNotesParsed;
    }
    const parsed = JSON.parse(raw);
    cachedNotesParsed =
      parsed && typeof parsed === "object" ? parsed : EMPTY_NOTES;
    return cachedNotesParsed;
  } catch {
    return EMPTY_NOTES;
  }
}

export function getServerNotesSnapshot(): Record<string, string> {
  return EMPTY_NOTES;
}

export function saveVideoNote(videoId: string, content: string): void {
  if (!videoId) return;
  const current = getNotesSnapshot();
  const nextMap = { ...current };
  if (content === "") {
    delete nextMap[videoId];
  } else {
    nextMap[videoId] = content;
  }
  try {
    const serialized = JSON.stringify(nextMap);
    cachedNotesRaw = serialized;
    cachedNotesParsed = nextMap;
    window.localStorage.setItem(NOTES_KEY, serialized);
    window.dispatchEvent(new Event(NOTES_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}
