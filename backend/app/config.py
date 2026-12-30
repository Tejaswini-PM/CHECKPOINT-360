from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(__file__).resolve().parent / "data"
STORAGE_ROOT = Path(os.getenv("CHECKPOINT360_DATA_DIR", str(BASE_DIR)))
UPLOADS_DIR = STORAGE_ROOT / "uploads"
DB_PATH = STORAGE_ROOT / "checkpoint360.db"
ROUTES_FILE = DATA_DIR / "shivamogga_routes.json"
FRONTEND_DIST_DIR = Path(
    os.getenv("FRONTEND_DIST_DIR", str(BASE_DIR.parent / "frontend" / "dist"))
)

DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{DB_PATH.as_posix()}")

JWT_SECRET = os.getenv("JWT_SECRET", "checkpoint-360-shivamogga-demo-secret-key-2026-change-in-prod")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_HOURS = 12

CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "*").split(",")
    if origin.strip()
]

DEFAULT_SIM_INTERVAL_SECONDS = 10
DEFAULT_PROXIMITY_RADIUS_KM = 2.5

# Ensure runtime directories exist
STORAGE_ROOT.mkdir(parents=True, exist_ok=True)
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
