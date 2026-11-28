import json
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from youtube_transcript_api._errors import (
    IpBlocked,
    NoTranscriptFound,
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

client = TestClient(app)


@pytest.fixture(autouse=True)
def reset_cache_and_oembed():
    clear_transcript_cache()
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
        assert res.json() == {"status": "ok"}

    def test_fetch_transcript_primary_and_nlp_and_cache(self):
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
        assert len(body["key_takeaways"]) > 0
        assert "start" in body["key_takeaways"][0]

        # Second call hits TTL cache
        assert res2.status_code == 200
        assert res2.json()["cached"] is True
        mock_api.list.assert_called_once_with("dQw4w9WgXcQ")

    def test_fallback_tier2_yt_dlp(self):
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
                    text="Fallback extraction via yt-dlp succeeded cleanly.",
                    start=0.0,
                    duration=3.0,
                )
            ],
            "yt-dlp",
            {},
        )

        with (
            patch("services.create_transcript_client", return_value=mock_api),
            patch("services._extract_via_yt_dlp", return_value=ytdlp_result) as mock_ytdlp,
        ):
            res = client.post("/api/transcript", json={"url": "dQw4w9WgXcQ"})

        assert res.status_code == 200
        assert res.json()["source_engine"] == "yt-dlp"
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
                    text="Direct watch page captionTracks fallback worked.",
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
            assert parsed["source_engine"] == "youtube-transcript-api"
        elif clean_fmt == "md":
            assert "# Neural Networks Explained" in res.text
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
