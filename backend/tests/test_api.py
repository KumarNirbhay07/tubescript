import csv
import io
import json
import time
import zipfile
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from youtube_transcript_api._errors import (
    IpBlocked,
    NoTranscriptFound,
    NotTranslatable,
    RequestBlocked,
    TranscriptsDisabled,
    VideoUnavailable,
)
from youtube_transcript_api.proxies import GenericProxyConfig, WebshareProxyConfig

from main import app
from models import LanguageOption, TranscriptSegment
from services import (
    build_proxy_config,
    clear_transcript_cache,
    extract_video_id,
)
from services.nlp_engine import (
    build_chapters,
    compute_analytics_timeline,
    extract_key_takeaways,
    extract_top_keywords,
    parse_chapters_from_description,
)
from services.playlist_service import (
    clear_batch_jobs,
    extract_playlist_id,
)

client = TestClient(app)


@pytest.fixture(autouse=True)
def reset_cache_and_oembed():
    clear_transcript_cache()
    clear_batch_jobs()
    with patch(
        "services.fetch_video_metadata",
        return_value=(
            "Neural Networks Explained",
            "3Blue1Brown",
            "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        ),
    ):
        yield
    clear_transcript_cache()
    clear_batch_jobs()


class TestExtractVideoId:
    @pytest.mark.parametrize(
        "raw_input,expected",
        [
            ("dQw4w9WgXcQ", "dQw4w9WgXcQ"),
            ("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"),
            ("https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s&list=PL123", "dQw4w9WgXcQ"),
            ("https://m.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"),
            ("https://youtu.be/dQw4w9WgXcQ?si=abc123", "dQw4w9WgXcQ"),
            ("youtu.be/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
            ("https://www.youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
            ("https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1", "dQw4w9WgXcQ"),
            ("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
            ("https://www.youtube.com/live/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ],
    )
    def test_valid_youtube_urls(self, raw_input: str, expected: str):
        assert extract_video_id(raw_input) == expected

    @pytest.mark.parametrize(
        "bad_input",
        [
            "",
            "   ",
            "https://vimeo.com/123456789",
            "https://www.youtube.com/watch?v=short",
            "https://www.youtube.com/playlist?list=PL12345",
            "not-a-valid-id",
            "https://youtu.be/",
        ],
    )
    def test_invalid_youtube_urls(self, bad_input: str):
        res = client.post("/api/transcript", json={"url": bad_input})
        assert res.status_code in (400, 422)


class TestMultilingualNlpAndChapters:
    def test_hindi_devanagari_and_hinglish_keywords(self):
        hindi_text = (
            "नमस्ते दोस्तों आज हम कृत्रिम बुद्धिमत्ता और मशीन लर्निंग के बारे में बात कर रहे हैं। "
            "मशीन लर्निंग में न्यूरल नेटवर्क और डेटा एल्गोरिदम का उपयोग बहुत महत्वपूर्ण है। "
            "कृत्रिम बुद्धिमत्ता से स्वास्थ्य और शिक्षा में नए समाधान बनते हैं। "
            "न्यूरल नेटवर्क और एल्गोरिदम को समझना बहुत जरूरी है।"
        )
        keywords = extract_top_keywords(hindi_text, limit=8)
        assert len(keywords) >= 6
        assert "मशीन" in keywords
        assert "लर्निंग" in keywords
        assert "कृत्रिम" in keywords
        assert "बुद्धिमत्ता" in keywords
        assert "न्यूरल" in keywords
        assert "नेटवर्क" in keywords
        # Stopwords must be filtered out
        for stop in ("है", "हैं", "और", "के", "में", "दोस्तों", "नमस्ते", "बारे"):
            assert stop not in keywords

        hinglish_text = (
            "Aaj hum Python programming aur database optimization kaise karte hain samjhenge. "
            "Database indexing aur SQL queries fast performance ke liye zaroori hai. "
            "Python programming aur SQL queries se backend scalable banta hai."
        )
        hinglish_kws = extract_top_keywords(hinglish_text, limit=8)
        assert "python" in hinglish_kws
        assert "programming" in hinglish_kws
        assert "database" in hinglish_kws
        for stop in ("hai", "hain", "kaise", "karte", "aur", "hum", "aaj", "liye"):
            assert stop not in hinglish_kws

    def test_five_bucket_spread_takeaways(self):
        # Create 10 complete sentences spread across a 500-second video (100s per bucket)
        segments = [
            TranscriptSegment(
                text="First bucket introduces cloud computing architecture and distributed storage basics.",
                start=10.0,
                duration=8.0,
            ),
            TranscriptSegment(
                text="Here is a short filler remark.",
                start=45.0,
                duration=4.0,
            ),
            TranscriptSegment(
                text="Second bucket explains how container orchestration schedules microservices across nodes.",
                start=115.0,
                duration=9.0,
            ),
            TranscriptSegment(
                text="Third bucket demonstrates load balancing and zero downtime deployments in production.",
                start=220.0,
                duration=9.0,
            ),
            TranscriptSegment(
                text="Fourth bucket covers observability, distributed tracing, and latency alerting.",
                start=330.0,
                duration=8.5,
            ),
            TranscriptSegment(
                text="Fifth bucket summarizes cost optimization and autoscaling strategies for reliability.",
                start=445.0,
                duration=9.0,
            ),
        ]
        full_text = " ".join(s.text for s in segments)
        keywords = extract_top_keywords(full_text, limit=10)
        takeaways = extract_key_takeaways(
            segments, keywords, limit=5, duration_seconds=500.0
        )

        assert len(takeaways) == 5
        # Must cover each 100s bucket across the entire 500s span
        starts = [tk.start for tk in takeaways]
        assert starts == sorted(starts)
        assert 0.0 <= starts[0] < 100.0
        assert 100.0 <= starts[1] < 200.0
        assert 200.0 <= starts[2] < 300.0
        assert 300.0 <= starts[3] < 400.0
        assert 400.0 <= starts[4] <= 500.0
        # Complete sentences aligned cleanly
        for tk in takeaways:
            assert tk.text.endswith(".")

    def test_auto_chaptering_topic_shifts_and_official_chapters(self):
        segments = []
        topics = [
            "Python syntax variables loops functions dictionaries lists tuples comprehension",
            "Database normalization indexes transactions relational schema queries joins",
            "Docker containers images compose volumes networking deployment orchestration",
            "React components hooks state management rendering performance browser hydration",
            "Testing pytest fixtures assertions mocking integration continuous delivery",
        ]
        t = 0.0
        for topic in topics:
            words = topic.split()
            for i in range(4):
                seg_text = f"{words[i % len(words)].capitalize()} {' '.join(words)} in detail."
                segments.append(TranscriptSegment(text=seg_text, start=t, duration=15.0))
                t += 16.0
            t += 3.0  # pause gap between topics

        chapters, source = build_chapters(segments, duration_seconds=t)
        assert source == "auto"
        assert 4 <= len(chapters) <= 8
        for idx, ch in enumerate(chapters):
            assert ch.title
            assert ch.summary_snippet
            assert len(ch.segment_indices) > 0
            assert ch.end_time >= ch.start_time
            if idx > 0:
                assert ch.start_time >= chapters[idx - 1].start_time

        # Official description chapters take precedence
        desc = "00:00 Introduction\n01:05 Deep Dive\n02:30 Wrap Up"
        parsed_official = parse_chapters_from_description(desc, duration_seconds=t)
        assert len(parsed_official) == 3

        official_chapters, off_source = build_chapters(
            segments, duration_seconds=t, official_chapters=parsed_official
        )
        assert off_source == "official"
        assert len(official_chapters) == 3
        assert official_chapters[0].title == "Introduction"
        assert official_chapters[1].title == "Deep Dive"


def _make_mock_client(raw_data=None):
    if raw_data is None:
        raw_data = [
            {
                "text": "Neural networks learn representations through gradient descent.",
                "start": 0.0,
                "duration": 4.0,
            },
            {
                "text": "Backpropagation computes gradients efficiently across every layer.",
                "start": 4.0,
                "duration": 4.5,
            },
            {
                "text": "Activation functions introduce crucial nonlinearity for deep learning.",
                "start": 11.5,
                "duration": 4.5,
            },
            {
                "text": "Training weights and biases minimizes loss on handwritten digits.",
                "start": 18.0,
                "duration": 5.0,
            },
            {
                "text": "Hidden layers extract edges, loops, and high level abstractions.",
                "start": 25.0,
                "duration": 5.0,
            },
            {
                "text": "Stochastic gradient descent updates parameters across training batches.",
                "start": 32.0,
                "duration": 5.0,
            },
            {
                "text": "Validation accuracy measures how cleanly the model generalizes.",
                "start": 39.0,
                "duration": 5.0,
            },
            {
                "text": "Convolutional layers further improve image classification performance.",
                "start": 46.0,
                "duration": 5.0,
            },
        ]

    transcript_meta_en = SimpleNamespace(
        language="English",
        language_code="en",
        is_generated=False,
        is_translatable=True,
    )
    transcript_meta_es = SimpleNamespace(
        language="Spanish",
        language_code="es",
        is_generated=True,
        is_translatable=True,
    )

    fetched = MagicMock()
    fetched.video_id = "dQw4w9WgXcQ"
    fetched.language = "English"
    fetched.language_code = "en"
    fetched.is_generated = False
    fetched.to_raw_data.return_value = raw_data

    mock_api = MagicMock()
    mock_api.list.return_value = [transcript_meta_en, transcript_meta_es]
    mock_api.fetch.return_value = fetched
    return mock_api


class TestTranscriptEndpoints:
    def test_health_check(self):
        res = client.get("/api/health")
        assert res.status_code == 200
        data = res.json()
        assert data["status"] == "ok"
        assert data["version"] == "2.0.0"
        assert "extractors" in data

    def test_fetch_transcript_primary_nlp_chapters_and_cache(self):
        mock_api = _make_mock_client()
        with patch("services.create_transcript_client", return_value=mock_api):
            res1 = client.post(
                "/api/transcript",
                json={"url": "https://youtu.be/dQw4w9WgXcQ"},
            )
            res2 = client.post(
                "/api/transcript",
                json={"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"},
            )

        assert res1.status_code == 200
        body = res1.json()
        assert body["video_id"] == "dQw4w9WgXcQ"
        assert body["title"] == "Neural Networks Explained"
        assert body["channel_name"] == "3Blue1Brown"
        assert body["source_engine"] == "youtube-transcript-api"
        assert body["cached"] is False
        assert body["speaking_pace_wpm"] > 0
        assert len(body["top_keywords"]) > 0
        assert len(body["key_takeaways"]) == 5
        assert body["chapter_source"] == "auto"
        assert len(body["auto_chapters"]) == 4
        assert body["auto_chapters"][0]["segment_indices"]

        assert res2.status_code == 200
        assert res2.json()["cached"] is True
        mock_api.list.assert_called_once_with("dQw4w9WgXcQ")

    def test_fallback_tier2_yt_dlp_with_official_chapters(self):
        mock_api = MagicMock()
        mock_api.list.side_effect = RequestBlocked("dQw4w9WgXcQ")

        ytdlp_result = (
            "English",
            "en",
            False,
            [
                LanguageOption(
                    language="English",
                    language_code="en",
                    is_generated=False,
                    is_translatable=True,
                )
            ],
            [
                TranscriptSegment(
                    text="Introductory overview of fallback extraction via yt-dlp.",
                    start=0.0,
                    duration=5.0,
                ),
                TranscriptSegment(
                    text="Detailed walkthrough of subtitle track parsing and timestamps.",
                    start=32.0,
                    duration=6.0,
                ),
            ],
            "yt-dlp",
            {
                "official_chapters": [
                    {"title": "Overview", "start_time": 0.0, "end_time": 30.0},
                    {"title": "Walkthrough", "start_time": 30.0, "end_time": 60.0},
                ]
            },
        )

        with (
            patch("services.create_transcript_client", return_value=mock_api),
            patch("services._extract_via_yt_dlp", return_value=ytdlp_result) as mock_ytdlp,
        ):
            res = client.post("/api/transcript", json={"url": "dQw4w9WgXcQ"})

        assert res.status_code == 200
        body = res.json()
        assert body["source_engine"] == "yt-dlp"
        assert body["chapter_source"] == "official"
        assert len(body["auto_chapters"]) == 2
        assert body["auto_chapters"][0]["title"] == "Overview"
        mock_ytdlp.assert_called_once()

    def test_fallback_tier3_innertube_watch(self):
        mock_api = MagicMock()
        mock_api.list.side_effect = IpBlocked("dQw4w9WgXcQ")

        innertube_result = (
            "English",
            "en",
            True,
            [
                LanguageOption(
                    language="English",
                    language_code="en",
                    is_generated=True,
                    is_translatable=True,
                )
            ],
            [
                TranscriptSegment(
                    text="Direct watch page captionTracks fallback worked cleanly.",
                    start=1.0,
                    duration=3.5,
                )
            ],
            "innertube-watch",
        )

        with (
            patch("services.create_transcript_client", return_value=mock_api),
            patch("services._extract_via_yt_dlp", side_effect=RequestBlocked("dQw4w9WgXcQ")),
            patch(
                "services._extract_via_innertube_watch",
                return_value=innertube_result,
            ) as mock_tier3,
        ):
            res = client.post("/api/transcript", json={"url": "dQw4w9WgXcQ"})

        assert res.status_code == 200
        assert res.json()["source_engine"] == "innertube-watch"
        mock_tier3.assert_called_once()

    @pytest.mark.parametrize("fmt", ["txt", "srt", "md", "json", ".srt"])
    def test_export_formats(self, fmt: str):
        mock_api = _make_mock_client()
        with patch("services.create_transcript_client", return_value=mock_api):
            res = client.get(
                "/api/export",
                params={"url": "dQw4w9WgXcQ", "format": fmt},
            )

        assert res.status_code == 200
        clean_fmt = fmt.lstrip(".")
        assert f"tubescript-dQw4w9WgXcQ.{clean_fmt}" in res.headers["content-disposition"]

        if clean_fmt == "srt":
            assert "00:00:00,000 --> 00:00:04,000" in res.text
        elif clean_fmt == "json":
            parsed = json.loads(res.text)
            assert parsed["video_id"] == "dQw4w9WgXcQ"
            assert "auto_chapters" in parsed
            assert "chapter_source" in parsed
        elif clean_fmt == "md":
            assert "# Neural Networks Explained" in res.text
            assert "## Chapters (auto)" in res.text
            assert "## Key Takeaways" in res.text
        elif clean_fmt == "txt":
            assert "Neural networks learn" in res.text

    def test_export_invalid_format(self):
        res = client.get("/api/export", params={"url": "dQw4w9WgXcQ", "format": "pdf"})
        assert res.status_code == 400
        assert res.json()["detail"]["error_code"] == "INVALID_FORMAT"

    @pytest.mark.parametrize(
        "exc,expected_status,expected_code",
        [
            (TranscriptsDisabled("dQw4w9WgXcQ"), 404, "TRANSCRIPTS_DISABLED"),
            (VideoUnavailable("dQw4w9WgXcQ"), 404, "VIDEO_UNAVAILABLE"),
        ],
    )
    def test_fast_fail_error_mapping(self, exc, expected_status: int, expected_code: str):
        mock_api = MagicMock()
        mock_api.list.side_effect = exc
        with patch("services.create_transcript_client", return_value=mock_api):
            res = client.post("/api/transcript", json={"url": "dQw4w9WgXcQ"})

        assert res.status_code == expected_status
        assert res.json()["detail"]["error_code"] == expected_code

    @pytest.mark.parametrize(
        "exc,expected_status,expected_code",
        [
            (RequestBlocked("dQw4w9WgXcQ"), 429, "RATE_LIMITED"),
            (IpBlocked("dQw4w9WgXcQ"), 429, "RATE_LIMITED"),
            (NoTranscriptFound("dQw4w9WgXcQ", ["fr"], {}), 404, "NO_TRANSCRIPT_FOUND"),
        ],
    )
    def test_all_tiers_failed_error_mapping(
        self, exc, expected_status: int, expected_code: str
    ):
        mock_api = MagicMock()
        mock_api.list.side_effect = exc
        with (
            patch("services.create_transcript_client", return_value=mock_api),
            patch("services._extract_via_yt_dlp", side_effect=exc),
            patch("services._extract_via_innertube_watch", side_effect=exc),
        ):
            res = client.post("/api/transcript", json={"url": "dQw4w9WgXcQ"})

        assert res.status_code == expected_status
        assert res.json()["detail"]["error_code"] == expected_code

    def test_proxy_env_config(self, monkeypatch):
        for var in (
            "YOUTUBE_PROXY_URL",
            "PROXY_URL",
            "HTTP_PROXY",
            "HTTPS_PROXY",
            "YOUTUBE_HTTP_PROXY",
            "YOUTUBE_HTTPS_PROXY",
            "WEBSHARE_PROXY_USERNAME",
            "WEBSHARE_PROXY_PASSWORD",
        ):
            monkeypatch.delenv(var, raising=False)
        assert build_proxy_config() is None

        monkeypatch.setenv("YOUTUBE_PROXY_URL", "http://user:pass@127.0.0.1:8888")
        cfg = build_proxy_config()
        assert isinstance(cfg, GenericProxyConfig)
        assert cfg.http_url == "http://user:pass@127.0.0.1:8888"

        monkeypatch.setenv("WEBSHARE_PROXY_USERNAME", "ws_user")
        monkeypatch.setenv("WEBSHARE_PROXY_PASSWORD", "ws_pass")
        ws_cfg = build_proxy_config()
        assert isinstance(ws_cfg, WebshareProxyConfig)


class TestBilingualTranslationAndExport:
    def _make_translatable_client(self, is_translatable: bool = True):
        raw_hi = [
            {"text": "नमस्ते दोस्तों आज हम विज्ञान सीखेंगे।", "start": 0.0, "duration": 4.0},
            {"text": "न्यूरल नेटवर्क डेटा से पैटर्न सीखते हैं।", "start": 4.2, "duration": 4.5},
        ]
        raw_en = [
            {"text": "Hello friends today we will learn science.", "start": 0.0, "duration": 4.0},
            {"text": "Neural networks learn patterns from data.", "start": 4.2, "duration": 4.5},
        ]
        raw_es = [
            {"text": "Hola amigos hoy aprenderemos ciencia.", "start": 0.0, "duration": 4.0},
            {"text": "Las redes neuronales aprenden patrones de los datos.", "start": 4.2, "duration": 4.5},
        ]

        translated_en = MagicMock()
        translated_en.language = "English"
        translated_en.language_code = "en"
        translated_en.to_raw_data.return_value = raw_en

        translated_es = MagicMock()
        translated_es.language = "Spanish"
        translated_es.language_code = "es"
        translated_es.to_raw_data.return_value = raw_es

        def _translate(target: str):
            if not is_translatable:
                raise NotTranslatable("dQw4w9WgXcQ")
            sub = MagicMock()
            sub.fetch.return_value = translated_es if target == "es" else translated_en
            return sub

        transcript_meta_hi = SimpleNamespace(
            language="Hindi",
            language_code="hi",
            is_generated=False,
            is_translatable=is_translatable,
            translation_languages=[
                SimpleNamespace(language="English", language_code="en"),
                SimpleNamespace(language="Spanish", language_code="es"),
            ],
            translate=_translate,
        )

        fetched_hi = MagicMock()
        fetched_hi.video_id = "dQw4w9WgXcQ"
        fetched_hi.language = "Hindi"
        fetched_hi.language_code = "hi"
        fetched_hi.is_generated = False
        fetched_hi.to_raw_data.return_value = raw_hi

        mock_api = MagicMock()
        mock_api.list.return_value = [transcript_meta_hi]
        mock_api.fetch.return_value = fetched_hi
        return mock_api

    def test_translate_endpoint_and_cache_keying(self):
        mock_api = self._make_translatable_client(is_translatable=True)
        with patch("services.create_transcript_client", return_value=mock_api):
            res_en = client.post(
                "/api/transcript/translate",
                json={"url": "dQw4w9WgXcQ", "lang": "hi", "translate_to": "en"},
            )
            res_en_cached = client.post(
                "/api/transcript",
                json={"url": "dQw4w9WgXcQ", "lang": "hi", "translate_to": "en"},
            )
            res_es = client.post(
                "/api/transcript/translate",
                json={"url": "dQw4w9WgXcQ", "lang": "hi", "translate_to": "es"},
            )

        assert res_en.status_code == 200
        body_en = res_en.json()
        assert body_en["language_code"] == "hi"
        assert body_en["translated_language_code"] == "en"
        assert len(body_en["translation_languages"]) == 2
        assert len(body_en["translated_segments"]) == len(body_en["segments"]) == 2
        assert body_en["translated_segments"][0]["start"] == body_en["segments"][0]["start"]
        assert "Hello friends" in body_en["translated_segments"][0]["text"]
        assert body_en["cached"] is False

        # Repeat request for (dQw4w9WgXcQ, hi, en) must hit cache
        assert res_en_cached.status_code == 200
        assert res_en_cached.json()["cached"] is True

        # Different translate_to ('es') must NOT collide with ('en') cache entry
        assert res_es.status_code == 200
        body_es = res_es.json()
        assert body_es["cached"] is False
        assert body_es["translated_language_code"] == "es"
        assert "Hola amigos" in body_es["translated_segments"][0]["text"]

    def test_non_translatable_fallback_keeps_primary_transcript(self):
        mock_api = self._make_translatable_client(is_translatable=False)
        with patch("services.create_transcript_client", return_value=mock_api):
            res = client.post(
                "/api/transcript",
                json={"url": "dQw4w9WgXcQ", "lang": "hi", "translate_to": "en"},
            )

        assert res.status_code == 200
        body = res.json()
        assert len(body["segments"]) == 2
        assert body["translated_segments"] == []
        assert body["translation_error"] is not None

    @pytest.mark.parametrize(
        "fmt,mode,needle",
        [
            ("txt", "translated", "Hello friends today we will learn science."),
            ("txt", "bilingual", "hi: नमस्ते दोस्तों आज हम विज्ञान सीखेंगे।"),
            ("srt", "bilingual", "Neural networks learn patterns from data."),
            ("md", "bilingual", "## Bilingual Side-by-Side Transcript"),
            ("md", "translated", "## Translated Transcript"),
        ],
    )
    def test_bilingual_and_translated_exports(self, fmt: str, mode: str, needle: str):
        mock_api = self._make_translatable_client(is_translatable=True)
        with patch("services.create_transcript_client", return_value=mock_api):
            res = client.get(
                "/api/export",
                params={
                    "url": "dQw4w9WgXcQ",
                    "lang": "hi",
                    "translate_to": "en",
                    "export_mode": mode,
                    "format": fmt,
                },
            )

        assert res.status_code == 200
        assert f"-{mode}.{fmt}" in res.headers["content-disposition"]
        assert needle in res.text


class TestPlaylistAndBatchExtraction:
    @pytest.mark.parametrize(
        "raw_url,expected",
        [
            ("https://www.youtube.com/playlist?list=PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi", "PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi"),
            ("https://www.youtube.com/watch?v=aircAruvnKk&list=PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi", "PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi"),
            ("https://youtu.be/aircAruvnKk?list=PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi", "PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi"),
            ("PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi", "PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi"),
        ],
    )
    def test_valid_playlist_url_parsing(self, raw_url: str, expected: str):
        assert extract_playlist_id(raw_url) == expected

    @pytest.mark.parametrize(
        "bad_url",
        [
            "",
            "https://vimeo.com/123456",
            "https://www.youtube.com/watch?v=aircAruvnKk",
            "https://www.youtube.com/playlist?list=short",
        ],
    )
    def test_invalid_playlist_url_returns_400(self, bad_url: str):
        res = client.post("/api/playlist/resolve", json={"url": bad_url})
        assert res.status_code in (400, 422)

    def test_resolve_playlist_caps_at_15_videos(self):
        fake_entries = [
            {
                "id": f"vid{i:08d}",
                "title": f"Lecture {i + 1}",
                "duration": 120 + i,
            }
            for i in range(20)
        ]
        # Include a private entry to ensure it gets skipped cleanly
        fake_entries.insert(1, {"id": "priv0000001", "title": "[Private video]", "duration": 60})

        mock_ydl_instance = MagicMock()
        mock_ydl_instance.extract_info.return_value = {
            "title": "Deep Learning Course",
            "uploader": "3Blue1Brown",
            "playlist_count": 20,
            "entries": fake_entries,
        }
        mock_ydl_ctx = MagicMock()
        mock_ydl_ctx.__enter__.return_value = mock_ydl_instance
        mock_ydl_ctx.__exit__.return_value = False

        with patch("services.playlist_service.yt_dlp.YoutubeDL", return_value=mock_ydl_ctx):
            res = client.post(
                "/api/playlist/resolve",
                json={"url": "https://www.youtube.com/playlist?list=PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi"},
            )

        assert res.status_code == 200
        body = res.json()
        assert body["title"] == "Deep Learning Course"
        assert body["capped"] is True
        assert len(body["videos"]) == 15
        assert all(v["title"] != "[Private video]" for v in body["videos"])

    def test_batch_worker_isolation_and_export_md_and_zip(self):
        def fake_fetch(url_or_id: str, lang=None, translate_to=None):
            if "fail" in url_or_id or "bad" in url_or_id:
                raise TranscriptsDisabled(url_or_id)
            vid = "aircAruvnKk" if "airc" in url_or_id else "arj7oStGLkU"
            is_cached = "cached" in url_or_id
            from models import TranscriptResponse

            return TranscriptResponse(
                video_id=vid,
                title=f"Lecture {vid}",
                channel_name="Test Channel",
                thumbnail_url=f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
                language="English",
                language_code="en",
                is_generated=False,
                source_engine="youtube-transcript-api",
                cached=is_cached,
                available_languages=[],
                segments=[
                    TranscriptSegment(text="Neural networks learn from examples.", start=0.0, duration=4.0),
                    TranscriptSegment(text="Gradient descent optimizes the loss function.", start=4.0, duration=4.0),
                ],
                paragraph_text="Neural networks learn from examples. Gradient descent optimizes the loss function.",
                word_count=12,
                estimated_reading_time_minutes=0.5,
                duration_seconds=8.0,
                speaking_pace_wpm=90,
                top_keywords=["neural", "networks", "gradient", "descent"],
                key_takeaways=[],
                auto_chapters=[],
                chapter_source="auto",
            )

        with patch("services.playlist_service.fetch_transcript_data", side_effect=fake_fetch):
            start_res = client.post(
                "/api/batch/extract",
                json={
                    "urls": [
                        "https://www.youtube.com/watch?v=aircAruvnKk",
                        "https://www.youtube.com/watch?v=dQw4w9WgXcQ&fail=1",
                        "arj7oStGLkU",
                    ]
                },
            )
            assert start_res.status_code == 200
            job_id = start_res.json()["job_id"]

            # Poll until background workers finish
            final_job = None
            for _ in range(40):
                poll_res = client.get(f"/api/batch/{job_id}")
                assert poll_res.status_code == 200
                data = poll_res.json()
                if data["status"] == "completed":
                    final_job = data
                    break
                time.sleep(0.08)

        assert final_job is not None
        assert final_job["total"] == 3
        assert final_job["completed_count"] == 2
        assert final_job["failed_count"] == 1
        assert final_job["items"][0]["status"] == "done"
        assert final_job["items"][1]["status"] == "failed"
        assert final_job["items"][2]["status"] == "done"

        # Master Markdown Study Guide export via job_id
        md_res = client.post(
            "/api/batch/export",
            json={
                "job_id": job_id,
                "playlist_title": "AI Foundations",
                "format": "md",
            },
        )
        assert md_res.status_code == 200
        assert "study-guide.md" in md_res.headers["content-disposition"]
        assert "# AI Foundations" in md_res.text
        assert "## 1. Lecture aircAruvnKk" in md_res.text
        assert "## 2. Lecture arj7oStGLkU" in md_res.text

        # ZIP archive export containing SUMMARY.md + individual files
        zip_res = client.post(
            "/api/batch/export",
            json={
                "job_id": job_id,
                "playlist_title": "AI Foundations",
                "format": "zip",
                "zip_file_format": "srt",
            },
        )
        assert zip_res.status_code == 200
        assert "bundle.zip" in zip_res.headers["content-disposition"]
        with zipfile.ZipFile(io.BytesIO(zip_res.content), "r") as zf:
            names = zf.namelist()
            assert "SUMMARY.md" in names
            srt_files = [n for n in names if n.endswith(".srt")]
            assert len(srt_files) == 2
            assert "AI Foundations" in zf.read("SUMMARY.md").decode("utf-8")


class TestStudyRadar:
    def test_english_technical_lecture_radar(self):
        segments = [
            TranscriptSegment(
                text="How does Binary Search find an element so quickly?",
                start=2.0,
                duration=4.0,
            ),
            TranscriptSegment(
                text="Binary Search is defined as a divide and conquer algorithm on sorted arrays.",
                start=8.0,
                duration=5.0,
            ),
            TranscriptSegment(
                text="Its worst-case time complexity is O(log n) compared to O(n) linear scan, which is 10x faster on 1 million items.",
                start=15.0,
                duration=6.0,
            ),
            TranscriptSegment(
                text="In Python and C++, remember that a Hash Map gives O(1) average lookup.",
                start=24.0,
                duration=5.0,
            ),
        ]

        res = client.post(
            "/api/analyze/radar",
            json={"segments": [s.model_dump() for s in segments]},
        )
        assert res.status_code == 200
        radar = res.json()

        entity_terms = {e["term"] for e in radar["tech_entities"]}
        assert "Binary Search" in entity_terms
        assert "Python" in entity_terms
        assert "C++" in entity_terms
        assert "Hash Map" in entity_terms

        assert any("How does Binary Search" in q["text"] for q in radar["questions_raised"])
        assert any("O(log n)" in m["text"] for m in radar["metrics_and_facts"])
        assert any("is defined as" in d["text"] for d in radar["definitions_and_rules"])

    def test_hindi_and_hinglish_coding_radar(self):
        segments = [
            TranscriptSegment(
                text="क्या आप जानते हैं कि बाइनरी सर्च कैसे काम करता है?",
                start=0.0,
                duration=5.0,
            ),
            TranscriptSegment(
                text="Binary Search ka matlab hai ki hum array ko har step me half divide karte hain.",
                start=6.0,
                duration=5.5,
            ),
            TranscriptSegment(
                text="Dynamic Programming aur Python mein memoization ka formula hai ki subproblems store karein.",
                start=13.0,
                duration=6.0,
            ),
            TranscriptSegment(
                text="Mergesort ki time complexity O(n log n) hoti hai aur yeh 95% cases mein stable rehta hai.",
                start=21.0,
                duration=6.0,
            ),
        ]

        res = client.post(
            "/api/analyze/radar",
            json={"segments": [s.model_dump() for s in segments]},
        )
        assert res.status_code == 200
        radar = res.json()

        entity_terms = {e["term"] for e in radar["tech_entities"]}
        assert "Binary Search" in entity_terms
        assert "Dynamic Programming" in entity_terms
        assert "Python" in entity_terms
        assert "Mergesort" in entity_terms
        assert "बाइनरी सर्च" in entity_terms

        assert len(radar["questions_raised"]) >= 1
        assert any("O(n log n)" in m["text"] for m in radar["metrics_and_facts"])
        assert any(
            "ka matlab" in d["text"] or "ka formula" in d["text"]
            for d in radar["definitions_and_rules"]
        )


class TestFlashcardsQuizAndAnkiExport:
    def _build_transcript_payload(self, segments, language="English", language_code="en", title="Algorithms Lecture"):
        from models import TranscriptResponse
        from services.nlp_engine import extract_top_keywords

        para = " ".join(s.text for s in segments)
        return TranscriptResponse(
            video_id="aircAruvnKk",
            title=title,
            channel_name="CS Academy",
            thumbnail_url="https://i.ytimg.com/vi/aircAruvnKk/hqdefault.jpg",
            language=language,
            language_code=language_code,
            is_generated=False,
            source_engine="youtube-transcript-api",
            cached=False,
            available_languages=[],
            segments=segments,
            paragraph_text=para,
            word_count=len(para.split()),
            estimated_reading_time_minutes=1.0,
            duration_seconds=max((s.start + s.duration for s in segments), default=10.0),
            speaking_pace_wpm=150,
            top_keywords=extract_top_keywords(para, limit=10),
            key_takeaways=[],
            auto_chapters=[],
            chapter_source="auto",
        )

    def test_study_deck_generation_and_anki_csv_export(self):
        segments = [
            TranscriptSegment(text="What is Binary Search?", start=0.0, duration=3.0),
            TranscriptSegment(
                text="Binary Search is defined as an algorithm that halves the search space on sorted arrays.",
                start=4.0,
                duration=5.0,
            ),
            TranscriptSegment(
                text="Its worst-case complexity is O(log n) while a Hash Map offers O(1) lookup using Hashing.",
                start=11.0,
                duration=6.0,
            ),
            TranscriptSegment(
                text="Dynamic Programming caches overlapping subproblems via Memoization to avoid redundant Recursion.",
                start=19.0,
                duration=6.0,
            ),
            TranscriptSegment(
                text="Remember that Quicksort achieves O(n log n) average runtime across randomized partitions.",
                start=27.0,
                duration=6.0,
            ),
        ]
        payload = self._build_transcript_payload(segments)
        res = client.post("/api/study/deck", json={"transcript": payload.model_dump()})
        assert res.status_code == 200
        deck = res.json()

        assert any(c["card_type"] == "cloze" and "[____]" in c["front"] for c in deck["flashcards"])
        assert any(c["card_type"] == "concept" for c in deck["flashcards"])
        assert len(deck["quiz"]) >= 3
        for q in deck["quiz"]:
            assert len(q["options"]) == 4
            assert 0 <= q["correct_index"] < 4
            assert "[____]" in q["question"]

        # Export Anki CSV and validate RFC 4180 CSV structure
        anki_res = client.post(
            "/api/study/export-anki",
            json={
                "video_id": deck["video_id"],
                "title": deck["title"],
                "flashcards": deck["flashcards"],
                "delimiter": "csv",
            },
        )
        assert anki_res.status_code == 200
        assert "tubescript-anki-aircAruvnKk.csv" in anki_res.headers["content-disposition"]

        rows = list(csv.reader(io.StringIO(anki_res.text)))
        assert rows[0] == ["Front", "Back", "Tags"]
        assert len(rows) == len(deck["flashcards"]) + 1
        assert "video_aircAruvnKk" in rows[1][2]

    def test_short_video_empty_definitions_edge_case(self):
        segments = [
            TranscriptSegment(
                text="Neural networks transform handwritten pixels into digit predictions effortlessly.",
                start=0.0,
                duration=6.0,
            ),
        ]
        payload = self._build_transcript_payload(segments, title="Short Clip")
        res = client.post("/api/study/deck", json={"transcript": payload.model_dump()})
        assert res.status_code == 200
        deck = res.json()
        assert len(deck["flashcards"]) >= 1
        assert len(deck["quiz"]) >= 1

    def test_hindi_hinglish_study_deck(self):
        segments = [
            TranscriptSegment(
                text="बाइनरी सर्च का मतलब सॉर्टेड ऐरे में आधे हिस्से को छोड़कर खोजना है।",
                start=0.0,
                duration=6.0,
            ),
            TranscriptSegment(
                text="Python aur Dynamic Programming ka matlab hai subproblems ko memoization se store karna.",
                start=8.0,
                duration=6.0,
            ),
            TranscriptSegment(
                text="मशीन लर्निंग में न्यूरल नेटवर्क और एल्गोरिदम डेटा से पैटर्न सीखते हैं।",
                start=16.0,
                duration=6.0,
            ),
        ]
        payload = self._build_transcript_payload(
            segments,
            language="Hindi",
            language_code="hi",
            title="Hindi Coding Lecture",
        )
        res = client.post("/api/study/deck", json={"transcript": payload.model_dump()})
        assert res.status_code == 200
        deck = res.json()
        assert len(deck["flashcards"]) >= 2
        assert len(deck["quiz"]) >= 2


class TestAnalyticsTimeline:
    def test_analytics_timeline_uniform_bins_and_speed(self):
        segments = [
            TranscriptSegment(
                text=f"Dynamic programming and binary search optimize algorithm complexity at step {i}.",
                start=float(i * 4),
                duration=3.5,
            )
            for i in range(300)
        ]
        t0 = time.perf_counter()
        bins, vocab_richness = compute_analytics_timeline(
            segments,
            top_keywords=["dynamic", "programming", "binary", "search", "algorithm"],
            duration_seconds=1200.0,
            num_bins=24,
        )
        elapsed_ms = (time.perf_counter() - t0) * 1000.0

        assert 20 <= len(bins) <= 30
        assert len(bins) == 24
        assert elapsed_ms < 50.0  # typically <5ms in pure Python
        assert 0.0 <= vocab_richness <= 100.0
        assert bins[0].start_sec == 0.0
        assert bins[-1].end_sec == 1200.0
        for b in bins:
            assert b.end_sec > b.start_sec
            assert b.wpm > 0
            assert 0.0 <= b.density_score <= 100.0
            assert b.dominant_topic

    def test_transcript_endpoint_includes_analytics_timeline(self):
        mock_api = _make_mock_client()
        with patch("services.create_transcript_client", return_value=mock_api):
            res = client.post("/api/transcript", json={"url": "dQw4w9WgXcQ"})

        assert res.status_code == 200
        body = res.json()
        assert 20 <= len(body["analytics_timeline"]) <= 30
        assert body["vocabulary_richness"] > 0


class _FakeAsyncStreamResponse:
    def __init__(self, status_code: int, lines=None, error_body: str = ""):
        self.status_code = status_code
        self._lines = lines or []
        self._error_body = error_body

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False

    async def aread(self):
        return self._error_body.encode("utf-8")

    async def aiter_lines(self):
        for line in self._lines:
            yield line


class _FakeAsyncClient:
    def __init__(self, response: _FakeAsyncStreamResponse):
        self._response = response

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False

    def stream(self, method: str, url: str, headers=None, json=None):
        return self._response


class TestAiCopilotStreamingAndByok:
    def test_missing_api_key_returns_401(self, monkeypatch):
        for var in ("GEMINI_API_KEY", "GROQ_API_KEY", "OPENAI_API_KEY"):
            monkeypatch.delenv(var, raising=False)

        res = client.post(
            "/api/ai/generate",
            json={
                "provider": "gemini",
                "preset": "cornell_notes",
                "segments": [{"text": "Hello world.", "start": 0.0, "duration": 2.0}],
            },
        )
        assert res.status_code == 401
        assert res.json()["detail"]["error_code"] == "MISSING_API_KEY"

    def test_key_sanitization_and_long_transcript_chunking(self):
        from services.ai_studio import format_transcript_for_ai, sanitize_error_message

        secret = "sk-secret-test-key-123456"
        raw_err = f"Auth failed with Bearer {secret} at https://api.test?key={secret}"
        cleaned = sanitize_error_message(raw_err, secret)
        assert secret not in cleaned
        assert "[REDACTED]" in cleaned

        long_segments = [
            TranscriptSegment(
                text=f"Segment {i}: detailed explanation of neural networks and backpropagation.",
                start=float(i * 10),
                duration=8.0,
            )
            for i in range(600)
        ]
        sampled = format_transcript_for_ai(long_segments, max_chars=4000)
        assert len(sampled) <= 4000
        assert "Segment 0:" in sampled
        assert "Segment 599:" in sampled
        assert "condensed for token budget" in sampled

    def test_mocked_gemini_streaming_generate(self):
        sse_lines = [
            'data: {"candidates":[{"content":{"parts":[{"text":"## Cornell Notes\\n"}]}}]}',
            'data: {"candidates":[{"content":{"parts":[{"text":"- Neural nets [00:00]"}]}}]}',
        ]
        fake_client = _FakeAsyncClient(_FakeAsyncStreamResponse(200, lines=sse_lines))

        with patch("services.ai_studio.httpx.AsyncClient", return_value=fake_client):
            res = client.post(
                "/api/ai/generate",
                headers={"X-AI-Api-Key": "AIza-fake-test-key"},
                json={
                    "provider": "gemini",
                    "preset": "cornell_notes",
                    "video_id": "aircAruvnKk",
                    "title": "Neural Networks",
                    "segments": [{"text": "Neural networks learn.", "start": 0.0, "duration": 4.0}],
                },
            )

        assert res.status_code == 200
        assert "Cornell Notes" in res.text
        assert "Neural nets [00:00]" in res.text
        assert '"type": "done"' in res.text

    def test_mocked_groq_streaming_chat_and_invalid_key_redaction(self):
        sse_lines = [
            'data: {"choices":[{"delta":{"content":"Binary search "}}]}',
            'data: {"choices":[{"delta":{"content":"runs at [00:05]."}}]}',
            "data: [DONE]",
        ]
        fake_ok_client = _FakeAsyncClient(_FakeAsyncStreamResponse(200, lines=sse_lines))

        with patch("services.ai_studio.httpx.AsyncClient", return_value=fake_ok_client):
            res = client.post(
                "/api/ai/chat",
                headers={"X-AI-Api-Key": "gsk_fake_test_key"},
                json={
                    "provider": "groq",
                    "video_id": "aircAruvnKk",
                    "title": "Algorithms",
                    "segments": [{"text": "Binary search halves arrays.", "start": 5.0, "duration": 4.0}],
                    "messages": [{"role": "user", "content": "How fast is binary search?"}],
                },
            )

        assert res.status_code == 200
        assert "Binary search " in res.text
        assert "[00:05]" in res.text

        # Invalid key (401) must emit sanitized error without leaking user key
        secret_key = "gsk_super_secret_should_never_leak"
        fake_err_client = _FakeAsyncClient(
            _FakeAsyncStreamResponse(
                401,
                error_body=f'{{"error":{{"message":"Invalid Bearer {secret_key}"}}}}',
            )
        )
        with patch("services.ai_studio.httpx.AsyncClient", return_value=fake_err_client):
            err_res = client.post(
                "/api/ai/chat",
                headers={"X-AI-Api-Key": secret_key},
                json={
                    "provider": "groq",
                    "segments": [{"text": "Test.", "start": 0.0, "duration": 2.0}],
                    "messages": [{"role": "user", "content": "Hello?"}],
                },
            )

        assert err_res.status_code == 200
        assert secret_key not in err_res.text
        assert "Invalid or unauthorized GROQ API key" in err_res.text


class TestNotionExportAndOpenApiDocs:
    def test_notion_markdown_export_endpoint(self):
        from models import ChapterItem, KeyTakeaway, TranscriptResponse

        payload = TranscriptResponse(
            video_id="dQw4w9WgXcQ",
            title="Systems Architecture Deep Dive",
            channel_name="Tech Channel",
            thumbnail_url="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
            language="English",
            language_code="en",
            is_generated=False,
            source_engine="youtube-transcript-api",
            cached=True,
            available_languages=[],
            segments=[
                TranscriptSegment(text="Welcome to the systems overview.", start=0.0, duration=4.0),
                TranscriptSegment(text="Caching reduces database latency.", start=12.0, duration=5.0),
            ],
            paragraph_text="Welcome to the systems overview. Caching reduces database latency.",
            word_count=9,
            estimated_reading_time_minutes=0.5,
            duration_seconds=17.0,
            speaking_pace_wpm=120,
            top_keywords=["systems", "caching", "latency"],
            key_takeaways=[KeyTakeaway(text="Caching reduces database latency.", start=12.0)],
            auto_chapters=[
                ChapterItem(
                    title="Introduction",
                    start_time=0.0,
                    end_time=12.0,
                    summary_snippet="Welcome to the systems overview.",
                    segment_indices=[0],
                )
            ],
            chapter_source="auto",
        )

        with patch("main.fetch_transcript_data", return_value=payload):
            res = client.get("/api/export?url=dQw4w9WgXcQ&format=notion_md")

        assert res.status_code == 200
        assert "tubescript-dQw4w9WgXcQ-notion.md" in res.headers.get("content-disposition", "")
        text = res.text
        assert text.startswith("---\n")
        assert 'title: "Systems Architecture Deep Dive"' in text
        assert 'channel: "Tech Channel"' in text
        assert "https://www.youtube.com/watch?v=dQw4w9WgXcQ" in text
        assert "## Key Takeaways" in text
        assert "## Chapters" in text
        assert "## Timestamped Segments" in text

    def test_openapi_docs_redoc_and_tags(self):
        docs_res = client.get("/docs")
        redoc_res = client.get("/redoc")
        schema_res = client.get("/openapi.json")

        assert docs_res.status_code == 200
        assert redoc_res.status_code == 200
        assert schema_res.status_code == 200

        schema = schema_res.json()
        assert schema["info"]["title"] == "TubeScript API"
        assert schema["info"]["version"] == "2.0.0"
        tag_names = {t["name"] for t in schema.get("tags", [])}
        assert {"System", "Transcripts", "Batch & Playlists", "Study & Analytics", "AI Studio (BYOK)"}.issubset(
            tag_names
        )


class TestProductionHardeningAndHealth:
    def test_health_endpoint_returns_telemetry_and_extractors(self):
        res = client.get("/api/health")
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "ok"
        assert body["version"] == "2.0.0"
        assert isinstance(body["uptime_seconds"], (int, float))
        assert body["uptime_seconds"] >= 0
        assert isinstance(body["cache"]["cached_entries"], int)
        assert body["cache"]["ttl_seconds"] == 3600
        assert body["extractors"] == ["youtube_transcript_api", "yt_dlp", "innertube"]

    @pytest.mark.parametrize(
        "malicious_url",
        [
            "file:///etc/passwd",
            "http://127.0.0.1:8000/watch?v=dQw4w9WgXcQ",
            "http://169.254.169.254/latest/meta-data/",
            "https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ",
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ&pad=" + ("a" * 2100),
        ],
    )
    def test_ssrf_and_oversized_url_rejected(self, malicious_url):
        res = client.post("/api/transcript", json={"url": malicious_url})
        assert res.status_code in (400, 422)

    def test_rate_limiting_middleware_and_payload_size_guard(self, monkeypatch):
        from main import reset_rate_limiter

        reset_rate_limiter()
        monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "2")
        monkeypatch.setenv("RATE_LIMIT_WINDOW_SECONDS", "60")
        try:
            # First two requests allowed (even if they fail validation with 400)
            r1 = client.post(
                "/api/transcript",
                headers={"X-Forwarded-For": "203.0.113.9"},
                json={"url": "invalid-1"},
            )
            r2 = client.post(
                "/api/transcript",
                headers={"X-Forwarded-For": "203.0.113.9"},
                json={"url": "invalid-2"},
            )
            r3 = client.post(
                "/api/transcript",
                headers={"X-Forwarded-For": "203.0.113.9"},
                json={"url": "invalid-3"},
            )
            assert r1.status_code == 400
            assert r2.status_code == 400
            assert r3.status_code == 429
            assert r3.json()["detail"]["error_code"] == "RATE_LIMIT_EXCEEDED"
            assert "Retry-After" in r3.headers

            # Oversized body check (Content-Length > MAX_REQUEST_BODY_BYTES)
            monkeypatch.setenv("MAX_REQUEST_BODY_BYTES", "1024")
            r_big = client.post(
                "/api/study/deck",
                json={"url": "a" * 1800},
            )
            assert r_big.status_code == 413
            assert r_big.json()["detail"]["error_code"] == "PAYLOAD_TOO_LARGE"
        finally:
            reset_rate_limiter()


class TestMultiProxyRotationAndCookies:
    def test_comma_separated_proxy_rotation_recovers_from_bot_and_ip_blocks(self, monkeypatch):
        from youtube_transcript_api._errors import IpBlocked

        monkeypatch.setenv(
            "YOUTUBE_PROXY_URL",
            "http://u:p@10.0.0.1:8000, http://u:p@10.0.0.2:8000, http://u:p@10.0.0.3:8000, http://u:p@10.0.0.4:8000",
        )
        monkeypatch.delenv("WEBSHARE_PROXY_USERNAME", raising=False)
        monkeypatch.delenv("WEBSHARE_PROXY_PASSWORD", raising=False)

        attempted_proxies = []

        def fake_tier1(video_id, lang, translate_to=None, client=None, proxy_override=None):
            attempted_proxies.append(proxy_override)
            if len(attempted_proxies) == 1:
                raise IpBlocked(video_id)
            if len(attempted_proxies) == 2:
                raise RuntimeError("Sign in to confirm you're not a bot")
            return (
                "English",
                "en",
                False,
                [],
                [TranscriptSegment(text="Proxy rotation succeeded cleanly.", start=0.0, duration=4.0)],
                "youtube-transcript-api",
                [],
                None,
                None,
                [],
                None,
            )

        with (
            patch("services._extract_via_youtube_transcript_api", side_effect=fake_tier1),
            patch(
                "services._extract_via_yt_dlp",
                side_effect=RuntimeError("Sign in to confirm you're not a bot"),
            ),
            patch("services._extract_via_innertube_watch", side_effect=RequestBlocked("dQw4w9WgXcQ")),
            patch("services.fetch_video_metadata", return_value=("Title", "Channel", "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg")) as mock_meta,
        ):
            res = client.post("/api/transcript", json={"url": "dQw4w9WgXcQ"})

        assert res.status_code == 200
        assert len(attempted_proxies) == 3
        assert len(set(attempted_proxies)) == 3
        mock_meta.assert_called_once_with("dQw4w9WgXcQ", proxy_override=attempted_proxies[-1])

    def test_rotation_caps_at_4_proxies_and_maps_to_429(self, monkeypatch):
        monkeypatch.setenv(
            "YOUTUBE_PROXY_URL",
            "http://p1:8000,http://p2:8000,http://p3:8000,http://p4:8000,http://p5:8000",
        )
        attempted = []

        def always_blocked(video_id, lang, translate_to=None, client=None, proxy_override=None):
            attempted.append(proxy_override)
            raise RequestBlocked(video_id)

        with (
            patch("services._extract_via_youtube_transcript_api", side_effect=always_blocked),
            patch("services._extract_via_yt_dlp", side_effect=RuntimeError("HTTP Error 429: Too Many Requests")),
            patch("services._extract_via_innertube_watch", side_effect=RequestBlocked("dQw4w9WgXcQ")),
        ):
            res = client.post("/api/transcript", json={"url": "dQw4w9WgXcQ"})

        assert res.status_code == 429
        assert res.json()["detail"]["error_code"] == "RATE_LIMITED"
        assert len(attempted) == 4
        assert len(set(attempted)) == 4

    def test_ytdlp_receives_proxy_source_address_none_and_cookies_file(self, monkeypatch):
        import base64
        import os

        cookie_text = "# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tPREF\ttz=UTC\n"
        cookie_b64 = base64.b64encode(cookie_text.encode("utf-8")).decode("ascii")
        monkeypatch.setenv("YOUTUBE_PROXY_URL", "http://u:p@9.9.9.9:8080")
        monkeypatch.delenv("YOUTUBE_COOKIES_TXT", raising=False)
        monkeypatch.setenv("YOUTUBE_COOKIES_B64", cookie_b64)

        from services import _extract_via_yt_dlp, resolve_ytdlp_cookiefile

        cookie_path = resolve_ytdlp_cookiefile()
        assert cookie_path is not None
        assert os.path.exists(cookie_path)
        with open(cookie_path, "r", encoding="utf-8") as fh:
            assert ".youtube.com" in fh.read()

        captured_opts = {}

        class _FakeYdl:
            def __init__(self, opts):
                captured_opts.update(opts)

            def __enter__(self):
                return self

            def __exit__(self, exc_type, exc, tb):
                return False

            def extract_info(self, url, download=False):
                return {
                    "subtitles": {
                        "en": [
                            {
                                "ext": "json3",
                                "name": "English",
                                "url": "https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ",
                            }
                        ]
                    },
                    "automatic_captions": {},
                }

        fake_sub_resp = MagicMock()
        fake_sub_resp.status_code = 200
        fake_sub_resp.json.return_value = {
            "events": [{"tStartMs": 0, "dDurationMs": 2000, "segs": [{"utf8": "Hello cookies"}]}]
        }

        with (
            patch("services.yt_dlp.YoutubeDL", side_effect=lambda opts: _FakeYdl(opts)),
            patch("services.requests.get", return_value=fake_sub_resp) as mock_req_get,
        ):
            _extract_via_yt_dlp("dQw4w9WgXcQ", "en", proxy_override="http://u:p@9.9.9.9:8080")

        assert captured_opts["proxy"] == "http://u:p@9.9.9.9:8080"
        assert captured_opts["source_address"] is None
        assert captured_opts["cookiefile"] == cookie_path
        mock_req_get.assert_called_once()
        assert mock_req_get.call_args.kwargs["proxies"] == {
            "http": "http://u:p@9.9.9.9:8080",
            "https": "http://u:p@9.9.9.9:8080",
        }







