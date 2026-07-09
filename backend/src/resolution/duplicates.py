import re
import os
import json
import logging
import asyncio
import httpx
from rapidfuzz import fuzz, process as rf_process

logger = logging.getLogger(__name__)

_GEMINI_URL_TEMPLATE = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key={api_key}"

# rapidfuzz.fuzz.ratio() returns 0-100 (roughly equivalent scale to
# difflib's 0-1 ratio × 100). 85 mirrors the old > 0.85 threshold.
FUZZY_THRESHOLD = 85

# How many Gemini duplicate-confirmation calls we allow in flight at once.
# These are independent network calls, so concurrency is safe — this is
# the single biggest lever on wall-clock time for large playlists.
LLM_CONCURRENCY = 8


def normalize_title(title: str) -> str:
    """Normalize title by lowercasing, removing brackets/parenthesis contents, and cleaning symbols."""
    t = title.lower()
    t = re.sub(r'[\(\[\{].*?[\)\]\}]', '', t)
    t = re.sub(r'[^a-z0-9\s]', '', t)
    return " ".join(t.split())


async def confirm_near_duplicate_with_llm(new_title: str, existing_title: str) -> bool:
    """LLM fallback to verify if two titles are near-duplicates of the same underlying song."""
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        logger.warning("GEMINI_API_KEY is not set. Skipping LLM duplicate verification (defaulting to True).")
        return True

    prompt = (
        "You are a music playlist deduplication assistant.\n"
        "Your task is to decide whether two song titles represent the same underlying song for playlist deduplication purposes.\n"
        "We want to avoid adding duplicates. For example, 'Snowfall' and 'Snowfall (Slowed + Reverb)' or 'Snowfall (Acoustic)' are the same song.\n"
        "But 'Snowfall' and 'Snowfall Part 2' or different songs with similar names are NOT the same song.\n\n"
        f"Song 1 (new candidate): \"{new_title}\"\n"
        f"Song 2 (already in playlist): \"{existing_title}\"\n\n"
        "Return a JSON object with this exact schema:\n"
        "{\n"
        "  \"is_same_song\": true/false,\n"
        "  \"reason\": \"brief explanation\"\n"
        "}\n"
    )

    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"responseMimeType": "application/json"},
    }

    url = _GEMINI_URL_TEMPLATE.format(api_key=api_key)
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.post(url, headers={"Content-Type": "application/json"}, json=payload)
        if res.status_code != 200:
            logger.error("Gemini duplicate check failed: %d - %s", res.status_code, res.text)
            return True
        data = res.json()
        raw_text = data["candidates"][0]["content"]["parts"][0]["text"]
        raw_text = re.sub(r"^```(?:json)?\s*", "", raw_text.strip(), flags=re.I)
        raw_text = re.sub(r"\s*```\s*$", "", raw_text)
        parsed = json.loads(raw_text)
        return bool(parsed.get("is_same_song", True))
    except Exception:
        logger.exception("Error in LLM duplicate verification:")
        return True


async def check_duplicates(
    resolved_matches: list[dict],
    existing_tracks: list[dict],
) -> dict:
    """
    Checks resolvedMatches against existing_tracks and batch additions.

    Perf notes (this is the fast rewrite):
      - Exact normalized-title matches use O(1) dict lookups instead of
        looping + difflib on every existing track.
      - Fuzzy matches use rapidfuzz.process.extractOne, which is a single
        C-optimized call per candidate instead of N python-level
        SequenceMatcher calls.
      - All independent LLM confirmation calls (candidate-level prescan)
        run concurrently via asyncio.gather, bounded by LLM_CONCURRENCY,
        instead of one at a time. This is the change that matters most —
        on a 400-track playlist the old code could serialize 20-30 Gemini
        calls back to back (~1-2s each = 30-60s). Now they overlap.

    Returns:
    {
      "exact": [idx_of_exact_duplicates],
      "nearDuplicate": {idx_of_near_duplicate: existing_title},
      "exactTrackIds": [track_ids],
      "nearDuplicateTrackIds": {track_id: existing_title}
    }
    """
    existing_ids = {t["id"] for t in existing_tracks if t.get("id")}

    existing_normalized_map: dict[str, str] = {}
    for t in existing_tracks:
        raw_title = t.get("title") or t.get("name") or ""
        if raw_title:
            norm = normalize_title(raw_title)
            if norm and norm not in existing_normalized_map:
                existing_normalized_map[norm] = raw_title
    existing_norm_list = list(existing_normalized_map.keys())

    seen_ids = set(existing_ids)
    in_batch_normalized = dict(existing_normalized_map)

    exact_indexes: list[int] = []
    near_duplicate_indexes: dict[int, str] = {}
    exact_track_ids: list[str] = []
    near_duplicate_track_ids: dict[str, str] = {}
    llm_cache: dict[tuple[str, str], bool] = {}

    async def cached_llm_check(new_t: str, exist_t: str) -> bool:
        cache_key = (new_t.lower(), exist_t.lower())
        if cache_key not in llm_cache:
            llm_cache[cache_key] = await confirm_near_duplicate_with_llm(new_t, exist_t)
        return llm_cache[cache_key]

    # ── Phase 1: gather every unique candidate across all matches ─────────────
    unique_candidates_by_id: dict[str, dict] = {}
    for match in resolved_matches:
        if not match:
            continue
        candidates = []
        if match.get("chosen"):
            candidates.append(match["chosen"])
        candidates.extend(match.get("topCandidates") or [])
        candidates.extend(match.get("allCandidates") or [])
        for c in candidates:
            cid = c.get("id")
            if cid and cid not in unique_candidates_by_id:
                unique_candidates_by_id[cid] = c

    # ── Phase 2: fast exact + fuzzy prescan (no awaiting yet) ─────────────────
    # cid -> (candidate_title, matched_existing_title) for anything that needs
    # an LLM opinion before we can call it a duplicate.
    pending_confirmation: dict[str, tuple[str, str]] = {}

    for cid, c in unique_candidates_by_id.items():
        if cid in existing_ids:
            exact_track_ids.append(cid)
            continue

        ctitle = c.get("title") or ""
        if not ctitle:
            continue
        norm_c = normalize_title(ctitle)
        if not norm_c:
            continue

        # Exact normalized-title match — O(1), no LLM needed.
        if norm_c in existing_normalized_map:
            near_duplicate_track_ids[cid] = existing_normalized_map[norm_c]
            continue

        if not existing_norm_list:
            continue

        best = rf_process.extractOne(
            norm_c, existing_norm_list, scorer=fuzz.ratio, score_cutoff=FUZZY_THRESHOLD
        )
        if best:
            matched_norm, _score, _idx = best
            raw_exist = existing_normalized_map[matched_norm]
            pending_confirmation[cid] = (ctitle, raw_exist)

    # ── Phase 3: run every unique LLM confirmation concurrently ───────────────
    unique_pairs: dict[tuple[str, str], tuple[str, str]] = {}
    for ctitle, raw_exist in pending_confirmation.values():
        key = (ctitle.lower(), raw_exist.lower())
        unique_pairs.setdefault(key, (ctitle, raw_exist))

    if unique_pairs:
        semaphore = asyncio.Semaphore(LLM_CONCURRENCY)

        async def _verify(key: tuple[str, str], pair: tuple[str, str]):
            new_t, exist_t = pair
            async with semaphore:
                result = await cached_llm_check(new_t, exist_t)
            return key, result

        verify_results = dict(
            await asyncio.gather(*(_verify(k, v) for k, v in unique_pairs.items()))
        )
    else:
        verify_results = {}

    for cid, (ctitle, raw_exist) in pending_confirmation.items():
        key = (ctitle.lower(), raw_exist.lower())
        if verify_results.get(key):
            near_duplicate_track_ids[cid] = raw_exist

    # ── Phase 4: index-level, in-order batch dedup ────────────────────────────
    # This one stays sequential on purpose — item 5 in the batch can duplicate
    # item 2 in the *same* batch, so later songs depend on earlier decisions.
    # It's bounded by song count (not candidate count), so it's cheap even
    # unoptimized — but we still use rapidfuzz + the cache for speed.
    for i, match in enumerate(resolved_matches):
        if not match or match.get("status") == "error":
            continue

        proposed = None
        if match.get("chosen"):
            proposed = match["chosen"]
        elif match.get("status") == "review" and match.get("topCandidates"):
            proposed = match["topCandidates"][0]

        if not proposed:
            continue

        pid = proposed["id"]
        ptitle = proposed.get("title") or ""
        norm_p = normalize_title(ptitle)

        if pid in seen_ids:
            exact_indexes.append(i)
            continue

        is_near_dup = False
        matched_existing_title = None

        if norm_p and norm_p in in_batch_normalized:
            is_near_dup = True
            matched_existing_title = in_batch_normalized[norm_p]
        else:
            in_batch_list = list(in_batch_normalized.keys())
            if norm_p and in_batch_list:
                best = rf_process.extractOne(
                    norm_p, in_batch_list, scorer=fuzz.ratio, score_cutoff=FUZZY_THRESHOLD
                )
                if best:
                    matched_norm, _score, _idx = best
                    raw_title = in_batch_normalized[matched_norm]
                    if await cached_llm_check(ptitle, raw_title):
                        is_near_dup = True
                        matched_existing_title = raw_title

        if is_near_dup:
            near_duplicate_indexes[i] = matched_existing_title
            seen_ids.add(pid)
            if norm_p:
                in_batch_normalized[norm_p] = ptitle
        else:
            seen_ids.add(pid)
            if norm_p:
                in_batch_normalized[norm_p] = ptitle

    return {
        "exact": exact_indexes,
        "nearDuplicate": near_duplicate_indexes,
        "exactTrackIds": exact_track_ids,
        "nearDuplicateTrackIds": near_duplicate_track_ids,
    }