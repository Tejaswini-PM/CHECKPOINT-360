from __future__ import annotations

import asyncio
import json
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..config import UPLOADS_DIR
from ..database import SessionLocal, get_db
from ..doc_parser import DOC_TYPES, compare_inspection_documents, run_document_ocr
from ..fast_ocr import (
    compute_sha256,
    get_db_write_lock,
    lookup_cache,
    parse_structured_fields,
    run_reg_only_ocr_async,
)
from ..models import (
    Alert,
    AuditLog,
    CashInspection,
    DocumentExtraction,
    DocumentVerification,
    GoodsInspection,
    Inspection,
    InspectionHistory,
    JourneyDetail,
    Notification,
    OfficerRemark,
    RiskFlag,
    ScannedDocument,
    SuspiciousFlag,
    User,
    Vehicle,
    VehicleHistory,
    VehicleRegistrationDraft,
)
from ..serializers import iso_utc, serialize_alert

router = APIRouter(prefix="/api/documents", tags=["Document Scanning & Workflow"])


def _next_id(db: Session, model, prefix: str, pad: int = 4) -> str:
    rows = db.query(model.id).all()
    mx = 0
    for (rid,) in rows:
        try:
            n = int(str(rid).split("-")[-1])
            if n > mx:
                mx = n
        except Exception:
            pass
    return f"{prefix}-{mx + 1:0{pad}d}"


def _serialize_doc(doc: ScannedDocument, ext: Optional[DocumentExtraction]) -> dict:
    try:
        orig = json.loads(ext.extracted_fields_json) if ext else {}
    except Exception:
        orig = {}
    try:
        corr = json.loads(ext.corrected_fields_json) if ext else {}
    except Exception:
        corr = {}
    # If stored raw_text exists and structured fields are missing (e.g. from older cache row),
    # enrich IN MEMORY without mutating historical DB rows.
    if doc.raw_text and (
        (doc.doc_type == "RC" and not orig.get("owner_name") and not orig.get("make"))
        or (doc.doc_type == "DRIVING_LICENCE" and not orig.get("licence_number") and not orig.get("holder_name"))
        or (doc.doc_type == "INSURANCE" and not orig.get("policy_number"))
        or (doc.doc_type == "FITNESS" and not orig.get("validity_date"))
        or (doc.doc_type == "PERMIT" and not orig.get("permit_type"))
    ):
        parsed_extra = parse_structured_fields(
            doc.doc_type,
            doc.raw_text.splitlines(),
            "" if doc.doc_type == "DRIVING_LICENCE" else (orig.get("registration_number") or ""),
        )
        orig = {**parsed_extra, **{k: v for k, v in orig.items() if v}}
    if doc.doc_type == "DRIVING_LICENCE":
        orig.pop("registration_number", None)
        corr.pop("registration_number", None)
    effective = {**orig, **{k: v for k, v in corr.items() if v is not None and v != ""}}
    try:
        pbox = json.loads(doc.plate_box_json) if doc.plate_box_json else None
    except Exception:
        pbox = None
    return {
        "id": doc.id,
        "inspection_id": doc.inspection_id,
        "vehicle_id": doc.vehicle_id,
        "doc_type": doc.doc_type,
        "status": doc.status,
        "na_reason": doc.na_reason,
        "file_name": doc.file_name,
        "storage_url": doc.storage_url,
        "mime_type": doc.mime_type,
        "ocr_engine": doc.ocr_engine,
        "confidence": doc.confidence,
        "raw_text": doc.raw_text,
        "plate_box": pbox,
        "verification_status": doc.verification_status,
        "file_hash": doc.file_hash,
        "processing_status": doc.processing_status or "COMPLETED",
        "ocr_ms": round(float(doc.ocr_ms or 0.0), 1),
        "upload_ms": round(float(doc.upload_ms or 0.0), 1),
        "cache_hit": bool(doc.cache_hit),
        "error_message": doc.error_message or "",
        "original_fields": orig,
        "corrected_fields": corr,
        "effective_fields": effective,
        "is_officer_corrected": bool(ext.is_officer_corrected) if ext else False,
        "corrected_by": ext.corrected_by if ext else None,
        "corrected_at": iso_utc(ext.corrected_at) if ext else None,
        "uploaded_by": doc.uploaded_by,
        "created_at": iso_utc(doc.created_at),
    }


MAX_FAST_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB cap after client compression
ALLOWED_DOC_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".pdf"}


async def _background_reg_ocr_task(
    doc_id: str, file_path: Path, doc_type: str, mime_type: str, file_hash: str
) -> None:
    """Runs registration-number-only OCR off the event loop and commits result safely under write lock."""
    try:
        file_bytes = file_path.read_bytes()
        res = await run_reg_only_ocr_async(file_bytes, doc_type, mime_type, file_hash=file_hash)
    except Exception as exc:
        res = {"success": False, "error": str(exc), "ocr_ms": 0.0, "cache_hit": False}

    async with get_db_write_lock():
        db = SessionLocal()
        try:
            doc = db.query(ScannedDocument).filter(ScannedDocument.id == doc_id).first()
            ext = db.query(DocumentExtraction).filter(DocumentExtraction.document_id == doc_id).first()
            if not doc:
                return
            if res.get("success"):
                reg = res.get("registration_number", "")
                fields = dict(res.get("extracted_fields") or {})
                if doc_type == "DRIVING_LICENCE":
                    fields.pop("registration_number", None)
                elif "registration_number" not in fields:
                    fields["registration_number"] = reg
                if doc_type == "NUMBER_PLATE" and "-" in reg:
                    parts = reg.split("-")
                    fields["state_code"] = parts[0] if len(parts) > 0 else ""
                    fields["rto_code"] = parts[1] if len(parts) > 1 else ""
                    fields["sequence"] = "-".join(parts[2:]) if len(parts) > 2 else ""
                doc.ocr_engine = res.get("ocr_engine", "rapidocr_reg_only")
                doc.confidence = float(res.get("confidence", 0.0))
                doc.raw_text = res.get("raw_text", "")
                doc.plate_box_json = json.dumps(res.get("plate_box"))
                doc.ocr_ms = float(res.get("ocr_ms", 0.0))
                doc.cache_hit = bool(res.get("cache_hit", False))
                doc.processing_status = "COMPLETED"
                doc.error_message = ""
                if ext:
                    ext.extracted_fields_json = json.dumps(fields)
            else:
                doc.processing_status = "FAILED"
                doc.error_message = res.get("error", "OCR extraction failed.")
                doc.ocr_ms = float(res.get("ocr_ms", 0.0))
            db.commit()
        except Exception:
            db.rollback()
        finally:
            db.close()


@router.get("/check-hash/{file_hash}")
def check_cached_hash(
    file_hash: str,
    current_user: User = Depends(get_current_user),
):
    """Lightweight pre-flight check so frontend knows if OCR result is already cached."""
    cached = lookup_cache(file_hash.lower())
    return {"cached": cached is not None, "file_hash": file_hash.lower(), "result": cached}


@router.post("/scan-fast", status_code=202)
async def scan_document_fast(
    file: UploadFile = File(...),
    doc_type: str = Form(...),
    inspection_id: Optional[str] = Form(default=None),
    vehicle_id: Optional[str] = Form(default=None),
    file_hash_hint: Optional[str] = Form(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Fast non-blocking upload endpoint for the Unified Vehicle Document Verification Scanner:
    - Streams file to disk (max 10 MB) and measures upload_ms
    - Uses SHA-256 content hash to hit ocr_cache immediately (<10 ms) & skip duplicate OCR
    - Dispatches registration-number-only OCR to a bounded background ThreadPoolExecutor
    - Cleans up files cleanly on validation errors
    """
    t_start = time.perf_counter()
    dt = doc_type.strip().upper()
    if dt not in DOC_TYPES:
        raise HTTPException(status_code=400, detail=f"Invalid doc_type. Must be one of {DOC_TYPES}")

    orig_name = Path(file.filename or f"{dt.lower()}.webp").name
    ext_suffix = Path(orig_name).suffix.lower() or ".webp"
    if ext_suffix not in ALLOWED_DOC_EXTS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file format '{ext_suffix}'. Allowed: JPG, JPEG, PNG, WEBP, PDF.",
        )

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Empty file uploaded.")
    if len(content) > MAX_FAST_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File too large ({len(content)/(1024*1024):.1f} MB). Maximum allowed size is 10 MB.",
        )

    fhash = compute_sha256(content)
    stored_path: Optional[Path] = None
    tmp_path: Optional[Path] = None

    try:
        # Write bytes to disk outside DB lock so all 6 uploads stream in parallel!
        tmp_path = UPLOADS_DIR / f"tmp_{fhash[:12]}_{uuid.uuid4().hex[:8]}{ext_suffix}"
        tmp_path.write_bytes(content)
        upload_ms = round((time.perf_counter() - t_start) * 1000.0, 1)

        cached = lookup_cache(fhash)
        now = datetime.now(timezone.utc)
        iid = inspection_id.strip().upper() if inspection_id else None
        vid = vehicle_id.strip().upper() if vehicle_id else None

        # Serialize only the fast SQLite ID allocation & insert to prevent concurrent collisions/locks
        async with get_db_write_lock():
            dup = (
                db.query(ScannedDocument)
                .filter(ScannedDocument.file_hash == fhash, ScannedDocument.doc_type == dt)
                .order_by(ScannedDocument.created_at.desc())
                .first()
            )
            if dup and dup.processing_status == "COMPLETED":
                if tmp_path.exists():
                    tmp_path.unlink()
                    tmp_path = None
                ext = db.query(DocumentExtraction).filter(DocumentExtraction.document_id == dup.id).first()
                payload = _serialize_doc(dup, ext)
                payload["cache_hit"] = True
                payload["duplicate_reused"] = True
                payload["ocr_ms"] = 0.0
                payload["upload_ms"] = upload_ms
                return {"document": payload, "message": "Duplicate detected — reused cached OCR result."}

            doc_id = _next_id(db, ScannedDocument, "DOC", 4)
            stored_name = f"{doc_id}_{fhash[:12]}{ext_suffix}"
            stored_path = UPLOADS_DIR / stored_name
            tmp_path.replace(stored_path)
            tmp_path = None

            if cached is not None:
                reg = cached.get("registration_number", "")
                fields = dict(cached.get("extracted_fields") or {})
                if dt == "DRIVING_LICENCE":
                    fields.pop("registration_number", None)
                elif "registration_number" not in fields:
                    fields["registration_number"] = reg
                doc = ScannedDocument(
                    id=doc_id,
                    inspection_id=iid,
                    vehicle_id=vid,
                    doc_type=dt,
                    status="SCANNED",
                    file_name=orig_name,
                    stored_name=stored_name,
                    storage_url=f"/uploads/{stored_name}",
                    mime_type=file.content_type or "image/webp",
                    ocr_engine=cached.get("ocr_engine", "rapidocr_reg_only"),
                    confidence=float(cached.get("confidence", 0.0)),
                    raw_text=cached.get("raw_text", ""),
                    plate_box_json=json.dumps(cached.get("plate_box")),
                    verification_status="DOCUMENT_VERIFICATION_PENDING",
                    file_hash=fhash,
                    processing_status="COMPLETED",
                    ocr_ms=0.5,
                    upload_ms=upload_ms,
                    cache_hit=True,
                    uploaded_by=current_user.full_name,
                    uploaded_by_username=current_user.username,
                    created_at=now,
                )
                db.add(doc)
                db.flush()
                ext = DocumentExtraction(
                    document_id=doc_id,
                    inspection_id=iid,
                    doc_type=dt,
                    extracted_fields_json=json.dumps(fields),
                    corrected_fields_json="{}",
                    is_officer_corrected=False,
                    created_at=now,
                )
                db.add(ext)
                db.commit()
                db.refresh(doc)
                db.refresh(ext)
                return {
                    "document": _serialize_doc(doc, ext),
                    "message": "Instant cache hit — registration number retrieved without re-running OCR.",
                }

            # Not cached yet: save row as PROCESSING and spawn async OCR task immediately
            doc = ScannedDocument(
                id=doc_id,
                inspection_id=iid,
                vehicle_id=vid,
                doc_type=dt,
                status="SCANNED",
                file_name=orig_name,
                stored_name=stored_name,
                storage_url=f"/uploads/{stored_name}",
                mime_type=file.content_type or "image/webp",
                ocr_engine="rapidocr_reg_only",
                confidence=0.0,
                raw_text="",
                plate_box_json="null",
                verification_status="DOCUMENT_VERIFICATION_PENDING",
                file_hash=fhash,
                processing_status="PROCESSING",
                ocr_ms=0.0,
                upload_ms=upload_ms,
                cache_hit=False,
                uploaded_by=current_user.full_name,
                uploaded_by_username=current_user.username,
                created_at=now,
            )
            db.add(doc)
            db.flush()
            ext = DocumentExtraction(
                document_id=doc_id,
                inspection_id=iid,
                doc_type=dt,
                extracted_fields_json="{}",
                corrected_fields_json="{}",
                is_officer_corrected=False,
                created_at=now,
            )
            db.add(ext)
            db.commit()
            db.refresh(doc)
            db.refresh(ext)

        asyncio.create_task(
            _background_reg_ocr_task(doc_id, stored_path, dt, file.content_type or "", fhash)
        )
        return {
            "document": _serialize_doc(doc, ext),
            "message": "Uploaded — OCR processing in background.",
        }
    except Exception:
        db.rollback()
        for p in (tmp_path, stored_path):
            if p and p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass
        raise


class BatchStatusRequest(BaseModel):
    document_ids: List[str] = Field(default_factory=list)


@router.post("/status/batch")
def get_batch_document_status(
    payload: BatchStatusRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Single lightweight request to poll OCR status for all 6 documents at once."""
    if not payload.document_ids:
        return {"documents": []}
    ids = [d.upper() for d in payload.document_ids[:20]]
    docs = db.query(ScannedDocument).filter(ScannedDocument.id.in_(ids)).all()
    exts = {
        e.document_id: e
        for e in db.query(DocumentExtraction).filter(DocumentExtraction.document_id.in_(ids)).all()
    }
    return {"documents": [_serialize_doc(d, exts.get(d.id)) for d in docs]}


@router.post("/scan")
async def scan_document(
    file: UploadFile = File(...),
    doc_type: str = Form(...),
    inspection_id: Optional[str] = Form(default=None),
    vehicle_id: Optional[str] = Form(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    dt = doc_type.strip().upper()
    if dt not in DOC_TYPES:
        raise HTTPException(status_code=400, detail=f"Invalid doc_type. Must be one of {DOC_TYPES}")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Empty file uploaded.")
    if len(content) > 20 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Document must be under 20 MB.")

    orig_name = Path(file.filename or f"{dt.lower()}.jpg").name
    ext_suffix = Path(orig_name).suffix.lower() or ".jpg"
    doc_id = _next_id(db, ScannedDocument, "DOC", 4)
    stored_name = f"{doc_id}_{uuid.uuid4().hex[:8]}{ext_suffix}"
    (UPLOADS_DIR / stored_name).write_bytes(content)

    ocr_res = run_document_ocr(dt, content, file.content_type or "")
    now = datetime.now(timezone.utc)

    iid = inspection_id.strip().upper() if inspection_id else None
    vid = vehicle_id.strip().upper() if vehicle_id else None

    doc = ScannedDocument(
        id=doc_id,
        inspection_id=iid,
        vehicle_id=vid,
        doc_type=dt,
        status="SCANNED",
        file_name=orig_name,
        stored_name=stored_name,
        storage_url=f"/uploads/{stored_name}",
        mime_type=file.content_type or "application/octet-stream",
        ocr_engine=ocr_res["ocr_engine"],
        confidence=ocr_res["confidence"],
        raw_text=ocr_res["raw_text"],
        plate_box_json=json.dumps(ocr_res["plate_box"]),
        verification_status="DOCUMENT_VERIFICATION_PENDING",
        uploaded_by=current_user.full_name,
        uploaded_by_username=current_user.username,
        created_at=now,
    )
    db.add(doc)
    db.flush()

    extraction = DocumentExtraction(
        document_id=doc_id,
        inspection_id=iid,
        doc_type=dt,
        extracted_fields_json=json.dumps(ocr_res["extracted_fields"]),
        corrected_fields_json="{}",
        is_officer_corrected=False,
        created_at=now,
    )
    db.add(extraction)
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="DOCUMENT_SCANNED",
            entity_type="DOCUMENT",
            entity_id=doc_id,
            details=f"Scanned {dt} ({orig_name}) via {ocr_res['ocr_engine']} conf={ocr_res['confidence']}%.",
            created_at=now,
        )
    )
    if vid and db.query(Vehicle).filter(Vehicle.id == vid).first():
        db.add(
            VehicleHistory(
                vehicle_id=vid,
                inspection_id=iid,
                event_type="DOCUMENT_SCANNED",
                title=f"{dt.replace('_', ' ').title()} Scanned ({doc_id})",
                description=f"OCR confidence {ocr_res['confidence']}%. Status: DOCUMENT VERIFICATION PENDING.",
                officer_name=current_user.full_name,
                created_at=now,
            )
        )
    db.commit()
    db.refresh(doc)
    db.refresh(extraction)

    return {"document": _serialize_doc(doc, extraction), "message": ocr_res["message"]}


class MarkDocNARequest(BaseModel):
    doc_type: str
    status: str = Field(..., pattern="^(NOT_APPLICABLE|UNAVAILABLE)$")
    reason: str = Field(..., min_length=3, max_length=400)
    inspection_id: Optional[str] = None
    vehicle_id: Optional[str] = None


@router.post("/mark-status")
def mark_document_status(
    payload: MarkDocNARequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    dt = payload.doc_type.strip().upper()
    if dt not in DOC_TYPES:
        raise HTTPException(status_code=400, detail=f"Invalid doc_type. Must be one of {DOC_TYPES}")

    doc_id = _next_id(db, ScannedDocument, "DOC", 4)
    now = datetime.now(timezone.utc)
    doc = ScannedDocument(
        id=doc_id,
        inspection_id=payload.inspection_id.upper() if payload.inspection_id else None,
        vehicle_id=payload.vehicle_id.upper() if payload.vehicle_id else None,
        doc_type=dt,
        status=payload.status,
        na_reason=payload.reason.strip(),
        ocr_engine="none",
        confidence=0.0,
        verification_status="UNABLE_TO_VERIFY" if payload.status == "UNAVAILABLE" else "OFFICER_REVIEWED",
        uploaded_by=current_user.full_name,
        uploaded_by_username=current_user.username,
        created_at=now,
    )
    db.add(doc)
    db.flush()
    ext = DocumentExtraction(
        document_id=doc_id,
        inspection_id=doc.inspection_id,
        doc_type=dt,
        extracted_fields_json="{}",
        corrected_fields_json="{}",
        is_officer_corrected=False,
        created_at=now,
    )
    db.add(ext)
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="DOCUMENT_MARKED_STATUS",
            entity_type="DOCUMENT",
            entity_id=doc_id,
            details=f"Marked {dt} as {payload.status}. Reason: {payload.reason.strip()}",
            created_at=now,
        )
    )
    # Centralize remark & route UNAVAILABLE required docs as review flag in Temporary Seizure & Goods (NOT auto-seized)
    linked_v = db.query(Vehicle).filter(Vehicle.id == doc.vehicle_id).first() if doc.vehicle_id else None
    reg_disp = linked_v.registration_number if linked_v else ""
    db.add(
        OfficerRemark(
            vehicle_id=doc.vehicle_id,
            registration_number=reg_disp,
            inspection_id=doc.inspection_id,
            source_module="DOCUMENT_VERIFICATION",
            remark_text=f"{dt.replace('_', ' ')} marked {payload.status}: {payload.reason.strip()}",
            officer_name=current_user.full_name,
            officer_username=current_user.username,
            created_at=now,
        )
    )
    if payload.status == "UNAVAILABLE" and dt in ("RC", "INSURANCE", "FITNESS", "PERMIT"):
        from .workflow_router import create_linked_review_case
        create_linked_review_case(
            db=db,
            current_user=current_user,
            vehicle=linked_v,
            registration_number=reg_disp,
            source_module="DOCUMENT_VERIFICATION",
            flag_category="MISSING_DOCUMENT",
            reason=f"{dt.replace('_', ' ')} marked unavailable: {payload.reason.strip()}",
            officer_remarks=payload.reason.strip(),
            inspection_id=doc.inspection_id,
            document_id=doc_id,
            requested_action="FURTHER_INSPECTION",
            review_status="DOCUMENT VERIFICATION PENDING",
        )
    db.commit()
    return {"document": _serialize_doc(doc, ext)}


class CorrectDocRequest(BaseModel):
    corrected_fields: Dict[str, str]
    note: Optional[str] = ""


@router.put("/{document_id}/correct")
def correct_document_extraction(
    document_id: str,
    payload: CorrectDocRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = db.query(ScannedDocument).filter(ScannedDocument.id == document_id.upper()).first()
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document {document_id} not found.")
    ext = db.query(DocumentExtraction).filter(DocumentExtraction.document_id == doc.id).first()
    if not ext:
        raise HTTPException(status_code=404, detail="Extraction record not found.")

    now = datetime.now(timezone.utc)
    ext.corrected_fields_json = json.dumps(payload.corrected_fields)
    ext.is_officer_corrected = True
    ext.corrected_by = f"{current_user.full_name} ({current_user.username})"
    ext.corrected_at = now
    doc.verification_status = "OFFICER_REVIEWED"

    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="OCR_CORRECTION",
            entity_type="DOCUMENT",
            entity_id=doc.id,
            details=f"Officer corrected OCR fields on {doc.doc_type}. Note: {payload.note or 'Manual review adjustment.'}",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(doc)
    db.refresh(ext)
    return {"document": _serialize_doc(doc, ext)}


@router.get("")
def list_documents(
    inspection_id: Optional[str] = Query(default=None),
    vehicle_id: Optional[str] = Query(default=None),
    doc_type: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(ScannedDocument).order_by(ScannedDocument.created_at.desc())
    if inspection_id:
        q = q.filter(ScannedDocument.inspection_id == inspection_id.upper())
    if vehicle_id:
        q = q.filter(ScannedDocument.vehicle_id == vehicle_id.upper())
    if doc_type and doc_type.upper() != "ALL":
        q = q.filter(ScannedDocument.doc_type == doc_type.upper())
    docs = q.limit(100).all()
    out = []
    for d in docs:
        ext = db.query(DocumentExtraction).filter(DocumentExtraction.document_id == d.id).first()
        out.append(_serialize_doc(d, ext))
    return {"documents": out, "count": len(out)}


class CompareDocsRequest(BaseModel):
    inspection_id: Optional[str] = None
    vehicle_id: Optional[str] = None
    document_ids: List[str] = Field(default_factory=list)


@router.post("/compare")
async def compare_documents(
    payload: CompareDocsRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.document_ids:
        docs = (
            db.query(ScannedDocument)
            .filter(ScannedDocument.id.in_([d.upper() for d in payload.document_ids]))
            .order_by(ScannedDocument.created_at.asc())
            .all()
        )
    elif payload.inspection_id:
        docs = (
            db.query(ScannedDocument)
            .filter(ScannedDocument.inspection_id == payload.inspection_id.upper())
            .order_by(ScannedDocument.created_at.asc())
            .all()
        )
    elif payload.vehicle_id:
        docs = (
            db.query(ScannedDocument)
            .filter(ScannedDocument.vehicle_id == payload.vehicle_id.upper())
            .order_by(ScannedDocument.created_at.asc())
            .all()
        )
    else:
        docs = []

    docs_by_type: Dict[str, dict] = {}
    for d in docs:
        ext = db.query(DocumentExtraction).filter(DocumentExtraction.document_id == d.id).first()
        docs_by_type[d.doc_type] = _serialize_doc(d, ext)

    reg_rows = db.query(Vehicle.id, Vehicle.registration_number).all()
    comparison = compare_inspection_documents(docs_by_type, reg_rows)

    now = datetime.now(timezone.utc)
    ver = DocumentVerification(
        inspection_id=payload.inspection_id.upper() if payload.inspection_id else None,
        vehicle_id=payload.vehicle_id.upper() if payload.vehicle_id else None,
        overall_status=comparison["overall_status"],
        issues_json=json.dumps(comparison["issues"]),
        missing_docs_json=json.dumps(comparison["missing_docs"]),
        matched_checks_json=json.dumps(comparison["matched_checks"]),
        verified_by=current_user.full_name,
        created_at=now,
    )
    db.add(ver)

    if payload.inspection_id:
        ins = db.query(Inspection).filter(Inspection.id == payload.inspection_id.upper()).first()
        if ins:
            ins.has_discrepancy = comparison["overall_status"] == "INCONSISTENT"
            ins.missing_docs_count = len(comparison["missing_docs"])
            ins.document_status = (
                "DISCREPANCY"
                if comparison["overall_status"] == "INCONSISTENT"
                else "PENDING"
                if comparison["overall_status"] == "PENDING"
                else "VERIFIED"
            )

    if comparison["overall_status"] == "INCONSISTENT":
        from ..push_service import dispatch_dual_notification

        issue_msg = comparison["issues"][0]["message"] if comparison["issues"] else "Mismatch detected during OCR comparison."
        dispatch_dual_notification(
            db,
            event_id=f"DOC-MISMATCH-{payload.inspection_id or payload.vehicle_id or int(now.timestamp())}",
            check_post_id=None,
            title="DOCUMENT VERIFICATION MISMATCH",
            body=f"Vehicle/Ref: {payload.vehicle_id or payload.inspection_id or 'Pending'}\nReason: {issue_msg}",
            notification_type="DOCUMENT_INCONSISTENCY",
            priority="WARNING",
            severity="CRITICAL",
            entity_type="INSPECTION" if payload.inspection_id else "VEHICLE",
            entity_id=payload.inspection_id or payload.vehicle_id or "",
            created_by=current_user.full_name,
        )
    db.commit()

    if comparison["overall_status"] == "INCONSISTENT":
        await request.app.state.simulator.broadcast_snapshot("document_discrepancy")

    return {"verification": comparison, "documents_by_type": docs_by_type}


class UnifiedVerifySessionRequest(BaseModel):
    document_ids: List[str] = Field(default_factory=list)
    vehicle_id: Optional[str] = None
    inspection_id: Optional[str] = None


def _norm_reg_cmp(val: Optional[str]) -> str:
    import re as _re
    return _re.sub(r"[^A-Z0-9]", "", str(val or "").upper())


def _extract_registration_bundle(docs_by_type: Dict[str, dict]) -> dict:
    """
    Strictly map extracted OCR fields for Register New Vehicle:
    - RC fields ONLY -> registration_number, rc_owner_name, vehicle_category, vehicle_make,
                        vehicle_model, vehicle_colour, description
    - DL fields ONLY -> driver_name, driving_licence_number, driver_dob, driver_address,
                        driver_contact_number, licence_validity
    - NEVER uses RC owner name as driver_name!
    - NEVER treats Driving Licence number as a vehicle registration number!
    - Includes structured insurance_details, fitness_details, permit_details.
    """
    rc = (docs_by_type.get("RC", {}).get("effective_fields") or {}) if docs_by_type.get("RC") else {}
    dl = (docs_by_type.get("DRIVING_LICENCE", {}).get("effective_fields") or {}) if docs_by_type.get("DRIVING_LICENCE") else {}
    ins = (docs_by_type.get("INSURANCE", {}).get("effective_fields") or {}) if docs_by_type.get("INSURANCE") else {}
    fit = (docs_by_type.get("FITNESS", {}).get("effective_fields") or {}) if docs_by_type.get("FITNESS") else {}
    perm = (docs_by_type.get("PERMIT", {}).get("effective_fields") or {}) if docs_by_type.get("PERMIT") else {}

    reg_numbers = {}
    for dt in ("RC", "NUMBER_PLATE", "FITNESS", "INSURANCE", "PERMIT"):
        d = docs_by_type.get(dt)
        reg_numbers[dt] = (
            ((d.get("effective_fields") or {}).get("registration_number", "") or "").strip().upper()
            if (d and d.get("status") == "SCANNED")
            else ""
        )

    primary_reg = reg_numbers.get("RC", "")

    extracted = {
        # Explicit schema-aligned keys
        "vehicle_registration_number": primary_reg,
        "rc_owner_name": (rc.get("owner_name") or "").strip(),
        "vehicle_category": (rc.get("category") or "").strip(),
        "vehicle_make": (rc.get("make") or "").strip(),
        "vehicle_model": (rc.get("model") or "").strip(),
        "vehicle_colour": (rc.get("color_desc") or "").strip(),
        "description": (rc.get("description") or "").strip(),
        "driver_name": (dl.get("holder_name") or "").strip(),
        "driving_licence_number": (dl.get("licence_number") or "").strip(),
        "driver_dob": (dl.get("date_of_birth") or "").strip(),
        "driver_address": (dl.get("address") or "").strip(),
        "driver_contact_number": (dl.get("contact_number") or "").strip(),
        "licence_validity": (dl.get("validity") or "").strip(),
        # Backwards-compatible aliases
        "registration_number": primary_reg,
        "category": (rc.get("category") or "").strip(),
        "make": (rc.get("make") or "").strip(),
        "model": (rc.get("model") or "").strip(),
        "color_desc": (rc.get("color_desc") or "").strip(),
        "owner_name": (rc.get("owner_name") or "").strip(),
        "driver_license": (dl.get("licence_number") or "").strip(),
        "driver_contact": (dl.get("contact_number") or "").strip(),
    }

    insurance_details = {
        "registration_number": reg_numbers.get("INSURANCE", ""),
        "insurer_name": (ins.get("insurer_name") or "").strip(),
        "policy_number": (ins.get("policy_number") or "").strip(),
        "policy_type": (ins.get("policy_type") or "").strip(),
        "make_model": (ins.get("make_model") or "").strip(),
        "start_date": (ins.get("start_date") or "").strip(),
        "expiry_date": (ins.get("expiry_date") or "").strip(),
    }
    fitness_details = {
        "registration_number": reg_numbers.get("FITNESS", ""),
        "certificate_number": (fit.get("certificate_number") or "").strip(),
        "vehicle_class": (fit.get("vehicle_class") or "").strip(),
        "inspection_date": (fit.get("inspection_date") or "").strip(),
        "validity_date": (fit.get("validity_date") or "").strip(),
        "fitness_status": (fit.get("fitness_status") or "").strip(),
    }
    permit_details = {
        "registration_number": reg_numbers.get("PERMIT", ""),
        "permit_number": (perm.get("permit_number") or "").strip(),
        "permit_type": (perm.get("permit_type") or "").strip(),
        "valid_from": (perm.get("valid_from") or "").strip(),
        "validity": (perm.get("validity") or "").strip(),
        "area": (perm.get("area") or "").strip(),
    }
    return {
        "extracted": extracted,
        "reg_numbers": reg_numbers,
        "insurance_details": insurance_details,
        "fitness_details": fitness_details,
        "permit_details": permit_details,
    }


def _compute_unified_statuses(docs_by_type: Dict[str, dict], comparison: dict) -> Dict[str, str]:
    """
    Map comparison results using RC registration number as the reference onto:
      - VERIFIED
      - MISMATCH
      - MANUAL VERIFICATION REQUIRED
      - NOT APPLICABLE
      - MISSING
      - EXPIRED
    IMPORTANT: Driving Licence normally has NO vehicle registration number -> NOT APPLICABLE.
    """
    status_map: Dict[str, str] = {}
    issues = comparison.get("issues", [])

    rc_doc = docs_by_type.get("RC")
    rc_reg_raw = (
        (rc_doc.get("effective_fields") or {}).get("registration_number", "")
        if (rc_doc and rc_doc.get("status") == "SCANNED")
        else ""
    )
    rc_norm = _norm_reg_cmp(rc_reg_raw)

    for dt in DOC_TYPES:
        d = docs_by_type.get(dt)
        if not d or d.get("status") == "UNAVAILABLE":
            status_map[dt] = "MISSING"
            continue
        if d.get("status") == "NOT_APPLICABLE":
            status_map[dt] = "NOT APPLICABLE"
            continue
        if d.get("processing_status") == "FAILED":
            status_map[dt] = "MANUAL VERIFICATION REQUIRED"
            continue

        dt_issues = [i for i in issues if i.get("doc_type") == dt]
        if any(i["code"].startswith("EXPIRED_") for i in dt_issues):
            status_map[dt] = "EXPIRED"
            continue

        if dt == "DRIVING_LICENCE":
            # Driving Licence does NOT normally contain a vehicle registration number
            status_map[dt] = "NOT APPLICABLE"
            continue

        doc_reg_norm = _norm_reg_cmp((d.get("effective_fields") or {}).get("registration_number", ""))
        if not doc_reg_norm:
            status_map[dt] = "MANUAL VERIFICATION REQUIRED"
        elif rc_norm and dt != "RC" and doc_reg_norm != rc_norm:
            status_map[dt] = "MISMATCH"
        elif not rc_norm and any(i["code"] == "REGISTRATION_MISMATCH" for i in issues):
            status_map[dt] = "MISMATCH"
        else:
            status_map[dt] = "VERIFIED"
    return status_map


def _serialize_draft(draft: VehicleRegistrationDraft, db: Session) -> dict:
    try:
        doc_ids = json.loads(draft.document_ids_json or "[]")
    except Exception:
        doc_ids = []
    docs = (
        db.query(ScannedDocument).filter(ScannedDocument.id.in_(doc_ids)).order_by(ScannedDocument.created_at.asc()).all()
        if doc_ids
        else []
    )
    exts = (
        {e.document_id: e for e in db.query(DocumentExtraction).filter(DocumentExtraction.document_id.in_(doc_ids)).all()}
        if doc_ids
        else {}
    )
    serialized_docs = [_serialize_doc(d, exts.get(d.id)) for d in docs]
    docs_by_type = {sd["doc_type"]: sd for sd in serialized_docs}

    # Build enriched view IN MEMORY from documents (never corrupts stored draft row!)
    bundle = _extract_registration_bundle(docs_by_type)
    stored_ef = json.loads(draft.extracted_fields_json or "{}")
    merged_ef = {**bundle["extracted"], **{k: v for k, v in stored_ef.items() if v}}
    # Always ensure DL registration status displays NOT APPLICABLE when no vehicle reg is on DL
    doc_statuses = json.loads(draft.doc_statuses_json or "{}")
    if docs_by_type.get("DRIVING_LICENCE") and docs_by_type["DRIVING_LICENCE"].get("status") == "SCANNED":
        doc_statuses["DRIVING_LICENCE"] = "NOT APPLICABLE"

    ins_details = json.loads(draft.insurance_details_json or "{}") or bundle["insurance_details"]
    fit_details = json.loads(draft.fitness_details_json or "{}") or bundle["fitness_details"]
    perm_details = json.loads(draft.permit_details_json or "{}") or bundle["permit_details"]

    # Prefer explicit stored columns when populated, otherwise enriched bundle values
    rc_reg = draft.rc_registration_number or merged_ef.get("vehicle_registration_number", "")
    rc_owner = (draft.rc_owner_name or "") or merged_ef.get("rc_owner_name", "")
    veh_cat = (draft.vehicle_category or "") or merged_ef.get("vehicle_category", "")
    veh_make = (draft.vehicle_make or "") or merged_ef.get("vehicle_make", "")
    veh_model = (draft.vehicle_model or "") or merged_ef.get("vehicle_model", "")
    veh_col = (draft.vehicle_colour or "") or merged_ef.get("vehicle_colour", "")
    drv_name = (draft.driver_name or "") or merged_ef.get("driver_name", "")
    drv_dl = (draft.driving_licence_number or "") or merged_ef.get("driving_licence_number", "")
    drv_dob = (draft.driver_dob or "") or merged_ef.get("driver_dob", "")
    drv_addr = (draft.driver_address or "") or merged_ef.get("driver_address", "")
    drv_contact = (draft.driver_contact_number or "") or merged_ef.get("driver_contact_number", "")

    return {
        "id": draft.id,
        "verification_session_id": draft.verification_session_id,
        "officer_username": draft.officer_username,
        "officer_name": draft.officer_name,
        "status": draft.status,
        # Explicit top-level properties requested
        "rc_registration_number": rc_reg,
        "vehicle_registration_number": rc_reg,
        "rc_owner_name": rc_owner,
        "vehicle_category": veh_cat,
        "vehicle_make": veh_make,
        "vehicle_model": veh_model,
        "vehicle_colour": veh_col,
        "driver_name": drv_name,
        "driving_licence_number": drv_dl,
        "driver_dob": drv_dob,
        "driver_address": drv_addr,
        "driver_contact_number": drv_contact,
        "insurance_details": ins_details,
        "fitness_details": fit_details,
        "permit_details": perm_details,
        "document_ids": doc_ids,
        "doc_statuses": doc_statuses,
        "reg_numbers": bundle["reg_numbers"],
        "extracted_fields": merged_ef,
        "overall_status": draft.overall_status,
        "can_proceed_registration": bool(draft.can_proceed_registration),
        "override_reason": draft.override_reason or "",
        "registered_vehicle_id": draft.registered_vehicle_id,
        "registered_inspection_id": draft.registered_inspection_id,
        "documents": serialized_docs,
        "created_at": iso_utc(draft.created_at),
        "updated_at": iso_utc(draft.updated_at),
        "registered_at": iso_utc(draft.registered_at),
    }


def _upsert_pending_draft(
    db: Session,
    current_user: User,
    document_ids: List[str],
    docs_by_type: Dict[str, dict],
    doc_statuses: Dict[str, str],
    overall_status: str,
    can_proceed: bool,
    verification_session_id: Optional[str] = None,
    override_reason: str = "",
) -> VehicleRegistrationDraft:
    bundle = _extract_registration_bundle(docs_by_type)
    ef = bundle["extracted"]
    now = datetime.now(timezone.utc)
    draft = (
        db.query(VehicleRegistrationDraft)
        .filter(
            VehicleRegistrationDraft.officer_username == current_user.username,
            VehicleRegistrationDraft.status == "PENDING",
        )
        .order_by(VehicleRegistrationDraft.updated_at.desc())
        .first()
    )
    if not draft:
        year = now.strftime("%Y")
        draft_id = _next_id(db, VehicleRegistrationDraft, f"DRF-{year}", 4)
        draft = VehicleRegistrationDraft(
            id=draft_id,
            officer_id=current_user.id,
            officer_username=current_user.username,
            officer_name=current_user.full_name,
            status="PENDING",
            created_at=now,
        )
        db.add(draft)

    draft.verification_session_id = verification_session_id or draft.verification_session_id
    draft.rc_registration_number = ef.get("vehicle_registration_number", "")
    draft.rc_owner_name = ef.get("rc_owner_name", "")
    draft.vehicle_category = ef.get("vehicle_category", "")
    draft.vehicle_make = ef.get("vehicle_make", "")
    draft.vehicle_model = ef.get("vehicle_model", "")
    draft.vehicle_colour = ef.get("vehicle_colour", "")
    draft.driver_name = ef.get("driver_name", "")
    draft.driving_licence_number = ef.get("driving_licence_number", "")
    draft.driver_dob = ef.get("driver_dob", "")
    draft.driver_address = ef.get("driver_address", "")
    draft.driver_contact_number = ef.get("driver_contact_number", "")
    draft.insurance_details_json = json.dumps(bundle["insurance_details"])
    draft.fitness_details_json = json.dumps(bundle["fitness_details"])
    draft.permit_details_json = json.dumps(bundle["permit_details"])
    draft.document_ids_json = json.dumps(document_ids)
    draft.doc_statuses_json = json.dumps(doc_statuses)
    draft.reg_numbers_json = json.dumps(bundle["reg_numbers"])
    draft.extracted_fields_json = json.dumps(ef)
    draft.overall_status = overall_status
    draft.can_proceed_registration = bool(can_proceed)
    if override_reason:
        draft.override_reason = override_reason
    draft.updated_at = now
    db.flush()
    return draft


@router.post("/drafts")
def save_registration_draft(
    payload: UnifiedVerifySessionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Save/update pending vehicle registration draft from scanned documents (auto-persisted in SQLite)."""
    ids = [d.upper() for d in payload.document_ids if d]
    docs = (
        db.query(ScannedDocument)
        .filter(ScannedDocument.id.in_(ids))
        .order_by(ScannedDocument.created_at.asc())
        .all()
        if ids
        else []
    )
    docs_by_type: Dict[str, dict] = {}
    for d in docs:
        ext = db.query(DocumentExtraction).filter(DocumentExtraction.document_id == d.id).first()
        docs_by_type[d.doc_type] = _serialize_doc(d, ext)

    reg_rows = db.query(Vehicle.id, Vehicle.registration_number).all()
    comparison = compare_inspection_documents(docs_by_type, reg_rows)
    doc_statuses = _compute_unified_statuses(docs_by_type, comparison)
    has_blocking = any(
        st in ("EXPIRED", "MISMATCH", "MISSING")
        for dt, st in doc_statuses.items()
        if dt in ("RC", "DRIVING_LICENCE", "INSURANCE", "NUMBER_PLATE")
    )
    draft = _upsert_pending_draft(
        db=db,
        current_user=current_user,
        document_ids=[d.id for d in docs],
        docs_by_type=docs_by_type,
        doc_statuses=doc_statuses,
        overall_status=comparison["overall_status"],
        can_proceed=not has_blocking,
    )
    db.commit()
    db.refresh(draft)
    return {"draft": _serialize_draft(draft, db)}


@router.get("/drafts/pending")
def get_pending_draft(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Fetch the current officer's pending registration draft (survives refresh & navigation)."""
    draft = (
        db.query(VehicleRegistrationDraft)
        .filter(
            VehicleRegistrationDraft.officer_username == current_user.username,
            VehicleRegistrationDraft.status == "PENDING",
        )
        .order_by(VehicleRegistrationDraft.updated_at.desc())
        .first()
    )
    if not draft:
        return {"draft": None}
    return {"draft": _serialize_draft(draft, db)}


@router.get("/drafts/{draft_id}")
def get_draft_by_id(
    draft_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    draft = db.query(VehicleRegistrationDraft).filter(VehicleRegistrationDraft.id == draft_id.upper()).first()
    if not draft:
        raise HTTPException(status_code=404, detail=f"Draft {draft_id} not found.")
    return {"draft": _serialize_draft(draft, db)}


@router.delete("/drafts/{draft_id}")
def clear_registration_draft(
    draft_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Mark a pending draft CLEARED without deleting underlying scanned document history."""
    draft = db.query(VehicleRegistrationDraft).filter(VehicleRegistrationDraft.id == draft_id.upper()).first()
    if not draft:
        raise HTTPException(status_code=404, detail=f"Draft {draft_id} not found.")
    if draft.status == "REGISTERED":
        raise HTTPException(status_code=400, detail="Cannot clear a draft that has already been registered.")
    draft.status = "CLEARED"
    draft.updated_at = datetime.now(timezone.utc)
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="DRAFT_CLEARED",
            entity_type="DRAFT",
            entity_id=draft.id,
            details="Officer cleared pending vehicle registration draft.",
            created_at=draft.updated_at,
        )
    )
    db.commit()
    return {"status": "cleared", "draft_id": draft.id}


@router.post("/{doc_id}/reprocess", status_code=202)
async def reprocess_failed_document(
    doc_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Re-run fast async OCR on an existing stored document (e.g. after failure)."""
    doc = db.query(ScannedDocument).filter(ScannedDocument.id == doc_id.upper()).first()
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document {doc_id} not found.")
    stored_path = UPLOADS_DIR / doc.stored_name
    if not stored_path.exists():
        raise HTTPException(status_code=404, detail="Stored document file is no longer available on disk.")

    async with get_db_write_lock():
        doc.processing_status = "PROCESSING"
        doc.error_message = ""
        doc.ocr_ms = 0.0
        db.commit()
        db.refresh(doc)
        ext = db.query(DocumentExtraction).filter(DocumentExtraction.document_id == doc.id).first()

    asyncio.create_task(
        _background_reg_ocr_task(
            doc.id,
            stored_path,
            doc.doc_type,
            doc.mime_type or "",
            doc.file_hash or "",
        )
    )
    return {"document": _serialize_doc(doc, ext), "message": "Reprocessing queued in background."}


@router.post("/verify-session")
async def create_unified_verification_session(
    payload: UnifiedVerifySessionRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    docs = (
        db.query(ScannedDocument)
        .filter(ScannedDocument.id.in_([d.upper() for d in payload.document_ids]))
        .order_by(ScannedDocument.created_at.asc())
        .all()
        if payload.document_ids
        else []
    )
    docs_by_type: Dict[str, dict] = {}
    for d in docs:
        ext = db.query(DocumentExtraction).filter(DocumentExtraction.document_id == d.id).first()
        docs_by_type[d.doc_type] = _serialize_doc(d, ext)

    reg_rows = db.query(Vehicle.id, Vehicle.registration_number).all()
    comparison = compare_inspection_documents(docs_by_type, reg_rows)
    doc_statuses = _compute_unified_statuses(docs_by_type, comparison)

    session_id = _next_id(db, DocumentVerification, "VER", 4)
    has_blocking = any(st in ("EXPIRED", "MISMATCH", "MISSING") for dt, st in doc_statuses.items() if dt in ("RC", "DRIVING_LICENCE", "INSURANCE", "NUMBER_PLATE"))
    can_proceed = not has_blocking

    # Suggested prefill extracted from RC / Number Plate / Driving Licence
    plate_reg = (docs_by_type.get("NUMBER_PLATE", {}).get("effective_fields", {}) or {}).get("registration_number", "")
    rc_fields = docs_by_type.get("RC", {}).get("effective_fields", {}) or {}
    dl_fields = docs_by_type.get("DRIVING_LICENCE", {}).get("effective_fields", {}) or {}

    now = datetime.now(timezone.utc)
    ver = DocumentVerification(
        session_id=session_id,
        inspection_id=payload.inspection_id.upper() if payload.inspection_id else None,
        vehicle_id=payload.vehicle_id.upper() if payload.vehicle_id else None,
        overall_status=comparison["overall_status"],
        doc_statuses_json=json.dumps(doc_statuses),
        issues_json=json.dumps(comparison["issues"]),
        missing_docs_json=json.dumps(comparison["missing_docs"]),
        matched_checks_json=json.dumps(comparison["matched_checks"]),
        can_proceed_registration=can_proceed,
        verified_by=current_user.full_name,
        created_at=now,
    )
    db.add(ver)
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="UNIFIED_DOC_VERIFICATION",
            entity_type="VERIFICATION",
            entity_id=session_id,
            details=f"Overall={comparison['overall_status']} can_proceed={can_proceed} statuses={doc_statuses}",
            created_at=now,
        )
    )
    if comparison["overall_status"] == "INCONSISTENT":
        from ..push_service import dispatch_dual_notification

        issue_msg = comparison["issues"][0]["message"] if comparison["issues"] else "Mismatch detected in unified verification."
        dispatch_dual_notification(
            db,
            event_id=f"DOC-VER-{session_id}",
            check_post_id=None,
            title=f"DOCUMENT VERIFICATION MISMATCH — {session_id}",
            body=f"Session: {session_id}\nReason: {issue_msg}",
            notification_type="DOCUMENT_INCONSISTENCY",
            priority="WARNING",
            severity="CRITICAL",
            entity_type="VERIFICATION",
            entity_id=session_id,
            created_by=current_user.full_name,
        )
    # Auto-create/update pending registration draft linked to this verification session
    draft = _upsert_pending_draft(
        db=db,
        current_user=current_user,
        document_ids=[d.id for d in docs],
        docs_by_type=docs_by_type,
        doc_statuses=doc_statuses,
        overall_status=comparison["overall_status"],
        can_proceed=can_proceed,
        verification_session_id=session_id,
    )
    bundle = _extract_registration_bundle(docs_by_type)

    db.commit()
    db.refresh(draft)
    return {
        "session_id": session_id,
        "draft_id": draft.id,
        "overall_status": comparison["overall_status"],
        "doc_statuses": doc_statuses,
        "reg_numbers": bundle["reg_numbers"],
        "can_proceed_registration": can_proceed,
        "verification": comparison,
        "documents_by_type": docs_by_type,
        "prefill": bundle["extracted"],
        "draft": _serialize_draft(draft, db),
        "note": "OCR extraction & internal RC-reference consistency check only — NOT official government database verification.",
    }


class OverrideVerificationRequest(BaseModel):
    reason: str = Field(..., min_length=5, max_length=500)


@router.post("/verify-session/{session_id}/override")
def override_verification_session(
    session_id: str,
    payload: OverrideVerificationRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ver = db.query(DocumentVerification).filter(DocumentVerification.session_id == session_id.upper()).first()
    if not ver:
        raise HTTPException(status_code=404, detail=f"Verification session {session_id} not found.")
    now = datetime.now(timezone.utc)
    ver.override_applied = True
    ver.override_reason = payload.reason.strip()
    ver.override_by = f"{current_user.full_name} ({current_user.username})"
    ver.override_at = now
    ver.can_proceed_registration = True
    # Also propagate override approval to any linked pending draft
    linked_draft = (
        db.query(VehicleRegistrationDraft)
        .filter(VehicleRegistrationDraft.verification_session_id == session_id.upper())
        .first()
    )
    if linked_draft:
        linked_draft.override_reason = payload.reason.strip()
        linked_draft.can_proceed_registration = True
        linked_draft.updated_at = now
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="VERIFICATION_OVERRIDE",
            entity_type="VERIFICATION",
            entity_id=session_id.upper(),
            details=f"Authorized override to proceed with registration. Reason: {payload.reason.strip()}",
            created_at=now,
        )
    )
    db.commit()
    return {
        "session_id": ver.session_id,
        "can_proceed_registration": True,
        "override_applied": True,
        "override_reason": ver.override_reason,
        "override_by": ver.override_by,
    }


@router.get("/discrepancies")
def list_discrepancies(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(DocumentVerification)
        .filter(DocumentVerification.overall_status.in_(["INCONSISTENT", "PENDING"]))
        .order_by(DocumentVerification.created_at.desc())
        .limit(80)
        .all()
    )
    return {
        "discrepancies": [
            {
                "id": r.id,
                "inspection_id": r.inspection_id,
                "vehicle_id": r.vehicle_id,
                "overall_status": r.overall_status,
                "issues": json.loads(r.issues_json or "[]"),
                "missing_docs": json.loads(r.missing_docs_json or "[]"),
                "matched_checks": json.loads(r.matched_checks_json or "[]"),
                "verified_by": r.verified_by,
                "created_at": iso_utc(r.created_at),
            }
            for r in rows
        ]
    }


# ================= JOURNEY PURPOSE, CASH & GOODS INSPECTION =================


class JourneyPayload(BaseModel):
    inspection_id: Optional[str] = None
    vehicle_id: Optional[str] = None
    journey_purpose: str = Field(..., min_length=3, max_length=500)
    starting_location: str = Field(default="", max_length=160)
    destination: str = Field(..., min_length=2, max_length=160)
    declared_goods: str = Field(default="", max_length=300)
    supporting_explanation: str = Field(default="", max_length=500)
    additional_remarks: str = Field(default="", max_length=500)


@router.post("/journey")
def save_journey_details(
    payload: JourneyPayload,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    iid = payload.inspection_id.upper() if payload.inspection_id else None
    vid = payload.vehicle_id.upper() if payload.vehicle_id else None

    jd = JourneyDetail(
        inspection_id=iid,
        vehicle_id=vid,
        journey_purpose=payload.journey_purpose.strip(),
        starting_location=payload.starting_location.strip(),
        destination=payload.destination.strip(),
        declared_goods=payload.declared_goods.strip(),
        supporting_explanation=payload.supporting_explanation.strip(),
        additional_remarks=payload.additional_remarks.strip(),
        submitted_by=current_user.full_name,
        created_at=now,
        updated_at=now,
    )
    db.add(jd)
    if iid:
        ins = db.query(Inspection).filter(Inspection.id == iid).first()
        if ins:
            ins.journey_purpose = jd.journey_purpose
            ins.journey_origin = jd.starting_location
            ins.journey_destination = jd.destination
            ins.declared_goods = jd.declared_goods
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_username=current_user.username,
            action="JOURNEY_SUBMITTED",
            entity_type="JOURNEY",
            entity_id=iid or vid or "",
            details=f"Purpose: {jd.journey_purpose} | Dest: {jd.destination}",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(jd)
    return {
        "journey": {
            "id": jd.id,
            "inspection_id": jd.inspection_id,
            "vehicle_id": jd.vehicle_id,
            "journey_purpose": jd.journey_purpose,
            "starting_location": jd.starting_location,
            "destination": jd.destination,
            "declared_goods": jd.declared_goods,
            "supporting_explanation": jd.supporting_explanation,
            "additional_remarks": jd.additional_remarks,
            "submitted_by": jd.submitted_by,
            "created_at": iso_utc(jd.created_at),
        }
    }


class CashGoodsPayload(BaseModel):
    inspection_id: Optional[str] = None
    vehicle_id: Optional[str] = None
    cash_amount: float = Field(default=0.0, ge=0.0)
    currency: str = Field(default="INR", max_length=12)
    cash_purpose: str = Field(default="", max_length=300)
    cash_doc_status: str = Field(default="VERIFIED", max_length=48)
    goods_category: str = Field(default="Commercial goods", max_length=80)
    goods_description: str = Field(default="", max_length=400)
    quantity: str = Field(default="", max_length=80)
    declared_value: float = Field(default=0.0, ge=0.0)
    invoice_ref: str = Field(default="", max_length=120)
    remarks: str = Field(default="", max_length=500)
    raise_concern: bool = False
    concern_reason: str = Field(default="", max_length=400)


@router.post("/cash-goods")
async def save_cash_goods_inspection(
    payload: CashGoodsPayload,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    iid = payload.inspection_id.upper() if payload.inspection_id else None
    vid = payload.vehicle_id.upper() if payload.vehicle_id else None

    # Enforce mandatory journey purpose before allowing a suspicious flag
    if payload.raise_concern:
        has_journey = False
        if iid:
            j = db.query(JourneyDetail).filter(JourneyDetail.inspection_id == iid).first()
            has_journey = bool(j and j.journey_purpose.strip())
        elif vid:
            j = db.query(JourneyDetail).filter(JourneyDetail.vehicle_id == vid).order_by(JourneyDetail.created_at.desc()).first()
            has_journey = bool(j and j.journey_purpose.strip())
        if not has_journey:
            raise HTTPException(
                status_code=400,
                detail="Journey purpose must be submitted before raising a suspicious vehicle flag.",
            )

    result_label = (
        "SUSPICIOUS — AWAITING SUPERVISORY VERIFICATION"
        if payload.raise_concern
        else "CLEAR"
    )
    ci = CashInspection(
        inspection_id=iid,
        vehicle_id=vid,
        cash_amount=payload.cash_amount,
        currency=payload.currency,
        declared_purpose=payload.cash_purpose.strip(),
        doc_status=payload.cash_doc_status,
        remarks=payload.remarks.strip(),
        result=result_label,
        recorded_by=current_user.full_name,
        created_at=now,
    )
    gi = GoodsInspection(
        inspection_id=iid,
        vehicle_id=vid,
        goods_category=payload.goods_category,
        goods_description=payload.goods_description.strip(),
        quantity=payload.quantity.strip(),
        declared_value=payload.declared_value,
        invoice_ref=payload.invoice_ref.strip(),
        remarks=payload.remarks.strip(),
        result=result_label,
        recorded_by=current_user.full_name,
        created_at=now,
    )
    db.add(ci)
    db.add(gi)

    new_alerts = []
    if payload.raise_concern and vid:
        v = db.query(Vehicle).filter(Vehicle.id == vid).first()
        if v:
            reason = (payload.concern_reason or payload.remarks or "Cash/goods concern awaiting supervisory verification.").strip()
            v.risk_status = "SUSPICIOUS"
            v.flag_reason = reason
            v.movement_frozen = True
            v.frozen_reason = reason
            v.frozen_at = now
            v.current_speed_kmh = 0.0
            v.tracking_status = "FROZEN_SUSPICIOUS"
            v.last_updated = now

            db.add(
                SuspiciousFlag(
                    vehicle_id=v.id,
                    inspection_id=iid,
                    check_post_id=v.nearest_check_post_id,
                    rule_code="CASH_GOODS_CONCERN",
                    reason=reason,
                    officer_name=current_user.full_name,
                    officer_username=current_user.username,
                    review_status="SUSPICIOUS — AWAITING SUPERVISORY VERIFICATION",
                    remarks=payload.remarks.strip(),
                    status_history_json=json.dumps([{"status": "SUSPICIOUS — AWAITING SUPERVISORY VERIFICATION", "actor": current_user.full_name, "note": reason, "at": now.isoformat()}]),
                    is_active=True,
                    created_at=now,
                    updated_at=now,
                )
            )
            al = Alert(
                id=_next_id(db, Alert, "ALT", 4),
                alert_type="SUSPICIOUS_VEHICLE",
                severity="CRITICAL",
                title=f"SUSPICIOUS — AWAITING VERIFICATION — {v.id}",
                reason=f"Cash/Goods Inspection ({payload.goods_category}, {payload.currency} {payload.cash_amount:,.0f}): {reason}",
                vehicle_id=v.id,
                check_post_id=v.nearest_check_post_id,
                status="ACTIVE",
                created_at=now,
            )
            db.add(al)
            db.add(
                Notification(
                    id=_next_id(db, Notification, "NTF", 4),
                    target_role="admin",
                    target_check_post_id=v.nearest_check_post_id,
                    notification_type="SUSPICIOUS_FLAG",
                    severity="CRITICAL",
                    title=f"Suspicious Vehicle Frozen — {v.id}",
                    message=f"{v.registration_number}: {reason}",
                    entity_type="VEHICLE",
                    entity_id=v.id,
                    created_by=current_user.full_name,
                    created_at=now,
                )
            )
            db.flush()
            new_alerts.append(serialize_alert(al))

    db.commit()
    if new_alerts:
        await request.app.state.simulator.broadcast_snapshot(
            event_type="vehicle_flagged",
            extra={"new_alerts": new_alerts},
        )
    return {
        "cash_inspection_id": ci.id,
        "goods_inspection_id": gi.id,
        "result": result_label,
    }
