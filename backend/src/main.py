import os
from contextlib import asynccontextmanager

from dotenv import load_dotenv

_here = os.path.dirname(os.path.abspath(__file__))
_root = os.path.join(_here, "..", "..")
# Real environment variables win; then .env.development, then .env.
load_dotenv(os.path.join(_root, ".env.development"))
load_dotenv(os.path.join(_root, ".env"))

import logging
from logging.handlers import RotatingFileHandler

_handlers: list[logging.Handler] = [logging.StreamHandler()]
try:
    # backend/dev.log, capped at 3 × 2 MB. Skipped on read-only filesystems.
    _handlers.append(RotatingFileHandler(
        os.path.join(_here, "..", "dev.log"), maxBytes=2_000_000, backupCount=2, encoding="utf-8",
    ))
except OSError:
    pass

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=_handlers,
)
# httpx logs full request URLs at INFO.
logging.getLogger("httpx").setLevel(logging.WARNING)

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .extraction.parse_router      import router as parse_router
from .rate_limit                   import RateLimiter
from .resolution.resolve_router    import router as resolve_router
from .resolution.spotify_resolver  import close_client

logger = logging.getLogger(__name__)

if not os.environ.get("GEMINI_API_KEY"):
    logger.warning("GEMINI_API_KEY is not set: song extraction will fail.")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield
    await close_client()


app = FastAPI(title="crate-backend", lifespan=lifespan)

_limiter = RateLimiter()


@app.middleware("http")
async def rate_limit(request: Request, call_next):
    path = request.url.path
    if request.method != "OPTIONS" and path != "/api/health":
        client = request.client.host if request.client else "unknown"
        # Extraction spends LLM quota, so it gets a tighter limit.
        costly = path == "/api/parse/llm"
        limit = int(os.environ.get("LLM_RATE_LIMIT" if costly else "RATE_LIMIT", "20" if costly else "120"))
        if not _limiter.allow(f"{client}:{'llm' if costly else 'api'}", limit):
            return JSONResponse(
                {"detail": "Rate limit exceeded. Please wait a minute and try again."},
                status_code=429, headers={"Retry-After": "60"},
            )
    return await call_next(request)


allowed_origins = [
    origin.strip().rstrip("/")
    for origin in os.environ.get("ALLOWED_ORIGINS", "http://127.0.0.1:5173,http://localhost:5173").split(",")
    if origin.strip()
]

# Added after the rate limiter so it wraps it: 429s still carry CORS headers.
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
)

app.include_router(parse_router,   prefix="/api")
app.include_router(resolve_router, prefix="/api")


@app.get("/api/health")
async def health() -> dict:
    return {"status": "ok", "llmConfigured": bool(os.environ.get("GEMINI_API_KEY"))}
