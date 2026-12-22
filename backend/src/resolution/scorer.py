"""
scorer.py — Explainable Scoring Engine

Weighted score on a 0–1 scale:

  artist given:    0.55 × title + 0.35 × artist + 0.10 × rank
  no artist given: 0.85 × title                 + 0.15 × rank

  final = weighted × modifier_factor, then capped by the gates below.

`rank` is the candidate's position in Spotify's own relevance-ordered results.
It replaces `popularity`, which the Spotify Web API stopped returning in 2026.

Gates (a strong signal on one axis must not hide a mismatch on another):
  title  < 0.45                → capped below the review floor  (not found)
  title  < 0.75                → capped below auto-accept       (review)
  artist given but score < 0.5 → capped below auto-accept       (review)
"""

from __future__ import annotations
import re
import unicodedata
from dataclasses import dataclass
from typing import Optional

from .matcher import AUTO_ACCEPT_THRESHOLD, REVIEW_FLOOR


# ── String helpers ────────────────────────────────────────────────────────────

def levenshtein(a: str, b: str) -> int:
    """Classic DP Levenshtein distance."""
    m, n = len(a), len(b)
    d = list(range(n + 1))
    for i in range(1, m + 1):
        prev = d[:]
        d[0] = i
        for j in range(1, n + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            d[j] = min(prev[j] + 1, d[j - 1] + 1, prev[j - 1] + cost)
    return d[n]


def similarity(a: str, b: str) -> float:
    """Normalised similarity in [0, 1] derived from Levenshtein."""
    if a == b:
        return 1.0
    max_len = max(len(a), len(b))
    if max_len == 0:
        return 1.0
    return 1.0 - levenshtein(a, b) / max_len


def normalise(s: str) -> str:
    """Lowercase, fold Latin accents, strip punctuation, collapse whitespace."""
    s = unicodedata.normalize("NFKD", s or "").casefold()
    # Drop only Latin combining accents: vowel signs in Devanagari and other
    # scripts are also combining marks and carry meaning.
    s = re.sub(r"[\u0300-\u036f]", "", s)
    s = re.sub(r"['\u2018\u2019`\u00b4]", "", s)
    s = s.replace("&", " and ")
    s = "".join(c if unicodedata.category(c)[0] in "LMN" else " " for c in s)
    return " ".join(s.split())


# ── Title structure ───────────────────────────────────────────────────────────

_BRACKETED = re.compile(r"[\(\[\{]([^\)\]\}]*)[\)\]\}]")
_DASH_SPLIT = re.compile(r"\s+[-–—]\s+")

# Suffixes that describe the same recording: ignored when comparing titles.
_BENIGN = re.compile(
    r"^(from|feat\.?|ft\.?|featuring|with)\b"
    r"|remaster"
    r"|^(mono|stereo)\b"
    r"|^(single|album|original|radio)\s+(version|edit|mix)$"
    r"|soundtrack"
    r"|^bonus track$",
    re.I,
)

# Tags that mark a different recording. Matched on whole words, and only inside
# qualifiers, so "Alive" or "Live and Let Die" are not flagged.
_VARIANTS = {
    "live":         r"live|in concert",
    "remix":        r"remix(ed)?|mix|bootleg|flip|vip|mashup|re-?edit|edit",
    "sped up":      r"sped[\s-]?up|nightcore",
    "slowed":       r"slowed|reverb",
    "acoustic":     r"acoustic|unplugged",
    "instrumental": r"instrumental",
    "karaoke":      r"karaoke|tribute",
    "cover":        r"cover",
    "lofi":         r"lo-?fi",
    "reprise":      r"reprise",
    "demo":         r"demo",
    "8d":           r"8d",
    "version":      r"version",
}


def split_title(title: str) -> tuple[str, list[str]]:
    """Split "Song (Live) - Remastered" into ("Song", ["Live", "Remastered"])."""
    qualifiers = [q.strip() for q in _BRACKETED.findall(title) if q.strip()]
    stripped = _BRACKETED.sub(" ", title)
    head, *tail = _DASH_SPLIT.split(stripped)
    qualifiers += [t.strip() for t in tail if t.strip()]
    core = " ".join(head.split())
    return (core or title.strip()), qualifiers


def variant_tags(title: str) -> set[str]:
    """Variant tags found in a title's qualifiers."""
    tags: set[str] = set()
    for q in split_title(title)[1]:
        if _BENIGN.search(q):
            continue
        for tag, pattern in _VARIANTS.items():
            if re.search(rf"\b({pattern})\b", q, re.I):
                tags.add(tag)
    # "Sped Up Version" is described well enough by its specific tag.
    if len(tags) > 1:
        tags.discard("version")
    return tags


def is_qualifier(text: str) -> bool:
    """True for "Live", "Remastered 2011" and the like, on their own."""
    return bool(_BENIGN.search(text.strip()) or variant_tags(f"x ({text})"))


_PART_NUMBER = re.compile(r"\b(part|pt|vol|volume|chapter|no|act)\b\.?|^[ivx]+$|^\d+$", re.I)


def song_key(title: str) -> str:
    """
    Identifies a song regardless of version: "Yellow (Live)" and "Yellow -
    Remastered" share a key, but "Snowfall, Pt. 2" keeps its part number.
    """
    core, qualifiers = split_title(title)
    parts = [q for q in qualifiers if _PART_NUMBER.search(q) and not _BENIGN.search(q)]
    return normalise(" ".join([core, *parts]))


def requested_tags(*texts: Optional[str]) -> set[str]:
    """Variant tags the user asked for anywhere in their own text."""
    found: set[str] = set()
    for text in texts:
        if not text:
            continue
        for tag, pattern in _VARIANTS.items():
            if re.search(rf"\b({pattern})\b", text, re.I):
                found.add(tag)
    return found


# ── Weights & factors ─────────────────────────────────────────────────────────

W_TITLE, W_ARTIST, W_RANK = 0.55, 0.35, 0.10
W_TITLE_ONLY, W_RANK_ONLY = 0.85, 0.15
MODIFIER_FACTOR = 0.70   # applied when a variant was not requested


# ── Component scorers (each returns 0.0–1.0) ─────────────────────────────────

def _text_similarity(a: str, b: str) -> float:
    a, b = normalise(a), normalise(b)
    if not a or not b:
        return 0.0
    tok_a, tok_b = set(a.split()), set(b.split())
    jaccard = len(tok_a & tok_b) / len(tok_a | tok_b)
    return max(similarity(a, b), jaccard)


def score_title(parsed_title: str, candidate_title: str) -> float:
    """
    0–1. Compares full titles, then titles with their qualifiers removed.
    Benign qualifiers (remaster, "From <film>", feat.) cost almost nothing;
    others ("Part 2", "Reprise") cost a little.
    """
    full = _text_similarity(parsed_title, candidate_title)

    p_core, p_quals = split_title(parsed_title)
    c_core, c_quals = split_title(candidate_title)
    core = _text_similarity(p_core, c_core)

    extra = [q for q in p_quals + c_quals if not _BENIGN.search(q)]
    core *= 0.90 if extra else 0.99

    return round(max(full, core), 6)


_ARTIST_SEPARATORS = re.compile(r",|;|/|&|\bfeat\.?|\bft\.?|\bfeaturing\b|\band\b|\bx\b", re.I)


def _artist_parts(value: str) -> list[str]:
    return [p for p in (normalise(x) for x in _ARTIST_SEPARATORS.split(value)) if p]


def _same_artist(a: str, b: str) -> float:
    """How likely two normalised artist names refer to the same artist."""
    if a == b or a.replace(" ", "") == b.replace(" ", ""):
        return 1.0
    tok_a, tok_b = set(a.split()), set(b.split())
    # Whole-word containment ("weeknd" / "the weeknd"), never substrings.
    if (tok_a <= tok_b or tok_b <= tok_a) and min(len(a), len(b)) >= 3:
        return 0.9
    if similarity(a, b) >= 0.8:
        return 0.75
    return 0.0


def score_artist(
    parsed_artist: Optional[str],
    candidate_artist: Optional[str],
    candidate_artists: Optional[str] = None,
) -> float:
    """
    0–1. Returns 0.0 (neutral) when no artist was parsed — not a penalty.

    Each parsed artist is matched against each credited artist; matching only
    some of several parsed artists still scores at least 0.7.
    """
    if not parsed_artist or not candidate_artist:
        return 0.0

    credited = candidate_artists or candidate_artist
    cand_parts = _artist_parts(credited) + [normalise(candidate_artist), normalise(credited)]

    def best(name: str) -> float:
        return max((_same_artist(name, c) for c in cand_parts if c), default=0.0)

    whole = best(normalise(parsed_artist))
    if whole == 1.0:
        return 1.0

    parts = _artist_parts(parsed_artist)
    if not parts:
        return whole
    scores = [best(p) for p in parts]
    matched = [s for s in scores if s > 0]
    if not matched:
        return whole
    coverage = len(matched) / len(scores)
    return round(max(whole, (sum(matched) / len(matched)) * (0.7 + 0.3 * coverage)), 6)


def score_rank(rank: int) -> float:
    """1.0 for Spotify's top result, falling off by position."""
    return round(max(0.0, 1.0 - 0.12 * max(rank, 0)), 6)


def score_modifier_factor(
    candidate_title: str,
    candidate_artists: Optional[str],
    requested: set[str],
) -> float:
    """MODIFIER_FACTOR if the candidate is a variant the user didn't ask for."""
    tags = variant_tags(candidate_title)
    if re.search(r"\b(karaoke|tribute)\b", candidate_artists or "", re.I):
        tags.add("karaoke")
    return MODIFIER_FACTOR if tags - requested else 1.0


# ── Public API ────────────────────────────────────────────────────────────────

@dataclass
class ScoreBreakdown:
    title:           float   # 0–1 component
    artist:          float   # 0–1 component
    rank:            float   # 0–1 component
    modifier_factor: float   # 1.0 or MODIFIER_FACTOR
    final:           float   # weighted score after modifier and gates, 0–1
    swapped:         bool = False   # matched after reading the input as "Artist - Title"

    def to_dict(self) -> dict:
        return {
            "title":          self.title,
            "artist":         self.artist,
            "rank":           self.rank,
            "modifierFactor": self.modifier_factor,
            "final":          self.final,
            "swapped":        self.swapped,
        }


def _covers_free_text(parsed_title: str, candidate: dict) -> bool:
    """
    True when text with no separate artist ("yellow coldplay", as typed in a
    manual search) is exactly the candidate's title plus its artist(s).
    """
    words = set(normalise(parsed_title).split())
    title = set(normalise(split_title(candidate["title"])[0]).split())
    artists = set(normalise(candidate.get("artists") or candidate.get("artist") or "").split())
    rest = words - title
    return bool(title) and title <= words and bool(rest) and rest <= artists


def score_candidate(parsed_song: dict, candidate: dict) -> ScoreBreakdown:
    """
    Score a candidate, also trying title and artist the other way round.

    Lists are often written "Artist - Title". The swapped reading only counts
    when both sides match almost exactly, so it cannot promote a loose match.
    """
    direct = _score_reading(parsed_song, candidate)
    title, artist = parsed_song["title"], parsed_song.get("artist")
    if not artist or direct.final >= AUTO_ACCEPT_THRESHOLD:
        return direct

    swapped = _score_reading({**parsed_song, "title": artist, "artist": title}, candidate)
    if swapped.title >= 0.9 and swapped.artist >= 0.9 and swapped.final > direct.final:
        swapped.swapped = True
        return swapped
    return direct


def _score_reading(parsed_song: dict, candidate: dict) -> ScoreBreakdown:
    """
    Score a single candidate against one reading of the parsed song.

    parsed_song keys: title, artist (str|None), raw_text (str|None)
    candidate keys:   title, artist, artists, rank
    """
    parsed_title  = parsed_song["title"]
    parsed_artist = parsed_song.get("artist")

    t = score_title(parsed_title, candidate["title"])
    if not parsed_artist and _covers_free_text(parsed_title, candidate):
        t = 1.0
    a = score_artist(parsed_artist, candidate.get("artist"), candidate.get("artists"))
    r = score_rank(candidate.get("rank", 0))
    mf = score_modifier_factor(
        candidate["title"],
        candidate.get("artists"),
        requested_tags(*split_title(parsed_title)[1])
        | requested_tags(parsed_song.get("raw_text")),
    )

    if parsed_artist:
        weighted = (W_TITLE * t) + (W_ARTIST * a) + (W_RANK * r)
    else:
        weighted = (W_TITLE_ONLY * t) + (W_RANK_ONLY * r)
    final = weighted * mf

    if t < 0.45:
        final = min(final, REVIEW_FLOOR - 0.01)
    elif t < 0.75 or (parsed_artist and a < 0.5):
        final = min(final, AUTO_ACCEPT_THRESHOLD - 0.01)

    return ScoreBreakdown(
        title=t,
        artist=a,
        rank=r,
        modifier_factor=mf,
        final=round(final, 4),
    )


def rank_candidates(parsed_song: dict, candidates: list[dict]) -> list[dict]:
    """Score every candidate and return them sorted best-first, with score attached."""
    scored = [
        {**c, "score": score_candidate(parsed_song, c).to_dict()}
        for c in candidates
    ]
    scored.sort(key=lambda x: x["score"]["final"], reverse=True)
    return scored
