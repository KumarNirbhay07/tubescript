import base64
import hashlib
import html
import json
import os
import random
import re
import tempfile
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
    NotTranslatable,
    PoTokenRequired,
    RequestBlocked,
    TranscriptsDisabled,
    TranslationLanguageNotAvailable,
    VideoUnavailable,
    VideoUnplayable,
)
from youtube_transcript_api.proxies import GenericProxyConfig, ProxyConfig, WebshareProxyConfig

from models import (
    LanguageOption,
    TranscriptResponse,
    TranscriptSegment,
    TranslationLanguageOption,
)
from services.nlp_engine import (
    SENTENCE_END_CHARS,
    build_chapters,
    compute_analytics_timeline,
    compute_speaking_pace_wpm,
    extract_key_takeaways,
    extract_top_keywords,
    parse_chapters_from_description,
)
from services.study_radar import analyze_study_radar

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

DEFAULT_TRANSLATION_LANGUAGES: List[TranslationLanguageOption] = [
    TranslationLanguageOption(language="English", language_code="en"),
    TranslationLanguageOption(language="Hindi", language_code="hi"),
    TranslationLanguageOption(language="Spanish", language_code="es"),
    TranslationLanguageOption(language="French", language_code="fr"),
    TranslationLanguageOption(language="German", language_code="de"),
    TranslationLanguageOption(language="Japanese", language_code="ja"),
    TranslationLanguageOption(language="Portuguese", language_code="pt"),
    TranslationLanguageOption(language="Arabic", language_code="ar"),
    TranslationLanguageOption(language="Chinese (Simplified)", language_code="zh-Hans"),
    TranslationLanguageOption(language="Korean", language_code="ko"),
    TranslationLanguageOption(language="Russian", language_code="ru"),
    TranslationLanguageOption(language="Italian", language_code="it"),
]

CACHE_TTL_SECONDS = 3600
_cache_lock = threading.Lock()
_transcript_cache: Dict[Tuple[str, str, str], Tuple[float, TranscriptResponse]] = {}


class InvalidYouTubeUrlError(ValueError):
    """Raised when the provided string is not a valid YouTube URL or 11-character video ID."""


def clear_transcript_cache() -> None:
    """Clear the in-memory TTL transcript cache."""
    with _cache_lock:
        _transcript_cache.clear()


def get_transcript_cache_stats() -> Dict[str, int]:
    """Prune expired cache entries and return active cache statistics."""
    now = time.monotonic()
    with _cache_lock:
        expired_keys = [k for k, (exp, _) in _transcript_cache.items() if now >= exp]
        for key in expired_keys:
            _transcript_cache.pop(key, None)
        return {
            "cached_entries": len(_transcript_cache),
            "ttl_seconds": CACHE_TTL_SECONDS,
        }


def _normalize_cache_parts(
    lang: Optional[str], translate_to: Optional[str]
) -> Tuple[str, str]:
    norm_lang = (lang or "").strip().lower() or "__auto__"
    norm_trans = (translate_to or "").strip().lower() or "__none__"
    return norm_lang, norm_trans


def _get_cached_transcript(
    video_id: str, lang: Optional[str], translate_to: Optional[str] = None
) -> Optional[TranscriptResponse]:
    norm_lang, norm_trans = _normalize_cache_parts(lang, translate_to)
    key = (video_id, norm_lang, norm_trans)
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
    video_id: str,
    lang: Optional[str],
    translate_to: Optional[str],
    response: TranscriptResponse,
) -> None:
    expires_at = time.monotonic() + CACHE_TTL_SECONDS
    norm_lang, norm_trans = _normalize_cache_parts(lang, translate_to)
    requested_key = (video_id, norm_lang, norm_trans)
    resolved_key = (video_id, response.language_code.lower(), norm_trans)
    with _cache_lock:
        _transcript_cache[requested_key] = (expires_at, response)
        _transcript_cache[resolved_key] = (expires_at, response)


MAX_URL_INPUT_LENGTH = 2048


def parse_safe_youtube_url(
    raw_input: str,
    error_cls: type[ValueError] = InvalidYouTubeUrlError,
    unsupported_message: str = (
        "Unsupported URL. Enter a valid youtube.com, youtu.be, shorts, embed URL, or 11-character video ID."
    ),
):
    """Validate URL length, scheme, credentials, port, and YouTube host allowlist (SSRF guard)."""
    value = (raw_input or "").strip()
    if len(value) > MAX_URL_INPUT_LENGTH:
        raise error_cls(f"Input URL exceeds maximum length of {MAX_URL_INPUT_LENGTH} characters.")
    if any(ord(ch) < 32 for ch in value):
        raise error_cls("URL contains invalid control characters.")

    candidate = value
    if not re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", candidate):
        candidate = f"https://{candidate}"

    parsed = urlparse(candidate)
    if parsed.scheme.lower() not in {"http", "https"}:
        raise error_cls(unsupported_message)
    if parsed.username or parsed.password:
        raise error_cls("URL must not contain embedded credentials.")
    try:
        port = parsed.port
    except ValueError as exc:
        raise error_cls(unsupported_message) from exc
    if port not in (None, 80, 443):
        raise error_cls(unsupported_message)

    host = (parsed.hostname or "").lower()
    if host not in YOUTUBE_HOSTS and host not in SHORT_HOSTS:
        raise error_cls(unsupported_message)
    return parsed, host


def extract_video_id(raw_input: str) -> str:
    """Parse a YouTube URL (watch, youtu.be, shorts, embed, live) or raw 11-char ID."""
    value = (raw_input or "").strip()
    if not value:
        raise InvalidYouTubeUrlError("Please provide a YouTube URL or 11-character video ID.")

    if VIDEO_ID_PATTERN.fullmatch(value):
        return value

    parsed, host = parse_safe_youtube_url(value, error_cls=InvalidYouTubeUrlError)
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

    if not video_id or not VIDEO_ID_PATTERN.fullmatch(video_id):
        raise InvalidYouTubeUrlError(
            "Could not extract a valid 11-character YouTube video ID from the provided URL."
        )

    return video_id


MAX_PROXY_ROTATION_ATTEMPTS = 4
_proxy_lock = threading.Lock()
_proxy_rr_index = 0
_cookies_lock = threading.Lock()
_cached_cookie_hash: Optional[str] = None
_cached_cookie_path: Optional[str] = None


def _parse_proxy_list() -> List[str]:
    """Parse single or comma-separated proxy URLs from environment variables."""
    raw_unified = os.getenv("YOUTUBE_PROXY_URL") or os.getenv("PROXY_URL") or ""
    candidates: List[str] = []
    for item in raw_unified.split(","):
        cleaned = item.strip()
        if cleaned and cleaned not in candidates:
            candidates.append(cleaned)

    if not candidates:
        fallback = (
            os.getenv("YOUTUBE_HTTPS_PROXY")
            or os.getenv("YOUTUBE_HTTP_PROXY")
            or os.getenv("HTTPS_PROXY")
            or os.getenv("HTTP_PROXY")
            or ""
        ).strip()
        if fallback:
            candidates.append(fallback)
    return candidates


def _get_candidate_proxies(max_attempts: int = MAX_PROXY_ROTATION_ATTEMPTS) -> List[str]:
    """Return up to `max_attempts` rotated proxy URLs using round-robin starting offset."""
    proxies = _parse_proxy_list()
    if not proxies:
        return []
    global _proxy_rr_index
    with _proxy_lock:
        start = _proxy_rr_index % len(proxies)
        _proxy_rr_index = (_proxy_rr_index + 1) % len(proxies)
    rotated = proxies[start:] + proxies[:start]
    return rotated[: max(1, min(max_attempts, len(rotated)))]


def _get_proxy_urls(proxy_override: Optional[str] = None) -> Tuple[Optional[str], Optional[str]]:
    if proxy_override:
        cleaned = proxy_override.strip()
        return (cleaned, cleaned) if cleaned else (None, None)

    proxy_list = _parse_proxy_list()
    unified_proxy = proxy_list[0] if proxy_list else None
    http_proxy = (os.getenv("YOUTUBE_HTTP_PROXY") or os.getenv("HTTP_PROXY") or "").strip() or unified_proxy
    https_proxy = (os.getenv("YOUTUBE_HTTPS_PROXY") or os.getenv("HTTPS_PROXY") or "").strip() or unified_proxy
    return http_proxy, https_proxy


def _get_requests_proxies(proxy_override: Optional[str] = None) -> Optional[Dict[str, str]]:
    http_proxy, https_proxy = _get_proxy_urls(proxy_override=proxy_override)
    if not http_proxy and not https_proxy:
        return None
    proxies: Dict[str, str] = {}
    if http_proxy or https_proxy:
        proxies["http"] = http_proxy or https_proxy or ""
        proxies["https"] = https_proxy or http_proxy or ""
    return proxies


def resolve_ytdlp_cookiefile() -> Optional[str]:
    """Write optional YOUTUBE_COOKIES_TXT or YOUTUBE_COOKIES_B64 to a temp Netscape cookies file."""
    global _cached_cookie_hash, _cached_cookie_path

    raw_txt = (os.getenv("YOUTUBE_COOKIES_TXT") or "").strip()
    raw_b64 = (os.getenv("YOUTUBE_COOKIES_B64") or "").strip()

    cookie_content = ""
    if raw_txt:
        cookie_content = (
            raw_txt.replace("\\n", "\n") if "\n" not in raw_txt and "\\n" in raw_txt else raw_txt
        )
    elif raw_b64:
        try:
            cookie_content = base64.b64decode(raw_b64, validate=False).decode("utf-8", errors="ignore")
        except Exception:
            cookie_content = ""

    if not cookie_content.strip():
        return None

    digest = hashlib.sha256(cookie_content.encode("utf-8")).hexdigest()[:16]
    with _cookies_lock:
        if (
            _cached_cookie_hash == digest
            and _cached_cookie_path
            and os.path.exists(_cached_cookie_path)
        ):
            return _cached_cookie_path

        cookie_path = os.path.join(tempfile.gettempdir(), f"tubescript_cookies_{digest}.txt")
        with open(cookie_path, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(cookie_content)
        _cached_cookie_hash = digest
        _cached_cookie_path = cookie_path
        return cookie_path


def _is_bot_or_rate_limit_error(exc: Optional[Exception]) -> bool:
    if exc is None:
        return False
    if isinstance(exc, (IpBlocked, RequestBlocked, PoTokenRequired)):
        return True
    msg = str(exc).lower()
    bot_markers = (
        "429",
        "too many requests",
        "sign in to confirm",
        "not a bot",
        "ipblocked",
        "requestblocked",
        "captcha",
        "bot detection",
    )
    return any(marker in msg for marker in bot_markers)


def build_proxy_config(proxy_override: Optional[str] = None) -> Optional[ProxyConfig]:
    """Build WebshareProxyConfig or GenericProxyConfig from environment variables or override URL."""
    if not proxy_override:
        ws_user = os.getenv("WEBSHARE_PROXY_USERNAME")
        ws_pass = os.getenv("WEBSHARE_PROXY_PASSWORD")
        if ws_user and ws_pass:
            return WebshareProxyConfig(proxy_username=ws_user, proxy_password=ws_pass)

    http_proxy, https_proxy = _get_proxy_urls(proxy_override=proxy_override)
    if not http_proxy and not https_proxy:
        return None

    return GenericProxyConfig(
        http_url=http_proxy or https_proxy,
        https_url=https_proxy or http_proxy,
    )


def create_transcript_client(proxy_override: Optional[str] = None) -> YouTubeTranscriptApi:
    """Create a v1.x YouTubeTranscriptApi instance with optional proxy configuration."""
    proxy_config = build_proxy_config(proxy_override=proxy_override)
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
            if gap >= 2.0 and last_char in SENTENCE_END_CHARS:
                should_break = True
            elif current_length >= 420 and last_char in SENTENCE_END_CHARS:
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


def align_translated_segments(
    original: List[TranscriptSegment],
    translated_raw: List[TranscriptSegment],
) -> List[TranscriptSegment]:
    """Align translated segments 1-to-1 with original segment indices and start timestamps."""
    if not original:
        return []
    if not translated_raw:
        return []

    # Fast path: identical count and closely matching timestamps
    if len(original) == len(translated_raw):
        max_drift = max(abs(a.start - b.start) for a, b in zip(original, translated_raw))
        if max_drift <= 2.0:
            return [
                TranscriptSegment(
                    text=t.text,
                    start=orig.start,
                    duration=orig.duration,
                )
                for orig, t in zip(original, translated_raw)
            ]

    aligned: List[TranscriptSegment] = []
    n_orig = len(original)
    for idx, orig in enumerate(original):
        window_start = orig.start - 0.35
        if idx + 1 < n_orig:
            window_end = max(orig.start + orig.duration, original[idx + 1].start) - 0.05
        else:
            window_end = orig.start + max(1.0, orig.duration) + 1.0

        matched = [
            t.text
            for t in translated_raw
            if window_start <= t.start <= window_end
        ]
        if not matched:
            nearest = min(translated_raw, key=lambda t: abs(t.start - orig.start))
            if abs(nearest.start - orig.start) <= 3.5:
                matched = [nearest.text]

        aligned.append(
            TranscriptSegment(
                text=re.sub(r"\s+", " ", " ".join(matched)).strip(),
                start=orig.start,
                duration=orig.duration,
            )
        )
    return aligned


def fetch_video_metadata(
    video_id: str, proxy_override: Optional[str] = None
) -> Tuple[str, str, str]:
    """Fetch video title, channel name, and thumbnail URL via YouTube oEmbed."""
    default_title = f"YouTube Video ({video_id})"
    default_channel = "YouTube"
    default_thumb = f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"

    oembed_url = (
        f"https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={video_id}&format=json"
    )
    proxies = _get_requests_proxies(proxy_override=proxy_override)
    try:
        resp = requests.get(
            oembed_url,
            headers={"User-Agent": random.choice(USER_AGENTS)},
            proxies=proxies,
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


def _raw_data_to_segments(raw_segments: List[Dict[str, Any]]) -> List[TranscriptSegment]:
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
    return segments


def _extract_translation_languages_from_transcript(
    transcript_obj: Any, is_translatable: bool
) -> List[TranslationLanguageOption]:
    raw_tls = getattr(transcript_obj, "translation_languages", None) or []
    options: List[TranslationLanguageOption] = []
    for item in raw_tls:
        if isinstance(item, dict):
            lang_name = str(item.get("language") or "")
            lang_code = str(item.get("language_code") or "")
        else:
            lang_name = str(getattr(item, "language", "") or "")
            lang_code = str(getattr(item, "language_code", "") or "")
        if lang_name and lang_code:
            options.append(
                TranslationLanguageOption(language=lang_name, language_code=lang_code)
            )
    if options:
        return options
    return list(DEFAULT_TRANSLATION_LANGUAGES) if is_translatable else []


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


def _append_tlang_param(url: str, target_lang: str) -> str:
    if "tlang=" in url:
        return re.sub(r"([?&])tlang=[^&]+", rf"\1tlang={target_lang}", url)
    sep = "&" if "?" in url else "?"
    return f"{url}{sep}tlang={target_lang}"


def _extract_via_youtube_transcript_api(
    video_id: str,
    lang: Optional[str],
    translate_to: Optional[str] = None,
    client: Optional[YouTubeTranscriptApi] = None,
    proxy_override: Optional[str] = None,
) -> Tuple[
    str,
    str,
    bool,
    List[LanguageOption],
    List[TranscriptSegment],
    str,
    List[TranslationLanguageOption],
    Optional[str],
    Optional[str],
    List[TranscriptSegment],
    Optional[str],
]:
    ytt_api = client or create_transcript_client(proxy_override=proxy_override)
    transcript_list = ytt_api.list(video_id)
    transcript_objs = list(transcript_list)
    available_languages: List[LanguageOption] = [
        LanguageOption(
            language=t.language,
            language_code=t.language_code,
            is_generated=t.is_generated,
            is_translatable=t.is_translatable,
        )
        for t in transcript_objs
    ]

    available_codes = [opt.language_code for opt in available_languages]
    languages_to_fetch = _pick_preferred_language_codes(lang, available_codes)
    fetched = ytt_api.fetch(video_id, languages=languages_to_fetch)
    segments = _raw_data_to_segments(fetched.to_raw_data())

    # Locate selected transcript object for translation metadata & native translation
    selected_transcript_obj = next(
        (t for t in transcript_objs if t.language_code == fetched.language_code),
        transcript_objs[0] if transcript_objs else None,
    )
    if selected_transcript_obj is None and hasattr(transcript_list, "find_transcript"):
        try:
            selected_transcript_obj = transcript_list.find_transcript(languages_to_fetch)
        except Exception:
            selected_transcript_obj = None

    translation_languages = (
        _extract_translation_languages_from_transcript(
            selected_transcript_obj,
            bool(getattr(selected_transcript_obj, "is_translatable", False)),
        )
        if selected_transcript_obj is not None
        else []
    )

    translated_lang_name: Optional[str] = None
    translated_lang_code: Optional[str] = None
    translated_segments: List[TranscriptSegment] = []
    translation_error: Optional[str] = None

    target_code = (translate_to or "").strip()
    if target_code:
        if target_code.lower() == fetched.language_code.lower():
            translated_lang_name = fetched.language
            translated_lang_code = fetched.language_code
            translated_segments = list(segments)
        else:
            translated_raw_segments: List[TranscriptSegment] = []
            # 1. Try native transcript.translate(target_lang).fetch()
            if (
                selected_transcript_obj is not None
                and getattr(selected_transcript_obj, "is_translatable", False)
                and hasattr(selected_transcript_obj, "translate")
            ):
                try:
                    translated_fetched = selected_transcript_obj.translate(target_code).fetch()
                    translated_raw_segments = _raw_data_to_segments(
                        translated_fetched.to_raw_data()
                    )
                    translated_lang_name = getattr(translated_fetched, "language", target_code)
                    translated_lang_code = getattr(
                        translated_fetched, "language_code", target_code
                    )
                except (NotTranslatable, TranslationLanguageNotAvailable):
                    translation_error = (
                        f"Native translation to '{target_code}' is not available for this caption track."
                    )
                except Exception:
                    translation_error = (
                        f"Failed to translate captions to '{target_code}'."
                    )
            else:
                translation_error = "This caption track is not marked as translatable."

            # 2. Fallback: if a native track already exists in target_code, fetch & align it
            if not translated_raw_segments:
                native_match = next(
                    (
                        t
                        for t in transcript_objs
                        if t.language_code.lower() == target_code.lower()
                        or t.language_code.lower().startswith(f"{target_code.lower()}-")
                    ),
                    None,
                )
                if native_match is not None and hasattr(native_match, "fetch"):
                    try:
                        native_fetched = native_match.fetch()
                        translated_raw_segments = _raw_data_to_segments(
                            native_fetched.to_raw_data()
                        )
                        translated_lang_name = native_match.language
                        translated_lang_code = native_match.language_code
                        translation_error = None
                    except Exception:
                        pass

            if translated_raw_segments:
                translated_segments = align_translated_segments(
                    segments, translated_raw_segments
                )
                if not translated_lang_name:
                    matched_tl = next(
                        (
                            tl
                            for tl in translation_languages
                            if tl.language_code.lower() == target_code.lower()
                        ),
                        None,
                    )
                    translated_lang_name = matched_tl.language if matched_tl else target_code
                    translated_lang_code = target_code

    return (
        fetched.language,
        fetched.language_code,
        bool(fetched.is_generated),
        available_languages,
        segments,
        "youtube-transcript-api",
        translation_languages,
        translated_lang_name,
        translated_lang_code,
        translated_segments,
        translation_error,
    )


def _download_subtitle_tracks(
    tracks: List[Dict[str, Any]],
    headers: Dict[str, str],
    proxies: Optional[Dict[str, str]],
    video_id: str,
    target_lang: Optional[str] = None,
) -> List[TranscriptSegment]:
    format_priority = {"json3": 0, "srv1": 1, "srv3": 2, "vtt": 3}
    sorted_tracks = sorted(
        tracks, key=lambda t: format_priority.get(str(t.get("ext", "")), 99)
    )
    last_error: Optional[Exception] = None

    for track in sorted_tracks:
        sub_url = track.get("url")
        ext = str(track.get("ext", "")).lower()
        if not sub_url:
            continue
        if target_lang:
            sub_url = _append_tlang_param(str(sub_url), target_lang)
        try:
            resp = requests.get(sub_url, headers=headers, proxies=proxies, timeout=15)
            if resp.status_code == 429:
                raise RequestBlocked(video_id)
            resp.raise_for_status()
            parsed: List[TranscriptSegment] = []
            if ext == "json3":
                parsed = _parse_json3_payload(resp.json())
            elif ext in {"srv1", "srv2", "srv3", "ttml"}:
                parsed = _parse_xml_captions(resp.text)
            elif ext == "vtt":
                parsed = _parse_vtt_captions(resp.text)
            if parsed:
                return parsed
        except Exception as exc:
            last_error = exc
            continue

    if last_error is not None and not target_lang:
        raise last_error
    return []


def _extract_via_yt_dlp(
    video_id: str,
    lang: Optional[str],
    translate_to: Optional[str] = None,
    proxy_override: Optional[str] = None,
) -> Tuple[
    str,
    str,
    bool,
    List[LanguageOption],
    List[TranscriptSegment],
    str,
    Dict[str, Any],
    List[TranslationLanguageOption],
    Optional[str],
    Optional[str],
    List[TranscriptSegment],
    Optional[str],
]:
    http_proxy, https_proxy = _get_proxy_urls(proxy_override=proxy_override)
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
        "source_address": None,
    }
    if proxy_url:
        ydl_opts["proxy"] = proxy_url
    cookiefile = resolve_ytdlp_cookiefile()
    if cookiefile:
        ydl_opts["cookiefile"] = cookiefile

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
    proxies = _get_requests_proxies(proxy_override=proxy_override)
    segments = _download_subtitle_tracks(tracks, headers, proxies, video_id)

    if not segments:
        raise CouldNotRetrieveTranscript(video_id)

    translation_languages = list(DEFAULT_TRANSLATION_LANGUAGES)
    translated_lang_name: Optional[str] = None
    translated_lang_code: Optional[str] = None
    translated_segments: List[TranscriptSegment] = []
    translation_error: Optional[str] = None

    target_code = (translate_to or "").strip()
    if target_code:
        if target_code.lower() == selected_code.lower():
            translated_lang_name = lang_name
            translated_lang_code = selected_code
            translated_segments = list(segments)
        else:
            raw_translated = _download_subtitle_tracks(
                tracks, headers, proxies, video_id, target_lang=target_code
            )
            if raw_translated:
                translated_segments = align_translated_segments(segments, raw_translated)
                matched_tl = next(
                    (
                        tl
                        for tl in translation_languages
                        if tl.language_code.lower() == target_code.lower()
                    ),
                    None,
                )
                translated_lang_name = matched_tl.language if matched_tl else target_code
                translated_lang_code = target_code
            else:
                translation_error = (
                    f"Translation to '{target_code}' could not be retrieved for this video."
                )

    raw_chapters = info.get("chapters") or []
    if not raw_chapters and info.get("description"):
        raw_chapters = parse_chapters_from_description(
            str(info.get("description") or ""),
            float(info.get("duration") or 0.0),
        )

    meta_hints: Dict[str, Any] = {
        "title": str(info.get("title") or "").strip(),
        "channel_name": str(info.get("channel") or info.get("uploader") or "").strip(),
        "thumbnail_url": str(info.get("thumbnail") or "").strip(),
        "official_chapters": raw_chapters,
    }

    return (
        lang_name,
        selected_code,
        is_generated,
        available_languages,
        segments,
        "yt-dlp",
        meta_hints,
        translation_languages,
        translated_lang_name,
        translated_lang_code,
        translated_segments,
        translation_error,
    )


def _extract_caption_tracks_from_html(html_text: str) -> List[Dict[str, Any]]:
    match = re.search(r'"captionTracks"\s*:\s*(\[.*?\])\s*,\s*"', html_text, re.DOTALL)
    if not match:
        match = re.search(r'"captionTracks"\s*:\s*(\[.*?\])', html_text, re.DOTALL)
    if not match:
        return []
    return json.loads(match.group(1))


def _fetch_caption_url_segments(
    base_url: str,
    headers: Dict[str, str],
    proxies: Optional[Dict[str, str]],
    video_id: str,
) -> List[TranscriptSegment]:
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
    return segments


def _extract_via_innertube_watch(
    video_id: str,
    lang: Optional[str],
    translate_to: Optional[str] = None,
    proxy_override: Optional[str] = None,
) -> Tuple[
    str,
    str,
    bool,
    List[LanguageOption],
    List[TranscriptSegment],
    str,
    List[TranslationLanguageOption],
    Optional[str],
    Optional[str],
    List[TranscriptSegment],
    Optional[str],
]:
    proxies = _get_requests_proxies(proxy_override=proxy_override)
    ua = random.choice(USER_AGENTS)
    headers = {
        "User-Agent": ua,
        "Accept-Language": "en-US,en;q=0.9",
    }
    cookies = {"CONSENT": "YES+cb.20210328-17-p0.en+FX+678"}

    caption_tracks: List[Dict[str, Any]] = []
    raw_translation_langs: List[Dict[str, Any]] = []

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
                    renderer = data.get("captions", {}).get(
                        "playerCaptionsTracklistRenderer", {}
                    )
                    tracks = renderer.get("captionTracks", [])
                    if tracks:
                        caption_tracks = tracks
                        raw_translation_langs = renderer.get("translationLanguages", [])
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
                "is_translatable": bool(track.get("isTranslatable", True)),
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

    segments = _fetch_caption_url_segments(base_url, headers, proxies, video_id)
    if not segments:
        raise CouldNotRetrieveTranscript(video_id)

    translation_languages: List[TranslationLanguageOption] = []
    for item in raw_translation_langs:
        tl_code = str(item.get("languageCode") or "").strip()
        name_obj = item.get("languageName") or {}
        tl_name = (
            str(
                name_obj.get("simpleText")
                or "".join(r.get("text", "") for r in name_obj.get("runs", []))
                or tl_code
            )
            if isinstance(name_obj, dict)
            else str(name_obj or tl_code)
        )
        if tl_code:
            translation_languages.append(
                TranslationLanguageOption(language=tl_name, language_code=tl_code)
            )
    if not translation_languages and chosen["is_translatable"]:
        translation_languages = list(DEFAULT_TRANSLATION_LANGUAGES)

    translated_lang_name: Optional[str] = None
    translated_lang_code: Optional[str] = None
    translated_segments: List[TranscriptSegment] = []
    translation_error: Optional[str] = None

    target_code = (translate_to or "").strip()
    if target_code:
        if target_code.lower() == selected_code.lower():
            translated_lang_name = chosen["name"]
            translated_lang_code = selected_code
            translated_segments = list(segments)
        elif chosen["is_translatable"]:
            try:
                t_url = _append_tlang_param(base_url, target_code)
                raw_translated = _fetch_caption_url_segments(t_url, headers, proxies, video_id)
                if raw_translated:
                    translated_segments = align_translated_segments(segments, raw_translated)
                    matched_tl = next(
                        (
                            tl
                            for tl in translation_languages
                            if tl.language_code.lower() == target_code.lower()
                        ),
                        None,
                    )
                    translated_lang_name = matched_tl.language if matched_tl else target_code
                    translated_lang_code = target_code
                else:
                    translation_error = (
                        f"Translation to '{target_code}' returned empty captions."
                    )
            except Exception:
                translation_error = (
                    f"Translation to '{target_code}' is unavailable for this track."
                )
        else:
            translation_error = "This caption track is not translatable."

    return (
        chosen["name"],
        selected_code,
        bool(chosen["is_generated"]),
        available_languages,
        segments,
        "innertube-watch",
        translation_languages,
        translated_lang_name,
        translated_lang_code,
        translated_segments,
        translation_error,
    )


def _run_three_tier_attempt(
    video_id: str,
    lang: Optional[str],
    translate_to: Optional[str],
    client: Optional[YouTubeTranscriptApi],
    proxy_override: Optional[str],
) -> Tuple[
    str,
    str,
    bool,
    List[LanguageOption],
    List[TranscriptSegment],
    str,
    Dict[str, Any],
    List[TranslationLanguageOption],
    Optional[str],
    Optional[str],
    List[TranscriptSegment],
    Optional[str],
]:
    lang_name = "Unknown"
    lang_code = lang or "en"
    is_generated = False
    available_languages: List[LanguageOption] = []
    segments: List[TranscriptSegment] = []
    source_engine = "youtube-transcript-api"
    meta_hints: Dict[str, Any] = {}
    translation_languages: List[TranslationLanguageOption] = []
    translated_lang_name: Optional[str] = None
    translated_lang_code: Optional[str] = None
    translated_segments: List[TranscriptSegment] = []
    translation_error: Optional[str] = None

    tier1_error: Optional[Exception] = None
    tier2_error: Optional[Exception] = None

    # Tier 1: youtube-transcript-api v1.x instance API
    try:
        try:
            t1_out = _extract_via_youtube_transcript_api(
                video_id,
                lang,
                translate_to=translate_to,
                client=client,
                proxy_override=proxy_override,
            )
        except TypeError:
            t1_out = _extract_via_youtube_transcript_api(
                video_id, lang, translate_to=translate_to, client=client
            )
        (
            lang_name,
            lang_code,
            is_generated,
            available_languages,
            segments,
            source_engine,
            translation_languages,
            translated_lang_name,
            translated_lang_code,
            translated_segments,
            translation_error,
        ) = t1_out
    except (InvalidYouTubeUrlError, InvalidVideoId, TranscriptsDisabled, VideoUnavailable, VideoUnplayable):
        raise
    except Exception as exc:
        tier1_error = exc

    # Tier 2: yt-dlp Python API fallback
    if tier1_error is not None:
        try:
            try:
                ytdlp_out = _extract_via_yt_dlp(
                    video_id,
                    lang,
                    translate_to=translate_to,
                    proxy_override=proxy_override,
                )
            except TypeError:
                ytdlp_out = _extract_via_yt_dlp(video_id, lang, translate_to=translate_to)
            if len(ytdlp_out) == 7:
                (
                    lang_name,
                    lang_code,
                    is_generated,
                    available_languages,
                    segments,
                    source_engine,
                    meta_hints,
                ) = ytdlp_out
                translation_languages = list(DEFAULT_TRANSLATION_LANGUAGES)
            else:
                (
                    lang_name,
                    lang_code,
                    is_generated,
                    available_languages,
                    segments,
                    source_engine,
                    meta_hints,
                    translation_languages,
                    translated_lang_name,
                    translated_lang_code,
                    translated_segments,
                    translation_error,
                ) = ytdlp_out
        except Exception as exc:
            tier2_error = exc

    # Tier 3: Direct watch-page / Innertube captionTracks fallback
    if tier1_error is not None and tier2_error is not None:
        try:
            try:
                it_out = _extract_via_innertube_watch(
                    video_id,
                    lang,
                    translate_to=translate_to,
                    proxy_override=proxy_override,
                )
            except TypeError:
                it_out = _extract_via_innertube_watch(
                    video_id, lang, translate_to=translate_to
                )
            if len(it_out) == 6:
                (
                    lang_name,
                    lang_code,
                    is_generated,
                    available_languages,
                    segments,
                    source_engine,
                ) = it_out
                translation_languages = list(DEFAULT_TRANSLATION_LANGUAGES)
            else:
                (
                    lang_name,
                    lang_code,
                    is_generated,
                    available_languages,
                    segments,
                    source_engine,
                    translation_languages,
                    translated_lang_name,
                    translated_lang_code,
                    translated_segments,
                    translation_error,
                ) = it_out
        except Exception as tier3_error:
            for err in (tier1_error, tier2_error, tier3_error):
                if isinstance(err, (IpBlocked, RequestBlocked, PoTokenRequired)):
                    raise err
            for err in (tier1_error, tier2_error, tier3_error):
                if _is_bot_or_rate_limit_error(err):
                    raise RequestBlocked(video_id) from err
            for err in (tier1_error, tier2_error, tier3_error):
                if isinstance(err, (NoTranscriptFound, AgeRestricted)):
                    raise err
            raise tier3_error

    return (
        lang_name,
        lang_code,
        is_generated,
        available_languages,
        segments,
        source_engine,
        meta_hints,
        translation_languages,
        translated_lang_name,
        translated_lang_code,
        translated_segments,
        translation_error,
    )


def fetch_transcript_data(
    url_or_id: str,
    lang: Optional[str] = None,
    translate_to: Optional[str] = None,
    client: Optional[YouTubeTranscriptApi] = None,
) -> TranscriptResponse:
    """Fetch transcript, optional translation, and NLP insights via 3-tier fallback + multi-proxy rotation + 1h TTL cache."""
    video_id = extract_video_id(url_or_id)

    cached = _get_cached_transcript(video_id, lang, translate_to)
    if cached is not None:
        return cached

    candidate_proxies = (
        [None]
        if client is not None
        else (_get_candidate_proxies(MAX_PROXY_ROTATION_ATTEMPTS) or [None])
    )

    chosen_proxy: Optional[str] = None
    last_bot_error: Optional[Exception] = None

    for proxy_url in candidate_proxies:
        try:
            (
                lang_name,
                lang_code,
                is_generated,
                available_languages,
                segments,
                source_engine,
                meta_hints,
                translation_languages,
                translated_lang_name,
                translated_lang_code,
                translated_segments,
                translation_error,
            ) = _run_three_tier_attempt(
                video_id=video_id,
                lang=lang,
                translate_to=translate_to,
                client=client,
                proxy_override=proxy_url,
            )
            chosen_proxy = proxy_url
            last_bot_error = None
            break
        except (InvalidYouTubeUrlError, InvalidVideoId, TranscriptsDisabled, VideoUnavailable, VideoUnplayable):
            raise
        except Exception as exc:
            if _is_bot_or_rate_limit_error(exc):
                last_bot_error = exc
                continue
            raise

    if last_bot_error is not None:
        if isinstance(last_bot_error, (IpBlocked, RequestBlocked, PoTokenRequired)):
            raise last_bot_error
        raise RequestBlocked(video_id) from last_bot_error

    title, channel_name, thumbnail_url = fetch_video_metadata(
        video_id, proxy_override=chosen_proxy
    )
    if title.startswith("YouTube Video (") and meta_hints.get("title"):
        title = str(meta_hints["title"])
    if channel_name == "YouTube" and meta_hints.get("channel_name"):
        channel_name = str(meta_hints["channel_name"])
    if meta_hints.get("thumbnail_url") and "hqdefault.jpg" in thumbnail_url:
        thumbnail_url = str(meta_hints["thumbnail_url"])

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
    key_takeaways = extract_key_takeaways(
        segments,
        top_keywords,
        limit=5,
        duration_seconds=duration_seconds,
    )

    official_chapters = meta_hints.get("official_chapters")
    auto_chapters, chapter_source = build_chapters(
        segments,
        duration_seconds=duration_seconds,
        official_chapters=official_chapters if isinstance(official_chapters, list) else None,
    )
    study_radar = analyze_study_radar(segments)
    analytics_timeline, vocabulary_richness = compute_analytics_timeline(
        segments,
        top_keywords=top_keywords,
        duration_seconds=duration_seconds,
    )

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
        translation_languages=translation_languages,
        translated_language=translated_lang_name,
        translated_language_code=translated_lang_code,
        translated_segments=translated_segments,
        translation_error=translation_error,
        segments=segments,
        paragraph_text=paragraph_text,
        word_count=word_count,
        estimated_reading_time_minutes=estimated_reading_time,
        duration_seconds=duration_seconds,
        speaking_pace_wpm=speaking_pace_wpm,
        top_keywords=top_keywords,
        key_takeaways=key_takeaways,
        auto_chapters=auto_chapters,
        chapter_source="official" if chapter_source == "official" else "auto",
        study_radar=study_radar,
        analytics_timeline=analytics_timeline,
        vocabulary_richness=vocabulary_richness,
    )

    _set_cached_transcript(video_id, lang, translate_to, response)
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


def build_export_payload(
    data: TranscriptResponse,
    fmt: str,
    export_mode: str = "original",
) -> Tuple[str, str, str]:
    """Generate downloadable content for txt, srt, md, or json in original, translated, or bilingual mode."""
    normalized_fmt = fmt.strip().lower().lstrip(".")
    mode = (export_mode or "original").strip().lower()
    if mode not in {"original", "translated", "bilingual"}:
        mode = "original"
    has_translation = bool(data.translated_segments)
    if mode in {"translated", "bilingual"} and not has_translation:
        mode = "original"

    suffix = "" if mode == "original" else f"-{mode}"
    base_name = f"tubescript-{data.video_id}{suffix}"

    if normalized_fmt == "txt":
        if mode == "translated":
            content = merge_segments_to_paragraphs(data.translated_segments)
        elif mode == "bilingual":
            blocks = [
                f"[{format_timestamp_human(orig.start)}]\n"
                f"{data.language_code}: {orig.text}\n"
                f"{data.translated_language_code or 'tr'}: {trans.text}"
                for orig, trans in zip(data.segments, data.translated_segments)
            ]
            content = "\n\n".join(blocks)
        else:
            content = data.paragraph_text
        return content, "text/plain; charset=utf-8", f"{base_name}.txt"

    if normalized_fmt == "srt":
        lines: List[str] = []
        if mode == "translated":
            iter_pairs = [
                (idx, seg.start, seg.duration, seg.text)
                for idx, seg in enumerate(data.translated_segments, start=1)
            ]
        elif mode == "bilingual":
            iter_pairs = [
                (idx, orig.start, orig.duration, f"{orig.text}\n{trans.text}")
                for idx, (orig, trans) in enumerate(
                    zip(data.segments, data.translated_segments), start=1
                )
            ]
        else:
            iter_pairs = [
                (idx, seg.start, seg.duration, seg.text)
                for idx, seg in enumerate(data.segments, start=1)
            ]

        for idx, start, duration, text in iter_pairs:
            start_ts = format_timestamp_srt(start)
            end_ts = format_timestamp_srt(start + max(0.5, duration))
            lines.append(f"{idx}\n{start_ts} --> {end_ts}\n{text}\n")
        return (
            "\n".join(lines).strip() + "\n",
            "application/x-subrip; charset=utf-8",
            f"{base_name}.srt",
        )

    if normalized_fmt == "notion_md":
        safe_title = data.title.replace('"', '\\"')
        safe_channel = data.channel_name.replace('"', '\\"')
        yaml_tags = ", ".join(f'"{kw}"' for kw in data.top_keywords[:8])
        notion_lines = [
            "---",
            f'title: "{safe_title}"',
            f'channel: "{safe_channel}"',
            f'video_id: "{data.video_id}"',
            f'url: "https://www.youtube.com/watch?v={data.video_id}"',
            f'language: "{data.language_code}"',
            f'duration: "{format_timestamp_human(data.duration_seconds)}"',
            f"word_count: {data.word_count}",
            f"speaking_pace_wpm: {data.speaking_pace_wpm}",
            f"tags: [{yaml_tags}]",
            "---",
            "",
            f"# {data.title}",
            "",
            f"https://www.youtube.com/watch?v={data.video_id}",
            "",
            "> **Study Metadata** — "
            f"{data.channel_name} · {format_timestamp_human(data.duration_seconds)} · "
            f"{data.word_count:,} words · {data.speaking_pace_wpm} WPM",
            "",
        ]
        if data.key_takeaways:
            notion_lines.extend(
                [
                    "## Key Takeaways",
                    "",
                    *[
                        f"- **[{format_timestamp_human(tk.start)}](https://www.youtube.com/watch?v={data.video_id}&t={int(tk.start)}s)** {tk.text}"
                        for tk in data.key_takeaways
                    ],
                    "",
                ]
            )
        if data.auto_chapters:
            notion_lines.extend(
                [
                    f"## Chapters ({data.chapter_source})",
                    "",
                    *[
                        f"- **[{format_timestamp_human(ch.start_time)} - {format_timestamp_human(ch.end_time)}] {ch.title}** — {ch.summary_snippet}"
                        for ch in data.auto_chapters
                    ],
                    "",
                ]
            )
        notion_lines.extend(
            [
                "## Full Transcript",
                "",
                data.paragraph_text,
                "",
                "## Timestamped Segments",
                "",
                *[
                    f"- **[{format_timestamp_human(seg.start)}]** {seg.text}"
                    for seg in data.segments
                ],
                "",
            ]
        )
        return (
            "\n".join(notion_lines),
            "text/markdown; charset=utf-8",
            f"tubescript-{data.video_id}-notion.md",
        )

    if normalized_fmt == "md":
        lang_label = f"{data.language} (`{data.language_code}`)"
        if mode != "original" and data.translated_language_code:
            lang_label += f" -> {data.translated_language or data.translated_language_code} (`{data.translated_language_code}`)"

        header = [
            f"# {data.title}",
            "",
            f"- **Channel:** {data.channel_name}",
            f"- **YouTube URL:** https://www.youtube.com/watch?v={data.video_id}",
            f"- **Language:** {lang_label}",
            f"- **Export Mode:** {mode.capitalize()}",
            f"- **Word Count:** {data.word_count:,}",
            f"- **Speaking Pace:** {data.speaking_pace_wpm} WPM",
            f"- **Estimated Reading Time:** {data.estimated_reading_time_minutes} min",
            f"- **Duration:** {format_timestamp_human(data.duration_seconds)}",
            f"- **Top Keywords:** {', '.join(data.top_keywords) if data.top_keywords else 'N/A'}",
            "",
        ]
        chapters_section: List[str] = []
        if data.auto_chapters:
            chapters_section = [
                f"## Chapters ({data.chapter_source})",
                "",
                *[
                    f"- **[{format_timestamp_human(ch.start_time)} - {format_timestamp_human(ch.end_time)}] {ch.title}:** {ch.summary_snippet}"
                    for ch in data.auto_chapters
                ],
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

        if mode == "bilingual":
            transcript_section = [
                "## Bilingual Side-by-Side Transcript",
                "",
                f"| Time | {data.language} (`{data.language_code}`) | {data.translated_language or 'Translation'} (`{data.translated_language_code or 'tr'}`) |",
                "| --- | --- | --- |",
                *[
                    f"| `{format_timestamp_human(orig.start)}` | {orig.text.replace('|', '/')} | {trans.text.replace('|', '/')} |"
                    for orig, trans in zip(data.segments, data.translated_segments)
                ],
                "",
            ]
        elif mode == "translated":
            translated_para = merge_segments_to_paragraphs(data.translated_segments)
            transcript_section = [
                f"## Translated Transcript ({data.translated_language or data.translated_language_code})",
                "",
                *[
                    f"- **[{format_timestamp_human(seg.start)}]** {seg.text}"
                    for seg in data.translated_segments
                ],
                "",
                "## Clean Paragraph View",
                "",
                translated_para,
                "",
            ]
        else:
            transcript_section = [
                "## Timestamped Transcript",
                "",
                *[
                    f"- **[{format_timestamp_human(seg.start)}]** {seg.text}"
                    for seg in data.segments
                ],
                "",
                "## Clean Paragraph View",
                "",
                data.paragraph_text,
                "",
            ]

        body = header + chapters_section + takeaway_section + transcript_section
        return "\n".join(body), "text/markdown; charset=utf-8", f"{base_name}.md"

    if normalized_fmt == "json":
        payload = data.model_dump()
        return (
            json.dumps(payload, indent=2, ensure_ascii=False),
            "application/json; charset=utf-8",
            f"{base_name}.json",
        )

    raise ValueError(f"Unsupported export format: {fmt}")
