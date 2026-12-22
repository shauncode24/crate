# Crate

Turn a messy list of songs into a Spotify playlist: paste text, let Gemini
extract the songs, review the Spotify matches, and save.

- `frontend/`: React + Vite single-page app (Spotify PKCE login)
- `backend/`: FastAPI service (LLM extraction, Spotify matching, duplicate check)

## Setup

1. Copy `.env.example` to `.env.development` in the repository root and fill it in.
2. In the Spotify developer dashboard, add your redirect URI
   (`http://127.0.0.1:5173/callback` for local development).

Backend (Python 3.11+):

```sh
cd backend
pip install -r requirements.txt
uvicorn src.main:app --reload --port 8000
```

Frontend (Node 22+):

```sh
cd frontend
npm install
npm run dev
```

Open http://127.0.0.1:5173.

## Checks

```sh
cd backend  && pip install -r requirements-dev.txt && python -m pytest tests
cd frontend && npm run lint && npm test && npm run build
```

## Configuration

| Variable | Used by | Default |
|---|---|---|
| `VITE_SPOTIFY_CLIENT_ID` | frontend | required |
| `VITE_SPOTIFY_REDIRECT_URI` | frontend | required |
| `VITE_API_BASE` | frontend | `http://localhost:8000` |
| `GEMINI_API_KEY` | backend | required for extraction |
| `GEMINI_MODEL` | backend | `gemini-3-flash-preview` |
| `ALLOWED_ORIGINS` | backend | local Vite origins |
| `LLM_RATE_LIMIT` | backend | 20 extractions per minute per client |
| `RATE_LIMIT` | backend | 120 requests per minute per client |
| `ENABLE_DEBUG_ENDPOINTS` | backend | off; enables the cache routes and 429 simulation |

## Deployment notes

- `frontend/vercel.json` covers the single-page app. The backend needs its own
  host; run it as **one process** (cache and rate limits are held in memory).
- Behind a reverse proxy, start uvicorn with `--proxy-headers`.
