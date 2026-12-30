from __future__ import annotations

import json
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional, Tuple

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..config import UPLOADS_DIR
from ..database import get_db
from ..geo import compute_cumulative_km, haversine_km
from ..models import (
    Alert,
    AuditLog,
    CheckPost,
    DocumentVerification,
    Evidence,
    GpsPosition,
    Inspection,
    InspectionHistory,
    OfficerRemark,
    RiskFlag,
    ScannedDocument,
    SeizureCase,
    SuspiciousFlag,
    TrackingEvent,
    User,
    Vehicle,
    VehicleHistory,
    VehicleRegistrationDraft,
    VehicleRoute,
    WorkflowFlag,
)
from ..schemas import (
    CreateVehicleRequest,
    FlagVehicleRequest,
    UpdateRiskStatusRequest,
    UpdateVehicleRequest,
)
from ..serializers import (
    serialize_alert,
    serialize_evidence,
    serialize_gps_position,
    serialize_inspection,
    serialize_risk_flag,
    serialize_route,
    serialize_suspicious_flag,
    serialize_tracking_event,
    serialize_vehicle,
    serialize_vehicle_history,
)
from .inspections_router import generate_next_inspection_id

router = APIRouter(prefix="/api/vehicles", tags=["Vehicles"])


def _next_alert_id(db: Session) -> str:
    last = db.query(Alert).order_by(Alert.id.desc()).first()
    if not last:
        return "ALT-0001"
    try:
        num = int(last.id.split("-")[-1]) + 1
    except Exception:
        num = db.query(Alert).count() + 1
    return f"ALT-{num:04d}"


def _next_vehicle_id(db: Session) -> str:
    existing = db.query(Vehicle.id).all()
    max_num = 20
    for (vid,) in existing:
        try:
            n = int(vid.split("-")[-1])
            if n > max_num:
                max_num = n
        except Exception:
            pass
    return f"VH-{max_num + 1:03d}"


def _find_nearest_route_and_progress(
    db: Session, lat: float, lon: float
) -> Tuple[VehicleRoute, float]:
    routes = db.query(VehicleRoute).all()
    best_route = routes[0]
    best_dist = float("inf")
    best_prog = 0.0
    for r in routes:
        coords: List[List[float]] = json.loads(r.coordinates_json)
        if not coords:
            continue
        cum = compute_cumulative_km(coords)
        total = max(cum[-1], 0.1)
        for idx, pt in enumerate(coords):
            d = haversine_km(lat, lon, pt[0], pt[1])
            if d < best_dist:
                best_dist = d
                best_route = r
                best_prog = cum[idx] / total
    return best_route, round(best_prog, 4)


def _find_nearest_cp(db: Session, lat: float, lon: float) -> Tuple[Optional[CheckPost], float]:
    cps = db.query(CheckPost).all()
    if not cps:
        return None, 0.0
    best = min(cps, key=lambda c: haversine_km(lat, lon, c.latitude, c.longitude))
    dist = round(haversine_km(lat, lon, best.latitude, best.longitude), 2)
    return best, dist


@router.get("")
def list_vehicles(
    category: Optional[str] = Query(default=None),
    risk_status: Optional[str] = Query(default=None),
    source: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Vehicle).order_by(Vehicle.id)
    if category and category.upper() != "ALL":
        q = q.filter(Vehicle.category.ilike(category))
    if risk_status and risk_status.upper() != "ALL":
        q = q.filter(Vehicle.risk_status == risk_status.upper())
    if source and source.upper() != "ALL":
        q = q.filter(Vehicle.registered_source == source.upper())
    vehicles = q.all()
    if search:
        s = search.strip().lower()
        vehicles = [
            v
            for v in vehicles
            if s in v.id.lower()
            or s in v.registration_number.lower()
            or s in v.origin.lower()
            or s in v.destination.lower()
            or s in v.category.lower()
            or s in (v.driver_name or "").lower()
            or s in (v.inspection_id_latest or "").lower()
        ]
    return {"vehicles": [serialize_vehicle(v) for v in vehicles], "count": len(vehicles)}


@router.post("", status_code=201)
async def create_vehicle(
    payload: CreateVehicleRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    reg_norm = payload.registration_number.strip().upper()
    compact_new = re.sub(r"[\s\-]", "", reg_norm)

    # Prevent same draft from creating duplicate vehicle records
    draft_obj = None
    if payload.draft_id:
        draft_obj = (
            db.query(VehicleRegistrationDraft)
            .filter(VehicleRegistrationDraft.id == payload.draft_id.strip().upper())
            .first()
        )
        if draft_obj and draft_obj.status == "REGISTERED":
            raise HTTPException(
                status_code=409,
                detail=f"Draft '{draft_obj.id}' is already registered as vehicle {draft_obj.registered_vehicle_id}.",
            )

    # Prevent duplicate registration numbers
    for existing in db.query(Vehicle.id, Vehicle.registration_number).all():
        if re.sub(r"[\s\-]", "", existing[1].upper()) == compact_new:
            raise HTTPException(
                status_code=409,
                detail=f"Vehicle with registration '{reg_norm}' already exists as {existing[0]}.",
            )

    now = datetime.now(timezone.utc)
    vid = _next_vehicle_id(db)
    ins_id = generate_next_inspection_id(db)

    nearest_route, prog = _find_nearest_route_and_progress(db, payload.latitude, payload.longitude)
    nearest_cp, dist_km = _find_nearest_cp(db, payload.latitude, payload.longitude)
    cp_id = (payload.check_post_id or payload.nearest_check_post_id or (nearest_cp.id if nearest_cp else None))
    if cp_id:
        cp_id = cp_id.upper()
        cp_obj = db.query(CheckPost).filter(CheckPost.id == cp_id).first()
        if not cp_obj:
            cp_id = nearest_cp.id if nearest_cp else None
    else:
        cp_id = nearest_cp.id if nearest_cp else None

    in_prox = bool(nearest_cp and dist_km <= nearest_cp.proximity_radius_km)
    make_model = " ".join(p for p in [payload.make.strip(), payload.model.strip()] if p) or payload.category

    # Speed default for simulation joiners vs stationary real-location vehicles
    default_speeds = {"Car": 42.0, "Bike": 35.0, "Truck": 26.0, "Bus": 32.0, "Other": 30.0}
    init_speed = default_speeds.get(payload.category, 30.0) if payload.join_live_sim else 0.0

    v = Vehicle(
        id=vid,
        registration_number=reg_norm,
        category=payload.category,
        make_model=make_model,
        make=payload.make.strip(),
        model=payload.model.strip(),
        color_desc=payload.color_desc.strip(),
        description=payload.description.strip(),
        owner_demo_name=payload.owner_name.strip() or payload.driver_name.strip() or f"Field Entry ({vid})",
        driver_name=payload.driver_name.strip(),
        driver_contact=payload.driver_contact.strip(),
        driver_license=payload.driver_license.strip(),
        travel_purpose=payload.travel_purpose.strip(),
        expected_duration=payload.expected_duration.strip(),
        verification_session_id=payload.verification_session_id.strip().upper() if payload.verification_session_id else None,
        verification_override_reason=(payload.verification_override_reason or "").strip(),
        registered_source="FIELD_ENTRY",
        join_live_sim=payload.join_live_sim,
        registered_by=current_user.full_name,
        inspection_id_latest=ins_id,
        coord_is_demo=payload.coord_is_demo,
        current_lat=round(payload.latitude, 6),
        current_lon=round(payload.longitude, 6),
        current_speed_kmh=init_speed,
        heading_deg=0.0,
        compass_dir="N",
        origin=payload.origin.strip(),
        destination=payload.destination.strip(),
        route_id=nearest_route.id,
        route_progress=prog,
        route_direction=1,
        initial_progress=prog,
        initial_direction=1,
        nearest_check_post_id=nearest_cp.id if nearest_cp else cp_id,
        distance_to_cp_km=dist_km,
        in_cp_proximity=in_prox,
        tracking_status=("APPROACHING_CP" if in_prox else "MOVING") if payload.join_live_sim else "STATIONARY",
        risk_status=payload.risk_status,
        flag_reason=payload.flag_reason.strip() if (payload.risk_status != "NORMAL" and payload.flag_reason) else None,
        officer_remarks=payload.inspection_remarks.strip(),
        is_simulated=payload.join_live_sim,
        last_updated=now,
        created_at=now,
    )
    db.add(v)
    db.flush()

    # Initial GPS record
    db.add(
        GpsPosition(
            vehicle_id=vid,
            latitude=v.current_lat,
            longitude=v.current_lon,
            speed_kmh=init_speed,
            heading_deg=0.0,
            risk_status=v.risk_status,
            check_post_id=cp_id,
            recorded_at=now,
        )
    )

    # Create linked initial inspection record
    officer_name = (payload.inspecting_officer or current_user.full_name).strip()
    ins_date = payload.inspection_date or now.strftime("%Y-%m-%d")
    ins_time = payload.inspection_time or now.strftime("%H:%M")

    ins = Inspection(
        id=ins_id,
        vehicle_id=vid,
        check_post_id=cp_id,
        officer_name=officer_name,
        officer_username=current_user.username,
        inspection_date=ins_date,
        inspection_time=ins_time,
        journey_purpose=payload.travel_purpose.strip(),
        journey_origin=payload.origin.strip(),
        journey_destination=payload.destination.strip(),
        expected_duration=payload.expected_duration.strip(),
        driver_name=payload.driver_name.strip(),
        document_status=payload.document_status,
        remarks=payload.inspection_remarks.strip() or "Initial registration inspection.",
        risk_status=payload.risk_status,
        latitude=v.current_lat,
        longitude=v.current_lon,
        created_at=now,
    )
    db.add(ins)
    db.flush()

    # Chronological vehicle & inspection histories
    db.add(
        VehicleHistory(
            vehicle_id=vid,
            inspection_id=ins_id,
            check_post_id=cp_id,
            event_type="VEHICLE_REGISTERED",
            title=f"Vehicle Registered — {vid}",
            description=f"{reg_norm} ({payload.category}, {make_model}) registered by {current_user.full_name}. Route: {v.origin} → {v.destination}. Live sim: {'Yes' if payload.join_live_sim else 'Stationary GPS'}.",
            officer_name=officer_name,
            risk_status=payload.risk_status,
            latitude=v.current_lat,
            longitude=v.current_lon,
            created_at=now,
        )
    )
    db.add(
        InspectionHistory(
            inspection_id=ins_id,
            vehicle_id=vid,
            event_type="INSPECTION_CREATED",
            title=f"Inspection {ins_id} Created on Registration",
            description=f"Docs: {payload.document_status}. Remarks: {ins.remarks}",
            actor=officer_name,
            risk_status=payload.risk_status,
            created_at=now,
        )
    )
    db.add(
        TrackingEvent(
            vehicle_id=vid,
            check_post_id=cp_id,
            event_type="VEHICLE_REGISTERED",
            title=f"New Vehicle Registered — {vid}",
            description=f"{reg_norm} ({payload.category}) added at {cp_id or 'field location'}.",
            latitude=v.current_lat,
            longitude=v.current_lon,
            speed_kmh=init_speed,
            severity="CRITICAL" if payload.risk_status == "SUSPICIOUS" else "INFO",
            created_at=now,
        )
    )

    new_alerts = []
    if payload.risk_status in ("SUSPICIOUS", "UNDER_REVIEW"):
        reason = (payload.flag_reason or payload.inspection_remarks or "Flagged during vehicle registration.").strip()
        review_label = (
            "SUSPICIOUS — AWAITING VERIFICATION"
            if payload.risk_status == "SUSPICIOUS"
            else "UNDER_REVIEW"
        )
        db.add(
            RiskFlag(
                vehicle_id=vid,
                check_post_id=cp_id,
                rule_code=payload.flag_rule_code or "OFFICER_REPORTED_SUSPICIOUS",
                status=payload.risk_status,
                reason=reason,
                officer_remarks=payload.inspection_remarks.strip(),
                inspection_id=ins_id,
                review_status=review_label,
                flagged_by=f"{officer_name} ({current_user.username})",
                is_active=True,
                created_at=now,
            )
        )
        db.add(
            SuspiciousFlag(
                vehicle_id=vid,
                inspection_id=ins_id,
                check_post_id=cp_id,
                rule_code=payload.flag_rule_code or "OFFICER_REPORTED_SUSPICIOUS",
                reason=reason,
                officer_name=officer_name,
                officer_username=current_user.username,
                review_status=review_label,
                remarks=payload.inspection_remarks.strip(),
                status_history_json=json.dumps(
                    [{"status": review_label, "actor": officer_name, "note": reason, "at": now.isoformat()}]
                ),
                is_active=True,
                created_at=now,
                updated_at=now,
            )
        )
        alert = Alert(
            id=_next_alert_id(db),
            alert_type="SUSPICIOUS_VEHICLE" if payload.risk_status == "SUSPICIOUS" else "DOCUMENT_DISCREPANCY",
            severity="CRITICAL" if payload.risk_status == "SUSPICIOUS" else "WARNING",
            title=f"{review_label} — {vid}",
            reason=f"{reg_norm} ({payload.category}) registered with flag: {reason}",
            vehicle_id=vid,
            check_post_id=cp_id,
            status="ACTIVE",
            created_at=now,
        )
        db.add(alert)
        db.flush()
        new_alerts.append(serialize_alert(alert))

    # Link verification session, scanned documents & mark pending draft REGISTERED
    if payload.verification_session_id:
        ver_obj = (
            db.query(DocumentVerification)
            .filter(DocumentVerification.session_id == payload.verification_session_id.strip().upper())
            .first()
        )
        if ver_obj:
            ver_obj.vehicle_id = vid
            ver_obj.inspection_id = ins_id

    if draft_obj:
        draft_obj.status = "REGISTERED"
        draft_obj.registered_vehicle_id = vid
        draft_obj.registered_inspection_id = ins_id
        draft_obj.registered_at = now
        draft_obj.updated_at = now
        try:
            doc_ids = json.loads(draft_obj.document_ids_json or "[]")
        except Exception:
            doc_ids = []
        if doc_ids:
            for sd in db.query(ScannedDocument).filter(ScannedDocument.id.in_(doc_ids)).all():
                sd.vehicle_id = vid
                sd.inspection_id = ins_id
        if draft_obj.verification_session_id and not payload.verification_session_id:
            v.verification_session_id = draft_obj.verification_session_id
            ver_obj = (
                db.query(DocumentVerification)
                .filter(DocumentVerification.session_id == draft_obj.verification_session_id)
                .first()
            )
            if ver_obj:
                ver_obj.vehicle_id = vid
                ver_obj.inspection_id = ins_id

    # Save registration remarks & link any prior remarks/flags/cases matching this session or registration
    sess_id_link = v.verification_session_id
    if payload.inspection_remarks.strip():
        db.add(
            OfficerRemark(
                vehicle_id=vid,
                registration_number=reg_norm,
                verification_session_id=sess_id_link,
                inspection_id=ins_id,
                source_module="VEHICLE_REGISTRATION",
                remark_text=payload.inspection_remarks.strip(),
                officer_name=officer_name,
                officer_username=current_user.username,
                created_at=now,
            )
        )
    for r in db.query(OfficerRemark).filter(
        (OfficerRemark.registration_number == reg_norm)
        | (OfficerRemark.verification_session_id == (sess_id_link or "__none__"))
    ).all():
        if not r.vehicle_id:
            r.vehicle_id = vid
        if not r.inspection_id:
            r.inspection_id = ins_id
    for fl in db.query(WorkflowFlag).filter(
        (WorkflowFlag.registration_number == reg_norm)
        | (WorkflowFlag.verification_session_id == (sess_id_link or "__none__"))
    ).all():
        if not fl.vehicle_id:
            fl.vehicle_id = vid
        if not fl.inspection_id:
            fl.inspection_id = ins_id
    for sc in db.query(SeizureCase).filter(
        (SeizureCase.registration_number == reg_norm)
        | (SeizureCase.verification_session_id == (sess_id_link or "__none__"))
    ).all():
        if not sc.vehicle_id:
            sc.vehicle_id = vid
        if not sc.inspection_id:
            sc.inspection_id = ins_id

    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="VEHICLE_REGISTERED",
            entity_type="VEHICLE",
            entity_id=vid,
            details=f"Registered {reg_norm} ({payload.category}) with inspection {ins_id}. Risk: {payload.risk_status}.",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(v)
    db.refresh(ins)

    await request.app.state.simulator.broadcast_snapshot(
        event_type="vehicle_registered",
        extra={"new_vehicle_id": vid, "new_alerts": new_alerts},
    )

    return {"vehicle": serialize_vehicle(v), "inspection": serialize_inspection(ins)}


@router.put("/{vehicle_id}")
async def update_vehicle(
    vehicle_id: str,
    payload: UpdateVehicleRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    v = db.query(Vehicle).filter(Vehicle.id == vehicle_id.upper()).first()
    if not v:
        raise HTTPException(status_code=404, detail=f"Vehicle {vehicle_id} not found.")

    if payload.category is not None:
        v.category = payload.category
    if payload.make is not None:
        v.make = payload.make.strip()
    if payload.model is not None:
        v.model = payload.model.strip()
    if payload.make is not None or payload.model is not None:
        v.make_model = " ".join(p for p in [v.make or "", v.model or ""] if p) or v.make_model
    if payload.color_desc is not None:
        v.color_desc = payload.color_desc.strip()
    if payload.description is not None:
        v.description = payload.description.strip()
    if payload.driver_name is not None:
        v.driver_name = payload.driver_name.strip()
    if payload.driver_contact is not None:
        v.driver_contact = payload.driver_contact.strip()
    if payload.driver_license is not None:
        v.driver_license = payload.driver_license.strip()
    if payload.origin is not None:
        v.origin = payload.origin.strip()
    if payload.destination is not None:
        v.destination = payload.destination.strip()
    if payload.travel_purpose is not None:
        v.travel_purpose = payload.travel_purpose.strip()
    if payload.officer_remarks is not None:
        v.officer_remarks = payload.officer_remarks.strip()
    if payload.latitude is not None and payload.longitude is not None:
        v.current_lat = round(payload.latitude, 6)
        v.current_lon = round(payload.longitude, 6)
        nr, prog = _find_nearest_route_and_progress(db, v.current_lat, v.current_lon)
        v.route_id = nr.id
        v.route_progress = prog
        ncp, dist_km = _find_nearest_cp(db, v.current_lat, v.current_lon)
        if ncp:
            v.nearest_check_post_id = ncp.id
            v.distance_to_cp_km = dist_km
            v.in_cp_proximity = dist_km <= ncp.proximity_radius_km
    if payload.join_live_sim is not None:
        v.join_live_sim = payload.join_live_sim
        v.is_simulated = payload.join_live_sim
        if payload.join_live_sim and v.current_speed_kmh < 5:
            v.current_speed_kmh = 32.0
        elif not payload.join_live_sim:
            v.current_speed_kmh = 0.0
            v.tracking_status = "STATIONARY"

    now = datetime.now(timezone.utc)
    v.last_updated = now
    db.add(
        VehicleHistory(
            vehicle_id=v.id,
            inspection_id=v.inspection_id_latest,
            check_post_id=v.nearest_check_post_id,
            event_type="VEHICLE_UPDATED",
            title=f"Vehicle Record Updated — {v.id}",
            description=f"Details updated by {current_user.full_name}.",
            officer_name=current_user.full_name,
            risk_status=v.risk_status,
            latitude=v.current_lat,
            longitude=v.current_lon,
            created_at=now,
        )
    )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="VEHICLE_UPDATED",
            entity_type="VEHICLE",
            entity_id=v.id,
            details=f"Updated vehicle {v.id} ({v.registration_number}).",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(v)
    await request.app.state.simulator.broadcast_snapshot("vehicle_updated")
    return {"vehicle": serialize_vehicle(v)}


@router.get("/{vehicle_id}")
def get_vehicle_detail(
    vehicle_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    v = db.query(Vehicle).filter(Vehicle.id == vehicle_id.upper()).first()
    if not v:
        raise HTTPException(status_code=404, detail=f"Vehicle {vehicle_id} not found.")

    flags = (
        db.query(RiskFlag)
        .filter(RiskFlag.vehicle_id == v.id)
        .order_by(RiskFlag.created_at.desc())
        .all()
    )
    susp_flags = (
        db.query(SuspiciousFlag)
        .filter(SuspiciousFlag.vehicle_id == v.id)
        .order_by(SuspiciousFlag.created_at.desc())
        .all()
    )
    inspections = (
        db.query(Inspection)
        .filter(Inspection.vehicle_id == v.id)
        .order_by(Inspection.created_at.desc())
        .all()
    )
    evidence_items = (
        db.query(Evidence)
        .filter(Evidence.vehicle_id == v.id, Evidence.is_deleted.is_(False))
        .order_by(Evidence.created_at.desc())
        .all()
    )
    events = (
        db.query(TrackingEvent)
        .filter(TrackingEvent.vehicle_id == v.id)
        .order_by(TrackingEvent.created_at.desc())
        .limit(20)
        .all()
    )
    v_history = (
        db.query(VehicleHistory)
        .filter(VehicleHistory.vehicle_id == v.id)
        .order_by(VehicleHistory.created_at.desc())
        .limit(50)
        .all()
    )
    alerts = (
        db.query(Alert)
        .filter(Alert.vehicle_id == v.id)
        .order_by(Alert.created_at.desc())
        .limit(15)
        .all()
    )
    return {
        "vehicle": serialize_vehicle(v),
        "route": serialize_route(v.route, include_coords=True) if v.route else None,
        "flags": [serialize_risk_flag(f) for f in flags],
        "suspicious_flags": [serialize_suspicious_flag(sf) for sf in susp_flags],
        "inspections": [serialize_inspection(i) for i in inspections],
        "evidence": [serialize_evidence(e) for e in evidence_items],
        "vehicle_history": [serialize_vehicle_history(h) for h in v_history],
        "events": [serialize_tracking_event(e) for e in events],
        "alerts": [serialize_alert(a) for a in alerts],
    }


@router.get("/{vehicle_id}/history")
def get_vehicle_history(
    vehicle_id: str,
    limit: int = Query(default=120, ge=5, le=1000),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    v = db.query(Vehicle).filter(Vehicle.id == vehicle_id.upper()).first()
    if not v:
        raise HTTPException(status_code=404, detail=f"Vehicle {vehicle_id} not found.")
    positions = (
        db.query(GpsPosition)
        .filter(GpsPosition.vehicle_id == v.id)
        .order_by(GpsPosition.recorded_at.desc())
        .limit(limit)
        .all()
    )
    events = (
        db.query(TrackingEvent)
        .filter(TrackingEvent.vehicle_id == v.id)
        .order_by(TrackingEvent.created_at.desc())
        .limit(40)
        .all()
    )
    v_history = (
        db.query(VehicleHistory)
        .filter(VehicleHistory.vehicle_id == v.id)
        .order_by(VehicleHistory.created_at.desc())
        .limit(100)
        .all()
    )
    inspections = (
        db.query(Inspection)
        .filter(Inspection.vehicle_id == v.id)
        .order_by(Inspection.created_at.desc())
        .all()
    )
    evidence_items = (
        db.query(Evidence)
        .filter(Evidence.vehicle_id == v.id, Evidence.is_deleted.is_(False))
        .order_by(Evidence.created_at.desc())
        .all()
    )
    return {
        "vehicle": serialize_vehicle(v),
        "positions": [serialize_gps_position(p) for p in reversed(positions)],
        "events": [serialize_tracking_event(e) for e in events],
        "vehicle_history": [serialize_vehicle_history(h) for h in v_history],
        "inspections": [serialize_inspection(i) for i in inspections],
        "evidence": [serialize_evidence(e) for e in evidence_items],
    }


@router.post("/{vehicle_id}/flag")
async def flag_vehicle(
    vehicle_id: str,
    payload: FlagVehicleRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    v = db.query(Vehicle).filter(Vehicle.id == vehicle_id.upper()).first()
    if not v:
        raise HTTPException(status_code=404, detail=f"Vehicle {vehicle_id} not found.")

    now = datetime.now(timezone.utc)
    v.risk_status = payload.status
    v.flag_reason = payload.reason.strip()
    v.officer_remarks = (payload.officer_remarks or "").strip() or v.officer_remarks
    if payload.evidence_label:
        v.evidence_notes = payload.evidence_label.strip()
    # CRITICAL: Immediately FREEZE suspicious vehicles at their last recorded coordinates!
    if payload.status == "SUSPICIOUS":
        v.movement_frozen = True
        v.frozen_reason = payload.reason.strip()
        v.frozen_at = now
        v.current_speed_kmh = 0.0
        v.tracking_status = "FROZEN_SUSPICIOUS"
    v.last_updated = now

    ins_id = payload.inspection_id or v.inspection_id_latest
    review_label = (
        "SUSPICIOUS — AWAITING VERIFICATION"
        if payload.status == "SUSPICIOUS"
        else "UNDER_REVIEW"
    )

    rf = RiskFlag(
        vehicle_id=v.id,
        check_post_id=v.nearest_check_post_id,
        rule_code=payload.rule_code,
        status=payload.status,
        reason=payload.reason.strip(),
        officer_remarks=(payload.officer_remarks or "").strip(),
        evidence_label=payload.evidence_label,
        inspection_id=ins_id,
        evidence_id=payload.evidence_id,
        review_status=review_label,
        flagged_by=f"{current_user.full_name} ({current_user.username})",
        is_active=True,
        created_at=now,
    )
    db.add(rf)

    sf = SuspiciousFlag(
        vehicle_id=v.id,
        inspection_id=ins_id,
        check_post_id=v.nearest_check_post_id,
        evidence_id=payload.evidence_id,
        rule_code=payload.rule_code,
        reason=payload.reason.strip(),
        officer_name=current_user.full_name,
        officer_username=current_user.username,
        review_status=review_label,
        remarks=(payload.officer_remarks or "").strip(),
        status_history_json=json.dumps(
            [
                {
                    "status": review_label,
                    "actor": current_user.full_name,
                    "note": payload.reason.strip(),
                    "at": now.isoformat(),
                }
            ]
        ),
        is_active=True,
        created_at=now,
        updated_at=now,
    )
    db.add(sf)

    severity = "CRITICAL" if payload.status == "SUSPICIOUS" else "WARNING"
    title = (
        f"SUSPICIOUS — AWAITING VERIFICATION — {v.id}"
        if payload.status == "SUSPICIOUS"
        else f"VEHICLE MARKED FOR REVIEW — {v.id}"
    )
    alert = Alert(
        id=_next_alert_id(db),
        alert_type="MANUAL_OFFICER_FLAG",
        severity=severity,
        title=title,
        reason=f"{v.registration_number} ({v.category}) near {v.nearest_check_post_id}: {payload.reason.strip()}",
        vehicle_id=v.id,
        check_post_id=v.nearest_check_post_id,
        dedup_key=f"manual:{v.id}:{now.timestamp():.0f}",
        status="ACTIVE",
        created_at=now,
    )
    db.add(alert)
    # Dual Web Push notification (relevant Check Post Officer + SP Ananya Deshmukh, IPS)
    from ..push_service import dispatch_dual_notification, get_officer_for_checkpost
    _, cp_name_disp = get_officer_for_checkpost(db, v.nearest_check_post_id)
    dispatch_dual_notification(
        db=db,
        event_id=f"SUSP-{v.id}-{int(now.timestamp())}",
        check_post_id=v.nearest_check_post_id,
        title="CHECKPOINT 360 — Suspicious Vehicle Alert" if payload.status == "SUSPICIOUS" else "CHECKPOINT 360 — Vehicle Review Alert",
        body=f"A {'suspicious ' if payload.status == 'SUSPICIOUS' else ''}vehicle has been flagged at {v.nearest_check_post_id or 'District'} {cp_name_disp}. Registration: {v.registration_number}. Please review the inspection.",
        notification_type="SUSPICIOUS_VEHICLE",
        priority="CRITICAL" if payload.status == "SUSPICIOUS" else "HIGH",
        severity=severity,
        entity_type="VEHICLE",
        entity_id=v.id,
        url="/",
        created_by=current_user.full_name,
    )
    db.add(
        VehicleHistory(
            vehicle_id=v.id,
            inspection_id=ins_id,
            check_post_id=v.nearest_check_post_id,
            evidence_id=payload.evidence_id,
            event_type="RISK_FLAGGED",
            title=title,
            description=f"{payload.reason.strip()} — Flagged by {current_user.full_name}.",
            officer_name=current_user.full_name,
            risk_status=payload.status,
            latitude=v.current_lat,
            longitude=v.current_lon,
            created_at=now,
        )
    )
    if ins_id and db.query(Inspection).filter(Inspection.id == ins_id).first():
        db.add(
            InspectionHistory(
                inspection_id=ins_id,
                vehicle_id=v.id,
                event_type="RISK_FLAGGED",
                title=title,
                description=payload.reason.strip(),
                actor=current_user.full_name,
                risk_status=payload.status,
                created_at=now,
            )
        )
    db.add(
        TrackingEvent(
            vehicle_id=v.id,
            check_post_id=v.nearest_check_post_id,
            event_type="RISK_FLAGGED",
            title=title,
            description=f"{payload.reason.strip()} — Flagged by {current_user.full_name}.",
            latitude=v.current_lat,
            longitude=v.current_lon,
            speed_kmh=v.current_speed_kmh,
            severity=severity,
            created_at=now,
        )
    )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="VEHICLE_FLAGGED",
            entity_type="VEHICLE",
            entity_id=v.id,
            details=f"Set {v.id} ({v.registration_number}) to {review_label}. Reason: {payload.reason.strip()}",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(v)
    db.refresh(rf)
    db.refresh(sf)
    db.refresh(alert)

    await request.app.state.simulator.broadcast_snapshot(
        event_type="vehicle_flagged",
        extra={"flagged_vehicle_id": v.id, "new_alerts": [serialize_alert(alert)]},
    )

    return {
        "vehicle": serialize_vehicle(v),
        "flag": serialize_risk_flag(rf),
        "suspicious_flag": serialize_suspicious_flag(sf),
        "alert": serialize_alert(alert),
    }


@router.put("/{vehicle_id}/risk-status")
async def update_vehicle_risk_status(
    vehicle_id: str,
    payload: UpdateRiskStatusRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    v = db.query(Vehicle).filter(Vehicle.id == vehicle_id.upper()).first()
    if not v:
        raise HTTPException(status_code=404, detail=f"Vehicle {vehicle_id} not found.")

    target_status = "NORMAL" if payload.risk_status == "CLEARED" else payload.risk_status

    # Only District Senior Officer (admin) can clear a vehicle back to NORMAL or record final enforcement action
    if target_status in ("NORMAL", "ACTION_RECORDED") and current_user.role.name != "admin":
        raise HTTPException(
            status_code=403,
            detail="Only a District Senior Officer (admin) can clear a review flag or record final action.",
        )

    now = datetime.now(timezone.utc)
    previous_status = v.risk_status
    v.risk_status = target_status
    v.last_updated = now
    if payload.officer_remarks:
        v.officer_remarks = payload.officer_remarks.strip()

    review_label = {
        "NORMAL": "CLEARED",
        "UNDER_REVIEW": "UNDER_REVIEW",
        "SUSPICIOUS": "SUSPICIOUS — AWAITING VERIFICATION",
        "ACTION_RECORDED": "ACTION_RECORDED",
    }[target_status]

    active_sfs = (
        db.query(SuspiciousFlag)
        .filter(SuspiciousFlag.vehicle_id == v.id, SuspiciousFlag.is_active.is_(True))
        .all()
    )
    for sf in active_sfs:
        try:
            hist = json.loads(sf.status_history_json or "[]")
        except Exception:
            hist = []
        hist.append(
            {
                "status": review_label,
                "actor": current_user.full_name,
                "note": payload.reason.strip(),
                "at": now.isoformat(),
            }
        )
        sf.status_history_json = json.dumps(hist)
        sf.review_status = review_label
        sf.updated_at = now
        if target_status in ("NORMAL", "ACTION_RECORDED"):
            sf.is_active = False
            sf.resolved_by = f"{current_user.full_name} ({current_user.username})"
            sf.resolution_note = payload.reason.strip()

    if target_status == "NORMAL":
        v.flag_reason = None
        # Do NOT automatically restart simulated movement unless explicitly authorized!
        if payload.resume_sim:
            v.movement_frozen = False
            v.frozen_reason = ""
            v.frozen_at = None
            v.current_speed_kmh = 34.0
            v.tracking_status = "MOVING"
        else:
            v.tracking_status = "STATIONARY" if v.movement_frozen else v.tracking_status
        active_flags = (
            db.query(RiskFlag)
            .filter(RiskFlag.vehicle_id == v.id, RiskFlag.is_active.is_(True))
            .all()
        )
        for rf in active_flags:
            rf.is_active = False
            rf.status = "CLEARED"
            rf.review_status = "CLEARED"
            rf.cleared_by = f"{current_user.full_name} ({current_user.username})"
            rf.clearance_reason = payload.reason.strip()
            rf.resolved_at = now

        active_alerts = (
            db.query(Alert)
            .filter(
                Alert.vehicle_id == v.id,
                Alert.alert_type.in_(["SUSPICIOUS_VEHICLE", "MANUAL_OFFICER_FLAG", "DOCUMENT_DISCREPANCY"]),
                Alert.status != "RESOLVED",
            )
            .all()
        )
        for a in active_alerts:
            a.status = "RESOLVED"
            a.severity = "RESOLVED"
            a.acknowledged_by = current_user.username
            a.acknowledged_at = now

        new_alert = Alert(
            id=_next_alert_id(db),
            alert_type="FLAG_CLEARED",
            severity="RESOLVED",
            title=f"FLAG CLEARED — {v.id}",
            reason=f"{v.registration_number} cleared from {previous_status} to NORMAL by {current_user.full_name}. Note: {payload.reason.strip()}",
            vehicle_id=v.id,
            check_post_id=v.nearest_check_post_id,
            status="RESOLVED",
            acknowledged_by=current_user.username,
            acknowledged_at=now,
            created_at=now,
        )
        db.add(new_alert)
        ev_sev = "RESOLVED"
        ev_title = f"Flag Cleared — {v.id}"
    else:
        v.flag_reason = payload.reason.strip()
        if target_status == "ACTION_RECORDED":
            for rf in db.query(RiskFlag).filter(RiskFlag.vehicle_id == v.id, RiskFlag.is_active.is_(True)).all():
                rf.review_status = "ACTION_RECORDED"
                rf.status = "ACTION_RECORDED"
                rf.cleared_by = f"{current_user.full_name} ({current_user.username})"
                rf.clearance_reason = payload.reason.strip()
                rf.resolved_at = now
                rf.is_active = False
            ev_sev = "RESOLVED"
            ev_title = f"ACTION RECORDED — {v.id}"
            new_alert = Alert(
                id=_next_alert_id(db),
                alert_type="ACTION_RECORDED",
                severity="RESOLVED",
                title=ev_title,
                reason=f"{v.registration_number}: {payload.reason.strip()} (by {current_user.full_name})",
                vehicle_id=v.id,
                check_post_id=v.nearest_check_post_id,
                status="RESOLVED",
                acknowledged_by=current_user.username,
                acknowledged_at=now,
                created_at=now,
            )
            db.add(new_alert)
        else:
            db.add(
                RiskFlag(
                    vehicle_id=v.id,
                    check_post_id=v.nearest_check_post_id,
                    rule_code="STATUS_UPDATED",
                    status=target_status,
                    reason=payload.reason.strip(),
                    officer_remarks=(payload.officer_remarks or "").strip(),
                    inspection_id=v.inspection_id_latest,
                    review_status=review_label,
                    flagged_by=f"{current_user.full_name} ({current_user.username})",
                    is_active=True,
                    created_at=now,
                )
            )
            new_alert = Alert(
                id=_next_alert_id(db),
                alert_type="SUSPICIOUS_VEHICLE" if target_status == "SUSPICIOUS" else "DOCUMENT_DISCREPANCY",
                severity="CRITICAL" if target_status == "SUSPICIOUS" else "WARNING",
                title=f"RISK STATUS UPDATED ({review_label}) — {v.id}",
                reason=f"{v.registration_number} updated from {previous_status} to {review_label}: {payload.reason.strip()}",
                vehicle_id=v.id,
                check_post_id=v.nearest_check_post_id,
                status="ACTIVE",
                created_at=now,
            )
            db.add(new_alert)
            ev_sev = new_alert.severity
            ev_title = new_alert.title

    db.add(
        VehicleHistory(
            vehicle_id=v.id,
            inspection_id=v.inspection_id_latest,
            check_post_id=v.nearest_check_post_id,
            event_type="RISK_STATUS_CHANGED",
            title=ev_title,
            description=f"{previous_status} -> {review_label}. Reason: {payload.reason.strip()}",
            officer_name=current_user.full_name,
            risk_status=target_status,
            latitude=v.current_lat,
            longitude=v.current_lon,
            created_at=now,
        )
    )
    if v.inspection_id_latest and db.query(Inspection).filter(Inspection.id == v.inspection_id_latest).first():
        db.add(
            InspectionHistory(
                inspection_id=v.inspection_id_latest,
                vehicle_id=v.id,
                event_type="RISK_STATUS_CHANGED",
                title=ev_title,
                description=f"{previous_status} -> {review_label}. {payload.reason.strip()}",
                actor=current_user.full_name,
                risk_status=target_status,
                created_at=now,
            )
        )
    db.add(
        TrackingEvent(
            vehicle_id=v.id,
            check_post_id=v.nearest_check_post_id,
            event_type="RISK_STATUS_CHANGED",
            title=ev_title,
            description=f"{previous_status} -> {review_label}. Reason: {payload.reason.strip()}",
            latitude=v.current_lat,
            longitude=v.current_lon,
            speed_kmh=v.current_speed_kmh,
            severity=ev_sev,
            created_at=now,
        )
    )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="RISK_STATUS_UPDATED",
            entity_type="VEHICLE",
            entity_id=v.id,
            details=f"{previous_status} -> {review_label}. Note: {payload.reason.strip()}",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(v)
    db.refresh(new_alert)

    await request.app.state.simulator.broadcast_snapshot(
        event_type="risk_status_updated",
        extra={"updated_vehicle_id": v.id, "new_alerts": [serialize_alert(new_alert)]},
    )

    return {"vehicle": serialize_vehicle(v), "alert": serialize_alert(new_alert)}


@router.post("/{vehicle_id}/evidence")
async def upload_evidence(
    vehicle_id: str,
    file: UploadFile = File(...),
    label: str = Form(default="Supporting Evidence"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    v = db.query(Vehicle).filter(Vehicle.id == vehicle_id.upper()).first()
    if not v:
        raise HTTPException(status_code=404, detail=f"Vehicle {vehicle_id} not found.")

    ext = Path(file.filename or "evidence.bin").suffix.lower()
    if ext not in {".png", ".jpg", ".jpeg", ".pdf", ".txt", ".webp"}:
        raise HTTPException(
            status_code=400,
            detail="Allowed evidence formats: PNG, JPG, WEBP, PDF, TXT.",
        )
    content = await file.read()
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Evidence file must be under 10 MB.")

    safe_name = f"{v.id}_{uuid.uuid4().hex[:10]}{ext}"
    dest = UPLOADS_DIR / safe_name
    dest.write_bytes(content)

    v.evidence_notes = f"{label} ({file.filename})"
    active_flag = (
        db.query(RiskFlag)
        .filter(RiskFlag.vehicle_id == v.id, RiskFlag.is_active.is_(True))
        .order_by(RiskFlag.created_at.desc())
        .first()
    )
    if active_flag:
        active_flag.evidence_path = f"/uploads/{safe_name}"
        active_flag.evidence_label = label

    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="EVIDENCE_UPLOADED",
            entity_type="VEHICLE",
            entity_id=v.id,
            details=f"Attached supporting file '{file.filename}' ({label}).",
        )
    )
    db.commit()

    return {
        "evidence_path": f"/uploads/{safe_name}",
        "evidence_label": label,
        "filename": file.filename,
    }
