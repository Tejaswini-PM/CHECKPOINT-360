from __future__ import annotations

import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..config import UPLOADS_DIR
from ..database import get_db
from ..models import AudioRecording, AudioTranscript, AuditLog, User, VehicleHistory
from ..serializers import iso_utc

router = APIRouter(prefix="/api/audio", tags=["Audio Recording & Transcripts"])

ALLOWED_AUDIO = {".webm", ".mp3", ".wav", ".m4a", ".ogg"}


def _next_audio_id(db: Session) -> str:
    rows = db.query(AudioRecording.id).all()
    mx = 0
    for (rid,) in rows:
        try:
            n = int(rid.split("-")[-1])
            if n > mx:
                mx = n
        except Exception:
            pass
    return f"AUD-{mx + 1:04d}"


def _serialize_recording(rec: AudioRecording, tr: Optional[AudioTranscript]) -> dict:
    return {
        "id": rec.id,
        "inspection_id": rec.inspection_id,
        "vehicle_id": rec.vehicle_id,
        "check_post_id": rec.check_post_id,
        "file_name": rec.file_name,
        "storage_url": rec.storage_url,
        "mime_type": rec.mime_type,
        "duration_sec": rec.duration_sec,
        "language": rec.language,
        "recorded_by": rec.recorded_by,
        "recorded_by_username": rec.recorded_by_username,
        "created_at": iso_utc(rec.created_at),
        "original_transcript": tr.original_transcript if tr else "",
        "corrected_transcript": tr.corrected_transcript if tr else "",
        "is_corrected": bool(tr.is_corrected) if tr else False,
        "edited_by": tr.edited_by if tr else None,
        "edited_at": iso_utc(tr.edited_at) if tr else None,
    }


@router.post("/upload", status_code=201)
async def upload_audio_recording(
    file: UploadFile = File(...),
    inspection_id: Optional[str] = Form(default=None),
    vehicle_id: Optional[str] = Form(default=None),
    check_post_id: Optional[str] = Form(default=None),
    language: str = Form(default="en-IN"),
    duration_sec: float = Form(default=0.0),
    original_transcript: str = Form(default=""),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    orig_name = Path(file.filename or "statement.webm").name
    ext = Path(orig_name).suffix.lower() or ".webm"
    if ext not in ALLOWED_AUDIO:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported audio format '{ext}'. Allowed: WEBM, MP3, WAV, M4A, OGG.",
        )
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Empty audio file.")
    if len(content) > 30 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Audio file exceeds 30 MB limit.")

    aud_id = _next_audio_id(db)
    stored_name = f"{aud_id}_{uuid.uuid4().hex[:8]}{ext}"
    (UPLOADS_DIR / stored_name).write_bytes(content)

    now = datetime.now(timezone.utc)
    iid = inspection_id.strip().upper() if inspection_id else None
    vid = vehicle_id.strip().upper() if vehicle_id else None
    cid = check_post_id.strip().upper() if check_post_id else None

    rec = AudioRecording(
        id=aud_id,
        inspection_id=iid,
        vehicle_id=vid,
        check_post_id=cid,
        file_name=orig_name,
        stored_name=stored_name,
        storage_url=f"/uploads/{stored_name}",
        mime_type=file.content_type or "audio/webm",
        duration_sec=round(max(0.0, duration_sec), 1),
        language=language,
        recorded_by=current_user.full_name,
        recorded_by_username=current_user.username,
        created_at=now,
    )
    db.add(rec)
    db.flush()

    tr = AudioTranscript(
        recording_id=aud_id,
        inspection_id=iid,
        original_transcript=original_transcript.strip(),
        corrected_transcript=original_transcript.strip(),
        is_corrected=False,
        created_at=now,
    )
    db.add(tr)

    if vid:
        db.add(
            VehicleHistory(
                vehicle_id=vid,
                inspection_id=iid,
                check_post_id=cid,
                event_type="AUDIO_RECORDED",
                title=f"Audio Statement Recorded ({aud_id})",
                description=f"Language: {language}. File: {orig_name}. Transcript captured for review.",
                officer_name=current_user.full_name,
                created_at=now,
            )
        )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="AUDIO_UPLOADED",
            entity_type="AUDIO",
            entity_id=aud_id,
            details=f"Saved audio recording {orig_name} (lang={language}, inspection={iid or '-'}).",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(rec)
    db.refresh(tr)
    return {"recording": _serialize_recording(rec, tr)}


class EditTranscriptRequest(BaseModel):
    corrected_transcript: str = Field(..., max_length=10000)


@router.put("/{recording_id}/transcript")
def edit_audio_transcript(
    recording_id: str,
    payload: EditTranscriptRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rec = db.query(AudioRecording).filter(AudioRecording.id == recording_id.upper()).first()
    if not rec:
        raise HTTPException(status_code=404, detail=f"Audio recording {recording_id} not found.")
    tr = db.query(AudioTranscript).filter(AudioTranscript.recording_id == rec.id).first()
    if not tr:
        raise HTTPException(status_code=404, detail="Transcript record not found.")

    now = datetime.now(timezone.utc)
    # Preserve original_transcript untouched; save officer edit separately!
    tr.corrected_transcript = payload.corrected_transcript.strip()
    tr.is_corrected = True
    tr.edited_by = f"{current_user.full_name} ({current_user.username})"
    tr.edited_at = now

    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="TRANSCRIPT_EDITED",
            entity_type="AUDIO",
            entity_id=rec.id,
            details=f"Officer saved corrected transcript on {rec.id} (original preserved).",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(tr)
    return {"recording": _serialize_recording(rec, tr)}


@router.get("")
def list_audio_recordings(
    inspection_id: Optional[str] = Query(default=None),
    vehicle_id: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(AudioRecording).order_by(AudioRecording.created_at.desc())
    if inspection_id:
        q = q.filter(AudioRecording.inspection_id == inspection_id.upper())
    if vehicle_id:
        q = q.filter(AudioRecording.vehicle_id == vehicle_id.upper())
    recs = q.limit(100).all()
    out = []
    for r in recs:
        tr = db.query(AudioTranscript).filter(AudioTranscript.recording_id == r.id).first()
        out.append(_serialize_recording(r, tr))
    return {"recordings": out, "count": len(out)}


@router.delete("/{recording_id}")
def delete_audio_recording(
    recording_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rec = db.query(AudioRecording).filter(AudioRecording.id == recording_id.upper()).first()
    if not rec:
        raise HTTPException(status_code=404, detail=f"Audio recording {recording_id} not found.")
    if current_user.role.name != "admin" and rec.recorded_by_username != current_user.username:
        raise HTTPException(
            status_code=403,
            detail="Only the recording officer or District Senior Officer can delete this audio recording.",
        )

    rec_id = rec.id
    stored_name = rec.stored_name
    orig_name = rec.file_name
    file_path = UPLOADS_DIR / stored_name

    # Remove only this recording's transcript(s) and recording row
    db.query(AudioTranscript).filter(AudioTranscript.recording_id == rec_id).delete()
    db.delete(rec)

    now = datetime.now(timezone.utc)
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="AUDIO_DELETED",
            entity_type="AUDIO",
            entity_id=rec_id,
            details=f"Permanently deleted audio recording {orig_name} ({rec_id}) and its transcript.",
            created_at=now,
        )
    )
    db.commit()

    # Delete stored audio file on disk if present
    try:
        if file_path.exists():
            file_path.unlink(missing_ok=True)
    except Exception:
        pass

    return {"deleted": True, "id": rec_id, "message": f"Audio recording {rec_id} deleted permanently."}
