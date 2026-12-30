import React, { useMemo, useState } from 'react';
import { Bell, Check, CheckCheck, MapPin } from 'lucide-react';
import { api, formatDateTimeIST } from '../api/client';
import { useTracking } from '../context/TrackingContext';

interface AlertsPageProps {
  onInspectVehicle: (vehicleId: string) => void;
}

export const AlertsPage: React.FC<AlertsPageProps> = ({ onInspectVehicle }) => {
  const { alerts, refreshAll } = useTracking();
  const [sevFilter, setSevFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filtered = useMemo(() => {
    return alerts.filter((a) => {
      if (sevFilter !== 'ALL' && a.severity !== sevFilter) return false;
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      return true;
    });
  }, [alerts, sevFilter, statusFilter]);

  const handleAction = async (id: string, resolve: boolean) => {
    await api.acknowledgeAlert(id, resolve);
    await refreshAll();
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Bell className="w-5 h-5 text-amber-600" />
          <div>
            <h2 className="text-base font-extrabold text-navy-900">
              Alerts &amp; Notifications Center ({filtered.length})
            </h2>
            <p className="text-xs text-slate-500">
              Real-time backend alerts: suspicious flags, check-post proximity entries, discrepancies, and updates
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={sevFilter}
            onChange={(e) => setSevFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
          >
            <option value="ALL">All Severities</option>
            <option value="CRITICAL">Critical (Red)</option>
            <option value="WARNING">Warning (Amber)</option>
            <option value="INFO">Info (Blue)</option>
            <option value="RESOLVED">Resolved (Green)</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
          >
            <option value="ALL">All States</option>
            <option value="ACTIVE">Active</option>
            <option value="ACKNOWLEDGED">Acknowledged</option>
            <option value="RESOLVED">Resolved</option>
          </select>
        </div>
      </div>

      <div className="space-y-2.5">
        {filtered.map((a) => {
          const border =
            a.severity === 'CRITICAL'
              ? 'border-red-300 bg-red-50/50'
              : a.severity === 'WARNING'
              ? 'border-amber-300 bg-amber-50/50'
              : a.severity === 'RESOLVED'
              ? 'border-emerald-300 bg-emerald-50/50'
              : 'border-blue-200 bg-blue-50/40';
          const pill =
            a.severity === 'CRITICAL'
              ? 'bg-red-600 text-white'
              : a.severity === 'WARNING'
              ? 'bg-amber-500 text-white'
              : a.severity === 'RESOLVED'
              ? 'bg-emerald-600 text-white'
              : 'bg-blue-600 text-white';

          return (
            <div key={a.id} className={`rounded-2xl border p-4 bg-white shadow-sm ${border}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${pill}`}>
                      {a.severity}
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-slate-500">{a.id}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-bold">
                      {a.status}
                    </span>
                  </div>
                  <h3 className="text-sm font-extrabold text-navy-900 mt-1.5">{a.title}</h3>
                  <p className="text-xs text-slate-700 mt-1">{a.reason}</p>
                  <div className="text-[11px] text-slate-500 mt-1.5 flex flex-wrap gap-x-3">
                    <span>Time: {formatDateTimeIST(a.created_at)}</span>
                    {a.vehicle_id && <span>Vehicle: <strong>{a.vehicle_id}</strong></span>}
                    {a.check_post_id && <span>Check Post: <strong>{a.check_post_id}</strong></span>}
                    {a.acknowledged_by && <span>Handled by: {a.acknowledged_by}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {a.vehicle_id && (
                    <button
                      onClick={() => onInspectVehicle(a.vehicle_id!)}
                      className="px-3 py-1.5 rounded-lg bg-navy-900 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1"
                    >
                      <MapPin className="w-3.5 h-3.5" /> Inspect
                    </button>
                  )}
                  {a.status === 'ACTIVE' && (
                    <button
                      onClick={() => handleAction(a.id, false)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" /> Acknowledge
                    </button>
                  )}
                  {a.status !== 'RESOLVED' && (
                    <button
                      onClick={() => handleAction(a.id, true)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1"
                    >
                      <CheckCheck className="w-3.5 h-3.5" /> Resolve
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
