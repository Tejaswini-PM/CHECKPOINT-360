from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Role(Base):
    __tablename__ = "roles"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(64), unique=True, nullable=False, index=True)
    display_name = Column(String(120), nullable=False)
    description = Column(Text, default="")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    users = relationship("User", back_populates="role")


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(64), unique=True, nullable=False, index=True)
    full_name = Column(String(120), nullable=False)
    badge_id = Column(String(40), nullable=True)
    designation = Column(String(120), nullable=False)
    station = Column(String(120), default="Shivamogga District Police HQ")
    email = Column(String(160), nullable=True)
    password_hash = Column(String(256), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    role_id = Column(Integer, ForeignKey("roles.id"), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    role = relationship("Role", back_populates="users")
    audit_logs = relationship("AuditLog", back_populates="actor")


class Officer(Base):
    __tablename__ = "officers"

    id = Column(Integer, primary_key=True, index=True)
    officer_code = Column(String(32), unique=True, nullable=False, index=True)
    name = Column(String(120), nullable=False)
    designation = Column(String(80), nullable=False)
    police_station = Column(String(140), nullable=False)
    contact_number = Column(String(40), nullable=False)
    is_synthetic = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    check_posts = relationship("CheckPost", back_populates="officer")


class CheckPost(Base):
    __tablename__ = "check_posts"

    id = Column(String(32), primary_key=True, index=True)
    name = Column(String(160), nullable=False)
    corridor_id = Column(String(32), nullable=True)
    corridor_label = Column(String(160), nullable=True)
    location_desc = Column(String(200), nullable=False)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    police_station = Column(String(160), nullable=False)
    contact_number = Column(String(40), nullable=False)
    status = Column(String(32), default="ACTIVE", nullable=False)
    proximity_radius_km = Column(Float, default=2.5, nullable=False)
    officer_id = Column(Integer, ForeignKey("officers.id"), nullable=True)
    is_illustrative = Column(Boolean, default=True, nullable=False)

    district = Column(String(80), default="Shivamogga", nullable=True)
    state = Column(String(80), default="Karnataka", nullable=True)
    address = Column(Text, default="", nullable=True)
    jurisdiction = Column(String(160), default="", nullable=True)
    officer_code_manual = Column(String(64), default="", nullable=True)
    deployment_date = Column(String(32), default="", nullable=True)
    deployment_remarks = Column(Text, default="", nullable=True)
    registered_source = Column(String(32), default="DEMO_SEED", nullable=True)
    registered_by = Column(String(120), default="System Demo Seed", nullable=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, nullable=True)

    last_activity = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    officer = relationship("Officer", back_populates="check_posts")
    vehicles = relationship("Vehicle", back_populates="nearest_check_post")
    alerts = relationship("Alert", back_populates="check_post")
    inspections = relationship("Inspection", back_populates="check_post")


class VehicleRoute(Base):
    __tablename__ = "vehicle_routes"

    id = Column(String(64), primary_key=True, index=True)
    corridor_id = Column(String(32), nullable=False, index=True)
    name = Column(String(200), nullable=False)
    highway = Column(String(80), nullable=False)
    direction_label = Column(String(80), nullable=False)
    origin_name = Column(String(120), nullable=False)
    destination_name = Column(String(120), nullable=False)
    distance_km = Column(Float, nullable=False)
    color = Column(String(24), default="#2563eb", nullable=False)
    geometry_source = Column(String(40), default="osrm_osm", nullable=False)
    coordinates_json = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    vehicles = relationship("Vehicle", back_populates="route")


class Vehicle(Base):
    __tablename__ = "vehicles"

    id = Column(String(32), primary_key=True, index=True)
    registration_number = Column(String(32), unique=True, nullable=False, index=True)
    category = Column(String(24), nullable=False)
    make_model = Column(String(80), default="", nullable=False)
    color_desc = Column(String(40), default="", nullable=False)
    owner_demo_name = Column(String(120), default="Synthetic Demo Record", nullable=False)

    make = Column(String(80), default="", nullable=True)
    model = Column(String(80), default="", nullable=True)
    description = Column(Text, default="", nullable=True)
    driver_name = Column(String(120), default="", nullable=True)
    driver_contact = Column(String(40), default="", nullable=True)
    driver_license = Column(String(64), default="", nullable=True)
    travel_purpose = Column(String(200), default="", nullable=True)
    expected_duration = Column(String(80), default="", nullable=True)
    verification_session_id = Column(String(40), nullable=True)
    verification_override_reason = Column(Text, default="", nullable=True)
    registered_source = Column(String(32), default="DEMO_SEED", nullable=True)
    join_live_sim = Column(Boolean, default=True, nullable=True)
    registered_by = Column(String(120), default="System Demo Seed", nullable=True)
    inspection_id_latest = Column(String(40), nullable=True)
    coord_is_demo = Column(Boolean, default=True, nullable=True)

    # Persistent suspicious-vehicle freeze state
    movement_frozen = Column(Boolean, default=False, nullable=True)
    frozen_reason = Column(Text, default="", nullable=True)
    frozen_at = Column(DateTime(timezone=True), nullable=True)

    current_lat = Column(Float, nullable=False)
    current_lon = Column(Float, nullable=False)
    current_speed_kmh = Column(Float, default=0.0, nullable=False)
    heading_deg = Column(Float, default=0.0, nullable=False)
    compass_dir = Column(String(16), default="N", nullable=False)

    origin = Column(String(120), nullable=False)
    destination = Column(String(120), nullable=False)
    route_id = Column(String(64), ForeignKey("vehicle_routes.id"), nullable=False)
    route_progress = Column(Float, default=0.0, nullable=False)
    route_direction = Column(Integer, default=1, nullable=False)

    initial_progress = Column(Float, default=0.0, nullable=False)
    initial_direction = Column(Integer, default=1, nullable=False)

    nearest_check_post_id = Column(String(32), ForeignKey("check_posts.id"), nullable=True)
    distance_to_cp_km = Column(Float, default=0.0, nullable=False)
    in_cp_proximity = Column(Boolean, default=False, nullable=False)

    tracking_status = Column(String(32), default="MOVING", nullable=False)
    risk_status = Column(String(24), default="NORMAL", nullable=False)
    flag_reason = Column(Text, nullable=True)
    officer_remarks = Column(Text, nullable=True)
    evidence_notes = Column(Text, nullable=True)

    is_simulated = Column(Boolean, default=True, nullable=False)
    last_updated = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    route = relationship("VehicleRoute", back_populates="vehicles")
    nearest_check_post = relationship("CheckPost", back_populates="vehicles")
    gps_positions = relationship("GpsPosition", back_populates="vehicle", cascade="all, delete-orphan")
    risk_flags = relationship("RiskFlag", back_populates="vehicle", cascade="all, delete-orphan")
    tracking_events = relationship("TrackingEvent", back_populates="vehicle", cascade="all, delete-orphan")
    alerts = relationship("Alert", back_populates="vehicle", cascade="all, delete-orphan")
    inspections = relationship("Inspection", back_populates="vehicle", cascade="all, delete-orphan")
    history_entries = relationship("VehicleHistory", back_populates="vehicle", cascade="all, delete-orphan")
    suspicious_flags = relationship("SuspiciousFlag", back_populates="vehicle", cascade="all, delete-orphan")


class GpsPosition(Base):
    __tablename__ = "gps_positions"

    id = Column(Integer, primary_key=True, index=True)
    vehicle_id = Column(String(32), ForeignKey("vehicles.id"), nullable=False, index=True)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    speed_kmh = Column(Float, nullable=False)
    heading_deg = Column(Float, default=0.0, nullable=False)
    risk_status = Column(String(24), default="NORMAL", nullable=False)
    check_post_id = Column(String(32), ForeignKey("check_posts.id"), nullable=True)
    recorded_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    vehicle = relationship("Vehicle", back_populates="gps_positions")


class TrackingEvent(Base):
    __tablename__ = "tracking_events"

    id = Column(Integer, primary_key=True, index=True)
    vehicle_id = Column(String(32), ForeignKey("vehicles.id"), nullable=True, index=True)
    check_post_id = Column(String(32), ForeignKey("check_posts.id"), nullable=True, index=True)
    event_type = Column(String(48), nullable=False, index=True)
    title = Column(String(160), nullable=False)
    description = Column(Text, default="", nullable=False)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    speed_kmh = Column(Float, nullable=True)
    severity = Column(String(24), default="INFO", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    vehicle = relationship("Vehicle", back_populates="tracking_events")


class RiskFlag(Base):
    __tablename__ = "risk_flags"

    id = Column(Integer, primary_key=True, index=True)
    vehicle_id = Column(String(32), ForeignKey("vehicles.id"), nullable=False, index=True)
    check_post_id = Column(String(32), ForeignKey("check_posts.id"), nullable=True)
    rule_code = Column(String(64), nullable=False)
    status = Column(String(24), nullable=False)
    reason = Column(Text, nullable=False)
    officer_remarks = Column(Text, default="", nullable=False)
    evidence_path = Column(String(256), nullable=True)
    evidence_label = Column(String(160), nullable=True)
    inspection_id = Column(String(40), nullable=True)
    evidence_id = Column(String(32), nullable=True)
    review_status = Column(String(48), default="AWAITING_VERIFICATION", nullable=True)
    flagged_by = Column(String(120), nullable=False)
    cleared_by = Column(String(120), nullable=True)
    clearance_reason = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True, nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    resolved_at = Column(DateTime(timezone=True), nullable=True)

    vehicle = relationship("Vehicle", back_populates="risk_flags")


class Alert(Base):
    __tablename__ = "alerts"

    id = Column(String(32), primary_key=True, index=True)
    alert_type = Column(String(48), nullable=False, index=True)
    severity = Column(String(24), nullable=False, index=True)
    title = Column(String(180), nullable=False)
    reason = Column(Text, nullable=False)
    vehicle_id = Column(String(32), ForeignKey("vehicles.id"), nullable=True, index=True)
    check_post_id = Column(String(32), ForeignKey("check_posts.id"), nullable=True, index=True)
    dedup_key = Column(String(160), nullable=True, index=True)
    status = Column(String(24), default="ACTIVE", nullable=False, index=True)
    acknowledged_by = Column(String(120), nullable=True)
    acknowledged_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    vehicle = relationship("Vehicle", back_populates="alerts")
    check_post = relationship("CheckPost", back_populates="alerts")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    actor_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    actor_username = Column(String(64), nullable=False)
    action = Column(String(80), nullable=False, index=True)
    entity_type = Column(String(48), nullable=False)
    entity_id = Column(String(64), nullable=True)
    details = Column(Text, default="", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    actor = relationship("User", back_populates="audit_logs")


class Inspection(Base):
    __tablename__ = "inspections"

    id = Column(String(40), primary_key=True, index=True)
    vehicle_id = Column(String(32), ForeignKey("vehicles.id"), nullable=False, index=True)
    check_post_id = Column(String(32), ForeignKey("check_posts.id"), nullable=True, index=True)
    officer_name = Column(String(120), nullable=False)
    officer_username = Column(String(64), nullable=False)
    inspection_date = Column(String(32), nullable=False)
    inspection_time = Column(String(32), nullable=False)
    document_status = Column(String(48), default="VERIFIED", nullable=False)
    remarks = Column(Text, default="", nullable=False)
    risk_status = Column(String(32), default="NORMAL", nullable=False)
    workflow_status = Column(String(32), default="COMPLETED", nullable=True)
    journey_purpose = Column(Text, default="", nullable=True)
    journey_origin = Column(String(120), default="", nullable=True)
    journey_destination = Column(String(120), default="", nullable=True)
    expected_duration = Column(String(80), default="", nullable=True)
    driver_name = Column(String(120), default="", nullable=True)
    trip_purpose_remarks = Column(Text, default="", nullable=True)
    declared_goods = Column(Text, default="", nullable=True)
    has_discrepancy = Column(Boolean, default=False, nullable=True)
    missing_docs_count = Column(Integer, default=0, nullable=True)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    physical_condition = Column(String(120), default="", nullable=True)
    goods_carried = Column(String(80), default="", nullable=True)
    goods_description = Column(Text, default="", nullable=True)
    approx_quantity = Column(String(120), default="", nullable=True)
    estimated_goods_value = Column(Float, default=0.0, nullable=True)
    invoice_availability = Column(String(48), default="", nullable=True)
    supporting_doc_availability = Column(String(48), default="", nullable=True)
    officer_observations = Column(Text, default="", nullable=True)
    recommended_action = Column(String(80), default="", nullable=True)
    photos_json = Column(Text, default="[]", nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    vehicle = relationship("Vehicle", back_populates="inspections")
    check_post = relationship("CheckPost", back_populates="inspections")
    history_entries = relationship("InspectionHistory", back_populates="inspection", cascade="all, delete-orphan")


class VehicleHistory(Base):
    __tablename__ = "vehicle_history"

    id = Column(Integer, primary_key=True, index=True)
    vehicle_id = Column(String(32), ForeignKey("vehicles.id"), nullable=False, index=True)
    inspection_id = Column(String(40), nullable=True, index=True)
    check_post_id = Column(String(32), nullable=True, index=True)
    evidence_id = Column(String(32), nullable=True)
    event_type = Column(String(48), nullable=False, index=True)
    title = Column(String(180), nullable=False)
    description = Column(Text, default="", nullable=False)
    officer_name = Column(String(120), default="System", nullable=False)
    risk_status = Column(String(32), default="NORMAL", nullable=False)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    vehicle = relationship("Vehicle", back_populates="history_entries")


class InspectionHistory(Base):
    __tablename__ = "inspection_history"

    id = Column(Integer, primary_key=True, index=True)
    inspection_id = Column(String(40), ForeignKey("inspections.id"), nullable=False, index=True)
    vehicle_id = Column(String(32), nullable=False, index=True)
    event_type = Column(String(48), nullable=False)
    title = Column(String(180), nullable=False)
    description = Column(Text, default="", nullable=False)
    actor = Column(String(120), nullable=False)
    risk_status = Column(String(32), default="NORMAL", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    inspection = relationship("Inspection", back_populates="history_entries")


class Evidence(Base):
    __tablename__ = "evidence"

    id = Column(String(32), primary_key=True, index=True)
    vehicle_id = Column(String(32), ForeignKey("vehicles.id"), nullable=True, index=True)
    inspection_id = Column(String(40), ForeignKey("inspections.id"), nullable=True, index=True)
    check_post_id = Column(String(32), ForeignKey("check_posts.id"), nullable=True, index=True)
    check_post_name = Column(String(160), default="", nullable=True)
    category = Column(String(80), nullable=False)
    description = Column(Text, default="", nullable=False)
    file_name = Column(String(200), nullable=False)
    stored_name = Column(String(200), nullable=False, unique=True)
    mime_type = Column(String(120), nullable=False)
    media_type = Column(String(24), nullable=False)
    file_size_bytes = Column(Integer, nullable=False)
    storage_url = Column(String(256), nullable=False)
    uploaded_by = Column(String(120), nullable=False)
    uploaded_by_username = Column(String(64), nullable=False)
    device_lat = Column(Float, nullable=True)
    device_lon = Column(Float, nullable=True)
    gps_accuracy = Column(Float, nullable=True)
    capture_timestamp = Column(String(64), default="", nullable=True)
    departure_checkpoint = Column(String(160), default="", nullable=True)
    location_source = Column(String(40), default="UNAVAILABLE", nullable=False)
    is_deleted = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    access_logs = relationship("EvidenceAccessLog", back_populates="evidence", cascade="all, delete-orphan")


class EvidenceAccessLog(Base):
    __tablename__ = "evidence_access_logs"

    id = Column(Integer, primary_key=True, index=True)
    evidence_id = Column(String(32), ForeignKey("evidence.id"), nullable=False, index=True)
    actor_username = Column(String(64), nullable=False)
    action = Column(String(40), nullable=False)
    details = Column(Text, default="", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    evidence = relationship("Evidence", back_populates="access_logs")


class SuspiciousFlag(Base):
    __tablename__ = "suspicious_flags"

    id = Column(Integer, primary_key=True, index=True)
    vehicle_id = Column(String(32), ForeignKey("vehicles.id"), nullable=False, index=True)
    inspection_id = Column(String(40), nullable=True, index=True)
    check_post_id = Column(String(32), nullable=True)
    evidence_id = Column(String(32), nullable=True)
    rule_code = Column(String(64), nullable=False)
    reason = Column(Text, nullable=False)
    officer_name = Column(String(120), nullable=False)
    officer_username = Column(String(64), nullable=False)
    review_status = Column(String(48), default="SUSPICIOUS — AWAITING VERIFICATION", nullable=False)
    remarks = Column(Text, default="", nullable=False)
    status_history_json = Column(Text, default="[]", nullable=False)
    is_active = Column(Boolean, default=True, nullable=False, index=True)
    resolved_by = Column(String(120), nullable=True)
    resolution_note = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    vehicle = relationship("Vehicle", back_populates="suspicious_flags")


# ===================== FINAL ENHANCEMENT TABLES =====================


class ScannedDocument(Base):
    __tablename__ = "scanned_documents"

    id = Column(String(32), primary_key=True, index=True)  # DOC-0001
    inspection_id = Column(String(40), nullable=True, index=True)
    vehicle_id = Column(String(32), nullable=True, index=True)
    doc_type = Column(String(32), nullable=False, index=True)  # NUMBER_PLATE, DRIVING_LICENCE, RC, INSURANCE, FITNESS, PERMIT
    status = Column(String(24), default="SCANNED", nullable=False)  # SCANNED, NOT_APPLICABLE, UNAVAILABLE
    na_reason = Column(Text, default="", nullable=False)
    file_name = Column(String(200), default="", nullable=False)
    stored_name = Column(String(200), default="", nullable=False)
    storage_url = Column(String(256), default="", nullable=False)
    mime_type = Column(String(120), default="", nullable=False)
    ocr_engine = Column(String(80), default="rapidocr_onnxruntime_local", nullable=False)
    confidence = Column(Float, default=0.0, nullable=False)
    raw_text = Column(Text, default="", nullable=False)
    plate_box_json = Column(Text, default="null", nullable=False)
    verification_status = Column(String(48), default="DOCUMENT_VERIFICATION_PENDING", nullable=False)
    file_hash = Column(String(64), nullable=True, index=True)
    processing_status = Column(String(24), default="COMPLETED", nullable=True, index=True)  # PENDING, PROCESSING, COMPLETED, FAILED
    ocr_ms = Column(Float, default=0.0, nullable=True)
    upload_ms = Column(Float, default=0.0, nullable=True)
    cache_hit = Column(Boolean, default=False, nullable=True)
    error_message = Column(Text, default="", nullable=True)
    uploaded_by = Column(String(120), nullable=False)
    uploaded_by_username = Column(String(64), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class DocumentExtraction(Base):
    __tablename__ = "document_extractions"

    id = Column(Integer, primary_key=True, index=True)
    document_id = Column(String(32), ForeignKey("scanned_documents.id"), nullable=False, index=True)
    inspection_id = Column(String(40), nullable=True, index=True)
    doc_type = Column(String(32), nullable=False)
    extracted_fields_json = Column(Text, default="{}", nullable=False)  # Original OCR output
    corrected_fields_json = Column(Text, default="{}", nullable=False)  # Officer verified edits
    is_officer_corrected = Column(Boolean, default=False, nullable=False)
    corrected_by = Column(String(120), nullable=True)
    corrected_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class DocumentVerification(Base):
    __tablename__ = "document_verifications"

    id = Column(Integer, primary_key=True, index=True)
    inspection_id = Column(String(40), nullable=True, index=True)
    vehicle_id = Column(String(32), nullable=True, index=True)
    overall_status = Column(String(24), default="PENDING", nullable=False)  # MATCH, PENDING, INCONSISTENT
    session_id = Column(String(40), nullable=True, index=True)
    doc_statuses_json = Column(Text, default="{}", nullable=True)
    override_applied = Column(Boolean, default=False, nullable=True)
    override_reason = Column(Text, default="", nullable=True)
    override_by = Column(String(120), default="", nullable=True)
    override_at = Column(DateTime(timezone=True), nullable=True)
    can_proceed_registration = Column(Boolean, default=False, nullable=True)
    issues_json = Column(Text, default="[]", nullable=False)
    missing_docs_json = Column(Text, default="[]", nullable=False)
    matched_checks_json = Column(Text, default="[]", nullable=False)
    verified_by = Column(String(120), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class JourneyDetail(Base):
    __tablename__ = "journey_details"

    id = Column(Integer, primary_key=True, index=True)
    inspection_id = Column(String(40), nullable=True, index=True)
    vehicle_id = Column(String(32), nullable=True, index=True)
    journey_purpose = Column(Text, nullable=False)
    starting_location = Column(String(160), default="", nullable=False)
    destination = Column(String(160), default="", nullable=False)
    declared_goods = Column(Text, default="", nullable=False)
    supporting_explanation = Column(Text, default="", nullable=False)
    additional_remarks = Column(Text, default="", nullable=False)
    submitted_by = Column(String(120), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class CashInspection(Base):
    __tablename__ = "cash_inspections"

    id = Column(Integer, primary_key=True, index=True)
    inspection_id = Column(String(40), nullable=True, index=True)
    vehicle_id = Column(String(32), nullable=True, index=True)
    cash_amount = Column(Float, default=0.0, nullable=False)
    currency = Column(String(12), default="INR", nullable=False)
    declared_purpose = Column(Text, default="", nullable=False)
    doc_status = Column(String(48), default="VERIFIED", nullable=False)
    remarks = Column(Text, default="", nullable=False)
    result = Column(String(48), default="CLEAR", nullable=False)  # CLEAR, SUSPICIOUS — AWAITING SUPERVISORY VERIFICATION
    recorded_by = Column(String(120), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class GoodsInspection(Base):
    __tablename__ = "goods_inspections"

    id = Column(Integer, primary_key=True, index=True)
    inspection_id = Column(String(40), nullable=True, index=True)
    vehicle_id = Column(String(32), nullable=True, index=True)
    goods_category = Column(String(80), nullable=False)
    goods_description = Column(Text, default="", nullable=False)
    quantity = Column(String(80), default="", nullable=False)
    declared_value = Column(Float, default=0.0, nullable=False)
    invoice_ref = Column(String(120), default="", nullable=False)
    remarks = Column(Text, default="", nullable=False)
    result = Column(String(48), default="CLEAR", nullable=False)
    recorded_by = Column(String(120), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class AudioRecording(Base):
    __tablename__ = "audio_recordings"

    id = Column(String(32), primary_key=True, index=True)  # AUD-0001
    inspection_id = Column(String(40), nullable=True, index=True)
    vehicle_id = Column(String(32), nullable=True, index=True)
    check_post_id = Column(String(32), nullable=True)
    file_name = Column(String(200), nullable=False)
    stored_name = Column(String(200), nullable=False, unique=True)
    storage_url = Column(String(256), nullable=False)
    mime_type = Column(String(120), default="audio/webm", nullable=False)
    duration_sec = Column(Float, default=0.0, nullable=False)
    language = Column(String(24), default="en-IN", nullable=False)
    recorded_by = Column(String(120), nullable=False)
    recorded_by_username = Column(String(64), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class AudioTranscript(Base):
    __tablename__ = "audio_transcripts"

    id = Column(Integer, primary_key=True, index=True)
    recording_id = Column(String(32), ForeignKey("audio_recordings.id"), nullable=False, index=True)
    inspection_id = Column(String(40), nullable=True, index=True)
    original_transcript = Column(Text, default="", nullable=False)
    corrected_transcript = Column(Text, default="", nullable=False)
    is_corrected = Column(Boolean, default=False, nullable=False)
    edited_by = Column(String(120), nullable=True)
    edited_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Incident(Base):
    __tablename__ = "incidents"

    id = Column(String(32), primary_key=True, index=True)  # INC-2026-0001
    vehicle_id = Column(String(32), nullable=True, index=True)
    inspection_id = Column(String(40), nullable=True, index=True)
    check_post_id = Column(String(32), nullable=True, index=True)
    violation_category = Column(String(100), nullable=False)
    description = Column(Text, nullable=False)
    flagging_reason = Column(Text, default="", nullable=False)
    trip_purpose = Column(Text, default="", nullable=True)
    evidence_refs_json = Column(Text, default="[]", nullable=False)
    officer_name = Column(String(120), nullable=False)
    officer_username = Column(String(64), nullable=False)
    assigned_to = Column(String(120), default="", nullable=False)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    status = Column(String(32), default="Submitted", nullable=False, index=True)  # Submitted, Acknowledged, Under Investigation, Action Recorded, Closed
    supervisory_remarks = Column(Text, default="", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class IncidentAction(Base):
    __tablename__ = "incident_actions"

    id = Column(Integer, primary_key=True, index=True)
    incident_id = Column(String(32), ForeignKey("incidents.id"), nullable=False, index=True)
    actor = Column(String(120), nullable=False)
    actor_username = Column(String(64), nullable=False)
    action_type = Column(String(48), nullable=False)
    from_status = Column(String(32), default="", nullable=False)
    to_status = Column(String(32), default="", nullable=False)
    note = Column(Text, default="", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(String(32), primary_key=True, index=True)  # NTF-0001
    target_role = Column(String(24), default="all", nullable=False, index=True)  # admin, officer, all
    target_check_post_id = Column(String(32), nullable=True, index=True)
    notification_type = Column(String(48), nullable=False)
    severity = Column(String(24), default="INFO", nullable=False)
    title = Column(String(180), nullable=False)
    message = Column(Text, nullable=False)
    entity_type = Column(String(48), default="", nullable=False)
    entity_id = Column(String(64), default="", nullable=False)
    event_id = Column(String(80), nullable=True, index=True)
    priority = Column(String(24), default="NORMAL", nullable=True)
    is_read = Column(Boolean, default=False, nullable=False)
    read_at = Column(DateTime(timezone=True), nullable=True)
    created_by = Column(String(120), default="System", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class SupervisorInstruction(Base):
    __tablename__ = "supervisor_instructions"

    id = Column(String(32), primary_key=True, index=True)  # INSTR-0001
    check_post_id = Column(String(32), nullable=False, index=True)
    message = Column(Text, nullable=False)
    priority = Column(String(24), default="NORMAL", nullable=False)  # NORMAL, HIGH, URGENT
    sent_by = Column(String(120), nullable=False)
    sent_by_username = Column(String(64), nullable=False)
    acknowledged_by = Column(String(120), nullable=True)
    acknowledged_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


# ===================== TEMPORARY SEIZURE & ADMIN CONFIG TABLES =====================


class SeizureCase(Base):
    __tablename__ = "seizure_cases"

    id = Column(String(40), primary_key=True, index=True)  # SZR-2026-0001
    vehicle_id = Column(String(32), ForeignKey("vehicles.id"), nullable=True, index=True)
    registration_number = Column(String(32), nullable=False, index=True)
    driver_name = Column(String(120), default="", nullable=False)
    inspection_id = Column(String(40), nullable=True, index=True)
    check_post_id = Column(String(32), nullable=True, index=True)

    goods_category = Column(String(80), nullable=False)
    goods_description = Column(Text, nullable=False)
    approx_quantity = Column(String(120), default="", nullable=False)
    estimated_value = Column(Float, default=0.0, nullable=False)
    currency = Column(String(12), default="INR", nullable=False)
    declared_purpose = Column(Text, default="", nullable=False)

    invoice_status = Column(String(48), default="PRESENT_CONSISTENT", nullable=False)  # PRESENT_CONSISTENT, PARTIAL, MISSING, INCONSISTENT
    invoice_ref = Column(String(120), default="", nullable=False)
    description_consistent = Column(Boolean, default=True, nullable=False)
    suspicious_declaration = Column(Boolean, default=False, nullable=False)
    other_concern_notes = Column(Text, default="", nullable=False)

    photos_json = Column(Text, default="[]", nullable=False)
    supporting_docs_json = Column(Text, default="[]", nullable=False)
    inventory_json = Column(Text, default="[]", nullable=False)

    risk_level = Column(String(16), default="LOW", nullable=False, index=True)  # LOW, MEDIUM, HIGH
    risk_indicators_json = Column(Text, default="[]", nullable=False)

    requested_action = Column(String(48), default="FURTHER_INSPECTION", nullable=False)  # FURTHER_INSPECTION, SUPERVISOR_REVIEW, TEMPORARY_SEIZURE
    legal_authority = Column(String(200), default="", nullable=False)
    seizure_reason = Column(Text, default="", nullable=False)
    custody_details = Column(Text, default="", nullable=False)

    status = Column(String(48), default="INSPECTION INITIATED", nullable=False, index=True)
    # Allowed: INSPECTION INITIATED, DOCUMENTS UNDER REVIEW, SUPERVISOR REVIEW, TEMPORARILY SEIZED, RELEASED, HANDED OVER TO AUTHORITY, CASE CLOSED

    responsible_officer = Column(String(120), nullable=False)
    responsible_officer_username = Column(String(64), nullable=False)
    approved_by = Column(String(120), nullable=True)
    approved_at = Column(DateTime(timezone=True), nullable=True)
    memo_ref = Column(String(48), nullable=True)
    officer_remarks = Column(Text, default="", nullable=False)
    inspection_datetime = Column(String(40), default="", nullable=False)
    source_module = Column(String(48), default="TEMPORARY_SEIZURE", nullable=True)
    source_flag_id = Column(String(40), nullable=True, index=True)
    verification_session_id = Column(String(40), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    history_entries = relationship("SeizureHistory", back_populates="seizure", cascade="all, delete-orphan")


class SeizureHistory(Base):
    __tablename__ = "seizure_history"

    id = Column(Integer, primary_key=True, index=True)
    seizure_id = Column(String(40), ForeignKey("seizure_cases.id"), nullable=False, index=True)
    actor = Column(String(120), nullable=False)
    actor_username = Column(String(64), nullable=False)
    action_type = Column(String(48), nullable=False)
    from_status = Column(String(48), default="", nullable=False)
    to_status = Column(String(48), default="", nullable=False)
    reason = Column(Text, default="", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    seizure = relationship("SeizureCase", back_populates="history_entries")


class SystemConfig(Base):
    __tablename__ = "system_configs"

    key = Column(String(80), primary_key=True, index=True)
    value_json = Column(Text, nullable=False)
    description = Column(Text, default="", nullable=False)
    updated_by = Column(String(120), default="system", nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class OcrCache(Base):
    __tablename__ = "ocr_cache"

    file_hash = Column(String(64), primary_key=True, index=True)
    doc_type = Column(String(32), default="", nullable=False)
    registration_number = Column(String(32), default="", nullable=False)
    extracted_fields_json = Column(Text, default="{}", nullable=True)
    raw_text = Column(Text, default="", nullable=False)
    confidence = Column(Float, default=0.0, nullable=False)
    plate_box_json = Column(Text, default="null", nullable=False)
    ocr_engine = Column(String(80), default="rapidocr_onnxruntime_local", nullable=False)
    hit_count = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class VehicleRegistrationDraft(Base):
    __tablename__ = "vehicle_registration_drafts"

    id = Column(String(40), primary_key=True, index=True)  # DRF-2026-0001
    verification_session_id = Column(String(40), nullable=True, index=True)
    officer_id = Column(Integer, nullable=True, index=True)
    officer_username = Column(String(64), nullable=False, index=True)
    officer_name = Column(String(120), default="", nullable=False)
    status = Column(String(24), default="PENDING", nullable=False, index=True)  # PENDING, REGISTERED, CLEARED
    rc_registration_number = Column(String(32), default="", nullable=False)
    rc_owner_name = Column(String(120), default="", nullable=True)
    vehicle_category = Column(String(32), default="", nullable=True)
    vehicle_make = Column(String(80), default="", nullable=True)
    vehicle_model = Column(String(80), default="", nullable=True)
    vehicle_colour = Column(String(40), default="", nullable=True)
    driver_name = Column(String(120), default="", nullable=True)
    driving_licence_number = Column(String(64), default="", nullable=True)
    driver_dob = Column(String(32), default="", nullable=True)
    driver_address = Column(Text, default="", nullable=True)
    driver_contact_number = Column(String(40), default="", nullable=True)
    insurance_details_json = Column(Text, default="{}", nullable=True)
    fitness_details_json = Column(Text, default="{}", nullable=True)
    permit_details_json = Column(Text, default="{}", nullable=True)
    document_ids_json = Column(Text, default="[]", nullable=False)
    doc_statuses_json = Column(Text, default="{}", nullable=False)
    reg_numbers_json = Column(Text, default="{}", nullable=False)
    extracted_fields_json = Column(Text, default="{}", nullable=False)
    overall_status = Column(String(24), default="PENDING", nullable=False)
    can_proceed_registration = Column(Boolean, default=False, nullable=False)
    override_reason = Column(Text, default="", nullable=False)
    registered_vehicle_id = Column(String(32), nullable=True)
    registered_inspection_id = Column(String(40), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    registered_at = Column(DateTime(timezone=True), nullable=True)


class OfficerRemark(Base):
    __tablename__ = "officer_remarks"

    id = Column(Integer, primary_key=True, index=True)
    vehicle_id = Column(String(32), nullable=True, index=True)
    registration_number = Column(String(32), default="", nullable=False, index=True)
    verification_session_id = Column(String(40), nullable=True, index=True)
    inspection_id = Column(String(40), nullable=True, index=True)
    seizure_case_id = Column(String(40), nullable=True, index=True)
    source_module = Column(String(48), nullable=False)  # DOCUMENT_VERIFICATION, VEHICLE_REGISTRATION, VEHICLE_INSPECTION, TEMPORARY_SEIZURE
    remark_text = Column(Text, nullable=False)
    officer_name = Column(String(120), nullable=False)
    officer_username = Column(String(64), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class WorkflowFlag(Base):
    __tablename__ = "workflow_flags"

    id = Column(String(40), primary_key=True, index=True)  # FLG-2026-0001
    vehicle_id = Column(String(32), nullable=True, index=True)
    registration_number = Column(String(32), default="", nullable=False, index=True)
    verification_session_id = Column(String(40), nullable=True, index=True)
    inspection_id = Column(String(40), nullable=True, index=True)
    seizure_case_id = Column(String(40), nullable=True, index=True)
    document_id = Column(String(32), nullable=True)
    evidence_id = Column(String(32), nullable=True)
    source_module = Column(String(48), nullable=False)
    flag_category = Column(String(48), nullable=False)  # MISSING_DOCUMENT, EXPIRED_DOCUMENT, GOODS_HIGH_VALUE, GOODS_EXCESS_QTY, INVOICE_MISSING, GOODS_DISCREPANCY, SUSPICIOUS_TRANSPORT, MANUAL_FLAG
    reason = Column(Text, nullable=False)
    officer_remarks = Column(Text, default="", nullable=False)
    review_status = Column(String(48), default="FLAGGED FOR REVIEW", nullable=False, index=True)
    created_by = Column(String(120), nullable=False)
    created_by_username = Column(String(64), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class CheckPostOfficerAssignment(Base):
    __tablename__ = "check_post_officer_assignments"

    check_post_id = Column(String(32), primary_key=True, index=True)
    display_name = Column(String(120), nullable=False)
    corridor_label = Column(String(120), default="", nullable=False)
    assigned_officer_name = Column(String(120), nullable=False)
    updated_by = Column(String(120), default="System Demo Seed", nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class PushSubscription(Base):
    __tablename__ = "push_subscriptions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, nullable=False, index=True)
    username = Column(String(64), nullable=False, index=True)
    role = Column(String(24), nullable=False, index=True)  # admin, officer
    check_post_id = Column(String(32), default="", nullable=True, index=True)
    endpoint = Column(Text, nullable=False, unique=True)
    p256dh = Column(Text, default="", nullable=False)
    auth = Column(Text, default="", nullable=False)
    user_agent = Column(String(200), default="", nullable=False)
    device_name = Column(String(160), default="", nullable=True)
    is_active = Column(Boolean, default=True, nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, nullable=True)
    last_used_at = Column(DateTime(timezone=True), nullable=True)
    last_successful_delivery = Column(DateTime(timezone=True), nullable=True)


class PushDeliveryLog(Base):
    __tablename__ = "push_delivery_logs"

    id = Column(Integer, primary_key=True, index=True)
    event_id = Column(String(80), nullable=False, index=True)
    notification_id = Column(String(32), nullable=True)
    recipient_username = Column(String(64), default="", nullable=False)
    recipient_name = Column(String(120), default="", nullable=False)
    recipient_role = Column(String(24), default="", nullable=False)
    check_post_id = Column(String(32), default="", nullable=True)
    endpoint = Column(Text, default="", nullable=False)
    title = Column(String(180), default="", nullable=False)
    status = Column(String(32), default="PENDING", nullable=False)  # SENT, FAILED, EXPIRED, NO_SUBSCRIPTION
    error_detail = Column(Text, default="", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
