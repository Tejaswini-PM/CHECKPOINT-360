import type {
  AlertItem,
  CheckPost,
  DashboardData,
  EvidenceRecord,
  GpsPosition,
  InspectionHistoryEntry,
  InspectionRecord,
  OcrScanResult,
  RouteCorridor,
  SimulationStatus,
  TrackingEvent,
  User,
  Vehicle,
  VehicleDetailResponse,
  VehicleHistoryEntry,
} from '../types';

const TOKEN_KEY = 'cp360_token';

/**
 * Backend API origin configured via VITE_API_BASE_URL (e.g. https://checkpoint-360.onrender.com).
 * Defaults to '' (same-origin), so local Vite proxy and single-container Docker continue working seamlessly.
 */
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}

export function resolveMediaUrl(url: string | null | undefined): string {
  if (!url) return '';
  if (/^(https?:|blob:|data:)/i.test(url)) return url;
  const normalized = url.startsWith('/') ? url : `/${url}`;
  return `${API_BASE_URL}${normalized}`;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string, rememberMe: boolean): void {
  clearStoredToken();
  if (rememberMe) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    sessionStorage.setItem(TOKEN_KEY, token);
  }
}

export function clearStoredToken(): void {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(apiUrl(path), { ...options, headers });
  if (res.status === 401 && path !== '/api/auth/login') {
    clearStoredToken();
    window.dispatchEvent(new CustomEvent('cp360:unauthorized'));
  }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      if (err?.detail) msg = typeof err.detail === 'string' ? err.detail : JSON.stringify(err.detail);
    } catch {
      if (res.status >= 500) {
        const target = API_BASE_URL || window.location.origin;
        msg = `Server error (${res.status}). Unable to reach the backend API at ${target}.`;
      }
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  login(username: string, password: string, rememberMe: boolean) {
    return apiRequest<{ access_token: string; token_type: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password, remember_me: rememberMe }),
    });
  },
  me() {
    return apiRequest<User>('/api/auth/me');
  },
  dashboard() {
    return apiRequest<DashboardData>('/api/dashboard');
  },
  liveTracking() {
    return apiRequest<{
      simulation: SimulationStatus;
      vehicles: Vehicle[];
      routes: RouteCorridor[];
      check_posts: CheckPost[];
      hub: { name: string; lat: number; lon: number };
    }>('/api/tracking/live');
  },
  listVehicles(params?: { category?: string; risk_status?: string; source?: string; search?: string }) {
    const sp = new URLSearchParams();
    if (params?.category) sp.set('category', params.category);
    if (params?.risk_status) sp.set('risk_status', params.risk_status);
    if (params?.source) sp.set('source', params.source);
    if (params?.search) sp.set('search', params.search);
    const qs = sp.toString();
    return apiRequest<{ vehicles: Vehicle[]; count: number }>(`/api/vehicles${qs ? `?${qs}` : ''}`);
  },
  createVehicle(payload: {
    registration_number: string;
    category: 'Car' | 'Bike' | 'Truck' | 'Bus' | 'Other';
    make?: string;
    model?: string;
    color_desc?: string;
    description?: string;
    driver_name?: string;
    driver_contact?: string;
    driver_license?: string;
    owner_name?: string;
    origin: string;
    destination: string;
    travel_purpose: string;
    expected_duration?: string;
    verification_session_id?: string;
    verification_override_reason?: string;
    draft_id?: string;
    latitude: number;
    longitude: number;
    nearest_check_post_id?: string;
    coord_is_demo?: boolean;
    join_live_sim?: boolean;
    check_post_id?: string;
    inspecting_officer?: string;
    inspection_date?: string;
    inspection_time?: string;
    inspection_remarks?: string;
    document_status?: 'VERIFIED' | 'PENDING' | 'DISCREPANCY' | 'MISSING';
    risk_status?: 'NORMAL' | 'UNDER_REVIEW' | 'SUSPICIOUS';
    flag_reason?: string;
    flag_rule_code?: string;
  }) {
    return apiRequest<{ vehicle: Vehicle; inspection: InspectionRecord }>('/api/vehicles', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateVehicle(id: string, payload: Record<string, unknown>) {
    return apiRequest<{ vehicle: Vehicle }>(`/api/vehicles/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  getVehicle(id: string) {
    return apiRequest<VehicleDetailResponse>(`/api/vehicles/${id}`);
  },
  getVehicleHistory(id: string, limit = 150) {
    return apiRequest<{
      vehicle: Vehicle;
      positions: GpsPosition[];
      events: TrackingEvent[];
      vehicle_history: VehicleHistoryEntry[];
      inspections: InspectionRecord[];
      evidence: EvidenceRecord[];
    }>(`/api/vehicles/${id}/history?limit=${limit}`);
  },
  flagVehicle(
    id: string,
    payload: {
      status: 'SUSPICIOUS' | 'UNDER_REVIEW';
      rule_code: string;
      reason: string;
      officer_remarks?: string;
      evidence_label?: string;
      inspection_id?: string;
      evidence_id?: string;
      notify_senior?: boolean;
    }
  ) {
    return apiRequest<{ vehicle: Vehicle; alert: AlertItem }>(`/api/vehicles/${id}/flag`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateRiskStatus(
    id: string,
    payload: {
      risk_status: 'NORMAL' | 'CLEARED' | 'UNDER_REVIEW' | 'SUSPICIOUS' | 'ACTION_RECORDED';
      reason: string;
      officer_remarks?: string;
    }
  ) {
    return apiRequest<{ vehicle: Vehicle; alert: AlertItem }>(`/api/vehicles/${id}/risk-status`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  uploadEvidence(id: string, file: File, label: string) {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('label', label);
    return apiRequest<{ evidence_path: string; evidence_label: string; filename: string }>(
      `/api/vehicles/${id}/evidence`,
      { method: 'POST', body: fd }
    );
  },
  // Inspections
  listInspections(params?: {
    vehicle_id?: string;
    check_post_id?: string;
    officer?: string;
    risk_status?: string;
    search?: string;
    date_filter?: string;
  }) {
    const sp = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v && v !== 'ALL') sp.set(k, v);
      });
    }
    const qs = sp.toString();
    return apiRequest<{ inspections: InspectionRecord[]; count: number }>(
      `/api/inspections${qs ? `?${qs}` : ''}`
    );
  },
  createInspection(payload: {
    vehicle_id: string;
    check_post_id?: string;
    officer_name?: string;
    inspection_date?: string;
    inspection_time?: string;
    document_status: 'VERIFIED' | 'PENDING' | 'DISCREPANCY' | 'MISSING';
    remarks: string;
    trip_purpose: string;
    journey_origin?: string;
    journey_destination?: string;
    expected_duration?: string;
    driver_name?: string;
    risk_status: 'NORMAL' | 'UNDER_REVIEW' | 'SUSPICIOUS' | 'ACTION_RECORDED';
    flag_reason?: string;
    flag_rule_code?: string;
    evidence_id?: string;
    physical_condition?: string;
    goods_carried?: string;
    goods_description?: string;
    approx_quantity?: string;
    estimated_goods_value?: number;
    invoice_availability?: string;
    supporting_doc_availability?: string;
    officer_observations?: string;
    recommended_action?: string;
  }) {
    return apiRequest<{
      inspection: InspectionRecord;
      created_flags?: { id: string; category: string; status: string; seizure_case_id: string }[];
      linked_seizure_case_id?: string | null;
    }>('/api/inspections', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  getInspectionDetail(id: string) {
    return apiRequest<{
      inspection: InspectionRecord;
      evidence: EvidenceRecord[];
      history: InspectionHistoryEntry[];
    }>(`/api/inspections/${id}`);
  },
  getInspectionHistory(id: string) {
    return apiRequest<{
      inspection: InspectionRecord;
      history: InspectionHistoryEntry[];
      evidence: EvidenceRecord[];
    }>(`/api/inspections/${id}/history`);
  },
  // Evidence Management
  uploadEvidenceRecord(formData: FormData) {
    return apiRequest<{ evidence: EvidenceRecord }>('/api/evidence/upload', {
      method: 'POST',
      body: formData,
    });
  },
  listEvidence(params?: {
    vehicle_id?: string;
    inspection_id?: string;
    check_post_id?: string;
    media_type?: string;
    category?: string;
  }) {
    const sp = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v && v !== 'ALL') sp.set(k, v);
      });
    }
    const qs = sp.toString();
    return apiRequest<{ evidence: EvidenceRecord[]; count: number }>(
      `/api/evidence${qs ? `?${qs}` : ''}`
    );
  },
  getEvidenceDetail(id: string) {
    return apiRequest<{ evidence: EvidenceRecord }>(`/api/evidence/${id}`);
  },
  updateEvidenceMetadata(
    id: string,
    payload: { description?: string; category?: string; location_source?: string }
  ) {
    return apiRequest<{ evidence: EvidenceRecord }>(`/api/evidence/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  // OCR Number Plate Scanner
  scanNumberPlate(file: File) {
    const fd = new FormData();
    fd.append('file', file);
    return apiRequest<OcrScanResult>('/api/ocr/number-plate', {
      method: 'POST',
      body: fd,
    });
  },
  lookupPlate(plate: string) {
    return apiRequest<{
      plate: string;
      format_valid: boolean;
      exists_in_registry: boolean;
      registry_match: Vehicle | null;
    }>(`/api/ocr/lookup?plate=${encodeURIComponent(plate)}`);
  },
  // Tracking
  trackingHistory(params: {
    vehicle_id?: string;
    registration?: string;
    category?: string;
    risk_status?: string;
    start_date?: string;
    end_date?: string;
    limit?: number;
  }) {
    const sp = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '' && v !== 'ALL') sp.set(k, String(v));
    });
    return apiRequest<{ records: GpsPosition[]; events: TrackingEvent[]; vehicles: Vehicle[] }>(
      `/api/tracking/history?${sp.toString()}`
    );
  },
  startSimulation() {
    return apiRequest<SimulationStatus & { message: string }>('/api/tracking/simulation/start', { method: 'POST' });
  },
  pauseSimulation() {
    return apiRequest<SimulationStatus & { message: string }>('/api/tracking/simulation/pause', { method: 'POST' });
  },
  resetSimulation() {
    return apiRequest<SimulationStatus & { message: string }>('/api/tracking/simulation/reset', { method: 'POST' });
  },
  setSimulationSpeed(multiplier: number) {
    return apiRequest<SimulationStatus & { message: string }>('/api/tracking/simulation/speed', {
      method: 'POST',
      body: JSON.stringify({ multiplier }),
    });
  },
  stepSimulationNow() {
    return apiRequest<SimulationStatus & { message: string }>('/api/tracking/simulation/step', { method: 'POST' });
  },
  // Check Posts
  listCheckPosts() {
    return apiRequest<{ check_posts: CheckPost[]; count: number }>('/api/checkposts');
  },
  listCheckPostAssignments(includeAll = false) {
    return apiRequest<{
      assignments: {
        check_post_id: string;
        display_name: string;
        corridor_label: string;
        assigned_officer_name: string;
        assigned_officer_designation: string;
        police_station: string;
        exists_in_gis: boolean;
        latitude: number | null;
        longitude: number | null;
        status: string;
        updated_by: string;
        updated_at: string;
      }[];
      senior_officer: { name: string; designation: string; district: string };
    }>(`/api/checkposts/assignments${includeAll ? '?include_all=true' : ''}`);
  },
  updateCheckPostAssignment(checkPostId: string, payload: { assigned_officer_name: string; assigned_officer_designation?: string; display_name?: string; corridor_label?: string }) {
    return apiRequest<{ assignment: Record<string, any> }>(`/api/checkposts/assignments/${encodeURIComponent(checkPostId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  selectActiveStation(checkPostId: string) {
    return apiRequest<{
      check_post_id: string;
      display_name: string;
      corridor_label: string;
      assigned_officer_name: string;
      assigned_officer_designation: string;
      latitude: number;
      longitude: number;
      permanent_assignment_changed: boolean;
      message: string;
    }>('/api/checkposts/select-station', {
      method: 'POST',
      body: JSON.stringify({ check_post_id: checkPostId }),
    });
  },
  createCheckPost(payload: {
    id?: string;
    name: string;
    location_desc?: string;
    district?: string;
    state?: string;
    address?: string;
    jurisdiction?: string;
    latitude: number;
    longitude: number;
    officer_name: string;
    officer_designation: string;
    officer_code_manual?: string;
    police_station: string;
    contact_number: string;
    status: 'ACTIVE' | 'INCIDENT' | 'INACTIVE';
    proximity_radius_km: number;
    corridor_label?: string;
    deployment_date?: string;
    deployment_remarks?: string;
  }) {
    return apiRequest<{ check_post: CheckPost }>('/api/checkposts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateCheckPost(
    id: string,
    payload: Partial<{
      name: string;
      location_desc: string;
      district: string;
      state: string;
      address: string;
      jurisdiction: string;
      police_station: string;
      contact_number: string;
      status: 'ACTIVE' | 'INCIDENT' | 'INACTIVE';
      proximity_radius_km: number;
      officer_name: string;
      officer_designation: string;
      officer_code_manual: string;
      corridor_label: string;
      deployment_date: string;
      deployment_remarks: string;
    }>
  ) {
    return apiRequest<{ check_post: CheckPost }>(`/api/checkposts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  getCheckPostVehicles(id: string) {
    return apiRequest<{
      check_post: CheckPost;
      nearby_vehicles: (Vehicle & { distance_from_this_cp_km: number })[];
      suspicious_vehicles: (Vehicle & { distance_from_this_cp_km: number })[];
      alerts: AlertItem[];
      activity_history: TrackingEvent[];
    }>(`/api/checkposts/${id}/vehicles`);
  },
  listAlerts(params?: { severity?: string; status?: string }) {
    const sp = new URLSearchParams();
    if (params?.severity) sp.set('severity', params.severity);
    if (params?.status) sp.set('status', params.status);
    const qs = sp.toString();
    return apiRequest<{ alerts: AlertItem[]; active_count: number; count: number }>(
      `/api/alerts${qs ? `?${qs}` : ''}`
    );
  },
  acknowledgeAlert(id: string, resolve = false, note = '') {
    return apiRequest<{ alert: AlertItem }>(`/api/alerts/${id}/acknowledge`, {
      method: 'PUT',
      body: JSON.stringify({ resolve, note }),
    });
  },
  // Document Scanning & Workflow
  scanDocument(formData: FormData) {
    return apiRequest<{ document: Record<string, any>; message: string }>('/api/documents/scan', {
      method: 'POST',
      body: formData,
    });
  },
  markDocumentStatus(payload: {
    doc_type: string;
    status: 'NOT_APPLICABLE' | 'UNAVAILABLE';
    reason: string;
    inspection_id?: string;
    vehicle_id?: string;
  }) {
    return apiRequest<{ document: Record<string, any> }>('/api/documents/mark-status', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  correctDocument(id: string, corrected_fields: Record<string, string>, note = '') {
    return apiRequest<{ document: Record<string, any> }>(`/api/documents/${id}/correct`, {
      method: 'PUT',
      body: JSON.stringify({ corrected_fields, note }),
    });
  },
  listDocuments(params?: { inspection_id?: string; vehicle_id?: string; doc_type?: string }) {
    const sp = new URLSearchParams();
    if (params?.inspection_id) sp.set('inspection_id', params.inspection_id);
    if (params?.vehicle_id) sp.set('vehicle_id', params.vehicle_id);
    if (params?.doc_type) sp.set('doc_type', params.doc_type);
    const qs = sp.toString();
    return apiRequest<{ documents: Record<string, any>[]; count: number }>(`/api/documents${qs ? `?${qs}` : ''}`);
  },
  compareDocuments(payload: { inspection_id?: string; vehicle_id?: string; document_ids?: string[] }) {
    return apiRequest<{ verification: Record<string, any>; documents_by_type: Record<string, any> }>(
      '/api/documents/compare',
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },
  listDiscrepancies() {
    return apiRequest<{ discrepancies: Record<string, any>[] }>('/api/documents/discrepancies');
  },
  saveJourneyDetails(payload: {
    inspection_id?: string;
    vehicle_id?: string;
    journey_purpose: string;
    starting_location: string;
    destination: string;
    declared_goods?: string;
    supporting_explanation?: string;
    additional_remarks?: string;
  }) {
    return apiRequest<{ journey: Record<string, any> }>('/api/documents/journey', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  saveCashGoods(payload: {
    inspection_id?: string;
    vehicle_id?: string;
    cash_amount: number;
    currency: string;
    cash_purpose: string;
    cash_doc_status: string;
    goods_category: string;
    goods_description: string;
    quantity: string;
    declared_value: number;
    invoice_ref: string;
    remarks: string;
    raise_concern: boolean;
    concern_reason: string;
  }) {
    return apiRequest<{ cash_inspection_id: number; goods_inspection_id: number; result: string }>(
      '/api/documents/cash-goods',
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },
  // Audio Recording & Speech-to-Text
  uploadAudio(formData: FormData) {
    return apiRequest<{ recording: Record<string, any> }>('/api/audio/upload', {
      method: 'POST',
      body: formData,
    });
  },
  editAudioTranscript(id: string, corrected_transcript: string) {
    return apiRequest<{ recording: Record<string, any> }>(`/api/audio/${id}/transcript`, {
      method: 'PUT',
      body: JSON.stringify({ corrected_transcript }),
    });
  },
  listAudioRecordings(params?: { inspection_id?: string; vehicle_id?: string }) {
    const sp = new URLSearchParams();
    if (params?.inspection_id) sp.set('inspection_id', params.inspection_id);
    if (params?.vehicle_id) sp.set('vehicle_id', params.vehicle_id);
    const qs = sp.toString();
    return apiRequest<{ recordings: Record<string, any>[]; count: number }>(`/api/audio${qs ? `?${qs}` : ''}`);
  },
  deleteAudioRecording(id: string) {
    return apiRequest<{ deleted: boolean; id: string; message: string }>(`/api/audio/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  // Incidents
  createIncident(payload: {
    vehicle_id?: string;
    inspection_id?: string;
    check_post_id?: string;
    violation_category: string;
    description: string;
    flagging_reason?: string;
    evidence_refs?: string[];
  }) {
    return apiRequest<{ incident: Record<string, any> }>('/api/incidents', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  listIncidents(params?: { status?: string; check_post_id?: string; vehicle_id?: string }) {
    const sp = new URLSearchParams();
    if (params?.status) sp.set('status', params.status);
    if (params?.check_post_id) sp.set('check_post_id', params.check_post_id);
    if (params?.vehicle_id) sp.set('vehicle_id', params.vehicle_id);
    const qs = sp.toString();
    return apiRequest<{ incidents: Record<string, any>[]; count: number }>(`/api/incidents${qs ? `?${qs}` : ''}`);
  },
  updateIncident(id: string, payload: { status: string; assigned_to?: string; supervisory_remarks?: string; note: string }) {
    return apiRequest<{ incident: Record<string, any> }>(`/api/incidents/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  // Senior Admin, Instructions, Notifications, Analytics
  listUsers() {
    return apiRequest<{ users: User[] }>('/api/admin/users');
  },
  createUser(payload: {
    username: string;
    password: string;
    full_name: string;
    badge_id?: string;
    designation: string;
    station: string;
    role: 'admin' | 'officer';
  }) {
    return apiRequest<{ user: User }>('/api/admin/users', { method: 'POST', body: JSON.stringify(payload) });
  },
  getAuditLogs() {
    return apiRequest<{ audit_logs: Record<string, any>[]; access_history: Record<string, any>[] }>(
      '/api/admin/audit-logs'
    );
  },
  sendInstruction(payload: { check_post_id: string; message: string; priority: 'NORMAL' | 'HIGH' | 'URGENT' }) {
    return apiRequest<{ instruction: Record<string, any> }>('/api/instructions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  listInstructions(check_post_id?: string) {
    const qs = check_post_id ? `?check_post_id=${encodeURIComponent(check_post_id)}` : '';
    return apiRequest<{ instructions: Record<string, any>[] }>(`/api/instructions${qs}`);
  },
  ackInstruction(id: string) {
    return apiRequest<{ status: string }>(`/api/instructions/${id}/acknowledge`, { method: 'PUT' });
  },
  listNotifications() {
    return apiRequest<{ notifications: Record<string, any>[] }>('/api/notifications');
  },
  // Web Push Notifications
  getPushStatus(endpoint?: string) {
    const qs = endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : '';
    return apiRequest<{
      configured: boolean;
      user_id: number;
      username: string;
      role: string;
      my_active_devices: number;
      total_active_devices: number;
      this_device_registered: boolean;
      this_device_status: 'SUBSCRIBED' | 'NOT_SUBSCRIBED' | 'EXPIRED';
      senior_officer: string;
      devices: Record<string, any>[];
      delivery_logs: Record<string, any>[];
    }>(`/api/push/status${qs}`);
  },
  deactivateSubscription(subscriptionId: number) {
    return apiRequest<{ status: string; subscription_id: number }>(
      `/api/push/subscriptions/${subscriptionId}`,
      { method: 'DELETE' }
    );
  },
  listScopedNotifications(checkPostId?: string) {
    const qs = checkPostId && checkPostId !== 'ALL' ? `?check_post_id=${encodeURIComponent(checkPostId)}` : '';
    return apiRequest<{ notifications: Record<string, any>[]; unread_count: number }>(`/api/push/notifications${qs}`);
  },
  markNotificationRead(id: string) {
    return apiRequest<{ id: string; is_read: boolean }>(`/api/push/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PUT',
    });
  },
  markAllNotificationsRead(checkPostId?: string) {
    const qs = checkPostId && checkPostId !== 'ALL' ? `?check_post_id=${encodeURIComponent(checkPostId)}` : '';
    return apiRequest<{ marked_read: number }>(`/api/push/notifications/read-all${qs}`, {
      method: 'PUT',
    });
  },
  sendTestPush(checkPostId?: string) {
    const qs = checkPostId ? `?check_post_id=${encodeURIComponent(checkPostId)}` : '';
    return apiRequest<{
      ok: boolean;
      sent: number;
      failed: number;
      expired: number;
      queued: number;
      event_id: string;
      results: { subscription_id: number; status: string; http_status: number | null; error_detail: string }[];
      message: string;
    }>(`/api/push/test${qs}`, {
      method: 'POST',
    });
  },
  sendTestCriticalPush(checkPostId?: string) {
    const qs = checkPostId ? `?check_post_id=${encodeURIComponent(checkPostId)}` : '';
    return apiRequest<{
      ok: boolean;
      sent: number;
      failed: number;
      expired: number;
      queued: number;
      event_id: string;
      results: { subscription_id: number; status: string; http_status: number | null; error_detail: string }[];
      message: string;
    }>(`/api/push/test-critical${qs}`, {
      method: 'POST',
    });
  },
  triggerSosAlert(payload: { check_post_id: string; message: string; vehicle_reg?: string }) {
    return apiRequest<{ ok: boolean; event_id: string; notifications_created: number }>('/api/push/sos', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  seniorAnalytics() {
    return apiRequest<{ kpis: Record<string, number>; charts: Record<string, any[]> }>('/api/analytics/senior');
  },
  // Unified Vehicle Document Verification Session & Registration Drafts
  createVerifySession(payload: { document_ids: string[]; vehicle_id?: string; inspection_id?: string }) {
    return apiRequest<{
      session_id: string;
      draft_id: string;
      overall_status: string;
      doc_statuses: Record<string, string>;
      reg_numbers: Record<string, string>;
      can_proceed_registration: boolean;
      verification: Record<string, any>;
      documents_by_type: Record<string, any>;
      prefill: {
        registration_number: string;
        category: string;
        make: string;
        model: string;
        color_desc: string;
        description: string;
        owner_name: string;
        driver_name: string;
        driver_license: string;
        driver_contact: string;
      };
      draft: Record<string, any>;
      note: string;
    }>('/api/documents/verify-session', { method: 'POST', body: JSON.stringify(payload) });
  },
  saveRegistrationDraft(payload: { document_ids: string[] }) {
    return apiRequest<{ draft: Record<string, any> }>('/api/documents/drafts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  getPendingDraft() {
    return apiRequest<{ draft: Record<string, any> | null }>('/api/documents/drafts/pending');
  },
  getDraftById(draftId: string) {
    return apiRequest<{ draft: Record<string, any> }>(`/api/documents/drafts/${encodeURIComponent(draftId)}`);
  },
  clearDraft(draftId: string) {
    return apiRequest<{ status: string; draft_id: string }>(`/api/documents/drafts/${encodeURIComponent(draftId)}`, {
      method: 'DELETE',
    });
  },
  reprocessDocument(docId: string) {
    return apiRequest<{ document: Record<string, any>; message: string }>(
      `/api/documents/${encodeURIComponent(docId)}/reprocess`,
      { method: 'POST' }
    );
  },
  overrideVerifySession(sessionId: string, reason: string) {
    return apiRequest<{
      session_id: string;
      can_proceed_registration: boolean;
      override_applied: boolean;
      override_reason: string;
      override_by: string;
    }>(`/api/documents/verify-session/${encodeURIComponent(sessionId)}/override`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },
  // Unified 4-Module Workflow APIs
  getVehicleContext(vehicleId: string) {
    return apiRequest<{
      vehicle: Vehicle;
      extracted_bundle: Record<string, any>;
      documents: Record<string, any>[];
      doc_statuses: Record<string, string>;
      verification_session: Record<string, any> | null;
      inspections: Record<string, any>[];
      remarks: Record<string, any>[];
      flags: Record<string, any>[];
      seizure_cases: Record<string, any>[];
      counts: {
        documents_uploaded: number;
        documents_missing: number;
        officer_remarks: number;
        goods_flags: number;
        total_flags: number;
        supervisor_review_pending: number;
        inspections_count: number;
        seizure_cases_count: number;
      };
    }>(`/api/workflow/vehicle-context/${encodeURIComponent(vehicleId)}`);
  },
  createCentralRemark(payload: {
    vehicle_id?: string;
    registration_number?: string;
    verification_session_id?: string;
    inspection_id?: string;
    seizure_case_id?: string;
    source_module: string;
    remark_text: string;
  }) {
    return apiRequest<{ remark: Record<string, any>; suggested_flags: { category: string; label: string }[] }>(
      '/api/workflow/remarks',
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },
  createManualFlag(payload: Record<string, unknown>) {
    return apiRequest<{ flag: Record<string, any>; seizure_case: Record<string, any> }>('/api/workflow/flags', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  listWorkflowFlags(params?: { vehicle_id?: string; status?: string }) {
    const sp = new URLSearchParams();
    if (params?.vehicle_id) sp.set('vehicle_id', params.vehicle_id);
    if (params?.status) sp.set('status', params.status);
    const qs = sp.toString();
    return apiRequest<{ flags: Record<string, any>[]; count: number }>(`/api/workflow/flags${qs ? `?${qs}` : ''}`);
  },
  uploadInspectionPhoto(inspectionId: string, file: File) {
    const fd = new FormData();
    fd.append('file', file);
    return apiRequest<{ photo: Record<string, any>; photos: Record<string, any>[] }>(
      `/api/workflow/inspections/${encodeURIComponent(inspectionId)}/photo`,
      { method: 'POST', body: fd }
    );
  },
  getWorkflowDashboardMetrics() {
    return apiRequest<{
      officer: {
        pending_doc_verifications: number;
        vehicles_awaiting_registration: number;
        pending_inspections: number;
        goods_inspection_flags: number;
        temporary_seizure_cases: number;
      };
      senior: {
        pending_supervisor_reviews: number;
        missing_document_cases: number;
        high_value_goods_cases: number;
        temporary_seizure_approvals: number;
        released_and_closed_cases: number;
      };
    }>('/api/workflow/dashboard-metrics');
  },
  // Temporary Seizure & Goods Inspection
  createSeizureCase(payload: Record<string, unknown>) {
    return apiRequest<{ case: Record<string, any> }>('/api/seizures', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  listSeizureCases(params?: { status?: string; risk_level?: string; check_post_id?: string }) {
    const sp = new URLSearchParams();
    if (params?.status) sp.set('status', params.status);
    if (params?.risk_level) sp.set('risk_level', params.risk_level);
    if (params?.check_post_id) sp.set('check_post_id', params.check_post_id);
    const qs = sp.toString();
    return apiRequest<{ cases: Record<string, any>[]; count: number }>(`/api/seizures${qs ? `?${qs}` : ''}`);
  },
  uploadSeizureAttachment(id: string, file: File, attachmentType: 'photo' | 'document') {
    const fd = new FormData();
    fd.append('file', file);
    return apiRequest<{ attachment: Record<string, any>; case: Record<string, any> }>(
      `/api/seizures/${encodeURIComponent(id)}/upload?attachment_type=${attachmentType}`,
      { method: 'POST', body: fd }
    );
  },
  transitionSeizureStatus(
    id: string,
    payload: { status: string; reason: string; legal_authority?: string; custody_details?: string }
  ) {
    return apiRequest<{ case: Record<string, any> }>(`/api/seizures/${encodeURIComponent(id)}/status`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  async downloadSeizureMemo(id: string) {
    const token = getStoredToken();
    const res = await fetch(apiUrl(`/api/seizures/${encodeURIComponent(id)}/memo`), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error(`Memo download failed (${res.status})`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MEMO-${id}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
  // Admin Config
  getSystemConfigs() {
    return apiRequest<{ configs: Record<string, { value: any; description: string; updated_by: string; updated_at: string }> }>(
      '/api/config'
    );
  },
  updateSystemConfig(key: string, value: unknown) {
    return apiRequest<{ key: string; value: any; updated_by: string }>(`/api/config/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: JSON.stringify({ value }),
    });
  },
  async downloadSeniorReport(reportType: string, format: 'pdf' | 'excel' | 'csv', checkPostId?: string, category?: string) {
    const sp = new URLSearchParams({ report_type: reportType, format });
    if (checkPostId && checkPostId !== 'ALL') sp.set('check_post_id', checkPostId);
    if (category && category !== 'ALL') sp.set('category', category);
    const token = getStoredToken();
    const res = await fetch(apiUrl(`/api/reports/export?${sp.toString()}`), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      let msg = `Download failed (${res.status})`;
      try {
        const j = await res.json();
        if (j?.detail) msg = j.detail;
      } catch {}
      throw new Error(msg);
    }
    const blob = await res.blob();
    const cd = res.headers.get('Content-Disposition') || '';
    const match = cd.match(/filename="?([^"]+)"?/);
    const filename = match ? match[1] : `checkpoint360_${reportType}.${format === 'excel' ? 'xlsx' : format}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return filename;
  },
};

export function getWsUrl(token: string): string {
  const customWs = (import.meta.env.VITE_WS_URL || '').trim().replace(/\/+$/, '');
  if (customWs) {
    return `${customWs}/ws/tracking?token=${encodeURIComponent(token)}`;
  }
  if (API_BASE_URL) {
    const wsBase = API_BASE_URL.replace(/^http:\/\//i, 'ws://').replace(/^https:\/\//i, 'wss://');
    return `${wsBase}/ws/tracking?token=${encodeURIComponent(token)}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/tracking?token=${encodeURIComponent(token)}`;
}

export function formatTimeIST(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  } catch {
    return '—';
  }
}

export function formatDateTimeIST(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  } catch {
    return '—';
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
