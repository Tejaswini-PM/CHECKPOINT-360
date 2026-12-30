"""
Unified 4-Module Workflow API for CHECKPOINT 360:
Connects Vehicle Document Verification, Register New Vehicle, Vehicle Inspection,
and Temporary Seizure & Goods through a single central vehicle context, shared
officer remarks, structured review flags, and real database-backed KPIs.
"""
from __future__ import annotations

import json
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..config import UPLOADS_DIR
from ..database import get_db
from ..models import (
    AuditLog,
    DocumentExtraction,
    DocumentVerification,
    Inspection,
    Notification,
    OfficerRemark,
    ScannedDocument,
    SeizureCase,
    SeizureHistory,
    SystemConfig,
    User,
    Vehicle,
    VehicleHistory,
    VehicleRegistrationDraft,
    WorkflowFlag,
)
from ..serializers import iso_utc, serialize_inspection, serialize_vehicle
from .documents_router import _compute_unified_statuses, _extract_registration_bundle, _serialize_doc
from .seizures_router import _next_ntf_id, _next_seizure_id, _serialize_seizure, evaluate_goods_risk

router = APIRouter(prefix="/api/workflow", tags=["Unified 4-Module Workflow"])

ALLOWED_PHOTO_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


def _norm_reg(val: Optional[str]) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(val or "").upper())


def next_flag_id(db: Session) -> str:
    year = datetime.now(timezone.utc).year
    prefix = f"FLG-{year}-"
    rows = db.query(WorkflowFlag.id).filter(WorkflowFlag.id.like(f"{prefix}%")).all()
    mx = 0
    for (rid,) in rows:
        try:
            n = int(rid.split("-")[-1])
            if n > mx:
                mx = n
        except Exception:
            pass
    return f"{prefix}{mx + 1:04d}"


def get_high_value_threshold(db: Session) -> float:
    cfg = db.query(SystemConfig).filter(SystemConfig.key == "risk_thresholds").first()
    if cfg:
        try:
            return float(json.loads(cfg.value_json).get("high_value_inr", 50000.0))
        except Exception:
            pass
    return 50000.0


def detect_flag_indicators(text: str, estimated_value: float = 0.0, threshold_inr: float = 50000.0) -> List[dict]:
    """
    Advisory indicator detector over officer remarks & goods details.
    NEVER auto-seizes or declares guilt — surfaces structured review flags for confirmation.
    """
    t = (text or "").lower()
    detected: List[dict] = []

    if any(k in t for k in ("invoice not available", "no invoice", "invoice missing", "missing invoice", "invoice unavailable", "without bill", "no bill", "no receipt")):
        detected.append({"category": "INVOICE_MISSING", "label": "Supporting invoice unavailable"})
    if any(k in t for k in ("rc not available", "rc missing", "no rc", "insurance missing", "insurance document missing", "fitness unavailable", "fitness missing", "permit not produced", "permit missing", "documents incomplete", "missing document", "document missing", "not produced")):
        detected.append({"category": "MISSING_DOCUMENT", "label": "Missing / unavailable document observed"})
    if any(k in t for k in ("expired", "validity lapsed", "out of date")):
        detected.append({"category": "EXPIRED_DOCUMENT", "label": "Expired document observed"})
    if any(k in t for k in ("excess quantity", "large quantity", "huge quantity", "bulk", "overloaded", "excess goods")):
        detected.append({"category": "GOODS_EXCESS_QTY", "label": "Large / excess quantity of goods noted"})
    if estimated_value >= threshold_inr or any(k in t for k in ("high value", "high-value", "expensive", "precious", "cash", "jewellery", "bulk goods")):
        detected.append({"category": "GOODS_HIGH_VALUE", "label": "High-value goods indicator"})
    if any(k in t for k in ("discrepancy", "mismatch", "inconsistent", "does not match", "different from declared")):
        detected.append({"category": "GOODS_DISCREPANCY", "label": "Declaration / goods discrepancy noted"})
    if any(k in t for k in ("suspicious", "evading", "concealed", "hidden", "restricted", "liquor")):
        detected.append({"category": "SUSPICIOUS_TRANSPORT", "label": "Officer-reported suspicious transport concern"})
    return detected


def serialize_remark(r: OfficerRemark) -> dict:
    return {
        "id": r.id,
        "vehicle_id": r.vehicle_id,
        "registration_number": r.registration_number,
        "verification_session_id": r.verification_session_id,
        "inspection_id": r.inspection_id,
        "seizure_case_id": r.seizure_case_id,
        "source_module": r.source_module,
        "remark_text": r.remark_text,
        "officer_name": r.officer_name,
        "officer_username": r.officer_username,
        "created_at": iso_utc(r.created_at),
    }


def serialize_flag(f: WorkflowFlag) -> dict:
    return {
        "id": f.id,
        "vehicle_id": f.vehicle_id,
        "registration_number": f.registration_number,
        "verification_session_id": f.verification_session_id,
        "inspection_id": f.inspection_id,
        "seizure_case_id": f.seizure_case_id,
        "document_id": f.document_id,
        "evidence_id": f.evidence_id,
        "source_module": f.source_module,
        "flag_category": f.flag_category,
        "reason": f.reason,
        "officer_remarks": f.officer_remarks,
        "review_status": f.review_status,
        "created_by": f.created_by,
        "created_by_username": f.created_by_username,
        "created_at": iso_utc(f.created_at),
        "updated_at": iso_utc(f.updated_at),
    }


def create_linked_review_case(
    db: Session,
    current_user: User,
    vehicle: Optional[Vehicle],
    registration_number: str,
    source_module: str,
    flag_category: str,
    reason: str,
    officer_remarks: str,
    verification_session_id: Optional[str] = None,
    inspection_id: Optional[str] = None,
    document_id: Optional[str] = None,
    check_post_id: Optional[str] = None,
    goods_category: str = "Document / Inspection Review",
    goods_description: str = "",
    approx_quantity: str = "",
    estimated_value: float = 0.0,
    invoice_status: str = "PRESENT_CONSISTENT",
    requested_action: str = "FURTHER_INSPECTION",
    legal_authority: str = "",
    review_status: Optional[str] = None,
) -> tuple[WorkflowFlag, SeizureCase]:
    """
    Create a structured WorkflowFlag AND a linked advisory review entry in Temporary Seizure & Goods.
    IMPORTANT: NEVER auto-seizes the vehicle or goods! High value or missing docs alone only route for review.
    """
    now = datetime.now(timezone.utc)
    reg_up = (registration_number or (vehicle.registration_number if vehicle else "")).strip().upper()
    vid = vehicle.id if vehicle else None
    cp_id = (check_post_id or (vehicle.nearest_check_post_id if vehicle else None) or "CP-01").upper()

    if not review_status:
        if requested_action in ("SUPERVISOR_REVIEW", "TEMPORARY_SEIZURE"):
            review_status = "SUPERVISOR REVIEW"
        elif flag_category in ("MISSING_DOCUMENT", "EXPIRED_DOCUMENT"):
            review_status = "DOCUMENT VERIFICATION PENDING"
        elif flag_category in ("GOODS_HIGH_VALUE", "GOODS_EXCESS_QTY", "INVOICE_MISSING", "GOODS_DISCREPANCY"):
            review_status = "GOODS INSPECTION PENDING"
        else:
            review_status = "FLAGGED FOR REVIEW"

    flg_id = next_flag_id(db)
    szr_id = _next_seizure_id(db)
    threshold = get_high_value_threshold(db)

    risk_level, indicators = evaluate_goods_risk(
        estimated_value=estimated_value,
        invoice_status=invoice_status,
        description_consistent=flag_category != "GOODS_DISCREPANCY",
        suspicious_declaration=flag_category == "SUSPICIOUS_TRANSPORT",
        other_concern_notes=reason,
        threshold_inr=threshold,
    )
    if flag_category == "MISSING_DOCUMENT" and risk_level == "LOW":
        risk_level = "MEDIUM"
        indicators = [f"Missing / unavailable document review flag: {reason}"]

    case = SeizureCase(
        id=szr_id,
        vehicle_id=vid,
        registration_number=reg_up or "UNKNOWN",
        driver_name=(vehicle.driver_name if vehicle else "") or "",
        inspection_id=inspection_id,
        check_post_id=cp_id,
        goods_category=goods_category,
        goods_description=goods_description.strip() or reason.strip(),
        approx_quantity=approx_quantity.strip(),
        estimated_value=estimated_value,
        currency="INR",
        declared_purpose=(vehicle.travel_purpose if vehicle else "") or "",
        invoice_status=invoice_status,
        invoice_ref="",
        description_consistent=flag_category != "GOODS_DISCREPANCY",
        suspicious_declaration=flag_category == "SUSPICIOUS_TRANSPORT",
        other_concern_notes=officer_remarks.strip() or reason.strip(),
        inventory_json="[]",
        risk_level=risk_level,
        risk_indicators_json=json.dumps(indicators),
        requested_action=requested_action,
        legal_authority=legal_authority.strip(),
        seizure_reason=reason.strip() if requested_action == "TEMPORARY_SEIZURE" else "",
        custody_details="",
        status=review_status,
        responsible_officer=current_user.full_name,
        responsible_officer_username=current_user.username,
        memo_ref=None,
        officer_remarks=officer_remarks.strip() or reason.strip(),
        inspection_datetime=now.strftime("%Y-%m-%d %H:%M"),
        source_module=source_module,
        source_flag_id=flg_id,
        verification_session_id=verification_session_id,
        created_at=now,
        updated_at=now,
    )
    db.add(case)
    db.flush()

    db.add(
        SeizureHistory(
            seizure_id=szr_id,
            actor=current_user.full_name,
            actor_username=current_user.username,
            action_type="AUTO_FLAG_ROUTED",
            from_status="",
            to_status=review_status,
            reason=f"Source: {source_module} ({flag_category}). {reason}",
            created_at=now,
        )
    )

    flag = WorkflowFlag(
        id=flg_id,
        vehicle_id=vid,
        registration_number=reg_up or "UNKNOWN",
        verification_session_id=verification_session_id,
        inspection_id=inspection_id,
        seizure_case_id=szr_id,
        document_id=document_id,
        source_module=source_module,
        flag_category=flag_category,
        reason=reason.strip(),
        officer_remarks=officer_remarks.strip() or reason.strip(),
        review_status=review_status,
        created_by=current_user.full_name,
        created_by_username=current_user.username,
        created_at=now,
        updated_at=now,
    )
    db.add(flag)
    db.flush()

    if vid:
        db.add(
            VehicleHistory(
                vehicle_id=vid,
                inspection_id=inspection_id,
                check_post_id=cp_id,
                event_type="WORKFLOW_FLAG_CREATED",
                title=f"Review Flag {flg_id} → {szr_id}",
                description=f"[{source_module}] {flag_category}: {reason.strip()} (Status: {review_status})",
                officer_name=current_user.full_name,
                risk_status="UNDER_REVIEW",
                created_at=now,
            )
        )

    # Dual push notification (relevant Check Post Officer + SP Ananya Deshmukh, IPS)
    from ..push_service import dispatch_dual_notification
    if flag_category in ("MISSING_DOCUMENT", "EXPIRED_DOCUMENT"):
        ntf_title = "CHECKPOINT 360 — Document Verification Alert"
        ntf_body = f"A vehicle at {cp_id} has missing or unverified documents ({reg_up or vid}). {reason.strip()[:140]}"
        ntf_prio = "HIGH"
    elif requested_action == "TEMPORARY_SEIZURE":
        ntf_title = "CHECKPOINT 360 — Temporary Seizure Alert"
        ntf_body = f"A vehicle ({reg_up or vid}) at {cp_id} requires supervisor review for temporary seizure. {reason.strip()[:140]}"
        ntf_prio = "CRITICAL"
    else:
        ntf_title = f"CHECKPOINT 360 — {review_status.title()}"
        ntf_body = f"[{source_module}] {reg_up or vid} at {cp_id}: {reason.strip()[:160]}"
        ntf_prio = "HIGH"
    dispatch_dual_notification(
        db=db,
        event_id=f"{flg_id}-{szr_id}",
        check_post_id=cp_id,
        title=ntf_title,
        body=ntf_body,
        notification_type="WORKFLOW_REVIEW_FLAG",
        priority=ntf_prio,
        severity="WARNING" if flag_category == "MISSING_DOCUMENT" else "CRITICAL",
        entity_type="SEIZURE",
        entity_id=szr_id,
        url="/",
        created_by=current_user.full_name,
    )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="WORKFLOW_FLAG_CREATED",
            entity_type="FLAG",
            entity_id=flg_id,
            details=f"Source={source_module} Cat={flag_category} Vehicle={vid or reg_up} Case={szr_id} Status={review_status}",
            created_at=now,
        )
    )
    return flag, case


@router.get("/vehicle-context/{vehicle_id}")
def get_unified_vehicle_context(
    vehicle_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Single source of truth for Vehicle Document Verification, Registration, Inspection & Seizure."""
    v = db.query(Vehicle).filter(Vehicle.id == vehicle_id.strip().upper()).first()
    if not v:
        raise HTTPException(status_code=404, detail=f"Vehicle {vehicle_id} not found.")

    norm_vreg = _norm_reg(v.registration_number)
    # 1. Gather ALL linked scanned documents (by vehicle_id, verification_session_id, or draft)
    doc_ids: set[str] = set()
    for (did,) in db.query(ScannedDocument.id).filter(ScannedDocument.vehicle_id == v.id).all():
        doc_ids.add(did)

    # Also pull documents referenced by any draft linked to this vehicle or registration
    draft_q = db.query(VehicleRegistrationDraft).filter(
        (VehicleRegistrationDraft.registered_vehicle_id == v.id)
        | (VehicleRegistrationDraft.verification_session_id == (v.verification_session_id or "__none__"))
    ).all()
    for dr in draft_q:
        try:
            for d_id in json.loads(dr.document_ids_json or "[]"):
                doc_ids.add(d_id)
        except Exception:
            pass

    # Fallback match by normalized registration number for pending docs not yet stamped with vehicle_id
    if not doc_ids:
        for sd in db.query(ScannedDocument).filter(ScannedDocument.vehicle_id.is_(None)).order_by(ScannedDocument.created_at.desc()).limit(120).all():
            ext = db.query(DocumentExtraction).filter(DocumentExtraction.document_id == sd.id).first()
            ser = _serialize_doc(sd, ext)
            if _norm_reg(ser["effective_fields"].get("registration_number")) == norm_vreg:
                doc_ids.add(sd.id)

    docs = (
        db.query(ScannedDocument).filter(ScannedDocument.id.in_(list(doc_ids))).order_by(ScannedDocument.created_at.asc()).all()
        if doc_ids
        else []
    )
    exts = (
        {e.document_id: e for e in db.query(DocumentExtraction).filter(DocumentExtraction.document_id.in_(list(doc_ids))).all()}
        if doc_ids
        else {}
    )
    serialized_docs = [_serialize_doc(d, exts.get(d.id)) for d in docs]
    docs_by_type = {}
    for sd in serialized_docs:
        docs_by_type[sd["doc_type"]] = sd

    # Compute fresh statuses (DL -> NOT APPLICABLE, missing -> MISSING, RC reference check)
    from ..doc_parser import compare_inspection_documents
    reg_rows = db.query(Vehicle.id, Vehicle.registration_number).all()
    comparison = compare_inspection_documents(docs_by_type, reg_rows)
    doc_statuses = _compute_unified_statuses(docs_by_type, comparison)
    bundle = _extract_registration_bundle(docs_by_type)

    # 2. Gather inspections
    ins_rows = db.query(Inspection).filter(Inspection.vehicle_id == v.id).order_by(Inspection.created_at.desc()).all()
    serialized_ins = []
    for ins in ins_rows:
        data = serialize_inspection(ins)
        data.update(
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
        serialized_ins.append(data)

    # 3. Gather centralized remarks (by vehicle_id, registration_number, or verification_session_id)
    remarks_q = db.query(OfficerRemark).filter(
        (OfficerRemark.vehicle_id == v.id)
        | (OfficerRemark.registration_number == v.registration_number)
        | (OfficerRemark.verification_session_id == (v.verification_session_id or "__none__"))
    ).order_by(OfficerRemark.created_at.desc()).all()

    # 4. Gather workflow flags & linked seizure cases
    flags_q = db.query(WorkflowFlag).filter(
        (WorkflowFlag.vehicle_id == v.id)
        | (WorkflowFlag.registration_number == v.registration_number)
    ).order_by(WorkflowFlag.created_at.desc()).all()

    szr_q = db.query(SeizureCase).filter(
        (SeizureCase.vehicle_id == v.id)
        | (SeizureCase.registration_number == v.registration_number)
    ).order_by(SeizureCase.created_at.desc()).all()
    serialized_szr = []
    for sc in szr_q:
        hist = db.query(SeizureHistory).filter(SeizureHistory.seizure_id == sc.id).order_by(SeizureHistory.created_at.desc()).all()
        serialized_szr.append(_serialize_seizure(sc, hist))

    ver_row = None
    if v.verification_session_id:
        ver_row = db.query(DocumentVerification).filter(DocumentVerification.session_id == v.verification_session_id).first()

    # Real database counts for linked-case indicator badges
    missing_count = sum(1 for dt, st in doc_statuses.items() if st == "MISSING")
    docs_uploaded = len(docs_by_type)
    goods_flags = sum(1 for f in flags_q if f.flag_category in ("GOODS_HIGH_VALUE", "GOODS_EXCESS_QTY", "INVOICE_MISSING", "GOODS_DISCREPANCY", "SUSPICIOUS_TRANSPORT"))
    sup_pending = sum(1 for sc in szr_q if sc.status == "SUPERVISOR REVIEW")

    return {
        "vehicle": serialize_vehicle(v),
        "extracted_bundle": bundle,
        "documents": list(docs_by_type.values()),
        "doc_statuses": doc_statuses,
        "verification_session": {
            "session_id": ver_row.session_id,
            "overall_status": ver_row.overall_status,
            "can_proceed_registration": bool(ver_row.can_proceed_registration),
            "override_reason": ver_row.override_reason or "",
        } if ver_row else None,
        "inspections": serialized_ins,
        "remarks": [serialize_remark(r) for r in remarks_q],
        "flags": [serialize_flag(f) for f in flags_q],
        "seizure_cases": serialized_szr,
        "counts": {
            "documents_uploaded": docs_uploaded,
            "documents_missing": missing_count,
            "officer_remarks": len(remarks_q),
            "goods_flags": goods_flags,
            "total_flags": len(flags_q),
            "supervisor_review_pending": sup_pending,
            "inspections_count": len(ins_rows),
            "seizure_cases_count": len(szr_q),
        },
    }


class CreateRemarkPayload(BaseModel):
    vehicle_id: Optional[str] = None
    registration_number: str = ""
    verification_session_id: Optional[str] = None
    inspection_id: Optional[str] = None
    seizure_case_id: Optional[str] = None
    source_module: str = Field(default="VEHICLE_INSPECTION")
    remark_text: str = Field(..., min_length=2, max_length=1000)


@router.post("/remarks", status_code=201)
def create_central_remark(
    payload: CreateRemarkPayload,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    vid = payload.vehicle_id.strip().upper() if payload.vehicle_id else None
    reg = payload.registration_number.strip().upper()
    if vid and not reg:
        v = db.query(Vehicle).filter(Vehicle.id == vid).first()
        if v:
            reg = v.registration_number
    rem = OfficerRemark(
        vehicle_id=vid,
        registration_number=reg,
        verification_session_id=payload.verification_session_id,
        inspection_id=payload.inspection_id,
        seizure_case_id=payload.seizure_case_id,
        source_module=payload.source_module,
        remark_text=payload.remark_text.strip(),
        officer_name=current_user.full_name,
        officer_username=current_user.username,
        created_at=now,
    )
    db.add(rem)
    db.commit()
    db.refresh(rem)
    suggestions = detect_flag_indicators(rem.remark_text, 0.0, get_high_value_threshold(db))
    return {"remark": serialize_remark(rem), "suggested_flags": suggestions}


class CreateManualFlagPayload(BaseModel):
    vehicle_id: Optional[str] = None
    registration_number: str = ""
    verification_session_id: Optional[str] = None
    inspection_id: Optional[str] = None
    document_id: Optional[str] = None
    check_post_id: Optional[str] = None
    source_module: str = "VEHICLE_INSPECTION"
    flag_category: str = "MANUAL_FLAG"
    reason: str = Field(..., min_length=3, max_length=600)
    officer_remarks: str = ""
    goods_category: str = "Document / Inspection Review"
    goods_description: str = ""
    approx_quantity: str = ""
    estimated_value: float = 0.0
    invoice_status: str = "PRESENT_CONSISTENT"
    requested_action: str = "FURTHER_INSPECTION"
    legal_authority: str = ""


@router.post("/flags", status_code=201)
async def create_manual_workflow_flag(
    payload: CreateManualFlagPayload,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    v = db.query(Vehicle).filter(Vehicle.id == payload.vehicle_id.strip().upper()).first() if payload.vehicle_id else None
    flag, case = create_linked_review_case(
        db=db,
        current_user=current_user,
        vehicle=v,
        registration_number=payload.registration_number or (v.registration_number if v else ""),
        source_module=payload.source_module,
        flag_category=payload.flag_category,
        reason=payload.reason,
        officer_remarks=payload.officer_remarks or payload.reason,
        verification_session_id=payload.verification_session_id,
        inspection_id=payload.inspection_id,
        document_id=payload.document_id,
        check_post_id=payload.check_post_id,
        goods_category=payload.goods_category,
        goods_description=payload.goods_description,
        approx_quantity=payload.approx_quantity,
        estimated_value=payload.estimated_value,
        invoice_status=payload.invoice_status,
        requested_action=payload.requested_action,
        legal_authority=payload.legal_authority,
    )
    db.commit()
    await request.app.state.simulator.broadcast_snapshot("workflow_flag_created", {"flag_id": flag.id, "seizure_id": case.id})
    return {"flag": serialize_flag(flag), "seizure_case": _serialize_seizure(case)}


@router.get("/flags")
def list_workflow_flags(
    vehicle_id: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(WorkflowFlag).order_by(WorkflowFlag.created_at.desc())
    if vehicle_id and vehicle_id.upper() != "ALL":
        q = q.filter(WorkflowFlag.vehicle_id == vehicle_id.upper())
    if status and status.upper() != "ALL":
        q = q.filter(WorkflowFlag.review_status == status.upper())
    items = q.limit(150).all()
    return {"flags": [serialize_flag(f) for f in items], "count": len(items)}


@router.post("/inspections/{inspection_id}/photo")
async def upload_inspection_photo(
    inspection_id: str,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ins = db.query(Inspection).filter(Inspection.id == inspection_id.upper()).first()
    if not ins:
        raise HTTPException(status_code=404, detail=f"Inspection {inspection_id} not found.")
    orig = Path(file.filename or "inspection.jpg").name
    ext = Path(orig).suffix.lower()
    if ext not in ALLOWED_PHOTO_EXTS:
        raise HTTPException(status_code=400, detail="Allowed photo types: JPG, JPEG, PNG, WEBP.")
    content = await file.read()
    if not content or len(content) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Photo must be non-empty and under 10 MB.")
    stored = f"{ins.id}_photo_{uuid.uuid4().hex[:8]}{ext}"
    (UPLOADS_DIR / stored).write_bytes(content)
    arr = json.loads(ins.photos_json or "[]")
    entry = {
        "url": f"/uploads/{stored}",
        "name": orig,
        "uploaded_by": current_user.full_name,
        "uploaded_at": datetime.now(timezone.utc).isoformat(),
    }
    arr.append(entry)
    ins.photos_json = json.dumps(arr)
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="INSPECTION_PHOTO_UPLOADED",
            entity_type="INSPECTION",
            entity_id=ins.id,
            details=f"Attached photo {orig} to inspection {ins.id}.",
        )
    )
    db.commit()
    return {"photo": entry, "photos": arr}


@router.get("/dashboard-metrics")
def get_unified_dashboard_metrics(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Real SQLite-backed KPI counts across all 4 integrated modules for Officer & Senior dashboards."""
    pending_doc_verifications = (
        db.query(DocumentVerification)
        .filter(DocumentVerification.overall_status.in_(["PENDING", "INCONSISTENT"]))
        .count()
    )
    vehicles_awaiting_reg = (
        db.query(VehicleRegistrationDraft)
        .filter(VehicleRegistrationDraft.status == "PENDING")
        .count()
    )
    pending_inspections = (
        db.query(Inspection)
        .filter(Inspection.risk_status.in_(["UNDER_REVIEW", "SUSPICIOUS"]))
        .count()
    )
    goods_flags = (
        db.query(WorkflowFlag)
        .filter(WorkflowFlag.flag_category.in_(["GOODS_HIGH_VALUE", "GOODS_EXCESS_QTY", "INVOICE_MISSING", "GOODS_DISCREPANCY", "SUSPICIOUS_TRANSPORT"]))
        .count()
    )
    missing_doc_cases = (
        db.query(WorkflowFlag)
        .filter(WorkflowFlag.flag_category.in_(["MISSING_DOCUMENT", "EXPIRED_DOCUMENT"]))
        .count()
    )
    sup_reviews = (
        db.query(SeizureCase)
        .filter(SeizureCase.status == "SUPERVISOR REVIEW")
        .count()
    )
    temp_seized = (
        db.query(SeizureCase)
        .filter(SeizureCase.status == "TEMPORARILY SEIZED")
        .count()
    )
    released_closed = (
        db.query(SeizureCase)
        .filter(SeizureCase.status.in_(["RELEASED", "CASE CLOSED", "HANDED OVER TO AUTHORITY"]))
        .count()
    )
    high_value_cases = (
        db.query(SeizureCase)
        .filter(SeizureCase.estimated_value >= get_high_value_threshold(db))
        .count()
    )
    total_seizure_cases = db.query(SeizureCase).count()

    return {
        "officer": {
            "pending_doc_verifications": pending_doc_verifications,
            "vehicles_awaiting_registration": vehicles_awaiting_reg,
            "pending_inspections": pending_inspections,
            "goods_inspection_flags": goods_flags,
            "temporary_seizure_cases": total_seizure_cases,
        },
        "senior": {
            "pending_supervisor_reviews": sup_reviews,
            "missing_document_cases": missing_doc_cases,
            "high_value_goods_cases": high_value_cases,
            "temporary_seizure_approvals": temp_seized,
            "released_and_closed_cases": released_closed,
        },
    }
