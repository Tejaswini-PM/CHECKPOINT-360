from __future__ import annotations

import asyncio
import json
import logging
import random
from datetime import datetime, timezone
from typing import Dict, List, Optional, Set, Tuple

from fastapi import WebSocket
from sqlalchemy.orm import Session

from .config import DEFAULT_SIM_INTERVAL_SECONDS
from .database import SessionLocal
from .geo import compute_cumulative_km, haversine_km, interpolate_along_polyline
from .models import Alert, CheckPost, GpsPosition, TrackingEvent, Vehicle, VehicleRoute
from .seed import seed_database
from .serializers import build_checkposts_snapshot, iso_utc, serialize_alert, serialize_vehicle

logger = logging.getLogger("checkpoint360.simulator")

# Realistic simulated speed ranges per category (demo parameters, km/h)
SPEED_RANGES: Dict[str, Tuple[float, float]] = {
    "Car": (25.0, 65.0),
    "Bike": (20.0, 55.0),
    "Truck": (15.0, 40.0),
    "Bus": (20.0, 45.0),
}


class ConnectionManager:
    """Single shared WebSocket broadcast manager."""

    def __init__(self) -> None:
        self.active_connections: Set[WebSocket] = set()
        self._lock = asyncio.Lock()

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        async with self._lock:
            self.active_connections.add(ws)

    async def disconnect(self, ws: WebSocket) -> None:
        async with self._lock:
            self.active_connections.discard(ws)

    async def broadcast(self, payload: dict) -> None:
        if not self.active_connections:
            return
        message = json.dumps(payload)
        dead: List[WebSocket] = []
        async with self._lock:
            targets = list(self.active_connections)
        for ws in targets:
            try:
                await ws.send_text(message)
            except Exception:
                dead.append(ws)
        if dead:
            async with self._lock:
                for ws in dead:
                    self.active_connections.discard(ws)


class TrackingSimulator:
    def __init__(self, manager: ConnectionManager) -> None:
        self.manager = manager
        self.running: bool = True
        self.interval_seconds: int = DEFAULT_SIM_INTERVAL_SECONDS
        self.speed_multiplier: float = 1.0
        self.tick_count: int = 0
        self.last_tick_at: Optional[datetime] = None
        self._task: Optional[asyncio.Task] = None
        self._route_cache: Dict[str, Tuple[List[List[float]], List[float], float]] = {}
        self._rng = random.Random()
        self._tick_lock = asyncio.Lock()

    def status(self) -> dict:
        return {
            "running": self.running,
            "interval_seconds": self.interval_seconds,
            "speed_multiplier": self.speed_multiplier,
            "tick_count": self.tick_count,
            "last_tick_at": iso_utc(self.last_tick_at),
            "connected_clients": len(self.manager.active_connections),
        }

    def start_loop(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._loop())

    async def stop_loop(self) -> None:
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass

    def _get_route_geometry(self, db: Session, route_id: str) -> Tuple[List[List[float]], List[float], float]:
        if route_id not in self._route_cache:
            route = db.query(VehicleRoute).filter(VehicleRoute.id == route_id).first()
            if not route:
                raise RuntimeError(f"Route {route_id} not found")
            coords = json.loads(route.coordinates_json)
            cum = compute_cumulative_km(coords)
            total = max(cum[-1], 0.1)
            self._route_cache[route_id] = (coords, cum, total)
        return self._route_cache[route_id]

    def _next_alert_id(self, db: Session) -> str:
        last = db.query(Alert).order_by(Alert.id.desc()).first()
        if not last:
            return "ALT-0001"
        try:
            num = int(last.id.split("-")[-1]) + 1
        except Exception:
            num = db.query(Alert).count() + 1
        return f"ALT-{num:04d}"

    async def _loop(self) -> None:
        logger.info("GPS Tracking Simulator loop started (interval=%ss)", self.interval_seconds)
        # Perform an immediate initial tick timestamp without jumping positions
        self.last_tick_at = datetime.now(timezone.utc)
        while True:
            await asyncio.sleep(self.interval_seconds)
            if not self.running:
                continue
            try:
                await self.step_once()
            except Exception as exc:
                logger.exception("Simulator tick error: %s", exc)

    async def step_once(self) -> dict:
        async with self._tick_lock:
            now = datetime.now(timezone.utc)
            new_alerts_payload: List[dict] = []

            db = SessionLocal()
            try:
                vehicles = db.query(Vehicle).order_by(Vehicle.id).all()
                check_posts = db.query(CheckPost).order_by(CheckPost.id).all()
                if not vehicles or not check_posts:
                    return {}

                for v in vehicles:
                    # CRITICAL: Suspicious vehicles remain STATIC & FROZEN at their last recorded coordinates!
                    if v.risk_status == "SUSPICIOUS" or v.movement_frozen:
                        v.current_speed_kmh = 0.0
                        v.tracking_status = "FROZEN_SUSPICIOUS" if v.risk_status == "SUSPICIOUS" else "PAUSED_REVIEW"
                        nearest_cp = min(
                            check_posts,
                            key=lambda cp: haversine_km(v.current_lat, v.current_lon, cp.latitude, cp.longitude),
                        )
                        nearest_dist = round(
                            haversine_km(v.current_lat, v.current_lon, nearest_cp.latitude, nearest_cp.longitude),
                            2,
                        )
                        v.nearest_check_post_id = nearest_cp.id
                        v.distance_to_cp_km = nearest_dist
                        v.in_cp_proximity = nearest_dist <= nearest_cp.proximity_radius_km
                        continue

                    # Respect vehicles registered as stationary (real officer GPS coordinates)
                    if v.join_live_sim is False:
                        # Still recompute nearest check post in case a new check post was added
                        nearest_cp = min(
                            check_posts,
                            key=lambda cp: haversine_km(v.current_lat, v.current_lon, cp.latitude, cp.longitude),
                        )
                        nearest_dist = round(
                            haversine_km(v.current_lat, v.current_lon, nearest_cp.latitude, nearest_cp.longitude),
                            2,
                        )
                        v.nearest_check_post_id = nearest_cp.id
                        v.distance_to_cp_km = nearest_dist
                        v.in_cp_proximity = nearest_dist <= nearest_cp.proximity_radius_km
                        v.tracking_status = "STATIONARY"
                        continue

                    coords, cum, total_km = self._get_route_geometry(db, v.route_id)
                    low, high = SPEED_RANGES.get(v.category, (25.0, 50.0))

                    # Gently adjust speed for realism
                    jitter = self._rng.uniform(-4.5, 4.5)
                    new_speed = max(low, min(high, v.current_speed_kmh + jitter))

                    # Move along route for the 10-second tick.
                    # Multiply by a visual demo factor (3.0x base) when multiplier=1.0 so movement
                    # along a 40-85km district highway is unmistakably visible every 10 seconds to judges,
                    # while still moving realistically along the actual OSM road!
                    effective_seconds = self.interval_seconds * 3.0 * self.speed_multiplier
                    distance_moved_km = new_speed * (effective_seconds / 3600.0)
                    delta_progress = distance_moved_km / total_km

                    next_progress = v.route_progress + delta_progress * v.route_direction
                    next_dir = v.route_direction

                    if next_progress >= 1.0:
                        next_progress = 1.0 - (next_progress - 1.0)
                        next_dir = -1
                        v.origin, v.destination = v.destination, v.origin
                    elif next_progress <= 0.0:
                        next_progress = abs(next_progress)
                        next_dir = 1
                        v.origin, v.destination = v.destination, v.origin

                    next_progress = max(0.0, min(1.0, next_progress))
                    lat, lon, hdg, comp = interpolate_along_polyline(coords, cum, next_progress, next_dir)

                    prev_in_prox = v.in_cp_proximity
                    prev_cp_id = v.nearest_check_post_id

                    # Nearest check post proximity calculation
                    nearest_cp = check_posts[0]
                    nearest_dist = float("inf")
                    for cp in check_posts:
                        d = haversine_km(lat, lon, cp.latitude, cp.longitude)
                        if d < nearest_dist:
                            nearest_dist = d
                            nearest_cp = cp
                    nearest_dist = round(nearest_dist, 2)
                    in_prox = nearest_dist <= nearest_cp.proximity_radius_km

                    v.current_lat = lat
                    v.current_lon = lon
                    v.current_speed_kmh = round(new_speed, 1)
                    v.heading_deg = hdg
                    v.compass_dir = comp
                    v.route_progress = next_progress
                    v.route_direction = next_dir
                    v.nearest_check_post_id = nearest_cp.id
                    v.distance_to_cp_km = nearest_dist
                    v.in_cp_proximity = in_prox
                    v.tracking_status = "APPROACHING_CP" if in_prox else "MOVING"
                    v.last_updated = now

                    # Persist historical GPS position
                    db.add(
                        GpsPosition(
                            vehicle_id=v.id,
                            latitude=lat,
                            longitude=lon,
                            speed_kmh=v.current_speed_kmh,
                            heading_deg=hdg,
                            risk_status=v.risk_status,
                            check_post_id=nearest_cp.id,
                            recorded_at=now,
                        )
                    )

                    # Proximity entry alert (deduplicated: only emit on entering a check post radius)
                    if in_prox and (not prev_in_prox or prev_cp_id != nearest_cp.id):
                        nearest_cp.last_activity = now
                        dedup_key = f"prox:{v.id}:{nearest_cp.id}"
                        existing = (
                            db.query(Alert)
                            .filter(Alert.dedup_key == dedup_key, Alert.status == "ACTIVE")
                            .first()
                        )
                        if not existing:
                            sev = "WARNING" if v.risk_status != "NORMAL" else "INFO"
                            title = (
                                f"FLAGGED VEHICLE NEAR {nearest_cp.id} — {v.id}"
                                if v.risk_status == "SUSPICIOUS"
                                else f"Check-Post Proximity — {v.id} near {nearest_cp.id}"
                            )
                            reason = (
                                f"{v.registration_number} ({v.category}) entered {nearest_cp.name} "
                                f"proximity radius ({nearest_dist:.2f} km away). Demo proximity notification."
                            )
                            alert = Alert(
                                id=self._next_alert_id(db),
                                alert_type="PROXIMITY_ALERT",
                                severity=sev,
                                title=title,
                                reason=reason,
                                vehicle_id=v.id,
                                check_post_id=nearest_cp.id,
                                dedup_key=dedup_key,
                                status="ACTIVE",
                                created_at=now,
                            )
                            db.add(alert)
                            db.flush()
                            new_alerts_payload.append(serialize_alert(alert))

                            db.add(
                                TrackingEvent(
                                    vehicle_id=v.id,
                                    check_post_id=nearest_cp.id,
                                    event_type="CP_PROXIMITY_ENTER",
                                    title=title,
                                    description=reason,
                                    latitude=lat,
                                    longitude=lon,
                                    speed_kmh=v.current_speed_kmh,
                                    severity=sev,
                                    created_at=now,
                                )
                            )

                # Keep GPS history bounded for fast SQLite performance (latest 12000 rows)
                total_gps = db.query(GpsPosition).count()
                if total_gps > 12000:
                    cutoff_rows = (
                        db.query(GpsPosition.id)
                        .order_by(GpsPosition.id.asc())
                        .limit(total_gps - 10000)
                        .all()
                    )
                    if cutoff_rows:
                        db.query(GpsPosition).filter(
                            GpsPosition.id.in_([r[0] for r in cutoff_rows])
                        ).delete(synchronize_session=False)

                db.commit()
                self.tick_count += 1
                self.last_tick_at = now

                vehicles_payload = [serialize_vehicle(v) for v in vehicles]
                checkposts_payload = build_checkposts_snapshot(db)
            finally:
                db.close()

            packet = {
                "type": "tracking_update",
                "simulation": self.status(),
                "vehicles": vehicles_payload,
                "check_posts": checkposts_payload,
                "new_alerts": new_alerts_payload,
                "timestamp": iso_utc(now),
            }
            await self.manager.broadcast(packet)
            return packet

    async def broadcast_snapshot(self, event_type: str = "state_sync", extra: Optional[dict] = None) -> None:
        db = SessionLocal()
        try:
            vehicles = db.query(Vehicle).order_by(Vehicle.id).all()
            vehicles_payload = [serialize_vehicle(v) for v in vehicles]
            checkposts_payload = build_checkposts_snapshot(db)
            alerts = db.query(Alert).order_by(Alert.created_at.desc()).limit(40).all()
            alerts_payload = [serialize_alert(a) for a in alerts]
        finally:
            db.close()

        packet = {
            "type": event_type,
            "simulation": self.status(),
            "vehicles": vehicles_payload,
            "check_posts": checkposts_payload,
            "alerts": alerts_payload,
            "timestamp": iso_utc(datetime.now(timezone.utc)),
        }
        if extra:
            packet.update(extra)
        await self.manager.broadcast(packet)

    async def reset_demo(self) -> dict:
        async with self._tick_lock:
            db = SessionLocal()
            try:
                self._route_cache.clear()
                seed_database(db, force_reset_vehicles=True)
                self.tick_count = 0
                self.last_tick_at = datetime.now(timezone.utc)
            finally:
                db.close()
        await self.broadcast_snapshot("demo_reset")
        return self.status()
