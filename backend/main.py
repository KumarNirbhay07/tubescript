import collections
import os
import threading
import time
from typing import Any, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.middleware.base import BaseHTTPMiddleware
from youtube_transcript_api._errors import (
    AgeRestricted,
    CouldNotRetrieveTranscript,
    InvalidVideoId,
    IpBlocked,
    NoTranscriptFound,
    NotTranslatable,
    PoTokenRequired,
    RequestBlocked,
    TranscriptsDisabled,
    TranslationLanguageNotAvailable,
    VideoUnavailable,
    VideoUnplayable,
    YouTubeDataUnparsable,
    YouTubeRequestFailed,
    YouTubeTranscriptApiException,
)

from models import (
    AiChatRequest,
    AiGenerateRequest,
    AnkiExportRequest,
    BatchExportRequest,
    BatchExtractRequest,
    BatchJobResponse,
    PlaylistResolveRequest,
    PlaylistResolveResponse,
    StudyDeckRequest,
    StudyDeckResponse,
    StudyRadarPayload,
    StudyRadarRequest,
    TranscriptRequest,
    TranscriptResponse,
    TranslateTranscriptRequest,
)
from services import (
    InvalidYouTubeUrlError,
    build_export_payload,
    fetch_transcript_data,
    get_transcript_cache_stats,
)
from services.flashcard_engine import (
    build_anki_export_payload,
    generate_study_deck,
)
from services.ai_studio import (
    MissingAiApiKeyError,
    resolve_api_key,
    stream_ai_chat,
    stream_ai_generate,
)
from services.study_radar import analyze_study_radar
from services.playlist_service import (
    InvalidPlaylistUrlError,
    build_batch_export_payload,
    get_batch_job,
    iter_batch_sse_events,
    resolve_playlist,
    retry_batch_item,
    start_batch_job,
)

load_dotenv()

APP_VERSION = "2.0.0"
APP_STARTED_AT = time.monotonic()
EXTRACTOR_TIERS = ["youtube_transcript_api", "yt_dlp", "innertube"]
ALLOWED_EXPORT_FORMATS = {"txt", "srt", "md", "notion_md", "json"}
ALLOWED_EXPORT_MODES = {"original", "translated", "bilingual"}

RATE_LIMITED_PREFIXES = (
    "/api/transcript",
    "/api/batch",
    "/api/ai",
    "/api/playlist",
)
_rate_limit_lock = threading.Lock()
_rate_limit_buckets: dict[str, collections.deque[float]] = {}


def reset_rate_limiter() -> None:
    """Clear all recorded per-IP rate-limit timestamps (used in tests and admin resets)."""
    with _rate_limit_lock:
        _rate_limit_buckets.clear()


def _get_rate_limit_config() -> tuple[int, int]:
    try:
        limit = max(1, int(os.getenv("RATE_LIMIT_PER_MINUTE", "60")))
    except ValueError:
        limit = 60
    try:
        window = max(1, int(os.getenv("RATE_LIMIT_WINDOW_SECONDS", "60")))
    except ValueError:
        window = 60
    return limit, window


def _get_max_request_bytes() -> int:
    try:
        return max(1024, int(os.getenv("MAX_REQUEST_BODY_BYTES", str(5 * 1024 * 1024))))
    except ValueError:
        return 5 * 1024 * 1024


def _extract_client_ip(request: Request) -> str:
    forwarded_for = request.headers.get("x-forwarded-for", "").strip()
    if forwarded_for:
        return forwarded_for.split(",")[0].strip() or "unknown"
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


class ProductionHardeningMiddleware(BaseHTTPMiddleware):
    """Enforce request body size limits and sliding-window IP rate limiting on heavy API routes."""

    async def dispatch(self, request: Request, call_next):
        max_bytes = _get_max_request_bytes()
        content_length = request.headers.get("content-length")
        if content_length:
            try:
                if int(content_length) > max_bytes:
                    return JSONResponse(
                        status_code=413,
                        content={
                            "detail": {
                                "error_code": "PAYLOAD_TOO_LARGE",
                                "message": f"Request payload exceeds maximum allowed size ({max_bytes} bytes).",
                            }
                        },
                    )
            except ValueError:
                return JSONResponse(
                    status_code=400,
                    content={
                        "detail": {
                            "error_code": "INVALID_CONTENT_LENGTH",
                            "message": "Invalid Content-Length header.",
                        }
                    },
                )

        path = request.url.path
        if request.method != "OPTIONS" and any(path.startswith(prefix) for prefix in RATE_LIMITED_PREFIXES):
            limit, window_sec = _get_rate_limit_config()
            client_ip = _extract_client_ip(request)
            now = time.monotonic()
            cutoff = now - window_sec

            with _rate_limit_lock:
                bucket = _rate_limit_buckets.setdefault(client_ip, collections.deque())
                while bucket and bucket[0] <= cutoff:
                    bucket.popleft()

                if len(bucket) >= limit:
                    retry_after = max(1, int(bucket[0] + window_sec - now) + 1)
                    return JSONResponse(
                        status_code=429,
                        headers={
                            "Retry-After": str(retry_after),
                            "X-RateLimit-Limit": str(limit),
                            "X-RateLimit-Remaining": "0",
                        },
                        content={
                            "detail": {
                                "error_code": "RATE_LIMIT_EXCEEDED",
                                "message": (
                                    f"Rate limit exceeded ({limit} requests per {window_sec}s). "
                                    "Please wait a moment before trying again."
                                ),
                            }
                        },
                    )
                bucket.append(now)
                remaining = max(0, limit - len(bucket))

            response = await call_next(request)
            response.headers["X-RateLimit-Limit"] = str(limit)
            response.headers["X-RateLimit-Remaining"] = str(remaining)
            return response

        return await call_next(request)

OPENAPI_TAGS = [
    {
        "name": "System",
        "description": "Service health check and status endpoints.",
    },
    {
        "name": "Transcripts",
        "description": "Extract, translate, and export YouTube video transcripts with NLP insights and auto-chapters.",
    },
    {
        "name": "Batch & Playlists",
        "description": "Resolve YouTube playlists and extract up to 15 transcripts concurrently with SSE progress.",
    },
    {
        "name": "Study & Analytics",
        "description": "Zero-cost Study Radar analysis, Active Recall Flashcards, Quiz generator, and Anki TSV/CSV export.",
    },
    {
        "name": "AI Studio (BYOK)",
        "description": "Streaming AI notes and chat grounded in transcript timestamps using user-supplied Gemini/Groq/OpenAI keys.",
    },
]


def get_cors_origins() -> list[str]:
    raw_origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
    origins = [origin.strip() for origin in raw_origins.split(",") if origin.strip()]
    return origins or ["http://localhost:3000", "http://127.0.0.1:3000"]


app = FastAPI(
    title="TubeScript API",
    summary="YouTube Transcript Intelligence, Bilingual Study & Batch Extraction API",
    description=(
        "Production-grade REST & SSE API powering YouTube transcript extraction with a 3-tier fallback pipeline, "
        "multilingual NLP analytics, auto-chaptering, playlist batch processing, Study Radar, Anki flashcards, "
        "Notion-ready exports, and BYOK streaming AI Copilot."
    ),
    version=APP_VERSION,
    openapi_tags=OPENAPI_TAGS,
    docs_url="/docs",
    redoc_url="/redoc",
)

app.add_middleware(ProductionHardeningMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(_request: Request, _exc: Exception) -> JSONResponse:
    """Ensure unhandled exceptions never leak raw Python stack traces to clients."""
    return JSONResponse(
        status_code=500,
        content={
            "detail": {
                "error_code": "INTERNAL_ERROR",
                "message": "An unexpected internal server error occurred.",
            }
        },
    )


def handle_transcript_error(exc: Exception) -> HTTPException:
    if isinstance(exc, (InvalidYouTubeUrlError, InvalidPlaylistUrlError)):
        return HTTPException(status_code=400, detail={"error_code": "INVALID_URL", "message": str(exc)})
    if isinstance(exc, InvalidVideoId):
        return HTTPException(
            status_code=400,
            detail={"error_code": "INVALID_VIDEO_ID", "message": "Invalid YouTube video ID."},
        )
    if isinstance(exc, (NotTranslatable, TranslationLanguageNotAvailable)):
        return HTTPException(
            status_code=400,
            detail={
                "error_code": "NOT_TRANSLATABLE",
                "message": "Caption translation is not available for the requested language.",
            },
        )
    if isinstance(exc, TranscriptsDisabled):
        return HTTPException(
            status_code=404,
            detail={
                "error_code": "TRANSCRIPTS_DISABLED",
                "message": "Transcripts are disabled for this video.",
            },
        )
    if isinstance(exc, NoTranscriptFound):
        return HTTPException(
            status_code=404,
            detail={
                "error_code": "NO_TRANSCRIPT_FOUND",
                "message": "No transcript is available in the requested language for this video.",
            },
        )
    if isinstance(exc, (VideoUnavailable, VideoUnplayable)):
        return HTTPException(
            status_code=404,
            detail={
                "error_code": "VIDEO_UNAVAILABLE",
                "message": "This video is unavailable, private, or cannot be played.",
            },
        )
    if isinstance(exc, AgeRestricted):
        return HTTPException(
            status_code=403,
            detail={
                "error_code": "AGE_RESTRICTED",
                "message": "This video is age-restricted and its transcript cannot be accessed anonymously.",
            },
        )
    if isinstance(exc, (IpBlocked, RequestBlocked, PoTokenRequired)):
        return HTTPException(
            status_code=429,
            detail={
                "error_code": "RATE_LIMITED",
                "message": (
                    "YouTube blocked or rate-limited this request from your IP. "
                    "Configure YOUTUBE_PROXY_URL in the backend environment or try again later."
                ),
            },
        )
    if isinstance(exc, (YouTubeRequestFailed, YouTubeDataUnparsable, CouldNotRetrieveTranscript)):
        return HTTPException(
            status_code=502,
            detail={
                "error_code": "UPSTREAM_ERROR",
                "message": "Failed to retrieve transcript data from YouTube. Please try again.",
            },
        )
    if isinstance(exc, YouTubeTranscriptApiException):
        return HTTPException(
            status_code=500,
            detail={"error_code": "TRANSCRIPT_ERROR", "message": str(exc)},
        )
    return HTTPException(
        status_code=500,
        detail={"error_code": "INTERNAL_ERROR", "message": "An unexpected error occurred."},
    )


@app.get("/api/health", tags=["System"])
def health_check() -> dict[str, Any]:
    return {
        "status": "ok",
        "version": APP_VERSION,
        "uptime_seconds": round(max(0.0, time.monotonic() - APP_STARTED_AT), 2),
        "cache": get_transcript_cache_stats(),
        "extractors": EXTRACTOR_TIERS,
    }


@app.post("/api/transcript", response_model=TranscriptResponse, tags=["Transcripts"])
def get_transcript(payload: TranscriptRequest) -> TranscriptResponse:
    try:
        return fetch_transcript_data(
            url_or_id=payload.url,
            lang=payload.lang,
            translate_to=payload.translate_to,
        )
    except Exception as exc:
        raise handle_transcript_error(exc) from exc


@app.post("/api/transcript/translate", response_model=TranscriptResponse, tags=["Transcripts"])
def translate_transcript(payload: TranslateTranscriptRequest) -> TranscriptResponse:
    try:
        return fetch_transcript_data(
            url_or_id=payload.url,
            lang=payload.lang,
            translate_to=payload.translate_to,
        )
    except Exception as exc:
        raise handle_transcript_error(exc) from exc


@app.get("/api/export", tags=["Transcripts"])
def export_transcript(
    url: Optional[str] = Query(default=None, description="YouTube URL or 11-character video ID"),
    video_id: Optional[str] = Query(default=None, description="11-character YouTube video ID"),
    format: str = Query(default="txt", description="Export format: txt, srt, md, notion_md, or json"),
    lang: Optional[str] = Query(default=None, description="Optional ISO language code"),
    translate_to: Optional[str] = Query(default=None, description="Optional translation language code"),
    export_mode: str = Query(
        default="original",
        description="Export content mode: original, translated, or bilingual",
    ),
) -> Response:
    target = url or video_id
    if not target:
        raise HTTPException(
            status_code=400,
            detail={
                "error_code": "MISSING_URL",
                "message": "Provide either 'url' or 'video_id' query parameter.",
            },
        )

    normalized_fmt = format.strip().lower().lstrip(".")
    if normalized_fmt not in ALLOWED_EXPORT_FORMATS:
        raise HTTPException(
            status_code=400,
            detail={
                "error_code": "INVALID_FORMAT",
                "message": f"Unsupported format '{format}'. Supported formats: txt, srt, md, notion_md, json.",
            },
        )

    normalized_mode = export_mode.strip().lower()
    if normalized_mode not in ALLOWED_EXPORT_MODES:
        raise HTTPException(
            status_code=400,
            detail={
                "error_code": "INVALID_EXPORT_MODE",
                "message": f"Unsupported export_mode '{export_mode}'. Supported: original, translated, bilingual.",
            },
        )

    try:
        transcript_data = fetch_transcript_data(
            url_or_id=target,
            lang=lang,
            translate_to=translate_to,
        )
        content, media_type, filename = build_export_payload(
            transcript_data,
            normalized_fmt,
            export_mode=normalized_mode,
        )
        return Response(
            content=content,
            media_type=media_type,
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except Exception as exc:
        raise handle_transcript_error(exc) from exc


@app.post("/api/playlist/resolve", response_model=PlaylistResolveResponse, tags=["Batch & Playlists"])
def resolve_playlist_endpoint(payload: PlaylistResolveRequest) -> PlaylistResolveResponse:
    try:
        return resolve_playlist(payload.url)
    except InvalidPlaylistUrlError as exc:
        raise handle_transcript_error(exc) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail={
                "error_code": "PLAYLIST_RESOLVE_ERROR",
                "message": f"Could not resolve YouTube playlist: {exc}",
            },
        ) from exc


@app.post("/api/batch/extract", response_model=BatchJobResponse, tags=["Batch & Playlists"])
def start_batch_extract(payload: BatchExtractRequest) -> BatchJobResponse:
    return start_batch_job(
        urls=payload.urls,
        lang=payload.lang,
        translate_to=payload.translate_to,
    )


@app.get("/api/batch/{job_id}", response_model=BatchJobResponse, tags=["Batch & Playlists"])
def poll_batch_job(job_id: str) -> BatchJobResponse:
    job = get_batch_job(job_id)
    if job is None:
        raise HTTPException(
            status_code=404,
            detail={"error_code": "BATCH_NOT_FOUND", "message": "Batch job not found."},
        )
    return job


@app.get("/api/batch/{job_id}/events", tags=["Batch & Playlists"])
def stream_batch_job_events(job_id: str) -> StreamingResponse:
    job = get_batch_job(job_id)
    if job is None:
        raise HTTPException(
            status_code=404,
            detail={"error_code": "BATCH_NOT_FOUND", "message": "Batch job not found."},
        )
    return StreamingResponse(
        iter_batch_sse_events(job_id),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive"},
    )


@app.post("/api/batch/{job_id}/retry/{item_idx}", response_model=BatchJobResponse, tags=["Batch & Playlists"])
def retry_batch_job_item(
    job_id: str,
    item_idx: int,
    lang: Optional[str] = Query(default=None),
    translate_to: Optional[str] = Query(default=None),
) -> BatchJobResponse:
    job = retry_batch_item(job_id, item_idx, lang=lang, translate_to=translate_to)
    if job is None:
        raise HTTPException(
            status_code=404,
            detail={"error_code": "BATCH_ITEM_NOT_FOUND", "message": "Batch job or item not found."},
        )
    return job


@app.post("/api/batch/export", tags=["Batch & Playlists"])
def export_batch_bundle(payload: BatchExportRequest) -> Response:
    transcripts = list(payload.transcripts)
    if not transcripts and payload.job_id:
        job = get_batch_job(payload.job_id)
        if job is None:
            raise HTTPException(
                status_code=404,
                detail={"error_code": "BATCH_NOT_FOUND", "message": "Batch job not found."},
            )
        transcripts = [item.result for item in job.items if item.result is not None]

    if not transcripts:
        raise HTTPException(
            status_code=400,
            detail={
                "error_code": "NO_TRANSCRIPTS",
                "message": "No completed transcripts available to export.",
            },
        )

    try:
        content_bytes, media_type, filename = build_batch_export_payload(
            transcripts=transcripts,
            fmt=payload.format,
            playlist_title=payload.playlist_title,
            zip_file_format=payload.zip_file_format,
        )
        return Response(
            content=content_bytes,
            media_type=media_type,
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail={"error_code": "INVALID_EXPORT", "message": str(exc)},
        ) from exc


@app.post("/api/analyze/radar", response_model=StudyRadarPayload, tags=["Study & Analytics"])
def analyze_radar_endpoint(payload: StudyRadarRequest) -> StudyRadarPayload:
    if payload.segments:
        return analyze_study_radar(payload.segments)
    if payload.url:
        try:
            data = fetch_transcript_data(url_or_id=payload.url, lang=payload.lang)
            return data.study_radar or analyze_study_radar(data.segments)
        except Exception as exc:
            raise handle_transcript_error(exc) from exc
    raise HTTPException(
        status_code=400,
        detail={
            "error_code": "MISSING_INPUT",
            "message": "Provide either 'segments' or 'url' to run Study Radar analysis.",
        },
    )


@app.post("/api/study/deck", response_model=StudyDeckResponse, tags=["Study & Analytics"])
def build_study_deck_endpoint(payload: StudyDeckRequest) -> StudyDeckResponse:
    if payload.transcript is not None:
        return generate_study_deck(payload.transcript)
    if payload.url:
        try:
            data = fetch_transcript_data(url_or_id=payload.url, lang=payload.lang)
            return generate_study_deck(data)
        except Exception as exc:
            raise handle_transcript_error(exc) from exc
    raise HTTPException(
        status_code=400,
        detail={
            "error_code": "MISSING_INPUT",
            "message": "Provide either 'transcript' or 'url' to generate a study deck.",
        },
    )


@app.post("/api/study/export-anki", tags=["Study & Analytics"])
def export_anki_deck_endpoint(payload: AnkiExportRequest) -> Response:
    cards = list(payload.flashcards)
    video_id = payload.video_id
    title = payload.title

    if not cards and payload.transcript is not None:
        deck = generate_study_deck(payload.transcript)
        cards = deck.flashcards
        video_id = deck.video_id
        title = deck.title

    if not cards:
        raise HTTPException(
            status_code=400,
            detail={
                "error_code": "NO_CARDS",
                "message": "Provide flashcards or a transcript payload to export.",
            },
        )

    content, media_type, filename = build_anki_export_payload(
        flashcards=cards,
        video_id=video_id,
        title=title,
        delimiter=payload.delimiter,
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.post("/api/ai/generate", tags=["AI Studio (BYOK)"])
async def ai_generate_endpoint(
    payload: AiGenerateRequest,
    x_ai_api_key: Optional[str] = Header(default=None, alias="X-AI-Api-Key"),
) -> StreamingResponse:
    try:
        api_key = resolve_api_key(payload.provider, x_ai_api_key)
    except MissingAiApiKeyError as exc:
        raise HTTPException(
            status_code=401,
            detail={"error_code": "MISSING_API_KEY", "message": str(exc)},
        ) from exc

    return StreamingResponse(
        stream_ai_generate(
            provider=payload.provider,
            api_key=api_key,
            preset=payload.preset,
            title=payload.title,
            video_id=payload.video_id,
            language=payload.language,
            segments=payload.segments,
            model=payload.model,
        ),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive"},
    )


@app.post("/api/ai/chat", tags=["AI Studio (BYOK)"])
async def ai_chat_endpoint(
    payload: AiChatRequest,
    x_ai_api_key: Optional[str] = Header(default=None, alias="X-AI-Api-Key"),
) -> StreamingResponse:
    try:
        api_key = resolve_api_key(payload.provider, x_ai_api_key)
    except MissingAiApiKeyError as exc:
        raise HTTPException(
            status_code=401,
            detail={"error_code": "MISSING_API_KEY", "message": str(exc)},
        ) from exc

    return StreamingResponse(
        stream_ai_chat(
            provider=payload.provider,
            api_key=api_key,
            title=payload.title,
            video_id=payload.video_id,
            language=payload.language,
            segments=payload.segments,
            messages=payload.messages,
            model=payload.model,
        ),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive"},
    )
