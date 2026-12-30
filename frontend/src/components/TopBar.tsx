import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bell, CheckCheck, Radio, ShieldCheck, Wifi, WifiOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTracking } from '../context/TrackingContext';
import { api, formatDateTimeIST, formatTimeIST } from '../api/client';
import { isPushSupported, subscribeToWebPush } from '../utils/webPush';
import { getIntlLocale } from '../i18n/i18n';
import { tPriority, tRole } from '../i18n/helpers';
import { BrandLogo } from './BrandLogo';
import { LanguageSwitcher } from './LanguageSwitcher';

interface TopBarProps {
  pageTitle: string;
  onOpenAlerts: () => void;
  onOpenNotificationsPage?: () => void;
  onOpenEntity?: (entityType: string, entityId: string) => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  pageTitle,
  onOpenAlerts,
  onOpenNotificationsPage,
  onOpenEntity,
}) => {
  const { t, i18n } = useTranslation();
  const { user, isAdmin } = useAuth();
  const { wsConnected, wsStatusText, activeAlertCount, simulation } = useTracking();
  const intlLocale = getIntlLocale(i18n.language);
  const [clock, setClock] = useState(new Date());
  const [bellOpen, setBellOpen] = useState(false);
  const [notifications, setNotifications] = useState<Record<string, any>[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMsg, setPushMsg] = useState('');
  const bellRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const fetchNotifications = async () => {
    if (!user) return;
    try {
      const savedCp = (() => {
        try {
          return localStorage.getItem('cp360_selected_station') || 'ALL';
        } catch {
          return 'ALL';
        }
      })();
      const res = await api.listScopedNotifications(isAdmin ? 'ALL' : savedCp);
      setNotifications(res.notifications || []);
      setUnreadCount(res.unread_count || 0);
    } catch {}
  };

  useEffect(() => {
    fetchNotifications();
    const id = window.setInterval(fetchNotifications, 30000);
    return () => window.clearInterval(id);
  }, [user?.id, isAdmin]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setBellOpen(false);
      }
    };
    if (bellOpen) document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [bellOpen]);

  const handleMarkRead = async (id: string) => {
    await api.markNotificationRead(id).catch(() => {});
    fetchNotifications();
  };

  const handleMarkAllRead = async () => {
    const savedCp = (() => {
      try {
        return localStorage.getItem('cp360_selected_station') || 'ALL';
      } catch {
        return 'ALL';
      }
    })();
    await api.markAllNotificationsRead(isAdmin ? 'ALL' : savedCp).catch(() => {});
    fetchNotifications();
  };

  const handleEnableFromBell = async () => {
    setPushBusy(true);
    setPushMsg('');
    const savedCp = (() => {
      try {
        return localStorage.getItem('cp360_selected_station') || '';
      } catch {
        return '';
      }
    })();
    const res = await subscribeToWebPush(isAdmin ? 'ALL' : savedCp);
    setPushMsg(res.message);
    setPushBusy(false);
  };

  const totalBadge = unreadCount > 0 ? unreadCount : activeAlertCount;

  return (
    <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-4 flex-shrink-0 z-20 shadow-sm">
      <div className="flex items-center gap-3 min-w-0">
        <BrandLogo size={38} showText={false} variant="light" />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-sm lg:text-base font-extrabold text-navy-900 tracking-tight truncate">
              {pageTitle}
            </h1>
            <span className="hidden md:inline-block h-4 w-px bg-slate-300" />
            <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] font-bold text-[#1E40AF] truncate">
              <ShieldCheck className="w-3.5 h-3.5 text-[#1E40AF] flex-shrink-0" />
              {t('brand.authorityFull')}
            </span>
          </div>
          <div className="text-[10.5px] text-slate-500 font-medium hidden sm:block truncate">
            <span className="font-bold text-slate-700">{t('brand.name')}</span> — {t('brand.tagline')}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 lg:gap-3 flex-shrink-0">
        {/* Live tracking badge */}
        <div
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold tracking-wide border ${
            wsConnected && simulation.running
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : wsConnected && !simulation.running
              ? 'bg-amber-50 text-amber-700 border-amber-200'
              : 'bg-red-50 text-red-700 border-red-200'
          }`}
          title={t('topbar.lastGpsTick', { time: formatTimeIST(simulation.last_tick_at) })}
        >
          {wsConnected ? (
            <span
              className={`h-2 w-2 rounded-full ${
                simulation.running ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
              }`}
            />
          ) : (
            <WifiOff className="w-3 h-3" />
          )}
          <span className="hidden sm:inline">
            {!wsConnected
              ? wsStatusText === 'Connecting...'
                ? t('topbar.connecting')
                : wsStatusText === 'Reconnecting...'
                ? t('topbar.reconnecting')
                : t('topbar.offline')
              : simulation.running
              ? t('topbar.liveTracking')
              : t('topbar.paused')}
          </span>
          {wsConnected && <Wifi className="w-3 h-3 opacity-70 hidden md:inline" />}
        </div>

        {/* Live clock */}
        <div className="hidden xl:flex flex-col items-end leading-tight border-l border-slate-200 pl-3.5">
          <div className="text-xs font-mono font-semibold text-navy-900">
            {clock.toLocaleTimeString(intlLocale, {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              hour12: true,
            })}
          </div>
          <div className="text-[10px] text-slate-500 font-medium">
            {clock.toLocaleDateString(intlLocale, {
              weekday: 'short',
              day: '2-digit',
              month: 'short',
              year: 'numeric',
            })}
          </div>
        </div>

        {/* Last GPS ping badge */}
        <div className="hidden lg:flex items-center gap-1 text-[10px] font-mono text-slate-500 bg-slate-100 border border-slate-200 px-2 py-1 rounded-lg">
          <Radio className="w-3 h-3 text-blue-600" />
          <span>{t('topbar.gpsLabel')}: {formatTimeIST(simulation.last_tick_at)}</span>
        </div>

        {/* Language Switcher */}
        <LanguageSwitcher variant="light" compact />

        {/* Notification Bell with Unread Count, History, Mark Read & Enable Push */}
        <div className="relative" ref={bellRef}>
          <button
            type="button"
            onClick={() => {
              const next = !bellOpen;
              setBellOpen(next);
              if (next) fetchNotifications();
            }}
            className="relative h-9 w-9 rounded-xl border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 flex items-center justify-center text-slate-600 hover:text-blue-700 transition"
            title={t('topbar.notificationsTitle')}
          >
            <Bell className="w-4 h-4" />
            {totalBadge > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center shadow-sm">
                {totalBadge > 99 ? '99+' : totalBadge}
              </span>
            )}
          </button>

          {bellOpen && (
            <div className="absolute right-0 mt-2 w-[340px] sm:w-[380px] rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden z-[1500] text-xs">
              <div className="px-4 py-2.5 bg-navy-900 text-white flex items-center justify-between gap-2">
                <div className="font-extrabold tracking-wide truncate">
                  {t('topbar.notificationsCount', { count: unreadCount })}
                </div>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    className="text-[10px] font-bold text-sky-300 hover:text-white inline-flex items-center gap-1 whitespace-nowrap flex-shrink-0"
                  >
                    <CheckCheck className="w-3.5 h-3.5" /> {t('topbar.markAllRead')}
                  </button>
                )}
              </div>

              {isPushSupported() && Notification.permission === 'default' && (
                <div className="p-3 bg-blue-50 border-b border-blue-200 space-y-2">
                  <p className="text-[11px] text-blue-950 leading-snug">
                    <strong>{t('topbar.enableBackgroundTitle')}</strong> {t('topbar.enableBackgroundDesc')}
                  </p>
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={handleEnableFromBell}
                    className="px-3 py-1.5 rounded-lg bg-[#1E40AF] hover:bg-[#1E3A8A] text-white font-bold text-[11px] disabled:opacity-60"
                  >
                    {pushBusy ? t('topbar.enabling') : t('topbar.enableNotifications')}
                  </button>
                  {pushMsg && <div className="text-[10px] text-blue-900 font-medium">{pushMsg}</div>}
                </div>
              )}

              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                {notifications.length === 0 ? (
                  <div className="p-6 text-center text-slate-400">{t('topbar.noNotifications')}</div>
                ) : (
                  notifications.slice(0, 12).map((n) => {
                    const pr = String(n.priority || n.severity || 'INFO').toUpperCase();
                    return (
                      <div
                        key={n.id}
                        className={`p-3 hover:bg-slate-50 transition ${n.is_read ? 'opacity-75' : 'bg-blue-50/30'}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              if (!n.is_read) await handleMarkRead(n.id);
                              setBellOpen(false);
                              if (onOpenEntity && n.entity_id) {
                                onOpenEntity(n.entity_type || '', n.entity_id);
                              } else if (onOpenNotificationsPage) {
                                onOpenNotificationsPage();
                              }
                            }}
                            className="text-left flex-1 min-w-0 space-y-0.5"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              {!n.is_read && <span className="h-1.5 w-1.5 rounded-full bg-red-500 flex-shrink-0" />}
                              <span className="font-bold text-navy-900 truncate">{n.title}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                  pr === 'CRITICAL'
                                    ? 'bg-red-100 text-red-700'
                                    : pr === 'WARNING' || pr === 'HIGH'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-sky-100 text-sky-800'
                                }`}
                              >
                                {tPriority(t, pr === 'HIGH' ? 'WARNING' : pr)}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 whitespace-pre-line line-clamp-3">
                              {n.message}
                            </p>
                            <div className="text-[9.5px] font-mono text-slate-400">
                              {n.check_post_id} • {formatDateTimeIST(n.created_at)}
                            </div>
                          </button>
                          {!n.is_read && (
                            <button
                              type="button"
                              onClick={() => handleMarkRead(n.id)}
                              className="text-[9.5px] font-bold text-[#1E40AF] hover:underline flex-shrink-0 pt-0.5"
                            >
                              {t('topbar.readShort')}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setBellOpen(false);
                    onOpenNotificationsPage?.();
                  }}
                  className="font-bold text-[#1E40AF] hover:underline"
                >
                  {t('topbar.viewNotificationCenter')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBellOpen(false);
                    onOpenAlerts();
                  }}
                  className="font-semibold text-slate-600 hover:text-navy-900"
                >
                  {t('topbar.liveAlertDrawer', { count: activeAlertCount })}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Officer profile */}
        <div className="flex items-center gap-2.5 pl-2.5 border-l border-slate-200">
          <div className="h-9 w-9 rounded-xl bg-navy-900 text-sky-300 font-bold text-xs flex items-center justify-center border border-blue-400/30">
            {user?.role === 'admin' ? 'SP' : 'SI'}
          </div>
          <div className="hidden md:block leading-tight">
            <div className="text-xs font-bold text-navy-900 max-w-[160px] truncate">
              {user?.full_name.replace(' (Demo)', '')}
            </div>
            <div className="text-[10px] font-semibold text-blue-700 uppercase tracking-wide">
              {tRole(t, user?.role) || user?.role_display}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
};
