from __future__ import annotations

import re

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import User, Vehicle
from ..ocr import extract_number_plate, validate_plate_format
from ..serializers import serialize_vehicle

router = APIRouter(prefix="/api/ocr", tags=["OCR Number Plate Scanner"])


def _find_registry_match(db: Session, plate: str):
    if not plate:
        return None
    target = re.sub(r"[\s\-]", "", plate.upper())
    for v in db.query(Vehicle).all():
        cur = re.sub(r"[\s\-]", "", v.registration_number.upper())
        if cur == target:
            return serialize_vehicle(v)
    return None


@router.post("/number-plate")
async def scan_number_plate(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Empty image uploaded.")
    if len(content) > 15 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Image size must be under 15 MB.")

    result = extract_number_plate(content)
    match = _find_registry_match(db, result.get("extracted_text", ""))
    result["registry_match"] = match
    result["exists_in_registry"] = match is not None
    return result


@router.get("/lookup")
def lookup_plate_in_registry(
    plate: str = Query(..., min_length=2),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    match = _find_registry_match(db, plate)
    return {
        "plate": plate.strip().upper(),
        "format_valid": validate_plate_format(plate),
        "exists_in_registry": match is not None,
        "registry_match": match,
    }
