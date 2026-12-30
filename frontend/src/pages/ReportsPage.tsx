import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BarChart3, Download } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, formatDateTimeIST } from '../api/client';
import { useTracking } from '../context/TrackingContext';
import type { DashboardData } from '../types';

export const ReportsPage: React.FC = () => {
  const { t } = useTranslation();
  const { vehicles, lastUpdateEpoch, checkPosts } = useTracking();
  const [dash, setDash] = useState<DashboardData | null>(null);

  useEffect(() => {
    api.dashboard().then(setDash).catch(console.error);
  }, [lastUpdateEpoch, checkPosts.length]);

  const exportCsv = () => {
    const header = [
      'Vehicle ID',
      'Registration',
      'Category',
      'Origin',
      'Destination',
      'Speed (km/h)',
      'Direction',
      'Latitude',
      'Longitude',
      'Nearest Check Post',
      'Distance (km)',
      'Risk Status',
      'Flag Reason',
    ].join(',');
    const rows = vehicles.map((v) =>
      [
        v.id,
        v.registration_number,
        v.category,
        `"${v.origin}"`,
        `"${v.destination}"`,
        v.speed_kmh,
        v.compass_dir,
        v.latitude,
        v.longitude,
        v.nearest_check_post_id,
        v.distance_to_cp_km,
        v.risk_status,
        `"${(v.flag_reason || '').replace(/"/g, '""')}"`,
      ].join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `checkpoint360_shivamogga_report_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!dash) {
    return <div className="p-6 text-sm text-slate-500">{t('reports.loadingAnalytics')}</div>;
  }

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <BarChart3 className="w-5 h-5 text-blue-700" />
          <div>
            <h2 className="text-base font-extrabold text-navy-900">
              {t('reports.analyticsTitle')}
            </h2>
            <p className="text-xs text-slate-500">
              {t('reports.analyticsSub', {
                vehicles: dash.stats.total_vehicles,
                cps: dash.stats.total_check_posts,
                alerts: dash.stats.total_alerts,
              })}
            </p>
          </div>
        </div>
        <button
          onClick={exportCsv}
          className="px-4 py-2 rounded-xl bg-navy-900 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-2 transition"
        >
          <Download className="w-4 h-4" /> {t('reports.exportCsv')}
        </button>
      </div>

      {/* 6 Required Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
          <h3 className="text-xs font-extrabold text-navy-900 uppercase tracking-wider mb-3">
            {t('reports.chart1')}
          </h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dash.charts.category_distribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" name="Vehicles" fill="#1d4ed8" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
          <h3 className="text-xs font-extrabold text-navy-900 uppercase tracking-wider mb-3">
            {t('reports.chart2')}
          </h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={dash.charts.risk_distribution}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={48}
                  outerRadius={80}
                  paddingAngle={4}
                  label
                >
                  {dash.charts.risk_distribution.map((r) => (
                    <Cell key={r.name} fill={r.color} />
                  ))}
                </Pie>
                <Legend />
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
          <h3 className="text-xs font-extrabold text-navy-900 uppercase tracking-wider mb-3">
            {t('reports.chart3')}
          </h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dash.charts.check_post_counts}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="assigned" name="Nearest Assigned" fill="#0f766e" radius={[4, 4, 0, 0]} />
                <Bar dataKey="nearby" name="Within Radius" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                <Bar dataKey="suspicious" name="Suspicious Nearby" fill="#dc2626" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
          <h3 className="text-xs font-extrabold text-navy-900 uppercase tracking-wider mb-3">
            {t('reports.chart4')}
          </h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dash.charts.movement_over_time}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="avg_speed"
                  name="Avg Speed (km/h)"
                  stroke="#0284c7"
                  fill="#bae6fd"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
          <h3 className="text-xs font-extrabold text-navy-900 uppercase tracking-wider mb-3">
            {t('reports.chart5')}
          </h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dash.charts.alerts_by_category} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="category" width={130} tick={{ fontSize: 10 }} />
                <Tooltip />
                <Bar dataKey="count" name="Alerts" fill="#ea580c" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
          <h3 className="text-xs font-extrabold text-navy-900 uppercase tracking-wider mb-3">
            {t('reports.chart6')}
          </h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dash.charts.proximity_activity}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="check_post" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="events" name="Proximity Events" fill="#7c3aed" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Audit Log */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-navy-900 text-white text-xs font-extrabold uppercase tracking-wider">
          {t('reports.auditLogTitle')}
        </div>
        <div className="overflow-x-auto max-h-72">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2 font-bold">{t('common.time')}</th>
                <th className="px-4 py-2 font-bold">{t('reports.colActor')}</th>
                <th className="px-4 py-2 font-bold">{t('reports.colAction')}</th>
                <th className="px-4 py-2 font-bold">{t('reports.colTarget')}</th>
                <th className="px-4 py-2 font-bold">{t('common.details')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dash.recent_audit_logs.map((log) => (
                <tr key={log.id}>
                  <td className="px-4 py-2 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                    {formatDateTimeIST(log.created_at)}
                  </td>
                  <td className="px-4 py-2 font-bold text-navy-900">{log.actor_username}</td>
                  <td className="px-4 py-2 font-mono text-[11px] text-blue-700">{log.action}</td>
                  <td className="px-4 py-2 font-semibold">{log.entity_id || '—'}</td>
                  <td className="px-4 py-2 text-slate-600">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
