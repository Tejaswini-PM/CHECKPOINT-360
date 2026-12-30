import React from 'react';
import { useTranslation } from 'react-i18next';
import { Database, Radio, RotateCcw, Settings, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTracking } from '../context/TrackingContext';
import { tRole } from '../i18n/helpers';

export const SettingsPage: React.FC = () => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { simulation, wsConnected, startSim, pauseSim, resetSim, setSimSpeed, routes } =
    useTracking();

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4 max-w-4xl">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <Settings className="w-5 h-5 text-blue-700" />
          <h2 className="text-base font-extrabold text-navy-900">{t('admin.settingsTitle')}</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
            <div className="font-extrabold text-navy-900 flex items-center gap-2">
              <Radio className="w-4 h-4 text-emerald-600" /> {t('admin.gpsEngine')}
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">{t('admin.wsStatus')}</span>
              <strong className={wsConnected ? 'text-emerald-700' : 'text-red-600'}>
                {wsConnected ? t('admin.connected') : t('admin.disconnected')}
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">{t('admin.defaultInterval')}</span>
              <strong className="font-mono">{simulation.interval_seconds} {t('common.seconds')}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">{t('admin.speedMultiplier')}</span>
              <strong className="font-mono">{simulation.speed_multiplier}x</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">{t('admin.completedTicks')}</span>
              <strong className="font-mono">{simulation.tick_count}</strong>
            </div>
            <div className="pt-2 flex flex-wrap gap-2">
              <button
                onClick={simulation.running ? pauseSim : startSim}
                className="px-3 py-1.5 rounded-lg bg-navy-900 text-white font-bold"
              >
                {simulation.running ? t('admin.pauseSim') : t('admin.resumeSim')}
              </button>
              {[1, 2, 4].map((m) => (
                <button
                  key={m}
                  onClick={() => setSimSpeed(m)}
                  className={`px-2.5 py-1.5 rounded-lg border font-bold ${
                    simulation.speed_multiplier === m
                      ? 'bg-blue-600 text-white border-blue-700'
                      : 'bg-white border-slate-300 text-slate-700'
                  }`}
                >
                  {m}x
                </button>
              ))}
              <button
                onClick={resetSim}
                className="px-3 py-1.5 rounded-lg border border-red-300 bg-red-50 text-red-700 font-bold flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" /> {t('tracking.resetDemo')}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
            <div className="font-extrabold text-navy-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-700" /> {t('admin.activeProfile')}
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">{t('common.officer')}</span>
              <strong className="text-navy-900">{user?.full_name}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">{t('login.username')}</span>
              <strong className="font-mono">{user?.username}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">{t('common.role')}</span>
              <strong className="text-blue-700">{tRole(t, user?.role) || user?.role_display}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">{t('admin.station')}</span>
              <strong>{user?.station}</strong>
            </div>
            <div className="pt-2 text-[11px] text-slate-500 italic">
              {t('admin.roleNote')}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 p-4 text-xs space-y-2">
          <div className="font-extrabold text-navy-900 flex items-center gap-2">
            <Database className="w-4 h-4 text-teal-700" /> {t('admin.roadGeometry', { count: routes.length })}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {routes.map((r) => (
              <div key={r.id} className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                <div className="flex items-center gap-2 font-bold text-navy-900">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: r.color }} />
                  {r.direction_label} — {r.highway}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {r.destination_name} • {r.distance_km} {t('common.km')} • {t('admin.sourceLabel')}{' '}
                  <strong className={r.geometry_source === 'osrm_osm' ? 'text-emerald-700' : 'text-amber-700'}>
                    {r.geometry_source === 'osrm_osm' ? t('admin.osmSource') : t('admin.fallbackSource')}
                  </strong>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
