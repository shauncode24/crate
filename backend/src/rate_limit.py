"""
rate_limit.py — per-client sliding-window limit, held in memory.

Enough for a single backend process. Behind a reverse proxy, run uvicorn with
--proxy-headers so the client address is the real one.
"""

from __future__ import annotations
import time
from collections import defaultdict, deque

WINDOW_SECONDS = 60.0


class RateLimiter:
    def __init__(self) -> None:
        self._hits: defaultdict[str, deque[float]] = defaultdict(deque)

    def allow(self, key: str, limit: int, now: float | None = None) -> bool:
        now = time.monotonic() if now is None else now
        if len(self._hits) > 10_000:   # drop idle clients
            self._hits = defaultdict(deque, {
                k: v for k, v in self._hits.items() if v and now - v[-1] < WINDOW_SECONDS
            })
        hits = self._hits[key]
        while hits and now - hits[0] >= WINDOW_SECONDS:
            hits.popleft()
        if len(hits) >= limit:
            return False
        hits.append(now)
        return True
