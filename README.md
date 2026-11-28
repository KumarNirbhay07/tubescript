# TubeScript

Full-stack YouTube Transcript Studio built with **FastAPI** (`youtube-transcript-api>=1.0.0` + `yt-dlp` + Innertube 3-tier resilient pipeline) and **Next.js (App Router) + Tailwind CSS**.

## Quick Start on Windows (PowerShell 5.1+)

Run both backend (port `8000`) and frontend (port `3000`) with a single script:

```powershell
.\start.ps1
```

Or run them manually in two separate PowerShell terminals (avoiding `&&` for PowerShell 5.1 compatibility):

### 1. Backend (`backend/`)

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

Run backend tests:

```powershell
cd backend
.\.venv\Scripts\pytest -v
```

### 2. Frontend (`frontend/`)

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000`.

## Features

- **3-Tier Extraction Pipeline**:
  1. `youtube-transcript-api` v1.x instance API (`YouTubeTranscriptApi()`, `.list()`, `.fetch()`, `.to_raw_data()`) with optional `YOUTUBE_PROXY_URL` / Webshare proxy config.
  2. `yt-dlp` subtitle extraction (`writesubtitles` / `writeautomaticsub`, zero video download).
  3. Direct YouTube watch-page / Innertube `captionTracks` fallback with rotating User-Agent headers.
- **1-Hour In-Memory TTL Cache** + **oEmbed Video Metadata** (title, channel, thumbnail).
- **Pure-Python NLP Insights**: Speaking pace (`WPM`), top 10 keywords, and top 5 timestamped extractive key takeaways.
- **Interactive Transcript Workspace**: Clickable timestamps, Auto-Sync active line scrolling, Timestamped vs Clean Paragraph views, Starred Lecture Highlights + `.md` highlight export, 4 Pro AI Prompt presets, Local History drawer (last 15 transcripts), real-time search (`/` to focus, `Esc` to clear), and `.txt` / `.srt` / `.md` / `.json` export.

## Deployment

- **Backend (Render / Docker)**: Use `render.yaml` or `backend/Dockerfile`.
- **Frontend (Vercel)**: Set Root Directory to `frontend` and configure `NEXT_PUBLIC_API_URL` to your deployed backend URL.
