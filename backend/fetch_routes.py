"""
Fetch real road-following highway geometry for the 7 Shivamogga transportation
corridors from the public OSRM routing server (OpenStreetMap road network) and
save locally to backend/app/data/shivamogga_routes.json.

This runs once at development/setup time so the live hackathon demo works
smoothly and deterministically without relying on live routing API calls.
"""
from __future__ import annotations

import json
import math
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import List, Tuple

OUT_PATH = Path(__file__).resolve().parent / "app" / "data" / "shivamogga_routes.json"

# Coordinates are [lat, lon]
CORRIDORS = [
    {
        "id": "COR-1",
        "code": "NH-69E",
        "name": "East / Southeast — NH 69 (Bhadravathi – Bengaluru Dir.)",
        "short_name": "Bhadravathi (NH 69)",
        "direction": "EAST / SOUTHEAST",
        "highway": "NH 69",
        "color": "#2563eb",
        "waypoints": [
            [13.9299, 75.5681],  # Shivamogga City
            [13.9239, 75.6054],  # Harige
            [13.9035, 75.6435],  # Machenahalli
            [13.8485, 75.7050],  # Bhadravathi
            [13.7905, 75.7580],  # Toward Tarikere / Bengaluru
        ],
    },
    {
        "id": "COR-2",
        "code": "NH-69NW",
        "name": "Northwest — NH 69 (Ayanur – Anandapuram – Sagara – Honnavar Dir.)",
        "short_name": "Sagara (NH 69)",
        "direction": "NORTHWEST",
        "highway": "NH 69",
        "color": "#0d9488",
        "waypoints": [
            [13.9299, 75.5681],  # Shivamogga City
            [14.0067, 75.4378],  # Ayanur
            [14.0695, 75.2356],  # Anandapuram
            [14.1670, 75.0298],  # Sagara
        ],
    },
    {
        "id": "COR-3",
        "code": "NH-169SW",
        "name": "Southwest — NH 169 (Mandli – Gajanuru – Thirthahalli – Mangaluru Dir.)",
        "short_name": "Thirthahalli (NH 169)",
        "direction": "SOUTHWEST",
        "highway": "NH 169",
        "color": "#7c3aed",
        "waypoints": [
            [13.9299, 75.5681],  # Shivamogga City
            [13.9074, 75.5453],  # Mandli
            [13.8473, 75.5240],  # Gajanuru
            [13.6889, 75.2439],  # Thirthahalli
        ],
    },
    {
        "id": "COR-4",
        "code": "SH-NE",
        "name": "Northeast — Holehonnur – Channagiri – Davanagere – Chitradurga Dir.",
        "short_name": "Holehonnur (NE)",
        "direction": "NORTHEAST",
        "highway": "SH 65 / Holehonnur Rd",
        "color": "#ea580c",
        "waypoints": [
            [13.9299, 75.5681],  # Shivamogga City
            [14.0042, 75.6762],  # Holehonnur
            [14.0268, 75.8250],  # Toward Channagiri / Davanagere
        ],
    },
    {
        "id": "COR-5",
        "code": "SH-25N",
        "name": "North — SH 25 (Honnali – Harihar – Hosapete Dir.)",
        "short_name": "Honnali (SH 25)",
        "direction": "NORTH",
        "highway": "SH 25",
        "color": "#0284c7",
        "waypoints": [
            [13.9299, 75.5681],  # Shivamogga City
            [14.0600, 75.6050],  # Mid-point on SH 25
            [14.2389, 75.6436],  # Honnali
        ],
    },
    {
        "id": "COR-6",
        "code": "SOWL-NNW",
        "name": "North-Northwest — Sowlanga Road – Shikaripura – Soraba Dir.",
        "short_name": "Shikaripura (Sowlanga Rd)",
        "direction": "NORTH-NORTHWEST",
        "highway": "SH 1 / Sowlanga Rd",
        "color": "#d97706",
        "waypoints": [
            [13.9299, 75.5681],  # Shivamogga City
            [14.1228, 75.4744],  # Sowlanga
            [14.2704, 75.3562],  # Shikaripura
        ],
    },
    {
        "id": "COR-7",
        "code": "UMB-S",
        "name": "South — Umblebailu – Narasimharajapura – Chikkamagaluru Dir.",
        "short_name": "Umblebailu – NR Pura (S)",
        "direction": "SOUTH",
        "highway": "SH 26 / NR Pura Rd",
        "color": "#db2777",
        "waypoints": [
            [13.9299, 75.5681],  # Shivamogga City
            [13.8294, 75.5917],  # Umblebailu
            [13.6880, 75.5450],  # Toward NR Pura
            [13.6143, 75.5180],  # Narasimharajapura
        ],
    },
]


def haversine_m(a: List[float], b: List[float]) -> float:
    r = 6371000.0
    lat1, lon1 = math.radians(a[0]), math.radians(a[1])
    lat2, lon2 = math.radians(b[0]), math.radians(b[1])
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def resample_polyline(points: List[List[float]], step_m: float = 120.0) -> List[List[float]]:
    """Resample polyline to approximately uniform spacing for crisp smooth map rendering."""
    if len(points) < 2:
        return points
    out = [[round(points[0][0], 6), round(points[0][1], 6)]]
    accum = 0.0
    for i in range(1, len(points)):
        d = haversine_m(points[i - 1], points[i])
        accum += d
        if accum >= step_m or i == len(points) - 1:
            out.append([round(points[i][0], 6), round(points[i][1], 6)])
            accum = 0.0
    return out


def fetch_osrm(waypoints: List[List[float]]) -> Tuple[List[List[float]], float, str]:
    coords = ";".join(f"{lon},{lat}" for lat, lon in waypoints)
    url = f"https://router.project-osrm.org/route/v1/driving/{coords}?overview=full&geometries=geojson"
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "CHECKPOINT-360-Hackathon-GIS/1.0"},
    )
    with urllib.request.urlopen(req, timeout=25) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    if data.get("code") != "Ok" or not data.get("routes"):
        raise RuntimeError(f"OSRM error: {data.get('code')}")
    route = data["routes"][0]
    raw_latlon = [[c[1], c[0]] for c in route["geometry"]["coordinates"]]
    dist_km = round(route["distance"] / 1000.0, 2)
    return resample_polyline(raw_latlon, step_m=100.0), dist_km, "osrm_osm"


def main() -> None:
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    result = {
        "source": "OpenStreetMap road network via OSRM",
        "generated_for": "CHECKPOINT 360 - Shivamogga District",
        "hub": {"name": "Shivamogga City (Gateway to Malnad)", "lat": 13.9299, "lon": 75.5681},
        "corridors": [],
    }
    for cor in CORRIDORS:
        print(f"Fetching {cor['id']} ({cor['short_name']})...")
        try:
            pts, dist_km, source = fetch_osrm(cor["waypoints"])
            print(f"  OK: {len(pts)} road points, {dist_km} km ({source})")
        except Exception as exc:
            print(f"  WARN: OSRM failed ({exc}), marking illustrative fallback")
            pts = cor["waypoints"]
            dist_km = round(sum(haversine_m(pts[i], pts[i + 1]) for i in range(len(pts) - 1)) / 1000.0, 2)
            source = "illustrative_fallback"
        result["corridors"].append(
            {
                "id": cor["id"],
                "code": cor["code"],
                "name": cor["name"],
                "short_name": cor["short_name"],
                "direction": cor["direction"],
                "highway": cor["highway"],
                "color": cor["color"],
                "source": source,
                "distance_km": dist_km,
                "coordinates": pts,
            }
        )
        time.sleep(0.5)

    OUT_PATH.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(f"Saved {OUT_PATH}")


if __name__ == "__main__":
    main()
