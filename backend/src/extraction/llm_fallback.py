# Runs server-side so the API key never leaves the backend.
# The frontend calls POST /api/parse/llm and gets back {songs, playlistName, playlistDescription}.

import os

from ..gemini import GeminiError, generate_json

_PROMPT_PATH = os.path.join(os.path.dirname(__file__), "prompts", "music_extraction.txt")


def _load_system_prompt() -> str:
    """Loads the system instruction prompt from its dedicated text file."""
    with open(_PROMPT_PATH, "r", encoding="utf-8") as f:
        return f.read().strip()


async def extract_with_llm(raw_text: str) -> dict:
    """
    Sends raw_text to the Gemini API and returns extracted song entries plus
    a suggested playlist name and description — all in one LLM call.

    Returns:
        {
            "songs": [{"title": str, "artist": str | None}],
            "playlistName": str,
            "playlistDescription": str,
        }

    Raises:
        GeminiError: if the key is unset, the API call fails,
                     or the model returns something unusable.
    """
    parsed = await generate_json(raw_text, system_prompt=_load_system_prompt(), timeout=120.0)

    # ── Handle new object shape: {songs, playlistName, playlistDescription} ──
    if isinstance(parsed, dict):
        raw_songs = parsed.get("songs", [])
        playlist_name = str(parsed.get("playlistName", "")).strip()
        playlist_description = str(parsed.get("playlistDescription", "")).strip()
    elif isinstance(parsed, list):
        # Backwards-compat: bare list (old prompt / fallback)
        raw_songs = parsed
        playlist_name = ""
        playlist_description = ""
    else:
        raise GeminiError("The AI returned an unexpected response. Please try again.")

    songs = [
        {
            "title": entry["title"].strip(),
            "artist": (
                entry["artist"].strip()
                if isinstance(entry.get("artist"), str)
                and entry["artist"].strip().lower() not in ("", "null", "none", "unknown")
                else None
            ),
        }
        for entry in raw_songs
        if isinstance(entry, dict)
        and isinstance(entry.get("title"), str)
        and entry["title"].strip()
    ]

    return {
        "songs": songs,
        "playlistName": playlist_name,
        "playlistDescription": playlist_description,
    }