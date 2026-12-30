"""
Administrator Configuration API — verification requirements, inspection categories,
advisory risk thresholds, and role permissions.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..auth import get_current_user, require_admin
from ..database import get_db
from ..models import AuditLog, SystemConfig, User
from ..serializers import iso_utc

router = APIRouter(prefix="/api/config", tags=["System Configuration"])

DEFAULT_CONFIGS = {
    "doc_verification_requirements": {
        "description": "Required documents before officer can proceed to vehicle registration.",
        "value": {
            "required_docs": ["RC", "DRIVING_LICENCE", "INSURANCE", "NUMBER_PLATE"],
            "optional_docs": ["FITNESS", "PERMIT"],
            "allow_authorized_override": True,
        },
    },
    "inspection_categories": {
        "description": "Configurable goods & inspection categories used across check posts.",
        "value": [
            "Cash",
            "Commercial goods",
            "Agricultural products",
            "Electronic items",
            "Precious metals / Jewellery",
            "Liquor or restricted goods",
            "Printed campaign materials",
            "Other materials",
        ],
    },
    "risk_thresholds": {
        "description": "Advisory decision-support thresholds (NEVER trigger automatic guilt or seizure).",
        "value": {
            "high_value_inr": 50000,
            "require_supervisor_for_seizure": True,
        },
    },
    "role_permissions": {
        "description": "Summary of active RBAC policy enforced on backend APIs.",
        "value": {
            "officer": ["gis_view", "unified_doc_scan", "trip_purpose", "goods_inspection", "seizure_request", "evidence_upload", "audio_record"],
            "admin": ["all_officer_ops", "add_check_posts", "approve_seizure", "release_seizure", "clear_flags", "senior_reports", "user_management", "audit_logs", "config_management"],
        },
    },
}


def ensure_default_configs(db: Session) -> None:
    for key, spec in DEFAULT_CONFIGS.items():
        if not db.query(SystemConfig).filter(SystemConfig.key == key).first():
            db.add(
                SystemConfig(
                    key=key,
                    value_json=json.dumps(spec["value"]),
                    description=spec["description"],
                    updated_by="system",
                    updated_at=datetime.now(timezone.utc),
                )
            )
    db.commit()


@router.get("")
def get_all_configs(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    ensure_default_configs(db)
    rows = db.query(SystemConfig).order_by(SystemConfig.key).all()
    return {
        "configs": {
            r.key: {
                "value": json.loads(r.value_json),
                "description": r.description,
                "updated_by": r.updated_by,
                "updated_at": iso_utc(r.updated_at),
            }
            for r in rows
        }
    }


class UpdateConfigRequest(BaseModel):
    value: Any


@router.put("/{key}")
def update_config(
    key: str,
    payload: UpdateConfigRequest,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    ensure_default_configs(db)
    row = db.query(SystemConfig).filter(SystemConfig.key == key).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Configuration key '{key}' not found.")
    row.value_json = json.dumps(payload.value)
    row.updated_by = admin_user.full_name
    row.updated_at = datetime.now(timezone.utc)
    db.add(
        AuditLog(
            actor_id=admin_user.id,
            actor_username=admin_user.username,
            action="CONFIG_UPDATED",
            entity_type="CONFIG",
            entity_id=key,
            details=f"Updated system configuration '{key}'.",
        )
    )
    db.commit()
    return {"key": key, "value": payload.value, "updated_by": row.updated_by}
