import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, MapPin, ShieldAlert } from 'lucide-react';
import { api, formatDateTimeIST } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTracking } from '../context/TrackingContext';

interface SuspiciousVehiclesPageProps {
  onInspectVehicle: (vehicleId: string) => void;
}

export const SuspiciousVehiclesPage: React.FC<SuspiciousVehiclesPageProps> = ({
  onInspectVehicle,
}) => {
  const { isAdmin } = useAuth();
  const { vehicles, refreshAll } = useTracking();
  const [clearingId, setClearingId] = useState<string | null>(null);
  const [clearNote, setClearNote] = useState('');
  const [busy, setBusy] = useState(false);

  const flagged = vehicles.filter((v) => v.risk_status !== 'NORMAL');

  const handleStatusUpdate = async (
    id: string,
    nextStatus: 'UNDER_REVIEW' | 'CLEARED' | 'ACTION_RECORDED'
  ) => {
    if (!clearNote.trim()) return;
    setBusy(true);
    try {
      await api.updateRiskStatus(id, { risk_status: nextStatus, reason: clearNote.trim() });
      setClearingId(null);
      setClearNote('');
      await refreshAll();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Unable to update status');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="rounded-2xl bg-gradient-to-r from-red-700 to-navy-900 text-white p-5 shadow-md flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="h-12 w-12 rounded-xl bg-white/15 flex items-center justify-center flex-shrink-0">
            <ShieldAlert className="w-6 h-6 text-red-200" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold tracking-tight">
              Suspicious Vehicles &amp; Supervisory Review Queue ({flagged.length})
            </h2>
            <p className="text-xs text-red-100/90 mt-1 max-w-2xl">
              Explainable rule-based &amp; officer-recorded review flags. A review flag is NOT a determination of guilt — all enforcement decisions remain subject to applicable law and authorized officer verification.
            </p>
          </div>
        </div>
      </div>

      {flagged.length === 0 ? (
        <div className="bg-white rounded-2xl border border-emerald-200 p-10 text-center">
          <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto mb-2" />
          <div className="text-sm font-bold text-navy-900">All 20 vehicles are currently NORMAL</div>
          <div className="text-xs text-slate-500 mt-1">
            Flag any vehicle from Live GIS Tracking to demonstrate the red alert workflow.
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {flagged.map((v) => {
            const isSusp = v.risk_status === 'SUSPICIOUS';
            return (
              <div
                key={v.id}
                className={`rounded-2xl border bg-white shadow-sm overflow-hidden ${
                  isSusp ? 'border-red-300 ring-1 ring-red-100' : 'border-amber-300'
                }`}
              >
                <div
                  className={`px-4 py-3 flex items-center justify-between ${
                    isSusp ? 'bg-red-600 text-white' : 'bg-amber-500 text-white'
                  }`}
                >
                  <div className="flex items-center gap-2 font-extrabold text-sm">
                    <AlertTriangle className="w-4 h-4" />
                    {v.id} • {v.registration_number} ({v.category})
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-white/20 text-[10px] font-bold uppercase">
                    {v.risk_status.replace('_', ' ')}
                  </span>
                </div>
                <div className="p-4 space-y-3 text-xs">
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                    <div className="text-[10px] font-bold uppercase text-slate-500">
                      {isSusp ? 'SUSPICIOUS — AWAITING VERIFICATION' : 'Review Status Reason'}
                    </div>
                    <div className="font-semibold text-navy-900 mt-0.5">{v.flag_reason}</div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-slate-500">Nearest Check Post:</span>{' '}
                      <strong className="text-teal-800">
                        {v.nearest_check_post_id} ({v.distance_to_cp_km.toFixed(2)} km)
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Inspection ID:</span>{' '}
                      <strong className="font-mono text-blue-700">
                        {v.inspection_id_latest || '—'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Speed / Dir:</span>{' '}
                      <strong className="font-mono">
                        {v.speed_kmh.toFixed(1)} km/h {v.compass_dir}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Last Ping:</span>{' '}
                      <strong className="font-mono">{formatDateTimeIST(v.last_updated)}</strong>
                    </div>
                  </div>
                  {v.evidence_notes && (
                    <div className="text-[11px] text-slate-700">
                      <strong>Evidence:</strong> {v.evidence_notes}
                    </div>
                  )}
                  {v.officer_remarks && (
                    <div className="text-[11px] text-slate-600 italic">Remarks: {v.officer_remarks}</div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      onClick={() => onInspectVehicle(v.id)}
                      className="px-3 py-1.5 rounded-lg bg-navy-900 hover:bg-blue-700 text-white font-bold flex items-center gap-1.5"
                    >
                      <MapPin className="w-3.5 h-3.5" /> Track on Live GIS Map
                    </button>
                    <button
                      onClick={() => setClearingId(clearingId === v.id ? null : v.id)}
                      className="px-3 py-1.5 rounded-lg border border-blue-300 bg-blue-50 hover:bg-blue-100 text-blue-800 font-bold flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Update Review Status
                    </button>
                  </div>

                  {clearingId === v.id && (
                    <div className="pt-2 border-t border-slate-200 space-y-2">
                      <input
                        value={clearNote}
                        onChange={(e) => setClearNote(e.target.value)}
                        placeholder="Enter supervisory review / verification note..."
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          disabled={busy || !clearNote.trim()}
                          onClick={() => handleStatusUpdate(v.id, 'UNDER_REVIEW')}
                          className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold disabled:opacity-60"
                        >
                          Under Review
                        </button>
                        {isAdmin && (
                          <>
                            <button
                              disabled={busy || !clearNote.trim()}
                              onClick={() => handleStatusUpdate(v.id, 'CLEARED')}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-60"
                            >
                              Cleared
                            </button>
                            <button
                              disabled={busy || !clearNote.trim()}
                              onClick={() => handleStatusUpdate(v.id, 'ACTION_RECORDED')}
                              className="px-3 py-1.5 rounded-lg bg-navy-900 hover:bg-blue-800 text-white font-bold disabled:opacity-60"
                            >
                              Action Recorded
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
