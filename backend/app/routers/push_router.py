"""Web Push subscription, notification history & delivery log endpoints."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import Notification, PushDeliveryLog, PushSubscription, User
from ..push_service import (
    SENIOR_OFFICER_DESIGNATION,
    SENIOR_OFFICER_NAME,
    dispatch_dual_notification,
    dispatch_test_critical_alert,
    dispatch_test_push_for_user,
    get_vapid_public_key,
    is_push_configured,
)
from ..serializers import iso_utc

router = APIRouter(prefix="/api/push", tags=["Web Push Notifications"])


def _derive_device_name(user_agent: str) -> str:
    ua = user_agent or ""
    if "Edg/" in ua:
        browser = "Microsoft Edge"
    elif "Chrome/" in ua:
        browser = "Google Chrome"
    elif "Firefox/" in ua:
        browser = "Mozilla Firefox"
    elif "Safari/" in ua:
        browser = "Safari"
    else:
        browser = "Browser"
    os_name = "Windows" if "Windows" in ua else "Android" if "Android" in ua else "macOS" if "Mac OS" in ua else "Linux" if "Linux" in ua else "Device"
    return f"{browser} on {os_name}"


@router.get("/vapid-public-key")
def get_public_key(current_user: User = Depends(get_current_user)):
    """Return ONLY the VAPID public key (private key is NEVER exposed)."""
    pub = get_vapid_public_key()
    return {"public_key": pub, "configured": is_push_configured()}


class SubscribePayload(BaseModel):
    endpoint: str = Field(..., min_length=10)
    keys: dict = Field(default_factory=dict)
    check_post_id: Optional[str] = ""
    user_agent: Optional[str] = ""
    device_name: Optional[str] = ""


@router.post("/subscribe")
def subscribe_device(
    payload: SubscribePayload,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    endpoint = payload.endpoint.strip()
    p256dh = str(payload.keys.get("p256dh", "")).strip()
    auth = str(payload.keys.get("auth", "")).strip()
    if not p256dh or not auth:
        raise HTTPException(status_code=400, detail="Push subscription keys (p256dh and auth) are required.")
    role_name = current_user.role.name
    dev_name = (payload.device_name or _derive_device_name(payload.user_agent or "")).strip()[:160]

    # Match existing endpoint globally because PushSubscription.endpoint is unique per browser push channel
    existing = db.query(PushSubscription).filter(PushSubscription.endpoint == endpoint).first()
    if existing:
        existing.user_id = current_user.id
        existing.username = current_user.username
        existing.role = role_name
        existing.check_post_id = (payload.check_post_id or existing.check_post_id or "").upper()
        existing.p256dh = p256dh
        existing.auth = auth
        existing.user_agent = (payload.user_agent or existing.user_agent or "")[:200]
        existing.device_name = dev_name
        existing.is_active = True
        existing.updated_at = now
        db.commit()
        db.refresh(existing)
        sub_id = existing.id
        action = "updated"
    else:
        sub = PushSubscription(
            user_id=current_user.id,
            username=current_user.username,
            role=role_name,
            check_post_id=(payload.check_post_id or "").upper(),
            endpoint=endpoint,
            p256dh=p256dh,
            auth=auth,
            user_agent=(payload.user_agent or "")[:200],
            device_name=dev_name,
            is_active=True,
            created_at=now,
            updated_at=now,
        )
        db.add(sub)
        db.commit()
        db.refresh(sub)
        sub_id = sub.id
        action = "subscribed"

    my_count = (
        db.query(PushSubscription)
        .filter(PushSubscription.user_id == current_user.id, PushSubscription.is_active.is_(True))
        .count()
    )
    return {
        "status": action,
        "subscription_id": sub_id,
        "user_id": current_user.id,
        "role": role_name,
        "device_name": dev_name,
        "my_active_devices": my_count,
    }


class UnsubscribePayload(BaseModel):
    endpoint: str


@router.post("/unsubscribe")
def unsubscribe_device(
    payload: UnsubscribePayload,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Deactivate ONLY this device's subscription belonging to the current user."""
    sub = (
        db.query(PushSubscription)
        .filter(
            PushSubscription.endpoint == payload.endpoint.strip(),
            PushSubscription.user_id == current_user.id,
        )
        .first()
    )
    if sub:
        sub.is_active = False
        sub.updated_at = datetime.now(timezone.utc)
        db.commit()
    my_count = (
        db.query(PushSubscription)
        .filter(PushSubscription.user_id == current_user.id, PushSubscription.is_active.is_(True))
        .count()
    )
    return {"status": "unsubscribed", "my_active_devices": my_count}


@router.delete("/subscriptions/{subscription_id}")
def deactivate_subscription_by_id(
    subscription_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sub = db.query(PushSubscription).filter(PushSubscription.id == subscription_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Subscription not found.")
    if sub.user_id != current_user.id and current_user.role.name != "admin":
        raise HTTPException(status_code=403, detail="Not authorized to remove another user's subscription.")
    sub.is_active = False
    sub.updated_at = datetime.now(timezone.utc)
    db.commit()
    return {"status": "deactivated", "subscription_id": subscription_id}


@router.get("/status")
def get_push_status(
    endpoint: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    my_subs = (
        db.query(PushSubscription)
        .filter(PushSubscription.user_id == current_user.id, PushSubscription.is_active.is_(True))
        .order_by(PushSubscription.created_at.desc())
        .all()
    )
    all_active_count = db.query(PushSubscription).filter(PushSubscription.is_active.is_(True)).count()

    # Accurately report whether THIS exact browser endpoint belongs to THIS authenticated user!
    this_device_status = "NOT_SUBSCRIBED"
    this_device_registered = False
    if endpoint:
        ep_row = db.query(PushSubscription).filter(PushSubscription.endpoint == endpoint.strip()).first()
        if ep_row:
            if ep_row.user_id == current_user.id and ep_row.is_active:
                this_device_status = "SUBSCRIBED"
                this_device_registered = True
            elif ep_row.user_id == current_user.id and not ep_row.is_active:
                this_device_status = "EXPIRED"
            else:
                this_device_status = "NOT_SUBSCRIBED"

    logs_q = db.query(PushDeliveryLog).order_by(PushDeliveryLog.created_at.desc())
    if current_user.role.name != "admin":
        logs_q = logs_q.filter(PushDeliveryLog.recipient_role.in_(["officer", ""]))
    logs = logs_q.limit(25).all()
    return {
        "configured": is_push_configured(),
        "user_id": current_user.id,
        "username": current_user.username,
        "role": current_user.role.name,
        "my_active_devices": len(my_subs),
        "total_active_devices": all_active_count,
        "this_device_registered": this_device_registered,
        "this_device_status": this_device_status,
        "senior_officer": f"{SENIOR_OFFICER_NAME} ({SENIOR_OFFICER_DESIGNATION})",
        "devices": [
            {
                "subscription_id": s.id,
                "user_id": s.user_id,
                "role": s.role,
                "device_name": getattr(s, "device_name", None) or _derive_device_name(s.user_agent),
                "check_post_id": s.check_post_id or "District",
                "is_active": bool(s.is_active),
                "created_at": iso_utc(s.created_at),
                "updated_at": iso_utc(getattr(s, "updated_at", None) or s.created_at),
                "last_successful_delivery": iso_utc(getattr(s, "last_successful_delivery", None) or s.last_used_at),
            }
            for s in my_subs
        ],
        "delivery_logs": [
            {
                "id": l.id,
                "event_id": l.event_id,
                "recipient_name": l.recipient_name,
                "recipient_role": l.recipient_role,
                "check_post_id": l.check_post_id,
                "title": l.title,
                "status": l.status,
                "error_detail": l.error_detail,
                "created_at": iso_utc(l.created_at),
            }
            for l in logs
        ],
    }


@router.post("/test")
def send_test_push(
    check_post_id: Optional[str] = Query(default=""),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return dispatch_test_push_for_user(
        db=db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role.name,
        full_name=current_user.full_name,
        check_post_id=(check_post_id or "").upper(),
    )


@router.post("/test-critical")
def send_test_critical(
    check_post_id: Optional[str] = Query(default="CP-02"),
    vehicle_reg: Optional[str] = Query(default="KA-14-AB-1234"),
    reason: Optional[str] = Query(default="Suspicious inspection flag (TEST)"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return dispatch_test_critical_alert(
        db=db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role.name,
        full_name=current_user.full_name,
        check_post_id=(check_post_id or "CP-02").upper(),
        vehicle_reg=vehicle_reg or "KA-14-AB-1234",
        reason=reason or "Suspicious inspection flag (TEST)",
    )


class SosAlertPayload(BaseModel):
    check_post_id: str = Field(default="CP-01")
    message: str = Field(default="Immediate backup requested at check post.")
    vehicle_reg: Optional[str] = ""


@router.post("/sos", status_code=201)
def trigger_sos_alert(
    payload: SosAlertPayload,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    cp_id = (payload.check_post_id or "CP-01").strip().upper()
    event_id = f"SOS-{cp_id}-{int(now.timestamp())}"
    body_lines = [
        f"Check Post: {cp_id}",
        f"Officer: {current_user.full_name}",
    ]
    if payload.vehicle_reg:
        body_lines.append(f"Vehicle: {payload.vehicle_reg.strip().upper()}")
    body_lines.append(f"Reason: {payload.message.strip()}")
    created = dispatch_dual_notification(
        db,
        event_id=event_id,
        check_post_id=cp_id,
        title="SOS EMERGENCY ALERT",
        body="\n".join(body_lines),
        notification_type="SOS_ALERT",
        priority="CRITICAL",
        severity="CRITICAL",
        entity_type="INCIDENT",
        entity_id="",
        url="/?entity_type=INCIDENT&entity_id=SOS",
        created_by=current_user.full_name,
    )
    db.commit()
    return {"ok": True, "event_id": event_id, "notifications_created": len(created)}


@router.get("/notifications")
def list_scoped_notifications(
    check_post_id: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Senior Officer sees all 7 check posts; Officer sees station + district critical alerts."""
    q = db.query(Notification).order_by(Notification.created_at.desc())
    if current_user.role.name == "admin":
        q = q.filter(~Notification.notification_type.in_(["AUDIO_TRANSCRIPT", "TRANSCRIPT_REVIEW", "AUDIO_RECORDING"]))
        if check_post_id and check_post_id.upper() != "ALL":
            q = q.filter(Notification.target_check_post_id == check_post_id.upper())
    else:
        q = q.filter(Notification.target_role.in_(["officer", "all"]))
        if check_post_id and check_post_id.upper() != "ALL":
            cp = check_post_id.upper()
            q = q.filter(
                (Notification.target_check_post_id == cp)
                | (Notification.severity == "CRITICAL")
                | (Notification.target_check_post_id.is_(None))
            )
    rows = q.limit(80).all()
    return {
        "notifications": [
            {
                "id": n.id,
                "event_id": getattr(n, "event_id", None) or n.id,
                "title": n.title,
                "message": n.message,
                "severity": n.severity,
                "priority": getattr(n, "priority", None) or n.severity,
                "check_post_id": n.target_check_post_id or "District",
                "target_role": n.target_role,
                "notification_type": n.notification_type,
                "entity_type": n.entity_type,
                "entity_id": n.entity_id,
                "is_read": bool(n.is_read),
                "created_by": n.created_by,
                "created_at": iso_utc(n.created_at),
            }
            for n in rows
        ],
        "unread_count": sum(1 for n in rows if not n.is_read),
    }


@router.put("/notifications/read-all")
def mark_all_notifications_read(
    check_post_id: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Notification).filter(Notification.is_read.is_(False))
    if current_user.role.name == "admin":
        q = q.filter(~Notification.notification_type.in_(["AUDIO_TRANSCRIPT", "TRANSCRIPT_REVIEW", "AUDIO_RECORDING"]))
        if check_post_id and check_post_id.upper() != "ALL":
            q = q.filter(Notification.target_check_post_id == check_post_id.upper())
    else:
        q = q.filter(Notification.target_role.in_(["officer", "all"]))
        if check_post_id and check_post_id.upper() != "ALL":
            cp = check_post_id.upper()
            q = q.filter(
                (Notification.target_check_post_id == cp)
                | (Notification.severity == "CRITICAL")
                | (Notification.target_check_post_id.is_(None))
            )
    rows = q.all()
    now = datetime.now(timezone.utc)
    for n in rows:
        n.is_read = True
        n.read_at = now
    db.commit()
    return {"marked_read": len(rows)}


@router.put("/notifications/{notification_id}/read")
def mark_notification_read(
    notification_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    n = db.query(Notification).filter(Notification.id == notification_id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found.")
    if current_user.role.name != "admin" and n.target_role not in ("officer", "all"):
        raise HTTPException(status_code=403, detail="Not authorized to modify this notification.")
    n.is_read = True
    n.read_at = datetime.now(timezone.utc)
    db.commit()
    return {"id": n.id, "is_read": True}
