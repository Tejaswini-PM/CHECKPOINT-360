from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(__file__).resolve().parent / "data"
UPLOADS_DIR = BASE_DIR / "uploads"
DB_PATH = BASE_DIR / "checkpoint360.db"
ROUTES_FILE = DATA_DIR / "shivamogga_routes.json"

DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{DB_PATH.as_posix()}")

JWT_SECRET = os.getenv("JWT_SECRET", "checkpoint-360-shivamogga-demo-secret-key-2026-change-in-prod")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_HOURS = 12

DEFAULT_SIM_INTERVAL_SECONDS = 10
DEFAULT_PROXIMITY_RADIUS_KM = 2.5

# Ensure runtime directories exist
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
