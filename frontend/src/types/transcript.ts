export interface LanguageOption {
  language: string;
  language_code: string;
  is_generated: boolean;
  is_translatable: boolean;
}

export interface TranslationLanguageOption {
  language: string;
  language_code: string;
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

export interface ChapterItem {
  title: string;
  start_time: number;
  end_time: number;
  summary_snippet: string;
  segment_indices: number[];
}

export interface StudyEntityItem {
  term: string;
  category: string;
  count: number;
  first_timestamp: number;
  timestamps: number[];
}

export interface StudyRadarSentence {
  text: string;
  start: number;
  tag?: string | null;
}

export interface StudyRadarPayload {
  tech_entities: StudyEntityItem[];
  questions_raised: StudyRadarSentence[];
  metrics_and_facts: StudyRadarSentence[];
  definitions_and_rules: StudyRadarSentence[];
}

export interface TimelineBin {
  start_sec: number;
  end_sec: number;
  wpm: number;
  density_score: number;
  dominant_topic: string;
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
  translation_languages?: TranslationLanguageOption[];
  translated_language?: string | null;
  translated_language_code?: string | null;
  translated_segments?: TranscriptSegment[];
  translation_error?: string | null;
  segments: TranscriptSegment[];
  paragraph_text: string;
  word_count: number;
  estimated_reading_time_minutes: number;
  duration_seconds: number;
  speaking_pace_wpm: number;
  top_keywords: string[];
  key_takeaways: KeyTakeaway[];
  auto_chapters?: ChapterItem[];
  chapter_source?: "official" | "auto";
  study_radar?: StudyRadarPayload | null;
  analytics_timeline?: TimelineBin[];
  vocabulary_richness?: number;
}

export type ExportFormat = "txt" | "srt" | "md" | "notion_md" | "json";
export type ExportMode = "original" | "translated" | "bilingual";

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

export interface PlaylistVideoItem {
  video_id: string;
  title: string;
  duration_seconds: number | null;
  thumbnail_url: string;
  url: string;
}

export interface PlaylistResolveResponse {
  playlist_id: string;
  title: string;
  channel_name: string;
  total_found: number;
  capped: boolean;
  videos: PlaylistVideoItem[];
}

export type BatchItemStatus =
  | "queued"
  | "extracting"
  | "done"
  | "cached"
  | "failed";

export interface BatchItemState {
  index: number;
  input_url: string;
  video_id: string | null;
  status: BatchItemStatus;
  error: string | null;
  result: TranscriptResponse | null;
}

export interface BatchJobResponse {
  job_id: string;
  status: "queued" | "running" | "completed";
  total: number;
  completed_count: number;
  failed_count: number;
  items: BatchItemState[];
}

export interface FlashcardItem {
  id: string;
  card_type: "cloze" | "concept";
  front: string;
  back: string;
  hint?: string | null;
  timestamp: number;
  tags: string[];
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correct_index: number;
  explanation: string;
  timestamp: number;
}

export interface StudyDeckResponse {
  video_id: string;
  title: string;
  flashcards: FlashcardItem[];
  quiz: QuizQuestion[];
}

export type AiProvider = "gemini" | "groq" | "openai";

export type AiPreset =
  | "cornell_notes"
  | "exam_cheatsheet"
  | "code_formula_extract"
  | "eli5_summary"
  | "action_items";

export interface AiChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AiByokConfig {
  provider: AiProvider;
  apiKey: string;
  model?: string;
}
