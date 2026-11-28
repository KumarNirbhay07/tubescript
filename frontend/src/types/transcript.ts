export interface LanguageOption {
  language: string;
  language_code: string;
  is_generated: boolean;
  is_translatable: boolean;
}

export interface TranscriptSegment {
  text: string;
  start: number;
  duration: number;
}

export interface KeyTakeaway {
  text: string;
  start: number;
}

export interface TranscriptResponse {
  video_id: string;
  title: string;
  channel_name: string;
  thumbnail_url: string;
  language: string;
  language_code: string;
  is_generated: boolean;
  source_engine: string;
  cached?: boolean;
  available_languages: LanguageOption[];
  segments: TranscriptSegment[];
  paragraph_text: string;
  word_count: number;
  estimated_reading_time_minutes: number;
  duration_seconds: number;
  speaking_pace_wpm: number;
  top_keywords: string[];
  key_takeaways: KeyTakeaway[];
}

export type ExportFormat = "txt" | "srt" | "md" | "json";

export type PromptPresetKey =
  | "study-notes"
  | "exam-cheat-sheet"
  | "code-math-formula"
  | "executive-tldr";

export interface HistoryItem {
  video_id: string;
  title: string;
  channel_name: string;
  thumbnail_url: string;
  language_code: string;
  saved_at: string;
  data: TranscriptResponse;
}

export interface ApiErrorDetail {
  error_code?: string;
  message?: string;
}
