import asyncio
import json
from collections import OrderedDict

import httpx
import pytest
from fastapi.testclient import TestClient

from src import auth, main
from src.rate_limit import RateLimiter
from src.extraction import llm_fallback
from src.extraction.basic_parser import parse_line, parse_list
from src.gemini import GeminiError
from src.resolution import concurrency, duplicates, match_cache
from src.resolution import spotify_resolver as sr

AUTH = {"Authorization": "Bearer token"}
SONGS = {"songs": [{"title": "Yellow", "artist": "Coldplay", "rawText": "Yellow - Coldplay"}]}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.delenv("ENABLE_DEBUG_ENDPOINTS", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(main, "_limiter", RateLimiter())
    monkeypatch.setattr(auth, "_verified", OrderedDict())
    monkeypatch.setattr(auth, "_spotify_status", token_status(200))
    monkeypatch.setattr(llm_fallback, "_cache", OrderedDict())
    monkeypatch.setattr(concurrency, "_resume_at", 0.0)
    match_cache.clear()
    return TestClient(main.app)


def token_status(status, calls=None):
    async def check(token):
        if calls is not None:
            calls.append(token)
        return status
    return check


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
    response = client.post("/api/parse/llm", json={"raw_text": "Yellow"}, headers=AUTH)
    assert response.status_code == 502


def test_llm_endpoint_is_rate_limited(client, monkeypatch):
    monkeypatch.setenv("LLM_RATE_LIMIT", "1")
    client.post("/api/parse/llm", json={"raw_text": "a"}, headers=AUTH)
    assert client.post("/api/parse/llm", json={"raw_text": "a"}, headers=AUTH).status_code == 429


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


# ── Login check ──────────────────────────────────────────────────────────────

@pytest.mark.parametrize("status, expected", [(401, 401), (403, 403), (500, 503), (429, 503)])
def test_ai_routes_reject_unverified_tokens(client, monkeypatch, status, expected):
    monkeypatch.setattr(auth, "_spotify_status", token_status(status))
    assert client.post("/api/parse/llm", json={"raw_text": "Yellow"}, headers=AUTH).status_code == expected


def test_verified_token_is_not_checked_twice(client, monkeypatch):
    calls = []
    monkeypatch.setattr(auth, "_spotify_status", token_status(200, calls))
    for _ in range(3):
        client.post("/api/resolve/check-duplicates", json={"resolvedMatches": [], "existingTracks": []}, headers=AUTH)
    assert calls == ["token"]


# ── Extraction ───────────────────────────────────────────────────────────────

def test_tidy_list_is_parsed_when_gemini_is_down(client):
    text = "1. Yellow - Coldplay\n2. Hello - Adele"
    body = client.post("/api/parse/llm", json={"raw_text": text}, headers=AUTH).json()
    assert body["method"] == "basic"
    assert body["songs"] == [{"title": "Yellow", "artist": "Coldplay"}, {"title": "Hello", "artist": "Adele"}]


def test_basic_parsing_needs_no_ai(client):
    good = client.post("/api/parse/basic", json={"raw_text": "Yellow - Coldplay"})
    assert good.json()["songs"] == [{"title": "Yellow", "artist": "Coldplay"}]
    assert client.post("/api/parse/basic", json={"raw_text": "I like that one tune"}).status_code == 422


def test_same_text_is_extracted_once(client, monkeypatch):
    calls = []

    async def generate(text, **_):
        calls.append(text)
        return {"songs": [{"title": "Yellow", "artist": None}], "playlistName": "N", "playlistDescription": "D"}

    monkeypatch.setattr(llm_fallback, "generate_json", generate)
    for _ in range(2):
        assert client.post("/api/parse/llm", json={"raw_text": "yellow"}, headers=AUTH).json()["songs"]
    assert len(calls) == 1


@pytest.mark.parametrize("line, title, artist", [
    ("Yellow - Coldplay", "Yellow", "Coldplay"),
    ("12) Yellow – Coldplay", "Yellow", "Coldplay"),
    ('• "Yellow" by Coldplay', "Yellow", "Coldplay"),
    ("03:45 Yellow - Coldplay", "Yellow", "Coldplay"),
    ("Yellow - Coldplay 4:29", "Yellow", "Coldplay"),
    ("Yellow - Live - Coldplay", "Yellow - Live", "Coldplay"),
    ("Yellow - Coldplay - Remastered 2011", "Yellow - Remastered 2011", "Coldplay"),
    ("Stand by Me by Ben E. King", "Stand by Me", "Ben E. King"),
    ("99 Problems - Jay-Z", "99 Problems", "Jay-Z"),
    ("7 Rings\tAriana Grande", "7 Rings", "Ariana Grande"),
])
def test_basic_line_parsing(line, title, artist):
    assert parse_line(line) == {"title": title, "artist": artist}


def test_prose_is_not_mistaken_for_a_list():
    assert parse_list("I love that song Yellow.\nMy sister prefers Hello.\nAnyway - enough.") is None


# ── Duplicates ───────────────────────────────────────────────────────────────

def auto(tid, title, artist="Adele"):
    return {"status": "auto", "chosen": {"id": tid, "title": title, "artists": artist}}


def check(matches, existing):
    return asyncio.run(duplicates.check_duplicates(matches, existing))


def test_remaster_of_an_existing_song_is_a_duplicate(client):
    out = check([auto("new", "Hello - Remastered 2020")], [{"id": "old", "title": "Hello", "artist": "Adele"}])
    assert out["nearDuplicate"] == {0: "Hello"}


def test_repeats_inside_one_import_are_found(client):
    out = check([auto("a", "Hello"), auto("a", "Hello"), auto("b", "Hello (Live)")], [])
    assert out["exact"] == [1]
    assert out["nearDuplicate"] == {2: "Hello"}


def test_part_numbers_are_different_songs(client):
    out = check([auto("a", "Snowfall, Pt. 1"), auto("b", "Snowfall, Pt. 2"), auto("c", "Snowfall (Part 3)")], [])
    assert out["nearDuplicate"] == {}


def test_similar_titles_are_judged_in_one_call(client, monkeypatch):
    calls = []

    async def generate(prompt, **_):
        calls.append(prompt)
        return {"same": [0]}

    monkeypatch.setattr(duplicates, "generate_json", generate)
    out = check(
        [auto("a", "Someone Like You"), auto("b", "Rolling in the Deep")],
        [{"id": "x", "title": "Someone Like Yu", "artist": "Adele"}, {"id": "y", "title": "Rolling on the Deep", "artist": "Adele"}],
    )
    assert len(calls) == 1
    assert out["nearDuplicate"] == {0: "Someone Like Yu"}


def test_unavailable_gemini_warns_rather_than_hides(client, monkeypatch):
    async def generate(prompt, **_):
        raise GeminiError("down")

    monkeypatch.setattr(duplicates, "generate_json", generate)
    out = check([auto("a", "Someone Like You")], [{"id": "x", "title": "Someone Like Yu", "artist": "Adele"}])
    assert out["nearDuplicate"] == {0: "Someone Like Yu"}


# ── Rate limits ──────────────────────────────────────────────────────────────

def test_one_429_makes_other_searches_wait(client, monkeypatch):
    calls, slept = [], []

    async def search(query, limit, token):
        calls.append(query)
        if len(calls) == 1:
            raise sr.SpotifyRateLimitError(5)
        return []

    async def sleep(seconds):
        slept.append(seconds)
        monkeypatch.setattr(concurrency, "_resume_at", 0.0)

    monkeypatch.setattr(sr, "_search_spotify", search)
    monkeypatch.setattr(concurrency.asyncio, "sleep", sleep)
    asyncio.run(concurrency.search_with_backoff(sr.SpotifyResolver(), "Hello", None, "t"))
    assert slept and slept[0] >= 5
