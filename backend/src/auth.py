"""
auth.py — checks that a request carries a working Spotify login.

Routes that spend our own Gemini quota depend on this, so a stranger who finds
the backend URL cannot use it. Verified tokens are remembered (hashed) for a
few minutes to avoid a Spotify call per request.
"""

from __future__ import annotations
import hashlib
import logging
import time
from collections import OrderedDict

import httpx
from fastapi import Header, HTTPException

logger = logging.getLogger(__name__)

CACHE_SECONDS = 10 * 60
MAX_CACHED = 2000

_verified: OrderedDict[str, float] = OrderedDict()   # token hash → checked at


def bearer_token(authorization: str) -> str:
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(status_code=401, detail="Authorization header must be 'Bearer <token>'")
    return token.strip()


async def _spotify_status(token: str) -> int:
    """HTTP status Spotify gives this token on /v1/me."""
    async with httpx.AsyncClient(timeout=10.0) as client:
        res = await client.get("https://api.spotify.com/v1/me", headers={"Authorization": f"Bearer {token}"})
    return res.status_code


async def require_spotify_user(
    authorization: str = Header(..., description="Bearer <spotify_access_token>"),
) -> str:
    """FastAPI dependency: returns the token, or raises 401/403/503."""
    token = bearer_token(authorization)
    key = hashlib.sha256(token.encode()).hexdigest()
    checked_at = _verified.get(key)
    if checked_at is not None and time.monotonic() - checked_at < CACHE_SECONDS:
        return token

    try:
        status = await _spotify_status(token)
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="Could not reach Spotify to check your login. Please try again.") from exc

    if status == 401:
        _verified.pop(key, None)
        raise HTTPException(status_code=401, detail="Spotify token expired or invalid — please log in again.")
    if status == 403:
        raise HTTPException(status_code=403, detail="This Spotify account is not allowed to use Crate yet.")
    if status != 200:
        logger.warning("Spotify login check returned %d", status)
        raise HTTPException(status_code=503, detail="Spotify could not confirm your login right now. Please try again.")

    _verified[key] = time.monotonic()
    _verified.move_to_end(key)
    while len(_verified) > MAX_CACHED:
        _verified.popitem(last=False)
    return token
