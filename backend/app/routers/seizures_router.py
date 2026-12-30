"""
Temporary Seizure & Goods Inspection Workflow API.
Decision-support & record-management only: NEVER auto-declares goods illegal
or auto-authorizes seizure without applicable legal authority and supervisor approval.
"""
from __future__ import annotations

import io
import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session

from ..auth import get_current_user, require_admin
from ..config import UPLOADS_DIR
from ..database import get_db
from ..models import (
    AuditLog,
    Notification,
    OfficerRemark,
    SeizureCase,
    SeizureHistory,
    SystemConfig,
    User,
    Vehicle,
    VehicleHistory,
    WorkflowFlag,
)
from ..serializers import iso_utc

router = APIRouter(prefix="/api/seizures", tags=["Temporary Seizure & Goods Inspection"])

VALID_STATUSES = [
    "FLAGGED FOR REVIEW",
    "DOCUMENT VERIFICATION PENDING",
    "GOODS INSPECTION PENDING",
    "INSPECTION INITIATED",
    "DOCUMENTS UNDER REVIEW",
    "SUPERVISOR REVIEW",
    "TEMPORARILY SEIZED",
    "RELEASED",
    "HANDED OVER TO AUTHORITY",
    "CASE CLOSED",
]

ALLOWED_MEDIA_EXT = {".jpg", ".jpeg", ".png", ".webp", ".pdf"}


def _next_seizure_id(db: Session) -> str:
    year = datetime.now(timezone.utc).year
    prefix = f"SZR-{year}-"
    rows = db.query(SeizureCase.id).filter(SeizureCase.id.like(f"{prefix}%")).all()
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


def _get_high_value_threshold(db: Session) -> float:
    cfg = db.query(SystemConfig).filter(SystemConfig.key == "risk_thresholds").first()
    if cfg:
        try:
            return float(json.loads(cfg.value_json).get("high_value_inr", 50000.0))
        except Exception:
            pass
    return 50000.0


def evaluate_goods_risk(
    estimated_value: float,
    invoice_status: str,
    description_consistent: bool,
    suspicious_declaration: bool,
    other_concern_notes: str,
    threshold_inr: float,
) -> tuple[str, List[str]]:
    """Explainable decision-support risk assessment. High value alone never auto-seizes."""
    indicators: List[str] = []
    score = 0

    if estimated_value >= threshold_inr:
        indicators.append(f"High-value goods declared (INR {estimated_value:,.0f} >= advisory threshold INR {threshold_inr:,.0f}).")
        score += 1
    if invoice_status == "MISSING":
        indicators.append("Supporting invoice / transport document reported missing.")
        score += 2
    elif invoice_status == "INCONSISTENT":
        indicators.append("Supporting invoice / transport document appears inconsistent.")
        score += 2
    elif invoice_status == "PARTIAL":
        indicators.append("Only partial supporting documentation provided.")
        score += 1
    if not description_consistent:
        indicators.append("Observed goods description differs from declared transport documents.")
        score += 2
    if suspicious_declaration:
        indicators.append("Officer documented a concern regarding the transport declaration.")
        score += 2
    if other_concern_notes and other_concern_notes.strip():
        indicators.append(f"Additional officer-documented concern: {other_concern_notes.strip()[:120]}")
        score += 1

    if score >= 3:
        return "HIGH", indicators
    if score >= 1:
        return "MEDIUM", indicators
    return "LOW", ["No significant discrepancy recorded."]


def _serialize_seizure(s: SeizureCase, history: Optional[List[SeizureHistory]] = None) -> dict:
    def _jload(txt, fallback):
        try:
            return json.loads(txt or "")
        except Exception:
            return fallback

    data = {
        "id": s.id,
        "vehicle_id": s.vehicle_id,
        "registration_number": s.registration_number,
        "driver_name": s.driver_name,
        "inspection_id": s.inspection_id,
        "check_post_id": s.check_post_id,
        "goods_category": s.goods_category,
        "goods_description": s.goods_description,
        "approx_quantity": s.approx_quantity,
        "estimated_value": s.estimated_value,
        "currency": s.currency,
        "declared_purpose": s.declared_purpose,
        "invoice_status": s.invoice_status,
        "invoice_ref": s.invoice_ref,
        "description_consistent": s.description_consistent,
        "suspicious_declaration": s.suspicious_declaration,
        "other_concern_notes": s.other_concern_notes,
        "photos": _jload(s.photos_json, []),
        "supporting_docs": _jload(s.supporting_docs_json, []),
        "inventory": _jload(s.inventory_json, []),
        "risk_level": s.risk_level,
        "risk_indicators": _jload(s.risk_indicators_json, []),
        "requested_action": s.requested_action,
        "legal_authority": s.legal_authority,
        "seizure_reason": s.seizure_reason,
        "custody_details": s.custody_details,
        "status": s.status,
        "responsible_officer": s.responsible_officer,
        "responsible_officer_username": s.responsible_officer_username,
        "approved_by": s.approved_by,
        "approved_at": iso_utc(s.approved_at),
        "memo_ref": s.memo_ref,
        "officer_remarks": s.officer_remarks,
        "inspection_datetime": s.inspection_datetime,
        "source_module": getattr(s, "source_module", None) or "TEMPORARY_SEIZURE",
        "source_flag_id": getattr(s, "source_flag_id", None),
        "verification_session_id": getattr(s, "verification_session_id", None),
        "created_at": iso_utc(s.created_at),
        "updated_at": iso_utc(s.updated_at),
    }
    if history is not None:
        data["history"] = [
            {
                "id": h.id,
                "actor": h.actor,
                "actor_username": h.actor_username,
                "action_type": h.action_type,
                "from_status": h.from_status,
                "to_status": h.to_status,
                "reason": h.reason,
                "created_at": iso_utc(h.created_at),
            }
            for h in history
        ]
    return data


class CreateSeizureCaseRequest(BaseModel):
    vehicle_id: Optional[str] = None
    registration_number: str = Field(..., min_length=3, max_length=32)
    driver_name: str = Field(default="", max_length=120)
    inspection_id: Optional[str] = None
    check_post_id: Optional[str] = None
    goods_category: str = Field(..., min_length=2, max_length=80)
    goods_description: str = Field(..., min_length=3, max_length=1000)
    approx_quantity: str = Field(default="", max_length=120)
    estimated_value: float = Field(default=0.0, ge=0.0)
    currency: str = Field(default="INR", max_length=12)
    declared_purpose: str = Field(default="", max_length=500)
    invoice_status: str = Field(default="PRESENT_CONSISTENT", pattern="^(PRESENT_CONSISTENT|PARTIAL|MISSING|INCONSISTENT)$")
    invoice_ref: str = Field(default="", max_length=120)
    description_consistent: bool = True
    suspicious_declaration: bool = False
    other_concern_notes: str = Field(default="", max_length=500)
    inventory: List[dict] = Field(default_factory=list)
    requested_action: str = Field(default="FURTHER_INSPECTION", pattern="^(FURTHER_INSPECTION|SUPERVISOR_REVIEW|TEMPORARY_SEIZURE)$")
    legal_authority: str = Field(default="", max_length=200)
    seizure_reason: str = Field(default="", max_length=600)
    custody_details: str = Field(default="", max_length=400)
    officer_remarks: str = Field(default="", max_length=600)
    inspection_datetime: Optional[str] = None


@router.post("", status_code=201)
async def create_seizure_case(
    payload: CreateSeizureCaseRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    # Legal safeguard: Temporary seizure request requires documented reason AND applicable legal authority
    if payload.requested_action == "TEMPORARY_SEIZURE":
        if not payload.seizure_reason.strip() or not payload.legal_authority.strip():
            raise HTTPException(
                status_code=400,
                detail="Temporary seizure requests require both a documented reason and applicable legal authority reference.",
            )

    now = datetime.now(timezone.utc)
    szr_id = _next_seizure_id(db)
    threshold = _get_high_value_threshold(db)
    risk_level, indicators = evaluate_goods_risk(
        estimated_value=payload.estimated_value,
        invoice_status=payload.invoice_status,
        description_consistent=payload.description_consistent,
        suspicious_declaration=payload.suspicious_declaration,
        other_concern_notes=payload.other_concern_notes,
        threshold_inr=threshold,
    )

    # IMPORTANT: Officers NEVER unilaterally finalize seizure — requests route to SUPERVISOR REVIEW for authorized approval!
    if payload.requested_action in ("SUPERVISOR_REVIEW", "TEMPORARY_SEIZURE"):
        init_status = "SUPERVISOR REVIEW"
    elif payload.invoice_status in ("PARTIAL", "MISSING", "INCONSISTENT"):
        init_status = "DOCUMENTS UNDER REVIEW"
    else:
        init_status = "INSPECTION INITIATED"

    vid = payload.vehicle_id.strip().upper() if payload.vehicle_id else None
    if not vid:
        matched_v = db.query(Vehicle).filter(Vehicle.registration_number.ilike(payload.registration_number.strip())).first()
        if matched_v:
            vid = matched_v.id

    case = SeizureCase(
        id=szr_id,
        vehicle_id=vid,
        registration_number=payload.registration_number.strip().upper(),
        driver_name=payload.driver_name.strip(),
        inspection_id=payload.inspection_id.strip().upper() if payload.inspection_id else None,
        check_post_id=payload.check_post_id.strip().upper() if payload.check_post_id else None,
        goods_category=payload.goods_category.strip(),
        goods_description=payload.goods_description.strip(),
        approx_quantity=payload.approx_quantity.strip(),
        estimated_value=payload.estimated_value,
        currency=payload.currency,
        declared_purpose=payload.declared_purpose.strip(),
        invoice_status=payload.invoice_status,
        invoice_ref=payload.invoice_ref.strip(),
        description_consistent=payload.description_consistent,
        suspicious_declaration=payload.suspicious_declaration,
        other_concern_notes=payload.other_concern_notes.strip(),
        inventory_json=json.dumps(payload.inventory),
        risk_level=risk_level,
        risk_indicators_json=json.dumps(indicators),
        requested_action=payload.requested_action,
        legal_authority=payload.legal_authority.strip(),
        seizure_reason=payload.seizure_reason.strip(),
        custody_details=payload.custody_details.strip(),
        status=init_status,
        responsible_officer=current_user.full_name,
        responsible_officer_username=current_user.username,
        memo_ref=f"MEMO-{szr_id}" if payload.requested_action == "TEMPORARY_SEIZURE" else None,
        officer_remarks=payload.officer_remarks.strip(),
        inspection_datetime=payload.inspection_datetime or now.strftime("%Y-%m-%d %H:%M"),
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
            action_type="CASE_INITIATED",
            from_status="",
            to_status=init_status,
            reason=f"Action requested: {payload.requested_action}. Risk: {risk_level}. {payload.seizure_reason or payload.officer_remarks}",
            created_at=now,
        )
    )
    if vid:
        db.add(
            VehicleHistory(
                vehicle_id=vid,
                inspection_id=case.inspection_id,
                check_post_id=case.check_post_id,
                event_type="GOODS_INSPECTION",
                title=f"Goods Inspection / Seizure Workflow ({szr_id})",
                description=f"{case.goods_category} ({case.currency} {case.estimated_value:,.0f}) — Risk: {risk_level}, Status: {init_status}.",
                officer_name=current_user.full_name,
                risk_status="UNDER_REVIEW" if risk_level != "LOW" else "NORMAL",
                created_at=now,
            )
        )
    if init_status == "SUPERVISOR REVIEW":
        db.add(
            Notification(
                id=_next_ntf_id(db),
                target_role="admin",
                target_check_post_id=case.check_post_id,
                notification_type="SEIZURE_APPROVAL_REQUEST",
                severity="CRITICAL" if payload.requested_action == "TEMPORARY_SEIZURE" else "WARNING",
                title=f"Supervisor Review Required — {szr_id}",
                message=f"{case.registration_number} ({case.goods_category}, {case.currency} {case.estimated_value:,.0f}) — Requested: {payload.requested_action}.",
                entity_type="SEIZURE",
                entity_id=szr_id,
                created_by=current_user.full_name,
                created_at=now,
            )
        )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="GOODS_INSPECTION_CREATED",
            entity_type="SEIZURE",
            entity_id=szr_id,
            details=f"Reg={case.registration_number} Risk={risk_level} Requested={payload.requested_action} Status={init_status}",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(case)
    await request.app.state.simulator.broadcast_snapshot("seizure_case_created", {"seizure_id": szr_id})
    return {"case": _serialize_seizure(case, db.query(SeizureHistory).filter(SeizureHistory.seizure_id == szr_id).all())}


@router.post("/{seizure_id}/upload")
async def upload_seizure_attachment(
    seizure_id: str,
    file: UploadFile = File(...),
    attachment_type: str = Query(default="photo", pattern="^(photo|document)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    case = db.query(SeizureCase).filter(SeizureCase.id == seizure_id.upper()).first()
    if not case:
        raise HTTPException(status_code=404, detail=f"Case {seizure_id} not found.")
    orig = Path(file.filename or "attachment.jpg").name
    ext = Path(orig).suffix.lower()
    if ext not in ALLOWED_MEDIA_EXT:
        raise HTTPException(status_code=400, detail="Allowed attachment types: JPG, JPEG, PNG, WEBP, PDF.")
    content = await file.read()
    if not content or len(content) > 15 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File must be non-empty and under 15 MB.")
    stored = f"{case.id}_{attachment_type}_{uuid.uuid4().hex[:8]}{ext}"
    (UPLOADS_DIR / stored).write_bytes(content)
    entry = {"url": f"/uploads/{stored}", "name": orig, "uploaded_by": current_user.full_name, "uploaded_at": datetime.now(timezone.utc).isoformat()}
    if attachment_type == "photo":
        arr = json.loads(case.photos_json or "[]")
        arr.append(entry)
        case.photos_json = json.dumps(arr)
    else:
        arr = json.loads(case.supporting_docs_json or "[]")
        arr.append(entry)
        case.supporting_docs_json = json.dumps(arr)
    case.updated_at = datetime.now(timezone.utc)
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="SEIZURE_ATTACHMENT_UPLOADED",
            entity_type="SEIZURE",
            entity_id=case.id,
            details=f"Attached {attachment_type}: {orig}",
        )
    )
    db.commit()
    return {"attachment": entry, "case": _serialize_seizure(case)}


@router.get("")
def list_seizure_cases(
    status: Optional[str] = Query(default=None),
    risk_level: Optional[str] = Query(default=None),
    check_post_id: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(SeizureCase).order_by(SeizureCase.created_at.desc())
    if status and status.upper() != "ALL":
        q = q.filter(SeizureCase.status == status.upper())
    if risk_level and risk_level.upper() != "ALL":
        q = q.filter(SeizureCase.risk_level == risk_level.upper())
    if check_post_id and check_post_id.upper() != "ALL":
        q = q.filter(SeizureCase.check_post_id == check_post_id.upper())
    cases = q.all()
    out = []
    for c in cases:
        hist = db.query(SeizureHistory).filter(SeizureHistory.seizure_id == c.id).order_by(SeizureHistory.created_at.desc()).all()
        out.append(_serialize_seizure(c, hist))
    return {"cases": out, "count": len(out)}


class TransitionSeizureRequest(BaseModel):
    status: str
    reason: str = Field(..., min_length=3, max_length=600)
    legal_authority: Optional[str] = None
    custody_details: Optional[str] = None


@router.put("/{seizure_id}/status")
async def transition_seizure_status(
    seizure_id: str,
    payload: TransitionSeizureRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    target = payload.status.strip().upper()
    if target not in VALID_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid status. Allowed: {VALID_STATUSES}")

    case = db.query(SeizureCase).filter(SeizureCase.id == seizure_id.upper()).first()
    if not case:
        raise HTTPException(status_code=404, detail=f"Case {seizure_id} not found.")

    # Authorized workflow guard: Seizure approval, Release, Handover, and Case Close REQUIRE Senior Officer (admin)
    senior_only = {"TEMPORARILY SEIZED", "RELEASED", "HANDED OVER TO AUTHORITY", "CASE CLOSED"}
    if target in senior_only and current_user.role.name != "admin":
        raise HTTPException(
            status_code=403,
            detail=f"Authorized Senior Officer approval is required to set status to '{target}'.",
        )
    if target == "TEMPORARILY SEIZED":
        auth_ref = (payload.legal_authority or case.legal_authority or "").strip()
        if not auth_ref:
            raise HTTPException(status_code=400, detail="Applicable legal authority must be recorded before temporary seizure approval.")
        case.legal_authority = auth_ref
        case.approved_by = current_user.full_name
        case.approved_at = datetime.now(timezone.utc)
        if not case.memo_ref:
            case.memo_ref = f"MEMO-{case.id}"

    if payload.custody_details is not None:
        case.custody_details = payload.custody_details.strip()

    now = datetime.now(timezone.utc)
    prev = case.status
    case.status = target
    case.updated_at = now

    db.add(
        SeizureHistory(
            seizure_id=case.id,
            actor=current_user.full_name,
            actor_username=current_user.username,
            action_type="STATUS_TRANSITION",
            from_status=prev,
            to_status=target,
            reason=payload.reason.strip(),
            created_at=now,
        )
    )
    # Dual push notification (relevant Check Post Officer + SP Ananya Deshmukh, IPS)
    from ..push_service import dispatch_dual_notification
    dispatch_dual_notification(
        db=db,
        event_id=f"{case.id}-{target}-{int(now.timestamp())}",
        check_post_id=case.check_post_id,
        title=f"CHECKPOINT 360 — {'Temporary Seizure Alert' if target == 'TEMPORARILY SEIZED' else f'Case {case.id} {target}'}",
        body=f"Vehicle {case.registration_number} at {case.check_post_id or 'District'}: {payload.reason.strip()[:160]}",
        notification_type="SEIZURE_STATUS_UPDATE",
        priority="CRITICAL" if target == "TEMPORARILY SEIZED" else "HIGH",
        severity="CRITICAL" if target == "TEMPORARILY SEIZED" else "WARNING",
        entity_type="SEIZURE",
        entity_id=case.id,
        url="/",
        created_by=current_user.full_name,
    )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="SEIZURE_STATUS_UPDATED",
            entity_type="SEIZURE",
            entity_id=case.id,
            details=f"{prev} -> {target}. Reason: {payload.reason.strip()}",
            created_at=now,
        )
    )
    # Sync linked WorkflowFlag status & record centralized OfficerRemark
    if case.source_flag_id:
        fl = db.query(WorkflowFlag).filter(WorkflowFlag.id == case.source_flag_id).first()
        if fl:
            fl.review_status = target
            fl.updated_at = now
    for fl in db.query(WorkflowFlag).filter(WorkflowFlag.seizure_case_id == case.id).all():
        fl.review_status = target
        fl.updated_at = now
    db.add(
        OfficerRemark(
            vehicle_id=case.vehicle_id,
            registration_number=case.registration_number,
            verification_session_id=case.verification_session_id,
            inspection_id=case.inspection_id,
            seizure_case_id=case.id,
            source_module="TEMPORARY_SEIZURE",
            remark_text=f"Status {prev} -> {target}: {payload.reason.strip()}",
            officer_name=current_user.full_name,
            officer_username=current_user.username,
            created_at=now,
        )
    )
    db.commit()
    db.refresh(case)
    await request.app.state.simulator.broadcast_snapshot("seizure_status_updated", {"seizure_id": case.id})
    hist = db.query(SeizureHistory).filter(SeizureHistory.seizure_id == case.id).order_by(SeizureHistory.created_at.desc()).all()
    return {"case": _serialize_seizure(case, hist)}


@router.get("/{seizure_id}/memo")
def download_seizure_memo_pdf(
    seizure_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    case = db.query(SeizureCase).filter(SeizureCase.id == seizure_id.upper()).first()
    if not case:
        raise HTTPException(status_code=404, detail=f"Case {seizure_id} not found.")
    hist = db.query(SeizureHistory).filter(SeizureHistory.seizure_id == case.id).order_by(SeizureHistory.created_at.asc()).all()
    inv = json.loads(case.inventory_json or "[]")

    out = io.BytesIO()
    doc = SimpleDocTemplate(out, pagesize=A4, leftMargin=32, rightMargin=32, topMargin=32, bottomMargin=32)
    styles = getSampleStyleSheet()
    elements = [
        Paragraph("<b>CHECKPOINT 360 — DIGITAL GOODS INSPECTION / TEMPORARY SEIZURE MEMO</b>", styles["Title"]),
        Paragraph(
            f"Reference: <b>{case.memo_ref or case.id}</b> &nbsp;|&nbsp; Case ID: <b>{case.id}</b> &nbsp;|&nbsp; Status: <b>{case.status}</b>",
            styles["Normal"],
        ),
        Paragraph("<i>Decision-support & record-management receipt (Shivamogga District Demo). Not a final determination of guilt or confiscation.</i>", styles["Italic"]),
        Spacer(1, 12),
    ]
    summary = [
        ["Vehicle Registration", case.registration_number, "Driver Name", case.driver_name or "-"],
        ["Check Post", case.check_post_id or "-", "Inspection Date/Time", case.inspection_datetime],
        ["Goods Category", case.goods_category, "Approx. Quantity", case.approx_quantity or "-"],
        ["Estimated Value", f"{case.currency} {case.estimated_value:,.2f}", "Risk Level", case.risk_level],
        ["Invoice Status", case.invoice_status, "Invoice Ref", case.invoice_ref or "-"],
        ["Declared Purpose", case.declared_purpose or "-", "Responsible Officer", case.responsible_officer],
        ["Legal Authority", case.legal_authority or "Pending", "Approved By", case.approved_by or "Pending Supervisor Approval"],
        ["Custody Details", case.custody_details or "-", "Seizure Reason", case.seizure_reason or "-"],
    ]
    tbl = Table(summary, colWidths=[115, 145, 115, 155])
    tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#F1F5F9")),
        ("BACKGROUND", (2, 0), (2, -1), colors.HexColor("#F1F5F9")),
        ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
        ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    elements.append(tbl)
    elements.append(Spacer(1, 12))
    elements.append(Paragraph("<b>Goods Description:</b> " + case.goods_description, styles["Normal"]))
    elements.append(Spacer(1, 10))

    if inv:
        elements.append(Paragraph("<b>Recorded Inventory</b>", styles["Heading3"]))
        idata = [["Item", "Qty", "Unit", "Est. Value", "Condition"]] + [
            [str(it.get("item", "")), str(it.get("qty", "")), str(it.get("unit", "")), str(it.get("est_value", "")), str(it.get("condition", ""))]
            for it in inv
        ]
        itbl = Table(idata, repeatRows=1)
        itbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0A1628")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
        ]))
        elements.append(itbl)
        elements.append(Spacer(1, 10))

    elements.append(Paragraph("<b>Audit & Status History</b>", styles["Heading3"]))
    hdata = [["Time (UTC)", "Actor", "Transition", "Reason"]] + [
        [str(h.created_at)[:19], h.actor, f"{h.from_status} -> {h.to_status}" if h.from_status else h.to_status, h.reason[:80]]
        for h in hist
    ]
    htbl = Table(hdata, colWidths=[100, 120, 130, 180], repeatRows=1)
    htbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F766E")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTSIZE", (0, 0), (-1, -1), 7.5),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
    ]))
    elements.append(htbl)
    doc.build(elements)
    out.seek(0)
    return StreamingResponse(
        out,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{case.memo_ref or case.id}.pdf"'},
    )
