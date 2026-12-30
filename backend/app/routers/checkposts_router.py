from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from ..auth import get_current_user, require_admin
from ..database import get_db
from ..geo import haversine_km
from pydantic import BaseModel, Field
from ..models import Alert, AuditLog, CheckPost, CheckPostOfficerAssignment, Officer, TrackingEvent, User, Vehicle
from ..schemas import CreateCheckPostRequest, UpdateCheckPostRequest
from ..serializers import (
    build_checkposts_snapshot,
    iso_utc,
    serialize_alert,
    serialize_checkpost,
    serialize_tracking_event,
    serialize_vehicle,
)

router = APIRouter(prefix="/api/checkposts", tags=["Check Posts"])


def _next_checkpost_id(db: Session) -> str:
    existing = db.query(CheckPost.id).all()
    max_num = 7
    for (cid,) in existing:
        if cid.startswith("CP-"):
            try:
                n = int(cid.split("-")[-1])
                if n > max_num:
                    max_num = n
            except Exception:
                pass
    return f"CP-{max_num + 1:02d}"


DEFAULT_ASSIGNMENTS = [
    ("CP-01", "Shivamogga Central Check Post", "Central", "SI Prakash H"),
    ("CP-02", "Bhadravathi East Check Post", "East / Southeast", "SI Prakash H"),
    ("CP-03", "Sagara Check Post", "Northwest", "SI Suresh K"),
    ("CP-04", "Thirthahalli Check Post", "Southwest", "SI Ramesh M"),
    ("CP-05", "Holehonnur Check Post", "Northeast", "SI Manjunath S"),
    ("CP-06", "Honnali Check Post", "North", "SI Kumar N"),
    ("CP-07", "Additional District Check Post", "Other / District Coverage", "SI Ravi P"),
]


def ensure_default_assignments(db: Session) -> None:
    """Safely seed CP-01..CP-07 officer assignments without creating duplicate accounts or altering check-post coords."""
    now = datetime.now(timezone.utc)
    changed = False
    for cp_id, disp_name, corridor, officer_name in DEFAULT_ASSIGNMENTS:
        if not db.query(CheckPostOfficerAssignment).filter(CheckPostOfficerAssignment.check_post_id == cp_id).first():
            db.add(
                CheckPostOfficerAssignment(
                    check_post_id=cp_id,
                    display_name=disp_name,
                    corridor_label=corridor,
                    assigned_officer_name=officer_name,
                    updated_by="System Demo Seed",
                    updated_at=now,
                )
            )
            changed = True
    if changed:
        db.commit()


@router.get("/assignments")
def list_checkpost_assignments(
    include_all: bool = False,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    SINGLE SOURCE OF TRUTH: Reads directly from check_posts JOIN officers.
    Returns CP-01..CP-07 by default (excludes CP-08 test CP unless include_all=true).
    """
    q = db.query(CheckPost).order_by(CheckPost.id)
    if not include_all:
        q = q.filter(CheckPost.id.in_(["CP-01", "CP-02", "CP-03", "CP-04", "CP-05", "CP-06", "CP-07"]))
    cps = q.all()
    officers = {o.id: o for o in db.query(Officer).all()}
    out = []
    for cp in cps:
        off = officers.get(cp.officer_id) if cp.officer_id else None
        out.append(
            {
                "check_post_id": cp.id,
                "display_name": cp.name,
                "corridor_label": cp.corridor_label,
                "assigned_officer_name": off.name if off else "Unassigned",
                "assigned_officer_designation": off.designation if off else "Check Post Officer",
                "police_station": cp.police_station,
                "exists_in_gis": True,
                "latitude": cp.latitude,
                "longitude": cp.longitude,
                "status": cp.status,
                "updated_by": cp.registered_by or "Check Post Management",
                "updated_at": iso_utc(cp.updated_at or cp.last_activity),
            }
        )
    return {
        "assignments": out,
        "senior_officer": {
            "name": "SP Ananya Deshmukh, IPS",
            "designation": "District Senior Officer",
            "district": "Shivamogga",
        },
    }


class UpdateAssignmentRequest(BaseModel):
    assigned_officer_name: str = Field(..., min_length=2, max_length=120)
    assigned_officer_designation: str | None = None
    display_name: str | None = None
    corridor_label: str | None = None


@router.put("/assignments/{check_post_id}")
def update_checkpost_assignment(
    check_post_id: str,
    payload: UpdateAssignmentRequest,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Admin-only edit updating the REAL check_posts + officers record (single source of truth)."""
    cid = check_post_id.strip().upper()
    cp = db.query(CheckPost).filter(CheckPost.id == cid).first()
    if not cp:
        raise HTTPException(status_code=404, detail=f"Check post {cid} not found.")
    now = datetime.now(timezone.utc)
    off = db.query(Officer).filter(Officer.id == cp.officer_id).first() if cp.officer_id else None
    prev = off.name if off else "Unassigned"
    if off:
        off.name = payload.assigned_officer_name.strip()
        if payload.assigned_officer_designation:
            off.designation = payload.assigned_officer_designation.strip()
    else:
        off = Officer(
            officer_code=f"OFF-{cid}",
            name=payload.assigned_officer_name.strip(),
            designation=(payload.assigned_officer_designation or "Sub-Inspector (SI)").strip(),
            police_station=cp.police_station,
            contact_number=cp.contact_number,
            is_synthetic=True,
        )
        db.add(off)
        db.flush()
        cp.officer_id = off.id
    if payload.display_name:
        cp.name = payload.display_name.strip()
    if payload.corridor_label:
        cp.corridor_label = payload.corridor_label.strip()
    cp.updated_at = now
    db.add(
        AuditLog(
            actor_id=admin_user.id,
            actor_username=admin_user.username,
            action="CHECKPOST_OFFICER_ASSIGNMENT_UPDATED",
            entity_type="CHECK_POST",
            entity_id=cid,
            details=f"Permanent officer assignment updated in Check Post Management: '{prev}' -> '{off.name}'",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(cp)
    db.refresh(off)
    return {
        "assignment": {
            "check_post_id": cp.id,
            "display_name": cp.name,
            "corridor_label": cp.corridor_label,
            "assigned_officer_name": off.name,
            "assigned_officer_designation": off.designation,
            "updated_by": admin_user.full_name,
            "updated_at": iso_utc(cp.updated_at),
        }
    }


class SelectStationRequest(BaseModel):
    check_post_id: str = Field(..., min_length=3, max_length=32)


@router.post("/select-station")
def select_active_viewing_station(
    payload: SelectStationRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Validate temporary demo viewing station selection against real check_posts + officers records.
    IMPORTANT: Does NOT overwrite permanent officer-to-check-post DB assignments.
    """
    cid = payload.check_post_id.strip().upper()
    cp = db.query(CheckPost).filter(CheckPost.id == cid).first()
    if not cp:
        raise HTTPException(status_code=404, detail=f"Check post {cid} not found.")
    off = db.query(Officer).filter(Officer.id == cp.officer_id).first() if cp.officer_id else None
    now = datetime.now(timezone.utc)
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="STATION_VIEW_CHANGED",
            entity_type="CHECK_POST",
            entity_id=cid,
            details=f"Viewing {cid}. Permanent assignment unchanged.",
            created_at=now,
        )
    )
    db.commit()
    return {
        "check_post_id": cid,
        "display_name": cp.name,
        "corridor_label": cp.corridor_label,
        "assigned_officer_name": off.name if off else "Check Post Officer",
        "assigned_officer_designation": off.designation if off else "Check Post Officer",
        "latitude": cp.latitude,
        "longitude": cp.longitude,
        "permanent_assignment_changed": False,
        "message": f"Viewing {cid}. Permanent assignment unchanged.",
    }


@router.get("")
def list_checkposts(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cps = build_checkposts_snapshot(db)
    return {"check_posts": cps, "count": len(cps)}


@router.post("", status_code=201)
async def create_checkpost(
    payload: CreateCheckPostRequest,
    request: Request,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    cp_id = payload.id.strip().upper() if payload.id and payload.id.strip() else _next_checkpost_id(db)
    if db.query(CheckPost).filter(CheckPost.id == cp_id).first():
        raise HTTPException(status_code=409, detail=f"Check post ID {cp_id} already exists.")

    now = datetime.now(timezone.utc)
    off_code = payload.officer_code_manual.strip() or f"OFF-{cp_id}"
    officer = db.query(Officer).filter(Officer.officer_code == off_code).first()
    if not officer:
        officer = Officer(
            officer_code=off_code,
            name=payload.officer_name.strip(),
            designation=payload.officer_designation.strip(),
            police_station=payload.police_station.strip(),
            contact_number=payload.contact_number.strip(),
            is_synthetic=True,
        )
        db.add(officer)
        db.flush()

    loc_desc = (payload.location_desc or payload.address or payload.corridor_label or payload.district).strip()
    cp = CheckPost(
        id=cp_id,
        name=payload.name.strip(),
        corridor_label=payload.corridor_label or "Custom Field Corridor",
        location_desc=loc_desc,
        district=payload.district.strip() or "Shivamogga",
        state=payload.state.strip() or "Karnataka",
        address=payload.address.strip(),
        jurisdiction=payload.jurisdiction.strip(),
        latitude=round(payload.latitude, 6),
        longitude=round(payload.longitude, 6),
        police_station=payload.police_station.strip(),
        contact_number=payload.contact_number.strip(),
        status=payload.status,
        proximity_radius_km=payload.proximity_radius_km,
        officer_id=officer.id,
        officer_code_manual=off_code,
        deployment_date=payload.deployment_date or now.strftime("%Y-%m-%d"),
        deployment_remarks=(payload.deployment_remarks or "").strip(),
        registered_source="FIELD_ENTRY",
        registered_by=admin_user.full_name,
        is_illustrative=True,
        last_activity=now,
        updated_at=now,
    )
    db.add(cp)
    db.flush()

    # Recompute nearest check post for all vehicles immediately
    all_cps = db.query(CheckPost).filter(CheckPost.status != "INACTIVE").all()
    if not all_cps:
        all_cps = db.query(CheckPost).all()
    for v in db.query(Vehicle).all():
        best_cp = min(all_cps, key=lambda c: haversine_km(v.current_lat, v.current_lon, c.latitude, c.longitude))
        dist = round(haversine_km(v.current_lat, v.current_lon, best_cp.latitude, best_cp.longitude), 2)
        v.nearest_check_post_id = best_cp.id
        v.distance_to_cp_km = dist
        v.in_cp_proximity = dist <= best_cp.proximity_radius_km

    last_alert = db.query(Alert).order_by(Alert.id.desc()).first()
    next_num = int(last_alert.id.split("-")[-1]) + 1 if last_alert else 1
    alert = Alert(
        id=f"ALT-{next_num:04d}",
        alert_type="CHECKPOST_UPDATE",
        severity="INFO",
        title=f"NEW CHECK POST ADDED — {cp.id}",
        reason=f"{cp.name} established at {cp.location_desc} (Officer: {officer.name}).",
        check_post_id=cp.id,
        status="ACTIVE",
        created_at=now,
    )
    db.add(alert)
    db.add(
        TrackingEvent(
            check_post_id=cp.id,
            event_type="CHECKPOST_CREATED",
            title=f"Check Post {cp.id} Activated",
            description=f"{cp.name} ({cp.district}, {cp.state}) added by {admin_user.full_name} at ({cp.latitude:.4f}, {cp.longitude:.4f}).",
            latitude=cp.latitude,
            longitude=cp.longitude,
            severity="INFO",
            created_at=now,
        )
    )
    db.add(
        AuditLog(
            actor_id=admin_user.id,
            actor_username=admin_user.username,
            action="CHECKPOST_CREATED",
            entity_type="CHECK_POST",
            entity_id=cp.id,
            details=f"Added {cp.name} ({cp.latitude:.5f}, {cp.longitude:.5f}) assigned to {officer.name}.",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(cp)

    await request.app.state.simulator.broadcast_snapshot(
        event_type="checkpost_added",
        extra={"new_check_post_id": cp.id, "new_alerts": [serialize_alert(alert)]},
    )

    return {"check_post": serialize_checkpost(cp)}


@router.put("/{checkpost_id}")
async def update_checkpost(
    checkpost_id: str,
    payload: UpdateCheckPostRequest,
    request: Request,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    cp = db.query(CheckPost).filter(CheckPost.id == checkpost_id.upper()).first()
    if not cp:
        raise HTTPException(status_code=404, detail=f"Check post {checkpost_id} not found.")

    now = datetime.now(timezone.utc)
    if payload.name is not None:
        cp.name = payload.name.strip()
    if payload.location_desc is not None:
        cp.location_desc = payload.location_desc.strip()
    if payload.district is not None:
        cp.district = payload.district.strip()
    if payload.state is not None:
        cp.state = payload.state.strip()
    if payload.address is not None:
        cp.address = payload.address.strip()
    if payload.jurisdiction is not None:
        cp.jurisdiction = payload.jurisdiction.strip()
    if payload.police_station is not None:
        cp.police_station = payload.police_station.strip()
    if payload.contact_number is not None:
        cp.contact_number = payload.contact_number.strip()
    if payload.status is not None:
        cp.status = payload.status
    if payload.proximity_radius_km is not None:
        cp.proximity_radius_km = payload.proximity_radius_km
    if payload.corridor_label is not None:
        cp.corridor_label = payload.corridor_label.strip()
    if payload.deployment_date is not None:
        cp.deployment_date = payload.deployment_date.strip()
    if payload.deployment_remarks is not None:
        cp.deployment_remarks = payload.deployment_remarks.strip()
    if payload.officer_code_manual is not None:
        cp.officer_code_manual = payload.officer_code_manual.strip()
    if cp.officer:
        if payload.officer_name is not None:
            cp.officer.name = payload.officer_name.strip()
        if payload.officer_designation is not None:
            cp.officer.designation = payload.officer_designation.strip()

    cp.last_activity = now
    cp.updated_at = now
    db.add(
        TrackingEvent(
            check_post_id=cp.id,
            event_type="CHECKPOST_UPDATED",
            title=f"Check Post {cp.id} Updated ({cp.status})",
            description=f"Updated by {admin_user.full_name}. Radius: {cp.proximity_radius_km} km.",
            latitude=cp.latitude,
            longitude=cp.longitude,
            severity="INFO",
            created_at=now,
        )
    )
    db.add(
        AuditLog(
            actor_id=admin_user.id,
            actor_username=admin_user.username,
            action="CHECKPOST_UPDATED",
            entity_type="CHECK_POST",
            entity_id=cp.id,
            details=f"Updated check post {cp.id} (status={cp.status}, radius={cp.proximity_radius_km} km).",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(cp)

    await request.app.state.simulator.broadcast_snapshot("checkpost_updated")
    return {"check_post": serialize_checkpost(cp)}


@router.get("/{checkpost_id}/vehicles")
def get_checkpost_vehicles(
    checkpost_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cp = db.query(CheckPost).filter(CheckPost.id == checkpost_id.upper()).first()
    if not cp:
        raise HTTPException(status_code=404, detail=f"Check post {checkpost_id} not found.")

    all_vehicles = db.query(Vehicle).order_by(Vehicle.id).all()
    nearby = []
    for v in all_vehicles:
        d = round(haversine_km(v.current_lat, v.current_lon, cp.latitude, cp.longitude), 2)
        if d <= cp.proximity_radius_km:
            item = serialize_vehicle(v)
            item["distance_from_this_cp_km"] = d
            nearby.append(item)
    nearby.sort(key=lambda x: x["distance_from_this_cp_km"])

    suspicious = [v for v in nearby if v["risk_status"] == "SUSPICIOUS"]
    alerts = (
        db.query(Alert)
        .filter(Alert.check_post_id == cp.id)
        .order_by(Alert.created_at.desc())
        .limit(15)
        .all()
    )
    events = (
        db.query(TrackingEvent)
        .filter(TrackingEvent.check_post_id == cp.id)
        .order_by(TrackingEvent.created_at.desc())
        .limit(20)
        .all()
    )
    return {
        "check_post": serialize_checkpost(cp, len(nearby), len(suspicious), len([a for a in alerts if a.status == "ACTIVE"])),
        "nearby_vehicles": nearby,
        "suspicious_vehicles": suspicious,
        "alerts": [serialize_alert(a) for a in alerts],
        "activity_history": [serialize_tracking_event(e) for e in events],
    }
