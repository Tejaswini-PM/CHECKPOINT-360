from __future__ import annotations

from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import AuditLog, GpsPosition, TrackingEvent, User, Vehicle, VehicleRoute
from ..schemas import SpeedControlRequest
from ..serializers import (
    build_checkposts_snapshot,
    serialize_gps_position,
    serialize_route,
    serialize_tracking_event,
    serialize_vehicle,
)

router = APIRouter(prefix="/api/tracking", tags=["Tracking"])


@router.get("/live")
def get_live_tracking(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    vehicles = db.query(Vehicle).order_by(Vehicle.id).all()
    routes = db.query(VehicleRoute).order_by(VehicleRoute.id).all()
    check_posts = build_checkposts_snapshot(db)
    sim = request.app.state.simulator
    return {
        "simulation": sim.status(),
        "vehicles": [serialize_vehicle(v) for v in vehicles],
        "routes": [serialize_route(r, include_coords=True) for r in routes],
        "check_posts": check_posts,
        "hub": {"name": "Shivamogga City (Gateway to Malnad)", "lat": 13.9299, "lon": 75.5681},
    }


@router.get("/history")
def get_tracking_history(
    vehicle_id: Optional[str] = Query(default=None),
    registration: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    risk_status: Optional[str] = Query(default=None),
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    limit: int = Query(default=250, ge=10, le=1000),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    vq = db.query(Vehicle)
    if vehicle_id and vehicle_id.upper() != "ALL":
        vq = vq.filter(Vehicle.id == vehicle_id.upper())
    if category and category.upper() != "ALL":
        vq = vq.filter(Vehicle.category.ilike(category))
    if risk_status and risk_status.upper() != "ALL":
        vq = vq.filter(Vehicle.risk_status == risk_status.upper())

    matched_vehicles = vq.all()
    if registration:
        s = registration.strip().lower()
        matched_vehicles = [
            v for v in matched_vehicles if s in v.registration_number.lower() or s in v.id.lower()
        ]
    v_map = {v.id: v for v in matched_vehicles}
    v_ids = list(v_map.keys())

    if not v_ids:
        return {"records": [], "events": [], "vehicles": []}

    pq = db.query(GpsPosition).filter(GpsPosition.vehicle_id.in_(v_ids))
    if start_date:
        try:
            sd = datetime.fromisoformat(start_date.replace("Z", "+00:00"))
            pq = pq.filter(GpsPosition.recorded_at >= sd)
        except Exception:
            pass
    if end_date:
        try:
            ed = datetime.fromisoformat(end_date.replace("Z", "+00:00"))
            pq = pq.filter(GpsPosition.recorded_at <= ed)
        except Exception:
            pass

    positions = pq.order_by(GpsPosition.recorded_at.desc()).limit(limit).all()
    records = []
    for p in positions:
        v = v_map.get(p.vehicle_id)
        if not v:
            continue
        item = serialize_gps_position(p)
        item.update(
            {
                "registration_number": v.registration_number,
                "category": v.category,
                "route_id": v.route_id,
                "origin": v.origin,
                "destination": v.destination,
            }
        )
        records.append(item)

    events = (
        db.query(TrackingEvent)
        .filter(TrackingEvent.vehicle_id.in_(v_ids))
        .order_by(TrackingEvent.created_at.desc())
        .limit(80)
        .all()
    )

    return {
        "records": records,
        "events": [serialize_tracking_event(e) for e in events],
        "vehicles": [serialize_vehicle(v) for v in matched_vehicles],
    }


@router.post("/simulation/start")
async def start_simulation(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sim = request.app.state.simulator
    sim.running = True
    sim.start_loop()
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="SIMULATION_STARTED",
            entity_type="SIMULATION",
            entity_id="GLOBAL",
            details="Resumed live GPS tracking simulation.",
        )
    )
    db.commit()
    await sim.broadcast_snapshot("simulation_status")
    return {**sim.status(), "message": "Live GPS tracking simulation active."}


@router.post("/simulation/pause")
async def pause_simulation(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sim = request.app.state.simulator
    sim.running = False
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="SIMULATION_PAUSED",
            entity_type="SIMULATION",
            entity_id="GLOBAL",
            details="Paused live GPS tracking simulation.",
        )
    )
    db.commit()
    await sim.broadcast_snapshot("simulation_status")
    return {**sim.status(), "message": "Live GPS tracking simulation paused."}


@router.post("/simulation/reset")
async def reset_simulation(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sim = request.app.state.simulator
    status_info = await sim.reset_demo()
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="SIMULATION_RESET",
            entity_type="SIMULATION",
            entity_id="GLOBAL",
            details="Reset all 20 demonstration vehicles to initial coordinates and risk flags.",
        )
    )
    db.commit()
    return {**status_info, "message": "All 20 vehicles reset to initial demo positions."}


@router.post("/simulation/speed")
async def set_simulation_speed(
    payload: SpeedControlRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
):
    sim = request.app.state.simulator
    sim.speed_multiplier = payload.multiplier
    await sim.broadcast_snapshot("simulation_status")
    return {**sim.status(), "message": f"Simulation speed set to {payload.multiplier}x."}


@router.post("/simulation/step")
async def step_simulation_now(
    request: Request,
    current_user: User = Depends(get_current_user),
):
    sim = request.app.state.simulator
    await sim.step_once()
    return {**sim.status(), "message": "Advanced all 20 vehicles by one tracking update."}
