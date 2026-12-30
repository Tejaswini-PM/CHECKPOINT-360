import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  Car,
  CheckCircle2,
  MapPin,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, formatTimeIST } from '../api/client';
import { useTracking } from '../context/TrackingContext';
import { GisMap } from '../components/GisMap';
import { StatCard } from '../components/StatCard';
import type { DashboardData, NavPage } from '../types';

interface CommandDashboardPageProps {
  onNavigate: (page: NavPage) => void;
  onInspectVehicle: (vehicleId: string) => void;
  onInspectCheckPost: (checkPostId: string) => void;
}

export const CommandDashboardPage: React.FC<CommandDashboardPageProps> = ({
  onNavigate,
  onInspectVehicle,
  onInspectCheckPost,
}) => {
  const {
    vehicles,
    previousVehiclesRef,
    lastUpdateEpoch,
    routes,
    checkPosts,
    alerts,
    simulation,
  } = useTracking();
  const [dash, setDash] = useState<DashboardData | null>(null);
  const [wfSenior, setWfSenior] = useState<Record<string, number> | null>(null);

  useEffect(() => {
    const load = () => {
      api.dashboard().then(setDash).catch(console.error);
      api.getWorkflowDashboardMetrics().then((r) => setWfSenior(r.senior)).catch(() => {});
    };
    load();
    const timer = window.setInterval(load, 10000);
    return () => window.clearInterval(timer);
  }, [lastUpdateEpoch, checkPosts.length, alerts.length]);

  // All stats come strictly from backend API response (never hardcoded)
  const s = dash?.stats;
  const suspiciousVehicles = vehicles.filter((v) => v.risk_status === 'SUSPICIOUS');

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      {/* Senior Officer Unified 4-Module Workflow Strip (Live SQLite) */}
      {wfSenior && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
          {[
            ['Pending Supervisor Reviews', wfSenior.pending_supervisor_reviews, 'seizures', 'border-purple-200 text-purple-900'],
            ['Missing Document Cases', wfSenior.missing_document_cases, 'seizures', 'border-amber-200 text-amber-900'],
            ['High-Value Goods Cases', wfSenior.high_value_goods_cases, 'seizures', 'border-red-200 text-red-900'],
            ['Temp Seizure Approvals', wfSenior.temporary_seizure_approvals, 'seizures', 'border-rose-300 text-rose-900'],
            ['Released & Closed Cases', wfSenior.released_and_closed_cases, 'seizures', 'border-emerald-200 text-emerald-900'],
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

      {/* 8 Backend-Calculated Statistic Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2.5">
        <StatCard
          label="Total Vehicles"
          value={s?.total_vehicles ?? '—'}
          icon={Car}
          tone="navy"
          onClick={() => onNavigate('vehicles')}
        />
        <StatCard
          label="Moving Now"
          value={s?.currently_moving ?? '—'}
          icon={Activity}
          tone="blue"
          onClick={() => onNavigate('tracking')}
        />
        <StatCard
          label="Normal"
          value={s?.normal_vehicles ?? '—'}
          icon={CheckCircle2}
          tone="green"
          onClick={() => onNavigate('vehicles')}
        />
        <StatCard
          label="Suspicious"
          value={s?.suspicious_vehicles ?? '—'}
          sublabel={s ? `${s.under_review_vehicles} under review` : undefined}
          icon={AlertTriangle}
          tone="red"
          onClick={() => onNavigate('suspicious')}
        />
        <StatCard
          label="Total Check Posts"
          value={s?.total_check_posts ?? '—'}
          icon={Shield}
          tone="teal"
          onClick={() => onNavigate('checkposts')}
        />
        <StatCard
          label="Active Posts"
          value={s?.active_check_posts ?? '—'}
          icon={ShieldCheck}
          tone="green"
          onClick={() => onNavigate('checkposts')}
        />
        <StatCard
          label="Near Check Posts"
          value={s?.vehicles_near_check_posts ?? '—'}
          icon={MapPin}
          tone="amber"
          onClick={() => onNavigate('tracking')}
        />
        <StatCard
          label="Total Alerts"
          value={s?.total_alerts ?? '—'}
          sublabel={s ? `${s.active_alerts} active` : undefined}
          icon={Bell}
          tone="amber"
          onClick={() => onNavigate('alerts')}
        />
      </div>

      {/* Dominant GIS Map (approx 70% width) + Live Alerts & Suspicious Spotlight */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-sm p-3 flex flex-col">
          <div className="flex items-center justify-between mb-2 px-1">
            <div>
              <h2 className="text-sm font-extrabold text-navy-900">
                Shivamogga District — Live GIS Command Map
              </h2>
              <p className="text-[11px] text-slate-500">
                7 real OpenStreetMap road corridors • Click any vehicle or check-post marker to inspect
              </p>
            </div>
            <button
              onClick={() => onNavigate('tracking')}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition"
            >
              Open Full Tracking
            </button>
          </div>
          <div className="h-[460px] w-full">
            <GisMap
              vehicles={vehicles}
              previousVehiclesRef={previousVehiclesRef}
              lastUpdateEpoch={lastUpdateEpoch}
              intervalSeconds={simulation.interval_seconds}
              routes={routes}
              checkPosts={checkPosts}
              selectedVehicleId={null}
              selectedCheckPostId={null}
              onSelectVehicle={onInspectVehicle}
              onSelectCheckPost={onInspectCheckPost}
              compact
            />
          </div>
        </div>

        <div className="xl:col-span-4 flex flex-col gap-4">
          {/* Suspicious Spotlight */}
          <div className="bg-white rounded-2xl border border-red-200 shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 bg-red-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider">
                <AlertTriangle className="w-4 h-4" />
                Suspicious Vehicles ({suspiciousVehicles.length})
              </div>
              <button
                onClick={() => onNavigate('suspicious')}
                className="text-[11px] font-semibold underline hover:text-red-100"
              >
                View All
              </button>
            </div>
            <div className="p-3 space-y-2 max-h-[210px] overflow-y-auto">
              {suspiciousVehicles.length === 0 ? (
                <div className="text-xs text-slate-500 p-3 text-center">
                  No vehicles currently flagged as suspicious.
                </div>
              ) : (
                suspiciousVehicles.map((v) => (
                  <button
                    key={v.id}
                    onClick={() => onInspectVehicle(v.id)}
                    className="w-full text-left rounded-xl border border-red-200 bg-red-50/70 hover:bg-red-100 p-2.5 transition"
                  >
                    <div className="flex items-center justify-between text-xs font-extrabold text-red-900">
                      <span>{v.id} • {v.registration_number} ({v.category})</span>
                      <span className="font-mono text-[10px] text-red-700">{v.speed_kmh.toFixed(0)} km/h</span>
                    </div>
                    <p className="text-[11px] text-red-800 mt-1 line-clamp-2">{v.flag_reason}</p>
                    <div className="text-[10px] text-red-700/80 mt-1 font-semibold">
                      Near {v.nearest_check_post_id} ({v.distance_to_cp_km.toFixed(2)} km)
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Live Alerts Feed */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex-1 flex flex-col">
            <div className="px-4 py-2.5 bg-navy-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider">
                <Bell className="w-4 h-4 text-sky-400" />
                Recent Alerts
              </div>
              <button
                onClick={() => onNavigate('alerts')}
                className="text-[11px] font-semibold text-sky-300 hover:underline"
              >
                Alert Center
              </button>
            </div>
            <div className="p-3 space-y-2 max-h-[250px] overflow-y-auto">
              {(dash?.recent_alerts || alerts.slice(0, 6)).slice(0, 6).map((a) => (
                <div
                  key={a.id}
                  className={`rounded-lg border p-2 text-[11px] ${
                    a.severity === 'CRITICAL'
                      ? 'bg-red-50 border-red-200'
                      : a.severity === 'WARNING'
                      ? 'bg-amber-50 border-amber-200'
                      : a.severity === 'RESOLVED'
                      ? 'bg-emerald-50 border-emerald-200'
                      : 'bg-blue-50 border-blue-200'
                  }`}
                >
                  <div className="flex items-center justify-between font-bold text-navy-900">
                    <span className="truncate">{a.title}</span>
                    <span className="font-mono text-[9px] text-slate-500 ml-2 flex-shrink-0">
                      {formatTimeIST(a.created_at)}
                    </span>
                  </div>
                  <div className="text-slate-600 mt-0.5 line-clamp-2">{a.reason}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Compact Analytics Row */}
      {dash && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
            <h3 className="text-xs font-extrabold text-navy-900 uppercase tracking-wider mb-3">
              Vehicle Category Distribution
            </h3>
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dash.charts.category_distribution}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#1d4ed8" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
            <h3 className="text-xs font-extrabold text-navy-900 uppercase tracking-wider mb-3">
              Normal vs Suspicious Status
            </h3>
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={dash.charts.risk_distribution}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={38}
                    outerRadius={66}
                    paddingAngle={3}
                  >
                    {dash.charts.risk_distribution.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="flex justify-center gap-4 text-[11px] font-semibold">
              {dash.charts.risk_distribution.map((r) => (
                <span key={r.name} className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: r.color }} />
                  {r.name}: {r.value}
                </span>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
            <h3 className="text-xs font-extrabold text-navy-900 uppercase tracking-wider mb-3">
              Check-Post Vehicle Coverage
            </h3>
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dash.charts.check_post_counts}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="assigned" name="Nearest" fill="#0f766e" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="nearby" name="In Radius" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Active Check Posts Quick Strip */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-extrabold text-navy-900 uppercase tracking-wider">
            Active Check Posts ({checkPosts.length}) — Illustrative Demo Stations
          </h3>
          <button
            onClick={() => onNavigate('checkposts')}
            className="text-xs font-bold text-teal-700 hover:underline"
          >
            Manage Stations →
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {checkPosts.map((cp) => (
            <button
              key={cp.id}
              onClick={() => onInspectCheckPost(cp.id)}
              className="text-left rounded-xl border border-slate-200 hover:border-teal-400 bg-slate-50/70 hover:bg-teal-50/50 p-3 transition"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-extrabold text-teal-800">{cp.id}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                    cp.status === 'ACTIVE'
                      ? 'bg-emerald-100 text-emerald-800'
                      : cp.status === 'INCIDENT'
                      ? 'bg-red-100 text-red-800'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {cp.status}
                </span>
              </div>
              <div className="text-xs font-bold text-navy-900 mt-1 truncate">{cp.name}</div>
              <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                {cp.officer?.name || 'Unassigned'}
              </div>
              <div className="mt-2 flex items-center justify-between text-[10px] font-semibold">
                <span className="text-slate-600">Nearby: {cp.nearby_vehicles_count}</span>
                {cp.nearby_suspicious_count > 0 && (
                  <span className="text-red-600 font-bold">{cp.nearby_suspicious_count} Suspicious</span>
                )}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Senior Seizure, Verification & Case Overview */}
      {dash?.seizure_summary && (
        <div className="bg-white rounded-2xl border border-amber-200 shadow-sm p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-extrabold text-navy-900 uppercase tracking-wider">
                Document Verification, Goods Inspections &amp; Temporary Seizure Overview
              </h3>
              <p className="text-[11px] text-slate-500">Live supervisory queue (decision-support records from SQLite)</p>
            </div>
            <button onClick={() => onNavigate('seizures')} className="px-3 py-1 rounded-lg bg-navy-900 text-white text-[11px] font-bold">
              Open Seizure Queue →
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-center">
            {[
              ['Pending Doc Verifications', dash.seizure_summary.pending_doc_verifications, 'bg-blue-50 border-blue-200 text-blue-800'],
              ['Goods Inspections', dash.seizure_summary.total_goods_inspections, 'bg-slate-50 border-slate-200 text-navy-900'],
              ['Supervisor Approvals', dash.seizure_summary.supervisor_review, 'bg-amber-50 border-amber-200 text-amber-800'],
              ['Temporarily Seized', dash.seizure_summary.temp_seized, 'bg-red-50 border-red-200 text-red-700'],
              ['Released / Closed', dash.seizure_summary.released_closed, 'bg-emerald-50 border-emerald-200 text-emerald-800'],
              ['Open Incidents', dash.seizure_summary.open_incidents, 'bg-orange-50 border-orange-200 text-orange-800'],
            ].map(([lbl, val, cls]) => (
              <div key={lbl as string} className={`rounded-xl border p-2.5 ${cls}`}>
                <div className="text-2xl font-extrabold font-mono">{val as number}</div>
                <div className="text-[10px] font-bold uppercase mt-0.5">{lbl as string}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Newly Added Data Dashboard (Live Field Operations DB Metrics) */}
      {dash?.field_ops && (
        <div className="bg-white rounded-2xl border border-teal-200 shadow-sm p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-extrabold text-navy-900 uppercase tracking-wider">
                Newly Added Data Dashboard — Field Operations (Live Database)
              </h3>
              <p className="text-[11px] text-slate-500">
                Updates automatically whenever officers register vehicles, inspections, check posts, or evidence
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => onNavigate('fo_add_vehicle')}
                className="px-3 py-1 rounded-lg bg-teal-700 text-white text-[11px] font-bold"
              >
                + Vehicle
              </button>
              <button
                onClick={() => onNavigate('fo_add_checkpost')}
                className="px-3 py-1 rounded-lg bg-navy-900 text-white text-[11px] font-bold"
              >
                + Check Post
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5 text-center">
            {[
              ['New Vehicles Today', dash.field_ops.new_vehicles_today, 'text-teal-700 bg-teal-50 border-teal-200'],
              ['New Check Posts', dash.field_ops.new_check_posts_added, 'text-blue-700 bg-blue-50 border-blue-200'],
              ['Inspections Created', dash.field_ops.new_inspections_created, 'text-indigo-700 bg-indigo-50 border-indigo-200'],
              ['Evidence Uploaded', dash.field_ops.new_evidence_uploaded, 'text-purple-700 bg-purple-50 border-purple-200'],
              ['Suspicious Identified', dash.field_ops.suspicious_identified, 'text-red-700 bg-red-50 border-red-200'],
              ['Awaiting Review', dash.field_ops.awaiting_review, 'text-amber-700 bg-amber-50 border-amber-200'],
            ].map(([label, val, cls]) => (
              <div key={label as string} className={`rounded-xl border p-3 ${cls}`}>
                <div className="text-2xl font-extrabold font-mono">{val as number}</div>
                <div className="text-[10px] font-bold uppercase tracking-wide mt-0.5">{label as string}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 font-bold text-navy-900 flex justify-between">
                <span>Recently Added Vehicles</span>
                <button onClick={() => onNavigate('fo_new_vehicles')} className="text-blue-700 hover:underline">
                  View All
                </button>
              </div>
              {dash.field_ops.recent_vehicles.length === 0 ? (
                <div className="p-4 text-center text-slate-400">No field vehicles registered yet.</div>
              ) : (
                <table className="w-full text-left">
                  <tbody className="divide-y divide-slate-100">
                    {dash.field_ops.recent_vehicles.slice(0, 5).map((v) => (
                      <tr key={v.id} onClick={() => onInspectVehicle(v.id)} className="hover:bg-blue-50/40 cursor-pointer">
                        <td className="px-3 py-2 font-bold text-navy-900">{v.id}</td>
                        <td className="px-3 py-2 font-mono">{v.registration_number}</td>
                        <td className="px-3 py-2">{v.category}</td>
                        <td className="px-3 py-2 font-bold text-teal-800">{v.risk_status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 font-bold text-navy-900 flex justify-between">
                <span>Recently Added Check Posts</span>
                <button onClick={() => onNavigate('fo_new_checkposts')} className="text-blue-700 hover:underline">
                  View All
                </button>
              </div>
              {dash.field_ops.recent_check_posts.length === 0 ? (
                <div className="p-4 text-center text-slate-400">No new check posts added yet.</div>
              ) : (
                <table className="w-full text-left">
                  <tbody className="divide-y divide-slate-100">
                    {dash.field_ops.recent_check_posts.slice(0, 5).map((cp) => (
                      <tr key={cp.id} onClick={() => onInspectCheckPost(cp.id)} className="hover:bg-teal-50/40 cursor-pointer">
                        <td className="px-3 py-2 font-mono font-bold text-teal-800">{cp.id}</td>
                        <td className="px-3 py-2 font-semibold">{cp.name}</td>
                        <td className="px-3 py-2 text-slate-500">{cp.officer?.name || '—'}</td>
                        <td className="px-3 py-2 font-bold">{cp.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
