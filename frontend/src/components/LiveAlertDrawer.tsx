import React from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Bell, Check, CheckCheck, Info, X } from 'lucide-react';
import { api, formatTimeIST } from '../api/client';
import { tSeverity } from '../i18n/helpers';
import type { AlertItem } from '../types';

interface LiveAlertDrawerProps {
  alerts: AlertItem[];
  onClose?: () => void;
  onSelectVehicle: (vehicleId: string) => void;
  onRefresh: () => void;
}

const SEV_STYLES: Record<string, { border: string; bg: string; badge: string; icon: React.FC<{ className?: string }> }> = {
  CRITICAL: {
    border: 'border-red-300',
    bg: 'bg-red-50/75',
    badge: 'bg-red-600 text-white',
    icon: AlertTriangle,
  },
  WARNING: {
    border: 'border-amber-300',
    bg: 'bg-amber-50/75',
    badge: 'bg-amber-500 text-white',
    icon: AlertTriangle,
  },
  INFO: {
    border: 'border-blue-200',
    bg: 'bg-blue-50/60',
    badge: 'bg-blue-600 text-white',
    icon: Info,
  },
  RESOLVED: {
    border: 'border-emerald-200',
    bg: 'bg-emerald-50/60',
    badge: 'bg-emerald-600 text-white',
    icon: CheckCheck,
  },
};

export const LiveAlertDrawer: React.FC<LiveAlertDrawerProps> = ({
  alerts,
  onClose,
  onSelectVehicle,
  onRefresh,
}) => {
  const { t } = useTranslation();
  const handleAck = async (id: string, resolve = false) => {
    try {
      await api.acknowledgeAlert(id, resolve);
      onRefresh();
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="flex flex-col h-full bg-white">
      <div className="px-4 py-3 border-b border-slate-200 bg-navy-900 text-white flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-sky-400" />
          <span className="font-extrabold text-sm">{t('alerts.drawerTitle')}</span>
          <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-[10px] font-bold">
            {alerts.filter((a) => a.status === 'ACTIVE').length}
          </span>
        </div>
        {onClose && (
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-white/10 text-slate-300">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {alerts.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">{t('alerts.noAlerts')}</div>
        ) : (
          alerts.map((a) => {
            const st = SEV_STYLES[a.severity] || SEV_STYLES.INFO;
            const Icon = st.icon;
            return (
              <div key={a.id} className={`rounded-xl border p-2.5 text-xs ${st.border} ${st.bg}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Icon className="w-3.5 h-3.5 flex-shrink-0 text-navy-900" />
                    <span className="font-extrabold text-navy-900 truncate">{a.title}</span>
                  </div>
                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold flex-shrink-0 ${st.badge}`}>
                    {tSeverity(t, a.severity)}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-700 leading-relaxed">{a.reason}</p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono text-slate-500">
                    {a.id} • {formatTimeIST(a.created_at)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {a.vehicle_id && (
                      <button
                        onClick={() => onSelectVehicle(a.vehicle_id!)}
                        className="px-2 py-0.5 rounded bg-white border border-slate-300 hover:border-blue-400 text-[10px] font-bold text-blue-700"
                      >
                        {t('alerts.review')}
                      </button>
                    )}
                    {a.status === 'ACTIVE' && (
                      <button
                        onClick={() => handleAck(a.id, false)}
                        className="px-2 py-0.5 rounded bg-navy-900 text-white text-[10px] font-bold flex items-center gap-0.5 hover:bg-navy-800"
                      >
                        <Check className="w-2.5 h-2.5" /> {t('alerts.ackShort')}
                      </button>
                    )}
                    {a.status === 'ACKNOWLEDGED' && (
                      <span className="text-[10px] font-bold text-slate-500">{t('alerts.ackd')}</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
