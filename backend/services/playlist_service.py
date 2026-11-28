import io
import os
import random
import re
import threading
import time
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, Iterator, List, Optional, Tuple
from urllib.parse import parse_qs, urlparse

import yt_dlp

from models import (
    BatchItemState,
    BatchJobResponse,
    PlaylistResolveResponse,
    PlaylistVideoItem,
    TranscriptResponse,
)
from services import (
    MAX_PROXY_ROTATION_ATTEMPTS,
    USER_AGENTS,
    VIDEO_ID_PATTERN,
    _get_candidate_proxies,
    _is_bot_or_rate_limit_error,
    build_export_payload,
    extract_video_id,
    fetch_transcript_data,
    format_timestamp_human,
    parse_safe_youtube_url,
    resolve_ytdlp_cookiefile,
)

MAX_BATCH_VIDEOS = 15
PLAYLIST_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{10,64}$")


class InvalidPlaylistUrlError(ValueError):
    """Raised when a YouTube playlist URL or playlist ID is invalid."""


def extract_playlist_id(raw_input: str) -> str:
    """Extract a YouTube playlist ID from a URL (?list=...) or raw playlist ID."""
    value = (raw_input or "").strip()
    if not value:
        raise InvalidPlaylistUrlError("Please provide a YouTube Playlist URL or ID.")

    if PLAYLIST_ID_PATTERN.fullmatch(value) and not VIDEO_ID_PATTERN.fullmatch(value):
        return value

    parsed, _ = parse_safe_youtube_url(
        value,
        error_cls=InvalidPlaylistUrlError,
        unsupported_message="Unsupported URL. Enter a valid YouTube playlist URL containing ?list=...",
    )

    query_params = parse_qs(parsed.query)
    list_values = query_params.get("list", [])
    if not list_values or not PLAYLIST_ID_PATTERN.fullmatch(list_values[0]):
        raise InvalidPlaylistUrlError(
            "Could not find a valid YouTube playlist 'list=' parameter in the URL."
        )
    return list_values[0]


def resolve_playlist(url_or_id: str, max_items: int = MAX_BATCH_VIDEOS) -> PlaylistResolveResponse:
    """Resolve a YouTube playlist into up to `max_items` video previews using yt-dlp flat extraction."""
    playlist_id = extract_playlist_id(url_or_id)
    limit = max(1, min(max_items, MAX_BATCH_VIDEOS))

    candidate_proxies = _get_candidate_proxies(MAX_PROXY_ROTATION_ATTEMPTS) or [None]
    cookiefile = resolve_ytdlp_cookiefile()
    playlist_url = f"https://www.youtube.com/playlist?list={playlist_id}"

    info: Any = None
    last_error: Optional[Exception] = None

    for proxy_url in candidate_proxies:
        headers = {
            "User-Agent": random.choice(USER_AGENTS),
            "Accept-Language": "en-US,en;q=0.9",
        }
        ydl_opts: Dict[str, Any] = {
            "extract_flat": True,
            "skip_download": True,
            "quiet": True,
            "no_warnings": True,
            "playlistend": limit,
            "http_headers": headers,
            "socket_timeout": 15,
            "source_address": None,
        }
        if proxy_url:
            ydl_opts["proxy"] = proxy_url
        if cookiefile:
            ydl_opts["cookiefile"] = cookiefile

        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(playlist_url, download=False)
            if info:
                break
        except Exception as exc:
            last_error = exc
            if _is_bot_or_rate_limit_error(exc):
                continue
            raise

    if not info:
        if last_error is not None:
            raise last_error
        raise InvalidPlaylistUrlError("Could not resolve playlist metadata from YouTube.")

    raw_entries = list(info.get("entries") or [])
    videos: List[PlaylistVideoItem] = []
    seen_ids: set[str] = set()

    for entry in raw_entries:
        if not isinstance(entry, dict):
            continue
        vid = str(entry.get("id") or "").strip()
        if not VIDEO_ID_PATTERN.fullmatch(vid) or vid in seen_ids:
            continue
        title = str(entry.get("title") or "").strip() or f"YouTube Video ({vid})"
        if title in {"[Private video]", "[Deleted video]"}:
            continue

        seen_ids.add(vid)
        duration = entry.get("duration")
        duration_val = float(duration) if isinstance(duration, (int, float)) and duration > 0 else None

        thumb = ""
        thumbs = entry.get("thumbnails")
        if isinstance(thumbs, list) and thumbs:
            last_thumb = thumbs[-1]
            if isinstance(last_thumb, dict):
                thumb = str(last_thumb.get("url") or "").strip()
        if not thumb:
            thumb = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"

        videos.append(
            PlaylistVideoItem(
                video_id=vid,
                title=title,
                duration_seconds=duration_val,
                thumbnail_url=thumb,
                url=f"https://www.youtube.com/watch?v={vid}",
            )
        )
        if len(videos) >= limit:
            break

    total_count = info.get("playlist_count")
    total_found = int(total_count) if isinstance(total_count, int) and total_count > 0 else len(raw_entries)

    return PlaylistResolveResponse(
        playlist_id=playlist_id,
        title=str(info.get("title") or "").strip() or f"YouTube Playlist ({playlist_id})",
        channel_name=str(info.get("uploader") or info.get("channel") or "YouTube").strip(),
        total_found=max(total_found, len(videos)),
        capped=total_found > limit,
        videos=videos,
    )


_jobs_lock = threading.Lock()
_batch_jobs: Dict[str, BatchJobResponse] = {}
_batch_executor = ThreadPoolExecutor(max_workers=3, thread_name_prefix="tubescript-batch")


def clear_batch_jobs() -> None:
    """Clear stored batch jobs (used in tests)."""
    with _jobs_lock:
        _batch_jobs.clear()


def _recompute_job_counts(job: BatchJobResponse) -> None:
    done_count = sum(1 for item in job.items if item.status in {"done", "cached"})
    failed_count = sum(1 for item in job.items if item.status == "failed")
    job.completed_count = done_count
    job.failed_count = failed_count
    if done_count + failed_count >= job.total:
        job.status = "completed"
    elif any(item.status == "extracting" for item in job.items):
        job.status = "running"


def _process_single_batch_item(
    job_id: str,
    item_idx: int,
    raw_url: str,
    lang: Optional[str],
    translate_to: Optional[str],
    polite_delay_seconds: float,
) -> None:
    with _jobs_lock:
        job = _batch_jobs.get(job_id)
        if not job or item_idx >= len(job.items):
            return
        job.items[item_idx].status = "extracting"
        job.items[item_idx].error = None
        job.status = "running"

    try:
        vid = extract_video_id(raw_url)
        with _jobs_lock:
            job = _batch_jobs.get(job_id)
            if job and item_idx < len(job.items):
                job.items[item_idx].video_id = vid

        if polite_delay_seconds > 0:
            time.sleep(polite_delay_seconds)

        transcript = fetch_transcript_data(
            url_or_id=raw_url,
            lang=lang,
            translate_to=translate_to,
        )
        with _jobs_lock:
            job = _batch_jobs.get(job_id)
            if not job or item_idx >= len(job.items):
                return
            job.items[item_idx].video_id = transcript.video_id
            job.items[item_idx].status = "cached" if transcript.cached else "done"
            job.items[item_idx].result = transcript
            job.items[item_idx].error = None
            _recompute_job_counts(job)
    except Exception as exc:
        err_msg = str(exc).strip() or exc.__class__.__name__
        with _jobs_lock:
            job = _batch_jobs.get(job_id)
            if not job or item_idx >= len(job.items):
                return
            job.items[item_idx].status = "failed"
            job.items[item_idx].error = err_msg
            _recompute_job_counts(job)


def start_batch_job(
    urls: List[str],
    lang: Optional[str] = None,
    translate_to: Optional[str] = None,
    polite_delay_seconds: float = 0.2,
) -> BatchJobResponse:
    """Create a controlled-concurrency batch extraction job for up to 15 videos."""
    cleaned_urls = [u.strip() for u in urls if u and u.strip()][:MAX_BATCH_VIDEOS]
    job_id = uuid.uuid4().hex[:12]

    items: List[BatchItemState] = []
    for idx, raw_url in enumerate(cleaned_urls):
        vid: Optional[str] = None
        try:
            vid = extract_video_id(raw_url)
        except Exception:
            vid = None
        items.append(
            BatchItemState(
                index=idx,
                input_url=raw_url,
                video_id=vid,
                status="queued",
            )
        )

    job = BatchJobResponse(
        job_id=job_id,
        status="queued" if items else "completed",
        total=len(items),
        completed_count=0,
        failed_count=0,
        items=items,
    )

    with _jobs_lock:
        _batch_jobs[job_id] = job
        snapshot = job.model_copy(deep=True)

    for idx, raw_url in enumerate(cleaned_urls):
        stagger = polite_delay_seconds * (idx % 3) if polite_delay_seconds > 0 else 0.0
        _batch_executor.submit(
            _process_single_batch_item,
            job_id,
            idx,
            raw_url,
            lang,
            translate_to,
            stagger,
        )

    return snapshot


def get_batch_job(job_id: str) -> Optional[BatchJobResponse]:
    """Return a deep snapshot of a batch extraction job."""
    with _jobs_lock:
        job = _batch_jobs.get(job_id)
        return job.model_copy(deep=True) if job is not None else None


def retry_batch_item(
    job_id: str,
    item_idx: int,
    lang: Optional[str] = None,
    translate_to: Optional[str] = None,
) -> Optional[BatchJobResponse]:
    """Re-queue and execute a failed item inside an existing batch job."""
    with _jobs_lock:
        job = _batch_jobs.get(job_id)
        if not job or item_idx < 0 or item_idx >= len(job.items):
            return None
        target = job.items[item_idx]
        target.status = "queued"
        target.error = None
        _recompute_job_counts(job)
        job.status = "running"
        raw_url = target.input_url
        snapshot = job.model_copy(deep=True)

    _batch_executor.submit(
        _process_single_batch_item,
        job_id,
        item_idx,
        raw_url,
        lang,
        translate_to,
        0.0,
    )
    return snapshot


def iter_batch_sse_events(job_id: str, poll_interval: float = 0.25) -> Iterator[str]:
    """Yield Server-Sent Events JSON payloads for a batch job until completion."""
    last_payload = ""
    while True:
        job = get_batch_job(job_id)
        if job is None:
            yield f"event: error\ndata: {{\"message\": \"Batch job not found\"}}\n\n"
            return

        payload = job.model_dump_json()
        if payload != last_payload:
            yield f"data: {payload}\n\n"
            last_payload = payload

        if job.status == "completed":
            yield f"event: done\ndata: {payload}\n\n"
            return

        time.sleep(poll_interval)


def _slugify(value: str) -> str:
    slug = re.sub(r"[^A-Za-z0-9]+", "-", (value or "").strip()).strip("-").lower()
    return slug[:48] or "video"


def _build_master_markdown(
    transcripts: List[TranscriptResponse],
    playlist_title: Optional[str] = None,
) -> str:
    title = (playlist_title or "").strip() or "TubeScript Master Study Guide"
    total_words = sum(t.word_count for t in transcripts)
    total_duration = sum(t.duration_seconds for t in transcripts)

    lines: List[str] = [
        f"# {title}",
        "",
        f"- **Videos Included:** {len(transcripts)}",
        f"- **Total Words:** {total_words:,}",
        f"- **Total Duration:** {format_timestamp_human(total_duration)}",
        "",
        "## Index",
        "",
        "| # | Video | Channel | Duration | Words | Pace |",
        "| --- | --- | --- | --- | --- | --- |",
    ]

    for idx, t in enumerate(transcripts, start=1):
        lines.append(
            f"| {idx} | [{t.title.replace('|', '/')}](https://www.youtube.com/watch?v={t.video_id}) | "
            f"{t.channel_name.replace('|', '/')} | {format_timestamp_human(t.duration_seconds)} | "
            f"{t.word_count:,} | {t.speaking_pace_wpm} WPM |"
        )

    lines.append("")

    for idx, t in enumerate(transcripts, start=1):
        lines.extend(
            [
                "---",
                "",
                f"## {idx}. {t.title}",
                "",
                f"- **Channel:** {t.channel_name}",
                f"- **URL:** https://www.youtube.com/watch?v={t.video_id}",
                f"- **Language:** {t.language} (`{t.language_code}`)",
                f"- **Duration:** {format_timestamp_human(t.duration_seconds)} | **Words:** {t.word_count:,} | **Speaking Pace:** {t.speaking_pace_wpm} WPM",
                f"- **Top Keywords:** {', '.join(t.top_keywords) if t.top_keywords else 'N/A'}",
                "",
            ]
        )

        if t.auto_chapters:
            lines.append(f"### Chapters ({t.chapter_source})")
            lines.append("")
            for ch in t.auto_chapters:
                lines.append(
                    f"- **[{format_timestamp_human(ch.start_time)} - {format_timestamp_human(ch.end_time)}] {ch.title}:** {ch.summary_snippet}"
                )
            lines.append("")

        if t.key_takeaways:
            lines.append("### Key Takeaways")
            lines.append("")
            for tk in t.key_takeaways:
                lines.append(f"- **[{format_timestamp_human(tk.start)}]** {tk.text}")
            lines.append("")

        lines.extend(["### Full Transcript", "", t.paragraph_text, ""])

    return "\n".join(lines)


def build_batch_export_payload(
    transcripts: List[TranscriptResponse],
    fmt: str,
    playlist_title: Optional[str] = None,
    zip_file_format: str = "md",
) -> Tuple[bytes, str, str]:
    """Bundle succeeded transcripts into a Master Markdown Study Guide (.md) or .zip archive."""
    if not transcripts:
        raise ValueError("No completed transcripts available to export.")

    normalized_fmt = fmt.strip().lower().lstrip(".")
    safe_bundle_name = _slugify(playlist_title or "tubescript-batch")

    if normalized_fmt == "md":
        md_text = _build_master_markdown(transcripts, playlist_title=playlist_title)
        return (
            md_text.encode("utf-8"),
            "text/markdown; charset=utf-8",
            f"{safe_bundle_name}-study-guide.md",
        )

    if normalized_fmt == "zip":
        file_ext = zip_file_format.strip().lower().lstrip(".")
        if file_ext not in {"txt", "md", "srt"}:
            file_ext = "md"

        buf = io.BytesIO()
        with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
            summary_lines = [
                f"# {playlist_title or 'TubeScript Batch Summary'}",
                "",
                f"Total videos exported: **{len(transcripts)}**",
                "",
                "## Files & Overview",
                "",
            ]
            for idx, t in enumerate(transcripts, start=1):
                entry_name = f"{idx:02d}-{_slugify(t.title)}-{t.video_id}.{file_ext}"
                content_str, _, _ = build_export_payload(t, file_ext)
                zf.writestr(entry_name, content_str.encode("utf-8"))

                summary_lines.append(
                    f"- **{idx}. [{t.title}](./{entry_name})** — {t.channel_name} "
                    f"({format_timestamp_human(t.duration_seconds)}, {t.word_count:,} words)"
                )
                if t.top_keywords:
                    summary_lines.append(f"  - Keywords: {', '.join(t.top_keywords[:6])}")

            summary_lines.append("")
            zf.writestr("SUMMARY.md", "\n".join(summary_lines).encode("utf-8"))

        return (
            buf.getvalue(),
            "application/zip",
            f"{safe_bundle_name}-bundle.zip",
        )

    raise ValueError(f"Unsupported batch export format: {fmt}")
