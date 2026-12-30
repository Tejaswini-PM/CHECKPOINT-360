"""
Web Push Notification Service for CHECKPOINT 360:
- Uses VAPID public/private keys loaded strictly from environment / backend/.env
- Never exposes VAPID_PRIVATE_KEY to frontend or logs
- Delivers independently to: (1) Relevant Check Post Officer AND (2) District Senior Officer (SP Ananya Deshmukh, IPS)
- Deduplicates by event_id + recipient_role
- Logs every delivery attempt & auto-deactivates expired (404/410) subscriptions
- Supports multiple devices per user
"""
from __future__ import annotations

import json
import logging
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from sqlalchemy.orm import Session

from .config import BASE_DIR
from .database import SessionLocal
from .models import CheckPost, Notification, Officer, PushDeliveryLog, PushSubscription

load_dotenv(BASE_DIR / ".env")
logger = logging.getLogger("checkpoint360.push")

_PUSH_EXECUTOR = ThreadPoolExecutor(max_workers=2, thread_name_prefix="cp360-push")

SENIOR_OFFICER_NAME = "SP Ananya Deshmukh, IPS"
SENIOR_OFFICER_DESIGNATION = "District Senior Officer"


def get_vapid_public_key() -> str:
    load_dotenv(BASE_DIR / ".env", override=False)
    return os.getenv("VAPID_PUBLIC_KEY", "").strip()


def _get_vapid_private_key() -> str:
    load_dotenv(BASE_DIR / ".env", override=False)
    return os.getenv("VAPID_PRIVATE_KEY", "").strip()


def _get_vapid_subject() -> str:
    load_dotenv(BASE_DIR / ".env", override=False)
    return os.getenv("VAPID_SUBJECT", "mailto:checkpoint360@shivamogga-demo.local").strip()


def is_push_configured() -> bool:
    return bool(get_vapid_public_key() and _get_vapid_private_key())


def _next_ntf_id(db: Session) -> str:
    rows = db.query(Notification.id).all()
    mx = 0
    for (rid,) in rows:
        try:
            n = int(str(rid).split("-")[-1])
            if n > mx:
                mx = n
        except Exception:
            pass
    return f"NTF-{mx + 1:04d}"


def get_officer_for_checkpost(db: Session, check_post_id: Optional[str]) -> tuple[str, str]:
    """Single source of truth: fetch real assigned officer name & station name from check_posts + officers."""
    if not check_post_id:
        return "Check Post Officer", "Shivamogga District"
    cp = db.query(CheckPost).filter(CheckPost.id == check_post_id.upper()).first()
    if not cp:
        return "Check Post Officer", check_post_id
    off = db.query(Officer).filter(Officer.id == cp.officer_id).first() if cp.officer_id else None
    return (off.name if off else "Check Post Officer"), cp.name


def _format_ist_time(dt: Optional[datetime] = None) -> str:
    base = dt or datetime.now(timezone.utc)
    if base.tzinfo is None:
        base = base.replace(tzinfo=timezone.utc)
    ist = base + timedelta(hours=5, minutes=30)
    return ist.strftime("%I:%M %p IST")


def _normalize_priority(priority: str, severity: str) -> str:
    p = (priority or severity or "INFO").strip().upper()
    if p in ("CRITICAL", "URGENT", "HIGH"):
        return "CRITICAL" if p in ("CRITICAL", "URGENT") else "WARNING"
    if p in ("WARNING", "WARN", "MEDIUM"):
        return "WARNING"
    return "INFO"


def _build_deep_link(entity_type: str, entity_id: str, fallback_url: str = "/") -> str:
    et = (entity_type or "").strip().upper()
    eid = (entity_id or "").strip()
    if et and eid:
        return f"/?entity_type={et}&entity_id={eid}"
    return fallback_url or "/"


def _send_one_push_sync(
    sub_id: int,
    endpoint: str,
    p256dh: str,
    auth: str,
    payload: dict,
    event_id: str,
    notification_id: Optional[str],
    recipient_username: str,
    recipient_name: str,
    recipient_role: str,
    check_post_id: str,
) -> dict:
    """Send one real Web Push notification over HTTPS using pywebpush and record result in SQLite."""
    priv_key = _get_vapid_private_key()
    subject = _get_vapid_subject()
    now = datetime.now(timezone.utc)
    status = "FAILED"
    http_status = None
    err_detail = ""

    if not priv_key or not get_vapid_public_key():
        status = "FAILED"
        err_detail = "VAPID keys not configured on backend."
    else:
        try:
            from pywebpush import webpush

            resp = webpush(
                subscription_info={
                    "endpoint": endpoint,
                    "keys": {"p256dh": p256dh, "auth": auth},
                },
                data=json.dumps(payload),
                vapid_private_key=priv_key,
                vapid_claims={"sub": subject},
                ttl=3600,
                timeout=10,
            )
            http_status = getattr(resp, "status_code", 201)
            if http_status and 200 <= int(http_status) < 300:
                status = "SENT"
            elif http_status in (404, 410):
                status = "EXPIRED"
                err_detail = f"Push endpoint expired (HTTP {http_status}). Marked inactive."
            else:
                status = "FAILED"
                err_detail = f"Push service responded with HTTP {http_status}."
        except Exception as exc:
            msg = str(exc)
            resp_code = getattr(getattr(exc, "response", None), "status_code", None)
            http_status = resp_code
            if resp_code in (404, 410) or "410" in msg or "404" in msg or "unsubscribed" in msg.lower():
                status = "EXPIRED"
                err_detail = f"Subscription expired (HTTP {resp_code or '410'}). Marked inactive."
            else:
                status = "FAILED"
                err_detail = msg[:300]

    db = SessionLocal()
    try:
        sub = db.query(PushSubscription).filter(PushSubscription.id == sub_id).first()
        if sub:
            if status == "EXPIRED":
                sub.is_active = False
                sub.updated_at = now
            elif status == "SENT":
                sub.last_used_at = now
                sub.last_successful_delivery = now
                sub.updated_at = now
        db.add(
            PushDeliveryLog(
                event_id=event_id,
                notification_id=notification_id,
                recipient_username=recipient_username,
                recipient_name=recipient_name,
                recipient_role=recipient_role,
                check_post_id=check_post_id,
                endpoint=endpoint[:200],
                title=payload.get("title", "")[:180],
                status=status,
                error_detail=err_detail or (f"HTTP {http_status}" if http_status else ""),
                created_at=now,
            )
        )
        db.commit()
    except Exception as exc:
        logger.warning("Failed to record push delivery log: %s", exc)
        db.rollback()
    finally:
        db.close()

    return {
        "subscription_id": sub_id,
        "status": status,
        "http_status": http_status,
        "error_detail": err_detail,
    }


def dispatch_dual_notification(
    db: Session,
    *,
    event_id: str,
    check_post_id: Optional[str],
    title: str,
    body: str,
    notification_type: str,
    priority: str = "HIGH",
    severity: str = "WARNING",
    entity_type: str = "",
    entity_id: str = "",
    url: str = "/",
    created_by: str = "System",
) -> list[Notification]:
    """
    Create deduplicated in-app notifications & dispatch background Web Push independently to:
      1) Relevant Check Post Officer (real assigned officer from check_posts + officers)
      2) District Senior Officer — SP Ananya Deshmukh, IPS
    """
    cp_id = (check_post_id or "").strip().upper()
    officer_name, cp_name = get_officer_for_checkpost(db, cp_id)
    now = datetime.now(timezone.utc)
    norm_priority = _normalize_priority(priority, severity)
    ist_time = _format_ist_time(now)
    formatted_body = body if "IST" in body else f"{body}\nTime: {ist_time}"
    created: list[Notification] = []

    recipients = [
        ("officer", f"{officer_name} — {cp_id or 'District'}"),
        ("admin", f"{SENIOR_OFFICER_NAME} ({SENIOR_OFFICER_DESIGNATION})"),
    ]

    for role, rec_label in recipients:
        # Strict deduplication: never send duplicate alert for the same event_id + recipient_role
        existing = (
            db.query(Notification)
            .filter(Notification.event_id == event_id, Notification.target_role == role)
            .first()
        )
        if existing:
            continue

        ntf_id = _next_ntf_id(db)
        ntf = Notification(
            id=ntf_id,
            target_role=role,
            target_check_post_id=cp_id or None,
            notification_type=notification_type,
            severity=severity,
            priority=norm_priority,
            event_id=event_id,
            title=title[:180],
            message=formatted_body,
            entity_type=entity_type,
            entity_id=entity_id,
            is_read=False,
            created_by=created_by,
            created_at=now,
        )
        db.add(ntf)
        db.flush()
        created.append(ntf)

        # Find all active push subscriptions (multi-device!) scoped by role & check post
        sub_q = db.query(PushSubscription).filter(
            PushSubscription.is_active.is_(True),
            PushSubscription.role == role,
        )
        # Senior Officers/Admin receive critical alerts from ALL check posts.
        # Check Post Officers receive alerts for their assigned check post (or district-wide/unscoped subscriptions).
        if role == "officer" and cp_id and norm_priority != "CRITICAL":
            sub_q = sub_q.filter(
                (PushSubscription.check_post_id == cp_id)
                | (PushSubscription.check_post_id == "")
                | (PushSubscription.check_post_id == "ALL")
                | (PushSubscription.check_post_id.is_(None))
            )
        subs = sub_q.all()
        if not subs:
            db.add(
                PushDeliveryLog(
                    event_id=event_id,
                    notification_id=ntf_id,
                    recipient_username="",
                    recipient_name=rec_label,
                    recipient_role=role,
                    check_post_id=cp_id,
                    endpoint="",
                    title=title[:180],
                    status="NO_SUBSCRIPTION",
                    error_detail="No active browser push subscription registered yet for this recipient.",
                    created_at=now,
                )
            )
            continue

        deep_url = _build_deep_link(entity_type, entity_id, url)
        payload = {
            "title": title,
            "body": formatted_body,
            "priority": norm_priority,
            "severity": severity,
            "event_id": event_id,
            "check_post_id": cp_id,
            "check_post_name": cp_name,
            "entity_type": entity_type,
            "entity_id": entity_id,
            "time_ist": ist_time,
            "url": deep_url,
            "tag": f"{event_id}-{role}",
        }
        for sub in subs:
            _PUSH_EXECUTOR.submit(
                _send_one_push_sync,
                sub.id,
                sub.endpoint,
                sub.p256dh,
                sub.auth,
                payload,
                event_id,
                ntf_id,
                sub.username,
                rec_label,
                role,
                cp_id,
            )

    return created


def dispatch_test_push_for_user(db: Session, user_id: int, username: str, role: str, full_name: str, check_post_id: str = "") -> dict:
    """
    Send a REAL synchronous Web Push test notification to all active devices of the current user.
    Waits for the actual push service HTTP response before reporting SENT/FAILED/EXPIRED.
    """
    subs = (
        db.query(PushSubscription)
        .filter(PushSubscription.user_id == user_id, PushSubscription.is_active.is_(True))
        .all()
    )
    event_id = f"TEST-{int(datetime.now(timezone.utc).timestamp())}"
    if not subs:
        return {
            "ok": False,
            "sent": 0,
            "failed": 0,
            "expired": 0,
            "queued": 0,
            "event_id": event_id,
            "results": [],
            "message": "No active push subscriptions found for your account.",
        }

    now = datetime.now(timezone.utc)
    ist_time = _format_ist_time(now)
    payload = {
        "title": "CHECKPOINT 360 — Test Background Alert",
        "body": f"Web Push delivered for {full_name}\nCheck Post: {check_post_id or 'District Command'}\nTime: {ist_time}",
        "priority": "INFO",
        "event_id": event_id,
        "check_post_id": check_post_id,
        "time_ist": ist_time,
        "url": "/",
        "tag": event_id,
    }
    results = []
    sent = failed = expired = 0
    for sub in subs:
        res = _send_one_push_sync(
            sub.id,
            sub.endpoint,
            sub.p256dh,
            sub.auth,
            payload,
            event_id,
            None,
            username,
            full_name,
            role,
            check_post_id,
        )
        results.append(res)
        if res["status"] == "SENT":
            sent += 1
        elif res["status"] == "EXPIRED":
            expired += 1
        else:
            failed += 1

    if sent > 0:
        msg = f"Delivered to {sent} device(s)" + (f" ({expired} expired, {failed} failed)" if (expired or failed) else "") + "."
    else:
        first_err = results[0]["error_detail"] if results else "Unknown push error."
        msg = f"Push delivery failed: {first_err}"

    return {
        "ok": sent > 0,
        "sent": sent,
        "failed": failed,
        "expired": expired,
        "queued": len(subs),
        "event_id": event_id,
        "results": results,
        "message": msg,
    }


def dispatch_test_critical_alert(
    db: Session,
    user_id: int,
    username: str,
    role: str,
    full_name: str,
    check_post_id: str = "CP-02",
    vehicle_reg: str = "KA-14-AB-1234",
    reason: str = "Suspicious inspection flag (TEST)",
) -> dict:
    """
    Send a formatted CRITICAL VEHICLE ALERT test push directly to the current user's active devices,
    and record a deduplicated in-app Notification so click-to-navigate works immediately.
    """
    now = datetime.now(timezone.utc)
    ist_time = _format_ist_time(now)
    cp_id = (check_post_id or "CP-02").upper()
    if cp_id == "DISTRICT":
        cp_id = "CP-02"
    event_id = f"TEST-CRIT-{int(now.timestamp())}"

    title = "CRITICAL VEHICLE ALERT"
    body = (
        f"Vehicle: {vehicle_reg}\n"
        f"Check Post: {cp_id}\n"
        f"Reason: {reason}\n"
        f"Time: {ist_time}"
    )

    ntf = Notification(
        id=_next_ntf_id(db),
        target_role=role,
        target_check_post_id=cp_id,
        notification_type="TEST_CRITICAL_ALERT",
        severity="CRITICAL",
        priority="CRITICAL",
        event_id=event_id,
        title=title,
        message=body,
        entity_type="VEHICLE",
        entity_id="VH-001",
        is_read=False,
        created_by=full_name,
        created_at=now,
    )
    db.add(ntf)
    db.commit()

    subs = (
        db.query(PushSubscription)
        .filter(PushSubscription.user_id == user_id, PushSubscription.is_active.is_(True))
        .all()
    )
    if not subs:
        return {
            "ok": False,
            "sent": 0,
            "failed": 0,
            "expired": 0,
            "queued": 0,
            "event_id": event_id,
            "results": [],
            "message": "Alert logged in Notification Center, but no active push subscription found for your account.",
        }

    payload = {
        "title": f"CHECKPOINT 360 — {title}",
        "body": body,
        "priority": "CRITICAL",
        "event_id": event_id,
        "check_post_id": cp_id,
        "entity_type": "VEHICLE",
        "entity_id": "VH-001",
        "time_ist": ist_time,
        "url": "/?entity_type=VEHICLE&entity_id=VH-001",
        "tag": event_id,
    }
    results = []
    sent = failed = expired = 0
    for sub in subs:
        res = _send_one_push_sync(
            sub.id,
            sub.endpoint,
            sub.p256dh,
            sub.auth,
            payload,
            event_id,
            ntf.id,
            username,
            full_name,
            role,
            cp_id,
        )
        results.append(res)
        if res["status"] == "SENT":
            sent += 1
        elif res["status"] == "EXPIRED":
            expired += 1
        else:
            failed += 1

    msg = (
        f"Critical test alert delivered to {sent} device(s)."
        if sent > 0
        else f"Push delivery failed: {results[0]['error_detail'] if results else 'Unknown error'}"
    )
    return {
        "ok": sent > 0,
        "sent": sent,
        "failed": failed,
        "expired": expired,
        "queued": len(subs),
        "event_id": event_id,
        "results": results,
        "message": msg,
    }
