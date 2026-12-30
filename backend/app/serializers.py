from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from .models import (
    Alert,
    AuditLog,
    CheckPost,
    Evidence,
    EvidenceAccessLog,
    GpsPosition,
    Inspection,
    InspectionHistory,
    RiskFlag,
    SuspiciousFlag,
    TrackingEvent,
    User,
    Vehicle,
    VehicleHistory,
    VehicleRoute,
)


def iso_utc(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat()


def serialize_user(user: User) -> Dict[str, Any]:
    return {
        "id": user.id,
        "username": user.username,
        "full_name": user.full_name,
        "badge_id": user.badge_id,
        "designation": user.designation,
        "station": user.station,
        "email": user.email,
        "role": user.role.name,
        "role_display": user.role.display_name,
    }


def serialize_route(route: VehicleRoute, include_coords: bool = True) -> Dict[str, Any]:
    data: Dict[str, Any] = {
        "id": route.id,
        "corridor_id": route.corridor_id,
        "name": route.name,
        "highway": route.highway,
        "direction_label": route.direction_label,
        "origin_name": route.origin_name,
        "destination_name": route.destination_name,
        "distance_km": route.distance_km,
        "color": route.color,
        "geometry_source": route.geometry_source,
    }
    if include_coords:
        data["coordinates"] = json.loads(route.coordinates_json)
    return data


def serialize_checkpost(
    cp: CheckPost,
    nearby_total: int = 0,
    nearby_suspicious: int = 0,
    recent_alerts_count: int = 0,
) -> Dict[str, Any]:
    officer = cp.officer
    return {
        "id": cp.id,
        "name": cp.name,
        "corridor_id": cp.corridor_id,
        "corridor_label": cp.corridor_label,
        "location_desc": cp.location_desc,
        "district": cp.district or "Shivamogga",
        "state": cp.state or "Karnataka",
        "address": cp.address or "",
        "jurisdiction": cp.jurisdiction or "",
        "latitude": round(cp.latitude, 6),
        "longitude": round(cp.longitude, 6),
        "police_station": cp.police_station,
        "contact_number": cp.contact_number,
        "status": cp.status,
        "proximity_radius_km": cp.proximity_radius_km,
        "is_illustrative": cp.is_illustrative,
        "deployment_date": cp.deployment_date or "",
        "deployment_remarks": cp.deployment_remarks or "",
        "officer_code_manual": cp.officer_code_manual or (officer.officer_code if officer else ""),
        "registered_source": cp.registered_source or "DEMO_SEED",
        "registered_by": cp.registered_by or "System Demo Seed",
        "officer": {
            "id": officer.id,
            "officer_code": cp.officer_code_manual or officer.officer_code,
            "name": officer.name,
            "designation": officer.designation,
            "police_station": officer.police_station,
            "contact_number": officer.contact_number,
            "is_synthetic": officer.is_synthetic,
        }
        if officer
        else None,
        "nearby_vehicles_count": nearby_total,
        "nearby_suspicious_count": nearby_suspicious,
        "recent_alerts_count": recent_alerts_count,
        "last_activity": iso_utc(cp.last_activity),
        "created_at": iso_utc(cp.created_at),
        "updated_at": iso_utc(cp.updated_at),
    }


def serialize_vehicle(v: Vehicle, include_route_name: bool = True) -> Dict[str, Any]:
    cp = v.nearest_check_post
    route = v.route
    return {
        "id": v.id,
        "registration_number": v.registration_number,
        "category": v.category,
        "make_model": v.make_model,
        "make": v.make or "",
        "model": v.model or "",
        "color_desc": v.color_desc,
        "description": v.description or "",
        "owner_demo_name": v.owner_demo_name,
        "driver_name": v.driver_name or "",
        "driver_contact": v.driver_contact or "",
        "driver_license": v.driver_license or "",
        "travel_purpose": v.travel_purpose or "",
        "expected_duration": v.expected_duration or "",
        "verification_session_id": v.verification_session_id,
        "verification_override_reason": v.verification_override_reason or "",
        "registered_source": v.registered_source or "DEMO_SEED",
        "join_live_sim": True if v.join_live_sim is None else bool(v.join_live_sim),
        "movement_frozen": bool(v.movement_frozen or v.risk_status == "SUSPICIOUS"),
        "frozen_reason": v.frozen_reason or "",
        "frozen_at": iso_utc(v.frozen_at),
        "registered_by": v.registered_by or "System Demo Seed",
        "inspection_id_latest": v.inspection_id_latest,
        "coord_is_demo": True if v.coord_is_demo is None else bool(v.coord_is_demo),
        "latitude": round(v.current_lat, 6),
        "longitude": round(v.current_lon, 6),
        "speed_kmh": round(v.current_speed_kmh, 1),
        "heading_deg": round(v.heading_deg, 1),
        "compass_dir": v.compass_dir,
        "origin": v.origin,
        "destination": v.destination,
        "route_id": v.route_id,
        "route_name": route.name if (include_route_name and route) else None,
        "corridor_id": route.corridor_id if (include_route_name and route) else None,
        "highway": route.highway if (include_route_name and route) else None,
        "route_color": route.color if (include_route_name and route) else "#2563eb",
        "route_progress": round(v.route_progress, 4),
        "route_direction": v.route_direction,
        "nearest_check_post_id": v.nearest_check_post_id,
        "nearest_check_post_name": cp.name if cp else None,
        "distance_to_cp_km": round(v.distance_to_cp_km, 2),
        "in_cp_proximity": v.in_cp_proximity,
        "tracking_status": v.tracking_status,
        "risk_status": v.risk_status,
        "flag_reason": v.flag_reason,
        "officer_remarks": v.officer_remarks,
        "evidence_notes": v.evidence_notes,
        "is_simulated": v.is_simulated,
        "last_updated": iso_utc(v.last_updated),
        "created_at": iso_utc(v.created_at),
    }


def serialize_gps_position(p: GpsPosition) -> Dict[str, Any]:
    return {
        "id": p.id,
        "vehicle_id": p.vehicle_id,
        "latitude": round(p.latitude, 6),
        "longitude": round(p.longitude, 6),
        "speed_kmh": round(p.speed_kmh, 1),
        "heading_deg": round(p.heading_deg, 1),
        "risk_status": p.risk_status,
        "check_post_id": p.check_post_id,
        "recorded_at": iso_utc(p.recorded_at),
    }


def serialize_risk_flag(rf: RiskFlag) -> Dict[str, Any]:
    return {
        "id": rf.id,
        "vehicle_id": rf.vehicle_id,
        "check_post_id": rf.check_post_id,
        "rule_code": rf.rule_code,
        "status": rf.status,
        "reason": rf.reason,
        "officer_remarks": rf.officer_remarks,
        "evidence_path": rf.evidence_path,
        "evidence_label": rf.evidence_label,
        "inspection_id": rf.inspection_id,
        "evidence_id": rf.evidence_id,
        "review_status": rf.review_status or "AWAITING_VERIFICATION",
        "flagged_by": rf.flagged_by,
        "cleared_by": rf.cleared_by,
        "clearance_reason": rf.clearance_reason,
        "is_active": rf.is_active,
        "created_at": iso_utc(rf.created_at),
        "resolved_at": iso_utc(rf.resolved_at),
    }


def serialize_suspicious_flag(sf: SuspiciousFlag) -> Dict[str, Any]:
    try:
        hist = json.loads(sf.status_history_json or "[]")
    except Exception:
        hist = []
    return {
        "id": sf.id,
        "vehicle_id": sf.vehicle_id,
        "inspection_id": sf.inspection_id,
        "check_post_id": sf.check_post_id,
        "evidence_id": sf.evidence_id,
        "rule_code": sf.rule_code,
        "reason": sf.reason,
        "officer_name": sf.officer_name,
        "officer_username": sf.officer_username,
        "review_status": sf.review_status,
        "remarks": sf.remarks,
        "status_history": hist,
        "is_active": sf.is_active,
        "resolved_by": sf.resolved_by,
        "resolution_note": sf.resolution_note,
        "created_at": iso_utc(sf.created_at),
        "updated_at": iso_utc(sf.updated_at),
    }


def serialize_alert(a: Alert) -> Dict[str, Any]:
    return {
        "id": a.id,
        "alert_type": a.alert_type,
        "severity": a.severity,
        "title": a.title,
        "reason": a.reason,
        "vehicle_id": a.vehicle_id,
        "check_post_id": a.check_post_id,
        "status": a.status,
        "acknowledged_by": a.acknowledged_by,
        "acknowledged_at": iso_utc(a.acknowledged_at),
        "created_at": iso_utc(a.created_at),
    }


def serialize_tracking_event(ev: TrackingEvent) -> Dict[str, Any]:
    return {
        "id": ev.id,
        "vehicle_id": ev.vehicle_id,
        "check_post_id": ev.check_post_id,
        "event_type": ev.event_type,
        "title": ev.title,
        "description": ev.description,
        "latitude": round(ev.latitude, 6) if ev.latitude is not None else None,
        "longitude": round(ev.longitude, 6) if ev.longitude is not None else None,
        "speed_kmh": round(ev.speed_kmh, 1) if ev.speed_kmh is not None else None,
        "severity": ev.severity,
        "created_at": iso_utc(ev.created_at),
    }


def serialize_audit_log(log: AuditLog) -> Dict[str, Any]:
    return {
        "id": log.id,
        "actor_username": log.actor_username,
        "action": log.action,
        "entity_type": log.entity_type,
        "entity_id": log.entity_id,
        "details": log.details,
        "created_at": iso_utc(log.created_at),
    }


def serialize_inspection(ins: Inspection) -> Dict[str, Any]:
    return {
        "id": ins.id,
        "vehicle_id": ins.vehicle_id,
        "registration_number": ins.vehicle.registration_number if ins.vehicle else None,
        "vehicle_category": ins.vehicle.category if ins.vehicle else None,
        "check_post_id": ins.check_post_id,
        "check_post_name": ins.check_post.name if ins.check_post else None,
        "officer_name": ins.officer_name,
        "officer_username": ins.officer_username,
        "inspection_date": ins.inspection_date,
        "inspection_time": ins.inspection_time,
        "document_status": ins.document_status,
        "remarks": ins.remarks,
        "journey_purpose": ins.journey_purpose or "",
        "journey_origin": ins.journey_origin or "",
        "journey_destination": ins.journey_destination or "",
        "expected_duration": ins.expected_duration or "",
        "driver_name": ins.driver_name or "",
        "trip_purpose_remarks": ins.trip_purpose_remarks or "",
        "risk_status": ins.risk_status,
        "latitude": round(ins.latitude, 6) if ins.latitude is not None else None,
        "longitude": round(ins.longitude, 6) if ins.longitude is not None else None,
        "created_at": iso_utc(ins.created_at),
    }


def serialize_vehicle_history(h: VehicleHistory) -> Dict[str, Any]:
    return {
        "id": h.id,
        "vehicle_id": h.vehicle_id,
        "inspection_id": h.inspection_id,
        "check_post_id": h.check_post_id,
        "evidence_id": h.evidence_id,
        "event_type": h.event_type,
        "title": h.title,
        "description": h.description,
        "officer_name": h.officer_name,
        "risk_status": h.risk_status,
        "latitude": round(h.latitude, 6) if h.latitude is not None else None,
        "longitude": round(h.longitude, 6) if h.longitude is not None else None,
        "created_at": iso_utc(h.created_at),
    }


def serialize_inspection_history(h: InspectionHistory) -> Dict[str, Any]:
    return {
        "id": h.id,
        "inspection_id": h.inspection_id,
        "vehicle_id": h.vehicle_id,
        "event_type": h.event_type,
        "title": h.title,
        "description": h.description,
        "actor": h.actor,
        "risk_status": h.risk_status,
        "created_at": iso_utc(h.created_at),
    }


def serialize_evidence(e: Evidence, include_logs: bool = False) -> Dict[str, Any]:
    data: Dict[str, Any] = {
        "id": e.id,
        "vehicle_id": e.vehicle_id,
        "inspection_id": e.inspection_id,
        "check_post_id": e.check_post_id,
        "category": e.category,
        "description": e.description,
        "file_name": e.file_name,
        "mime_type": e.mime_type,
        "media_type": e.media_type,
        "file_size_bytes": e.file_size_bytes,
        "storage_url": e.storage_url,
        "uploaded_by": e.uploaded_by,
        "uploaded_by_username": e.uploaded_by_username,
        "device_lat": round(e.device_lat, 6) if e.device_lat is not None else None,
        "device_lon": round(e.device_lon, 6) if e.device_lon is not None else None,
        "latitude": round(e.device_lat, 6) if e.device_lat is not None else None,
        "longitude": round(e.device_lon, 6) if e.device_lon is not None else None,
        "gps_accuracy": round(e.gps_accuracy, 2) if getattr(e, "gps_accuracy", None) is not None else None,
        "capture_timestamp": getattr(e, "capture_timestamp", "") or "",
        "departure_checkpoint": getattr(e, "departure_checkpoint", "") or getattr(e, "check_post_name", "") or "",
        "location_source": e.location_source,
        "created_at": iso_utc(e.created_at),
        "updated_at": iso_utc(e.updated_at),
    }
    if include_logs:
        data["access_logs"] = [
            {
                "id": l.id,
                "actor_username": l.actor_username,
                "action": l.action,
                "details": l.details,
                "created_at": iso_utc(l.created_at),
            }
            for l in sorted(e.access_logs, key=lambda x: x.created_at, reverse=True)
        ]
    return data


def build_checkposts_snapshot(db: Session) -> List[Dict[str, Any]]:
    check_posts = db.query(CheckPost).order_by(CheckPost.id).all()
    vehicles = db.query(Vehicle).all()
    alerts = db.query(Alert).filter(Alert.status == "ACTIVE").all()

    out = []
    for cp in check_posts:
        nearby = [
            v
            for v in vehicles
            if v.nearest_check_post_id == cp.id and v.distance_to_cp_km <= cp.proximity_radius_km
        ]
        nearby_susp = [v for v in nearby if v.risk_status == "SUSPICIOUS"]
        cp_alerts = [a for a in alerts if a.check_post_id == cp.id]
        out.append(serialize_checkpost(cp, len(nearby), len(nearby_susp), len(cp_alerts)))
    return out
