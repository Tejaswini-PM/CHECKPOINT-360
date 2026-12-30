import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Car, MapPin, Phone, Shield, UserCheck, X } from 'lucide-react';
import { api, formatDateTimeIST } from '../api/client';
import { tCategory, tCheckPostStatus } from '../i18n/helpers';
import type { AlertItem, CheckPost, TrackingEvent, Vehicle } from '../types';

interface CheckPostDetailPanelProps {
  checkPostId: string;
  liveCheckPost?: CheckPost;
  onClose: () => void;
  onSelectVehicle: (vehicleId: string) => void;
}

type TabKey = 'station' | 'nearby' | 'suspicious' | 'officer' | 'history';

export const CheckPostDetailPanel: React.FC<CheckPostDetailPanelProps> = ({
  checkPostId,
  liveCheckPost,
  onClose,
  onSelectVehicle,
}) => {
  const { t } = useTranslation();
  const [tab, setTab] = useState<TabKey>('station');
  const [data, setData] = useState<{
    check_post: CheckPost;
    nearby_vehicles: (Vehicle & { distance_from_this_cp_km: number })[];
    suspicious_vehicles: (Vehicle & { distance_from_this_cp_km: number })[];
    alerts: AlertItem[];
    activity_history: TrackingEvent[];
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .getCheckPostVehicles(checkPostId)
      .then((res) => setData(res))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [checkPostId, liveCheckPost?.nearby_vehicles_count]);

  const cp = liveCheckPost || data?.check_post;
  if (!cp) return null;

  const statusBadge =
    cp.status === 'ACTIVE'
      ? 'bg-emerald-500 text-white'
      : cp.status === 'INCIDENT'
      ? 'bg-red-600 text-white'
      : 'bg-slate-500 text-white';

  return (
    <div className="flex flex-col h-full bg-white">
      <div className="px-4 py-3.5 bg-teal-900 text-white border-b border-teal-800 flex items-start justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-11 w-11 rounded-xl bg-teal-700 border border-teal-400/40 flex items-center justify-center flex-shrink-0">
            <Shield className="w-6 h-6 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-sm">{cp.id}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusBadge}`}>
                {tCheckPostStatus(t, cp.status)}
              </span>
            </div>
            <div className="text-xs font-semibold text-teal-100 truncate">{cp.name}</div>
            <div className="text-[10px] text-teal-200/75 truncate">{cp.police_station}</div>
          </div>
        </div>
        <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10 text-teal-100">
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Quick stat strip */}
      <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50 text-center">
        <div className="py-2 border-r border-slate-200">
          <div className="text-lg font-extrabold font-mono text-navy-900">
            {cp.nearby_vehicles_count}
          </div>
          <div className="text-[10px] text-slate-500 font-semibold">{t('common.nearby')}</div>
        </div>
        <div className="py-2 border-r border-slate-200">
          <div className="text-lg font-extrabold font-mono text-red-600">
            {cp.nearby_suspicious_count}
          </div>
          <div className="text-[10px] text-slate-500 font-semibold">{t('enums.risk.SUSPICIOUS')}</div>
        </div>
        <div className="py-2">
          <div className="text-lg font-extrabold font-mono text-teal-700">
            {cp.proximity_radius_km} {t('common.km')}
          </div>
          <div className="text-[10px] text-slate-500 font-semibold">{t('common.radius')}</div>
        </div>
      </div>

      {/* Tab buttons matching prompt requirements */}
      <div className="flex overflow-x-auto border-b border-slate-200 bg-white px-2 pt-2 gap-1">
        {(
          [
            ['station', t('checkposts.tabStation')],
            ['nearby', t('checkposts.tabNearby')],
            ['suspicious', t('checkposts.tabSuspicious')],
            ['officer', t('checkposts.tabOfficer')],
            ['history', t('checkposts.tabHistory')],
          ] as [TabKey, string][]
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`px-2.5 py-1.5 text-[11px] font-bold rounded-t-lg border-b-2 whitespace-nowrap transition ${
              tab === k
                ? 'border-teal-700 text-teal-800 bg-teal-50/70'
                : 'border-transparent text-slate-500 hover:text-navy-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4 text-xs space-y-3">
        {tab === 'station' && (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{t('checkposts.location')}</span>
                <span className="font-semibold text-navy-900 text-right">{cp.location_desc}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{t('common.corridor')}</span>
                <span className="font-semibold text-blue-700 text-right">{cp.corridor_label || '—'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{t('common.coordinates')}</span>
                <span className="font-mono font-semibold text-navy-900">
                  {cp.latitude.toFixed(5)}, {cp.longitude.toFixed(5)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{t('common.contact')}</span>
                <span className="font-mono font-semibold text-navy-900">{cp.contact_number}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{t('checkposts.lastActivity')}</span>
                <span className="text-slate-700">{formatDateTimeIST(cp.last_activity)}</span>
              </div>
            </div>
            <div className="rounded-lg bg-blue-50 border border-blue-200 p-2.5 text-[11px] text-blue-900">
              <MapPin className="w-3.5 h-3.5 inline mr-1 text-blue-700" />
              {t('checkposts.demoDisclaimer')}
            </div>
            {data && data.alerts.length > 0 && (
              <div>
                <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-2">
                  {t('checkposts.recentStationAlerts')}
                </h4>
                <div className="space-y-1.5">
                  {data.alerts.slice(0, 5).map((a) => (
                    <div key={a.id} className="rounded-lg border border-slate-200 p-2 text-[11px]">
                      <div className="font-bold text-navy-900">{a.title}</div>
                      <div className="text-slate-600 mt-0.5">{a.reason}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'officer' && (
          <div className="rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 rounded-xl bg-navy-900 text-sky-300 flex items-center justify-center">
                <UserCheck className="w-6 h-6" />
              </div>
              <div>
                <div className="text-sm font-extrabold text-navy-900">
                  {cp.officer?.name || t('common.unassigned')}
                </div>
                <div className="text-xs font-semibold text-teal-700">
                  {cp.officer?.designation || t('roles.checkPostOfficer')}
                </div>
              </div>
            </div>
            <div className="pt-2 border-t border-slate-100 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">{t('checkposts.officerCode')}</span>
                <span className="font-mono font-semibold">{cp.officer?.officer_code || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{t('common.policeStation')}</span>
                <span className="font-semibold text-right">{cp.police_station}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500">{t('common.contact')}</span>
                <span className="font-mono font-semibold flex items-center gap-1">
                  <Phone className="w-3 h-3 text-teal-700" /> {cp.contact_number}
                </span>
              </div>
            </div>
            <div className="text-[10px] text-slate-400 italic">{t('checkposts.syntheticNote')}</div>
          </div>
        )}

        {tab === 'nearby' && (
          <div className="space-y-2">
            {loading ? (
              <div className="text-slate-400">{t('checkposts.checkingRadius')}</div>
            ) : data && data.nearby_vehicles.length > 0 ? (
              data.nearby_vehicles.map((v) => (
                <button
                  key={v.id}
                  onClick={() => onSelectVehicle(v.id)}
                  className="w-full text-left rounded-xl border border-slate-200 hover:border-blue-400 p-2.5 flex items-center justify-between gap-2 transition"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Car
                      className={`w-4 h-4 flex-shrink-0 ${
                        v.risk_status === 'SUSPICIOUS' ? 'text-red-600' : 'text-emerald-600'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="font-bold text-navy-900 truncate">
                        {v.id} • {v.registration_number}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {tCategory(t, v.category)} • {v.speed_kmh.toFixed(1)} {t('common.kmh')}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono font-bold text-teal-800 text-[11px] flex-shrink-0">
                    {v.distance_from_this_cp_km.toFixed(2)} {t('common.km')}
                  </span>
                </button>
              ))
            ) : (
              <div className="rounded-lg bg-slate-50 border border-dashed border-slate-200 p-4 text-center text-slate-500">
                {t('checkposts.noNearbyVehicles', { km: cp.proximity_radius_km })}
              </div>
            )}
          </div>
        )}

        {tab === 'suspicious' && (
          <div className="space-y-2">
            {data && data.suspicious_vehicles.length > 0 ? (
              data.suspicious_vehicles.map((v) => (
                <button
                  key={v.id}
                  onClick={() => onSelectVehicle(v.id)}
                  className="w-full text-left rounded-xl border border-red-300 bg-red-50 hover:bg-red-100 p-2.5 transition"
                >
                  <div className="flex items-center justify-between font-bold text-red-800">
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4" /> {v.id} • {v.registration_number}
                    </span>
                    <span className="font-mono">{v.distance_from_this_cp_km.toFixed(2)} {t('common.km')}</span>
                  </div>
                  <div className="text-[11px] text-red-900 mt-1">{v.flag_reason}</div>
                </button>
              ))
            ) : (
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-4 text-center text-emerald-800">
                {t('checkposts.noSuspNearby')}
              </div>
            )}
          </div>
        )}

        {tab === 'history' && (
          <div className="space-y-1.5">
            {data && data.activity_history.length > 0 ? (
              data.activity_history.map((ev) => (
                <div key={ev.id} className="rounded-lg border border-slate-200 p-2.5">
                  <div className="font-bold text-navy-900">{ev.title}</div>
                  <div className="text-slate-600 mt-0.5">{ev.description}</div>
                  <div className="text-[10px] text-slate-400 mt-1">{formatDateTimeIST(ev.created_at)}</div>
                </div>
              ))
            ) : (
              <div className="text-slate-400">{t('checkposts.noActivity')}</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
