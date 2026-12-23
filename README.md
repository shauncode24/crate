# Crate

Turn any list of songs into a Spotify playlist. Paste text or open a file, check
the matches, and save.

Song lists turn up everywhere: chat messages, blog posts, charts, app exports.
Crate reads them, finds each track on Spotify, asks you about the ones it is not
sure of, and writes the result to a new or existing playlist.

<p align="center">
  <img src="docs/screenshots/review.png" width="720"
       alt="Review screen: one uncertain song with its suggested match and other versions, a song that was not found, and five matched automatically">
</p>

## Features

- **Reads almost anything.** Messy text and paragraphs (with Gemini), numbered or
  one-per-line lists, Shazam and Exportify CSV, M3U playlists.
- **Picks the right version.** Live, remix, karaoke and other variants rank lower
  unless you asked for them.
- **Asks only when unsure.** Listen to a match, choose another version, search by
  hand or skip.
- **Handles duplicates.** The same track is left out; another version or a similar
  title is flagged for you to decide.
- **Keeps your work.** An import in progress survives reloads and expired logins.
- **Reports what happened.** Retry failed songs, fix the missing ones, or download
  the report as CSV.

## Screenshots

| Paste a list | See what happened |
|---|---|
| <img src="docs/screenshots/input.png" alt="Input screen with a messy list of songs pasted in"> | <img src="docs/screenshots/report.png" alt="Report screen: six tracks added and one not found"> |

The screenshots use demo data and placeholder cover art.

## How it works

```mermaid
flowchart LR
    App["Web app<br/>React + Vite"] -->|log in, read and write playlists| Spotify["Spotify Web API"]
    App -->|extract, match, check duplicates| API["Backend<br/>FastAPI"]
    API -->|search tracks| Spotify
    API -->|read messy text| Gemini["Gemini API"]
```

The app logs in to Spotify with PKCE, so there is no client secret. The backend
holds the Gemini key and does the searching and scoring. There is no database.

An import has four steps:

| Step | What happens |
|---|---|
| **Input** | Your text or file becomes a list of title and artist pairs. |
| **Match** | Correct the list, search Spotify and choose the target playlist. |
| **Review** | Settle the uncertain and missing songs, then name the playlist. |
| **Report** | See what was added, skipped, not found or failed. |

## Getting started

### You need

- Python 3.11 or newer
- Node.js 22 or newer
- A Spotify account and an app in the
  [Spotify developer dashboard](https://developer.spotify.com/dashboard)
- A [Gemini API key](https://aistudio.google.com/apikey). Optional if your lists
  are already tidy or come from CSV or M3U files.

### 1. Set up the Spotify app

In the dashboard, create an app and:

1. Add `http://127.0.0.1:5173/callback` as a redirect URI.
2. While the app is in development mode, add the Spotify account of everyone who
   will use it, including your own.

Copy the client ID for the next step.

### 2. Configure

```sh
cp .env.example .env.development
```

Fill in `.env.development` in the repository root. The frontend and the backend
both read it.

```ini
VITE_SPOTIFY_CLIENT_ID=your_client_id
VITE_SPOTIFY_REDIRECT_URI=http://127.0.0.1:5173/callback
VITE_API_BASE=http://127.0.0.1:8000
GEMINI_API_KEY=your_gemini_api_key
```

### 3. Start the backend

```sh
cd backend
python -m venv .venv
source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn src.main:app --reload --port 8000
```

### 4. Start the frontend

In a second terminal:

```sh
cd frontend
npm install
npm run dev
```

Open **http://127.0.0.1:5173**. Use that address rather than `localhost`: Spotify
returns to the redirect URI, and the login only works if both match.

## Using Crate

Paste something like this, or drop a file onto the input box:

```text
1. Bohemian Rhapsody - Queen
2. Yellow by Coldplay
and that Adele song, Hello
```

Pasted text goes to Gemini, which can take up to a minute. If your text is already
one song per line, choose **Read it without AI** when it appears. CSV files with
title and artist columns, and M3U playlists, are read in the browser directly.

| Shortcut | Where | Action |
|---|---|---|
| `Ctrl`/`Cmd` + `Enter` | Input | Extract songs |
| `Enter` | Review | Confirm the match |
| `1` to `9` | Review | Choose another version |
| `S` | Review | Skip the song |
| `F` | Review | Search by hand |
| `←` `→` | Review | Move between songs |

Limits: 20,000 characters of pasted text, 1,000 songs per list, 5 MB per file.

## How matching works

1. **Extract** ([`extraction/`](backend/src/extraction/)). Gemini returns title and
   artist pairs. If it is unavailable, one-song-per-line lists are parsed without it.
2. **Search** ([`spotify_resolver.py`](backend/src/resolution/spotify_resolver.py)).
   Up to three queries per song, from strict to loose, stopping at a confident
   match. Five songs are searched at a time; if Spotify throttles one, all pause.
3. **Score** ([`scorer.py`](backend/src/resolution/scorer.py)). A weighted score
   from title, artist and Spotify's own ranking. Unrequested variants lose points,
   and lists written as "Artist - Title" are understood too.
4. **Sort** ([`matcher.py`](backend/src/resolution/matcher.py)):

   | Score | Result |
   |---|---|
   | 0.80 and up | Accepted |
   | 0.50 to 0.79 | Shown for review |
   | Below 0.50 | Not found |

   A strong title cannot hide a wrong artist: that song goes to review.
5. **Duplicates** ([`duplicates.py`](backend/src/resolution/duplicates.py)). Same
   track, then same song in another version, then similar titles, which Gemini
   judges in one request.

What finally happens to each song is decided in one place,
[`review.js`](frontend/src/lib/review.js), shared by the review screen, the import
and the report.

## Configuration

| Variable | Used by | Default | Purpose |
|---|---|---|---|
| `VITE_SPOTIFY_CLIENT_ID` | frontend | required | Spotify app client ID |
| `VITE_SPOTIFY_REDIRECT_URI` | frontend | required | Must match the dashboard exactly |
| `VITE_API_BASE` | frontend | `http://localhost:8000` | Backend address |
| `GEMINI_API_KEY` | backend | none | Needed to read messy text |
| `GEMINI_MODEL` | backend | `gemini-3-flash-preview` | Model to call |
| `ALLOWED_ORIGINS` | backend | local Vite origins | Comma-separated CORS origins |
| `LLM_RATE_LIMIT` | backend | `20` | Extractions per minute per client |
| `RATE_LIMIT` | backend | `120` | Other requests per minute per client |
| `FORWARDED_ALLOW_IPS` | backend | `127.0.0.1` | Your reverse proxy's address |

The backend reads `.env.development`, then `.env`; real environment variables win.
`FORWARDED_ALLOW_IPS` is read by uvicorn itself, so set it in the process
environment rather than in a file. `VITE_` variables are built into the frontend,
so set them before `npm run build`, and never put a secret in one.

## API

| Method and path | Login | Purpose |
|---|---|---|
| `GET /api/health` | none | Status, and whether a Gemini key is set |
| `POST /api/parse/llm` | verified | Extract songs with Gemini |
| `POST /api/parse/basic` | none | Extract songs from a tidy list, without AI |
| `POST /api/resolve` | token | Match up to 100 songs on Spotify |
| `POST /api/resolve/stream` | token | The same, with NDJSON progress events |
| `POST /api/resolve/check-duplicates` | verified | Compare matches with a playlist |

Login is a Spotify access token in `Authorization: Bearer <token>`. "Verified"
routes check it with Spotify first, because they spend your Gemini quota; the
others pass it on to the search. With the backend running, interactive docs are at
http://127.0.0.1:8000/docs.

## Project structure

```text
docs/screenshots/    images used in this README
backend/
  src/
    main.py          app, CORS, rate limiting
    auth.py          Spotify login check
    gemini.py        the only Gemini client
    extraction/      text to songs, and the prompt
    resolution/      search, scoring, caching, duplicates
  tests/             pytest suite and a fake-upstream server
  Dockerfile
frontend/
  src/
    api/             backend and Spotify clients
    auth/            PKCE login and token refresh
    components/      UI, grouped by area
    lib/             pure logic: review plan, report, file import
    pages/
  tests/             unit tests (node --test)
  e2e/               Playwright browser tests
```

## Testing

```sh
# Backend
cd backend
pip install -r requirements-dev.txt
python -m pytest tests

# Frontend
cd frontend
npm run lint
npm test
npm run build

# Browser tests (activate the backend's virtual environment first)
cd frontend
npx playwright install chromium
npm run test:e2e
```

The browser tests start the real frontend and backend on ports 5287 and 8099. Only
Spotify and Gemini are faked, so they need no keys. CI runs all of the above and
builds the Docker image on every pull request.

To work on the app without a Gemini key, start the backend with
`python -m tests.fake_server 8000` instead of uvicorn. It also fakes Spotify search
with a handful of songs, so saving those results to a real playlist will not work.

## Deployment

### Frontend

[`vercel.json`](frontend/vercel.json) sets up routing and security headers for
Vercel. Use `frontend/` as the project root, set the three `VITE_` variables, and
add `https://your-domain/callback` to the Spotify dashboard.

### Backend

```sh
docker build -t crate-backend backend
docker run -p 8000:8000 \
  -e GEMINI_API_KEY=your_key \
  -e ALLOWED_ORIGINS=https://your-domain \
  crate-backend
```

- Serve it over **HTTPS**, or the browser will block it.
- Run **one instance**: the cache and rate limits are held in memory.
- Behind a reverse proxy, set `FORWARDED_ALLOW_IPS` to the proxy's address.
  Without it every visitor shares one rate limit; with `*`, visitors can fake
  their address to avoid it.
- The container listens on `PORT` (default `8000`).

## Data and privacy

- Pasted text, and titles being compared as duplicates, are sent to Gemini.
- Spotify tokens, the import in progress (up to 7 days) and recent imports stay in
  your browser. Logging out clears them.
- Backend logs include song titles. Locally they also go to `backend/dev.log`,
  capped at about 6 MB.

## Troubleshooting

| Problem | Check |
|---|---|
| Spotify rejects the redirect URI | The dashboard and `VITE_SPOTIFY_REDIRECT_URI` must match exactly. |
| Login is lost on return | Open the app at `127.0.0.1`, not `localhost`. |
| "This Spotify account is not allowed" | Add the account to the app in the Spotify dashboard. |
| "Could not connect" | The backend is running, `VITE_API_BASE` points to it, and `ALLOWED_ORIGINS` includes the app's address. |
| Messy text is not read | `GEMINI_API_KEY` is set. `/api/health` reports `llmConfigured`. |
| Browser tests report a missing executable | Run `npx playwright install chromium`. |
