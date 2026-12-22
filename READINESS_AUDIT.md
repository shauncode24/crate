# Crate: Non-UI Readiness Audit

> A snapshot from before the later improvement phases. Section 9 lists what changed since.

Audit date: 2026-12-23. Audited commit: `8b3c724`. Line numbers in sections 3 and 4 refer to that commit, before any fix.

## 1. Overall completion estimate: about 60% (excluding UI)

The main flow (log in, extract with Gemini, search Spotify, score, review, write playlist) is wired end to end. It is not production-ready:

- Track selection is wrong in common cases (B1 to B4).
- Spotify removed the endpoints used to read and write playlists, and the `popularity` field used for scoring.
- There are no tests, lint fails, and the backend has no rate limiting, writes its Gemini key to the log, and can hang a stream.

The figure is a judgement, not a measurement: roughly, features 75%, reliability 50%, security and operations 30%, tests 0%.

## 2. Feature status

| Feature | Status | Evidence / blocker |
|---|---|---|
| Spotify PKCE login and token refresh | Partial | `frontend/src/auth/spotifyAuth.js`: no `state`, corrupt storage crashes, failed refresh keeps dead tokens |
| LLM song extraction and playlist naming | Partial | `backend/src/extraction/llm_fallback.py`: key in URL, timeouts become HTTP 500 |
| Spotify search and query ladder | Partial | `spotify_resolver.py:157-173` stops at the first non-empty rung |
| Scoring and bucketing | Broken | `scorer.py`, `matcher.py` (B1 to B4) |
| Concurrency and 429 backoff | Partial | `concurrency.py`: unbounded waits, network errors not handled |
| Match cache | Partial | `match_cache.py`: no TTL or size limit, caches failures |
| Duplicate detection | Partial | `duplicates.py`: ignores artist, drops non-Latin titles, failure hidden from user |
| Manual search (review tracks) | Partial | Free text is compared with the title only |
| Manual search (not-found tracks) | Missing | Help guide promises it; `dryRunPreview.jsx` only lists them |
| Playlist create and append | Broken | Uses endpoints Spotify removed |
| Retry failed tracks | Broken | Track URIs are lost (B8) |
| Import report | Partial | Miscounts skipped-as-existing tracks (B9) |
| Run metrics | Partial | Computed, never displayed |
| Rate limiting, health check, env validation | Missing | `main.py` |
| Tests, CI | Missing | No test files or workflow |

## 3. Broken or stubbed implementations

| ID | Where | Problem |
|---|---|---|
| B1 | `spotify_resolver.py:80-81` vs `scorer.py:235-236` | Resolver returns `isLive`/`isRemix`; scorer reads `is_live`/`is_remix`. The live/remix penalty never applies. |
| B2 | `scorer.py:62-64`, `matcher.py:16` | An exact title alone scores 0.60, the auto-accept threshold. Any artist is accepted. |
| B3 | `scorer.py:64,233` | Spotify no longer returns `popularity`, so 20% of the score is always 0. |
| B4 | `scorer.py:70-85` | "Song - Remastered 2011" scores far below a cover titled "Song". |
| B5 | `spotify_resolver.py:39-53` | Substring keywords: "Alive" counts as live, "Meditation" as an edit. |
| B6 | `useImportPipeline.js:10,142,249` | `/playlists/{id}/tracks` and `/users/{id}/playlists` were removed; also `resolveApi.js:143`. |
| B7 | `resolve_router.py:116,201-204` | Only `RuntimeError` is caught. A network timeout fails the batch, and on the stream endpoint the response never ends. |
| B8 | `resolveApi.js:261-274`, `useImportPipeline.js:280` | Report items have no `uri`, so retry sends `undefined`. |
| B9 | `useImportPipeline.js:223`, `resolveApi.js:253-278` | Tracks filtered as already present are reported as added and shift chunk numbering. |
| B10 | `resolveApi.js:171` | A network error is never retried and 429 is not handled. |
| B11 | `useImportPipeline.js:98` | Input line *i* is assigned to song *i*, which is wrong for paragraphs or multi-song lines. |
| B12 | `resolve_router.py:62` | More than 100 songs returns 422 and the UI cannot show the reason. |
| B13 | `useImportPipeline.js:61-76` | Reset keeps the selected playlist, so the next import appends to the previous one. |
| B14 | `ReviewTrackSection.jsx:40-70` | Hooks are called after an early return. |
| B15 | `useImportPipeline.js:205-213` | A failed duplicate check silently continues as if nothing was a duplicate. |

Reproduction of B1, B2 and B4 against the original scorer:

```
"Bohemian Rhapsody" / Queen -> auto: cover band 0.60 beats Queen's remaster 0.51
"Yellow" / Coldplay         -> auto: "Yellow" by an unrelated artist, 0.60
"Hello" / (no artist)       -> live and sped-up versions receive no penalty
```

## 4. Dead or disconnected wiring

- `components/importPipeline.jsx` (1406 lines): superseded by `pages/ImportPage.jsx`; still imported by `App.jsx` but never rendered. Its CSS is still used.
- `components/songsInput.jsx`, `components/resolverPlayground.jsx`: imported, never rendered.
- `GET`/`DELETE /api/resolve/cache` and `simulate429At`, `fault_injection.py`: used only by the unrendered playground. The cache routes have no authentication.
- `components/import/report/MetricsDashboard.jsx`: never rendered, so `runMetrics` and `sessionLogs` are unused.
- `extraction/mockSongs.json` with `USE_MOCK = false`.
- `ALLOWED_ORIGINS` is read but missing from `.env.example`.
- `frontend/deps/` looks like a stray Vite cache; `brain/` holds an empty tool folder.
- `pyproject.toml` and `requirements.txt` duplicate unpinned dependencies.

## 5. Verification results (before fixes)

| Check | Result |
|---|---|
| `npm run build` | Pass. One warning: ineffective dynamic import of `spotifyAuth.js`. |
| `npm run lint` | **Fail: 59 errors, 2 warnings.** Mostly unused `React` imports; also the hook-order errors in B14. |
| Typecheck | None configured (plain JavaScript; `mypy` not installed). |
| Frontend tests | None. |
| Backend import | Pass (Python 3.14.2). |
| Backend tests | None. |
| Backend lint | `ruff` not installed. |

### Security and operations gaps

- **Gemini API key is written to `backend/dev.log`** (122 lines contain `key=`), because the key is in the URL and `httpx` logs URLs. The file is git-ignored. Rotate the key anyway and delete the log.
- Upstream error bodies are returned to the browser.
- `/api/parse/llm` and `/api/resolve/check-duplicates` are unauthenticated and unthrottled, so anyone who can reach them can spend your Gemini quota.
- No log rotation; `httpx` client never closed; no health endpoint.
- No database, so no migrations are needed. The cache is per process.

## 6. Remaining work

**Must fix before launch**
1. Matching (B1 to B5).
2. Spotify endpoint migration (B6).
3. Commit, retry and report correctness (B8 to B10, B13).
4. Stream hang and network errors (B7).
5. Gemini key leak, unauthenticated routes, rate limiting.
6. Rotate the Gemini key (owner).

**Should fix**
- B11, B12, B14, B15; cache limits; env validation; health check; tests; lint; setup README.

**Nice to have**
- CI, persistent cache, pinned dependencies, delete dead code, show run metrics.

## 7. Implementation plan

| Phase | Layer and files | Verify by | Depends on |
|---|---|---|---|
| 1. Matching | Backend `resolution/{scorer,matcher,spotify_resolver}.py`, `matchConfig.js` | Unit tests for the cases in section 3 | none |
| 2. Spotify migration | Frontend new `api/spotifyApi.js`, pipeline hook | Build; manual import into a test playlist | none |
| 3. Commit and report | `resolveApi.js`, new `lib/report.js`, hook | `node --test` | 2 |
| 4. Backend reliability and security | routers, cache, concurrency, extraction, duplicates, `main.py` | `pytest` | 1 |
| 5. Lint | ESLint config and offending files | `npm run lint` clean | 3 |
| 6. Docs and CI | `README.md`, `.env.example`, workflow | Commands in README run | 1 to 5 |

**Owner decisions, not executed automatically**
- Rotate the Gemini key.
- Delete the dead components and debug endpoints, or keep them.
- Choose backend hosting (no deployment config exists).
- Show the run-metrics dashboard or remove it.

**UI work, tracked separately:** manual search for not-found tracks, metrics display, error presentation, large logo asset (1.4 MB), score shown as `0.86` instead of a percentage in alternates.

## Sources for the Spotify changes

- https://developer.spotify.com/documentation/web-api/references/changes/february-2026
- https://developer.spotify.com/documentation/web-api/references/changes/december-2026

## 8. Implementation status (after executing the plan)

Sections 1 to 7 describe the repository before the changes.

| Check | Result |
|---|---|
| `python -m pytest tests` | 26 passed |
| `npm test` | 4 passed |
| `npm run lint` | clean |
| `npm run build` | pass |

**Done:** B1 to B15, the security items in section 5 (except key rotation), rate limiting, health check, startup warning for a missing Gemini key, tests, README, `.env.example`, CI.

**Not verified:** nothing was run against the real Spotify or Gemini APIs, and the UI was not exercised in a browser. Check these by hand:

1. Log in, import a list, and confirm the matches. The new auto-accept threshold (0.80) is tuned on test cases, not on your data.
2. Create a playlist, append to an existing one, and run the duplicate check. The `fields=` filter for playlist items is inferred from Spotify's renamed fields.

**Still open**

- Rotate the Gemini key and delete `backend/dev.log`.
- Decide whether to delete `importPipeline.jsx`, `songsInput.jsx`, `resolverPlayground.jsx`, the debug routes and `fault_injection.py`. Move the `:root` and `.resolve-btn` styles out of `resolverPlayground.css` first, because live screens use them.
- Choose backend hosting.
- UI work listed in section 7, plus showing tracks with status `error` separately from not-found ones.
- The rate limiter and cache are per process; extraction is limited by IP, not authenticated.

Estimated completion, excluding UI: about **85%**. The rest is live verification, hosting and the decisions above.

## 9. Later improvements

| Check | Result |
|---|---|
| `python -m pytest tests` | 54 passed |
| `npm test` | 20 passed |
| `npm run test:e2e` | 11 passed (real frontend and backend, fake Spotify and Gemini) |
| `npm run lint`, `npm run build` | clean |

**Closed since section 8**

- AI routes now require a valid Spotify login, not just a rate limit.
- Gemini was called for real with a few small lists: the request format, extraction and duplicate check work. Answers took 14 to 45 seconds.
- Tidy lists and CSV or M3U files are read without Gemini.
- Manual search for songs that were not found; failed searches are shown separately and can be retried.
- Logo reduced from 1.4 MB to 5 KB; fonts are self-hosted.
- Live screens no longer depend on the old playground styles.
- Security headers for Vercel, tried against the production build; Dockerfile for the backend, built only in CI.

**Still open**

- Rotate the Gemini key, then delete `backend/dev.log` and `backend/dev.log.1`.
- A real Spotify login, import and duplicate check. Everything on the Spotify side has only run against fakes.
- Choose backend hosting.
- Delete the unused files: `importPipeline`, `songsInput`, `resolverPlayground`, `MetricsDashboard`, `ResultChipsGrid`, `ReadyTrackSection`, `mockSongs.json`, the old images, the debug routes and `fault_injection.py`.
