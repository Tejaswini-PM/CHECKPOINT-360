export type NavPage =
  | 'dashboard'
  | 'officer_dashboard'
  | 'tracking'
  | 'vehicles'
  | 'suspicious'
  | 'checkposts'
  | 'history'
  | 'alerts'
  | 'reports'
  | 'settings'
  | 'evidence_mgmt'
  | 'fo_add_vehicle'
  | 'fo_inspection'
  | 'fo_add_checkpost'
  | 'fo_ocr_scanner'
  | 'fo_evidence_upload'
  | 'fo_new_vehicles'
  | 'fo_new_checkposts'
  // Final Enhancement Portal Pages
  | 'scan_plate'
  | 'scan_dl'
  | 'scan_rc'
  | 'scan_insurance'
  | 'scan_fitness'
  | 'scan_permit'
  | 'doc_verification'
  | 'journey_info'
  | 'cash_goods'
  | 'audio_studio'
  | 'unified_scanner'
  | 'seizures'
  | 'admin_config'
  | 'incidents'
  | 'notifications'
  | 'officer_activity'
  | 'discrepancies'
  | 'officer_deployment'
  | 'user_mgmt'
  | 'senior_analytics'
  | 'senior_reports'
  | 'audit_logs';

export type VehicleCategory = 'Car' | 'Bike' | 'Truck' | 'Bus' | 'Other';
export type RiskStatus = 'NORMAL' | 'UNDER_REVIEW' | 'SUSPICIOUS' | 'ACTION_RECORDED';
export type AlertSeverity = 'CRITICAL' | 'WARNING' | 'INFO' | 'RESOLVED';

export interface User {
  id: number;
  username: string;
  full_name: string;
  badge_id: string | null;
  designation: string;
  station: string;
  email: string | null;
  role: 'admin' | 'officer';
  role_display: string;
}

export interface OfficerInfo {
  id: number;
  officer_code: string;
  name: string;
  designation: string;
  police_station: string;
  contact_number: string;
  is_synthetic: boolean;
}

export interface CheckPost {
  id: string;
  name: string;
  corridor_id: string | null;
  corridor_label: string | null;
  location_desc: string;
  district?: string;
  state?: string;
  address?: string;
  jurisdiction?: string;
  deployment_date?: string;
  deployment_remarks?: string;
  officer_code_manual?: string;
  registered_source?: string;
  registered_by?: string;
  latitude: number;
  longitude: number;
  police_station: string;
  contact_number: string;
  status: 'ACTIVE' | 'INCIDENT' | 'INACTIVE';
  proximity_radius_km: number;
  is_illustrative: boolean;
  officer: OfficerInfo | null;
  nearby_vehicles_count: number;
  nearby_suspicious_count: number;
  recent_alerts_count: number;
  last_activity: string | null;
  created_at: string | null;
  updated_at?: string | null;
}

export interface RouteCorridor {
  id: string;
  corridor_id: string;
  name: string;
  highway: string;
  direction_label: string;
  origin_name: string;
  destination_name: string;
  distance_km: number;
  color: string;
  geometry_source: string;
  coordinates: [number, number][];
}

export interface Vehicle {
  id: string;
  registration_number: string;
  category: VehicleCategory;
  make_model: string;
  make?: string;
  model?: string;
  color_desc: string;
  description?: string;
  owner_demo_name: string;
  driver_name?: string;
  driver_contact?: string;
  driver_license?: string;
  travel_purpose?: string;
  expected_duration?: string;
  verification_session_id?: string | null;
  verification_override_reason?: string;
  registered_source?: string;
  join_live_sim?: boolean;
  registered_by?: string;
  inspection_id_latest?: string | null;
  coord_is_demo?: boolean;
  latitude: number;
  longitude: number;
  speed_kmh: number;
  heading_deg: number;
  compass_dir: string;
  origin: string;
  destination: string;
  route_id: string;
  route_name: string | null;
  corridor_id: string | null;
  highway: string | null;
  route_color: string;
  route_progress: number;
  route_direction: number;
  nearest_check_post_id: string | null;
  nearest_check_post_name: string | null;
  distance_to_cp_km: number;
  in_cp_proximity: boolean;
  tracking_status: string;
  risk_status: RiskStatus;
  flag_reason: string | null;
  officer_remarks: string | null;
  evidence_notes: string | null;
  is_simulated: boolean;
  movement_frozen?: boolean;
  frozen_reason?: string;
  frozen_at?: string | null;
  last_updated: string | null;
  created_at?: string | null;
}

export interface InspectionRecord {
  id: string;
  vehicle_id: string;
  registration_number: string | null;
  vehicle_category: string | null;
  check_post_id: string | null;
  check_post_name: string | null;
  officer_name: string;
  officer_username: string;
  inspection_date: string;
  inspection_time: string;
  document_status: string;
  remarks: string;
  risk_status: RiskStatus;
  latitude: number | null;
  longitude: number | null;
  created_at: string | null;
}

export interface VehicleHistoryEntry {
  id: number;
  vehicle_id: string;
  inspection_id: string | null;
  check_post_id: string | null;
  evidence_id: string | null;
  event_type: string;
  title: string;
  description: string;
  officer_name: string;
  risk_status: string;
  latitude: number | null;
  longitude: number | null;
  created_at: string | null;
}

export interface InspectionHistoryEntry {
  id: number;
  inspection_id: string;
  vehicle_id: string;
  event_type: string;
  title: string;
  description: string;
  actor: string;
  risk_status: string;
  created_at: string | null;
}

export interface EvidenceRecord {
  id: string;
  vehicle_id: string | null;
  inspection_id: string | null;
  check_post_id: string | null;
  category: string;
  description: string;
  file_name: string;
  mime_type: string;
  media_type: 'image' | 'video' | 'audio' | 'document';
  file_size_bytes: number;
  storage_url: string;
  uploaded_by: string;
  uploaded_by_username: string;
  device_lat: number | null;
  device_lon: number | null;
  latitude?: number | null;
  longitude?: number | null;
  gps_accuracy?: number | null;
  capture_timestamp?: string;
  departure_checkpoint?: string;
  location_source: 'DEVICE_REPORTED' | 'OFFICER_VERIFIED' | 'UNAVAILABLE';
  created_at: string | null;
  updated_at: string | null;
  access_logs?: {
    id: number;
    actor_username: string;
    action: string;
    details: string;
    created_at: string | null;
  }[];
}

export interface SuspiciousFlagRecord {
  id: number;
  vehicle_id: string;
  inspection_id: string | null;
  check_post_id: string | null;
  evidence_id: string | null;
  rule_code: string;
  reason: string;
  officer_name: string;
  officer_username: string;
  review_status: string;
  remarks: string;
  status_history: { status: string; actor: string; note: string; at: string }[];
  is_active: boolean;
  resolved_by: string | null;
  resolution_note: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface RiskFlag {
  id: number;
  vehicle_id: string;
  check_post_id: string | null;
  rule_code: string;
  status: string;
  reason: string;
  officer_remarks: string;
  evidence_path: string | null;
  evidence_label: string | null;
  inspection_id?: string | null;
  evidence_id?: string | null;
  review_status?: string;
  flagged_by: string;
  cleared_by: string | null;
  clearance_reason: string | null;
  is_active: boolean;
  created_at: string | null;
  resolved_at: string | null;
}

export interface AlertItem {
  id: string;
  alert_type: string;
  severity: AlertSeverity;
  title: string;
  reason: string;
  vehicle_id: string | null;
  check_post_id: string | null;
  status: 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED';
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  created_at: string | null;
}

export interface TrackingEvent {
  id: number;
  vehicle_id: string | null;
  check_post_id: string | null;
  event_type: string;
  title: string;
  description: string;
  latitude: number | null;
  longitude: number | null;
  speed_kmh: number | null;
  severity: AlertSeverity;
  created_at: string | null;
}

export interface GpsPosition {
  id: number;
  vehicle_id: string;
  latitude: number;
  longitude: number;
  speed_kmh: number;
  heading_deg: number;
  risk_status: RiskStatus;
  check_post_id: string | null;
  recorded_at: string | null;
  registration_number?: string;
  category?: VehicleCategory;
  route_id?: string;
  origin?: string;
  destination?: string;
}

export interface AuditLog {
  id: number;
  actor_username: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: string;
  created_at: string | null;
}

export interface SimulationStatus {
  running: boolean;
  interval_seconds: number;
  speed_multiplier: number;
  tick_count: number;
  last_tick_at: string | null;
  connected_clients?: number;
}

export interface DashboardData {
  stats: {
    total_vehicles: number;
    currently_moving: number;
    normal_vehicles: number;
    suspicious_vehicles: number;
    under_review_vehicles: number;
    total_check_posts: number;
    active_check_posts: number;
    incident_check_posts: number;
    vehicles_near_check_posts: number;
    total_alerts: number;
    active_alerts: number;
  };
  field_ops?: {
    new_vehicles_today: number;
    new_vehicles_total: number;
    new_check_posts_added: number;
    new_inspections_created: number;
    new_evidence_uploaded: number;
    suspicious_identified: number;
    awaiting_review: number;
    recent_vehicles: Vehicle[];
    recent_check_posts: CheckPost[];
  };
  seizure_summary?: {
    total_goods_inspections: number;
    temp_seized: number;
    supervisor_review: number;
    released_closed: number;
    pending_doc_verifications: number;
    open_incidents: number;
  };
  charts: {
    category_distribution: { name: string; count: number }[];
    risk_distribution: { name: string; value: number; color: string }[];
    check_post_counts: {
      id: string;
      name: string;
      full_name: string;
      assigned: number;
      nearby: number;
      suspicious: number;
    }[];
    movement_over_time: { time: string; avg_speed: number; samples: number }[];
    alerts_by_category: { category: string; count: number }[];
    proximity_activity: { check_post: string; events: number }[];
  };
  simulation: SimulationStatus;
  recent_alerts: AlertItem[];
  recent_events: TrackingEvent[];
  recent_audit_logs: AuditLog[];
  check_posts: CheckPost[];
  generated_at: string;
}

export interface VehicleDetailResponse {
  vehicle: Vehicle;
  route: RouteCorridor | null;
  flags: RiskFlag[];
  suspicious_flags?: SuspiciousFlagRecord[];
  inspections?: InspectionRecord[];
  evidence?: EvidenceRecord[];
  vehicle_history?: VehicleHistoryEntry[];
  events: TrackingEvent[];
  alerts: AlertItem[];
}

export interface OcrScanResult {
  success: boolean;
  engine: string;
  extracted_text: string;
  raw_texts: { text: string; confidence: number }[];
  confidence: number;
  format_valid: boolean;
  plate_box: { x: number; y: number; w: number; h: number } | null;
  message: string;
  exists_in_registry: boolean;
  registry_match: Vehicle | null;
}
