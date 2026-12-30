import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapPin, Phone, Shield, ShieldPlus, UserCheck } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTracking } from '../context/TrackingContext';
import { tCheckPostStatus } from '../i18n/helpers';
import { GisMap } from '../components/GisMap';
import { AddCheckPostModal } from '../components/AddCheckPostModal';

interface CheckPostsPageProps {
  onInspectCheckPost: (id: string) => void;
}

export const CheckPostsPage: React.FC<CheckPostsPageProps> = ({ onInspectCheckPost }) => {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const { vehicles, previousVehiclesRef, lastUpdateEpoch, routes, checkPosts, simulation, refreshAll } =
    useTracking();
  const [showAdd, setShowAdd] = useState(false);
  const [pickMode, setPickMode] = useState(false);
  const [pickedCoords, setPickedCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [editingRadiusId, setEditingRadiusId] = useState<string | null>(null);
  const [radiusInput, setRadiusInput] = useState('3.0');

  const handleSaveRadius = async (id: string) => {
    const val = parseFloat(radiusInput);
    if (isNaN(val) || val < 0.5 || val > 15) return;
    await api.updateCheckPost(id, { proximity_radius_km: val });
    setEditingRadiusId(null);
    await refreshAll();
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-navy-900">
            {t('checkposts.title', { count: checkPosts.length })}
          </h2>
          <p className="text-xs text-slate-500">
            {t('checkposts.sub')}
          </p>
        </div>
        {isAdmin && (
          <button
            onClick={() => {
              setShowAdd((s) => !s);
              setPickMode(!showAdd);
            }}
            className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center gap-2 shadow-sm"
          >
            <ShieldPlus className="w-4 h-4" />
            {showAdd
              ? t('checkposts.closeCreator')
              : t('checkposts.addCheckPostBtn', { id: `CP-${String(checkPosts.length + 1).padStart(2, '0')}` })}
          </button>
        )}
      </div>

      {/* Add Check Post interactive GIS Map Picker */}
      {showAdd && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 bg-teal-50/60 border border-teal-200 rounded-2xl p-3">
          <div className="lg:col-span-7 h-[420px]">
            <GisMap
              vehicles={vehicles}
              previousVehiclesRef={previousVehiclesRef}
              lastUpdateEpoch={lastUpdateEpoch}
              intervalSeconds={simulation.interval_seconds}
              routes={routes}
              checkPosts={checkPosts}
              selectedVehicleId={null}
              selectedCheckPostId={null}
              onSelectVehicle={() => {}}
              onSelectCheckPost={onInspectCheckPost}
              pickCoordMode={pickMode}
              pickedCoords={pickedCoords}
              onPickCoords={(lat, lon) => setPickedCoords({ lat, lon })}
              compact
            />
          </div>
          <div className="lg:col-span-5 flex items-start justify-center">
            <AddCheckPostModal
              existingCount={checkPosts.length}
              pickedCoords={pickedCoords}
              pickMode={pickMode}
              onTogglePickMode={setPickMode}
              onClose={() => {
                setShowAdd(false);
                setPickMode(false);
                setPickedCoords(null);
              }}
              onCreated={async (cpId) => {
                setShowAdd(false);
                setPickMode(false);
                setPickedCoords(null);
                await refreshAll();
                onInspectCheckPost(cpId);
              }}
            />
          </div>
        </div>
      )}

      {/* Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {checkPosts.map((cp) => (
          <div
            key={cp.id}
            className="bg-white rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition overflow-hidden flex flex-col"
          >
            <div className="px-4 py-3 bg-navy-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 font-extrabold text-sm">
                <Shield className="w-4 h-4 text-teal-400" />
                {cp.id}
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  cp.status === 'ACTIVE'
                    ? 'bg-emerald-500 text-white'
                    : cp.status === 'INCIDENT'
                    ? 'bg-red-600 text-white'
                    : 'bg-slate-500 text-white'
                }`}
              >
                {tCheckPostStatus(t, cp.status)}
              </span>
            </div>
            <div className="p-4 flex-1 flex flex-col gap-2.5 text-xs">
              <div>
                <div className="font-extrabold text-navy-900 text-sm">{cp.name}</div>
                <div className="text-slate-500 text-[11px]">{cp.location_desc}</div>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                <div className="flex items-center gap-1.5 text-slate-700">
                  <UserCheck className="w-3.5 h-3.5 text-teal-700 flex-shrink-0" />
                  <span className="truncate font-semibold">{cp.officer?.name || t('common.unassigned')}</span>
                </div>
                <div className="flex items-center gap-1.5 text-slate-600 font-mono">
                  <Phone className="w-3 h-3 text-slate-400 flex-shrink-0" />
                  <span className="truncate">{cp.contact_number}</span>
                </div>
              </div>
              <div className="text-[11px] text-slate-500 font-mono">
                {t('topbar.gpsLabel')}: {cp.latitude.toFixed(5)}, {cp.longitude.toFixed(5)}
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                <div className="rounded-lg bg-slate-50 border border-slate-200 py-1.5">
                  <div className="font-mono font-extrabold text-navy-900">{cp.nearby_vehicles_count}</div>
                  <div className="text-[9px] text-slate-500 uppercase font-bold">{t('common.nearby')}</div>
                </div>
                <div className="rounded-lg bg-red-50 border border-red-200 py-1.5">
                  <div className="font-mono font-extrabold text-red-600">{cp.nearby_suspicious_count}</div>
                  <div className="text-[9px] text-red-700 uppercase font-bold">{t('enums.risk.SUSPICIOUS')}</div>
                </div>
                <div className="rounded-lg bg-teal-50 border border-teal-200 py-1.5">
                  <div className="font-mono font-extrabold text-teal-800">{cp.proximity_radius_km} {t('common.km')}</div>
                  <div className="text-[9px] text-teal-700 uppercase font-bold">{t('common.radius')}</div>
                </div>
              </div>

              {editingRadiusId === cp.id && (
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="15"
                    value={radiusInput}
                    onChange={(e) => setRadiusInput(e.target.value)}
                    className="w-20 rounded-lg border border-slate-300 px-2 py-1 font-mono"
                  />
                  <button
                    onClick={() => handleSaveRadius(cp.id)}
                    className="px-2.5 py-1 rounded-lg bg-teal-700 text-white font-bold text-[11px]"
                  >
                    {t('checkposts.saveKm')}
                  </button>
                  <button
                    onClick={() => setEditingRadiusId(null)}
                    className="text-[11px] text-slate-500"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              )}

              <div className="mt-auto pt-2 flex items-center gap-2">
                <button
                  onClick={() => onInspectCheckPost(cp.id)}
                  className="flex-1 px-3 py-1.5 rounded-lg bg-navy-900 hover:bg-blue-700 text-white font-bold flex items-center justify-center gap-1.5 text-[11px]"
                >
                  <MapPin className="w-3.5 h-3.5" /> {t('checkposts.viewOnMap')}
                </button>
                {isAdmin && (
                  <button
                    onClick={() => {
                      setEditingRadiusId(cp.id);
                      setRadiusInput(String(cp.proximity_radius_km));
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-[11px]"
                  >
                    {t('checkposts.setRadius')}
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
