import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  FilePlus2,
  Layers,
  MapPin,
  MessageSquare,
  PackageSearch,
  Save,
  ScanLine,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { api, formatDateTimeIST } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTracking } from '../context/TrackingContext';
import { tCategory, tPriority } from '../i18n/helpers';
import type { NavPage } from '../types';

interface OfficerDashboardPageProps {
  onNavigate: (page: NavPage) => void;
  onInspectVehicle: (id: string) => void;
  onSelectCheckPost?: (cpId: string) => void;
}

const CORRIDOR_ITEMS = [
  { id: 'COR-1', cpId: 'CP-02', direction: 'CP-02 — EAST / SOUTHEAST', label: 'Bhadravathi Check Post', meta: 'NH 69 • 36.97 km • OSM road', color: '#2563eb' },
  { id: 'COR-2', cpId: 'CP-03', direction: 'CP-03 — NORTHWEST', label: 'Sagara Check Post', meta: 'NH 69 • 85.6 km • OSM road', color: '#0891b2' },
  { id: 'COR-3', cpId: 'CP-04', direction: 'CP-04 — SOUTHWEST', label: 'Thirthahalli Check Post', meta: 'NH 169 • 64.83 km • OSM road', color: '#059669' },
  { id: 'COR-4', cpId: 'CP-05', direction: 'CP-05 — NORTHEAST', label: 'Holehonnur Check Post', meta: 'SH 65 / Holehonnur Road • 38.43 km • OSM road', color: '#d97706' },
  { id: 'COR-5', cpId: 'CP-06', direction: 'CP-06 — NORTH', label: 'Honnali Check Post', meta: 'SH 25', color: '#7c3aed' },
  { id: 'CP-01-HUB', cpId: 'CP-01', direction: 'CP-01 — CENTRAL', label: 'Shivamogga Central Check Post', meta: 'Central Hub (Gateway to Malnad)', color: '#0f766e' },
  { id: 'COR-6', cpId: 'CP-07', direction: 'CP-07 — DISTRICT COVERAGE', label: 'Additional District Check Post', meta: 'Shikaripura North-Northwest • OSM road', color: '#dc2626' },
];

export const OfficerDashboardPage: React.FC<OfficerDashboardPageProps> = ({
  onNavigate,
  onInspectVehicle,
  onSelectCheckPost,
}) => {
  const { t } = useTranslation();
  const { user, isAdmin } = useAuth();
  const { vehicles, checkPosts, alerts } = useTracking();

  const [selectedStationId, setSelectedStationId] = useState<string>(() => {
    try {
      return localStorage.getItem('cp360_selected_station') || 'CP-02';
    } catch {
      return 'CP-02';
    }
  });
  const [assignments, setAssignments] = useState<
    {
      check_post_id: string;
      display_name: string;
      corridor_label: string;
      assigned_officer_name: string;
      assigned_officer_designation?: string;
    }[]
  >([]);
  const [editingCp, setEditingCp] = useState<string | null>(null);
  const [editOfficerName, setEditOfficerName] = useState('');

  const [enabledCorridors, setEnabledCorridors] = useState<Record<string, boolean>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('cp360_enabled_corridors') || '{}');
      return Object.keys(saved).length > 0
        ? saved
        : { 'COR-1': true, 'COR-2': true, 'COR-3': true, 'COR-4': true, 'COR-5': true, 'COR-6': true };
    } catch {
      return { 'COR-1': true, 'COR-2': true, 'COR-3': true, 'COR-4': true, 'COR-5': true, 'COR-6': true };
    }
  });
  const [enabledCps, setEnabledCps] = useState<Record<string, boolean>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('cp360_enabled_cps') || '{}');
      return Object.keys(saved).length > 0
        ? saved
        : { 'CP-01': true, 'CP-02': true, 'CP-03': true, 'CP-04': true, 'CP-05': true, 'CP-06': true, 'CP-07': true };
    } catch {
      return { 'CP-01': true, 'CP-02': true, 'CP-03': true, 'CP-04': true, 'CP-05': true, 'CP-06': true, 'CP-07': true };
    }
  });

  const [instructions, setInstructions] = useState<Record<string, any>[]>([]);
  const [inspections, setInspections] = useState<Record<string, any>[]>([]);
  const [wfMetrics, setWfMetrics] = useState<Record<string, number> | null>(null);
  const [statusMsg, setStatusMsg] = useState('');

  const loadData = (stationId = selectedStationId) => {
    api.listCheckPostAssignments().then((r) => setAssignments(r.assignments)).catch(() => {});
    api.listInstructions(stationId).then((r) => setInstructions(r.instructions)).catch(() => {});
    api.listInspections({ check_post_id: stationId }).then((r) => setInspections(r.inspections)).catch(() => {});
    api.getWorkflowDashboardMetrics().then((r) => setWfMetrics(r.officer)).catch(() => {});
  };

  useEffect(() => {
    loadData(selectedStationId);
  }, [selectedStationId]);

  useEffect(() => {
    const sync = () => {
      try {
        const c = JSON.parse(localStorage.getItem('cp360_enabled_corridors') || '{}');
        const p = JSON.parse(localStorage.getItem('cp360_enabled_cps') || '{}');
        if (Object.keys(c).length > 0) setEnabledCorridors(c);
        if (Object.keys(p).length > 0) setEnabledCps(p);
      } catch {}
    };
    window.addEventListener('cp360:corridors-changed', sync);
    return () => window.removeEventListener('cp360:corridors-changed', sync);
  }, []);

  const handleStationChange = async (newCpId: string) => {
    setSelectedStationId(newCpId);
    try {
      localStorage.setItem('cp360_selected_station', newCpId);
    } catch {}
    onSelectCheckPost?.(newCpId);
    try {
      const res = await api.selectActiveStation(newCpId);
      setStatusMsg(t('dashboard.viewingStationMsg', { cp: res.check_post_id }));
    } catch {}
  };

  const handleSaveAssignment = async (cpId: string) => {
    if (!editOfficerName.trim()) return;
    try {
      await api.updateCheckPostAssignment(cpId, { assigned_officer_name: editOfficerName.trim() });
      setEditingCp(null);
      api.listCheckPostAssignments().then((r) => setAssignments(r.assignments)).catch(() => {});
      setStatusMsg(t('dashboard.assignmentUpdatedMsg', { cp: cpId }));
    } catch {}
  };

  const persistCorridorState = (nextCors: Record<string, boolean>, nextCps: Record<string, boolean>) => {
    setEnabledCorridors(nextCors);
    setEnabledCps(nextCps);
    try {
      localStorage.setItem('cp360_enabled_corridors', JSON.stringify(nextCors));
      localStorage.setItem('cp360_enabled_cps', JSON.stringify(nextCps));
      window.dispatchEvent(new Event('cp360:corridors-changed'));
    } catch {}
  };

  const toggleItem = (item: (typeof CORRIDOR_ITEMS)[number]) => {
    const currentlyOn = enabledCps[item.cpId] !== false;
    const nextVal = !currentlyOn;
    const nextCps = { ...enabledCps, [item.cpId]: nextVal };
    const nextCors = item.id.startsWith('COR-')
      ? { ...enabledCorridors, [item.id]: nextVal }
      : { ...enabledCorridors };
    persistCorridorState(nextCors, nextCps);
  };

  const allSelected = CORRIDOR_ITEMS.every((it) => enabledCps[it.cpId] !== false);
  const toggleAllCorridors = () => {
    const nextVal = !allSelected;
    const nextCps: Record<string, boolean> = { ...enabledCps };
    const nextCors: Record<string, boolean> = { ...enabledCorridors };
    CORRIDOR_ITEMS.forEach((it) => {
      nextCps[it.cpId] = nextVal;
      if (it.id.startsWith('COR-')) nextCors[it.id] = nextVal;
    });
    persistCorridorState(nextCors, nextCps);
  };

  const ack = async (id: string) => {
    await api.ackInstruction(id);
    loadData(selectedStationId);
  };

  const activeAssignment = assignments.find((a) => a.check_post_id === selectedStationId);
  const activeCpObj = checkPosts.find((c) => c.id === selectedStationId);
  const displayedOfficerName =
    activeAssignment?.assigned_officer_name || activeCpObj?.officer?.name || user?.full_name || 'Check Post Officer';
  const displayedOfficerDesignation =
    activeAssignment?.assigned_officer_designation || activeCpObj?.officer?.designation || 'Check Post Officer';
  const suspCount = vehicles.filter((v) => v.risk_status === 'SUSPICIOUS').length;
  const nearSelectedCount = vehicles.filter((v) => v.nearest_check_post_id === selectedStationId && v.in_cp_proximity).length;
  const localAlerts = alerts.filter((a) => !a.check_post_id || a.check_post_id === selectedStationId);

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      {/* Welcome Banner with Dynamic Check-Post Selection */}
      <div className="rounded-2xl bg-gradient-to-r from-navy-900 via-blue-900 to-navy-850 text-white p-5 shadow-md space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-sky-300">
              {t('dashboard.officerConsoleTag')}
            </div>
            <h2 className="text-xl font-extrabold mt-1">
              {t('dashboard.welcomeOfficer', { name: displayedOfficerName.replace(' (Demo)', '') })}
            </h2>
            <div className="text-xs text-blue-100/90 mt-0.5 flex flex-wrap items-center gap-2">
              <span className="font-semibold">{t('roles.checkPostOfficer')} • {displayedOfficerDesignation}</span>
              <span>•</span>
              <span>
                {t('dashboard.activeStation')}{' '}
                <strong className="text-sky-200">
                  {selectedStationId} — {activeAssignment?.display_name || activeCpObj?.name || t('common.loading')}
                </strong>
                {activeAssignment?.corridor_label ? ` (${activeAssignment.corridor_label})` : ''}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => onNavigate('fo_add_vehicle')}
              className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-xs font-bold flex items-center gap-1.5 shadow"
            >
              <FilePlus2 className="w-4 h-4" /> {t('nav.fo_add_vehicle')}
            </button>
            <button
              onClick={() => onNavigate('seizures')}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-xs font-bold flex items-center gap-1.5 shadow"
            >
              <PackageSearch className="w-4 h-4" /> {t('nav.seizures')}
            </button>
            <button
              onClick={() => {
                onSelectCheckPost?.(selectedStationId);
                onNavigate('tracking');
              }}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-bold flex items-center gap-1.5 shadow"
            >
              <MapPin className="w-4 h-4" /> {t('nav.tracking')}
            </button>
          </div>
        </div>

        {/* Select Assigned Check Post Dropdown */}
        <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-white/15">
          <label className="text-[11px] font-bold uppercase tracking-wider text-sky-200 flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5" /> {t('dashboard.selectAssignedCp')}
          </label>
          <select
            value={selectedStationId}
            onChange={(e) => handleStationChange(e.target.value)}
            className="flex-1 min-w-[260px] max-w-md rounded-xl bg-navy-950 border border-sky-400/50 text-white px-3 py-2 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-sky-400"
          >
            {assignments.map((a) => (
              <option key={a.check_post_id} value={a.check_post_id}>
                {a.check_post_id} — {a.display_name} ({a.corridor_label})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onNavigate('unified_scanner')}
            className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1.5"
          >
            <ScanLine className="w-3.5 h-3.5 text-sky-300" /> {t('dashboard.unifiedDocBtn')}
          </button>
        </div>

        {statusMsg && (
          <div className="text-[11px] text-emerald-200 font-semibold">{statusMsg}</div>
        )}
      </div>

      {/* Station-Filtered Live KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-bold text-slate-500 uppercase">{t('dashboard.trackedVehicles')}</div>
          <div className="text-2xl font-extrabold font-mono text-navy-900 mt-1">{vehicles.length}</div>
        </div>
        <div className="bg-white rounded-xl border border-amber-200 p-4">
          <div className="text-[11px] font-bold text-amber-700 uppercase">{t('dashboard.nearStation', { cp: selectedStationId })}</div>
          <div className="text-2xl font-extrabold font-mono text-amber-700 mt-1">{nearSelectedCount}</div>
        </div>
        <div className="bg-white rounded-xl border border-red-200 p-4">
          <div className="text-[11px] font-bold text-red-700 uppercase">{t('dashboard.suspiciousAndFlag')}</div>
          <div className="text-2xl font-extrabold font-mono text-red-600 mt-1">{suspCount}</div>
        </div>
        <div className="bg-white rounded-xl border border-teal-200 p-4">
          <div className="text-[11px] font-bold text-teal-700 uppercase">{t('dashboard.stationInspections', { cp: selectedStationId })}</div>
          <div className="text-2xl font-extrabold font-mono text-teal-800 mt-1">{inspections.length}</div>
        </div>
      </div>

      {/* Unified 4-Module Workflow Counters (Live SQLite) */}
      {wfMetrics && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          {[
            [t('dashboard.pendingDocVerification'), wfMetrics.pending_doc_verifications, 'unified_scanner', 'border-blue-200 text-blue-900'],
            [t('dashboard.awaitingRegistration'), wfMetrics.vehicles_awaiting_registration, 'fo_add_vehicle', 'border-teal-200 text-teal-900'],
            [t('dashboard.pendingInspections'), wfMetrics.pending_inspections, 'fo_inspection', 'border-amber-200 text-amber-900'],
            [t('dashboard.tempSeizureCases'), wfMetrics.temporary_seizure_cases, 'seizures', 'border-purple-200 text-purple-900'],
          ].map(([lbl, val, page, cls]) => (
            <button
              key={String(lbl)}
              type="button"
              onClick={() => onNavigate(page as NavPage)}
              className={`bg-white rounded-xl border p-3 text-left hover:shadow-sm transition ${cls}`}
            >
              <div className="text-[10px] font-bold uppercase opacity-75">{lbl}</div>
              <div className="text-xl font-extrabold font-mono mt-0.5">{val}</div>
            </button>
          ))}
        </div>
      )}

      {/* Shivamogga Corridors (Interactive with Toggle All + GIS sync) & Check Post Officer Assignments */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Shivamogga Corridors */}
        <div className="xl:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-700" /> {t('dashboard.corridorsHeading')}
            </h3>
            <button
              type="button"
              onClick={toggleAllCorridors}
              className="px-3 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-800 text-[11px] font-extrabold"
            >
              {allSelected ? t('dashboard.toggleAllDeselect') : t('dashboard.toggleAllSelect')}
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
            {CORRIDOR_ITEMS.map((item) => {
              const checked = enabledCps[item.cpId] !== false;
              const localizedCpName = t(`map.${item.cpId.replace('-', '').toLowerCase()}Name`, { defaultValue: item.label });
              return (
                <label
                  key={item.id}
                  className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition ${
                    checked ? 'bg-blue-50/50 border-blue-200' : 'bg-slate-50 border-slate-200 opacity-65'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleItem(item)}
                    className="mt-0.5 rounded border-slate-300 text-blue-600"
                  />
                  <span className="h-2.5 w-2.5 rounded-full mt-1 flex-shrink-0" style={{ backgroundColor: item.color }} />
                  <div className="min-w-0 leading-snug">
                    <div className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
                      {item.direction}
                    </div>
                    <div className="font-extrabold text-navy-900">{localizedCpName}</div>
                    <div className="text-[10px] text-slate-500">{item.meta}</div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        {/* Check Post Officer Assignments */}
        <div className="xl:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-900 border-b border-slate-100 pb-2 flex items-center gap-2">
            <Users className="w-4 h-4 text-teal-700" /> {t('dashboard.assignmentsHeading')}
          </h3>
          <div className="space-y-1.5 text-xs">
            {assignments.map((a) => (
              <div
                key={a.check_post_id}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${
                  a.check_post_id === selectedStationId
                    ? 'bg-teal-50 border-teal-300'
                    : 'bg-slate-50/70 border-slate-200'
                }`}
              >
                <div className="min-w-0">
                  <span className="font-mono font-extrabold text-navy-900">{a.check_post_id}</span>
                  <span className="mx-1.5 text-slate-400">–</span>
                  {editingCp === a.check_post_id ? (
                    <input
                      value={editOfficerName}
                      onChange={(e) => setEditOfficerName(e.target.value)}
                      className="rounded border border-blue-400 bg-white px-2 py-0.5 text-xs font-semibold"
                    />
                  ) : (
                    <span className="font-bold text-slate-800">{a.assigned_officer_name}</span>
                  )}
                  <div className="text-[10px] text-slate-500 truncate">{a.display_name}</div>
                </div>
                {isAdmin && (
                  <div className="flex items-center gap-1">
                    {editingCp === a.check_post_id ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleSaveAssignment(a.check_post_id)}
                          className="p-1 rounded bg-emerald-600 text-white"
                          title={t('common.save')}
                        >
                          <Save className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCp(null)}
                          className="p-1 rounded bg-slate-200 text-slate-700"
                          title={t('common.cancel')}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCp(a.check_post_id);
                          setEditOfficerName(a.assigned_officer_name);
                        }}
                        className="p-1 rounded hover:bg-slate-200 text-slate-600"
                        title={t('dashboard.editAssignment')}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Station-Filtered Instructions + Local Alerts + Suspicious Vehicles */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 py-2.5 bg-navy-900 text-white text-xs font-extrabold uppercase tracking-wider flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-sky-400" />
            {t('dashboard.supervisorInstructions', { cp: selectedStationId, count: instructions.length })}
          </div>
          <div className="p-3 space-y-2 max-h-60 overflow-y-auto text-xs">
            {instructions.length === 0 ? (
              <div className="text-slate-400 p-4 text-center">{t('dashboard.noInstructions', { cp: selectedStationId })}</div>
            ) : (
              instructions.map((inst) => (
                <div
                  key={inst.id}
                  className={`rounded-xl border p-3 ${
                    inst.priority === 'URGENT'
                      ? 'bg-red-50 border-red-300'
                      : inst.priority === 'HIGH'
                      ? 'bg-amber-50 border-amber-300'
                      : 'bg-blue-50/60 border-blue-200'
                  }`}
                >
                  <div className="flex items-center justify-between font-bold text-navy-900">
                    <span>{inst.check_post_id} — {tPriority(t, inst.priority)}</span>
                    <span className="font-mono text-[10px] text-slate-500">{formatDateTimeIST(inst.created_at)}</span>
                  </div>
                  <p className="mt-1 text-slate-800">{inst.message}</p>
                  <div className="mt-2 flex items-center justify-between text-[10px]">
                    <span className="text-slate-500">{t('common.from')}: {inst.sent_by}</span>
                    {inst.acknowledged_by ? (
                      <span className="text-emerald-700 font-bold flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> {t('dashboard.acknowledged')}
                      </span>
                    ) : (
                      <button
                        onClick={() => ack(inst.id)}
                        className="px-2.5 py-1 rounded bg-navy-900 text-white font-bold"
                      >
                        {t('dashboard.acknowledge')}
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-red-200 shadow-sm overflow-hidden">
          <div className="px-4 py-2.5 bg-red-600 text-white text-xs font-extrabold uppercase tracking-wider flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" />
            {t('dashboard.localAlertsHeading', { cp: selectedStationId, alerts: localAlerts.length, susp: suspCount })}
          </div>
          <div className="p-3 space-y-2 max-h-60 overflow-y-auto text-xs">
            {vehicles
              .filter((v) => v.risk_status === 'SUSPICIOUS')
              .map((v) => (
                <button
                  key={v.id}
                  onClick={() => onInspectVehicle(v.id)}
                  className="w-full text-left rounded-xl border border-red-200 bg-red-50/70 hover:bg-red-100 p-2.5 transition"
                >
                  <div className="flex justify-between font-extrabold text-red-900">
                    <span>{v.id} • {v.registration_number} ({tCategory(t, v.category)})</span>
                    <span className="text-[10px] font-mono bg-red-600 text-white px-1.5 rounded">{t('dashboard.staticBadge')}</span>
                  </div>
                  <div className="text-[11px] text-red-800 mt-0.5 line-clamp-2">{v.flag_reason}</div>
                </button>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
};
