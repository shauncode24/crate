"""
fake_server.py — the real backend with fake upstreams, for browser tests.

    python -m tests.fake_server 8099

Only the two network edges (Spotify search and Gemini) are replaced, so
routing, matching, streaming and duplicate checks are the production code.
"""

from __future__ import annotations
import asyncio
import re
import sys

import uvicorn

from src import auth, gemini
from src.extraction import llm_fallback
from src.resolution import duplicates
from src.resolution import spotify_resolver as sr
from src.resolution.scorer import normalise

CATALOG = [
    ("queen1", "Bohemian Rhapsody - Remastered 2011", ["Queen"], "A Night At The Opera", "1975"),
    ("queen2", "Bohemian Rhapsody - Live Aid", ["Queen"], "Live Aid", "1985"),
    ("coldplay1", "Fix You", ["Coldplay"], "X&Y", "2005"),
    ("yellow1", "Yellow", ["Some Stranger"], "Covers", "2015"),
    ("yellow2", "Yellow (Acoustic)", ["Another Stranger"], "Unplugged Covers", "2018"),
    ("eagles1", "Hotel California - 2013 Remaster", ["Eagles"], "Hotel California", "1976"),
    ("adele1", "Hello", ["Adele"], "25", "2015"),
    ("radiohead1", "Karma Police", ["Radiohead"], "OK Computer", "1997"),
]


def _track(row) -> dict:
    tid, name, artists, album, year = row
    return {
        "id": tid, "uri": f"spotify:track:{tid}", "name": name, "explicit": False,
        "artists": [{"name": a} for a in artists], "duration_ms": 215000,
        "album": {"name": album, "release_date": f"{year}-01-01",
                  "images": [{"url": f"https://i.scdn.co/image/{tid}"}]},
    }


async def fake_search(query: str, limit: int, token: str) -> list[dict]:
    await asyncio.sleep(0.05)
    if token == "expired":
        raise sr.SpotifyAuthError("Spotify token expired or invalid — please log in again.")
    if "network failure" in query.lower():
        raise RuntimeError("Spotify search failed (503).")
    words = set(normalise(re.sub(r"\b(track|artist):", " ", query)).split())
    scored = []
    for row in CATALOG:
        have = set(normalise(f"{row[1]} {' '.join(row[2])}").split())
        overlap = len(words & have) / max(len(words), 1)
        if overlap >= 0.5:
            scored.append((overlap, row))
    scored.sort(key=lambda s: -s[0])
    return [_track(row) for _, row in scored[:limit]]


async def fake_generate_json(text: str, *, system_prompt=None, **_):
    if system_prompt is None:
        return {"same": list(range(100))}
    if "gemini down" in text.lower():
        raise gemini.GeminiError("Gemini quota exceeded (429). Please wait and try again.")
    songs = []
    for line in filter(None, (l.strip() for l in text.splitlines())):
        title, _, artist = line.partition(" - ")
        songs.append({"title": title, "artist": artist or None})
    return {"songs": songs, "playlistName": "Velvet Static", "playlistDescription": "Arena rock and quiet ballads."}


async def fake_spotify_status(token: str) -> int:
    return 401 if token == "expired" else 200


def install() -> None:
    auth._spotify_status = fake_spotify_status
    sr._search_spotify = fake_search
    llm_fallback.generate_json = fake_generate_json
    duplicates.generate_json = fake_generate_json


def create_app():
    install()
    from src.main import app
    return app


if __name__ == "__main__":
    uvicorn.run(create_app(), host="127.0.0.1", port=int(sys.argv[1]) if len(sys.argv) > 1 else 8099, log_level="warning")
