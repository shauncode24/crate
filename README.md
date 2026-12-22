# Crate

Turn any list of songs into a Spotify playlist: paste text or open a file, check
the matches, and save.

- Reads messy text with Gemini, and tidy lists, CSV (Shazam, Exportify) and M3U without AI
- Finds the right version of each song and asks only when it is unsure
- Lets you listen, pick another version, search by hand, skip, and fix what was not found
- Leaves out songs that are already in the playlist or repeated in the list
- Keeps your progress through reloads and expired logins

`frontend/` is a React + Vite single-page app that logs in to Spotify with PKCE.
`backend/` is a FastAPI service for extraction, matching and duplicate checks.

## Setup

1. Copy `.env.example` to `.env.development` in the repository root and fill it in.
2. In the Spotify developer dashboard, add your redirect URI
   (`http://127.0.0.1:5173/callback` for local development). While the app is in
   development mode, also add every user's Spotify account there.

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

Open http://127.0.0.1:5173. Use that address rather than `localhost`: Spotify
returns to the redirect URI, and the login only works if both match.

## Checks

```sh
cd backend  && pip install -r requirements-dev.txt && python -m pytest tests
cd frontend && npm run lint && npm test && npm run build
cd frontend && npx playwright install chromium && npm run test:e2e
```

The browser tests start the real frontend and backend. Only Spotify and Gemini
are faked (`backend/tests/fake_server.py`, `frontend/e2e/fixtures.js`), so they
need no keys. To try the app by hand without a Gemini key, run
`python -m tests.fake_server 8000` in `backend/`.

## How matching works

1. **Extract** (`backend/src/extraction/`): Gemini returns title and artist pairs.
   If it is unavailable, one-song-per-line lists are parsed without it.
2. **Search** (`resolution/spotify_resolver.py`): up to three queries per song, from
   strict to loose, stopping at a confident match. Five songs at a time; if Spotify
   throttles one search, all of them pause.
3. **Score** (`scorer.py`): title, artist and Spotify's own ranking. Live, remix and
   similar versions lose points unless you asked for them. "Artist - Title" is
   understood too.
4. **Sort** (`matcher.py`): 0.80 and up is accepted, 0.50 and up is shown for review,
   anything lower counts as not found.
5. **Duplicates** (`duplicates.py`): same track, then same song in another version,
   then similar titles, which Gemini judges in one request.

What happens to each song is decided in one place, `frontend/src/lib/review.js`,
which the review screen, the import and the report all use.

## Configuration

| Variable | Used by | Default |
|---|---|---|
| `VITE_SPOTIFY_CLIENT_ID` | frontend | required |
| `VITE_SPOTIFY_REDIRECT_URI` | frontend | required |
| `VITE_API_BASE` | frontend | `http://localhost:8000` |
| `GEMINI_API_KEY` | backend | needed for messy text |
| `GEMINI_MODEL` | backend | `gemini-3-flash-preview` |
| `ALLOWED_ORIGINS` | backend | local Vite origins |
| `LLM_RATE_LIMIT` | backend | 20 extractions per minute per client |
| `RATE_LIMIT` | backend | 120 requests per minute per client |
| `FORWARDED_ALLOW_IPS` | backend | `127.0.0.1`; address of your reverse proxy (set it in the process environment, not `.env`) |
| `ENABLE_DEBUG_ENDPOINTS` | backend | off; enables the cache routes and 429 simulation |

## Deployment

- **Frontend:** `frontend/vercel.json` covers routing and security headers on Vercel.
  The backend must use HTTPS, or the browser will block it.
- **Backend:** `docker build -t crate-backend backend`, then run it with
  `GEMINI_API_KEY` and `ALLOWED_ORIGINS` set. It listens on `PORT` (8000). Run **one
  instance**: the cache and rate limits are held in memory.
- **Reverse proxy:** set `FORWARDED_ALLOW_IPS` to the proxy's address. Without it every
  visitor shares one rate limit; with `*`, visitors can fake their address to avoid it.
