# TubeScript — Full-Stack YouTube Transcript & Study Intelligence Studio

![Version](https://img.shields.io/badge/version-2.0.0-e11d48?style=flat-square)
![Backend](https://img.shields.io/badge/FastAPI-Python_3.12+-009688?style=flat-square&logo=fastapi&logoColor=white)
![Frontend](https://img.shields.io/badge/Next.js_16-React_19-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind_CSS-v4-38bdf8?style=flat-square&logo=tailwindcss&logoColor=white)
![License](https://img.shields.io/badge/Cost-%240_Core_Architecture-10b981?style=flat-square)

**TubeScript** turns any YouTube video or playlist into an interactive, bilingual, active-recall study workspace — engineered with a **3-tier anti-429 fallback extractor**, **multilingual Hindi/Hinglish/English NLP analytics**, **interactive Lecture Timeline**, **Anki flashcards & MCQ quizzes**, **Notion/PDF/PNG Quote Card exports**, **BYOK streaming AI Copilot**, and a **Developer API Playground**.

---

## Architecture Overview

```mermaid
flowchart LR
    UI["Next.js 16 + Tailwind v4<br/>Workspace & /developers"] -->|"REST + SSE + X-AI-Api-Key"| MW["FastAPI Middleware<br/>IP Rate Limit · Size Guard · SSRF"]

    MW --> Cache["In-Memory TTL Cache<br/>1h (video_id, lang, translate_to)"]
    Cache -->|"Miss"| T1["Tier 1: youtube-transcript-api v1.x<br/>Proxy / Webshare Support"]
    T1 -->|"Fallback"| T2["Tier 2: yt-dlp Python API<br/>Subtitles Only (No Video)"]
    T2 -->|"Fallback"| T3["Tier 3: Direct Watch / Innertube<br/>Rotating User-Agents"]

    T1 & T2 & T3 --> NLP["NLP & Study Engines ($0 Cost)<br/>Takeaways · Auto-Chapters · 24-Bin Timeline<br/>Study Radar · Cloze/MCQ Anki Deck"]
    MW -->|"BYOK Streaming SSE"| AI["AI Studio Service<br/>Gemini · Groq · OpenAI"]
```

---

## Key Capabilities

| Area | Features Implemented |
| :--- | :--- |
| **3-Tier Resilient Extraction** | Primary `youtube-transcript-api` v1.x instance API + `yt-dlp` subtitle extraction + direct Innertube/watch-page fallback + 1-hour TTL cache + YouTube oEmbed metadata. |
| **Multilingual NLP & Chapters** | Unicode tokenizer (Devanagari, Hinglish, Latin) with Hindi/English stopwords, 5-bucket full-video takeaways, algorithmic topic-shift + official chapter parsing. |
| **Bilingual & Zen Reader** | Synchronized row-by-row Dual Language comparison view (native YouTube caption translation), bilingual `.txt`/`.srt`/`.md` exports, font-size & distraction-free Zen Reader. |
| **Interactive Lecture Timeline** | 24-bin speaking pace (`WPM`) + information density chart under the player with bookmark stars, live search match spikes, and clickable scrubber playhead. |
| **Study Radar & Anki Flashcards** | Zero-cost extraction of technical entities, questions, complexity/metrics, and definitions; deterministic Cloze & Concept cards, interactive MCQ quiz, and Anki `.csv`/`.tsv` export. |
| **Playlist & Batch Processing** | Resolve any YouTube playlist (capped safely at 15 videos) with concurrent 3-worker extraction, live SSE job streaming, item retry, and merged `.md` / `.zip` bundle download. |
| **BYOK AI Copilot** | Streaming SSE Cornell Notes, Exam Cheatsheets, Code/Formula Extraction, ELI5 summaries, and multi-turn transcript Q&A using user-supplied Gemini, Groq, or OpenAI keys (`sessionStorage` only). |
| **Portfolio & UX Polish** | **Command Palette (`Ctrl+K` / `⌘K`)**, **Timestamped Notes Scratchpad (`Alt+T`)**, **Keyboard Shortcuts (`?`, `/`, `J`/`K`, `B`)**, **HTML5 Canvas PNG Quote Cards**, **Notion YAML Markdown**, **Black-on-White Print PDF**, and `/developers` API Playground. |

---

## Quick Start

### Option A: One-Command Launch on Windows (PowerShell 5.1+)

```powershell
.\start.ps1
```

This launches FastAPI on `http://127.0.0.1:8000` and Next.js on `http://localhost:3000`.

### Option B: Manual Setup

#### 1. Backend (`backend/`)

**Windows PowerShell** (run statements separately or joined with `;` — never `&&` in PS 5.1):

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

**macOS / Linux:**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

Run backend tests:

```powershell
cd backend
.\.venv\Scripts\python -m pytest -v
```

#### 2. Frontend (`frontend/`)

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

Verify frontend quality checks:

```powershell
cd frontend
npm run lint
npx tsc --noEmit
npm run build
```

Open **`http://localhost:3000`** (workspace), **`http://localhost:3000/developers`** (API Playground), and **`http://127.0.0.1:8000/docs`** (Swagger UI).

---

## REST & SSE API Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service status, version (`2.0.0`), uptime, TTL cache stats, and active extractor tiers. |
| `POST` | `/api/transcript` | Extract transcript + multilingual NLP insights, auto-chapters, Study Radar, and timeline analytics. |
| `POST` | `/api/transcript/translate` | Extract + translate transcript captions into target ISO language (`translate_to`). |
| `GET` | `/api/export` | Download transcript as `txt`, `srt`, `md`, `notion_md` (YAML frontmatter + embed), or `json`. |
| `POST` | `/api/playlist/resolve` | Resolve YouTube playlist metadata & video list (capped at 15 videos). |
| `POST` | `/api/batch/extract` | Start concurrent batch extraction job across multiple video URLs/IDs. |
| `GET` | `/api/batch/{job_id}/events` | Stream real-time per-item extraction progress over Server-Sent Events (SSE). |
| `POST` | `/api/batch/export` | Export completed batch transcripts as a combined Markdown book or `.zip` archive. |
| `POST` | `/api/analyze/radar` | Run zero-cost Study Radar heuristic extraction (`tech_entities`, `questions`, `metrics`, `definitions`). |
| `POST` | `/api/study/deck` | Generate Cloze/Concept flashcards and an interactive multiple-choice quiz. |
| `POST` | `/api/study/export-anki` | Download valid Anki-importable `.csv` or `.tsv` deck. |
| `POST` | `/api/ai/generate` | Stream structured AI study presets grounded in transcript timestamps (BYOK `X-AI-Api-Key`). |
| `POST` | `/api/ai/chat` | Multi-turn streaming Q&A chat grounded in transcript citations (BYOK `X-AI-Api-Key`). |

Interactive docs: `/docs` (Swagger UI) · `/redoc` (ReDoc) · `/openapi.json` (Schema).

---

## Environment Variables

### Backend (`backend/.env.example`)
- `CORS_ORIGINS`: Comma-separated allowed origins (default `http://localhost:3000,http://127.0.0.1:3000`).
- `RATE_LIMIT_PER_MINUTE` / `RATE_LIMIT_WINDOW_SECONDS`: Sliding-window IP rate limit on extraction/batch/AI endpoints (default `60` req / `60`s).
- `MAX_REQUEST_BODY_BYTES`: Maximum request payload limit in bytes (default `5242880`).
- `YOUTUBE_PROXY_URL`, `YOUTUBE_HTTP_PROXY`, `YOUTUBE_HTTPS_PROXY`, `WEBSHARE_PROXY_USERNAME`, `WEBSHARE_PROXY_PASSWORD`: Optional residential proxy configuration for bypassing YouTube cloud IP blocks.
- `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`: Optional server fallbacks (leave empty for pure zero-cost BYOK mode).

### Frontend (`frontend/.env.example`)
- `NEXT_PUBLIC_API_URL`: FastAPI backend base URL (default `http://localhost:8000`).

---

## Deployment

- **Backend on Render (Docker):**
  1. Connect this repository in Render and pick **Blueprint** (`render.yaml`) or create a Docker Web Service pointing to `backend/Dockerfile`.
  2. Configure `CORS_ORIGINS` with your deployed Vercel domain (`https://your-app.vercel.app`) and optional proxy environment variables.
  3. Health check path is pre-configured to `/api/health`.
- **Frontend on Vercel:**
  1. Import this repository in Vercel and set **Root Directory** to `frontend`.
  2. Set environment variable `NEXT_PUBLIC_API_URL` to your deployed Render backend URL (no trailing slash).
  3. Deploy — Vercel automatically builds Next.js App Router routes `/` and `/developers`.
