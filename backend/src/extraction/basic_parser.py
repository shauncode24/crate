"""
basic_parser.py — song extraction without AI, for tidy lists.

Used when Gemini is unavailable. It only handles one song per line with a
recognisable separator; anything looser returns None so that the caller can
report the original problem instead of importing nonsense.
"""

from __future__ import annotations
import re

from ..resolution.scorer import is_qualifier

MAX_LINE = 160
MIN_PARSED_SHARE = 0.6   # below this the text is prose, not a list

_NUMBERING = re.compile(r"^\s*(?:#?\d{1,4}\s*[.):\]]|\[\d{1,4}\]|[-*•·–—►▶])\s*")
_TIMESTAMP = re.compile(r"^\s*[\[(]?\d{1,2}:\d{2}(?::\d{2})?[\])]?\s*[-–—]?\s*|\s+[\[(]?\d{1,2}:\d{2}(?::\d{2})?[\])]?\s*$")
_DASH = re.compile(r"\s+[-–—|~]\s+|\t+")
_BY = re.compile(r"\s+by\s+", re.I)
_QUOTES = "\"'“”‘’«» "


def _clean(text: str) -> str:
    return text.strip().strip(_QUOTES).strip()


def parse_line(line: str) -> dict | None:
    """ "3. Yellow - Coldplay" → {"title": "Yellow", "artist": "Coldplay"} """
    text = _TIMESTAMP.sub("", _NUMBERING.sub("", _TIMESTAMP.sub("", line))).strip()
    if not text or len(text) > MAX_LINE:
        return None

    parts = _DASH.split(text)
    if len(parts) >= 2:
        # "Yellow - Live - Coldplay" and "Yellow - Coldplay - Live": qualifiers
        # belong to the title wherever they appear.
        names = [p for p in parts if not is_qualifier(p)]
        if len(names) < 2:
            return None
        title = " - ".join(names[:-1] + [p for p in parts if is_qualifier(p)])
        artist = names[-1]
    else:
        halves = _BY.split(text)
        if len(halves) < 2:
            return None
        title, artist = " by ".join(halves[:-1]), halves[-1]

    title, artist = _clean(title), _clean(artist)
    return {"title": title, "artist": artist} if title and artist else None


def parse_list(raw_text: str) -> list[dict] | None:
    """Songs from a tidy list, or None if the text does not look like one."""
    lines = [l for l in raw_text.splitlines() if l.strip()]
    songs = [s for s in map(parse_line, lines) if s]
    if not songs or len(songs) / len(lines) < MIN_PARSED_SHARE:
        return None
    return songs
