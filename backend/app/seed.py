from __future__ import annotations

import json
import random
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Tuple

from sqlalchemy.orm import Session

from .auth import hash_password
from .config import DEFAULT_PROXIMITY_RADIUS_KM
from .geo import compute_cumulative_km, haversine_km, interpolate_along_polyline, load_corridors_data
from .models import (
    Alert,
    AuditLog,
    CheckPost,
    GpsPosition,
    Officer,
    RiskFlag,
    Role,
    SuspiciousFlag,
    TrackingEvent,
    User,
    Vehicle,
    VehicleRoute,
)

# 20 demonstration vehicles:
# Exact distribution requested:
# - 8 Cars
# - 5 Bikes
# - 4 Trucks
# - 3 Buses
# Exact initial risk distribution requested:
# - 16 Normal
# - 3 Suspicious (VH-009, VH-013, VH-016)
# - 1 Under Review (VH-018)
VEHICLE_SPECS = [
    # (id, reg, category, make_model, color, corridor_id, origin, dest, init_progress, init_dir, speed, risk, rule, reason, remarks)
    ("VH-001", "KA-14-MC-0001", "Car", "Maruti Dzire Sedan", "White", "COR-1", "Shivamogga City", "Bhadravathi", 0.14, 1, 44.0, "NORMAL", None, None, "Routine commuter transit (simulated)."),
    ("VH-002", "KA-14-EF-0002", "Car", "Hyundai Creta SUV", "Silver", "COR-2", "Shivamogga City", "Sagara", 0.09, 1, 52.0, "NORMAL", None, None, "Clear document check on previous corridor."),
    ("VH-003", "KA-14-GH-0003", "Bike", "Honda Activa 6G", "Grey", "COR-3", "Shivamogga City", "Thirthahalli", 0.18, 1, 34.0, "NORMAL", None, None, "Local two-wheeler movement."),
    ("VH-004", "KA-14-MH-0004", "Car", "Toyota Innova Crysta", "Pearl White", "COR-1", "Bhadravathi", "Shivamogga City", 0.56, -1, 48.0, "NORMAL", None, None, "Normal passenger vehicle."),
    ("VH-005", "KA-14-JK-0005", "Truck", "Tata 407 Goods Carrier", "Yellow/Blue", "COR-4", "Shivamogga City", "Holehonnur", 0.24, 1, 29.0, "NORMAL", None, None, "Verified agricultural produce manifest."),
    ("VH-006", "KA-14-BS-0006", "Bus", "KSRTC Sarige Stage Bus", "Red/Cream", "COR-2", "Sagara", "Shivamogga City", 0.42, -1, 36.0, "NORMAL", None, None, "Scheduled public transit service."),
    ("VH-007", "KA-14-BK-0007", "Bike", "Royal Enfield Classic", "Black", "COR-5", "Shivamogga City", "Honnali", 0.22, 1, 41.0, "NORMAL", None, None, "Normal highway transit."),
    ("VH-008", "KA-14-CD-0008", "Car", "Tata Nexon EV", "Teal", "COR-6", "Shivamogga City", "Shikaripura", 0.16, 1, 46.0, "NORMAL", None, None, "Clear routine verification."),
    ("VH-009", "KA-14-TR-0009", "Truck", "Ashok Leyland 1618", "Orange/Brown", "COR-3", "Thirthahalli", "Shivamogga City", 0.48, -1, 26.0, "SUSPICIOUS", "RESTRICTED_GOODS_CONCERN", "Officer-recorded concern involving suspected restricted goods in cargo bay.", "Flagged by patrol briefing pending authorized cargo verification."),
    ("VH-010", "KA-14-LN-0010", "Bus", "Malnad Travels Express", "White/Blue", "COR-1", "Shivamogga City", "Bhadravathi", 0.72, 1, 38.0, "NORMAL", None, None, "Regular inter-town express bus."),
    ("VH-011", "KA-14-BK-0011", "Bike", "Bajaj Pulsar 150", "Red/Black", "COR-7", "Shivamogga City", "Narasimharajapura", 0.20, 1, 37.0, "NORMAL", None, None, "Routine movement near Umblebailu."),
    ("VH-012", "KA-14-PQ-0012", "Car", "Mahindra XUV700", "Midnight Blue", "COR-5", "Honnali", "Shivamogga City", 0.65, -1, 56.0, "NORMAL", None, None, "Clear transit along SH 25."),
    ("VH-013", "KA-14-AB-0013", "Car", "Hyundai i20 Hatchback", "Steel Grey", "COR-1", "Shivamogga City", "Bhadravathi", 0.36, 1, 49.0, "SUSPICIOUS", "UNDOCUMENTED_CASH_REPORT", "Cash recorded without supporting documentation — awaiting supervisory review.", "Recorded near Bhadravathi corridor. Review flag only, not a determination of guilt."),
    ("VH-014", "KA-14-TR-0014", "Truck", "Eicher Pro 2049", "White", "COR-6", "Shikaripura", "Shivamogga City", 0.54, -1, 31.0, "NORMAL", None, None, "Timber transit permit digitally verified."),
    ("VH-015", "KA-14-BS-0015", "Bus", "Sahyadri Deluxe Coach", "Silver/Green", "COR-4", "Holehonnur", "Shivamogga City", 0.68, -1, 35.0, "NORMAL", None, None, "Scheduled commuter bus."),
    ("VH-016", "KA-14-TR-0016", "Truck", "BharatBenz 1217C", "Yellow", "COR-2", "Ayanur", "Sagara", 0.31, 1, 28.0, "SUSPICIOUS", "UNRESOLVED_INCIDENT", "Unresolved inspection incident logged on NH 69 northwest corridor.", "Awaiting follow-up verification from Sagara station officer."),
    ("VH-017", "KA-14-BK-0017", "Bike", "TVS Apache RTR 160", "Blue", "COR-4", "Shivamogga City", "Holehonnur", 0.48, 1, 39.0, "NORMAL", None, None, "Routine movement on NE corridor."),
    ("VH-018", "KA-14-BK-0018", "Bike", "Hero Splendor Plus", "Black/Silver", "COR-7", "Narasimharajapura", "Shivamogga City", 0.52, -1, 33.0, "UNDER_REVIEW", "DOCUMENT_DISCREPANCY", "Document verification discrepancy requiring supervisory examination.", "RC/permit photo copy mismatch flagged for quick secondary review."),
    ("VH-019", "KA-14-RS-0019", "Car", "Kia Seltos SUV", "White", "COR-3", "Shivamogga City", "Thirthahalli", 0.34, 1, 50.0, "NORMAL", None, None, "Normal transit near Gajanuru."),
    ("VH-020", "KA-14-UV-0020", "Car", "Honda City Sedan", "Charcoal", "COR-5", "Shivamogga City", "Honnali", 0.42, 1, 47.0, "NORMAL", None, None, "Clear routine transit."),
]

CHECKPOST_SPECS = [
    ("CP-01", "Shivamogga Central Check Post", "COR-1", "Central Hub (Gateway to Malnad)", "Mahaveer Circle Junction, Shivamogga", 13.9299, 75.5681, "Kote Police Station, Shivamogga", "+91-8182-220101 (Demo)", "Inspector Ravi Kumar", "Circle Inspector (PI)", "ACTIVE", 3.0),
    ("CP-02", "Bhadravathi East Check Post", "COR-1", "East / Southeast — NH 69", "NH 69 Near Machenahalli – Bhadravathi", 13.8485, 75.7050, "Bhadravathi Town PS", "+91-8182-266102 (Demo)", "SI Prakash H", "Sub-Inspector (SI)", "ACTIVE", 3.0),
    ("CP-03", "Sagara Northwest Check Post", "COR-2", "Northwest — NH 69", "NH 69 Approach, Ayanur–Sagara", 14.1220, 75.1150, "Sagara Town PS", "+91-8183-226103 (Demo)", "ASI Manjunath", "Asst. Sub-Inspector (ASI)", "ACTIVE", 3.2),
    ("CP-04", "Thirthahalli Southwest Check Post", "COR-3", "Southwest — NH 169", "NH 169, Gajanuru–Thirthahalli", 13.7560, 75.3480, "Thirthahalli PS", "+91-8181-228104 (Demo)", "SI Anil Kumar", "Sub-Inspector (SI)", "ACTIVE", 3.0),
    ("CP-05", "Holehonnur Northeast Check Post", "COR-4", "Northeast — Holehonnur Rd", "Holehonnur Bridge Approach", 14.0042, 75.6762, "Holehonnur PS", "+91-8182-246105 (Demo)", "HC Suresh", "Head Constable (HC)", "ACTIVE", 2.8),
    ("CP-06", "Honnali North Check Post", "COR-5", "North — SH 25", "SH 25 Approach, Honnali Corridor", 14.1700, 75.6300, "Honnali PS", "+91-8188-251106 (Demo)", "SI Shankar", "Sub-Inspector (SI)", "ACTIVE", 3.0),
    ("CP-07", "Shikaripura North-Northwest Check Post", "COR-6", "North-Northwest — Sowlanga Rd", "Sowlanga – Shikaripura Highway", 14.2100, 75.4100, "Shikaripura Town PS", "+91-8187-222107 (Demo)", "ASI Ramesh", "Asst. Sub-Inspector (ASI)", "ACTIVE", 3.0),
]


def _snap_to_polyline(lat: float, lon: float, coords: List[List[float]]) -> Tuple[float, float]:
    best = coords[0]
    best_d = float("inf")
    for pt in coords:
        d = haversine_km(lat, lon, pt[0], pt[1])
        if d < best_d:
            best_d = d
            best = pt
    return round(best[0], 6), round(best[1], 6)


def _find_nearest_cp(lat: float, lon: float, check_posts: List[CheckPost]) -> Tuple[CheckPost, float]:
    best_cp = check_posts[0]
    best_d = float("inf")
    for cp in check_posts:
        d = haversine_km(lat, lon, cp.latitude, cp.longitude)
        if d < best_d:
            best_d = d
            best_cp = cp
    return best_cp, round(best_d, 2)


def seed_database(db: Session, force_reset_vehicles: bool = False) -> None:
    """Idempotent seed for roles, users, corridors, officers, check posts, and 20 vehicles."""
    now = datetime.now(timezone.utc)

    # 1. Roles
    admin_role = db.query(Role).filter(Role.name == "admin").first()
    if not admin_role:
        admin_role = Role(
            name="admin",
            display_name="District Senior Officer",
            description="Full command authority: monitoring, flagging, clearing flags, check-post creation, and audit review.",
        )
        db.add(admin_role)

    officer_role = db.query(Role).filter(Role.name == "officer").first()
    if not officer_role:
        officer_role = Role(
            name="officer",
            display_name="Check Post Officer",
            description="Operational monitoring, proximity alerts, and flagging vehicles for supervisory review.",
        )
        db.add(officer_role)
    db.flush()

    # 2. Users (securely hashed PBKDF2-HMAC-SHA256)
    if not db.query(User).filter(User.username == "admin").first():
        db.add(
            User(
                username="admin",
                full_name="SP Ananya Deshmukh, IPS (Demo)",
                badge_id="KAR-SHM-001",
                designation="District Senior Officer",
                station="Shivamogga District Police HQ",
                email="sp-demo@checkpoint360.local",
                password_hash=hash_password("Admin@123"),
                role_id=admin_role.id,
            )
        )
    if not db.query(User).filter(User.username == "officer").first():
        db.add(
            User(
                username="officer",
                full_name="SI Prakash H (Demo)",
                badge_id="KAR-SHM-104",
                designation="Check Post Officer",
                station="Bhadravathi East Check Post",
                email="officer-demo@checkpoint360.local",
                password_hash=hash_password("Officer@123"),
                role_id=officer_role.id,
            )
        )
    db.flush()

    # 3. Routes (7 real OSRM Shivamogga corridors)
    corridors_data = load_corridors_data()["corridors"]
    routes_by_corridor: Dict[str, VehicleRoute] = {}
    coords_by_corridor: Dict[str, List[List[float]]] = {}
    cum_by_corridor: Dict[str, List[float]] = {}

    for cor in corridors_data:
        cid = cor["id"]
        coords = cor["coordinates"]
        coords_by_corridor[cid] = coords
        cum_by_corridor[cid] = compute_cumulative_km(coords)

        route = db.query(VehicleRoute).filter(VehicleRoute.id == cid).first()
        if not route:
            route = VehicleRoute(
                id=cid,
                corridor_id=cid,
                name=cor["name"],
                highway=cor["highway"],
                direction_label=cor["direction"],
                origin_name="Shivamogga City",
                destination_name=cor["short_name"],
                distance_km=cor["distance_km"],
                color=cor["color"],
                geometry_source=cor["source"],
                coordinates_json=json.dumps(coords),
            )
            db.add(route)
        routes_by_corridor[cid] = route
    db.flush()

    # 4. Officers & 7 Check Posts
    check_posts: List[CheckPost] = []
    for (
        cp_id,
        cp_name,
        cor_id,
        cor_label,
        loc_desc,
        lat,
        lon,
        station,
        contact,
        off_name,
        off_desig,
        status,
        radius_km,
    ) in CHECKPOST_SPECS:
        off_code = f"OFF-{cp_id}"
        officer = db.query(Officer).filter(Officer.officer_code == off_code).first()
        if not officer:
            officer = Officer(
                officer_code=off_code,
                name=off_name,
                designation=off_desig,
                police_station=station,
                contact_number=contact,
                is_synthetic=True,
            )
            db.add(officer)
            db.flush()

        cp = db.query(CheckPost).filter(CheckPost.id == cp_id).first()
        if not cp:
            # Snap illustrative check post strictly onto its corridor highway road
            snapped_lat, snapped_lon = (lat, lon)
            if cor_id in coords_by_corridor and cp_id != "CP-01":
                snapped_lat, snapped_lon = _snap_to_polyline(lat, lon, coords_by_corridor[cor_id])
            cp = CheckPost(
                id=cp_id,
                name=cp_name,
                corridor_id=cor_id,
                corridor_label=cor_label,
                location_desc=loc_desc,
                latitude=snapped_lat,
                longitude=snapped_lon,
                police_station=station,
                contact_number=contact,
                status=status,
                proximity_radius_km=radius_km or DEFAULT_PROXIMITY_RADIUS_KM,
                officer_id=officer.id,
                is_illustrative=True,
                last_activity=now,
            )
            db.add(cp)
            db.flush()
        check_posts.append(cp)

    # 5. Vehicles (20 demonstration vehicles)
    existing_vehicles = db.query(Vehicle).count()
    if existing_vehicles > 0 and not force_reset_vehicles:
        # Backfill suspicious_flags table safely for pre-existing seeded demo vehicles
        if db.query(SuspiciousFlag).count() == 0:
            for rf in db.query(RiskFlag).filter(RiskFlag.is_active.is_(True)).all():
                review_label = (
                    "SUSPICIOUS — AWAITING VERIFICATION"
                    if rf.status == "SUSPICIOUS"
                    else "UNDER_REVIEW"
                )
                db.add(
                    SuspiciousFlag(
                        vehicle_id=rf.vehicle_id,
                        inspection_id=rf.inspection_id,
                        check_post_id=rf.check_post_id,
                        evidence_id=rf.evidence_id,
                        rule_code=rf.rule_code,
                        reason=rf.reason,
                        officer_name=rf.flagged_by,
                        officer_username="system",
                        review_status=review_label,
                        remarks=rf.officer_remarks or "",
                        status_history_json=json.dumps(
                            [
                                {
                                    "status": review_label,
                                    "actor": rf.flagged_by,
                                    "note": rf.reason,
                                    "at": (rf.created_at or now).isoformat(),
                                }
                            ]
                        ),
                        is_active=True,
                        created_at=rf.created_at or now,
                        updated_at=rf.created_at or now,
                    )
                )
        db.commit()
        return

    if force_reset_vehicles:
        # Only reset the 20 seeded demo vehicles so field-registered vehicles/inspections/evidence stay preserved!
        demo_ids = [s[0] for s in VEHICLE_SPECS]
        db.query(GpsPosition).filter(GpsPosition.vehicle_id.in_(demo_ids)).delete(synchronize_session=False)
        db.query(TrackingEvent).filter(TrackingEvent.vehicle_id.in_(demo_ids)).delete(synchronize_session=False)
        db.query(Alert).filter(Alert.vehicle_id.in_(demo_ids)).delete(synchronize_session=False)
        db.query(RiskFlag).filter(RiskFlag.vehicle_id.in_(demo_ids)).delete(synchronize_session=False)
        db.query(SuspiciousFlag).filter(SuspiciousFlag.vehicle_id.in_(demo_ids)).delete(synchronize_session=False)
        # Reset existing demo vehicle coordinates in place if they still exist (preserves FK refs!)
        existing_demo = {
            v.id: v for v in db.query(Vehicle).filter(Vehicle.id.in_(demo_ids)).all()
        }
        for spec in VEHICLE_SPECS:
            vid, reg, cat, make_model, color_desc, cor_id, origin, dest, init_prog, init_dir, speed, risk, rule_code, reason, remarks = spec
            if vid in existing_demo:
                v = existing_demo[vid]
                coords = coords_by_corridor[cor_id]
                cum_km = cum_by_corridor[cor_id]
                lat, lon, hdg, comp = interpolate_along_polyline(coords, cum_km, init_prog, init_dir)
                ncp, dist_km = _find_nearest_cp(lat, lon, check_posts)
                in_prox = dist_km <= ncp.proximity_radius_km
                v.current_lat, v.current_lon = lat, lon
                v.heading_deg, v.compass_dir = hdg, comp
                v.current_speed_kmh = speed
                v.origin, v.destination = origin, dest
                v.route_id, v.route_progress, v.route_direction = cor_id, init_prog, init_dir
                v.nearest_check_post_id, v.distance_to_cp_km, v.in_cp_proximity = ncp.id, dist_km, in_prox
                v.tracking_status = "APPROACHING_CP" if in_prox else "MOVING"
                v.risk_status, v.flag_reason, v.officer_remarks = risk, reason, remarks
                v.last_updated = now
                if risk in ("SUSPICIOUS", "UNDER_REVIEW"):
                    rev_label = "SUSPICIOUS — AWAITING VERIFICATION" if risk == "SUSPICIOUS" else "UNDER_REVIEW"
                    db.add(
                        RiskFlag(
                            vehicle_id=vid,
                            check_post_id=ncp.id,
                            rule_code=rule_code or "OFFICER_REVIEW_FLAG",
                            status=risk,
                            reason=reason or "",
                            officer_remarks=remarks or "",
                            review_status=rev_label,
                            flagged_by="District Command Monitoring (Demo)",
                            is_active=True,
                            created_at=now,
                        )
                    )
                    db.add(
                        SuspiciousFlag(
                            vehicle_id=vid,
                            check_post_id=ncp.id,
                            rule_code=rule_code or "OFFICER_REVIEW_FLAG",
                            reason=reason or "",
                            officer_name="District Command Monitoring (Demo)",
                            officer_username="system",
                            review_status=rev_label,
                            remarks=remarks or "",
                            status_history_json=json.dumps([{"status": rev_label, "actor": "System", "note": reason or "", "at": now.isoformat()}]),
                            is_active=True,
                            created_at=now,
                            updated_at=now,
                        )
                    )
        db.commit()
        return

    alert_counter = 1
    rng = random.Random(2026)

    for spec in VEHICLE_SPECS:
        (
            vid,
            reg,
            cat,
            make_model,
            color_desc,
            cor_id,
            origin,
            dest,
            init_prog,
            init_dir,
            speed,
            risk,
            rule_code,
            reason,
            remarks,
        ) = spec

        coords = coords_by_corridor[cor_id]
        cum_km = cum_by_corridor[cor_id]
        lat, lon, hdg, comp = interpolate_along_polyline(coords, cum_km, init_prog, init_dir)
        nearest_cp, dist_km = _find_nearest_cp(lat, lon, check_posts)
        in_prox = dist_km <= nearest_cp.proximity_radius_km

        v = Vehicle(
            id=vid,
            registration_number=reg,
            category=cat,
            make_model=make_model,
            color_desc=color_desc,
            owner_demo_name=f"Demo Owner ({vid})",
            current_lat=lat,
            current_lon=lon,
            current_speed_kmh=speed,
            heading_deg=hdg,
            compass_dir=comp,
            origin=origin,
            destination=dest,
            route_id=cor_id,
            route_progress=init_prog,
            route_direction=init_dir,
            initial_progress=init_prog,
            initial_direction=init_dir,
            nearest_check_post_id=nearest_cp.id,
            distance_to_cp_km=dist_km,
            in_cp_proximity=in_prox,
            tracking_status="APPROACHING_CP" if in_prox else "MOVING",
            risk_status=risk,
            flag_reason=reason,
            officer_remarks=remarks,
            evidence_notes="Synthetic demo log reference" if risk != "NORMAL" else None,
            is_simulated=True,
            last_updated=now,
        )
        db.add(v)
        db.flush()

        # Seed realistic historical GPS breadcrumbs (12 previous points spaced ~10s apart)
        total_km = max(cum_km[-1], 1.0)
        for step in range(12, 0, -1):
            dt_back = now - timedelta(seconds=step * 25)
            delta_km = (speed * (25.0 / 3600.0)) * step
            hist_p = init_prog - (delta_km / total_km) * init_dir
            hist_p = max(0.0, min(1.0, hist_p))
            h_lat, h_lon, h_hdg, _ = interpolate_along_polyline(coords, cum_km, hist_p, init_dir)
            h_cp, _ = _find_nearest_cp(h_lat, h_lon, check_posts)
            db.add(
                GpsPosition(
                    vehicle_id=vid,
                    latitude=h_lat,
                    longitude=h_lon,
                    speed_kmh=round(max(12.0, speed + rng.uniform(-4.0, 4.0)), 1),
                    heading_deg=h_hdg,
                    risk_status=risk,
                    check_post_id=h_cp.id,
                    recorded_at=dt_back,
                )
            )
        # Current position breadcrumb
        db.add(
            GpsPosition(
                vehicle_id=vid,
                latitude=lat,
                longitude=lon,
                speed_kmh=speed,
                heading_deg=hdg,
                risk_status=risk,
                check_post_id=nearest_cp.id,
                recorded_at=now,
            )
        )

        # Initial risk flag + alert for flagged vehicles
        if risk in ("SUSPICIOUS", "UNDER_REVIEW"):
            rf = RiskFlag(
                vehicle_id=vid,
                check_post_id=nearest_cp.id,
                rule_code=rule_code or "OFFICER_REVIEW_FLAG",
                status=risk,
                reason=reason or "Flagged for supervisory review.",
                officer_remarks=remarks or "",
                evidence_label=f"DEMO-REF-{vid}-01" if risk == "SUSPICIOUS" else f"DEMO-DOC-{vid}-01",
                flagged_by="District Command Monitoring (Demo)",
                is_active=True,
                created_at=now - timedelta(minutes=rng.randint(4, 18)),
            )
            db.add(rf)

            severity = "CRITICAL" if risk == "SUSPICIOUS" else "WARNING"
            title = (
                f"SUSPICIOUS VEHICLE DETECTED — {vid}"
                if risk == "SUSPICIOUS"
                else f"VEHICLE UNDER REVIEW — {vid}"
            )
            aid = f"ALT-{alert_counter:04d}"
            alert_counter += 1
            db.add(
                Alert(
                    id=aid,
                    alert_type="SUSPICIOUS_VEHICLE" if risk == "SUSPICIOUS" else "DOCUMENT_DISCREPANCY",
                    severity=severity,
                    title=title,
                    reason=f"{reg} ({cat}) near {nearest_cp.name}: {reason}",
                    vehicle_id=vid,
                    check_post_id=nearest_cp.id,
                    dedup_key=f"flag:{vid}:{risk}",
                    status="ACTIVE",
                    created_at=now - timedelta(minutes=rng.randint(2, 12)),
                )
            )
            db.add(
                TrackingEvent(
                    vehicle_id=vid,
                    check_post_id=nearest_cp.id,
                    event_type="RISK_FLAGGED",
                    title=title,
                    description=reason or "",
                    latitude=lat,
                    longitude=lon,
                    speed_kmh=speed,
                    severity=severity,
                    created_at=now - timedelta(minutes=rng.randint(2, 12)),
                )
            )

        if in_prox:
            aid = f"ALT-{alert_counter:04d}"
            alert_counter += 1
            db.add(
                Alert(
                    id=aid,
                    alert_type="PROXIMITY_ALERT",
                    severity="INFO",
                    title=f"Approaching {nearest_cp.id} — {vid}",
                    reason=f"{reg} ({cat}) is {dist_km:.2f} km from {nearest_cp.name} (demo proximity radius).",
                    vehicle_id=vid,
                    check_post_id=nearest_cp.id,
                    dedup_key=f"prox:{vid}:{nearest_cp.id}",
                    status="ACTIVE",
                    created_at=now - timedelta(minutes=1),
                )
            )

    # Initial system event & audit log
    db.add(
        TrackingEvent(
            vehicle_id=None,
            check_post_id="CP-01",
            event_type="SYSTEM_START",
            title="CHECKPOINT 360 Simulation Initialized",
            description="20 demonstration vehicles active across 7 Shivamogga OSM road corridors and 7 check posts.",
            latitude=13.9299,
            longitude=75.5681,
            severity="INFO",
            created_at=now,
        )
    )
    db.add(
        AuditLog(
            actor_username="system",
            action="DEMO_DATA_SEEDED",
            entity_type="SYSTEM",
            entity_id="SHIVAMOGGA-360",
            details="Initialized 2 roles, 2 demo accounts, 7 check posts, 7 OSRM road corridors, and 20 vehicles (16 normal, 3 suspicious, 1 under review).",
            created_at=now,
        )
    )
    db.commit()
