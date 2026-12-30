"""
SENIOR OFFICER ONLY report generation & export APIs (PDF, Excel, CSV).
Regular check-post officers receive HTTP 403 Forbidden from backend RBAC.
"""
from __future__ import annotations

import csv
import io
from datetime import datetime, timedelta, timezone
from typing import List, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session

from ..auth import require_admin
from ..database import get_db
from ..models import (
    AuditLog,
    CashInspection,
    CheckPost,
    DocumentVerification,
    Evidence,
    GoodsInspection,
    Incident,
    Inspection,
    User,
    Vehicle,
)

router = APIRouter(prefix="/api/reports", tags=["Senior Officer Reports"])


def _build_report_rows(
    db: Session,
    report_type: str,
    check_post_id: str | None,
    category: str | None,
    days_back: int | None,
) -> Tuple[str, List[str], List[List[str]]]:
    cutoff = None
    if days_back:
        cutoff = datetime.now(timezone.utc) - timedelta(days=days_back)

    def _after(dt) -> bool:
        if not cutoff or not dt:
            return True
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt >= cutoff

    rt = report_type.lower()

    if rt in ("daily", "weekly", "monthly", "inspections"):
        title = {
            "daily": "Daily Vehicle Inspection Report",
            "weekly": "Weekly Vehicle Inspection Report",
            "monthly": "Monthly Vehicle Inspection Report",
            "inspections": "Consolidated Vehicle Inspections Report",
        }[rt]
        items = db.query(Inspection).order_by(Inspection.created_at.desc()).all()
        if check_post_id and check_post_id.upper() != "ALL":
            items = [i for i in items if (i.check_post_id or "") == check_post_id.upper()]
        if cutoff:
            items = [i for i in items if _after(i.created_at)]
        headers = ["Inspection ID", "Vehicle ID", "Check Post", "Officer", "Date", "Docs", "Risk Status", "Journey Purpose", "Remarks"]
        rows = [
            [
                i.id,
                i.vehicle_id,
                i.check_post_id or "-",
                i.officer_name,
                i.inspection_date,
                i.document_status,
                i.risk_status,
                (i.journey_purpose or "-")[:40],
                (i.remarks or "-")[:50],
            ]
            for i in items
        ]
        return title, headers, rows

    if rt == "vehicle":
        vs = db.query(Vehicle).order_by(Vehicle.id).all()
        if category and category.upper() != "ALL":
            vs = [v for v in vs if v.category.lower() == category.lower()]
        headers = ["Vehicle ID", "Registration", "Category", "Route", "Nearest CP", "Risk Status", "Frozen", "Latest Inspection", "Flag Reason"]
        rows = [
            [
                v.id,
                v.registration_number,
                v.category,
                f"{v.origin} -> {v.destination}",
                v.nearest_check_post_id or "-",
                v.risk_status,
                "YES" if (v.movement_frozen or v.risk_status == "SUSPICIOUS") else "NO",
                v.inspection_id_latest or "-",
                (v.flag_reason or "-")[:45],
            ]
            for v in vs
        ]
        return "Vehicle-Wise Inspection & Tracking Report", headers, rows

    if rt == "checkpost":
        cps = db.query(CheckPost).order_by(CheckPost.id).all()
        all_ins = db.query(Inspection).all()
        all_v = db.query(Vehicle).all()
        headers = ["Check Post", "Name", "District", "Officer", "Status", "Vehicles Nearest", "Inspections", "Suspicious Nearest"]
        rows = [
            [
                cp.id,
                cp.name,
                cp.district or "Shivamogga",
                cp.officer.name if cp.officer else "-",
                cp.status,
                str(sum(1 for v in all_v if v.nearest_check_post_id == cp.id)),
                str(sum(1 for i in all_ins if i.check_post_id == cp.id)),
                str(sum(1 for v in all_v if v.nearest_check_post_id == cp.id and v.risk_status == "SUSPICIOUS")),
            ]
            for cp in cps
        ]
        return "Check-Post-Wise Deployment & Coverage Report", headers, rows

    if rt == "discrepancy":
        ds = db.query(DocumentVerification).order_by(DocumentVerification.created_at.desc()).all()
        headers = ["ID", "Inspection ID", "Vehicle ID", "Status", "Missing Docs", "Reviewed By", "Timestamp"]
        rows = [
            [
                str(d.id),
                d.inspection_id or "-",
                d.vehicle_id or "-",
                d.overall_status,
                d.missing_docs_json,
                d.verified_by,
                str(d.created_at)[:19],
            ]
            for d in ds
        ]
        return "Document Discrepancy & Verification Report", headers, rows

    if rt == "suspicious":
        vs = db.query(Vehicle).filter(Vehicle.risk_status != "NORMAL").order_by(Vehicle.id).all()
        headers = ["Vehicle ID", "Registration", "Category", "Check Post", "Inspection ID", "Status", "Frozen GPS", "Reason"]
        rows = [
            [
                v.id,
                v.registration_number,
                v.category,
                v.nearest_check_post_id or "-",
                v.inspection_id_latest or "-",
                v.risk_status,
                f"{v.current_lat:.5f}, {v.current_lon:.5f}",
                (v.flag_reason or "-")[:60],
            ]
            for v in vs
        ]
        return "Suspicious Vehicles & Supervisory Review Report", headers, rows

    if rt == "cash_goods":
        cs = db.query(CashInspection).order_by(CashInspection.created_at.desc()).all()
        gs = {g.inspection_id: g for g in db.query(GoodsInspection).all() if g.inspection_id}
        headers = ["Inspection ID", "Vehicle ID", "Cash", "Doc Status", "Goods Category", "Goods Desc", "Result", "Officer"]
        rows = []
        for c in cs:
            g = gs.get(c.inspection_id)
            rows.append([
                c.inspection_id or "-",
                c.vehicle_id or "-",
                f"{c.currency} {c.cash_amount:,.0f}",
                c.doc_status,
                g.goods_category if g else "-",
                (g.goods_description if g else "-")[:35],
                c.result,
                c.recorded_by,
            ])
        return "Cash & Goods Inspection Report", headers, rows

    if rt == "incident":
        incs = db.query(Incident).order_by(Incident.created_at.desc()).all()
        headers = ["Incident ID", "Vehicle ID", "Inspection ID", "Check Post", "Category", "Status", "Reporting Officer", "Description"]
        rows = [
            [
                i.id,
                i.vehicle_id or "-",
                i.inspection_id or "-",
                i.check_post_id or "-",
                i.violation_category,
                i.status,
                i.officer_name,
                i.description[:50],
            ]
            for i in incs
        ]
        return "Incident Management Report", headers, rows

    if rt == "evidence":
        evs = db.query(Evidence).filter(Evidence.is_deleted.is_(False)).order_by(Evidence.created_at.desc()).all()
        headers = ["Evidence ID", "Type", "Category", "Vehicle ID", "Inspection ID", "Check Post", "Location Source", "Uploaded By"]
        rows = [
            [e.id, e.media_type, e.category, e.vehicle_id or "-", e.inspection_id or "-", e.check_post_id or "-", e.location_source, e.uploaded_by]
            for e in evs
        ]
        return "Evidence Repository Summary Report", headers, rows

    if rt == "officer_activity":
        logs = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(250).all()
        headers = ["Timestamp", "Officer", "Action", "Entity Type", "Entity ID", "Details"]
        rows = [
            [str(l.created_at)[:19], l.actor_username, l.action, l.entity_type, l.entity_id or "-", (l.details or "")[:65]]
            for l in logs
        ]
        return "Officer Activity & Audit Trail Report", headers, rows

    raise HTTPException(status_code=400, detail=f"Unknown report_type '{report_type}'.")


@router.get("/export")
def export_report(
    report_type: str = Query(default="daily"),
    format: str = Query(default="pdf", pattern="^(pdf|excel|csv)$"),
    check_post_id: str | None = Query(default=None),
    category: str | None = Query(default=None),
    admin_user: User = Depends(require_admin),  # STRICT SENIOR OFFICER ONLY!
    db: Session = Depends(get_db),
):
    days_map = {"daily": 1, "weekly": 7, "monthly": 30}
    title, headers, rows = _build_report_rows(
        db, report_type, check_post_id, category, days_map.get(report_type.lower())
    )
    now = datetime.now(timezone.utc)
    ref_no = f"CP360-RPT-{now.strftime('%Y%m%d-%H%M%S')}"

    db.add(
        AuditLog(
            actor_id=admin_user.id,
            actor_username=admin_user.username,
            action="REPORT_EXPORTED",
            entity_type="REPORT",
            entity_id=ref_no,
            details=f"Generated {report_type} report as {format.upper()} ({len(rows)} rows).",
            created_at=now,
        )
    )
    db.commit()

    if format == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow([f"CHECKPOINT 360 — {title}"])
        w.writerow([f"Reference: {ref_no}", f"Generated By: {admin_user.full_name}", f"UTC: {now.isoformat()}"])
        w.writerow([])
        w.writerow(headers)
        w.writerows(rows)
        return StreamingResponse(
            iter([buf.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="{ref_no}.csv"'},
        )

    if format == "excel":
        wb = Workbook()
        ws = wb.active
        ws.title = "Report"
        ws.append([f"CHECKPOINT 360 — {title}"])
        ws["A1"].font = Font(bold=True, size=14, color="0A1628")
        ws.append([f"Ref: {ref_no}", f"Generated By: {admin_user.full_name}", f"Time: {now.strftime('%Y-%m-%d %H:%M UTC')}"])
        ws.append([])
        ws.append(headers)
        header_row = ws.max_row
        fill = PatternFill(start_color="0A1628", end_color="0A1628", fill_type="solid")
        for cell in ws[header_row]:
            cell.fill = fill
            cell.font = Font(bold=True, color="FFFFFF")
        for r in rows:
            ws.append(r)
        out = io.BytesIO()
        wb.save(out)
        out.seek(0)
        return StreamingResponse(
            out,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{ref_no}.xlsx"'},
        )

    # PDF via ReportLab
    out = io.BytesIO()
    doc = SimpleDocTemplate(out, pagesize=landscape(A4), leftMargin=24, rightMargin=24, topMargin=24, bottomMargin=24)
    styles = getSampleStyleSheet()
    elements = [
        Paragraph(f"<b>CHECKPOINT 360 — {title}</b>", styles["Title"]),
        Paragraph(
            f"Ref: {ref_no} &nbsp;|&nbsp; District: Shivamogga (Demo) &nbsp;|&nbsp; "
            f"Generated by: {admin_user.full_name} &nbsp;|&nbsp; {now.strftime('%Y-%m-%d %H:%M UTC')}",
            styles["Normal"],
        ),
        Spacer(1, 10),
    ]
    data = [headers] + (rows if rows else [["No matching database records found."] + [""] * (len(headers) - 1)])
    tbl = Table(data, repeatRows=1)
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0A1628")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 7.5),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]
        )
    )
    elements.append(tbl)
    doc.build(elements)
    out.seek(0)
    return StreamingResponse(
        out,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{ref_no}.pdf"'},
    )
