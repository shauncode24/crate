"""
gemini.py — the single place that talks to the Gemini API.

The key is sent as a header, never in the URL, so it can't end up in request
logs. Upstream response bodies are logged but not returned to clients.
"""

from __future__ import annotations
import asyncio
import json
import logging
import os
import re

import httpx

logger = logging.getLogger(__name__)

DEFAULT_MODEL = "gemini-3-flash-preview"
_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"


RETRY_DELAY_SECONDS = 1.5
_TRANSIENT = {500, 502, 503, 504}


class GeminiError(RuntimeError):
    """A failure whose message is safe to show to the user."""


async def generate_json(text: str, *, system_prompt: str | None = None, schema: dict | None = None, timeout: float):
    """
    Send one prompt and return the model's parsed JSON reply. `schema` (Gemini's
    OpenAPI subset) makes the model stick to that shape. One retry when the
    service is briefly overloaded.
    """
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise GeminiError("GEMINI_API_KEY is not set in the environment.")

    payload: dict = {
        "contents": [{"parts": [{"text": text}]}],
        "generationConfig": {"responseMimeType": "application/json"},
    }
    if schema:
        payload["generationConfig"]["responseSchema"] = schema
    if system_prompt:
        payload["systemInstruction"] = {"parts": [{"text": system_prompt}]}

    url = _URL.format(model=os.environ.get("GEMINI_MODEL") or DEFAULT_MODEL)
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            response = await client.post(url, headers={"x-goog-api-key": api_key}, json=payload)
            if response.status_code in _TRANSIENT:
                logger.warning("Gemini API returned %d; retrying once.", response.status_code)
                await asyncio.sleep(RETRY_DELAY_SECONDS)
                response = await client.post(url, headers={"x-goog-api-key": api_key}, json=payload)
    except httpx.TimeoutException as exc:
        raise GeminiError("The Gemini AI request timed out. Please try again.") from exc
    except httpx.HTTPError as exc:
        raise GeminiError("Could not reach the Gemini AI service.") from exc

    if response.status_code != 200:
        logger.error("Gemini API error %d: %s", response.status_code, response.text[:2000])
        if response.status_code == 429:
            raise GeminiError("Gemini quota exceeded (429). Please wait and try again.")
        raise GeminiError(f"Gemini AI request failed ({response.status_code}).")

    try:
        parts = response.json()["candidates"][0]["content"]["parts"]
        raw = "".join(p.get("text", "") for p in parts).strip()
        raw = re.sub(r"^```(?:json)?\s*", "", raw, flags=re.I)
        return json.loads(re.sub(r"\s*```\s*$", "", raw))
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        logger.error("Unusable Gemini response: %s", response.text[:2000])
        raise GeminiError("The AI returned an unreadable response. Please try again.") from exc
