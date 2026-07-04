from dotenv import load_dotenv
import os

_root_env = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".env.development")
load_dotenv(dotenv_path=_root_env)

import logging

# Configure root logging to write to backend/dev.log in parent directory
log_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "dev.log")
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[
        logging.FileHandler(log_file, mode="a", encoding="utf-8"),
        logging.StreamHandler()
    ]
)

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .extraction.parse_router      import router as parse_router
from .resolution.resolve_router    import router as resolve_router

app = FastAPI(title="crate-backend")

allowed_origins = os.environ.get("ALLOWED_ORIGINS", "http://127.0.0.1:5173,http://localhost:5173").split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
)

app.include_router(parse_router,   prefix="/api")
app.include_router(resolve_router, prefix="/api")