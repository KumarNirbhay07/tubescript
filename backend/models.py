from typing import List, Literal, Optional
from pydantic import BaseModel, Field


class TranscriptRequest(BaseModel):
    url: str = Field(..., min_length=1, max_length=2048, description="YouTube URL or 11-character video ID")
    lang: Optional[str] = Field(
        default=None,
        max_length=24,
        description="Optional ISO language code (e.g. 'en', 'es')",
    )
    translate_to: Optional[str] = Field(
        default=None,
        max_length=24,
        description="Optional target ISO language code for native caption translation (e.g. 'en', 'hi', 'es')",
    )


class TranslateTranscriptRequest(BaseModel):
    url: str = Field(..., min_length=1, max_length=2048, description="YouTube URL or 11-character video ID")
    lang: Optional[str] = Field(default=None, max_length=24, description="Optional source ISO language code")
    translate_to: str = Field(
        ...,
        min_length=2,
        max_length=24,
        description="Target ISO language code for translation (e.g. 'en', 'hi', 'es', 'fr', 'de', 'ja')",
    )


class LanguageOption(BaseModel):
    language: str
    language_code: str
    is_generated: bool
    is_translatable: bool


class TranslationLanguageOption(BaseModel):
    language: str
    language_code: str


class TranscriptSegment(BaseModel):
    text: str
    start: float
    duration: float


class KeyTakeaway(BaseModel):
    text: str
    start: float


class ChapterItem(BaseModel):
    title: str
    start_time: float
    end_time: float
    summary_snippet: str
    segment_indices: List[int]


class StudyEntityItem(BaseModel):
    term: str
    category: str
    count: int
    first_timestamp: float
    timestamps: List[float] = Field(default_factory=list)


class StudyRadarSentence(BaseModel):
    text: str
    start: float
    tag: Optional[str] = None


class StudyRadarPayload(BaseModel):
    tech_entities: List[StudyEntityItem] = Field(default_factory=list)
    questions_raised: List[StudyRadarSentence] = Field(default_factory=list)
    metrics_and_facts: List[StudyRadarSentence] = Field(default_factory=list)
    definitions_and_rules: List[StudyRadarSentence] = Field(default_factory=list)


class StudyRadarRequest(BaseModel):
    url: Optional[str] = Field(default=None, max_length=2048, description="Optional YouTube URL/ID")
    lang: Optional[str] = Field(default=None, max_length=24, description="Optional language code")
    segments: List[TranscriptSegment] = Field(
        default_factory=list,
        max_length=8000,
        description="Optional transcript segments to analyze directly",
    )


class FlashcardItem(BaseModel):
    id: str
    card_type: Literal["cloze", "concept"]
    front: str
    back: str
    hint: Optional[str] = None
    timestamp: float
    tags: List[str] = Field(default_factory=list)


class QuizQuestion(BaseModel):
    id: str
    question: str
    options: List[str]
    correct_index: int
    explanation: str
    timestamp: float


class StudyDeckResponse(BaseModel):
    video_id: str
    title: str
    flashcards: List[FlashcardItem]
    quiz: List[QuizQuestion]


class TimelineBin(BaseModel):
    start_sec: float
    end_sec: float
    wpm: int
    density_score: float
    dominant_topic: str


class TranscriptResponse(BaseModel):
    video_id: str
    title: str
    channel_name: str
    thumbnail_url: str
    language: str
    language_code: str
    is_generated: bool
    source_engine: str
    cached: bool = False
    available_languages: List[LanguageOption]
    translation_languages: List[TranslationLanguageOption] = Field(default_factory=list)
    translated_language: Optional[str] = None
    translated_language_code: Optional[str] = None
    translated_segments: List[TranscriptSegment] = Field(default_factory=list)
    translation_error: Optional[str] = None
    segments: List[TranscriptSegment]
    paragraph_text: str
    word_count: int
    estimated_reading_time_minutes: float
    duration_seconds: float
    speaking_pace_wpm: int
    top_keywords: List[str]
    key_takeaways: List[KeyTakeaway]
    auto_chapters: List[ChapterItem] = Field(default_factory=list)
    chapter_source: Literal["official", "auto"] = "auto"
    study_radar: Optional[StudyRadarPayload] = None
    analytics_timeline: List[TimelineBin] = Field(default_factory=list)
    vocabulary_richness: float = 0.0


class PlaylistResolveRequest(BaseModel):
    url: str = Field(..., min_length=1, max_length=2048, description="YouTube Playlist URL or playlist ID")


class PlaylistVideoItem(BaseModel):
    video_id: str
    title: str
    duration_seconds: Optional[float] = None
    thumbnail_url: str
    url: str


class PlaylistResolveResponse(BaseModel):
    playlist_id: str
    title: str
    channel_name: str
    total_found: int
    capped: bool = False
    videos: List[PlaylistVideoItem]


class BatchExtractRequest(BaseModel):
    urls: List[str] = Field(
        ...,
        min_length=1,
        max_length=15,
        description="List of up to 15 YouTube video URLs or 11-char IDs",
    )
    lang: Optional[str] = Field(default=None, description="Optional preferred language code")
    translate_to: Optional[str] = Field(default=None, description="Optional translation target code")


BatchItemStatusType = Literal["queued", "extracting", "done", "cached", "failed"]


class BatchItemState(BaseModel):
    index: int
    input_url: str
    video_id: Optional[str] = None
    status: BatchItemStatusType = "queued"
    error: Optional[str] = None
    result: Optional[TranscriptResponse] = None


class BatchJobResponse(BaseModel):
    job_id: str
    status: Literal["queued", "running", "completed"]
    total: int
    completed_count: int
    failed_count: int
    items: List[BatchItemState]


class BatchExportRequest(BaseModel):
    job_id: Optional[str] = Field(default=None, description="Existing batch job ID")
    transcripts: List[TranscriptResponse] = Field(
        default_factory=list,
        description="Transcript payloads to bundle (optional if job_id is supplied)",
    )
    playlist_title: Optional[str] = Field(default=None, description="Optional bundle title")
    format: Literal["md", "zip"] = Field(default="md", description="Bundle format: md or zip")
    zip_file_format: Literal["txt", "md", "srt"] = Field(
        default="md",
        description="Format for individual files inside the .zip archive",
    )


class StudyDeckRequest(BaseModel):
    url: Optional[str] = Field(default=None, max_length=2048, description="Optional YouTube URL/ID")
    lang: Optional[str] = Field(default=None, max_length=24, description="Optional language code")
    transcript: Optional[TranscriptResponse] = Field(
        default=None,
        description="Optional already-fetched TranscriptResponse",
    )


class AnkiExportRequest(BaseModel):
    video_id: str = Field(default="video", max_length=64)
    title: str = Field(default="TubeScript Deck", max_length=300)
    flashcards: List[FlashcardItem] = Field(default_factory=list, max_length=500)
    transcript: Optional[TranscriptResponse] = Field(default=None)
    delimiter: Literal["csv", "tsv"] = Field(default="csv")


AiProviderType = Literal["gemini", "groq", "openai"]
AiPresetType = Literal[
    "cornell_notes",
    "exam_cheatsheet",
    "code_formula_extract",
    "eli5_summary",
    "action_items",
]


class AiChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=8000)


class AiGenerateRequest(BaseModel):
    provider: AiProviderType = "gemini"
    model: Optional[str] = Field(default=None, max_length=100)
    preset: AiPresetType = "cornell_notes"
    video_id: str = Field(default="video", max_length=64)
    title: str = Field(default="YouTube Video", max_length=300)
    language: str = Field(default="English", max_length=64)
    segments: List[TranscriptSegment] = Field(..., min_length=1, max_length=8000)


class AiChatRequest(BaseModel):
    provider: AiProviderType = "gemini"
    model: Optional[str] = Field(default=None, max_length=100)
    video_id: str = Field(default="video", max_length=64)
    title: str = Field(default="YouTube Video", max_length=300)
    language: str = Field(default="English", max_length=64)
    segments: List[TranscriptSegment] = Field(..., min_length=1, max_length=8000)
    messages: List[AiChatMessage] = Field(..., min_length=1, max_length=50)
