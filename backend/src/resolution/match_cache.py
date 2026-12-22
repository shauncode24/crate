"""
match_cache.py — Server-Side Resolution Cache

In-memory, per-process cache of resolved matches, bounded by size (least
recently used entry is evicted) and age (TTL).

Public API
──────────
  normalize_key(title, artist?, raw_text?) → str
  get(title, artist?, raw_text?)           → ResolvedMatch dict | None
  set(title, artist?, match, raw_text?)    → None
  get_stats() / clear() / entries()
"""

from __future__ import annotations
import logging
import time
from collections import OrderedDict

from .scorer import normalise, requested_tags

logger = logging.getLogger(__name__)

MAX_ENTRIES = 5000
TTL_SECONDS = 6 * 60 * 60

# ── Storage & counters ────────────────────────────────────────────────────────

_store: OrderedDict[str, tuple[float, dict]] = OrderedDict()
_session_hits   = 0
_session_misses = 0


def normalize_key(title: str, artist: str | None = None, raw_text: str | None = None) -> str:
    """
    ("Painted Skies", "Elaine") → "painted skies|elaine|"

    The variant tags requested in raw_text ("live", "remix"…) are part of the
    key because they change which candidate wins.
    """
    tags = ",".join(sorted(requested_tags(raw_text)))
    return f"{normalise(title)}|{normalise(artist or '')}|{tags}"


# ── Public API ────────────────────────────────────────────────────────────────

def get(title: str, artist: str | None = None, raw_text: str | None = None) -> dict | None:
    global _session_hits, _session_misses
    key = normalize_key(title, artist, raw_text)
    entry = _store.get(key)
    if entry and time.monotonic() - entry[0] > TTL_SECONDS:
        del _store[key]
        entry = None

    if entry:
        _store.move_to_end(key)
        _session_hits += 1
        return entry[1]
    _session_misses += 1
    return None


def set(title: str, artist: str | None, resolved_match: dict, raw_text: str | None = None) -> None:  # noqa: A001
    key = normalize_key(title, artist, raw_text)
    _store[key] = (time.monotonic(), resolved_match)
    _store.move_to_end(key)
    while len(_store) > MAX_ENTRIES:
        _store.popitem(last=False)


def get_stats() -> dict:
    total    = _session_hits + _session_misses
    hit_rate = (_session_hits / total) if total else 0.0
    return {
        "hits":    _session_hits,
        "misses":  _session_misses,
        "size":    len(_store),
        "hitRate": round(hit_rate, 4),
    }


def clear() -> None:
    global _session_hits, _session_misses
    _store.clear()
    _session_hits   = 0
    _session_misses = 0
    logger.info("[MatchCache] Cache cleared.")


def entries() -> list[dict]:
    return [{"key": k, "match": v} for k, (_, v) in _store.items()]
