from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=64)
    password: str = Field(..., min_length=1, max_length=128)
    remember_me: bool = False


class UserOut(BaseModel):
    id: int
    username: str
    full_name: str
    badge_id: Optional[str] = None
    designation: str
    station: str
    email: Optional[str] = None
    role: str
    role_display: str


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class CreateVehicleRequest(BaseModel):
    registration_number: str = Field(..., min_length=4, max_length=32)
    category: str = Field(..., pattern="^(Car|Bike|Truck|Bus|Other)$")
    make: str = Field(default="", max_length=80)
    model: str = Field(default="", max_length=80)
    color_desc: str = Field(default="", max_length=40)
    description: str = Field(default="", max_length=500)

    driver_name: str = Field(default="", max_length=120)
    driver_contact: str = Field(default="", max_length=40)
    driver_license: str = Field(default="", max_length=64)
    owner_name: str = Field(default="", max_length=120)

    origin: str = Field(..., min_length=2, max_length=120)
    destination: str = Field(..., min_length=2, max_length=120)
    travel_purpose: str = Field(..., min_length=2, max_length=200)
    expected_duration: str = Field(default="", max_length=80)
    verification_session_id: Optional[str] = None
    verification_override_reason: Optional[str] = ""
    draft_id: Optional[str] = None
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    nearest_check_post_id: Optional[str] = None
    coord_is_demo: bool = False
    join_live_sim: bool = False

    check_post_id: Optional[str] = None
    inspecting_officer: Optional[str] = None
    inspection_date: Optional[str] = None
    inspection_time: Optional[str] = None
    inspection_remarks: str = Field(default="", max_length=600)
    document_status: str = Field(default="VERIFIED", pattern="^(VERIFIED|PENDING|DISCREPANCY|MISSING)$")

    risk_status: str = Field(default="NORMAL", pattern="^(NORMAL|UNDER_REVIEW|SUSPICIOUS)$")
    flag_reason: Optional[str] = None
    flag_rule_code: Optional[str] = "MANUAL_OFFICER_FLAG"


class UpdateVehicleRequest(BaseModel):
    category: Optional[str] = Field(default=None, pattern="^(Car|Bike|Truck|Bus|Other)$")
    make: Optional[str] = None
    model: Optional[str] = None
    color_desc: Optional[str] = None
    description: Optional[str] = None
    driver_name: Optional[str] = None
    driver_contact: Optional[str] = None
    driver_license: Optional[str] = None
    origin: Optional[str] = None
    destination: Optional[str] = None
    travel_purpose: Optional[str] = None
    latitude: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    join_live_sim: Optional[bool] = None
    officer_remarks: Optional[str] = None


class CreateInspectionRequest(BaseModel):
    vehicle_id: str = Field(..., min_length=3, max_length=32)
    check_post_id: Optional[str] = None
    officer_name: Optional[str] = None
    inspection_date: Optional[str] = None
    inspection_time: Optional[str] = None
    document_status: str = Field(default="VERIFIED", pattern="^(VERIFIED|PENDING|DISCREPANCY|MISSING)$")
    remarks: str = Field(default="", max_length=800)
    trip_purpose: str = Field(..., min_length=2, max_length=300)
    journey_origin: Optional[str] = ""
    journey_destination: Optional[str] = ""
    expected_duration: Optional[str] = ""
    driver_name: Optional[str] = ""
    risk_status: str = Field(default="NORMAL", pattern="^(NORMAL|UNDER_REVIEW|SUSPICIOUS|ACTION_RECORDED)$")
    flag_reason: Optional[str] = None
    flag_rule_code: Optional[str] = "OFFICER_REPORTED_SUSPICIOUS"
    evidence_id: Optional[str] = None
    latitude: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    # Extended unified inspection fields
    physical_condition: Optional[str] = ""
    goods_carried: Optional[str] = ""
    goods_description: Optional[str] = ""
    approx_quantity: Optional[str] = ""
    estimated_goods_value: float = Field(default=0.0, ge=0.0)
    invoice_availability: Optional[str] = ""
    supporting_doc_availability: Optional[str] = ""
    officer_observations: Optional[str] = ""
    recommended_action: Optional[str] = ""


class FlagVehicleRequest(BaseModel):
    status: str = Field(default="SUSPICIOUS", pattern="^(SUSPICIOUS|UNDER_REVIEW)$")
    rule_code: str = Field(default="MANUAL_OFFICER_FLAG", max_length=64)
    reason: str = Field(..., min_length=3, max_length=600)
    officer_remarks: Optional[str] = ""
    evidence_label: Optional[str] = None
    inspection_id: Optional[str] = None
    evidence_id: Optional[str] = None
    notify_senior: bool = True


class UpdateRiskStatusRequest(BaseModel):
    risk_status: str = Field(..., pattern="^(NORMAL|CLEARED|UNDER_REVIEW|SUSPICIOUS|ACTION_RECORDED)$")
    reason: str = Field(..., min_length=3, max_length=600)
    officer_remarks: Optional[str] = ""
    resume_sim: bool = False


class CreateCheckPostRequest(BaseModel):
    id: Optional[str] = Field(default=None, max_length=32)
    name: str = Field(..., min_length=3, max_length=160)
    location_desc: Optional[str] = Field(default="", max_length=200)
    district: str = Field(default="Shivamogga", max_length=80)
    state: str = Field(default="Karnataka", max_length=80)
    address: str = Field(default="", max_length=400)
    jurisdiction: str = Field(default="", max_length=160)
    latitude: float = Field(..., ge=11.0, le=19.0)
    longitude: float = Field(..., ge=73.0, le=79.0)
    officer_name: str = Field(..., min_length=2, max_length=120)
    officer_designation: str = Field(default="Sub-Inspector (SI)", max_length=80)
    officer_code_manual: str = Field(default="", max_length=64)
    police_station: str = Field(..., min_length=2, max_length=160)
    contact_number: str = Field(..., min_length=5, max_length=40)
    status: str = Field(default="ACTIVE", pattern="^(ACTIVE|INCIDENT|INACTIVE)$")
    proximity_radius_km: float = Field(default=2.5, ge=0.5, le=15.0)
    corridor_label: Optional[str] = None
    deployment_date: Optional[str] = None
    deployment_remarks: Optional[str] = ""


class UpdateCheckPostRequest(BaseModel):
    name: Optional[str] = None
    location_desc: Optional[str] = None
    district: Optional[str] = None
    state: Optional[str] = None
    address: Optional[str] = None
    jurisdiction: Optional[str] = None
    police_station: Optional[str] = None
    contact_number: Optional[str] = None
    status: Optional[str] = Field(default=None, pattern="^(ACTIVE|INCIDENT|INACTIVE)$")
    proximity_radius_km: Optional[float] = Field(default=None, ge=0.5, le=15.0)
    officer_name: Optional[str] = None
    officer_designation: Optional[str] = None
    officer_code_manual: Optional[str] = None
    corridor_label: Optional[str] = None
    deployment_date: Optional[str] = None
    deployment_remarks: Optional[str] = None


class UpdateEvidenceRequest(BaseModel):
    description: Optional[str] = None
    category: Optional[str] = None
    location_source: Optional[str] = Field(default=None, pattern="^(DEVICE_REPORTED|OFFICER_VERIFIED|UNAVAILABLE)$")


class SpeedControlRequest(BaseModel):
    multiplier: float = Field(..., ge=0.5, le=10.0)


class AckAlertRequest(BaseModel):
    note: Optional[str] = ""
    resolve: bool = False
