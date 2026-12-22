import asyncio
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from src import main
from src.rate_limit import RateLimiter
from src.resolution import duplicates, match_cache
from src.resolution import spotify_resolver as sr

AUTH = {"Authorization": "Bearer token"}
SONGS = {"songs": [{"title": "Yellow", "artist": "Coldplay", "rawText": "Yellow - Coldplay"}]}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.delenv("ENABLE_DEBUG_ENDPOINTS", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(main, "_limiter", RateLimiter())
    match_cache.clear()
    return TestClient(main.app)


def fake_search(result):
    async def search(query, limit, token):
        if isinstance(result, Exception):
            raise result
        return result
    return search


def events(response):
    return [json.loads(line) for line in response.text.splitlines()]


def test_resolve_echoes_raw_text(client, monkeypatch):
    track = {"id": "1", "name": "Yellow", "artists": [{"name": "Coldplay"}]}
    monkeypatch.setattr(sr, "_search_spotify", fake_search([track]))
    result = client.post("/api/resolve", json=SONGS, headers=AUTH).json()["results"][0]
    assert result["status"] == "auto"
    assert result["parsedSong"]["rawText"] == "Yellow - Coldplay"


def test_network_error_does_not_hang_the_stream(client, monkeypatch):
    monkeypatch.setattr(sr, "_search_spotify", fake_search(httpx.ConnectError("down")))
    out = events(client.post("/api/resolve/stream", json=SONGS, headers=AUTH))
    assert out[-1]["type"] == "done"
    assert out[-1]["results"][0]["status"] == "error"


def test_expired_token_is_reported(client, monkeypatch):
    monkeypatch.setattr(sr, "_search_spotify", fake_search(sr.SpotifyAuthError("expired")))
    assert client.post("/api/resolve", json=SONGS, headers=AUTH).status_code == 401
    out = events(client.post("/api/resolve/stream", json=SONGS, headers=AUTH))
    assert out[-1] == {"type": "error", "message": "expired"}


def test_debug_routes_are_off_by_default(client):
    assert client.get("/api/resolve/cache").status_code == 404
    assert client.delete("/api/resolve/cache").status_code == 404


def test_duplicate_check_needs_a_token(client):
    body = {"resolvedMatches": [], "existingTracks": []}
    assert client.post("/api/resolve/check-duplicates", json=body).status_code == 422
    assert client.post("/api/resolve/check-duplicates", json=body, headers=AUTH).status_code == 200


def test_missing_gemini_key_is_a_502(client):
    response = client.post("/api/parse/llm", json={"raw_text": "Yellow"})
    assert response.status_code == 502


def test_llm_endpoint_is_rate_limited(client, monkeypatch):
    monkeypatch.setenv("LLM_RATE_LIMIT", "1")
    client.post("/api/parse/llm", json={"raw_text": "a"})
    assert client.post("/api/parse/llm", json={"raw_text": "a"}).status_code == 429


def test_same_title_by_another_artist_is_not_a_duplicate(client):
    match = {"status": "auto", "chosen": {"id": "new", "title": "Stay", "artists": "Rihanna"}}
    existing = [{"id": "old", "title": "Stay", "artist": "The Kid LAROI"}]
    out = asyncio.run(duplicates.check_duplicates([match], existing))
    assert out["nearDuplicate"] == {} and out["nearDuplicateTrackIds"] == {}


def test_same_title_and_artist_is_a_duplicate(client):
    match = {"status": "auto", "chosen": {"id": "new", "title": "Stay (Live)", "artists": "Rihanna"}}
    existing = [{"id": "old", "title": "Stay", "artist": "Rihanna"}]
    out = asyncio.run(duplicates.check_duplicates([match], existing))
    assert out["nearDuplicate"] == {0: "Stay"}
