from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import (
    Alert,
    AuditLog,
    CheckPost,
    Evidence,
    Inspection,
    InspectionHistory,
    OfficerRemark,
    RiskFlag,
    SuspiciousFlag,
    User,
    Vehicle,
    VehicleHistory,
)
from ..schemas import CreateInspectionRequest
from ..serializers import (
    serialize_alert,
    serialize_evidence,
    serialize_inspection,
    serialize_inspection_history,
    serialize_suspicious_flag,
)

router = APIRouter(prefix="/api/inspections", tags=["Inspections"])


def generate_next_inspection_id(db: Session) -> str:
    year = datetime.now(timezone.utc).year
    prefix = f"INS-{year}-"
    existing = db.query(Inspection.id).filter(Inspection.id.like(f"{prefix}%")).all()
    max_num = 20  # Start after 20 seeded vehicles -> INS-2026-00021
    for (iid,) in existing:
        try:
            n = int(iid.split("-")[-1])
            if n > max_num:
                max_num = n
        except Exception:
            pass
    return f"{prefix}{max_num + 1:05d}"


def _next_alert_id(db: Session) -> str:
    last = db.query(Alert).order_by(Alert.id.desc()).first()
    if not last:
        return "ALT-0001"
    try:
        num = int(last.id.split("-")[-1]) + 1
    except Exception:
        num = db.query(Alert).count() + 1
    return f"ALT-{num:04d}"


@router.get("")
def list_inspections(
    vehicle_id: Optional[str] = Query(default=None),
    check_post_id: Optional[str] = Query(default=None),
    officer: Optional[str] = Query(default=None),
    risk_status: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    date_filter: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Inspection).order_by(Inspection.created_at.desc())
    if vehicle_id and vehicle_id.upper() != "ALL":
        q = q.filter(Inspection.vehicle_id == vehicle_id.upper())
    if check_post_id and check_post_id.upper() != "ALL":
        q = q.filter(Inspection.check_post_id == check_post_id.upper())
    if risk_status and risk_status.upper() != "ALL":
        q = q.filter(Inspection.risk_status == risk_status.upper())
    if date_filter:
        q = q.filter(Inspection.inspection_date == date_filter)
    items = q.all()

    if officer:
        of = officer.strip().lower()
        items = [i for i in items if of in i.officer_name.lower() or of in i.officer_username.lower()]
    if search:
        s = search.strip().lower()
        items = [
            i
            for i in items
            if s in i.id.lower()
            or s in i.vehicle_id.lower()
            or (i.vehicle and s in i.vehicle.registration_number.lower())
            or s in (i.check_post_id or "").lower()
            or s in i.officer_name.lower()
            or s in i.remarks.lower()
        ]

    return {"inspections": [serialize_inspection(i) for i in items], "count": len(items)}


@router.post("", status_code=201)
async def create_inspection(
    payload: CreateInspectionRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    v = db.query(Vehicle).filter(Vehicle.id == payload.vehicle_id.strip().upper()).first()
    if not v:
        raise HTTPException(status_code=404, detail=f"Vehicle {payload.vehicle_id} not found.")

    now = datetime.now(timezone.utc)
    ins_id = generate_next_inspection_id(db)
    cp_id = (payload.check_post_id or v.nearest_check_post_id or "CP-01").upper()
    cp = db.query(CheckPost).filter(CheckPost.id == cp_id).first()
    if not cp:
        cp_id = v.nearest_check_post_id

    officer_name = (payload.officer_name or current_user.full_name).strip()
    ins_date = payload.inspection_date or now.strftime("%Y-%m-%d")
    ins_time = payload.inspection_time or now.strftime("%H:%M")
    lat = payload.latitude if payload.latitude is not None else v.current_lat
    lon = payload.longitude if payload.longitude is not None else v.current_lon

    ins = Inspection(
        id=ins_id,
        vehicle_id=v.id,
        check_post_id=cp_id,
        officer_name=officer_name,
        officer_username=current_user.username,
        inspection_date=ins_date,
        inspection_time=ins_time,
        journey_purpose=payload.trip_purpose.strip(),
        journey_origin=(payload.journey_origin or v.origin).strip(),
        journey_destination=(payload.journey_destination or v.destination).strip(),
        expected_duration=(payload.expected_duration or "").strip(),
        driver_name=(payload.driver_name or v.driver_name or "").strip(),
        trip_purpose_remarks=payload.remarks.strip(),
        document_status=payload.document_status,
        remarks=payload.remarks.strip(),
        risk_status=payload.risk_status,
        latitude=lat,
        longitude=lon,
        physical_condition=(payload.physical_condition or "").strip(),
        goods_carried=(payload.goods_carried or "").strip(),
        goods_description=(payload.goods_description or "").strip(),
        approx_quantity=(payload.approx_quantity or "").strip(),
        estimated_goods_value=float(payload.estimated_goods_value or 0.0),
        invoice_availability=(payload.invoice_availability or "").strip(),
        supporting_doc_availability=(payload.supporting_doc_availability or "").strip(),
        officer_observations=(payload.officer_observations or "").strip(),
        recommended_action=(payload.recommended_action or "").strip(),
        created_at=now,
    )
    db.add(ins)
    db.flush()

    # Centralize remarks across all 4 modules
    combined_remark = " | ".join(
        p for p in [payload.remarks.strip(), (payload.officer_observations or "").strip()] if p
    )
    if combined_remark:
        db.add(
            OfficerRemark(
                vehicle_id=v.id,
                registration_number=v.registration_number,
                verification_session_id=v.verification_session_id,
                inspection_id=ins_id,
                source_module="VEHICLE_INSPECTION",
                remark_text=combined_remark,
                officer_name=officer_name,
                officer_username=current_user.username,
                created_at=now,
            )
        )

    # Automatic decision-support flag detection & routing to Temporary Seizure & Goods (NEVER auto-seizes!)
    from .workflow_router import create_linked_review_case, detect_flag_indicators, get_high_value_threshold
    created_flags = []
    linked_seizure_id = None
    threshold = get_high_value_threshold(db)
    est_val = float(payload.estimated_goods_value or 0.0)
    inv_avail = (payload.invoice_availability or "").upper()
    rec_act = (payload.recommended_action or "").upper()
    indicators = detect_flag_indicators(
        f"{combined_remark} {payload.goods_description or ''} {payload.approx_quantity or ''}",
        estimated_value=est_val,
        threshold_inr=threshold,
    )
    # Decide primary flag category if any review trigger occurred
    flag_cat = None
    flag_reason = ""
    if rec_act in ("TEMPORARY_SEIZURE", "SUPERVISOR_REVIEW", "FURTHER_GOODS_INSPECTION", "ADDITIONAL_DOCUMENT_VERIFICATION"):
        if rec_act == "ADDITIONAL_DOCUMENT_VERIFICATION":
            flag_cat = "MISSING_DOCUMENT"
            flag_reason = combined_remark or "Additional document verification requested during inspection."
        else:
            flag_cat = indicators[0]["category"] if indicators else "GOODS_HIGH_VALUE"
            flag_reason = combined_remark or payload.goods_description or f"Officer recommended {rec_act.replace('_', ' ').title()}."
    elif payload.document_status == "MISSING":
        flag_cat = "MISSING_DOCUMENT"
        flag_reason = combined_remark or "Required document(s) reported missing during vehicle inspection."
    elif inv_avail in ("MISSING", "INCONSISTENT", "UNAVAILABLE"):
        flag_cat = "INVOICE_MISSING"
        flag_reason = combined_remark or "Supporting invoice unavailable for carried goods."
    elif est_val >= threshold:
        flag_cat = "GOODS_HIGH_VALUE"
        flag_reason = f"High-value goods noted (INR {est_val:,.0f}). {combined_remark}".strip()
    elif indicators:
        flag_cat = indicators[0]["category"]
        flag_reason = f"{indicators[0]['label']}: {combined_remark}".strip()

    if flag_cat:
        req_action = (
            "TEMPORARY_SEIZURE"
            if rec_act == "TEMPORARY_SEIZURE"
            else "SUPERVISOR_REVIEW"
            if rec_act == "SUPERVISOR_REVIEW"
            else "FURTHER_INSPECTION"
        )
        inv_map = "MISSING" if inv_avail in ("MISSING", "UNAVAILABLE") else "INCONSISTENT" if inv_avail == "INCONSISTENT" else "PRESENT_CONSISTENT"
        fl, sc = create_linked_review_case(
            db=db,
            current_user=current_user,
            vehicle=v,
            registration_number=v.registration_number,
            source_module="VEHICLE_INSPECTION",
            flag_category=flag_cat,
            reason=flag_reason,
            officer_remarks=combined_remark,
            verification_session_id=v.verification_session_id,
            inspection_id=ins_id,
            check_post_id=cp_id,
            goods_category=(payload.goods_carried or "Commercial goods").strip(),
            goods_description=(payload.goods_description or flag_reason).strip(),
            approx_quantity=(payload.approx_quantity or "").strip(),
            estimated_value=est_val,
            invoice_status=inv_map,
            requested_action=req_action,
        )
        created_flags.append({"id": fl.id, "category": fl.flag_category, "status": fl.review_status, "seizure_case_id": sc.id})
        linked_seizure_id = sc.id

    v.inspection_id_latest = ins_id
    v.officer_remarks = payload.remarks.strip() or v.officer_remarks
    v.last_updated = now
    if cp:
        cp.last_activity = now

    db.add(
        InspectionHistory(
            inspection_id=ins_id,
            vehicle_id=v.id,
            event_type="INSPECTION_CREATED",
            title=f"Inspection {ins_id} Recorded",
            description=f"Document status: {payload.document_status}. Remarks: {payload.remarks.strip() or 'Routine inspection.'}",
            actor=officer_name,
            risk_status=payload.risk_status,
            created_at=now,
        )
    )
    db.add(
        VehicleHistory(
            vehicle_id=v.id,
            inspection_id=ins_id,
            check_post_id=cp_id,
            evidence_id=payload.evidence_id,
            event_type="INSPECTION_CREATED",
            title=f"Inspection Created — {ins_id}",
            description=f"Inspected at {cp_id} by {officer_name}. Docs: {payload.document_status}. {payload.remarks.strip()}",
            officer_name=officer_name,
            risk_status=payload.risk_status,
            latitude=lat,
            longitude=lon,
            created_at=now,
        )
    )

    new_alerts = []
    if payload.risk_status in ("SUSPICIOUS", "UNDER_REVIEW"):
        reason = (payload.flag_reason or payload.remarks or "Flagged during check-post inspection.").strip()
        v.risk_status = payload.risk_status
        v.flag_reason = reason
        review_label = (
            "SUSPICIOUS — AWAITING VERIFICATION"
            if payload.risk_status == "SUSPICIOUS"
            else "UNDER_REVIEW"
        )
        db.add(
            RiskFlag(
                vehicle_id=v.id,
                check_post_id=cp_id,
                rule_code=payload.flag_rule_code or "OFFICER_REPORTED_SUSPICIOUS",
                status=payload.risk_status,
                reason=reason,
                officer_remarks=payload.remarks.strip(),
                inspection_id=ins_id,
                evidence_id=payload.evidence_id,
                review_status=review_label,
                flagged_by=f"{officer_name} ({current_user.username})",
                is_active=True,
                created_at=now,
            )
        )
        db.add(
            SuspiciousFlag(
                vehicle_id=v.id,
                inspection_id=ins_id,
                check_post_id=cp_id,
                evidence_id=payload.evidence_id,
                rule_code=payload.flag_rule_code or "OFFICER_REPORTED_SUSPICIOUS",
                reason=reason,
                officer_name=officer_name,
                officer_username=current_user.username,
                review_status=review_label,
                remarks=payload.remarks.strip(),
                status_history_json=json.dumps(
                    [
                        {
                            "status": review_label,
                            "actor": officer_name,
                            "note": reason,
                            "at": now.isoformat(),
                        }
                    ]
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
            title=f"{'SUSPICIOUS — AWAITING VERIFICATION' if payload.risk_status == 'SUSPICIOUS' else 'UNDER REVIEW'} — {v.id}",
            reason=f"Inspection {ins_id} ({v.registration_number}): {reason}",
            vehicle_id=v.id,
            check_post_id=cp_id,
            status="ACTIVE",
            created_at=now,
        )
        db.add(alert)
        db.flush()
        new_alerts.append(serialize_alert(alert))

    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="INSPECTION_CREATED",
            entity_type="INSPECTION",
            entity_id=ins_id,
            details=f"Vehicle {v.id} ({v.registration_number}) inspected at {cp_id}. Risk: {payload.risk_status}.",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(ins)

    await request.app.state.simulator.broadcast_snapshot(
        event_type="inspection_created",
        extra={"inspection_id": ins_id, "new_alerts": new_alerts, "linked_seizure_case_id": linked_seizure_id},
    )
    ins_out = serialize_inspection(ins)
    ins_out.update(
        {
            "physical_condition": ins.physical_condition or "",
            "goods_carried": ins.goods_carried or "",
            "goods_description": ins.goods_description or "",
            "approx_quantity": ins.approx_quantity or "",
            "estimated_goods_value": float(ins.estimated_goods_value or 0.0),
            "invoice_availability": ins.invoice_availability or "",
            "supporting_doc_availability": ins.supporting_doc_availability or "",
            "officer_observations": ins.officer_observations or "",
            "recommended_action": ins.recommended_action or "",
            "photos": json.loads(ins.photos_json or "[]"),
        }
    )
    return {
        "inspection": ins_out,
        "created_flags": created_flags,
        "linked_seizure_case_id": linked_seizure_id,
    }


@router.get("/{inspection_id}")
def get_inspection_detail(
    inspection_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ins = db.query(Inspection).filter(Inspection.id == inspection_id.upper()).first()
    if not ins:
        raise HTTPException(status_code=404, detail=f"Inspection {inspection_id} not found.")
    evidence_items = (
        db.query(Evidence)
        .filter(Evidence.inspection_id == ins.id, Evidence.is_deleted.is_(False))
        .order_by(Evidence.created_at.desc())
        .all()
    )
    flags = (
        db.query(SuspiciousFlag)
        .filter(SuspiciousFlag.inspection_id == ins.id)
        .order_by(SuspiciousFlag.created_at.desc())
        .all()
    )
    history = (
        db.query(InspectionHistory)
        .filter(InspectionHistory.inspection_id == ins.id)
        .order_by(InspectionHistory.created_at.desc())
        .all()
    )
    return {
        "inspection": serialize_inspection(ins),
        "evidence": [serialize_evidence(e) for e in evidence_items],
        "suspicious_flags": [serialize_suspicious_flag(f) for f in flags],
        "history": [serialize_inspection_history(h) for h in history],
    }


@router.get("/{inspection_id}/history")
def get_inspection_history(
    inspection_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ins = db.query(Inspection).filter(Inspection.id == inspection_id.upper()).first()
    if not ins:
        raise HTTPException(status_code=404, detail=f"Inspection {inspection_id} not found.")
    history = (
        db.query(InspectionHistory)
        .filter(InspectionHistory.inspection_id == ins.id)
        .order_by(InspectionHistory.created_at.desc())
        .all()
    )
    evidence_items = (
        db.query(Evidence)
        .filter(Evidence.inspection_id == ins.id, Evidence.is_deleted.is_(False))
        .order_by(Evidence.created_at.desc())
        .all()
    )
    return {
        "inspection": serialize_inspection(ins),
        "history": [serialize_inspection_history(h) for h in history],
        "evidence": [serialize_evidence(e) for e in evidence_items],
    }
