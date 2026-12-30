from __future__ import annotations

import json
import math
from functools import lru_cache
from typing import Dict, List, Tuple

from .config import ROUTES_FILE

EARTH_RADIUS_KM = 6371.0


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * EARTH_RADIUS_KM * math.asin(math.sqrt(min(1.0, a)))


def bearing_deg(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dl = math.radians(lon2 - lon1)
    x = math.sin(dl) * math.cos(p2)
    y = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    deg = (math.degrees(math.atan2(x, y)) + 360.0) % 360.0
    return round(deg, 1)


def compass_direction(deg: float) -> str:
    dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
    idx = int(((deg + 22.5) % 360) // 45)
    return dirs[idx]


def compute_cumulative_km(coords: List[List[float]]) -> List[float]:
    if not coords:
        return [0.0]
    cum = [0.0]
    total = 0.0
    for i in range(1, len(coords)):
        total += haversine_km(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1])
        cum.append(total)
    return cum


def interpolate_along_polyline(
    coords: List[List[float]],
    cum_km: List[float],
    progress: float,
    direction: int = 1,
) -> Tuple[float, float, float, str]:
    """
    Given a polyline and progress in [0.0, 1.0], return (lat, lon, heading_deg, compass_dir).
    `direction` is +1 (origin -> destination) or -1 (destination -> origin).
    """
    if len(coords) < 2:
        lat, lon = coords[0]
        return lat, lon, 0.0, "N"

    p = max(0.0, min(1.0, progress))
    total = cum_km[-1]
    if total <= 0.0:
        return coords[0][0], coords[0][1], 0.0, "N"

    target = p * total
    # Binary search segment
    lo, hi = 0, len(cum_km) - 2
    while lo < hi:
        mid = (lo + hi) // 2
        if cum_km[mid + 1] < target:
            lo = mid + 1
        else:
            hi = mid

    i = lo
    seg_len = cum_km[i + 1] - cum_km[i]
    t = 0.0 if seg_len <= 1e-9 else (target - cum_km[i]) / seg_len
    t = max(0.0, min(1.0, t))

    lat1, lon1 = coords[i]
    lat2, lon2 = coords[i + 1]
    lat = lat1 + (lat2 - lat1) * t
    lon = lon1 + (lon2 - lon1) * t

    if direction >= 0:
        hdg = bearing_deg(lat1, lon1, lat2, lon2)
    else:
        hdg = bearing_deg(lat2, lon2, lat1, lon1)

    return round(lat, 6), round(lon, 6), hdg, compass_direction(hdg)


@lru_cache(maxsize=1)
def load_corridors_data() -> Dict:
    if not ROUTES_FILE.exists():
        raise FileNotFoundError(
            f"Missing road geometry file: {ROUTES_FILE}. Run backend/fetch_routes.py first."
        )
    return json.loads(ROUTES_FILE.read_text(encoding="utf-8"))


def get_corridor_map() -> Dict[str, Dict]:
    data = load_corridors_data()
    return {c["id"]: c for c in data["corridors"]}
