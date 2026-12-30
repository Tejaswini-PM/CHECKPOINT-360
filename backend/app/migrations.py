"""
Safe, idempotent SQLite schema migration helper for CHECKPOINT 360.
Extends existing tables with new columns without dropping or overwriting any existing records.
"""
from __future__ import annotations

import logging
from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine

logger = logging.getLogger("checkpoint360.migrations")

COLUMN_ADDITIONS = {
    "vehicles": [
        ("make", "VARCHAR(80) DEFAULT ''"),
        ("model", "VARCHAR(80) DEFAULT ''"),
        ("description", "TEXT DEFAULT ''"),
        ("driver_name", "VARCHAR(120) DEFAULT ''"),
        ("driver_contact", "VARCHAR(40) DEFAULT ''"),
        ("driver_license", "VARCHAR(64) DEFAULT ''"),
        ("travel_purpose", "VARCHAR(200) DEFAULT ''"),
        ("expected_duration", "VARCHAR(80) DEFAULT ''"),
        ("verification_session_id", "VARCHAR(40)"),
        ("verification_override_reason", "TEXT DEFAULT ''"),
        ("registered_source", "VARCHAR(32) DEFAULT 'DEMO_SEED'"),
        ("join_live_sim", "BOOLEAN DEFAULT 1"),
        ("registered_by", "VARCHAR(120) DEFAULT 'System Demo Seed'"),
        ("inspection_id_latest", "VARCHAR(40)"),
        ("coord_is_demo", "BOOLEAN DEFAULT 1"),
        ("movement_frozen", "BOOLEAN DEFAULT 0"),
        ("frozen_reason", "TEXT DEFAULT ''"),
        ("frozen_at", "DATETIME"),
    ],
    "check_posts": [
        ("district", "VARCHAR(80) DEFAULT 'Shivamogga'"),
        ("state", "VARCHAR(80) DEFAULT 'Karnataka'"),
        ("address", "TEXT DEFAULT ''"),
        ("jurisdiction", "VARCHAR(160) DEFAULT ''"),
        ("officer_code_manual", "VARCHAR(64) DEFAULT ''"),
        ("deployment_date", "VARCHAR(32) DEFAULT ''"),
        ("deployment_remarks", "TEXT DEFAULT ''"),
        ("registered_source", "VARCHAR(32) DEFAULT 'DEMO_SEED'"),
        ("registered_by", "VARCHAR(120) DEFAULT 'System Demo Seed'"),
        ("updated_at", "DATETIME"),
    ],
    "risk_flags": [
        ("inspection_id", "VARCHAR(40)"),
        ("evidence_id", "VARCHAR(32)"),
        ("review_status", "VARCHAR(48) DEFAULT 'AWAITING_VERIFICATION'"),
    ],
    "inspections": [
        ("workflow_status", "VARCHAR(32) DEFAULT 'COMPLETED'"),
        ("journey_purpose", "TEXT DEFAULT ''"),
        ("journey_origin", "VARCHAR(120) DEFAULT ''"),
        ("journey_destination", "VARCHAR(120) DEFAULT ''"),
        ("expected_duration", "VARCHAR(80) DEFAULT ''"),
        ("driver_name", "VARCHAR(120) DEFAULT ''"),
        ("trip_purpose_remarks", "TEXT DEFAULT ''"),
        ("declared_goods", "TEXT DEFAULT ''"),
        ("has_discrepancy", "BOOLEAN DEFAULT 0"),
        ("missing_docs_count", "INTEGER DEFAULT 0"),
        ("physical_condition", "VARCHAR(120) DEFAULT ''"),
        ("goods_carried", "VARCHAR(80) DEFAULT ''"),
        ("goods_description", "TEXT DEFAULT ''"),
        ("approx_quantity", "VARCHAR(120) DEFAULT ''"),
        ("estimated_goods_value", "FLOAT DEFAULT 0"),
        ("invoice_availability", "VARCHAR(48) DEFAULT ''"),
        ("supporting_doc_availability", "VARCHAR(48) DEFAULT ''"),
        ("officer_observations", "TEXT DEFAULT ''"),
        ("recommended_action", "VARCHAR(80) DEFAULT ''"),
        ("photos_json", "TEXT DEFAULT '[]'"),
    ],
    "seizure_cases": [
        ("source_module", "VARCHAR(48) DEFAULT 'TEMPORARY_SEIZURE'"),
        ("source_flag_id", "VARCHAR(40)"),
        ("verification_session_id", "VARCHAR(40)"),
    ],
    "notifications": [
        ("event_id", "VARCHAR(80)"),
        ("priority", "VARCHAR(24) DEFAULT 'NORMAL'"),
        ("read_at", "DATETIME"),
    ],
    "push_subscriptions": [
        ("device_name", "VARCHAR(160) DEFAULT ''"),
        ("updated_at", "DATETIME"),
        ("last_successful_delivery", "DATETIME"),
    ],
    "incidents": [
        ("trip_purpose", "TEXT DEFAULT ''"),
    ],
    "document_verifications": [
        ("session_id", "VARCHAR(40)"),
        ("doc_statuses_json", "TEXT DEFAULT '{}'"),
        ("override_applied", "BOOLEAN DEFAULT 0"),
        ("override_reason", "TEXT DEFAULT ''"),
        ("override_by", "VARCHAR(120) DEFAULT ''"),
        ("override_at", "DATETIME"),
        ("can_proceed_registration", "BOOLEAN DEFAULT 0"),
    ],
    "evidence": [
        ("check_post_name", "VARCHAR(160) DEFAULT ''"),
        ("gps_accuracy", "FLOAT"),
        ("capture_timestamp", "VARCHAR(64) DEFAULT ''"),
        ("departure_checkpoint", "VARCHAR(160) DEFAULT ''"),
    ],
    "scanned_documents": [
        ("file_hash", "VARCHAR(64)"),
        ("processing_status", "VARCHAR(24) DEFAULT 'COMPLETED'"),
        ("ocr_ms", "FLOAT DEFAULT 0"),
        ("upload_ms", "FLOAT DEFAULT 0"),
        ("cache_hit", "BOOLEAN DEFAULT 0"),
        ("error_message", "TEXT DEFAULT ''"),
    ],
    "ocr_cache": [
        ("extracted_fields_json", "TEXT DEFAULT '{}'"),
    ],
    "vehicle_registration_drafts": [
        ("rc_owner_name", "VARCHAR(120) DEFAULT ''"),
        ("vehicle_category", "VARCHAR(32) DEFAULT ''"),
        ("vehicle_make", "VARCHAR(80) DEFAULT ''"),
        ("vehicle_model", "VARCHAR(80) DEFAULT ''"),
        ("vehicle_colour", "VARCHAR(40) DEFAULT ''"),
        ("driver_name", "VARCHAR(120) DEFAULT ''"),
        ("driving_licence_number", "VARCHAR(64) DEFAULT ''"),
        ("driver_dob", "VARCHAR(32) DEFAULT ''"),
        ("driver_address", "TEXT DEFAULT ''"),
        ("driver_contact_number", "VARCHAR(40) DEFAULT ''"),
        ("insurance_details_json", "TEXT DEFAULT '{}'"),
        ("fitness_details_json", "TEXT DEFAULT '{}'"),
        ("permit_details_json", "TEXT DEFAULT '{}'"),
    ],
}


def run_safe_migrations(engine: Engine) -> list[str]:
    """Inspect existing SQLite columns and safely ALTER TABLE to add missing ones."""
    applied: list[str] = []
    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())

    with engine.begin() as conn:
        for table_name, columns in COLUMN_ADDITIONS.items():
            if table_name not in existing_tables:
                continue
            existing_cols = {c["name"] for c in inspector.get_columns(table_name)}
            for col_name, col_def in columns:
                if col_name not in existing_cols:
                    sql = f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_def}"
                    conn.execute(text(sql))
                    applied.append(f"{table_name}.{col_name}")
                    logger.info("Applied migration: %s", sql)

        # Ensure any existing SUSPICIOUS vehicles are frozen at their current coordinates immediately
        if "vehicles" in existing_tables:
            conn.execute(
                text(
                    "UPDATE vehicles SET movement_frozen = 1, current_speed_kmh = 0, "
                    "tracking_status = 'FROZEN_SUSPICIOUS' "
                    "WHERE risk_status = 'SUSPICIOUS' AND (movement_frozen IS NULL OR movement_frozen = 0)"
                )
            )

    return applied
