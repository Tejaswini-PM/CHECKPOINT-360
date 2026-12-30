import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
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
import { tCategory, tCheckPostStatus, tRiskStatus } from '../i18n/helpers';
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
  const { t } = useTranslation();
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
            [t('dashboard.pendingSupervisorReviews'), wfSenior.pending_supervisor_reviews, 'seizures', 'border-purple-200 text-purple-900'],
            [t('dashboard.missingDocumentCases'), wfSenior.missing_document_cases, 'seizures', 'border-amber-200 text-amber-900'],
            [t('dashboard.highValueGoodsCases'), wfSenior.high_value_goods_cases, 'seizures', 'border-red-200 text-red-900'],
            [t('dashboard.tempSeizureApprovals'), wfSenior.temporary_seizure_approvals, 'seizures', 'border-rose-300 text-rose-900'],
            [t('dashboard.releasedClosedCases'), wfSenior.released_and_closed_cases, 'seizures', 'border-emerald-200 text-emerald-900'],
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
          label={t('dashboard.totalVehicles')}
          value={s?.total_vehicles ?? '—'}
          icon={Car}
          tone="navy"
          onClick={() => onNavigate('vehicles')}
        />
        <StatCard
          label={t('dashboard.movingNow')}
          value={s?.currently_moving ?? '—'}
          icon={Activity}
          tone="blue"
          onClick={() => onNavigate('tracking')}
        />
        <StatCard
          label={t('dashboard.normal')}
          value={s?.normal_vehicles ?? '—'}
          icon={CheckCircle2}
          tone="green"
          onClick={() => onNavigate('vehicles')}
        />
        <StatCard
          label={t('dashboard.suspicious')}
          value={s?.suspicious_vehicles ?? '—'}
          sublabel={s ? t('dashboard.underReviewSub', { count: s.under_review_vehicles }) : undefined}
          icon={AlertTriangle}
          tone="red"
          onClick={() => onNavigate('suspicious')}
        />
        <StatCard
          label={t('dashboard.totalCheckPosts')}
          value={s?.total_check_posts ?? '—'}
          icon={Shield}
          tone="teal"
          onClick={() => onNavigate('checkposts')}
        />
        <StatCard
          label={t('dashboard.activeCheckPosts')}
          value={s?.active_check_posts ?? '—'}
          icon={ShieldCheck}
          tone="green"
          onClick={() => onNavigate('checkposts')}
        />
        <StatCard
          label={t('dashboard.nearCheckPosts')}
          value={s?.vehicles_near_check_posts ?? '—'}
          icon={MapPin}
          tone="amber"
          onClick={() => onNavigate('tracking')}
        />
        <StatCard
          label={t('dashboard.totalAlerts')}
          value={s?.total_alerts ?? '—'}
          sublabel={s ? t('dashboard.activeAlertsSub', { count: s.active_alerts }) : undefined}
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
                {t('dashboard.mapHeading')}
              </h2>
              <p className="text-[11px] text-slate-500">
                {t('dashboard.mapSub')}
              </p>
            </div>
            <button
              onClick={() => onNavigate('tracking')}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition whitespace-nowrap"
            >
              {t('dashboard.openFullTracking')}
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
                {t('dashboard.suspiciousSpotlight', { count: suspiciousVehicles.length })}
              </div>
              <button
                onClick={() => onNavigate('suspicious')}
                className="text-[11px] font-semibold underline hover:text-red-100 whitespace-nowrap"
              >
                {t('common.viewAll')}
              </button>
            </div>
            <div className="p-3 space-y-2 max-h-[210px] overflow-y-auto">
              {suspiciousVehicles.length === 0 ? (
                <div className="text-xs text-slate-500 p-3 text-center">
                  {t('dashboard.noSuspicious')}
                </div>
              ) : (
                suspiciousVehicles.map((v) => (
                  <button
                    key={v.id}
                    onClick={() => onInspectVehicle(v.id)}
                    className="w-full text-left rounded-xl border border-red-200 bg-red-50/70 hover:bg-red-100 p-2.5 transition"
                  >
                    <div className="flex items-center justify-between text-xs font-extrabold text-red-900">
                      <span>{v.id} • {v.registration_number} ({tCategory(t, v.category)})</span>
                      <span className="font-mono text-[10px] text-red-700">{v.speed_kmh.toFixed(0)} {t('common.kmh')}</span>
                    </div>
                    <p className="text-[11px] text-red-800 mt-1 line-clamp-2">{v.flag_reason}</p>
                    <div className="text-[10px] text-red-700/80 mt-1 font-semibold">
                      {t('dashboard.nearCp', { cp: v.nearest_check_post_id, dist: v.distance_to_cp_km.toFixed(2) })}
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
                {t('dashboard.recentAlerts')}
              </div>
              <button
                onClick={() => onNavigate('alerts')}
                className="text-[11px] font-semibold text-sky-300 hover:underline whitespace-nowrap"
              >
                {t('dashboard.alertCenter')}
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
              {t('dashboard.chartCategory')}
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
              {t('dashboard.chartRisk')}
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
              {t('dashboard.chartCoverage')}
            </h3>
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dash.charts.check_post_counts}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="assigned" name={t('dashboard.nearest')} fill="#0f766e" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="nearby" name={t('dashboard.inRadius')} fill="#f59e0b" radius={[4, 4, 0, 0]} />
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
            {t('dashboard.activePostsHeading', { count: checkPosts.length })}
          </h3>
          <button
            onClick={() => onNavigate('checkposts')}
            className="text-xs font-bold text-teal-700 hover:underline whitespace-nowrap"
          >
            {t('dashboard.manageStations')}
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
                  {tCheckPostStatus(t, cp.status)}
                </span>
              </div>
              <div className="text-xs font-bold text-navy-900 mt-1 truncate">{cp.name}</div>
              <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                {cp.officer?.name || t('common.unassigned')}
              </div>
              <div className="mt-2 flex items-center justify-between text-[10px] font-semibold">
                <span className="text-slate-600">{t('dashboard.nearbyCount', { count: cp.nearby_vehicles_count })}</span>
                {cp.nearby_suspicious_count > 0 && (
                  <span className="text-red-600 font-bold">{t('dashboard.suspiciousCountLabel', { count: cp.nearby_suspicious_count })}</span>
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
                {t('dashboard.seizureOverviewHeading')}
              </h3>
              <p className="text-[11px] text-slate-500">{t('dashboard.seizureOverviewSub')}</p>
            </div>
            <button onClick={() => onNavigate('seizures')} className="px-3 py-1 rounded-lg bg-navy-900 text-white text-[11px] font-bold">
              {t('dashboard.openSeizureQueue')}
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-center">
            {[
              [t('dashboard.pendingDocVerifications'), dash.seizure_summary.pending_doc_verifications, 'bg-blue-50 border-blue-200 text-blue-800'],
              [t('dashboard.goodsInspections'), dash.seizure_summary.total_goods_inspections, 'bg-slate-50 border-slate-200 text-navy-900'],
              [t('dashboard.supervisorApprovals'), dash.seizure_summary.supervisor_review, 'bg-amber-50 border-amber-200 text-amber-800'],
              [t('dashboard.temporarilySeized'), dash.seizure_summary.temp_seized, 'bg-red-50 border-red-200 text-red-700'],
              [t('dashboard.releasedClosed'), dash.seizure_summary.released_closed, 'bg-emerald-50 border-emerald-200 text-emerald-800'],
              [t('dashboard.openIncidents'), dash.seizure_summary.open_incidents, 'bg-orange-50 border-orange-200 text-orange-800'],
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
                {t('dashboard.fieldOpsHeading')}
              </h3>
              <p className="text-[11px] text-slate-500">
                {t('dashboard.fieldOpsSub')}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => onNavigate('fo_add_vehicle')}
                className="px-3 py-1 rounded-lg bg-teal-700 text-white text-[11px] font-bold"
              >
                {t('dashboard.addVehicleBtn')}
              </button>
              <button
                onClick={() => onNavigate('fo_add_checkpost')}
                className="px-3 py-1 rounded-lg bg-navy-900 text-white text-[11px] font-bold"
              >
                {t('dashboard.addCheckPostBtn')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5 text-center">
            {[
              [t('dashboard.newVehiclesToday'), dash.field_ops.new_vehicles_today, 'text-teal-700 bg-teal-50 border-teal-200'],
              [t('dashboard.newCheckPosts'), dash.field_ops.new_check_posts_added, 'text-blue-700 bg-blue-50 border-blue-200'],
              [t('dashboard.inspectionsCreated'), dash.field_ops.new_inspections_created, 'text-indigo-700 bg-indigo-50 border-indigo-200'],
              [t('dashboard.evidenceUploaded'), dash.field_ops.new_evidence_uploaded, 'text-purple-700 bg-purple-50 border-purple-200'],
              [t('dashboard.suspiciousIdentified'), dash.field_ops.suspicious_identified, 'text-red-700 bg-red-50 border-red-200'],
              [t('dashboard.awaitingReview'), dash.field_ops.awaiting_review, 'text-amber-700 bg-amber-50 border-amber-200'],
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
                <span>{t('dashboard.recentlyAddedVehicles')}</span>
                <button onClick={() => onNavigate('fo_new_vehicles')} className="text-blue-700 hover:underline">
                  {t('common.viewAll')}
                </button>
              </div>
              {dash.field_ops.recent_vehicles.length === 0 ? (
                <div className="p-4 text-center text-slate-400">{t('dashboard.noFieldVehicles')}</div>
              ) : (
                <table className="w-full text-left">
                  <tbody className="divide-y divide-slate-100">
                    {dash.field_ops.recent_vehicles.slice(0, 5).map((v) => (
                      <tr key={v.id} onClick={() => onInspectVehicle(v.id)} className="hover:bg-blue-50/40 cursor-pointer">
                        <td className="px-3 py-2 font-bold text-navy-900">{v.id}</td>
                        <td className="px-3 py-2 font-mono">{v.registration_number}</td>
                        <td className="px-3 py-2">{tCategory(t, v.category)}</td>
                        <td className="px-3 py-2 font-bold text-teal-800">{tRiskStatus(t, v.risk_status)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 font-bold text-navy-900 flex justify-between">
                <span>{t('dashboard.recentlyAddedCheckPosts')}</span>
                <button onClick={() => onNavigate('fo_new_checkposts')} className="text-blue-700 hover:underline">
                  {t('common.viewAll')}
                </button>
              </div>
              {dash.field_ops.recent_check_posts.length === 0 ? (
                <div className="p-4 text-center text-slate-400">{t('dashboard.noNewCheckPosts')}</div>
              ) : (
                <table className="w-full text-left">
                  <tbody className="divide-y divide-slate-100">
                    {dash.field_ops.recent_check_posts.slice(0, 5).map((cp) => (
                      <tr key={cp.id} onClick={() => onInspectCheckPost(cp.id)} className="hover:bg-teal-50/40 cursor-pointer">
                        <td className="px-3 py-2 font-mono font-bold text-teal-800">{cp.id}</td>
                        <td className="px-3 py-2 font-semibold">{cp.name}</td>
                        <td className="px-3 py-2 text-slate-500">{cp.officer?.name || '—'}</td>
                        <td className="px-3 py-2 font-bold">{tCheckPostStatus(t, cp.status)}</td>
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
