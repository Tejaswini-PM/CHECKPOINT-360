from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..auth import get_current_user, hash_password, require_admin
from ..database import get_db
from ..models import (
    AuditLog,
    CheckPost,
    DocumentVerification,
    Evidence,
    EvidenceAccessLog,
    Incident,
    Inspection,
    Notification,
    Role,
    SupervisorInstruction,
    User,
    Vehicle,
)
from ..serializers import iso_utc, serialize_audit_log, serialize_user

router = APIRouter(prefix="/api", tags=["Administration, Coordination & Analytics"])


def _next_id(db: Session, model, prefix: str) -> str:
    rows = db.query(model.id).all()
    mx = 0
    for (rid,) in rows:
        try:
            n = int(str(rid).split("-")[-1])
            if n > mx:
                mx = n
        except Exception:
            pass
    return f"{prefix}-{mx + 1:04d}"


# ================= USER MANAGEMENT (SENIOR ONLY) =================


@router.get("/admin/users")
def list_users(admin_user: User = Depends(require_admin), db: Session = Depends(get_db)):
    users = db.query(User).order_by(User.id).all()
    return {"users": [serialize_user(u) for u in users]}


class CreateOfficerAccountRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=64)
    password: str = Field(..., min_length=6, max_length=128)
    full_name: str = Field(..., min_length=2, max_length=120)
    badge_id: str = Field(default="", max_length=40)
    designation: str = Field(default="Check Post Officer", max_length=120)
    station: str = Field(default="Shivamogga District", max_length=120)
    role: str = Field(default="officer", pattern="^(admin|officer)$")


@router.post("/admin/users", status_code=201)
def create_user_account(
    payload: CreateOfficerAccountRequest,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    uname = payload.username.strip().lower()
    if db.query(User).filter(User.username == uname).first():
        raise HTTPException(status_code=409, detail=f"Username '{uname}' already exists.")
    role_obj = db.query(Role).filter(Role.name == payload.role).first()
    if not role_obj:
        raise HTTPException(status_code=400, detail="Role not found.")
    u = User(
        username=uname,
        full_name=payload.full_name.strip(),
        badge_id=payload.badge_id.strip() or None,
        designation=payload.designation.strip(),
        station=payload.station.strip(),
        password_hash=hash_password(payload.password),
        role_id=role_obj.id,
        is_active=True,
    )
    db.add(u)
    db.add(
        AuditLog(
            actor_id=admin_user.id,
            actor_username=admin_user.username,
            action="USER_CREATED",
            entity_type="USER",
            entity_id=uname,
            details=f"Created {payload.role} account for {u.full_name} ({u.station}).",
        )
    )
    db.commit()
    db.refresh(u)
    return {"user": serialize_user(u)}


# ================= AUDIT LOGS & ACCESS HISTORY (SENIOR ONLY) =================


@router.get("/admin/audit-logs")
def get_audit_logs(
    limit: int = Query(default=150, ge=10, le=500),
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    logs = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit).all()
    access_logs = db.query(EvidenceAccessLog).order_by(EvidenceAccessLog.created_at.desc()).limit(100).all()
    return {
        "audit_logs": [serialize_audit_log(l) for l in logs],
        "access_history": [
            {
                "id": a.id,
                "evidence_id": a.evidence_id,
                "actor_username": a.actor_username,
                "action": a.action,
                "details": a.details,
                "created_at": iso_utc(a.created_at),
            }
            for a in access_logs
        ],
    }


# ================= SUPERVISOR INSTRUCTIONS =================


class SendInstructionRequest(BaseModel):
    check_post_id: str
    message: str = Field(..., min_length=3, max_length=600)
    priority: str = Field(default="NORMAL", pattern="^(NORMAL|HIGH|URGENT)$")


@router.post("/instructions", status_code=201)
def send_instruction(
    payload: SendInstructionRequest,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    iid = _next_id(db, SupervisorInstruction, "INSTR")
    inst = SupervisorInstruction(
        id=iid,
        check_post_id=payload.check_post_id.strip().upper(),
        message=payload.message.strip(),
        priority=payload.priority,
        sent_by=admin_user.full_name,
        sent_by_username=admin_user.username,
        created_at=now,
    )
    db.add(inst)
    db.add(
        Notification(
            id=_next_id(db, Notification, "NTF"),
            target_role="officer",
            target_check_post_id=inst.check_post_id,
            notification_type="SUPERVISOR_INSTRUCTION",
            severity="WARNING" if payload.priority != "NORMAL" else "INFO",
            title=f"Instruction for {inst.check_post_id} ({payload.priority})",
            message=inst.message,
            entity_type="INSTRUCTION",
            entity_id=iid,
            created_by=admin_user.full_name,
            created_at=now,
        )
    )
    db.commit()
    db.refresh(inst)
    return {
        "instruction": {
            "id": inst.id,
            "check_post_id": inst.check_post_id,
            "message": inst.message,
            "priority": inst.priority,
            "sent_by": inst.sent_by,
            "created_at": iso_utc(inst.created_at),
        }
    }


@router.get("/instructions")
def list_instructions(
    check_post_id: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(SupervisorInstruction).order_by(SupervisorInstruction.created_at.desc())
    if check_post_id and check_post_id.upper() != "ALL":
        q = q.filter(SupervisorInstruction.check_post_id == check_post_id.upper())
    items = q.limit(50).all()
    return {
        "instructions": [
            {
                "id": i.id,
                "check_post_id": i.check_post_id,
                "message": i.message,
                "priority": i.priority,
                "sent_by": i.sent_by,
                "acknowledged_by": i.acknowledged_by,
                "acknowledged_at": iso_utc(i.acknowledged_at),
                "created_at": iso_utc(i.created_at),
            }
            for i in items
        ]
    }


@router.put("/instructions/{instruction_id}/acknowledge")
def ack_instruction(
    instruction_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    inst = db.query(SupervisorInstruction).filter(SupervisorInstruction.id == instruction_id.upper()).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Instruction not found.")
    inst.acknowledged_by = current_user.full_name
    inst.acknowledged_at = datetime.now(timezone.utc)
    db.commit()
    return {"status": "acknowledged", "id": inst.id}


# ================= NOTIFICATIONS CENTER =================


@router.get("/notifications")
def list_notifications(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    role = current_user.role.name
    items = (
        db.query(Notification)
        .filter(Notification.target_role.in_(["all", role]))
        .order_by(Notification.created_at.desc())
        .limit(60)
        .all()
    )
    # Senior Officers must NOT receive audio transcript review notifications
    if role == "admin":
        items = [
            n for n in items
            if not (n.notification_type or "").upper().startswith(("AUDIO_", "TRANSCRIPT_"))
        ]
    return {
        "notifications": [
            {
                "id": n.id,
                "target_role": n.target_role,
                "target_check_post_id": n.target_check_post_id,
                "notification_type": n.notification_type,
                "severity": n.severity,
                "title": n.title,
                "message": n.message,
                "entity_id": n.entity_id,
                "is_read": n.is_read,
                "created_by": n.created_by,
                "created_at": iso_utc(n.created_at),
            }
            for n in items
        ]
    }


# ================= SENIOR ANALYTICS (10 KPIs + 8 CHARTS) =================


@router.get("/analytics/senior")
def get_senior_analytics(
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    cps = db.query(CheckPost).all()
    vs = db.query(Vehicle).all()
    ins = db.query(Inspection).all()
    dv = db.query(DocumentVerification).all()
    incs = db.query(Incident).all()
    evs = db.query(Evidence).filter(Evidence.is_deleted.is_(False)).all()

    active_cps = sum(1 for c in cps if c.status == "ACTIVE")
    completed_ins = sum(1 for i in ins if (i.workflow_status or "COMPLETED") == "COMPLETED")
    pending_ins = len(ins) - completed_ins
    susp_vs = sum(1 for v in vs if v.risk_status == "SUSPICIOUS")
    doc_incons = sum(1 for d in dv if d.overall_status == "INCONSISTENT")
    missing_docs = sum(1 for i in ins if (i.missing_docs_count or 0) > 0)
    open_cases = sum(1 for x in incs if x.status != "Closed")

    kpis = {
        "active_check_posts": active_cps,
        "total_vehicles_inspected": len({i.vehicle_id for i in ins}) or len(vs),
        "completed_inspections": completed_ins,
        "pending_inspections": pending_ins,
        "suspicious_vehicles": susp_vs,
        "document_inconsistencies": doc_incons,
        "missing_documents": missing_docs,
        "reported_incidents": len(incs),
        "open_cases": open_cases,
        "evidence_files_uploaded": len(evs),
    }

    # 8 Real DB Charts
    cp_ins_counts = Counter(i.check_post_id for i in ins if i.check_post_id)
    cat_counts = Counter(v.category for v in vs)
    doc_stat_counts = Counter(d.overall_status for d in dv)
    risk_counts = Counter(v.risk_status for v in vs)
    daily_counts = Counter(i.inspection_date for i in ins if i.inspection_date)
    inc_cat_counts = Counter(x.violation_category for x in incs)
    cp_stat_counts = Counter(c.status for c in cps)

    return {
        "kpis": kpis,
        "charts": {
            "cp_inspections": [{"check_post": c.id, "count": cp_ins_counts.get(c.id, 0)} for c in cps],
            "vehicle_categories": [{"category": k, "count": v} for k, v in cat_counts.items()],
            "doc_verification_status": [
                {"status": "MATCH", "count": doc_stat_counts.get("MATCH", 0), "color": "#16a34a"},
                {"status": "PENDING", "count": doc_stat_counts.get("PENDING", 0), "color": "#d97706"},
                {"status": "INCONSISTENT", "count": doc_stat_counts.get("INCONSISTENT", 0), "color": "#dc2626"},
            ],
            "suspicious_vs_normal": [
                {"name": "Normal", "value": risk_counts.get("NORMAL", 0), "color": "#16a34a"},
                {"name": "Suspicious", "value": risk_counts.get("SUSPICIOUS", 0), "color": "#dc2626"},
                {"name": "Under Review", "value": risk_counts.get("UNDER_REVIEW", 0), "color": "#d97706"},
            ],
            "daily_trends": [{"date": d, "count": c} for d, c in sorted(daily_counts.items())[-10:]],
            "incident_categories": [{"category": k, "count": v} for k, v in inc_cat_counts.items()] or [{"category": "None", "count": 0}],
            "cp_operational_status": [
                {"status": "ACTIVE", "count": cp_stat_counts.get("ACTIVE", 0), "color": "#16a34a"},
                {"status": "INCIDENT", "count": cp_stat_counts.get("INCIDENT", 0), "color": "#dc2626"},
                {"status": "INACTIVE", "count": cp_stat_counts.get("INACTIVE", 0), "color": "#64748b"},
            ],
            "pending_vs_completed": [
                {"label": "Pending / Open", "count": pending_ins + open_cases},
                {"label": "Completed / Closed", "count": completed_ins + (len(incs) - open_cases)},
            ],
        },
    }
