import logging
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, field_validator

from ..auth import require_spotify_user
from ..gemini import GeminiError
from .basic_parser import parse_list
from .llm_fallback import extract_with_llm

logger = logging.getLogger(__name__)
router = APIRouter()


class ParseLLMRequest(BaseModel):
    raw_text: str

    @field_validator("raw_text")
    @classmethod
    def not_empty(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("raw_text must not be empty.")
        if len(v) > 20000:
            raise ValueError("raw_text must be 20000 characters or fewer.")
        return v


class Song(BaseModel):
    title: str
    artist: str | None


class ParseLLMResponse(BaseModel):
    songs: list[Song]
    playlistName: str = ""
    playlistDescription: str = ""
    method: Literal["ai", "basic"] = "ai"


@router.post("/parse/llm", response_model=ParseLLMResponse, dependencies=[Depends(require_spotify_user)])
async def parse_llm(body: ParseLLMRequest) -> ParseLLMResponse:
    """
    POST /api/parse/llm
    Body:    { "raw_text": "..." }
    Returns: {
        "songs": [{ "title": "...", "artist": "..." | null }],
        "playlistName": "Short evocative name",
        "playlistDescription": "One-line description.",
        "method": "ai" | "basic"
    }

    If Gemini is unavailable and the text is a tidy list, it is parsed without
    AI instead ("basic"). Anything else is a 502 with the original reason.
    """
    try:
        result = await extract_with_llm(body.raw_text)
    except GeminiError as exc:
        songs = parse_list(body.raw_text)
        if songs is None:
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        logger.warning("Gemini unavailable (%s); parsed %d songs without it.", exc, len(songs))
        return ParseLLMResponse(songs=[Song(**s) for s in songs], method="basic")

    return ParseLLMResponse(
        songs=[Song(**s) for s in result["songs"]],
        playlistName=result.get("playlistName", ""),
        playlistDescription=result.get("playlistDescription", ""),
    )


@router.post("/parse/basic", response_model=ParseLLMResponse)
async def parse_basic(body: ParseLLMRequest) -> ParseLLMResponse:
    """Instant extraction without AI. 422 if the text is not a tidy list."""
    songs = parse_list(body.raw_text)
    if songs is None:
        raise HTTPException(
            status_code=422,
            detail="This text is not a simple list. Put one song per line, like: Title - Artist",
        )
    return ParseLLMResponse(songs=[Song(**s) for s in songs], method="basic")
