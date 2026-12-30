import React from 'react';
import { FilePlus2, MapPin, Shield, ShieldOff, ShieldPlus } from 'lucide-react';
import { api, formatDateTimeIST } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTracking } from '../context/TrackingContext';
import type { NavPage } from '../types';

export const NewlyRegisteredVehiclesPage: React.FC<{
  onInspectVehicle: (id: string) => void;
  onNavigate: (page: NavPage) => void;
}> = ({ onInspectVehicle, onNavigate }) => {
  const { vehicles } = useTracking();
  const fieldVehicles = vehicles
    .filter((v) => v.registered_source === 'FIELD_ENTRY')
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-navy-900">
            Newly Registered Vehicles ({fieldVehicles.length})
          </h2>
          <p className="text-xs text-slate-500">
            Vehicles added by check-post officers via Field Operations (excludes original 20 demo seed vehicles).
          </p>
        </div>
        <button
          onClick={() => onNavigate('fo_add_vehicle')}
          className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center gap-1.5"
        >
          <FilePlus2 className="w-4 h-4" /> Add New Vehicle
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3 font-bold">Vehicle ID</th>
                <th className="px-4 py-3 font-bold">Registration</th>
                <th className="px-4 py-3 font-bold">Category</th>
                <th className="px-4 py-3 font-bold">Driver</th>
                <th className="px-4 py-3 font-bold">Inspection ID</th>
                <th className="px-4 py-3 font-bold">Tracking Mode</th>
                <th className="px-4 py-3 font-bold">Risk Status</th>
                <th className="px-4 py-3 font-bold">Registered</th>
                <th className="px-4 py-3 font-bold text-right">Map</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {fieldVehicles.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                    No field-registered vehicles yet. Click &ldquo;Add New Vehicle&rdquo; to register VH-021.
                  </td>
                </tr>
              ) : (
                fieldVehicles.map((v) => (
                  <tr key={v.id} className="hover:bg-blue-50/40">
                    <td className="px-4 py-2.5 font-extrabold text-navy-900">{v.id}</td>
                    <td className="px-4 py-2.5 font-mono font-bold">{v.registration_number}</td>
                    <td className="px-4 py-2.5">{v.category}</td>
                    <td className="px-4 py-2.5 text-slate-600">{v.driver_name || '—'}</td>
                    <td className="px-4 py-2.5 font-mono text-blue-700 font-semibold">
                      {v.inspection_id_latest || '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${v.join_live_sim ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-700'}`}>
                        {v.join_live_sim ? 'Live 10s Sim' : 'Stationary GPS'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          v.risk_status === 'SUSPICIOUS'
                            ? 'bg-red-100 text-red-700'
                            : v.risk_status === 'UNDER_REVIEW'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {v.risk_status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">
                      {formatDateTimeIST(v.created_at)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        onClick={() => onInspectVehicle(v.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-navy-900 text-white text-[11px] font-bold"
                      >
                        <MapPin className="w-3 h-3" /> Locate
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export const NewlyRegisteredCheckPostsPage: React.FC<{
  onInspectCheckPost: (id: string) => void;
  onNavigate: (page: NavPage) => void;
}> = ({ onInspectCheckPost, onNavigate }) => {
  const { isAdmin } = useAuth();
  const { checkPosts, refreshAll } = useTracking();
  const fieldCps = checkPosts
    .filter((cp) => cp.registered_source === 'FIELD_ENTRY')
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));

  const toggleStatus = async (id: string, current: string) => {
    const next = current === 'INACTIVE' ? 'ACTIVE' : 'INACTIVE';
    await api.updateCheckPost(id, { status: next });
    await refreshAll();
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-navy-900">
            Newly Registered Check Posts ({fieldCps.length})
          </h2>
          <p className="text-xs text-slate-500">
            Stations added through Field Operations. Historical check-post records are never deleted — admins can toggle Active/Inactive status.
          </p>
        </div>
        <button
          onClick={() => onNavigate('fo_add_checkpost')}
          className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center gap-1.5"
        >
          <ShieldPlus className="w-4 h-4" /> Add New Check Post
        </button>
      </div>

      {fieldCps.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
          No new check posts registered yet. Use &ldquo;Add New Check Post&rdquo; to add CP-08.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {fieldCps.map((cp) => (
            <div key={cp.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className={`px-4 py-2.5 text-white flex items-center justify-between ${cp.status === 'INACTIVE' ? 'bg-slate-600' : 'bg-teal-800'}`}>
                <span className="font-mono font-extrabold text-sm flex items-center gap-1.5">
                  <Shield className="w-4 h-4" /> {cp.id}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white/20 text-[10px] font-bold">{cp.status}</span>
              </div>
              <div className="p-4 text-xs space-y-2">
                <div className="font-extrabold text-navy-900 text-sm">{cp.name}</div>
                <div className="text-slate-600">{cp.address || cp.location_desc}</div>
                <div className="text-slate-500">
                  {cp.district}, {cp.state} • {cp.police_station}
                </div>
                <div className="font-mono text-[11px] text-slate-500">
                  Officer: <strong className="text-navy-900">{cp.officer?.name}</strong> ({cp.officer?.designation})
                </div>
                <div className="font-mono text-[11px] text-slate-500">
                  GPS: {cp.latitude.toFixed(5)}, {cp.longitude.toFixed(5)}
                </div>
                <div className="text-[10px] text-slate-400">
                  Added: {formatDateTimeIST(cp.created_at)} by {cp.registered_by}
                </div>
                <div className="flex gap-2 pt-2">
                  <button
                    onClick={() => onInspectCheckPost(cp.id)}
                    className="flex-1 py-1.5 rounded-lg bg-navy-900 text-white font-bold text-[11px] flex items-center justify-center gap-1"
                  >
                    <MapPin className="w-3 h-3" /> View on Map
                  </button>
                  {isAdmin && (
                    <button
                      onClick={() => toggleStatus(cp.id, cp.status)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-[11px] flex items-center gap-1"
                    >
                      <ShieldOff className="w-3 h-3" /> {cp.status === 'INACTIVE' ? 'Activate' : 'Deactivate'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
