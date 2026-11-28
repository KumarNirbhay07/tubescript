import type { HistoryItem, TranscriptResponse } from "@/types/transcript";

const HISTORY_KEY = "tubescript-history";
const HISTORY_EVENT = "tubescript-history-change";
const BOOKMARKS_KEY = "tubescript-bookmarks";
const BOOKMARKS_EVENT = "tubescript-bookmarks-change";

const MAX_HISTORY_ITEMS = 15;

const EMPTY_HISTORY: HistoryItem[] = [];
const EMPTY_BOOKMARKS: Record<string, number[]> = {};

let cachedHistoryRaw: string | null = null;
let cachedHistoryParsed: HistoryItem[] = EMPTY_HISTORY;

let cachedBookmarksRaw: string | null = null;
let cachedBookmarksParsed: Record<string, number[]> = EMPTY_BOOKMARKS;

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
