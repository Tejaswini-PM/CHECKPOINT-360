from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import (
    Alert,
    AuditLog,
    CheckPost,
    DocumentVerification,
    Evidence,
    GpsPosition,
    Incident,
    Inspection,
    SeizureCase,
    SuspiciousFlag,
    TrackingEvent,
    User,
    Vehicle,
)
from ..serializers import (
    build_checkposts_snapshot,
    iso_utc,
    serialize_alert,
    serialize_audit_log,
    serialize_checkpost,
    serialize_tracking_event,
    serialize_vehicle,
)

router = APIRouter(prefix="/api", tags=["Dashboard"])


@router.get("/dashboard")
def get_dashboard(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    vehicles = db.query(Vehicle).all()
    check_posts = db.query(CheckPost).order_by(CheckPost.id).all()
    alerts = db.query(Alert).order_by(Alert.created_at.desc()).all()
    events = db.query(TrackingEvent).order_by(TrackingEvent.created_at.desc()).limit(25).all()
    audit_logs = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(20).all()

    total_vehicles = len(vehicles)
    moving = sum(1 for v in vehicles if v.current_speed_kmh > 0.5)
    normal = sum(1 for v in vehicles if v.risk_status == "NORMAL")
    suspicious = sum(1 for v in vehicles if v.risk_status == "SUSPICIOUS")
    under_review = sum(1 for v in vehicles if v.risk_status == "UNDER_REVIEW")
    near_cp = sum(1 for v in vehicles if v.in_cp_proximity)

    total_cps = len(check_posts)
    active_cps = sum(1 for cp in check_posts if cp.status == "ACTIVE")
    incident_cps = sum(1 for cp in check_posts if cp.status == "INCIDENT")

    active_alerts = sum(1 for a in alerts if a.status == "ACTIVE")
    total_alerts = len(alerts)

    # Field Operations newly added metrics (actual DB values)
    today_utc = datetime.now(timezone.utc).date()
    new_vehicles_list = [v for v in vehicles if (v.registered_source or "DEMO_SEED") == "FIELD_ENTRY"]
    new_vehicles_today = sum(
        1
        for v in new_vehicles_list
        if v.created_at and (v.created_at.replace(tzinfo=timezone.utc) if v.created_at.tzinfo is None else v.created_at).date() == today_utc
    )
    new_cps_list = [cp for cp in check_posts if (cp.registered_source or "DEMO_SEED") == "FIELD_ENTRY"]
    new_inspections_count = db.query(Inspection).count()
    new_evidence_count = db.query(Evidence).filter(Evidence.is_deleted.is_(False)).count()
    suspicious_identified = db.query(SuspiciousFlag).count()
    awaiting_review = sum(1 for v in vehicles if v.risk_status in ("SUSPICIOUS", "UNDER_REVIEW"))

    # Chart 1: Vehicle type distribution
    cat_counts = Counter(v.category for v in vehicles)
    category_distribution = [
        {"name": cat, "count": cat_counts.get(cat, 0)}
        for cat in ["Car", "Bike", "Truck", "Bus", "Other"]
        if cat != "Other" or cat_counts.get("Other", 0) > 0
    ]

    # Chart 2: Normal vs Suspicious vs Under Review
    risk_distribution = [
        {"name": "Normal", "value": normal, "color": "#16a34a"},
        {"name": "Suspicious", "value": suspicious, "color": "#dc2626"},
        {"name": "Under Review", "value": under_review, "color": "#d97706"},
    ]

    # Chart 3: Check-post-wise vehicle count
    cp_snapshot = build_checkposts_snapshot(db)
    cp_vehicle_counts = []
    for cp in cp_snapshot:
        assigned = sum(1 for v in vehicles if v.nearest_check_post_id == cp["id"])
        cp_vehicle_counts.append(
            {
                "id": cp["id"],
                "name": cp["id"],
                "full_name": cp["name"],
                "assigned": assigned,
                "nearby": cp["nearby_vehicles_count"],
                "suspicious": cp["nearby_suspicious_count"],
            }
        )

    # Chart 4: Vehicle movement over time
    recent_gps = (
        db.query(GpsPosition)
        .order_by(GpsPosition.recorded_at.desc())
        .limit(400)
        .all()
    )
    bucket_map: dict[str, list[float]] = {}
    for g in reversed(recent_gps):
        dt = g.recorded_at
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        key = dt.astimezone(timezone.utc).strftime("%H:%M")
        bucket_map.setdefault(key, []).append(g.speed_kmh)
    movement_over_time = [
        {
            "time": k,
            "avg_speed": round(sum(vals) / len(vals), 1),
            "samples": len(vals),
        }
        for k, vals in list(bucket_map.items())[-12:]
    ]

    # Chart 5: Alerts by category
    alert_type_counts = Counter(a.alert_type for a in alerts)
    alerts_by_category = [
        {"category": k.replace("_", " ").title(), "count": v}
        for k, v in alert_type_counts.items()
    ]

    # Chart 6: Check-post proximity activity
    prox_counts = Counter(a.check_post_id for a in alerts if a.alert_type == "PROXIMITY_ALERT" and a.check_post_id)
    proximity_activity = [
        {"check_post": cp["id"], "events": prox_counts.get(cp["id"], 0)}
        for cp in cp_snapshot
    ]

    sim = request.app.state.simulator

    # Seizure & pending verification overview for Senior Officer dashboard
    all_seizures = db.query(SeizureCase).all()
    pending_verifications = db.query(DocumentVerification).filter(DocumentVerification.overall_status.in_(["INCONSISTENT", "PENDING"])).count()
    seizure_summary = {
        "total_goods_inspections": len(all_seizures),
        "temp_seized": sum(1 for x in all_seizures if x.status == "TEMPORARILY SEIZED"),
        "supervisor_review": sum(1 for x in all_seizures if x.status == "SUPERVISOR REVIEW"),
        "released_closed": sum(1 for x in all_seizures if x.status in ("RELEASED", "HANDED OVER TO AUTHORITY", "CASE CLOSED")),
        "pending_doc_verifications": pending_verifications,
        "open_incidents": db.query(Incident).filter(Incident.status != "Closed").count(),
    }

    return {
        "stats": {
            "total_vehicles": total_vehicles,
            "currently_moving": moving,
            "normal_vehicles": normal,
            "suspicious_vehicles": suspicious,
            "under_review_vehicles": under_review,
            "total_check_posts": total_cps,
            "active_check_posts": active_cps,
            "incident_check_posts": incident_cps,
            "vehicles_near_check_posts": near_cp,
            "total_alerts": total_alerts,
            "active_alerts": active_alerts,
        },
        "field_ops": {
            "new_vehicles_today": new_vehicles_today,
            "new_vehicles_total": len(new_vehicles_list),
            "new_check_posts_added": len(new_cps_list),
            "new_inspections_created": new_inspections_count,
            "new_evidence_uploaded": new_evidence_count,
            "suspicious_identified": suspicious_identified,
            "awaiting_review": awaiting_review,
            "recent_vehicles": [
                serialize_vehicle(v)
                for v in sorted(new_vehicles_list, key=lambda x: x.created_at, reverse=True)[:10]
            ],
            "recent_check_posts": [
                serialize_checkpost(cp)
                for cp in sorted(new_cps_list, key=lambda x: x.created_at, reverse=True)[:10]
            ],
        },
        "seizure_summary": seizure_summary,
        "charts": {
            "category_distribution": category_distribution,
            "risk_distribution": risk_distribution,
            "check_post_counts": cp_vehicle_counts,
            "movement_over_time": movement_over_time,
            "alerts_by_category": alerts_by_category,
            "proximity_activity": proximity_activity,
        },
        "simulation": sim.status(),
        "recent_alerts": [serialize_alert(a) for a in alerts[:10]],
        "recent_events": [serialize_tracking_event(e) for e in events],
        "recent_audit_logs": [serialize_audit_log(l) for l in audit_logs],
        "check_posts": cp_snapshot,
        "generated_at": iso_utc(datetime.now(timezone.utc)),
    }
