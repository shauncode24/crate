import asyncio

import pytest

from src.resolution import spotify_resolver as sr
from src.resolution.matcher import bucket_match
from src.resolution.scorer import normalise, rank_candidates, score_artist, variant_tags


def track(tid, name, *artists):
    return {"id": tid, "name": name, "artists": [{"name": a} for a in artists]}


def resolve(title, artist, *tracks, raw_text=None):
    candidates = [sr._normalise_track(t, "x", i) for i, t in enumerate(tracks)]
    parsed = {"title": title, "artist": artist, "raw_text": raw_text}
    return bucket_match(parsed, rank_candidates(parsed, candidates))


def test_remastered_original_beats_exact_titled_cover():
    result = resolve(
        "Bohemian Rhapsody", "Queen",
        track("cover", "Bohemian Rhapsody", "Cover Band"),
        track("queen", "Bohemian Rhapsody - Remastered 2011", "Queen"),
    )
    assert result["status"] == "auto"
    assert result["chosen"]["id"] == "queen"


def test_wrong_artist_is_never_auto_accepted():
    result = resolve("Yellow", "Coldplay", track("x", "Yellow", "Some Stranger"))
    assert result["status"] == "review"


def test_different_song_by_same_artist_is_never_auto_accepted():
    result = resolve("Yellow", "Coldplay", track("x", "Fix You", "Coldplay"))
    assert result["status"] == "notfound"


@pytest.mark.parametrize("variant", [
    "Hello - Live at Wembley", "Hello (Sped Up)", "Hello (DJ X Remix)", "Hello - Karaoke Version",
])
def test_unrequested_variant_loses_to_original(variant):
    result = resolve("Hello", None, track("v", variant, "Adele"), track("o", "Hello", "Adele"))
    assert result["chosen"]["id"] == "o"


def test_requested_variant_is_preferred():
    result = resolve(
        "Hello (Live)", "Adele",
        track("o", "Hello", "Adele"), track("v", "Hello - Live", "Adele"),
    )
    assert result["chosen"]["id"] == "v"


@pytest.mark.parametrize("title", ["Stayin' Alive", "Live and Let Die", "Meditation", "Olive"])
def test_keywords_inside_titles_are_not_variants(title):
    assert variant_tags(title) == set()


def test_film_suffix_does_not_hurt():
    result = resolve("Tum Se Hi", None, track("t", 'Tum Se Hi (From "Jab We Met")', "Mohit Chauhan"))
    assert result["status"] == "auto"


def test_free_text_manual_search():
    result = resolve("yellow coldplay", None, track("y", "Yellow", "Coldplay"))
    assert result["status"] == "auto"


def test_artist_matching():
    assert score_artist("Beyonce", "Beyoncé") == 1.0
    assert score_artist("AR Rahman", "A.R. Rahman") == 1.0
    assert score_artist("Weeknd", "The Weeknd") >= 0.75
    assert score_artist("Elaine feat. Someone", "Elaine") >= 0.7
    assert score_artist("Sia", "Asia") < 0.5


def test_non_latin_text_survives_normalisation():
    assert normalise("तुम ही हो") == "तुम ही हो"


def test_resolver_keeps_searching_past_a_poor_first_rung(monkeypatch):
    queries = []

    async def fake_search(query, limit, token):
        queries.append(query)
        if len(queries) == 1:
            return [track("bad", "Yellow", "Some Stranger")]
        return [track("good", "Yellow", "Coldplay")]

    monkeypatch.setattr(sr, "_search_spotify", fake_search)
    found = asyncio.run(sr.SpotifyResolver().search("Yellow", "Coldplay", "token"))
    assert [c["id"] for c in found] == ["bad", "good"]
    assert len(queries) == 2


def test_artist_first_lists_are_understood():
    result = resolve("Queen", "Bohemian Rhapsody", track("q", "Bohemian Rhapsody - Remastered 2011", "Queen"))
    assert result["status"] == "auto"
    assert result["chosen"]["score"]["swapped"] is True


def test_swapping_does_not_promote_loose_matches():
    result = resolve("Queen", "Bohemian Rhapsody", track("x", "Queen", "Some Stranger"))
    assert result["status"] == "review"
    assert not result["topCandidates"][0]["score"]["swapped"]


def test_candidates_are_capped():
    result = resolve("Hello", None, *(track(str(i), "Hello", f"Artist {i}") for i in range(30)))
    assert len(result["allCandidates"]) == 10
