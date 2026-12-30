from __future__ import annotations

import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..config import UPLOADS_DIR
from ..database import get_db
from ..models import (
    AuditLog,
    CheckPost,
    Evidence,
    EvidenceAccessLog,
    Inspection,
    InspectionHistory,
    User,
    Vehicle,
    VehicleHistory,
)
from ..schemas import UpdateEvidenceRequest
from ..serializers import serialize_evidence

router = APIRouter(prefix="/api/evidence", tags=["Evidence Management"])

EXT_TO_MEDIA = {
    ".jpg": "image",
    ".jpeg": "image",
    ".png": "image",
    ".webp": "image",
    ".mp4": "video",
    ".webm": "video",
    ".mov": "video",
    ".mp3": "audio",
    ".wav": "audio",
    ".m4a": "audio",
    ".pdf": "document",
    ".doc": "document",
    ".docx": "document",
}
MAX_SIZE_BYTES = 50 * 1024 * 1024  # 50 MB for video/audio support


def _next_evidence_id(db: Session) -> str:
    existing = db.query(Evidence.id).all()
    max_num = 0
    for (eid,) in existing:
        try:
            n = int(eid.split("-")[-1])
            if n > max_num:
                max_num = n
        except Exception:
            pass
    return f"EVD-{max_num + 1:04d}"


@router.post("/upload", status_code=201)
async def upload_evidence(
    file: UploadFile = File(...),
    category: str = Form(default="Vehicle Photograph"),
    description: str = Form(default=""),
    vehicle_id: Optional[str] = Form(default=None),
    inspection_id: Optional[str] = Form(default=None),
    check_post_id: Optional[str] = Form(default=None),
    device_lat: Optional[float] = Form(default=None),
    device_lon: Optional[float] = Form(default=None),
    latitude: Optional[float] = Form(default=None),
    longitude: Optional[float] = Form(default=None),
    gps_accuracy: Optional[float] = Form(default=None),
    capture_timestamp: Optional[str] = Form(default=None),
    departure_checkpoint: Optional[str] = Form(default=None),
    location_source: str = Form(default="UNAVAILABLE"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    orig_name = Path(file.filename or "evidence").name
    ext = Path(orig_name).suffix.lower()
    if ext not in EXT_TO_MEDIA:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file format '{ext}'. Allowed: JPG, JPEG, PNG, WEBP, MP4, WEBM, MOV, MP3, WAV, M4A, PDF, DOC, DOCX.",
        )

    content = await file.read()
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(content) > MAX_SIZE_BYTES:
        raise HTTPException(status_code=400, detail="File size exceeds 50 MB limit.")

    vid = vehicle_id.strip().upper() if vehicle_id else None
    iid = inspection_id.strip().upper() if inspection_id else None
    cid = check_post_id.strip().upper() if check_post_id else None

    v_obj = db.query(Vehicle).filter(Vehicle.id == vid).first() if vid else None
    if vid and not v_obj:
        raise HTTPException(status_code=404, detail=f"Vehicle {vid} not found.")
    ins_obj = db.query(Inspection).filter(Inspection.id == iid).first() if iid else None
    if iid and not ins_obj:
        raise HTTPException(status_code=404, detail=f"Inspection {iid} not found.")
    cp_obj = db.query(CheckPost).filter(CheckPost.id == cid).first() if cid else None
    if cid and not cp_obj:
        raise HTTPException(status_code=404, detail=f"Check post {cid} not found.")

    ev_id = _next_evidence_id(db)
    stored_name = f"{ev_id}_{uuid.uuid4().hex[:8]}{ext}"
    dest = UPLOADS_DIR / stored_name
    dest.write_bytes(content)

    # Support both existing (device_lat/device_lon) and explicit geo-tag field names (latitude/longitude)
    final_lat = latitude if latitude is not None else device_lat
    final_lon = longitude if longitude is not None else device_lon
    if final_lat is not None:
        final_lat = round(float(final_lat), 6)
    if final_lon is not None:
        final_lon = round(float(final_lon), 6)
    final_acc = round(float(gps_accuracy), 2) if gps_accuracy is not None else None
    dep_cp = (departure_checkpoint or "").strip() or (cp_obj.name if cp_obj else "") or (current_user.station or "")
    cap_ts = (capture_timestamp or "").strip()

    loc_src = location_source if location_source in ("DEVICE_REPORTED", "OFFICER_VERIFIED", "UNAVAILABLE") else "UNAVAILABLE"
    if final_lat is None or final_lon is None:
        loc_src = "UNAVAILABLE"
    elif loc_src == "UNAVAILABLE":
        loc_src = "DEVICE_REPORTED"

    now = datetime.now(timezone.utc)
    if not cap_ts:
        from datetime import timedelta
        ist_now = now + timedelta(hours=5, minutes=30)
        cap_ts = ist_now.strftime("%d %b %Y, %I:%M:%S %p IST")

    ev = Evidence(
        id=ev_id,
        vehicle_id=vid,
        inspection_id=iid,
        check_post_id=cid or (v_obj.nearest_check_post_id if v_obj else None),
        check_post_name=cp_obj.name if cp_obj else dep_cp,
        category=category.strip(),
        description=description.strip(),
        file_name=orig_name,
        stored_name=stored_name,
        mime_type=file.content_type or "application/octet-stream",
        media_type=EXT_TO_MEDIA[ext],
        file_size_bytes=len(content),
        storage_url=f"/uploads/{stored_name}",
        uploaded_by=current_user.full_name,
        uploaded_by_username=current_user.username,
        device_lat=final_lat,
        device_lon=final_lon,
        gps_accuracy=final_acc,
        capture_timestamp=cap_ts,
        departure_checkpoint=dep_cp,
        location_source=loc_src,
        created_at=now,
        updated_at=now,
    )
    db.add(ev)
    db.flush()

    db.add(
        EvidenceAccessLog(
            evidence_id=ev_id,
            actor_username=current_user.username,
            action="UPLOADED",
            details=f"Uploaded {orig_name} ({EXT_TO_MEDIA[ext]}, {len(content)} bytes) under '{category}'.",
            created_at=now,
        )
    )
    if v_obj:
        v_obj.evidence_notes = f"{ev_id}: {category} ({orig_name})"
        db.add(
            VehicleHistory(
                vehicle_id=v_obj.id,
                inspection_id=iid,
                check_post_id=ev.check_post_id,
                evidence_id=ev_id,
                event_type="EVIDENCE_UPLOADED",
                title=f"Evidence Uploaded — {ev_id} ({EXT_TO_MEDIA[ext].title()})",
                description=f"{category}: {orig_name}. {description.strip()} [Location source: {loc_src}]",
                officer_name=current_user.full_name,
                risk_status=v_obj.risk_status,
                latitude=final_lat,
                longitude=final_lon,
                created_at=now,
            )
        )
    if ins_obj:
        db.add(
            InspectionHistory(
                inspection_id=ins_obj.id,
                vehicle_id=ins_obj.vehicle_id,
                event_type="EVIDENCE_UPLOADED",
                title=f"Evidence Linked — {ev_id}",
                description=f"{category}: {orig_name} ({EXT_TO_MEDIA[ext]}).",
                actor=current_user.full_name,
                risk_status=ins_obj.risk_status,
                created_at=now,
            )
        )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="EVIDENCE_UPLOADED",
            entity_type="EVIDENCE",
            entity_id=ev_id,
            details=f"Stored {orig_name} linked to vehicle={vid or '-'}, inspection={iid or '-'}, cp={ev.check_post_id or '-'}.",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(ev)
    return {"evidence": serialize_evidence(ev, include_logs=True)}


@router.get("")
def list_evidence(
    vehicle_id: Optional[str] = Query(default=None),
    inspection_id: Optional[str] = Query(default=None),
    check_post_id: Optional[str] = Query(default=None),
    media_type: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Evidence).filter(Evidence.is_deleted.is_(False)).order_by(Evidence.created_at.desc())
    if vehicle_id and vehicle_id.upper() != "ALL":
        q = q.filter(Evidence.vehicle_id == vehicle_id.upper())
    if inspection_id and inspection_id.upper() != "ALL":
        q = q.filter(Evidence.inspection_id == inspection_id.upper())
    if check_post_id and check_post_id.upper() != "ALL":
        q = q.filter(Evidence.check_post_id == check_post_id.upper())
    if media_type and media_type.upper() != "ALL":
        q = q.filter(Evidence.media_type == media_type.lower())
    if category and category.upper() != "ALL":
        q = q.filter(Evidence.category == category)
    items = q.all()
    return {"evidence": [serialize_evidence(e) for e in items], "count": len(items)}


@router.get("/{evidence_id}")
def get_evidence_detail(
    evidence_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ev = db.query(Evidence).filter(Evidence.id == evidence_id.upper(), Evidence.is_deleted.is_(False)).first()
    if not ev:
        raise HTTPException(status_code=404, detail=f"Evidence {evidence_id} not found.")
    db.add(
        EvidenceAccessLog(
            evidence_id=ev.id,
            actor_username=current_user.username,
            action="VIEWED",
            details=f"Evidence metadata accessed by {current_user.full_name}.",
        )
    )
    db.commit()
    db.refresh(ev)
    return {"evidence": serialize_evidence(ev, include_logs=True)}


@router.put("/{evidence_id}")
def update_evidence_metadata(
    evidence_id: str,
    payload: UpdateEvidenceRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ev = db.query(Evidence).filter(Evidence.id == evidence_id.upper(), Evidence.is_deleted.is_(False)).first()
    if not ev:
        raise HTTPException(status_code=404, detail=f"Evidence {evidence_id} not found.")
    # Unauthorized users cannot modify evidence created by another officer
    if current_user.role.name != "admin" and ev.uploaded_by_username != current_user.username:
        raise HTTPException(
            status_code=403,
            detail="Only the uploading officer or District Senior Officer can update evidence metadata.",
        )

    if payload.description is not None:
        ev.description = payload.description.strip()
    if payload.category is not None:
        ev.category = payload.category.strip()
    if payload.location_source is not None:
        ev.location_source = payload.location_source
    ev.updated_at = datetime.now(timezone.utc)

    db.add(
        EvidenceAccessLog(
            evidence_id=ev.id,
            actor_username=current_user.username,
            action="METADATA_UPDATED",
            details=f"Updated description/category/location_source by {current_user.full_name}.",
        )
    )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="EVIDENCE_UPDATED",
            entity_type="EVIDENCE",
            entity_id=ev.id,
            details=f"Updated metadata on {ev.id}.",
        )
    )
    db.commit()
    db.refresh(ev)
    return {"evidence": serialize_evidence(ev, include_logs=True)}
