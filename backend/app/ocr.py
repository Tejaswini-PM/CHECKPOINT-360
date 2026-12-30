"""
Local offline OCR engine for Indian / Karnataka vehicle number plate recognition.
Uses RapidOCR (ONNX Runtime) — zero paid APIs, runs 100% locally.
"""
from __future__ import annotations

import io
import logging
import re
from typing import Any, Dict, List, Optional, Tuple

from PIL import Image, ImageOps

logger = logging.getLogger("checkpoint360.ocr")

_OCR_INSTANCE = None
_OCR_LOAD_ERROR: Optional[str] = None

# Indian registration format: KA-14-AB-1234 / KA14AB1234 / KA 14 M 1234 / 22BH1234AA
PLATE_REGEX = re.compile(r"\b([A-Z]{2})[\s\-._]?(\d{1,2})[\s\-._]?([A-Z]{0,3})[\s\-._]?(\d{1,4})\b")
STRICT_PLATE_REGEX = re.compile(r"^[A-Z]{2}-\d{1,2}-[A-Z]{1,3}-\d{1,4}$")
CHAR_TO_DIGIT = {"O": "0", "Q": "0", "I": "1", "L": "1", "S": "5", "B": "8", "Z": "2", "G": "6"}
DIGIT_TO_CHAR = {"0": "O", "1": "I", "5": "S", "8": "B", "2": "Z", "6": "G"}


def get_ocr_engine():
    global _OCR_INSTANCE, _OCR_LOAD_ERROR
    if _OCR_INSTANCE is not None:
        return _OCR_INSTANCE
    if _OCR_LOAD_ERROR is not None:
        return None
    try:
        from rapidocr_onnxruntime import RapidOCR

        _OCR_INSTANCE = RapidOCR()
        logger.info("Loaded local RapidOCR ONNX engine.")
        return _OCR_INSTANCE
    except Exception as exc:
        _OCR_LOAD_ERROR = str(exc)
        logger.warning("RapidOCR unavailable: %s", exc)
        return None


def normalize_plate(raw: str) -> Tuple[str, bool]:
    upper = raw.upper().strip()
    # First check explicit delimiter-separated plate (e.g., KA-14-EX-2026 / KA 14 AB 1234)
    sm = PLATE_REGEX.search(upper)
    if sm:
        st, rto, series, num = sm.groups()
        parts = [p for p in [st, rto, series, num] if p]
        formatted = "-".join(parts)
        if STRICT_PLATE_REGEX.match(formatted):
            return formatted, True

    cleaned = re.sub(r"[^A-Z0-9]", "", upper)
    # Remove leading 'IND' hologram sticker text if merged
    if cleaned.startswith("IND") and len(cleaned) >= 11:
        cleaned = cleaned[3:]

    # Prefer 4-digit trailing number whenever total length allows (non-greedy series)
    m = re.match(r"^([A-Z0-9]{2})([A-Z0-9]{2})([A-Z]{1,3}?)(\d{4})$", cleaned)
    if not m:
        m = re.match(r"^([A-Z0-9]{2})([A-Z0-9]{1,2})([A-Z0-9]{0,2}?)(\d{4})$", cleaned)
    if not m:
        m = re.match(r"^([A-Z0-9]{2})([A-Z0-9]{1,2})([A-Z0-9]{0,3}?)(\d{1,4})$", cleaned)
    if not m:
        return cleaned[:16], False

    st, rto, series, num = m.groups()
    st_fixed = "".join(DIGIT_TO_CHAR.get(ch, ch) for ch in st)
    rto_fixed = "".join(CHAR_TO_DIGIT.get(ch, ch) for ch in rto)
    series_fixed = "".join(DIGIT_TO_CHAR.get(ch, ch) for ch in series)
    num_fixed = "".join(CHAR_TO_DIGIT.get(ch, ch) for ch in num)

    parts = [p for p in [st_fixed, rto_fixed, series_fixed, num_fixed] if p]
    formatted = "-".join(parts)
    is_valid = bool(STRICT_PLATE_REGEX.match(formatted))
    return formatted, is_valid


def validate_plate_format(plate: str) -> bool:
    s = plate.strip().upper()
    compact = re.sub(r"[\s\-]", "", s)
    return bool(re.match(r"^[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{1,4}$", compact))


def extract_number_plate(image_bytes: bytes) -> Dict[str, Any]:
    """Run local OCR on uploaded vehicle image bytes and return structured plate info."""
    try:
        img = Image.open(io.BytesIO(image_bytes))
        img = ImageOps.exif_transpose(img).convert("RGB")
        width, height = img.size
    except Exception as exc:
        return {
            "success": False,
            "engine": "none",
            "extracted_text": "",
            "raw_texts": [],
            "confidence": 0.0,
            "format_valid": False,
            "plate_box": None,
            "message": f"Invalid image file: {exc}",
        }

    engine = get_ocr_engine()
    if engine is None:
        return {
            "success": False,
            "engine": "manual_fallback",
            "extracted_text": "",
            "raw_texts": [],
            "confidence": 0.0,
            "format_valid": False,
            "plate_box": None,
            "message": f"Local OCR engine unavailable ({_OCR_LOAD_ERROR}). Please enter the plate number manually.",
        }

    import numpy as np

    # Downscale very large photos for fast inference while preserving plate legibility
    max_dim = 1280
    if max(width, height) > max_dim:
        scale = max_dim / max(width, height)
        img_resized = img.resize((int(width * scale), int(height * scale)))
    else:
        img_resized = img
    rw, rh = img_resized.size

    arr = np.array(img_resized)
    results, _ = engine(arr)

    if not results:
        return {
            "success": False,
            "engine": "rapidocr_onnxruntime_local",
            "extracted_text": "",
            "raw_texts": [],
            "confidence": 0.0,
            "format_valid": False,
            "plate_box": None,
            "message": "No readable text detected in the image. You can adjust lighting/crop or enter the plate manually.",
        }

    candidates: List[Dict[str, Any]] = []
    raw_texts: List[Dict[str, Any]] = []

    def _box_pct(pts) -> Dict[str, float]:
        xs = [float(p[0]) for p in pts]
        ys = [float(p[1]) for p in pts]
        min_x, max_x = max(0.0, min(xs)), min(float(rw), max(xs))
        min_y, max_y = max(0.0, min(ys)), min(float(rh), max(ys))
        return {
            "x": round((min_x / rw) * 100.0, 2),
            "y": round((min_y / rh) * 100.0, 2),
            "w": round(((max_x - min_x) / rw) * 100.0, 2),
            "h": round(((max_y - min_y) / rh) * 100.0, 2),
        }

    for entry in results:
        box_pts, text_str, score = entry
        text_clean = str(text_str).strip()
        conf = round(float(score) * 100.0, 1)
        raw_texts.append({"text": text_clean, "confidence": conf})

        norm, is_valid = normalize_plate(text_clean)
        if len(re.sub(r"[^A-Z0-9]", "", norm)) >= 6:
            # Weight valid plate format highest, especially KA state prefix
            rank = conf + (50 if is_valid else 0) + (15 if norm.startswith("KA-") else 0)
            candidates.append(
                {
                    "text": norm,
                    "raw": text_clean,
                    "confidence": conf,
                    "valid": is_valid,
                    "box": _box_pct(box_pts),
                    "rank": rank,
                }
            )

    # Also test combining adjacent lines (for two-line bike/truck plates like KA-14 / AB-1234)
    if len(results) >= 2:
        for i in range(len(results) - 1):
            t1, s1 = str(results[i][1]).strip(), float(results[i][2])
            t2, s2 = str(results[i + 1][1]).strip(), float(results[i + 1][2])
            combined = f"{t1} {t2}"
            norm, is_valid = normalize_plate(combined)
            if is_valid:
                b1, b2 = results[i][0], results[i + 1][0]
                all_pts = list(b1) + list(b2)
                conf = round(((s1 + s2) / 2.0) * 100.0, 1)
                rank = conf + 55 + (15 if norm.startswith("KA-") else 0)
                candidates.append(
                    {
                        "text": norm,
                        "raw": combined,
                        "confidence": conf,
                        "valid": True,
                        "box": _box_pct(all_pts),
                        "rank": rank,
                    }
                )

    if not candidates:
        best_raw = max(raw_texts, key=lambda x: x["confidence"])
        norm, is_valid = normalize_plate(best_raw["text"])
        return {
            "success": True,
            "engine": "rapidocr_onnxruntime_local",
            "extracted_text": norm or best_raw["text"],
            "raw_texts": raw_texts,
            "confidence": best_raw["confidence"],
            "format_valid": is_valid,
            "plate_box": _box_pct(results[0][0]),
            "message": "Text detected — please verify or correct the registration number before proceeding.",
        }

    best = max(candidates, key=lambda c: c["rank"])
    return {
        "success": True,
        "engine": "rapidocr_onnxruntime_local",
        "extracted_text": best["text"],
        "raw_texts": raw_texts,
        "confidence": best["confidence"],
        "format_valid": best["valid"],
        "plate_box": best["box"],
        "message": (
            "Number plate recognized. Please review and confirm before registering."
            if best["valid"]
            else "Candidate text detected. Please verify the format (e.g., KA-14-AB-1234)."
        ),
    }
