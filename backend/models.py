from typing import List, Optional
from pydantic import BaseModel, Field


class TranscriptRequest(BaseModel):
    url: str = Field(..., min_length=1, description="YouTube URL or 11-character video ID")
    lang: Optional[str] = Field(default=None, description="Optional ISO language code (e.g. 'en', 'es')")


class LanguageOption(BaseModel):
    language: str
    language_code: str
    is_generated: bool
    is_translatable: bool


class TranscriptSegment(BaseModel):
    text: str
    start: float
    duration: float


class KeyTakeaway(BaseModel):
    text: str
    start: float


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
    segments: List[TranscriptSegment]
    paragraph_text: str
    word_count: int
    estimated_reading_time_minutes: float
    duration_seconds: float
    speaking_pace_wpm: int
    top_keywords: List[str]
    key_takeaways: List[KeyTakeaway]
