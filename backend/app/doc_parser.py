"""
Structured field extraction and cross-document consistency comparison for all 6
vehicle/driver document types using local RapidOCR text output.

IMPORTANT: OCR output is strictly labelled as OCR_EXTRACTED /
DOCUMENT_VERIFICATION_PENDING and NEVER claims official government database
verification.
"""
from __future__ import annotations

import io
import re
from datetime import date, datetime
from typing import Any, Dict, List, Optional, Tuple

from PIL import Image, ImageOps

from .ocr import get_ocr_engine, normalize_plate

DOC_TYPES = [
    "NUMBER_PLATE",
    "DRIVING_LICENCE",
    "RC",
    "INSURANCE",
    "FITNESS",
    "PERMIT",
]

DATE_RE = re.compile(r"\b(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})\b")
ISO_DATE_RE = re.compile(r"\b(20\d{2}|19\d{2})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})\b")
PLATE_INLINE_RE = re.compile(r"\b([A-Z]{2})[\s\-]?(\d{1,2})[\s\-]?([A-Z]{1,3})[\s\-]?(\d{1,4})\b")
DL_RE = re.compile(r"\b([A-Z]{2}\s?\d{2}\s?\d{4}\s?\d{5,7}|[A-Z]{2}[-\s]?\d{2}[-\s]?\d{8,12})\b")


def _norm_reg(val: Optional[str]) -> str:
    if not val:
        return ""
    return re.sub(r"[^A-Z0-9]", "", str(val).upper())


def _parse_date(val: Optional[str]) -> Optional[date]:
    if not val:
        return None
    s = str(val).strip()
    m_iso = ISO_DATE_RE.search(s)
    if m_iso:
        y, mo, d = int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3))
        try:
            return date(y, mo, d)
        except ValueError:
            pass
    m = DATE_RE.search(s)
    if m:
        d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if y < 100:
            y += 2000 if y < 50 else 1900
        try:
            return date(y, mo, d)
        except ValueError:
            pass
    return None


def _extract_after_keyword(lines: List[str], keywords: List[str]) -> str:
    for i, ln in enumerate(lines):
        up = ln.upper()
        for kw in keywords:
            if kw in up:
                # Take text after keyword / colon
                idx = up.find(kw) + len(kw)
                tail = ln[idx:].lstrip(" :#-=").strip()
                if tail:
                    return tail
                if i + 1 < len(lines):
                    return lines[i + 1].strip()
    return ""


def _extract_all_dates(text: str) -> List[str]:
    found = []
    for m in ISO_DATE_RE.finditer(text):
        found.append(f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}")
    for m in DATE_RE.finditer(text):
        y = int(m.group(3))
        if y < 100:
            y += 2000 if y < 50 else 1900
        mo, d = int(m.group(2)), int(m.group(1))
        if 1 <= mo <= 12 and 1 <= d <= 31:
            iso = f"{y}-{mo:02d}-{d:02d}"
            if iso not in found:
                found.append(iso)
    return found


def _find_reg_in_text(text: str) -> str:
    m = PLATE_INLINE_RE.search(text.upper())
    if m:
        norm, ok = normalize_plate(m.group(0))
        if ok:
            return norm
    return ""


def extract_fields_for_doc(doc_type: str, raw_lines: List[str], best_plate: str = "") -> Dict[str, str]:
    full = "\n".join(raw_lines)
    up = full.upper()
    dates = _extract_all_dates(full)
    reg = best_plate or _find_reg_in_text(full)

    if doc_type == "NUMBER_PLATE":
        norm, _ = normalize_plate(reg or full)
        parts = norm.split("-") if "-" in norm else ["", "", "", ""]
        return {
            "registration_number": norm,
            "state_code": parts[0] if len(parts) > 0 else "",
            "rto_code": parts[1] if len(parts) > 1 else "",
            "sequence": "-".join(parts[2:]) if len(parts) > 2 else "",
        }

    if doc_type == "DRIVING_LICENCE":
        dl_match = DL_RE.search(up.replace("-", ""))
        dl_num = dl_match.group(0).replace(" ", "") if dl_match else _extract_after_keyword(raw_lines, ["DL NO", "LICENCE NO", "LICENSE NO", "DL NUMBER"])
        return {
            "licence_number": dl_num,
            "holder_name": _extract_after_keyword(raw_lines, ["NAME", "HOLDER"]),
            "date_of_birth": _extract_after_keyword(raw_lines, ["DOB", "BIRTH"]) or (dates[0] if dates else ""),
            "valid_until": _extract_after_keyword(raw_lines, ["VALID TILL", "VALIDITY", "EXPIRY", "NT"]) or (dates[-1] if len(dates) >= 2 else ""),
            "issuing_authority": _extract_after_keyword(raw_lines, ["AUTHORITY", "RTO", "ISSUING"]),
            "vehicle_class": _extract_after_keyword(raw_lines, ["COV", "CLASS", "VEHICLE CLASS"]),
        }

    if doc_type == "RC":
        return {
            "registration_number": reg,
            "owner_name": _extract_after_keyword(raw_lines, ["OWNER NAME", "OWNER", "NAME"]),
            "make": _extract_after_keyword(raw_lines, ["MAKER", "MAKE", "MANUFACTURER"]),
            "model": _extract_after_keyword(raw_lines, ["MODEL"]),
            "vehicle_class": _extract_after_keyword(raw_lines, ["CLASS", "VEHICLE CLASS", "CATEGORY"]),
            "fuel_type": _extract_after_keyword(raw_lines, ["FUEL", "FUEL TYPE"]),
            "registration_date": _extract_after_keyword(raw_lines, ["REG DATE", "REGD DATE", "DATE OF REG"]) or (dates[0] if dates else ""),
            "validity": _extract_after_keyword(raw_lines, ["VALID UPTO", "FITNESS UPTO", "VALIDITY", "EXPIRY"]) or (dates[-1] if len(dates) >= 2 else ""),
        }

    if doc_type == "INSURANCE":
        policy = _extract_after_keyword(raw_lines, ["POLICY NO", "POLICY NUMBER", "CERTIFICATE NO", "POLICY"])
        insurer = _extract_after_keyword(raw_lines, ["INSURER", "COMPANY", "INSURANCE CO", "UNDERWRITER"])
        return {
            "policy_number": policy,
            "insurer_name": insurer,
            "registration_number": reg,
            "start_date": _extract_after_keyword(raw_lines, ["START DATE", "FROM", "PERIOD FROM"]) or (dates[0] if dates else ""),
            "expiry_date": _extract_after_keyword(raw_lines, ["EXPIRY DATE", "EXPIRY", "VALID TO", "TO DATE", "VALID UPTO"]) or (dates[-1] if len(dates) >= 2 else ""),
        }

    if doc_type == "FITNESS":
        cert = _extract_after_keyword(raw_lines, ["CERTIFICATE NO", "CERT NO", "FITNESS NO", "FC NO", "NUMBER"])
        return {
            "certificate_number": cert,
            "registration_number": reg,
            "validity_date": _extract_after_keyword(raw_lines, ["VALID UPTO", "VALIDITY", "EXPIRY", "VALID TILL"]) or (dates[-1] if dates else ""),
            "issuing_authority": _extract_after_keyword(raw_lines, ["AUTHORITY", "RTO", "ISSUED BY"]),
        }

    # PERMIT
    perm = _extract_after_keyword(raw_lines, ["PERMIT NO", "PERMIT NUMBER", "AUTHORIZATION NO"])
    return {
        "permit_number": perm,
        "permit_category": _extract_after_keyword(raw_lines, ["CATEGORY", "PERMIT TYPE", "TYPE"]),
        "registration_number": reg,
        "validity": _extract_after_keyword(raw_lines, ["VALID UPTO", "VALIDITY", "EXPIRY", "VALID TILL"]) or (dates[-1] if dates else ""),
        "issuing_authority": _extract_after_keyword(raw_lines, ["AUTHORITY", "RTO", "STA"]),
        "restrictions": _extract_after_keyword(raw_lines, ["RESTRICTION", "ROUTE", "AREA"]),
    }


def run_document_ocr(doc_type: str, file_bytes: bytes, mime_type: str = "") -> Dict[str, Any]:
    """Run local OCR on an uploaded document image (or gracefully mark PDF for review)."""
    is_pdf = "pdf" in mime_type.lower() or file_bytes[:4] == b"%PDF"
    if is_pdf:
        return {
            "success": True,
            "ocr_engine": "pdf_manual_review_pending",
            "confidence": 0.0,
            "raw_text": "",
            "plate_box": None,
            "extracted_fields": extract_fields_for_doc(doc_type, []),
            "message": "PDF uploaded and stored. Image-based OCR is optimized for JPG/PNG/WEBP — please enter or confirm fields below.",
        }

    try:
        img = Image.open(io.BytesIO(file_bytes))
        img = ImageOps.exif_transpose(img).convert("RGB")
    except Exception as exc:
        return {
            "success": False,
            "ocr_engine": "none",
            "confidence": 0.0,
            "raw_text": "",
            "plate_box": None,
            "extracted_fields": extract_fields_for_doc(doc_type, []),
            "message": f"Could not decode image: {exc}",
        }

    engine = get_ocr_engine()
    if engine is None:
        return {
            "success": False,
            "ocr_engine": "manual_fallback",
            "confidence": 0.0,
            "raw_text": "",
            "plate_box": None,
            "extracted_fields": extract_fields_for_doc(doc_type, []),
            "message": "Local OCR engine unavailable — please review and enter document fields manually.",
        }

    import numpy as np

    w, h = img.size
    if max(w, h) > 1400:
        s = 1400 / max(w, h)
        img = img.resize((int(w * s), int(h * s)))
    rw, rh = img.size

    results, _ = engine(np.array(img))
    if not results:
        return {
            "success": False,
            "ocr_engine": "rapidocr_onnxruntime_local",
            "confidence": 0.0,
            "raw_text": "",
            "plate_box": None,
            "extracted_fields": extract_fields_for_doc(doc_type, []),
            "message": "No readable text found in document image. Try cropping/rotating or enter manually.",
        }

    lines = [str(r[1]).strip() for r in results if str(r[1]).strip()]
    scores = [float(r[2]) * 100.0 for r in results]
    avg_conf = round(sum(scores) / len(scores), 1) if scores else 0.0

    best_plate = ""
    box_pct = None
    if doc_type == "NUMBER_PLATE":
        for r in results:
            cand, ok = normalize_plate(str(r[1]))
            if ok:
                best_plate = cand
                pts = r[0]
                xs, ys = [float(p[0]) for p in pts], [float(p[1]) for p in pts]
                box_pct = {
                    "x": round(max(0, min(xs)) / rw * 100, 2),
                    "y": round(max(0, min(ys)) / rh * 100, 2),
                    "w": round((max(xs) - min(xs)) / rw * 100, 2),
                    "h": round((max(ys) - min(ys)) / rh * 100, 2),
                }
                break
        if not best_plate and lines:
            best_plate, _ = normalize_plate(" ".join(lines[:2]))
            pts = results[0][0]
            xs, ys = [float(p[0]) for p in pts], [float(p[1]) for p in pts]
            box_pct = {
                "x": round(max(0, min(xs)) / rw * 100, 2),
                "y": round(max(0, min(ys)) / rh * 100, 2),
                "w": round((max(xs) - min(xs)) / rw * 100, 2),
                "h": round((max(ys) - min(ys)) / rh * 100, 2),
            }

    fields = extract_fields_for_doc(doc_type, lines, best_plate=best_plate)
    return {
        "success": True,
        "ocr_engine": "rapidocr_onnxruntime_local",
        "confidence": avg_conf,
        "raw_text": "\n".join(lines),
        "plate_box": box_pct,
        "extracted_fields": fields,
        "message": "OCR extraction complete (DOCUMENT VERIFICATION PENDING — officer review required).",
    }


def compare_inspection_documents(
    docs_by_type: Dict[str, Dict[str, Any]],
    existing_registry_regs: List[Tuple[str, str]],
) -> Dict[str, Any]:
    """
    Automatic cross-document comparison engine.
    Returns overall_status: MATCH (GREEN), PENDING (AMBER), INCONSISTENT (RED).
    """
    today = date.today()
    issues: List[Dict[str, str]] = []
    missing_docs: List[str] = []
    matched_checks: List[str] = []

    required = ["NUMBER_PLATE", "DRIVING_LICENCE", "RC", "INSURANCE", "FITNESS", "PERMIT"]
    for dt in required:
        d = docs_by_type.get(dt)
        if not d:
            missing_docs.append(dt)
            issues.append(
                {
                    "severity": "AMBER",
                    "code": "MISSING_DOCUMENT",
                    "doc_type": dt,
                    "field": dt,
                    "message": f"{dt.replace('_', ' ').title()} not yet scanned or marked N/A.",
                }
            )
        elif d.get("status") == "UNAVAILABLE":
            missing_docs.append(dt)
            issues.append(
                {
                    "severity": "AMBER",
                    "code": "UNAVAILABLE_DOCUMENT",
                    "doc_type": dt,
                    "field": dt,
                    "message": f"{dt.replace('_', ' ').title()} marked unavailable: {d.get('na_reason') or 'No reason recorded'}.",
                }
            )

    # 1. Compare registration numbers across all documents that carry one
    reg_entries: List[Tuple[str, str, str]] = []  # (doc_type, display, normalized)
    for dt in ["NUMBER_PLATE", "RC", "INSURANCE", "FITNESS", "PERMIT"]:
        d = docs_by_type.get(dt)
        if not d or d.get("status") != "SCANNED":
            continue
        fields = d.get("effective_fields") or {}
        raw_reg = fields.get("registration_number", "")
        norm = _norm_reg(raw_reg)
        if norm:
            reg_entries.append((dt, raw_reg, norm))
        else:
            issues.append(
                {
                    "severity": "AMBER",
                    "code": "INCOMPLETE_OCR",
                    "doc_type": dt,
                    "field": "registration_number",
                    "message": f"{dt.replace('_', ' ').title()}: Registration number could not be extracted.",
                }
            )

    unique_regs = {e[2] for e in reg_entries}
    if len(unique_regs) == 1 and len(reg_entries) >= 2:
        matched_checks.append(
            f"Registration number matches across {len(reg_entries)} documents ({reg_entries[0][1]})."
        )
    elif len(unique_regs) > 1:
        summary = ", ".join(f"{e[0]}={e[1]}" for e in reg_entries)
        issues.append(
            {
                "severity": "RED",
                "code": "REGISTRATION_MISMATCH",
                "doc_type": "CROSS_CHECK",
                "field": "registration_number",
                "message": f"Registration number mismatch detected: {summary}",
            }
        )

    # 2. Check certificate/policy numbers present
    cert_checks = [
        ("DRIVING_LICENCE", "licence_number", "Licence number"),
        ("INSURANCE", "policy_number", "Policy number"),
        ("FITNESS", "certificate_number", "Fitness certificate number"),
        ("PERMIT", "permit_number", "Permit number"),
    ]
    for dt, fkey, label in cert_checks:
        d = docs_by_type.get(dt)
        if d and d.get("status") == "SCANNED":
            # Fast reg-only OCR mode intentionally skips policy/permit/licence/fitness numbers
            if d.get("ocr_engine") == "rapidocr_reg_only":
                continue
            val = (d.get("effective_fields") or {}).get(fkey, "").strip()
            if not val:
                issues.append(
                    {
                        "severity": "AMBER",
                        "code": "MISSING_CERT_NUMBER",
                        "doc_type": dt,
                        "field": fkey,
                        "message": f"{label} missing or unreadable in {dt.replace('_', ' ').title()}.",
                    }
                )
            else:
                matched_checks.append(f"{label} present ({val}).")

    # 3. Expiry checks (Insurance, Fitness, Permit, Driving Licence)
    expiry_checks = [
        ("INSURANCE", "expiry_date", "Insurance policy"),
        ("FITNESS", "validity_date", "Fitness certificate"),
        ("PERMIT", "validity", "Vehicle permit"),
        ("DRIVING_LICENCE", "valid_until", "Driving licence"),
    ]
    for dt, fkey, label in expiry_checks:
        d = docs_by_type.get(dt)
        if d and d.get("status") == "SCANNED":
            raw_d = (d.get("effective_fields") or {}).get(fkey, "")
            parsed = _parse_date(raw_d)
            if parsed is None:
                if raw_d:
                    issues.append(
                        {
                            "severity": "AMBER",
                            "code": "UNREADABLE_DATE",
                            "doc_type": dt,
                            "field": fkey,
                            "message": f"{label} validity date '{raw_d}' requires manual officer review.",
                        }
                    )
            elif parsed < today:
                issues.append(
                    {
                        "severity": "RED",
                        "code": f"EXPIRED_{dt}",
                        "doc_type": dt,
                        "field": fkey,
                        "message": f"{label} expired on {parsed.isoformat()}.",
                    }
                )
            else:
                matched_checks.append(f"{label} valid until {parsed.isoformat()}.")

    # 4. Duplicate registration check in registry
    if unique_regs:
        target_reg = next(iter(unique_regs))
        matches = [vid for vid, reg in existing_registry_regs if _norm_reg(reg) == target_reg]
        if len(matches) > 1:
            issues.append(
                {
                    "severity": "RED",
                    "code": "DUPLICATE_REGISTRATION",
                    "doc_type": "REGISTRY",
                    "field": "registration_number",
                    "message": f"Multiple registry records share registration {target_reg}: {', '.join(matches)}",
                }
            )
        elif len(matches) == 1:
            matched_checks.append(f"Matched existing vehicle record {matches[0]} in registry.")

    # Compute overall status
    has_red = any(i["severity"] == "RED" for i in issues)
    has_amber = any(i["severity"] == "AMBER" for i in issues)
    overall = "INCONSISTENT" if has_red else "PENDING" if has_amber else "MATCH"

    return {
        "overall_status": overall,
        "issues": issues,
        "missing_docs": missing_docs,
        "matched_checks": matched_checks,
        "verification_note": "OCR comparison only — not official government database verification (DOCUMENT VERIFICATION PENDING).",
    }
