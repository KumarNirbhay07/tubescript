import html
import json
import os
import random
import re
import threading
import time
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, urlparse

import defusedxml.ElementTree as ET
import requests
import yt_dlp
from youtube_transcript_api import YouTubeTranscriptApi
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
)
from youtube_transcript_api.proxies import GenericProxyConfig, ProxyConfig, WebshareProxyConfig

from models import LanguageOption, TranscriptResponse, TranscriptSegment
from nlp import (
    compute_speaking_pace_wpm,
    extract_key_takeaways,
    extract_top_keywords,
)

VIDEO_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{11}$")

YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
}

SHORT_HOSTS = {
    "youtu.be",
    "www.youtu.be",
}

USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Edg/131.0.0.0 Safari/537.36",
]

CACHE_TTL_SECONDS = 3600
_cache_lock = threading.Lock()
_transcript_cache: Dict[Tuple[str, str], Tuple[float, TranscriptResponse]] = {}


class InvalidYouTubeUrlError(ValueError):
    """Raised when the provided string is not a valid YouTube URL or 11-character video ID."""


def clear_transcript_cache() -> None:
    """Clear the in-memory TTL transcript cache."""
    with _cache_lock:
        _transcript_cache.clear()


def _get_cached_transcript(video_id: str, lang: Optional[str]) -> Optional[TranscriptResponse]:
    key = (video_id, (lang or "").strip().lower() or "__auto__")
    now = time.monotonic()
    with _cache_lock:
        entry = _transcript_cache.get(key)
        if not entry:
            return None
        expires_at, response = entry
        if now >= expires_at:
            _transcript_cache.pop(key, None)
            return None
        return response.model_copy(update={"cached": True})


def _set_cached_transcript(
    video_id: str, lang: Optional[str], response: TranscriptResponse
) -> None:
    expires_at = time.monotonic() + CACHE_TTL_SECONDS
    requested_key = (video_id, (lang or "").strip().lower() or "__auto__")
    resolved_key = (video_id, response.language_code.lower())
    with _cache_lock:
        _transcript_cache[requested_key] = (expires_at, response)
        _transcript_cache[resolved_key] = (expires_at, response)


def extract_video_id(raw_input: str) -> str:
    """Parse a YouTube URL (watch, youtu.be, shorts, embed, live) or raw 11-char ID."""
    value = (raw_input or "").strip()
    if not value:
        raise InvalidYouTubeUrlError("Please provide a YouTube URL or 11-character video ID.")

    if VIDEO_ID_PATTERN.fullmatch(value):
        return value

    candidate = value
    if not re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", candidate):
        candidate = f"https://{candidate}"

    parsed = urlparse(candidate)
    host = (parsed.hostname or "").lower()
    path_parts = [part for part in parsed.path.split("/") if part]

    video_id: Optional[str] = None

    if host in SHORT_HOSTS:
        if path_parts:
            video_id = path_parts[0]
    elif host in YOUTUBE_HOSTS:
        if parsed.path.rstrip("/") == "/watch":
            query_params = parse_qs(parsed.query)
            v_values = query_params.get("v", [])
            if v_values:
                video_id = v_values[0]
        elif len(path_parts) >= 2 and path_parts[0] in {"shorts", "embed", "live", "v"}:
            video_id = path_parts[1]
    else:
        raise InvalidYouTubeUrlError(
            "Unsupported URL. Enter a valid youtube.com, youtu.be, shorts, embed URL, or 11-character video ID."
        )

    if not video_id or not VIDEO_ID_PATTERN.fullmatch(video_id):
        raise InvalidYouTubeUrlError(
            "Could not extract a valid 11-character YouTube video ID from the provided URL."
        )

    return video_id


def _get_proxy_urls() -> Tuple[Optional[str], Optional[str]]:
    unified_proxy = os.getenv("YOUTUBE_PROXY_URL") or os.getenv("PROXY_URL")
    http_proxy = os.getenv("YOUTUBE_HTTP_PROXY") or os.getenv("HTTP_PROXY") or unified_proxy
    https_proxy = os.getenv("YOUTUBE_HTTPS_PROXY") or os.getenv("HTTPS_PROXY") or unified_proxy
    return http_proxy, https_proxy


def _get_requests_proxies() -> Optional[Dict[str, str]]:
    http_proxy, https_proxy = _get_proxy_urls()
    if not http_proxy and not https_proxy:
        return None
    proxies: Dict[str, str] = {}
    if http_proxy or https_proxy:
        proxies["http"] = http_proxy or https_proxy or ""
        proxies["https"] = https_proxy or http_proxy or ""
    return proxies


def build_proxy_config() -> Optional[ProxyConfig]:
    """Build WebshareProxyConfig or GenericProxyConfig from environment variables."""
    ws_user = os.getenv("WEBSHARE_PROXY_USERNAME")
    ws_pass = os.getenv("WEBSHARE_PROXY_PASSWORD")
    if ws_user and ws_pass:
        return WebshareProxyConfig(proxy_username=ws_user, proxy_password=ws_pass)

    http_proxy, https_proxy = _get_proxy_urls()
    if not http_proxy and not https_proxy:
        return None

    return GenericProxyConfig(
        http_url=http_proxy or https_proxy,
        https_url=https_proxy or http_proxy,
    )


def create_transcript_client() -> YouTubeTranscriptApi:
    """Create a v1.x YouTubeTranscriptApi instance with optional proxy configuration."""
    proxy_config = build_proxy_config()
    if proxy_config is not None:
        return YouTubeTranscriptApi(proxy_config=proxy_config)
    return YouTubeTranscriptApi()


def clean_segment_text(text: str) -> str:
    """Normalize whitespace and decode HTML entities in a transcript snippet."""
    unescaped = html.unescape(text or "")
    return re.sub(r"\s+", " ", unescaped).strip()


def merge_segments_to_paragraphs(segments: List[TranscriptSegment]) -> str:
    """Merge raw transcript segments into clean, readable paragraphs."""
    if not segments:
        return ""

    paragraphs: List[str] = []
    current_tokens: List[str] = []
    current_length = 0
    prev_end: Optional[float] = None

    for seg in segments:
        cleaned = clean_segment_text(seg.text)
        if not cleaned:
            continue

        gap = (seg.start - prev_end) if prev_end is not None else 0.0
        last_char = current_tokens[-1][-1] if current_tokens else ""

        should_break = False
        if current_tokens:
            if gap >= 2.0 and last_char in ".!?":
                should_break = True
            elif current_length >= 420 and last_char in ".!?":
                should_break = True
            elif gap >= 4.0:
                should_break = True

        if should_break:
            paragraphs.append(" ".join(current_tokens))
            current_tokens = []
            current_length = 0

        current_tokens.append(cleaned)
        current_length += len(cleaned) + 1
        prev_end = seg.start + max(0.0, seg.duration)

    if current_tokens:
        paragraphs.append(" ".join(current_tokens))

    return "\n\n".join(paragraphs)


def fetch_video_metadata(video_id: str) -> Tuple[str, str, str]:
    """Fetch video title, channel name, and thumbnail URL via YouTube oEmbed."""
    default_title = f"YouTube Video ({video_id})"
    default_channel = "YouTube"
    default_thumb = f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"

    oembed_url = (
        f"https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={video_id}&format=json"
    )
    try:
        resp = requests.get(
            oembed_url,
            headers={"User-Agent": random.choice(USER_AGENTS)},
            timeout=6,
        )
        if resp.ok:
            data = resp.json()
            title = str(data.get("title") or "").strip() or default_title
            channel = str(data.get("author_name") or "").strip() or default_channel
            thumb = str(data.get("thumbnail_url") or "").strip() or default_thumb
            return title, channel, thumb
    except Exception:
        pass

    return default_title, default_channel, default_thumb


def _pick_preferred_language_codes(
    requested_lang: Optional[str], available_codes: List[str]
) -> List[str]:
    if requested_lang and requested_lang.strip():
        return [requested_lang.strip()]
    ordered: List[str] = []
    for code in ["en", "en-US", "en-GB", *available_codes]:
        if code and code not in ordered:
            ordered.append(code)
    return ordered or ["en"]


def _parse_json3_payload(payload: Dict[str, Any]) -> List[TranscriptSegment]:
    segments: List[TranscriptSegment] = []
    for event in payload.get("events", []):
        segs = event.get("segs")
        if not segs:
            continue
        raw_text = "".join(str(piece.get("utf8", "")) for piece in segs)
        cleaned = clean_segment_text(raw_text)
        if not cleaned:
            continue
        start_sec = round(float(event.get("tStartMs", 0)) / 1000.0, 3)
        dur_ms = event.get("dDurationMs", 2000)
        duration_sec = round(max(0.1, float(dur_ms) / 1000.0), 3)
        segments.append(TranscriptSegment(text=cleaned, start=start_sec, duration=duration_sec))
    return segments


def _parse_xml_captions(xml_text: str) -> List[TranscriptSegment]:
    segments: List[TranscriptSegment] = []
    root = ET.fromstring(xml_text)
    for node in root.iter():
        tag = node.tag.split("}")[-1]
        if tag == "text":
            raw_text = "".join(node.itertext())
            cleaned = clean_segment_text(raw_text)
            if not cleaned:
                continue
            start = round(float(node.attrib.get("start", 0.0)), 3)
            dur = round(max(0.1, float(node.attrib.get("dur", 2.0))), 3)
            segments.append(TranscriptSegment(text=cleaned, start=start, duration=dur))
        elif tag == "p":
            raw_text = "".join(node.itertext())
            cleaned = clean_segment_text(raw_text)
            if not cleaned:
                continue
            start = round(float(node.attrib.get("t", 0.0)) / 1000.0, 3)
            dur = round(max(0.1, float(node.attrib.get("d", 2000.0)) / 1000.0), 3)
            segments.append(TranscriptSegment(text=cleaned, start=start, duration=dur))
    return segments


def _parse_vtt_timestamp(ts: str) -> float:
    parts = ts.strip().replace(",", ".").split(":")
    if len(parts) == 3:
        h, m, s = parts
        return int(h) * 3600 + int(m) * 60 + float(s)
    if len(parts) == 2:
        m, s = parts
        return int(m) * 60 + float(s)
    return 0.0


def _parse_vtt_captions(vtt_text: str) -> List[TranscriptSegment]:
    segments: List[TranscriptSegment] = []
    blocks = re.split(r"\r?\n\r?\n", vtt_text.strip())
    for block in blocks:
        lines = [line.strip() for line in block.splitlines() if line.strip()]
        time_line_idx = next((i for i, l in enumerate(lines) if "-->" in l), -1)
        if time_line_idx == -1:
            continue
        time_line = lines[time_line_idx]
        left, right = [part.strip().split(" ")[0] for part in time_line.split("-->", 1)]
        start = round(_parse_vtt_timestamp(left), 3)
        end = round(_parse_vtt_timestamp(right), 3)
        duration = round(max(0.2, end - start), 3)
        cue_text = " ".join(lines[time_line_idx + 1 :])
        cue_text = re.sub(r"<[^>]+>", "", cue_text)
        cleaned = clean_segment_text(cue_text)
        if cleaned and (not segments or segments[-1].text != cleaned):
            segments.append(TranscriptSegment(text=cleaned, start=start, duration=duration))
    return segments


def _extract_via_youtube_transcript_api(
    video_id: str,
    lang: Optional[str],
    client: Optional[YouTubeTranscriptApi] = None,
) -> Tuple[str, str, bool, List[LanguageOption], List[TranscriptSegment], str]:
    ytt_api = client or create_transcript_client()
    transcript_list = ytt_api.list(video_id)
    available_languages: List[LanguageOption] = [
        LanguageOption(
            language=t.language,
            language_code=t.language_code,
            is_generated=t.is_generated,
            is_translatable=t.is_translatable,
        )
        for t in transcript_list
    ]

    available_codes = [opt.language_code for opt in available_languages]
    languages_to_fetch = _pick_preferred_language_codes(lang, available_codes)
    fetched = ytt_api.fetch(video_id, languages=languages_to_fetch)

    raw_segments = fetched.to_raw_data()
    segments: List[TranscriptSegment] = []
    for item in raw_segments:
        cleaned_text = clean_segment_text(str(item.get("text", "")))
        if not cleaned_text:
            continue
        segments.append(
            TranscriptSegment(
                text=cleaned_text,
                start=round(float(item.get("start", 0.0)), 3),
                duration=round(float(item.get("duration", 0.0)), 3),
            )
        )

    return (
        fetched.language,
        fetched.language_code,
        bool(fetched.is_generated),
        available_languages,
        segments,
        "youtube-transcript-api",
    )


def _extract_via_yt_dlp(
    video_id: str,
    lang: Optional[str],
) -> Tuple[str, str, bool, List[LanguageOption], List[TranscriptSegment], str, Dict[str, str]]:
    http_proxy, https_proxy = _get_proxy_urls()
    proxy_url = https_proxy or http_proxy
    headers = {
        "User-Agent": random.choice(USER_AGENTS),
        "Accept-Language": "en-US,en;q=0.9",
    }

    ydl_opts: Dict[str, Any] = {
        "skip_download": True,
        "quiet": True,
        "no_warnings": True,
        "writesubtitles": True,
        "writeautomaticsub": True,
        "http_headers": headers,
        "socket_timeout": 15,
    }
    if proxy_url:
        ydl_opts["proxy"] = proxy_url

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(f"https://www.youtube.com/watch?v={video_id}", download=False)

    if not info:
        raise CouldNotRetrieveTranscript(video_id)

    manual_subs: Dict[str, List[Dict[str, Any]]] = info.get("subtitles") or {}
    auto_subs: Dict[str, List[Dict[str, Any]]] = info.get("automatic_captions") or {}

    available_languages: List[LanguageOption] = []
    track_lookup: Dict[str, Tuple[str, bool, List[Dict[str, Any]]]] = {}

    for code, tracks in manual_subs.items():
        if code == "live_chat" or not tracks:
            continue
        name = str(tracks[0].get("name") or code)
        available_languages.append(
            LanguageOption(
                language=name,
                language_code=code,
                is_generated=False,
                is_translatable=True,
            )
        )
        track_lookup[code] = (name, False, tracks)

    for code, tracks in auto_subs.items():
        if code == "live_chat" or not tracks or code in track_lookup:
            continue
        name = str(tracks[0].get("name") or code)
        available_languages.append(
            LanguageOption(
                language=name,
                language_code=code,
                is_generated=True,
                is_translatable=True,
            )
        )
        track_lookup[code] = (name, True, tracks)

    if not track_lookup:
        raise NoTranscriptFound(video_id, [lang] if lang else ["en"], {})

    preferred = _pick_preferred_language_codes(lang, list(track_lookup.keys()))
    selected_code = next((c for c in preferred if c in track_lookup), None)
    if selected_code is None and lang:
        # Case-insensitive or prefix fallback
        lower_lang = lang.strip().lower()
        selected_code = next(
            (c for c in track_lookup if c.lower() == lower_lang or c.lower().startswith(f"{lower_lang}-")),
            None,
        )
    if selected_code is None:
        if lang:
            raise NoTranscriptFound(video_id, [lang], {})
        selected_code = next(iter(track_lookup.keys()))

    lang_name, is_generated, tracks = track_lookup[selected_code]
    format_priority = {"json3": 0, "srv1": 1, "srv3": 2, "vtt": 3}
    sorted_tracks = sorted(tracks, key=lambda t: format_priority.get(str(t.get("ext", "")), 99))

    proxies = _get_requests_proxies()
    segments: List[TranscriptSegment] = []
    last_error: Optional[Exception] = None

    for track in sorted_tracks:
        sub_url = track.get("url")
        ext = str(track.get("ext", "")).lower()
        if not sub_url:
            continue
        try:
            resp = requests.get(sub_url, headers=headers, proxies=proxies, timeout=15)
            if resp.status_code == 429:
                raise RequestBlocked(video_id)
            resp.raise_for_status()
            if ext == "json3":
                segments = _parse_json3_payload(resp.json())
            elif ext in {"srv1", "srv2", "srv3", "ttml"}:
                segments = _parse_xml_captions(resp.text)
            elif ext == "vtt":
                segments = _parse_vtt_captions(resp.text)
            if segments:
                break
        except Exception as exc:
            last_error = exc
            continue

    if not segments:
        if last_error is not None:
            raise last_error
        raise CouldNotRetrieveTranscript(video_id)

    meta_hints = {
        "title": str(info.get("title") or "").strip(),
        "channel_name": str(info.get("channel") or info.get("uploader") or "").strip(),
        "thumbnail_url": str(info.get("thumbnail") or "").strip(),
    }

    return (
        lang_name,
        selected_code,
        is_generated,
        available_languages,
        segments,
        "yt-dlp",
        meta_hints,
    )


def _extract_caption_tracks_from_html(html_text: str) -> List[Dict[str, Any]]:
    match = re.search(r'"captionTracks"\s*:\s*(\[.*?\])\s*,\s*"', html_text, re.DOTALL)
    if not match:
        match = re.search(r'"captionTracks"\s*:\s*(\[.*?\])', html_text, re.DOTALL)
    if not match:
        return []
    return json.loads(match.group(1))


def _extract_via_innertube_watch(
    video_id: str,
    lang: Optional[str],
) -> Tuple[str, str, bool, List[LanguageOption], List[TranscriptSegment], str]:
    proxies = _get_requests_proxies()
    ua = random.choice(USER_AGENTS)
    headers = {
        "User-Agent": ua,
        "Accept-Language": "en-US,en;q=0.9",
    }
    cookies = {"CONSENT": "YES+cb.20210328-17-p0.en+FX+678"}

    caption_tracks: List[Dict[str, Any]] = []

    watch_resp = requests.get(
        f"https://www.youtube.com/watch?v={video_id}&hl=en",
        headers=headers,
        cookies=cookies,
        proxies=proxies,
        timeout=15,
    )
    if watch_resp.status_code == 429:
        raise RequestBlocked(video_id)
    if watch_resp.ok:
        try:
            caption_tracks = _extract_caption_tracks_from_html(watch_resp.text)
        except Exception:
            caption_tracks = []

    if not caption_tracks:
        # Try Innertube WEB/IOS player endpoint fallback
        for client_ctx in (
            {
                "clientName": "IOS",
                "clientVersion": "19.29.1",
                "deviceMake": "Apple",
                "deviceModel": "iPhone16,2",
                "hl": "en",
            },
            {
                "clientName": "WEB",
                "clientVersion": "2.20241126.01.00",
                "hl": "en",
            },
        ):
            try:
                it_resp = requests.post(
                    "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
                    json={"context": {"client": client_ctx}, "videoId": video_id},
                    headers={
                        "User-Agent": ua,
                        "Content-Type": "application/json",
                        "Origin": "https://www.youtube.com",
                    },
                    proxies=proxies,
                    timeout=15,
                )
                if it_resp.status_code == 429:
                    raise RequestBlocked(video_id)
                if it_resp.ok:
                    data = it_resp.json()
                    tracks = (
                        data.get("captions", {})
                        .get("playerCaptionsTracklistRenderer", {})
                        .get("captionTracks", [])
                    )
                    if tracks:
                        caption_tracks = tracks
                        break
            except RequestBlocked:
                raise
            except Exception:
                continue

    if not caption_tracks:
        raise RequestBlocked(video_id)

    available_languages: List[LanguageOption] = []
    track_by_code: Dict[str, Dict[str, Any]] = {}
    for track in caption_tracks:
        code = str(track.get("languageCode") or "").strip()
        if not code:
            continue
        name_obj = track.get("name") or {}
        if isinstance(name_obj, dict):
            name = str(
                name_obj.get("simpleText")
                or "".join(r.get("text", "") for r in name_obj.get("runs", []))
                or code
            )
        else:
            name = str(name_obj or code)
        is_gen = track.get("kind") == "asr"
        if code not in track_by_code:
            track_by_code[code] = {
                "name": name,
                "is_generated": is_gen,
                "baseUrl": track.get("baseUrl"),
            }
            available_languages.append(
                LanguageOption(
                    language=name,
                    language_code=code,
                    is_generated=is_gen,
                    is_translatable=bool(track.get("isTranslatable", True)),
                )
            )

    if not track_by_code:
        raise NoTranscriptFound(video_id, [lang] if lang else ["en"], {})

    preferred = _pick_preferred_language_codes(lang, list(track_by_code.keys()))
    selected_code = next((c for c in preferred if c in track_by_code), None)
    if selected_code is None and lang:
        lower_lang = lang.strip().lower()
        selected_code = next(
            (c for c in track_by_code if c.lower() == lower_lang or c.lower().startswith(f"{lower_lang}-")),
            None,
        )
    if selected_code is None:
        if lang:
            raise NoTranscriptFound(video_id, [lang], {})
        selected_code = next(iter(track_by_code.keys()))

    chosen = track_by_code[selected_code]
    base_url = str(chosen["baseUrl"] or "")
    if not base_url:
        raise CouldNotRetrieveTranscript(video_id)

    # Prefer json3 first, fall back to raw XML
    segments: List[TranscriptSegment] = []
    json3_url = f"{base_url}&fmt=json3" if "fmt=" not in base_url else base_url
    cap_resp = requests.get(json3_url, headers=headers, proxies=proxies, timeout=15)
    if cap_resp.status_code == 429:
        raise RequestBlocked(video_id)
    if cap_resp.ok and cap_resp.text.strip().startswith("{"):
        segments = _parse_json3_payload(cap_resp.json())

    if not segments:
        xml_resp = requests.get(base_url, headers=headers, proxies=proxies, timeout=15)
        if xml_resp.status_code == 429:
            raise RequestBlocked(video_id)
        xml_resp.raise_for_status()
        segments = _parse_xml_captions(xml_resp.text)

    if not segments:
        raise CouldNotRetrieveTranscript(video_id)

    return (
        chosen["name"],
        selected_code,
        bool(chosen["is_generated"]),
        available_languages,
        segments,
        "innertube-watch",
    )


def fetch_transcript_data(
    url_or_id: str,
    lang: Optional[str] = None,
    client: Optional[YouTubeTranscriptApi] = None,
) -> TranscriptResponse:
    """Fetch transcript and metadata via a 3-tier fallback pipeline with 1h TTL cache."""
    video_id = extract_video_id(url_or_id)

    cached = _get_cached_transcript(video_id, lang)
    if cached is not None:
        return cached

    lang_name = "Unknown"
    lang_code = lang or "en"
    is_generated = False
    available_languages: List[LanguageOption] = []
    segments: List[TranscriptSegment] = []
    source_engine = "youtube-transcript-api"
    meta_hints: Dict[str, str] = {}

    tier1_error: Optional[Exception] = None
    tier2_error: Optional[Exception] = None

    # Tier 1: youtube-transcript-api v1.x instance API
    try:
        (
            lang_name,
            lang_code,
            is_generated,
            available_languages,
            segments,
            source_engine,
        ) = _extract_via_youtube_transcript_api(video_id, lang, client=client)
    except (InvalidYouTubeUrlError, InvalidVideoId, TranscriptsDisabled, VideoUnavailable, VideoUnplayable):
        raise
    except Exception as exc:
        tier1_error = exc

    # Tier 2: yt-dlp Python API fallback
    if tier1_error is not None:
        try:
            (
                lang_name,
                lang_code,
                is_generated,
                available_languages,
                segments,
                source_engine,
                meta_hints,
            ) = _extract_via_yt_dlp(video_id, lang)
        except Exception as exc:
            tier2_error = exc

    # Tier 3: Direct watch-page / Innertube captionTracks fallback
    if tier1_error is not None and tier2_error is not None:
        try:
            (
                lang_name,
                lang_code,
                is_generated,
                available_languages,
                segments,
                source_engine,
            ) = _extract_via_innertube_watch(video_id, lang)
        except Exception as tier3_error:
            # Prefer propagating rate-limit/block or specific language errors cleanly
            for err in (tier1_error, tier2_error, tier3_error):
                if isinstance(err, (IpBlocked, RequestBlocked, PoTokenRequired)):
                    raise err
            for err in (tier1_error, tier2_error, tier3_error):
                if isinstance(err, (NoTranscriptFound, AgeRestricted)):
                    raise err
            raise tier3_error

    title, channel_name, thumbnail_url = fetch_video_metadata(video_id)
    if title.startswith("YouTube Video (") and meta_hints.get("title"):
        title = meta_hints["title"]
    if channel_name == "YouTube" and meta_hints.get("channel_name"):
        channel_name = meta_hints["channel_name"]
    if meta_hints.get("thumbnail_url") and "hqdefault.jpg" in thumbnail_url:
        thumbnail_url = meta_hints["thumbnail_url"]

    paragraph_text = merge_segments_to_paragraphs(segments)
    word_count = len(paragraph_text.split()) if paragraph_text else 0
    estimated_reading_time = round(word_count / 200.0, 1) if word_count > 0 else 0.0
    if word_count > 0 and estimated_reading_time < 0.5:
        estimated_reading_time = 0.5

    duration_seconds = 0.0
    if segments:
        duration_seconds = round(
            max(seg.start + max(0.0, seg.duration) for seg in segments), 2
        )

    speaking_pace_wpm = compute_speaking_pace_wpm(word_count, duration_seconds)
    top_keywords = extract_top_keywords(paragraph_text, limit=10)
    key_takeaways = extract_key_takeaways(segments, top_keywords, limit=5)

    response = TranscriptResponse(
        video_id=video_id,
        title=title,
        channel_name=channel_name,
        thumbnail_url=thumbnail_url,
        language=lang_name,
        language_code=lang_code,
        is_generated=is_generated,
        source_engine=source_engine,
        cached=False,
        available_languages=available_languages,
        segments=segments,
        paragraph_text=paragraph_text,
        word_count=word_count,
        estimated_reading_time_minutes=estimated_reading_time,
        duration_seconds=duration_seconds,
        speaking_pace_wpm=speaking_pace_wpm,
        top_keywords=top_keywords,
        key_takeaways=key_takeaways,
    )

    _set_cached_transcript(video_id, lang, response)
    return response


def format_timestamp_srt(seconds: float) -> str:
    """Format seconds into SRT timestamp HH:MM:SS,mmm."""
    total_ms = max(0, int(round(seconds * 1000)))
    hours, remainder = divmod(total_ms, 3_600_000)
    minutes, remainder = divmod(remainder, 60_000)
    secs, millis = divmod(remainder, 1_000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{millis:03d}"


def format_timestamp_human(seconds: float) -> str:
    """Format seconds into MM:SS or HH:MM:SS."""
    total_secs = max(0, int(seconds))
    hours, remainder = divmod(total_secs, 3600)
    minutes, secs = divmod(remainder, 60)
    if hours > 0:
        return f"{hours:02d}:{minutes:02d}:{secs:02d}"
    return f"{minutes:02d}:{secs:02d}"


def build_export_payload(data: TranscriptResponse, fmt: str) -> Tuple[str, str, str]:
    """Generate downloadable file content, media type, and filename for txt, srt, md, or json."""
    normalized_fmt = fmt.strip().lower().lstrip(".")
    base_name = f"tubescript-{data.video_id}"

    if normalized_fmt == "txt":
        return data.paragraph_text, "text/plain; charset=utf-8", f"{base_name}.txt"

    if normalized_fmt == "srt":
        lines: List[str] = []
        for idx, seg in enumerate(data.segments, start=1):
            start_ts = format_timestamp_srt(seg.start)
            end_seconds = seg.start + max(0.5, seg.duration)
            end_ts = format_timestamp_srt(end_seconds)
            lines.append(f"{idx}\n{start_ts} --> {end_ts}\n{seg.text}\n")
        return (
            "\n".join(lines).strip() + "\n",
            "application/x-subrip; charset=utf-8",
            f"{base_name}.srt",
        )

    if normalized_fmt == "md":
        header = [
            f"# {data.title}",
            "",
            f"- **Channel:** {data.channel_name}",
            f"- **YouTube URL:** https://www.youtube.com/watch?v={data.video_id}",
            f"- **Language:** {data.language} (`{data.language_code}`)",
            f"- **Word Count:** {data.word_count:,}",
            f"- **Speaking Pace:** {data.speaking_pace_wpm} WPM",
            f"- **Estimated Reading Time:** {data.estimated_reading_time_minutes} min",
            f"- **Duration:** {format_timestamp_human(data.duration_seconds)}",
            f"- **Top Keywords:** {', '.join(data.top_keywords) if data.top_keywords else 'N/A'}",
            "",
        ]
        takeaway_section: List[str] = []
        if data.key_takeaways:
            takeaway_section = [
                "## Key Takeaways",
                "",
                *[
                    f"- **[{format_timestamp_human(tk.start)}]** {tk.text}"
                    for tk in data.key_takeaways
                ],
                "",
            ]
        timestamped_lines = [
            "## Timestamped Transcript",
            "",
            *[f"- **[{format_timestamp_human(seg.start)}]** {seg.text}" for seg in data.segments],
        ]
        body = (
            header
            + takeaway_section
            + timestamped_lines
            + ["", "## Clean Paragraph View", "", data.paragraph_text, ""]
        )
        return "\n".join(body), "text/markdown; charset=utf-8", f"{base_name}.md"

    if normalized_fmt == "json":
        payload = data.model_dump()
        return (
            json.dumps(payload, indent=2, ensure_ascii=False),
            "application/json; charset=utf-8",
            f"{base_name}.json",
        )

    raise ValueError(f"Unsupported export format: {fmt}")
