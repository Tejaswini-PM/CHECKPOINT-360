from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..auth import get_current_user, require_admin
from ..database import get_db
from ..models import AuditLog, Incident, IncidentAction, Notification, User, Vehicle
from ..serializers import iso_utc

router = APIRouter(prefix="/api/incidents", tags=["Incident Management"])

VALID_STATUSES = ["Submitted", "Acknowledged", "Under Investigation", "Action Recorded", "Closed"]


def _next_incident_id(db: Session) -> str:
    year = datetime.now(timezone.utc).year
    prefix = f"INC-{year}-"
    rows = db.query(Incident.id).filter(Incident.id.like(f"{prefix}%")).all()
    mx = 0
    for (rid,) in rows:
        try:
            n = int(rid.split("-")[-1])
            if n > mx:
                mx = n
        except Exception:
            pass
    return f"{prefix}{mx + 1:04d}"


def _next_ntf_id(db: Session) -> str:
    rows = db.query(Notification.id).all()
    mx = 0
    for (rid,) in rows:
        try:
            n = int(rid.split("-")[-1])
            if n > mx:
                mx = n
        except Exception:
            pass
    return f"NTF-{mx + 1:04d}"


def _serialize_incident(inc: Incident, actions: Optional[List[IncidentAction]] = None) -> dict:
    try:
        ev_refs = json.loads(inc.evidence_refs_json or "[]")
    except Exception:
        ev_refs = []
    data = {
        "id": inc.id,
        "vehicle_id": inc.vehicle_id,
        "inspection_id": inc.inspection_id,
        "check_post_id": inc.check_post_id,
        "violation_category": inc.violation_category,
        "description": inc.description,
        "flagging_reason": inc.flagging_reason,
        "evidence_refs": ev_refs,
        "officer_name": inc.officer_name,
        "officer_username": inc.officer_username,
        "assigned_to": inc.assigned_to,
        "latitude": round(inc.latitude, 6) if inc.latitude is not None else None,
        "longitude": round(inc.longitude, 6) if inc.longitude is not None else None,
        "status": inc.status,
        "supervisory_remarks": inc.supervisory_remarks,
        "created_at": iso_utc(inc.created_at),
        "updated_at": iso_utc(inc.updated_at),
    }
    if actions is not None:
        data["actions"] = [
            {
                "id": a.id,
                "actor": a.actor,
                "actor_username": a.actor_username,
                "action_type": a.action_type,
                "from_status": a.from_status,
                "to_status": a.to_status,
                "note": a.note,
                "created_at": iso_utc(a.created_at),
            }
            for a in actions
        ]
    return data


class CreateIncidentRequest(BaseModel):
    vehicle_id: Optional[str] = None
    inspection_id: Optional[str] = None
    check_post_id: Optional[str] = None
    violation_category: str = Field(..., min_length=2, max_length=100)
    description: str = Field(..., min_length=5, max_length=1000)
    flagging_reason: str = Field(default="", max_length=500)
    evidence_refs: List[str] = Field(default_factory=list)
    latitude: Optional[float] = None
    longitude: Optional[float] = None


@router.post("", status_code=201)
async def create_incident(
    payload: CreateIncidentRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    inc_id = _next_incident_id(db)
    vid = payload.vehicle_id.strip().upper() if payload.vehicle_id else None
    lat, lon = payload.latitude, payload.longitude
    if vid and (lat is None or lon is None):
        v = db.query(Vehicle).filter(Vehicle.id == vid).first()
        if v:
            lat, lon = v.current_lat, v.current_lon

    inc = Incident(
        id=inc_id,
        vehicle_id=vid,
        inspection_id=payload.inspection_id.strip().upper() if payload.inspection_id else None,
        check_post_id=payload.check_post_id.strip().upper() if payload.check_post_id else None,
        violation_category=payload.violation_category.strip(),
        description=payload.description.strip(),
        flagging_reason=payload.flagging_reason.strip(),
        evidence_refs_json=json.dumps(payload.evidence_refs),
        officer_name=current_user.full_name,
        officer_username=current_user.username,
        latitude=lat,
        longitude=lon,
        status="Submitted",
        created_at=now,
        updated_at=now,
    )
    db.add(inc)
    db.flush()

    db.add(
        IncidentAction(
            incident_id=inc_id,
            actor=current_user.full_name,
            actor_username=current_user.username,
            action_type="INCIDENT_SUBMITTED",
            from_status="",
            to_status="Submitted",
            note=payload.description.strip(),
            created_at=now,
        )
    )
    from ..push_service import dispatch_dual_notification

    inc_body = (
        f"Incident: {inc_id}\n"
        f"Check Post: {inc.check_post_id or 'District'}\n"
        f"{'Vehicle: ' + inc.vehicle_id + chr(10) if inc.vehicle_id else ''}"
        f"Reason: {inc.violation_category} — {inc.description[:120]}"
    )
    dispatch_dual_notification(
        db,
        event_id=f"INC-{inc_id}",
        check_post_id=inc.check_post_id,
        title=f"CRITICAL INCIDENT REPORT — {inc_id}",
        body=inc_body,
        notification_type="NEW_INCIDENT",
        priority="CRITICAL",
        severity="CRITICAL",
        entity_type="INCIDENT",
        entity_id=inc_id,
        url=f"/?entity_type=INCIDENT&entity_id={inc_id}",
        created_by=current_user.full_name,
    )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="INCIDENT_SUBMITTED",
            entity_type="INCIDENT",
            entity_id=inc_id,
            details=f"{inc.violation_category} reported by {current_user.full_name}.",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(inc)
    await request.app.state.simulator.broadcast_snapshot("incident_reported", {"incident_id": inc_id})
    return {"incident": _serialize_incident(inc, [])}


@router.get("")
def list_incidents(
    status: Optional[str] = Query(default=None),
    check_post_id: Optional[str] = Query(default=None),
    vehicle_id: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Incident).order_by(Incident.created_at.desc())
    if status and status.upper() != "ALL":
        q = q.filter(Incident.status == status)
    if check_post_id and check_post_id.upper() != "ALL":
        q = q.filter(Incident.check_post_id == check_post_id.upper())
    if vehicle_id and vehicle_id.upper() != "ALL":
        q = q.filter(Incident.vehicle_id == vehicle_id.upper())
    items = q.all()
    out = []
    for inc in items:
        acts = (
            db.query(IncidentAction)
            .filter(IncidentAction.incident_id == inc.id)
            .order_by(IncidentAction.created_at.desc())
            .all()
        )
        out.append(_serialize_incident(inc, acts))
    return {"incidents": out, "count": len(out)}


class UpdateIncidentRequest(BaseModel):
    status: str
    assigned_to: Optional[str] = None
    supervisory_remarks: Optional[str] = None
    note: str = Field(..., min_length=3, max_length=600)


@router.put("/{incident_id}")
async def update_incident_status(
    incident_id: str,
    payload: UpdateIncidentRequest,
    request: Request,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if payload.status not in VALID_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid status. Allowed: {VALID_STATUSES}")
    inc = db.query(Incident).filter(Incident.id == incident_id.upper()).first()
    if not inc:
        raise HTTPException(status_code=404, detail=f"Incident {incident_id} not found.")

    now = datetime.now(timezone.utc)
    prev = inc.status
    inc.status = payload.status
    if payload.assigned_to is not None:
        inc.assigned_to = payload.assigned_to.strip()
    if payload.supervisory_remarks is not None:
        inc.supervisory_remarks = payload.supervisory_remarks.strip()
    inc.updated_at = now

    db.add(
        IncidentAction(
            incident_id=inc.id,
            actor=admin_user.full_name,
            actor_username=admin_user.username,
            action_type="STATUS_UPDATED",
            from_status=prev,
            to_status=payload.status,
            note=payload.note.strip(),
            created_at=now,
        )
    )
    db.add(
        Notification(
            id=_next_ntf_id(db),
            target_role="officer",
            target_check_post_id=inc.check_post_id,
            notification_type="INCIDENT_UPDATED",
            severity="INFO",
            title=f"Incident {inc.id} -> {payload.status}",
            message=f"Senior Officer update: {payload.note.strip()}",
            entity_type="INCIDENT",
            entity_id=inc.id,
            created_by=admin_user.full_name,
            created_at=now,
        )
    )
    db.add(
        AuditLog(
            actor_id=admin_user.id,
            actor_username=admin_user.username,
            action="INCIDENT_STATUS_UPDATED",
            entity_type="INCIDENT",
            entity_id=inc.id,
            details=f"{prev} -> {payload.status}. Note: {payload.note.strip()}",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(inc)
    acts = (
        db.query(IncidentAction)
        .filter(IncidentAction.incident_id == inc.id)
        .order_by(IncidentAction.created_at.desc())
        .all()
    )
    await request.app.state.simulator.broadcast_snapshot("incident_updated")
    return {"incident": _serialize_incident(inc, acts)}
