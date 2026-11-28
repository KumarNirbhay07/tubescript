import os
from typing import Optional

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from youtube_transcript_api._errors import (
    AgeRestricted,
    CouldNotRetrieveTranscript,
    InvalidVideoId,
    IpBlocked,
    NoTranscriptFound,
    PoTokenRequired,
    RequestBlocked,
    TranscriptsDisabled,
    VideoUnavailable,
    VideoUnplayable,
    YouTubeDataUnparsable,
    YouTubeRequestFailed,
    YouTubeTranscriptApiException,
)

from models import TranscriptRequest, TranscriptResponse
from services import (
    InvalidYouTubeUrlError,
    build_export_payload,
    fetch_transcript_data,
)

load_dotenv()

ALLOWED_EXPORT_FORMATS = {"txt", "srt", "md", "json"}


def get_cors_origins() -> list[str]:
    raw_origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
    origins = [origin.strip() for origin in raw_origins.split(",") if origin.strip()]
    return origins or ["http://localhost:3000", "http://127.0.0.1:3000"]


app = FastAPI(
    title="TubeScript API",
    description="YouTube Transcript Extractor backend powered by FastAPI and youtube-transcript-api v1.x",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)


def handle_transcript_error(exc: Exception) -> HTTPException:
    if isinstance(exc, InvalidYouTubeUrlError):
        return HTTPException(status_code=400, detail={"error_code": "INVALID_URL", "message": str(exc)})
    if isinstance(exc, InvalidVideoId):
        return HTTPException(
            status_code=400,
            detail={"error_code": "INVALID_VIDEO_ID", "message": "Invalid YouTube video ID."},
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


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/transcript", response_model=TranscriptResponse)
def get_transcript(payload: TranscriptRequest) -> TranscriptResponse:
    try:
        return fetch_transcript_data(url_or_id=payload.url, lang=payload.lang)
    except Exception as exc:
        raise handle_transcript_error(exc) from exc


@app.get("/api/export")
def export_transcript(
    url: Optional[str] = Query(default=None, description="YouTube URL or 11-character video ID"),
    video_id: Optional[str] = Query(default=None, description="11-character YouTube video ID"),
    format: str = Query(default="txt", description="Export format: txt, srt, md, or json"),
    lang: Optional[str] = Query(default=None, description="Optional ISO language code"),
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
                "message": f"Unsupported format '{format}'. Supported formats: txt, srt, md, json.",
            },
        )

    try:
        transcript_data = fetch_transcript_data(url_or_id=target, lang=lang)
        content, media_type, filename = build_export_payload(transcript_data, normalized_fmt)
        return Response(
            content=content,
            media_type=media_type,
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except Exception as exc:
        raise handle_transcript_error(exc) from exc
