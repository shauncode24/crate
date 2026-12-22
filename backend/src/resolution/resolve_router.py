"""
resolve_router.py — Phase 4-8 HTTP surface

POST   /api/resolve            — resolve a list of parsed songs against Spotify
POST   /api/resolve/stream      — same thing, but streams NDJSON progress/retry
                                   events as it goes (used by the import screen)
POST   /api/resolve/check-duplicates
GET    /api/resolve/cache       — cache stats + entries  (ENABLE_DEBUG_ENDPOINTS only)
DELETE /api/resolve/cache       — wipe the cache         (ENABLE_DEBUG_ENDPOINTS only)

The Spotify OAuth access token must be sent by the frontend in the
Authorization header:  Authorization: Bearer <access_token>
"""

from __future__ import annotations
import asyncio
import json
import logging
import os

from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator

from .spotify_resolver import SpotifyAuthError, SpotifyResolver
from .scorer            import rank_candidates
from .matcher           import bucket_match
from .concurrency       import run_with_concurrency, search_with_backoff
from .duplicates        import check_duplicates
from .fault_injection   import Simulated429Injector
from . import match_cache

logger = logging.getLogger(__name__)
router = APIRouter()

_resolver = SpotifyResolver()

RESOLVE_CONCURRENCY = 5   # in-flight Spotify searches at once — Phase 8
MAX_RETRIES         = 3   # 429 retry attempts before giving up on a song


# ── Request / response models ─────────────────────────────────────────────────

class ParsedSong(BaseModel):
    title:   str = Field(max_length=500)
    artist:  str | None = Field(default=None, max_length=500)
    rawText: str | None = Field(default=None, max_length=20000)   # original input line

    @field_validator("title")
    @classmethod
    def title_not_empty(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("title must not be empty")
        return v


class ResolveRequest(BaseModel):
    songs: list[ParsedSong]

    @field_validator("songs")
    @classmethod
    def not_empty(cls, v: list) -> list:
        if not v:
            raise ValueError("songs list must not be empty")
        if len(v) > 100:
            raise ValueError("maximum 100 songs per request")
        return v


class StreamResolveRequest(ResolveRequest):
    # TODO(phase-8-cleanup): test-only fault injection for the concurrency
    # playground. Never set by production UI code (resolveSongs() in
    # resolveApi.js never sends this field).
    simulate429At: int | None = None


class ResolveResponse(BaseModel):
    results: list[dict]   # list of ResolvedMatch dicts (opaque to Pydantic)
    cacheStats: dict


# ── Shared per-song resolution (used by both /resolve and /resolve/stream) ────

def _debug_enabled() -> bool:
    return os.environ.get("ENABLE_DEBUG_ENDPOINTS", "").lower() in ("1", "true", "yes")


def _error_result(parsed_song: dict, message: str, retries: int) -> dict:
    return {
        "status":        "error",
        "chosen":        None,
        "topCandidates": [],
        "allCandidates": [],
        "parsedSong":    parsed_song,
        "error":         message,
        "retries":       retries,
    }


async def _resolve_one(
    song: ParsedSong,
    token: str,
    *,
    resolver: SpotifyResolver | Simulated429Injector | None = None,
    on_retry=None,
) -> dict:
    """
    Resolve a single song: cache check → search (with backoff) → score → bucket → cache.

    A song that fails (rate limit, network or Spotify error) comes back as a
    status:"error" dict instead of killing the batch. Only SpotifyAuthError
    propagates, because no other song could succeed with that token.
    """
    resolver = resolver or _resolver
    parsed = {"title": song.title, "artist": song.artist, "raw_text": song.rawText}
    # Echoed back to the client; rawText is shown in the import report.
    parsed_song = {"title": song.title, "artist": song.artist, "rawText": song.rawText}

    cached = match_cache.get(song.title, song.artist, song.rawText)
    if cached is not None:
        return {**cached, "parsedSong": parsed_song, "fromCache": True, "retries": 0}

    retry_count = 0

    def _track_retry(attempt: int, wait_s: float) -> None:
        nonlocal retry_count
        retry_count = attempt
        if on_retry:
            on_retry(attempt, wait_s)

    try:
        candidates = await search_with_backoff(
            resolver, song.title, song.artist, token,
            max_retries=MAX_RETRIES, on_retry=_track_retry,
        )
        resolved = bucket_match(parsed, rank_candidates(parsed, candidates))
    except SpotifyAuthError:
        raise
    except RuntimeError as exc:
        return _error_result(parsed_song, str(exc), retry_count)
    except Exception:
        logger.exception('[Resolve] "%s" failed', song.title)
        return _error_result(parsed_song, "Search failed. Please try again.", retry_count)

    resolved["parsedSong"] = parsed_song
    resolved["retries"] = retry_count

    # An empty result may be temporary, so don't remember it.
    if candidates:
        match_cache.set(song.title, song.artist, resolved, song.rawText)
    return resolved


def _check_auth(authorization: str) -> str:
    if not authorization.lower().startswith("bearer ") or not authorization[len("bearer "):].strip():
        raise HTTPException(status_code=401, detail="Authorization header must be 'Bearer <token>'")
    return authorization[len("bearer "):]


# ── Routes ────────────────────────────────────────────────────────────────────

@router.post("/resolve", response_model=ResolveResponse)
async def resolve(
    body: ResolveRequest,
    authorization: str = Header(..., description="Bearer <spotify_access_token>"),
) -> ResolveResponse:
    """
    Resolve a list of parsed songs, up to RESOLVE_CONCURRENCY in flight at
    once, retrying individual 429s with backoff. Cache hits, successes, and
    errors are all returned — nothing is dropped.
    """
    token = _check_auth(authorization)

    async def worker(song: ParsedSong, _index: int) -> dict:
        return await _resolve_one(song, token)

    try:
        results = await run_with_concurrency(body.songs, worker, RESOLVE_CONCURRENCY)
    except SpotifyAuthError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    return ResolveResponse(results=results, cacheStats=match_cache.get_stats())


@router.post("/resolve/stream")
async def resolve_stream(
    body: StreamResolveRequest,
    authorization: str = Header(..., description="Bearer <spotify_access_token>"),
) -> StreamingResponse:
    """
    Same pipeline as /resolve, but streams newline-delimited JSON events as
    it goes, so a UI can show live progress and "retrying in Ns" instead of
    a single blocking response:

      {"type": "progress", "completed": N, "total": T}
      {"type": "retry", "index": i, "title": "...", "attempt": k, "maxRetries": 3, "waitSeconds": 4.21}
      {"type": "done", "results": [...], "cacheStats": {...}}
      {"type": "error", "message": "..."}   (instead of "done")
    """
    token = _check_auth(authorization)

    resolver = _resolver
    if body.simulate429At is not None and _debug_enabled():
        resolver = Simulated429Injector(_resolver, at_index=body.simulate429At)

    events: asyncio.Queue = asyncio.Queue()

    async def worker(song: ParsedSong, idx: int) -> dict:
        def on_retry(attempt: int, wait_s: float) -> None:
            events.put_nowait({
                "type":       "retry",
                "index":      idx,
                "title":      song.title,
                "attempt":    attempt,
                "maxRetries": MAX_RETRIES,
                "waitSeconds": round(wait_s, 2),
            })
        result = await _resolve_one(song, token, resolver=resolver, on_retry=on_retry)
        events.put_nowait({"type": "result", "index": idx, "result": result})
        return result

    def on_progress(completed: int, total: int) -> None:
        events.put_nowait({"type": "progress", "completed": completed, "total": total})

    async def run() -> None:
        try:
            results = await run_with_concurrency(body.songs, worker, RESOLVE_CONCURRENCY, on_progress=on_progress)
            events.put_nowait({"type": "done", "results": results, "cacheStats": match_cache.get_stats()})
        except SpotifyAuthError as exc:
            events.put_nowait({"type": "error", "message": str(exc)})
        except Exception:
            logger.exception("[Resolve] stream failed")
            events.put_nowait({"type": "error", "message": "Search failed. Please try again."})
        finally:
            events.put_nowait(None)  # sentinel — tells event_stream() to stop

    runner_task = asyncio.create_task(run())

    async def event_stream():
        try:
            while True:
                item = await events.get()
                if item is None:
                    break
                yield json.dumps(item) + "\n"
        finally:
            runner_task.cancel()   # no-op when finished; stops work if the client left

    return StreamingResponse(event_stream(), media_type="application/x-ndjson")


def _require_debug() -> None:
    if not _debug_enabled():
        raise HTTPException(status_code=404, detail="Not found")


@router.get("/resolve/cache", dependencies=[Depends(_require_debug)])
async def get_cache() -> dict:
    """Return current cache stats and all stored entries (for the debug panel)."""
    return {
        "stats":   match_cache.get_stats(),
        "entries": match_cache.entries(),
    }


@router.delete("/resolve/cache", status_code=204, dependencies=[Depends(_require_debug)])
async def clear_cache() -> None:
    """Wipe the in-memory cache and reset session counters."""
    match_cache.clear()


class CheckDuplicatesRequest(BaseModel):
    resolvedMatches: list[dict] = Field(max_length=1000)
    existingTracks:  list[dict] = Field(max_length=10000)


@router.post("/resolve/check-duplicates")
async def check_duplicates_endpoint(
    body: CheckDuplicatesRequest,
    authorization: str = Header(..., description="Bearer <spotify_access_token>"),
) -> dict:
    """Check resolved matches against existing tracks in the playlist."""
    _check_auth(authorization)
    logger.info(
        "[Duplicates API] %d matches against %d existing tracks",
        len(body.resolvedMatches), len(body.existingTracks),
    )
    return await check_duplicates(body.resolvedMatches, body.existingTracks)
