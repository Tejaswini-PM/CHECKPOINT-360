from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import Alert, AuditLog, User
from ..schemas import AckAlertRequest
from ..serializers import serialize_alert

router = APIRouter(prefix="/api/alerts", tags=["Alerts"])


@router.get("")
def list_alerts(
    severity: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    limit: int = Query(default=80, ge=1, le=300),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Alert).order_by(Alert.created_at.desc())
    if severity and severity.upper() != "ALL":
        q = q.filter(Alert.severity == severity.upper())
    if status and status.upper() != "ALL":
        q = q.filter(Alert.status == status.upper())
    alerts = q.limit(limit).all()
    active_count = db.query(Alert).filter(Alert.status == "ACTIVE").count()
    return {
        "alerts": [serialize_alert(a) for a in alerts],
        "active_count": active_count,
        "count": len(alerts),
    }


@router.put("/{alert_id}/acknowledge")
async def acknowledge_alert(
    alert_id: str,
    payload: AckAlertRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    alert = db.query(Alert).filter(Alert.id == alert_id.upper()).first()
    if not alert:
        raise HTTPException(status_code=404, detail=f"Alert {alert_id} not found.")

    now = datetime.now(timezone.utc)
    alert.status = "RESOLVED" if payload.resolve else "ACKNOWLEDGED"
    if payload.resolve:
        alert.severity = "RESOLVED"
    alert.acknowledged_by = f"{current_user.full_name} ({current_user.username})"
    alert.acknowledged_at = now

    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="ALERT_RESOLVED" if payload.resolve else "ALERT_ACKNOWLEDGED",
            entity_type="ALERT",
            entity_id=alert.id,
            details=payload.note or f"Marked alert {alert.id} as {alert.status}.",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(alert)

    await request.app.state.simulator.broadcast_snapshot("alert_updated")
    return {"alert": serialize_alert(alert)}
