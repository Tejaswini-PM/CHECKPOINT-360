from __future__ import annotations

import logging
import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env", override=False)

logger = logging.getLogger("checkpoint360.config")

DATA_DIR = Path(__file__).resolve().parent / "data"
STORAGE_ROOT = Path(os.getenv("CHECKPOINT360_DATA_DIR", str(BASE_DIR)))
UPLOADS_DIR = STORAGE_ROOT / "uploads"
DB_PATH = STORAGE_ROOT / "checkpoint360.db"
ROUTES_FILE = DATA_DIR / "shivamogga_routes.json"
FRONTEND_DIST_DIR = Path(
    os.getenv("FRONTEND_DIST_DIR", str(BASE_DIR.parent / "frontend" / "dist"))
)

_RAW_DATABASE_URL = os.getenv("DATABASE_URL", "").strip()
if _RAW_DATABASE_URL.startswith("postgres://"):
    # SQLAlchemy 2.x requires 'postgresql://' instead of legacy 'postgres://'
    _RAW_DATABASE_URL = "postgresql://" + _RAW_DATABASE_URL[len("postgres://") :]
DATABASE_URL = _RAW_DATABASE_URL or f"sqlite:///{DB_PATH.as_posix()}"

DEBUG = os.getenv("DEBUG", "false").strip().lower() in ("1", "true", "yes", "on")

_DEFAULT_JWT_SECRET = "checkpoint-360-shivamogga-demo-secret-key-2026-change-in-prod"
JWT_SECRET = os.getenv("JWT_SECRET", _DEFAULT_JWT_SECRET).strip() or _DEFAULT_JWT_SECRET
if JWT_SECRET == _DEFAULT_JWT_SECRET and (os.getenv("RENDER") or os.getenv("ENVIRONMENT") == "production"):
    logger.warning(
        "SECURITY WARNING: Default JWT_SECRET is active in production. Set JWT_SECRET in environment variables."
    )

JWT_ALGORITHM = "HS256"
JWT_EXPIRE_HOURS = 12

CORS_ORIGINS = [
    origin.strip().rstrip("/")
    for origin in os.getenv("CORS_ORIGINS", "*").split(",")
    if origin.strip()
]
if not CORS_ORIGINS:
    CORS_ORIGINS = ["*"]

DEFAULT_SIM_INTERVAL_SECONDS = 10
DEFAULT_PROXIMITY_RADIUS_KM = 2.5

# Ensure runtime directories exist
STORAGE_ROOT.mkdir(parents=True, exist_ok=True)
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
