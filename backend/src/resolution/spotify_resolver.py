"""
spotify_resolver.py — Phase 4: Spotify Search

SpotifyResolver.search(title, artist?) → list[Candidate dict]

Query ladder:
  with artist:    field-qualified → plain "title artist" → title only
  without artist: plain title → field-qualified title

Candidates from successive rungs are merged (deduplicated by track id) until
one of them is a confident match, so a poor first result set can't hide the
right track.
Uses the user's OAuth access token (passed in per-request).
"""

from __future__ import annotations
import logging
import re
import httpx

from .scorer import score_artist, score_title, split_title, variant_tags

logger = logging.getLogger(__name__)


class SpotifyRateLimitError(Exception):
    """
    Raised when Spotify returns 429 Too Many Requests.

    Carries `retry_after` (seconds, from the Retry-After header) so callers
    can back off correctly instead of treating this as a hard failure —
    a 429 is an expected, recoverable condition, not an error.
    """

    def __init__(self, retry_after: float):
        self.retry_after = retry_after
        super().__init__(f"Spotify rate-limited — retry after {retry_after}s")


class SpotifyAuthError(RuntimeError):
    """Spotify rejected the access token; every other search would fail too."""


def _normalise_track(track: dict, query_rung: str, rank: int = 0) -> dict:
    """Convert a raw Spotify track object to a Candidate dict."""
    artists = track.get("artists") or []
    images  = (track.get("album") or {}).get("images") or []

    # Prefer the smallest thumbnail (index 2), fall back to larger ones.
    image_url = None
    for idx in (2, 1, 0):
        if idx < len(images):
            image_url = images[idx].get("url")
            break

    release_date = (track.get("album") or {}).get("release_date", "")

    tags = variant_tags(track["name"])

    return {
        "id":          track["id"],
        "uri":         track.get("uri") or f"spotify:track:{track['id']}",
        "explicit":    bool(track.get("explicit")),
        "title":       track["name"],
        "artist":      artists[0]["name"] if artists else None,
        "artists":     ", ".join(a["name"] for a in artists) if artists else None,
        "album":       (track.get("album") or {}).get("name"),
        "imageUrl":    image_url,
        "releaseYear": release_date.split("-")[0] if release_date else None,
        "durationMs":  track.get("duration_ms", 0),
        "isLive":      "live" in tags,
        "isRemix":     bool(tags - {"live"}),
        "queryRung":   query_rung,
        "rank":        rank,
    }


def _clean_term(text: str) -> str:
    """Remove characters that would break a quoted Spotify search term."""
    return " ".join(text.replace('"', " ").replace(":", " ").split())


def _primary_artist(artist: str) -> str:
    """First named artist: "A feat. B" / "A, B" → "A"."""
    return re.split(r",|;|\bfeat\b\.?|\bft\b\.?|\bfeaturing\b", artist, flags=re.I)[0].strip() or artist


def _build_rungs(title: str, artist: str | None) -> list[dict]:
    """Build the ordered query ladder. Omits artist rungs when artist is None."""
    full  = _clean_term(title)
    core  = _clean_term(split_title(title)[0])
    field = {"label": "field-qualified", "query": f'track:"{core}"'}
    plain = {"label": "title-only", "query": full}

    if not artist:
        return [plain, field]

    who = _clean_term(_primary_artist(artist))
    field["query"] += f' artist:"{who}"'
    return [field, {"label": "plain-combined", "query": f"{core} {who}"}, plain]


def _is_confident(candidate: dict, title: str, artist: str | None) -> bool:
    return _reads_as(candidate, title, artist) or bool(artist) and _reads_as(candidate, artist, title)


def _reads_as(candidate: dict, title: str, artist: str | None) -> bool:
    if score_title(title, candidate["title"]) < 0.9:
        return False
    if variant_tags(candidate["title"]) - variant_tags(title):
        return False
    return not artist or score_artist(artist, candidate["artist"], candidate["artists"]) >= 0.75


_client: httpx.AsyncClient | None = None

def _get_client() -> httpx.AsyncClient:
    global _client
    if _client is None or _client.is_closed:
        _client = httpx.AsyncClient(timeout=30.0)
    return _client


async def close_client() -> None:
    if _client is not None and not _client.is_closed:
        await _client.aclose()


async def _search_spotify(query: str, limit: int, token: str) -> list[dict]:
    """Raw Spotify /v1/search call. Returns list of track objects."""
    params = {"q": query, "type": "track", "limit": str(limit)}
    client = _get_client()

    res = await client.get(
        "https://api.spotify.com/v1/search",
        params=params,
        headers={"Authorization": f"Bearer {token}"},
    )

    if res.status_code == 401:
        raise SpotifyAuthError("Spotify token expired or invalid — please log in again.")
    if res.status_code == 429:
        raw = res.headers.get("Retry-After", "1")
        try:
            retry_after = float(raw)
        except ValueError:
            retry_after = 1.0
        raise SpotifyRateLimitError(retry_after)
    if not res.is_success:
        logger.error("Spotify search error %d: %s", res.status_code, res.text)
        raise RuntimeError(f"Spotify search failed ({res.status_code}).")

    return res.json().get("tracks", {}).get("items", [])


class SpotifyResolver:
    def __init__(self, limit: int = 10):
        self.limit = min(limit, 10)   # Spotify caps search at 10

    async def search(
        self,
        title: str,
        artist: str | None,
        token: str,
    ) -> list[dict]:
        """
        Search Spotify via the query ladder, return normalised Candidate dicts.

        token — user's OAuth access token (passed through from the request header).
        """
        found: dict[str, dict] = {}

        for rung in _build_rungs(title, artist):
            tracks = await _search_spotify(rung["query"], self.limit, token)
            logger.info(
                '[SpotifyResolver] "%s" rung "%s" → %d results',
                title, rung["label"], len(tracks),
            )
            for position, track in enumerate(tracks):
                if not track or not track.get("id"):
                    continue
                candidate = _normalise_track(track, rung["label"], position)
                found.setdefault(candidate["id"], candidate)

            if any(_is_confident(c, title, artist) for c in found.values()):
                break

        if not found:
            logger.warning('[SpotifyResolver] "%s" — all rungs exhausted.', title)
        return list(found.values())
