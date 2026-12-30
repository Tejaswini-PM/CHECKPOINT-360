"""
High-speed asynchronous registration-number-only OCR engine with:
- Configurable bounded ThreadPoolExecutor concurrency (env: OCR_MAX_WORKERS, default 3)
- Aggressive yet legible resizing (max 960px longest side) for 2x-4x faster ONNX inference
- SHA-256 content-addressable cache (in-memory + SQLite ocr_cache table)
- Strictly extracts ONLY the vehicle registration number for fast cross-document matching
"""
from __future__ import annotations

import asyncio
import hashlib
import io
import json
import logging
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, Optional

from PIL import Image, ImageOps

from .database import SessionLocal
from .models import OcrCache
from .ocr import get_ocr_engine, normalize_plate

logger = logging.getLogger("checkpoint360.fast_ocr")

OCR_MAX_WORKERS = max(1, min(6, int(os.getenv("OCR_MAX_WORKERS", "1"))))
MAX_OCR_DIM = max(640, min(1400, int(os.getenv("OCR_MAX_DIM", "960"))))

_EXECUTOR = ThreadPoolExecutor(max_workers=OCR_MAX_WORKERS, thread_name_prefix="cp360-ocr")
_MEM_CACHE: Dict[str, Dict[str, Any]] = {}
_MEM_CACHE_LOCK = threading.Lock()
_DB_WRITE_LOCK = asyncio.Lock()

# Match Indian/Karnataka registration numbers anywhere inside OCR lines,
# rejecting permit/certificate codes followed by a serial suffix (e.g. KA14-CCP-2025-1142)
REG_PATTERN = re.compile(r"\b([A-Z]{2})[\s\-._]?(\d{1,2})[\s\-._]?([A-Z]{1,3})[\s\-._]?(\d{4})(?![\s\-._]?\d)")
PERMIT_SERIES_BLACKLIST = {"CCP", "SCP", "GCV", "PCV", "NPC", "AIP", "TMP", "DL"}
REG_LABEL_HINTS = ("REG", "REGN", "REGISTRATION", "VEH", "VEHICLE", "NO.")
DL_NO_PATTERN = re.compile(r"(?:DL\s*NO\s*[:\-]?\s*)?([A-Z]{2}[\s\-]?\d{2}[\s\-]?(?:19|20)\d{2}[\s\-]?\d{5,7})\b")
PHONE_PATTERN = re.compile(r"(?:\+91[\s\-]?)?([6-9]\d{9})\b")
DATE_ANY_PATTERN = re.compile(r"\b(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}|\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})\b")

KNOWN_MAKES = (
    "Maruti Suzuki", "Maruti", "Hyundai", "Tata Motors", "Tata", "Mahindra",
    "Honda", "Toyota", "Kia", "Suzuki", "Ashok Leyland", "Eicher", "BharatBenz",
    "Force Motors", "Force", "Bajaj", "Hero", "TVS", "Royal Enfield", "Yamaha",
    "Ford", "Skoda", "Volkswagen", "Renault", "Nissan", "MG", "Jeep", "Isuzu",
    "Mercedes", "BMW", "Audi", "Volvo", "Piaggio", "Ather", "Ola Electric",
)

BAD_VALUE_HINTS = ("GOVERNMENT", "INDIANUNION", "INDIAN UNION", "CERTIFICATE", "AUTHORITY", "SHIVAMOGGA", "KARNATAKA")


def _split_camel(text: str) -> str:
    """Insert spaces inside OCR-merged words like 'MarutiSuzukiErtigaVXl' -> 'Maruti Suzuki Ertiga VXl'."""
    if not text or " " in text.strip():
        return text.strip()
    s = re.sub(r"([a-z])([A-Z])", r"\1 \2", text)
    s = re.sub(r"([A-Z]{2,})([A-Z][a-z])", r"\1 \2", s)
    return s.strip()


def _split_make_model(combined: str) -> tuple[str, str]:
    """Split 'MarutiSuzukiErtigaVXl' or 'Hyundai Creta SX' into (make, model)."""
    raw = (combined or "").strip()
    if not raw:
        return "", ""
    spaced = _split_camel(raw)
    low_compact = re.sub(r"\s+", "", spaced).lower()
    for mk in KNOWN_MAKES:
        mk_compact = re.sub(r"\s+", "", mk).lower()
        if low_compact.startswith(mk_compact):
            # Walk original spaced string to strip matching prefix characters
            matched = 0
            pos = 0
            while pos < len(spaced) and matched < len(mk_compact):
                if not spaced[pos].isspace():
                    matched += 1
                pos += 1
            model_part = spaced[pos:].strip(" :-/,")
            model_part = re.sub(r"\bVXl\b", "VXi", model_part)
            model_part = re.sub(r"\bZXl\b", "ZXi", model_part)
            model_part = re.sub(r"\bLXl\b", "LXi", model_part)
            return mk, model_part
    # Fallback: first token = make, remainder = model
    parts = spaced.split(" ", 1)
    if len(parts) == 2:
        return parts[0].strip(), parts[1].strip()
    return spaced, ""


def _is_label_line(ln: str, all_labels: tuple[str, ...]) -> bool:
    u = ln.upper().strip()
    uc = u.replace(" ", "")
    for lb in all_labels:
        lbc = lb.replace(" ", "").rstrip(":")
        if u.startswith(lb) or (u.endswith(":") and lbc in uc):
            return True
    if re.match(r"^[A-Z0-9 /\(\)]{2,24}:$", u):
        return True
    return False


def _extract_labeled_value(
    lines: list[str],
    labels: tuple[str, ...],
    stop_prefixes: tuple[str, ...] = (),
    multiline: bool = False,
    allow_place_words: bool = False,
) -> str:
    """Safely extract text after a known label on the same line or subsequent value line(s)."""
    for i, ln in enumerate(lines):
        up = ln.upper().strip()
        up_ns = up.replace(" ", "")
        for lbl in labels:
            lbl_clean = lbl.rstrip(":").upper()
            lbl_ns = lbl_clean.replace(" ", "")
            # Match either normal spacing or OCR-collapsed label (e.g. "DLNo:", "D0B:")
            matched_tail = None
            pos = up.find(lbl_clean)
            if pos != -1:
                after = ln[pos + len(lbl_clean) :]
                if after[:1] in ("", " ", ":", "-", "=", "#", ".", "("):
                    matched_tail = after.lstrip(" :#-=.()").strip()
            elif up_ns.startswith(lbl_ns + ":") or up_ns.startswith(lbl_ns):
                # Collapsed label like DLNo:KA14...
                colon = ln.find(":")
                if colon != -1 and ln[:colon].upper().replace(" ", "").startswith(lbl_ns):
                    matched_tail = ln[colon + 1 :].strip()

            if matched_tail is None:
                continue

            if matched_tail:
                # Avoid returning a sub-label if matched inside text
                if multiline:
                    parts = [matched_tail]
                    for j in range(i + 1, min(i + 3, len(lines))):
                        nxt = lines[j].strip()
                        if not nxt or _is_label_line(nxt, stop_prefixes):
                            break
                        parts.append(nxt)
                    val = " ".join(parts)
                else:
                    val = matched_tail
            else:
                # Value sits on the next line(s)
                parts = []
                for j in range(i + 1, min(i + (4 if multiline else 2), len(lines))):
                    nxt = lines[j].strip()
                    if not nxt or _is_label_line(nxt, stop_prefixes):
                        break
                    parts.append(nxt)
                    if not multiline:
                        break
                val = " ".join(parts).strip()

            # Trim trailing inline label if OCR merged two fields
            for sp in stop_prefixes:
                sp_idx = val.upper().find(sp)
                if sp_idx > 2 and ":" in val[sp_idx:]:
                    val = val[:sp_idx].strip(" :,-")

            if not val or len(val) < 2:
                continue
            bad = BAD_VALUE_HINTS[:4] if allow_place_words else BAD_VALUE_HINTS
            if any(b in val.upper() for b in bad):
                continue
            return val[:160]
    return ""


def _map_vehicle_category(raw_cls: str) -> str:
    u = (raw_cls or "").upper()
    if not u:
        return ""
    if any(k in u for k in ("MCWG", "MCWOG", "MOTORCYCLE", "MOTOR CYCLE", "BIKE", "SCOOTER", "2W", "TWO WHEEL", "MOPED")):
        return "Bike"
    if any(k in u for k in ("HGV", "HMV", "MGV", "TRUCK", "GOODS", "LORRY", "TIPPER", "CARGO", "LCV")):
        return "Truck"
    if any(k in u for k in ("BUS", "STAGE CARRIAGE", "CONTRACT CARRIAGE", "OMNIBUS", "MINI BUS")):
        return "Bus"
    if any(k in u for k in ("LMV", "CAR", "SEDAN", "HATCHBACK", "SUV", "MPV", "JEEP", "MOTOR CAB", "TAXI")):
        return "Car"
    return ""


def _extract_fuel_keyword(lines: list[str]) -> str:
    """Find explicit fuel words even when OCR swaps Engine No & Fuel column order."""
    full = " \n ".join(lines)
    m = re.search(
        r"\b(PETROL\s*/\s*CNG|DIESEL\s*/\s*ELECTRIC|PETROL\s*/\s*LPG|PETROL|DIESEL|CNG|ELECTRIC|EV|LPG|HYBRID)\b",
        full,
        re.IGNORECASE,
    )
    return re.sub(r"\s*/\s*", " / ", m.group(1).title()) if m else ""


def _extract_rc_fields_from_lines(lines: list[str], reg: str) -> Dict[str, str]:
    stop = (
        "REGN", "REG NO", "REGISTRATION", "OWNER", "S/W/D", "S/O", "D/O", "W/O",
        "ADDRESS", "MAKER", "MAKE", "MANUFACTURER", "MODEL", "COLOR", "COLOUR",
        "FUEL", "VEHICLE CLASS", "CLASS", "BODY", "CHASSIS", "ENGINE", "VALID",
        "DATE", "SEATING", "RTO", "AUTHORITY",
    )
    owner = _extract_labeled_value(lines, ("OWNER NAME", "REGISTERED OWNER", "OWNER"), stop)
    maker_model = _extract_labeled_value(lines, ("MAKER/MODEL", "MAKE/MODEL", "MAKER / MODEL"), stop)
    make = _extract_labeled_value(lines, ("MAKER NAME", "MANUFACTURER", "MAKER", "MAKE"), stop)
    model = _extract_labeled_value(lines, ("MODEL NAME", "MODEL"), stop)
    if maker_model and (not make or not model or "/" in make or "/" in model or model.upper().startswith("MARUTI")):
        mk2, md2 = _split_make_model(maker_model)
        make = mk2 or make
        model = md2 or model
    elif make and not model:
        mk2, md2 = _split_make_model(make)
        make, model = mk2, md2

    color = _extract_labeled_value(lines, ("COLOUR", "COLOR"), stop)
    veh_cls = _extract_labeled_value(lines, ("VEHICLE CLASS", "CLASS OF VEHICLE", "CATEGORY", "CLASS"), stop)
    # Never accept an engine serial (e.g. K15B1284930) as fuel
    fuel_raw = _extract_labeled_value(lines, ("FUEL TYPE", "FUEL"), stop)
    fuel = _extract_fuel_keyword([fuel_raw]) if fuel_raw else ""
    if not fuel:
        fuel = _extract_fuel_keyword(lines)
    body = _extract_labeled_value(lines, ("BODY TYPE", "DESCRIPTION", "VEHICLE DESC"), stop)
    address = _extract_labeled_value(lines, ("ADDRESS",), stop, multiline=True, allow_place_words=True)

    # Combine concise description only from real extracted traits
    desc_parts = []
    if body:
        desc_parts.append(body)
    if veh_cls and veh_cls.upper() not in (body or "").upper():
        desc_parts.append(f"Class: {veh_cls}")
    if fuel:
        desc_parts.append(f"Fuel: {fuel}")

    return {
        "registration_number": reg,
        "owner_name": owner,
        "make": make,
        "model": model,
        "color_desc": color,
        "vehicle_class": veh_cls,
        "category": _map_vehicle_category(veh_cls or body),
        "fuel_type": fuel,
        "address": address,
        "description": " | ".join(desc_parts)[:240],
    }


def _extract_dl_fields_from_lines(lines: list[str]) -> Dict[str, str]:
    """Strictly extract driver info from Driving Licence. NEVER outputs registration_number."""
    full_text = "\n".join(lines)
    full_up = full_text.upper()
    stop = (
        "DL NO", "DLNO", "LICENCE NO", "LICENSE NO", "NAME", "S/O", "D/O", "W/O",
        "DOB", "D0B", "BIRTH", "ADDRESS", "VALID", "ISSUE", "BLOOD", "COV", "CLASS",
        "AUTHORITY", "RTO", "MOBILE", "PHONE", "CONTACT",
    )
    dl_m = DL_NO_PATTERN.search(full_up)
    dl_no = dl_m.group(1).strip() if dl_m else _extract_labeled_value(lines, ("DLNO", "DL NO", "LICENCE NO", "LICENSE NO", "DL NUMBER"), stop)
    # Normalize compact KA1420190018472 -> KA14 20190018472
    dl_compact = re.sub(r"[\s\-]", "", dl_no or "")
    if re.fullmatch(r"[A-Z]{2}\d{13}", dl_compact):
        dl_no = f"{dl_compact[:4]} {dl_compact[4:]}"

    holder = _extract_labeled_value(lines, ("HOLDER NAME", "DRIVER NAME", "NAME"), stop)
    if holder and any(w in holder.upper() for w in ("UNION", "DRIVING", "LICENCE", "LICENSE", "KARNATAKA")):
        holder = ""

    dob_raw = _extract_labeled_value(lines, ("DOB", "D0B", "DATE OF BIRTH", "BIRTH"), stop)
    dob_m = DATE_ANY_PATTERN.search(dob_raw) if dob_raw else None
    dob = dob_m.group(1) if dob_m else ""

    address = _extract_labeled_value(lines, ("ADDRESS",), stop, multiline=True, allow_place_words=True)

    # Extract explicit validity dates (NT / TR / general)
    val_nt = _extract_labeled_value(lines, ("VALID UPTO (NT)", "VALID TILL (NT)", "NT VALID"), stop)
    val_tr = _extract_labeled_value(lines, ("VALID UPTO (TR)", "VALID TILL (TR)", "TR VALID"), stop)
    val_gen = _extract_labeled_value(lines, ("VALID UPTO", "VALID TILL", "VALIDITY", "EXPIRY"), stop)
    val_parts = []
    if val_nt:
        val_parts.append(f"NT: {val_nt}")
    if val_tr:
        val_parts.append(f"TR: {val_tr}")
    if not val_parts and val_gen:
        val_parts.append(val_gen)
    validity = " | ".join(val_parts)

    # Contact number ONLY if explicitly labeled or valid 10-digit Indian mobile NOT part of DL/date
    contact = ""
    contact_lbl = _extract_labeled_value(lines, ("MOBILE", "PHONE", "CONTACT NO", "CONTACT"), stop)
    if contact_lbl:
        pm = PHONE_PATTERN.search(contact_lbl)
        if pm:
            contact = pm.group(1)

    return {
        "licence_number": dl_no,
        "holder_name": holder,
        "date_of_birth": dob,
        "address": address,
        "validity": validity,
        "contact_number": contact,
    }


def _extract_insurance_fields(lines: list[str], reg: str) -> Dict[str, str]:
    stop = ("INSURER", "POLICY NO", "POLICY TYPE", "HOLDER", "REGISTRATION", "REG NO", "CHASSIS", "START DATE", "VALID UPTO", "EXPIRY", "MAKE", "MODEL")
    insurer = _extract_labeled_value(lines, ("INSURER", "COMPANY"), stop)
    policy_no = _extract_labeled_value(lines, ("POLICY NO", "POLICY NUMBER"), stop)
    policy_type = _extract_labeled_value(lines, ("POLICY TYPE", "TYPE"), stop)
    start_date = _extract_labeled_value(lines, ("START DATE", "FROM"), stop)
    valid_upto = _extract_labeled_value(lines, ("VALID UPTO", "EXPIRY DATE", "EXPIRY", "VALID TO"), stop)
    make_model = _extract_labeled_value(lines, ("MAKER/MODEL", "MAKE/MODEL", "VEHICLE MODEL", "MODEL"), stop)
    return {
        "registration_number": reg,
        "insurer_name": insurer,
        "policy_number": policy_no,
        "policy_type": policy_type,
        "make_model": _split_camel(make_model) if make_model else "",
        "start_date": start_date,
        "expiry_date": valid_upto,
    }


def _extract_fitness_fields(lines: list[str], reg: str) -> Dict[str, str]:
    stop = ("CERTIFICATE NO", "CERT NO", "REGISTRATION", "REG NO", "INSPECTION DATE", "VALID UPTO", "STATUS", "AUTHORITY", "VEHICLE CLASS", "CLASS")
    cert_no = _extract_labeled_value(lines, ("CERTIFICATE NO", "CERT NO", "FC NO"), stop)
    veh_cls = _extract_labeled_value(lines, ("VEHICLE CLASS", "CLASS"), stop)
    insp_date = _extract_labeled_value(lines, ("INSPECTION DATE",), stop)
    valid_upto = _extract_labeled_value(lines, ("VALID UPTO", "VALID TILL", "VALIDITY", "EXPIRY"), stop)
    fit_status = _extract_labeled_value(lines, ("STATUS",), stop)
    return {
        "registration_number": reg,
        "certificate_number": cert_no,
        "vehicle_class": veh_cls,
        "inspection_date": insp_date,
        "validity_date": valid_upto,
        "fitness_status": fit_status,
    }


def _extract_permit_fields(lines: list[str], reg: str) -> Dict[str, str]:
    stop = ("PERMIT NO", "PERMIT TYPE", "CATEGORY", "REGISTRATION", "REG NO", "HOLDER", "VALID FROM", "VALID UPTO", "EXPIRY", "AREA", "AUTHORITY")
    perm_no = _extract_labeled_value(lines, ("PERMIT NO", "PERMIT NUMBER"), stop)
    perm_type = _extract_labeled_value(lines, ("PERMIT TYPE", "CATEGORY", "TYPE"), stop)
    valid_from = _extract_labeled_value(lines, ("VALID FROM", "FROM"), stop)
    valid_upto = _extract_labeled_value(lines, ("VALID UPTO", "VALID TILL", "VALIDITY", "EXPIRY"), stop)
    area = _extract_labeled_value(lines, ("AREA", "ROUTE"), stop, multiline=True, allow_place_words=True)
    return {
        "registration_number": reg,
        "permit_number": perm_no,
        "permit_type": perm_type,
        "valid_from": valid_from,
        "validity": valid_upto,
        "area": area,
    }


def parse_structured_fields(doc_type: str, lines: list[str], reg: str = "") -> Dict[str, str]:
    """Reusable structured extractor for both live OCR and backfilling from stored raw_text."""
    dt_up = (doc_type or "").upper()
    if dt_up == "DRIVING_LICENCE":
        return _extract_dl_fields_from_lines(lines)
    if dt_up == "RC":
        return _extract_rc_fields_from_lines(lines, reg)
    if dt_up == "INSURANCE":
        return _extract_insurance_fields(lines, reg)
    if dt_up == "FITNESS":
        return _extract_fitness_fields(lines, reg)
    if dt_up == "PERMIT":
        return _extract_permit_fields(lines, reg)
    if dt_up == "NUMBER_PLATE":
        parts = reg.split("-") if "-" in reg else []
        return {
            "registration_number": reg,
            "state_code": parts[0] if len(parts) > 0 else "",
            "rto_code": parts[1] if len(parts) > 1 else "",
            "sequence": "-".join(parts[2:]) if len(parts) > 2 else "",
        }
    return {"registration_number": reg}


def compute_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def lookup_cache(file_hash: str) -> Optional[Dict[str, Any]]:
    with _MEM_CACHE_LOCK:
        hit = _MEM_CACHE.get(file_hash)
        if hit is not None:
            return dict(hit)

    db = SessionLocal()
    try:
        row = db.query(OcrCache).filter(OcrCache.file_hash == file_hash).first()
        if row:
            raw_txt = row.raw_text or ""
            cached_fields = json.loads(row.extracted_fields_json or "{}")
            # Backfill missing structured fields from cached raw_text in 0.1ms (no ONNX re-run!)
            if raw_txt and (
                (row.doc_type == "RC" and not cached_fields.get("owner_name"))
                or (row.doc_type == "DRIVING_LICENCE" and not cached_fields.get("licence_number"))
                or (row.doc_type == "INSURANCE" and not cached_fields.get("policy_number"))
                or (row.doc_type == "FITNESS" and not cached_fields.get("validity_date"))
                or (row.doc_type == "PERMIT" and not cached_fields.get("permit_type"))
            ):
                cached_fields = parse_structured_fields(
                    row.doc_type,
                    raw_txt.splitlines(),
                    "" if row.doc_type == "DRIVING_LICENCE" else (row.registration_number or ""),
                )
            data = {
                "registration_number": "" if row.doc_type == "DRIVING_LICENCE" else row.registration_number,
                "extracted_fields": cached_fields,
                "raw_text": raw_txt,
                "confidence": row.confidence,
                "plate_box": json.loads(row.plate_box_json or "null"),
                "ocr_engine": row.ocr_engine,
            }
            with _MEM_CACHE_LOCK:
                _MEM_CACHE[file_hash] = data
            return dict(data)
    except Exception as exc:
        logger.warning("OCR cache lookup error: %s", exc)
    finally:
        db.close()
    return None


def store_cache(file_hash: str, doc_type: str, result: Dict[str, Any]) -> None:
    payload = {
        "registration_number": result.get("registration_number", ""),
        "extracted_fields": result.get("extracted_fields") or {},
        "raw_text": result.get("raw_text", ""),
        "confidence": float(result.get("confidence", 0.0)),
        "plate_box": result.get("plate_box"),
        "ocr_engine": result.get("ocr_engine", "rapidocr_onnxruntime_local"),
    }
    with _MEM_CACHE_LOCK:
        _MEM_CACHE[file_hash] = payload

    db = SessionLocal()
    try:
        existing = db.query(OcrCache).filter(OcrCache.file_hash == file_hash).first()
        if not existing:
            db.add(
                OcrCache(
                    file_hash=file_hash,
                    doc_type=doc_type,
                    registration_number=payload["registration_number"],
                    extracted_fields_json=json.dumps(payload["extracted_fields"]),
                    raw_text=payload["raw_text"],
                    confidence=payload["confidence"],
                    plate_box_json=json.dumps(payload["plate_box"]),
                    ocr_engine=payload["ocr_engine"],
                    hit_count=0,
                )
            )
            db.commit()
    except Exception as exc:
        db.rollback()
        logger.warning("OCR cache store error: %s", exc)
    finally:
        db.close()


def _extract_reg_only_sync(file_bytes: bytes, doc_type: str, mime_type: str = "") -> Dict[str, Any]:
    """
    Fast synchronous worker: resizes image to MAX_OCR_DIM, runs local RapidOCR,
    and extracts ONLY the vehicle registration number (no unnecessary field parsing).
    """
    t0 = time.perf_counter()
    is_pdf = "pdf" in (mime_type or "").lower() or file_bytes[:4] == b"%PDF"
    if is_pdf:
        return {
            "success": True,
            "registration_number": "",
            "raw_text": "",
            "confidence": 0.0,
            "plate_box": None,
            "ocr_engine": "pdf_manual_review_pending",
            "ocr_ms": round((time.perf_counter() - t0) * 1000.0, 1),
        }

    try:
        img = Image.open(io.BytesIO(file_bytes))
        img = ImageOps.exif_transpose(img).convert("RGB")
    except Exception as exc:
        return {
            "success": False,
            "registration_number": "",
            "raw_text": "",
            "confidence": 0.0,
            "plate_box": None,
            "ocr_engine": "invalid_image",
            "error": f"Invalid image: {exc}",
            "ocr_ms": round((time.perf_counter() - t0) * 1000.0, 1),
        }

    engine = get_ocr_engine()
    if engine is None:
        return {
            "success": False,
            "registration_number": "",
            "raw_text": "",
            "confidence": 0.0,
            "plate_box": None,
            "ocr_engine": "manual_fallback",
            "error": "Local OCR engine unavailable.",
            "ocr_ms": round((time.perf_counter() - t0) * 1000.0, 1),
        }

    import numpy as np

    w, h = img.size
    if max(w, h) > MAX_OCR_DIM:
        scale = MAX_OCR_DIM / max(w, h)
        img = img.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.BILINEAR)
    rw, rh = img.size

    results, _ = engine(np.array(img))
    ocr_ms = round((time.perf_counter() - t0) * 1000.0, 1)

    if not results:
        return {
            "success": True,
            "registration_number": "",
            "raw_text": "",
            "confidence": 0.0,
            "plate_box": None,
            "ocr_engine": "rapidocr_reg_only",
            "ocr_ms": ocr_ms,
        }

    best_reg = ""
    best_conf = 0.0
    best_rank = -1.0
    best_box = None
    lines = []

    for idx, entry in enumerate(results):
        pts, text_str, score = entry
        txt = str(text_str).strip()
        if not txt:
            continue
        upper_txt = txt.upper()
        conf = round(float(score) * 100.0, 1)
        lines.append(txt)

        # Check if previous line or this line mentions "Registration No" / "Regn No"
        prev_upper = str(results[idx - 1][1]).strip().upper() if idx > 0 else ""
        near_reg_label = any(h in upper_txt or h in prev_upper for h in REG_LABEL_HINTS)
        is_permit_line = "PERMIT" in upper_txt or "DLNO" in upper_txt.replace(" ", "") or "POLICY" in upper_txt

        # Find all registration-shaped matches inside the line (never fall back to raw header text)
        matches = list(REG_PATTERN.finditer(upper_txt))
        for m in matches:
            st_c, rto_c, series_c, num_c = m.group(1), m.group(2), m.group(3), m.group(4)
            # Skip obvious permit/licence identifiers like KA14-CCP-2025-1142
            if series_c in PERMIT_SERIES_BLACKLIST and is_permit_line:
                continue
            # Also skip if raw text around match has "-<digits>" immediately after
            raw_cand = m.group(0)
            norm, is_valid = normalize_plate(raw_cand)
            if not norm or not is_valid:
                continue
            # Favor 1-2 letter series (standard plates: AB, MH, TR) & label proximity
            series_bonus = 20 if len(series_c) <= 2 else (-25 if series_c in PERMIT_SERIES_BLACKLIST else 0)
            label_bonus = 30 if near_reg_label else 0
            ka_bonus = 15 if norm.startswith("KA-") else 0
            permit_penalty = -40 if ("PERMITNO" in upper_txt.replace(" ", "") or "CERT" in upper_txt) else 0
            rank = conf + series_bonus + label_bonus + ka_bonus + permit_penalty
            if rank > best_rank:
                best_rank = rank
                best_reg = norm
                best_conf = conf
                xs = [float(p[0]) for p in pts]
                ys = [float(p[1]) for p in pts]
                best_box = {
                    "x": round(max(0.0, min(xs)) / rw * 100.0, 2),
                    "y": round(max(0.0, min(ys)) / rh * 100.0, 2),
                    "w": round((max(xs) - min(xs)) / rw * 100.0, 2),
                    "h": round((max(ys) - min(ys)) / rh * 100.0, 2),
                }

    # Check adjacent two-line plate combo (e.g. "KA 14" / "AB 4829") only if strictly valid plate format
    if not best_reg and len(results) >= 2:
        for i in range(len(results) - 1):
            t1, s1 = str(results[i][1]).strip().upper(), float(results[i][2])
            t2, s2 = str(results[i + 1][1]).strip().upper(), float(results[i + 1][2])
            combo = f"{t1} {t2}"
            m = REG_PATTERN.search(combo)
            if m:
                norm, is_valid = normalize_plate(m.group(0))
                if is_valid and m.group(3) not in PERMIT_SERIES_BLACKLIST:
                    best_reg = norm
                    best_conf = round(((s1 + s2) / 2.0) * 100.0, 1)
                    break

    # Strict doc-type-scoped field extraction using already-computed OCR lines (0ms extra OCR)
    dt_up = (doc_type or "").upper()
    if dt_up == "DRIVING_LICENCE":
        # NEVER treat Driving Licence number as vehicle registration number!
        best_reg = ""
        best_box = None
    extracted_fields = parse_structured_fields(dt_up, lines, best_reg)

    return {
        "success": True,
        "registration_number": best_reg,
        "extracted_fields": extracted_fields,
        "raw_text": "\n".join(lines[:40]),
        "confidence": best_conf,
        "plate_box": best_box,
        "ocr_engine": "rapidocr_reg_only",
        "ocr_ms": ocr_ms,
    }


async def run_reg_only_ocr_async(
    file_bytes: bytes, doc_type: str, mime_type: str = "", file_hash: Optional[str] = None
) -> Dict[str, Any]:
    """Run registration-number-only OCR asynchronously with caching & bounded concurrency."""
    fhash = file_hash or compute_sha256(file_bytes)
    cached = lookup_cache(fhash)
    if cached is not None:
        return {
            "success": True,
            **cached,
            "file_hash": fhash,
            "cache_hit": True,
            "ocr_ms": 0.5,
        }

    loop = asyncio.get_running_loop()
    res = await loop.run_in_executor(
        _EXECUTOR, _extract_reg_only_sync, file_bytes, doc_type, mime_type
    )
    res["file_hash"] = fhash
    res["cache_hit"] = False
    if res.get("success") and res.get("ocr_engine") not in ("pdf_manual_review_pending", "manual_fallback", "invalid_image"):
        async with get_db_write_lock():
            store_cache(fhash, doc_type, res)
    return res


def get_db_write_lock() -> asyncio.Lock:
    return _DB_WRITE_LOCK


def prewarm_ocr_engine() -> None:
    """Warm up RapidOCR model in background thread so first upload has zero cold-start lag."""
    _EXECUTOR.submit(get_ocr_engine)
