import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bell, Lock, MessageSquare, ShieldAlert, UserCog } from 'lucide-react';
import { api, formatDateTimeIST } from '../api/client';
import { useTracking } from '../context/TrackingContext';
import { tPriority, tRole } from '../i18n/helpers';
import type { User } from '../types';

export const UserManagementPage: React.FC = () => {
  const { t } = useTranslation();
  const [users, setUsers] = useState<User[]>([]);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [station, setStation] = useState('Shivamogga District');
  const [role, setRole] = useState<'officer' | 'admin'>('officer');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = () => api.listUsers().then((r) => setUsers(r.users)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(''); setError('');
    try {
      const res = await api.createUser({ username, password, full_name: fullName, designation: role === 'admin' ? 'District Senior Officer' : 'Check Post Officer', station, role });
      setMsg(t('admin.accountCreatedMsg', { username: res.user.username, role: tRole(t, res.user.role) }));
      setUsername(''); setPassword(''); setFullName('');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create account');
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4 text-xs">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-2.5">
        <UserCog className="w-5 h-5 text-blue-700" />
        <h2 className="text-base font-extrabold text-navy-900">{t('admin.userMgmtTitle')}</h2>
      </div>
      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-2 font-bold text-emerald-900">{msg}</div>}
      {error && <div className="rounded-xl bg-red-50 border border-red-300 px-4 py-2 font-bold text-red-800">{error}</div>}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <form onSubmit={create} className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <h3 className="font-extrabold uppercase text-navy-900">{t('admin.createAccount')}</h3>
          <input required value={username} onChange={(e) => setUsername(e.target.value)} placeholder={t('login.username')} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={t('admin.passwordMinPlaceholder')} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          <input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder={t('admin.fullName')} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          <input value={station} onChange={(e) => setStation(e.target.value)} placeholder={t('admin.station')} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          <select value={role} onChange={(e) => setRole(e.target.value as 'officer' | 'admin')} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-bold">
            <option value="officer">{t('roles.checkPostOfficer')}</option>
            <option value="admin">{t('roles.districtSeniorOfficer')}</option>
          </select>
          <button type="submit" className="w-full py-2 rounded-xl bg-navy-900 text-white font-bold">{t('admin.createAccountBtn')}</button>
        </form>
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <table className="w-full text-left">
            <thead className="bg-slate-50 border-b text-[10px] uppercase text-slate-500">
              <tr><th className="px-4 py-2.5">{t('login.username')}</th><th className="px-4 py-2.5">{t('admin.fullName')}</th><th className="px-4 py-2.5">{t('common.role')}</th><th className="px-4 py-2.5">{t('admin.station')}</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-2.5 font-mono font-bold text-blue-700">{u.username}</td>
                  <td className="px-4 py-2.5 font-semibold text-navy-900">{u.full_name}</td>
                  <td className="px-4 py-2.5 font-bold">{tRole(t, u.role)}</td>
                  <td className="px-4 py-2.5 text-slate-600">{u.station}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export const AuditLogsPage: React.FC = () => {
  const { t } = useTranslation();
  const [logs, setLogs] = useState<Record<string, any>[]>([]);
  const [access, setAccess] = useState<Record<string, any>[]>([]);
  useEffect(() => {
    api.getAuditLogs().then((r) => { setLogs(r.audit_logs); setAccess(r.access_history); }).catch(() => {});
  }, []);

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4 text-xs">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-2.5">
        <Lock className="w-5 h-5 text-navy-900" />
        <h2 className="text-base font-extrabold text-navy-900">{t('admin.auditTitle')}</h2>
      </div>
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-2.5 bg-navy-900 text-white font-bold uppercase">{t('admin.auditLogs', { count: logs.length })}</div>
        <div className="max-h-80 overflow-y-auto">
          <table className="w-full text-left">
            <tbody className="divide-y divide-slate-100">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2 font-mono text-[10px] text-slate-500 whitespace-nowrap">{formatDateTimeIST(l.created_at)}</td>
                  <td className="px-3 py-2 font-bold">{l.actor_username}</td>
                  <td className="px-3 py-2 font-mono text-blue-700">{l.action}</td>
                  <td className="px-3 py-2">{l.entity_id}</td>
                  <td className="px-3 py-2 text-slate-600">{l.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-2.5 bg-teal-900 text-white font-bold uppercase">{t('admin.evidenceAccessHistory', { count: access.length })}</div>
        <div className="max-h-60 overflow-y-auto">
          <table className="w-full text-left">
            <tbody className="divide-y divide-slate-100">
              {access.map((a) => (
                <tr key={a.id}>
                  <td className="px-3 py-2 font-mono text-[10px] text-slate-500">{formatDateTimeIST(a.created_at)}</td>
                  <td className="px-3 py-2 font-mono font-bold text-teal-800">{a.evidence_id}</td>
                  <td className="px-3 py-2 font-bold">{a.actor_username}</td>
                  <td className="px-3 py-2">{a.action}</td>
                  <td className="px-3 py-2 text-slate-600">{a.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export const DiscrepanciesPage: React.FC = () => {
  const { t } = useTranslation();
  const [rows, setRows] = useState<Record<string, any>[]>([]);
  useEffect(() => { api.listDiscrepancies().then((r) => setRows(r.discrepancies)).catch(() => {}); }, []);
  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4 text-xs">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-2.5">
        <ShieldAlert className="w-5 h-5 text-red-600" />
        <h2 className="text-base font-extrabold text-navy-900">{t('admin.discrepanciesTitle', { count: rows.length })}</h2>
      </div>
      {rows.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-400">{t('admin.noDiscrepancies')}</div>
      ) : (
        <div className="space-y-2.5">
          {rows.map((r) => (
            <div key={r.id} className={`rounded-2xl border p-4 bg-white ${r.overall_status === 'INCONSISTENT' ? 'border-red-300' : 'border-amber-300'}`}>
              <div className="flex justify-between font-extrabold text-navy-900">
                <span>{r.inspection_id || r.vehicle_id || `#${r.id}`}</span>
                <span className={r.overall_status === 'INCONSISTENT' ? 'text-red-600' : 'text-amber-700'}>{r.overall_status}</span>
              </div>
              <div className="mt-2 space-y-1">
                {r.issues.map((i: any, idx: number) => (
                  <div key={idx} className="text-[11px] text-slate-700"><strong>[{i.severity}] {i.code}:</strong> {i.message}</div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const OfficerDeploymentPage: React.FC = () => {
  const { t } = useTranslation();
  const { checkPosts } = useTracking();
  const [instructions, setInstructions] = useState<Record<string, any>[]>([]);
  const [cpId, setCpId] = useState('CP-01');
  const [priority, setPriority] = useState<'NORMAL' | 'HIGH' | 'URGENT'>('NORMAL');
  const [message, setMessage] = useState('');
  const [msg, setMsg] = useState('');

  const load = () => api.listInstructions().then((r) => setInstructions(r.instructions)).catch(() => {});
  useEffect(() => { load(); }, []);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.sendInstruction({ check_post_id: cpId, priority, message });
    setMessage('');
    setMsg(t('admin.instructionSent', { cp: cpId }));
    load();
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4 text-xs">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-2.5">
        <MessageSquare className="w-5 h-5 text-blue-700" />
        <h2 className="text-base font-extrabold text-navy-900">{t('admin.deploymentTitle')}</h2>
      </div>
      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-2 font-bold text-emerald-900">{msg}</div>}
      <form onSubmit={send} className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap gap-2 items-center">
        <select value={cpId} onChange={(e) => setCpId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-bold">
          {checkPosts.map((c) => <option key={c.id} value={c.id}>{c.id} — {c.officer?.name || t('common.unassigned')}</option>)}
        </select>
        <select value={priority} onChange={(e) => setPriority(e.target.value as any)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-bold">
          <option value="NORMAL">{tPriority(t, 'NORMAL')}</option><option value="HIGH">{tPriority(t, 'HIGH')}</option><option value="URGENT">{tPriority(t, 'URGENT')}</option>
        </select>
        <input required value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t('admin.instructionPlaceholder')} className="flex-1 min-w-[240px] rounded-lg border border-slate-300 px-3 py-2" />
        <button type="submit" className="px-4 py-2 rounded-lg bg-navy-900 text-white font-bold">{t('admin.sendInstruction')}</button>
      </form>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {instructions.map((i) => (
          <div key={i.id} className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-1">
            <div className="flex justify-between font-bold text-navy-900"><span>{i.check_post_id} ({tPriority(t, i.priority)})</span><span className="font-mono text-[10px] text-slate-400">{formatDateTimeIST(i.created_at)}</span></div>
            <p className="text-slate-700">{i.message}</p>
            <div className="text-[10px] text-slate-500">{i.acknowledged_by ? `${t('dashboard.acknowledged')} (${i.acknowledged_by})` : t('admin.awaitingAck')}</div>
          </div>
        ))}
      </div>
    </div>
  );
};

import {
  getLocalSubscriptionState,
  subscribeToWebPush,
  unsubscribeFromWebPush,
} from '../utils/webPush';
import { useAuth } from '../context/AuthContext';

export const NotificationsPage: React.FC<{ onOpenEntity?: (entityType: string, entityId: string) => void }> = ({
  onOpenEntity,
}) => {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const [items, setItems] = useState<Record<string, any>[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [filterCp, setFilterCp] = useState('ALL');
  const [pushStatus, setPushStatus] = useState<Record<string, any> | null>(null);
  const [localState, setLocalState] = useState<{
    supported: boolean;
    permission: NotificationPermission | 'unsupported';
    deviceStatus: 'SUBSCRIBED' | 'NOT SUBSCRIBED' | 'EXPIRED' | 'REGISTRATION FAILED';
    browserHasSub: boolean;
  }>({ supported: true, permission: 'default', deviceStatus: 'NOT SUBSCRIBED', browserHasSub: false });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const loadAll = async () => {
    try {
      const loc = await getLocalSubscriptionState();
      const [ntf, pst] = await Promise.all([
        api.listScopedNotifications(filterCp),
        api.getPushStatus(loc.endpoint || undefined),
      ]);
      setItems(ntf.notifications);
      setUnreadCount(ntf.unread_count);
      setPushStatus(pst);
      // Backend DB is the authoritative source of truth for SUBSCRIBED vs NOT SUBSCRIBED!
      const derivedStatus: 'SUBSCRIBED' | 'NOT SUBSCRIBED' | 'EXPIRED' | 'REGISTRATION FAILED' =
        pst.this_device_status === 'SUBSCRIBED'
          ? 'SUBSCRIBED'
          : pst.this_device_status === 'EXPIRED'
            ? 'EXPIRED'
            : 'NOT SUBSCRIBED';
      setLocalState({
        supported: loc.supported,
        permission: loc.permission,
        deviceStatus: derivedStatus,
        browserHasSub: loc.subscribed,
      });
    } catch {}
  };

  useEffect(() => {
    loadAll();
  }, [filterCp]);

  const handleEnablePush = async () => {
    setBusy(true);
    setMsg('');
    setError('');
    const savedCp = (() => {
      try {
        return localStorage.getItem('cp360_selected_station') || '';
      } catch {
        return '';
      }
    })();
    const res = await subscribeToWebPush(isAdmin ? 'ALL' : savedCp);
    if (res.ok) {
      setMsg(res.message);
      await loadAll();
    } else {
      setError(res.message);
      setLocalState((p) => ({
        ...p,
        permission: res.permission,
        deviceStatus: res.permission === 'granted' ? 'REGISTRATION FAILED' : 'NOT SUBSCRIBED',
      }));
    }
    setBusy(false);
  };

  const handleDisablePush = async () => {
    setBusy(true);
    await unsubscribeFromWebPush();
    setMsg('Background push notifications disabled on this device.');
    await loadAll();
    setBusy(false);
  };

  const handleTestPush = async () => {
    setBusy(true);
    setMsg('');
    setError('');
    try {
      const savedCp = (() => {
        try {
          return localStorage.getItem('cp360_selected_station') || 'CP-01';
        } catch {
          return 'CP-01';
        }
      })();
      const res = await api.sendTestPush(isAdmin ? 'District' : savedCp);
      if (res.ok && res.sent > 0) setMsg(res.message);
      else setError(res.message);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Test push failed.');
    } finally {
      setBusy(false);
    }
  };

  const markRead = async (id: string) => {
    await api.markNotificationRead(id);
    loadAll();
  };

  const handleMarkAllRead = async () => {
    await api.markAllNotificationsRead(filterCp);
    setMsg('All visible notifications marked as read.');
    loadAll();
  };

  const handleTestCritical = async () => {
    setBusy(true);
    setMsg('');
    setError('');
    try {
      const savedCp = (() => {
        try {
          return localStorage.getItem('cp360_selected_station') || 'CP-02';
        } catch {
          return 'CP-02';
        }
      })();
      const res = await api.sendTestCriticalPush(isAdmin ? 'CP-02' : savedCp);
      if (res.ok && res.sent > 0) setMsg(res.message);
      else setError(res.message);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Critical test push failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4 text-xs">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Bell className="w-5 h-5 text-amber-600" />
          <div>
            <h2 className="text-base font-extrabold text-navy-900">
              {t('admin.notificationsTitle', { count: unreadCount })}
            </h2>
            <p className="text-[11px] text-slate-500">
              {isAdmin ? t('admin.notifAdminSub') : t('admin.notifOfficerSub')}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold"
            >
              {t('topbar.markAllRead')}
            </button>
          )}
          <select
            value={filterCp}
            onChange={(e) => setFilterCp(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
          >
            <option value="ALL">{t('common.allCheckPosts')}</option>
            {['CP-01', 'CP-02', 'CP-03', 'CP-04', 'CP-05', 'CP-06', 'CP-07'].map((cp) => (
              <option key={cp} value={cp}>{cp}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Web Push Controls & Status */}
      <div className="bg-white rounded-2xl border border-blue-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`px-2.5 py-1 rounded-full border font-bold text-[10px] ${localState.permission === 'granted' ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : localState.permission === 'denied' ? 'bg-red-100 text-red-800 border-red-300' : 'bg-amber-100 text-amber-800 border-amber-300'}`}>
              {t('admin.permission')} {localState.permission}
            </span>
            <span className={`px-2.5 py-1 rounded-full border font-bold text-[10px] ${localState.deviceStatus === 'SUBSCRIBED' ? 'bg-blue-100 text-blue-800 border-blue-300' : localState.deviceStatus === 'EXPIRED' || localState.deviceStatus === 'REGISTRATION FAILED' ? 'bg-red-100 text-red-800 border-red-300' : 'bg-amber-100 text-amber-800 border-amber-300'}`}>
              {t('admin.thisDevice')} {localState.deviceStatus}
            </span>
            <span className="px-2.5 py-1 rounded-full border bg-slate-50 border-slate-200 font-bold text-[10px] text-slate-700">
              {t('admin.myActiveDevices')} {pushStatus?.my_active_devices ?? 0} • VAPID: {pushStatus?.configured ? t('admin.configured') : t('common.missing')}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {localState.deviceStatus !== 'SUBSCRIBED' ? (
              <button
                type="button"
                disabled={busy || !localState.supported}
                onClick={handleEnablePush}
                className="px-3.5 py-2 rounded-xl bg-navy-900 hover:bg-blue-700 text-white font-bold disabled:opacity-50"
              >
                {t('topbar.enableNotifications')}
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={handleDisablePush}
                className="px-3.5 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold"
              >
                {t('admin.disableDevice')}
              </button>
            )}
            <button
              type="button"
              disabled={busy || (pushStatus?.my_active_devices ?? 0) === 0}
              onClick={handleTestPush}
              className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold disabled:opacity-50"
            >
              {t('admin.sendTestNotif')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleTestCritical}
              className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold disabled:opacity-50"
            >
              {t('admin.testCriticalAlert')}
            </button>
          </div>
        </div>
        {msg && <div className="rounded-lg bg-emerald-50 border border-emerald-300 px-3 py-2 text-emerald-900 font-semibold">{msg}</div>}
        {error && <div className="rounded-lg bg-red-50 border border-red-300 px-3 py-2 text-red-800 font-semibold">{error}</div>}
        <p className="text-[10px] text-slate-500 leading-relaxed">
          <strong>{t('topbar.pushPromptStrong')}</strong> {t('topbar.pushPromptBody')}
        </p>
      </div>

      {/* Notification History */}
      <div className="space-y-2">
        {items.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-400">
            {t('admin.noNotifsFilter')}
          </div>
        ) : (
          items.map((n) => (
            <div
              key={n.id}
              className={`rounded-xl border bg-white p-3.5 space-y-1.5 ${
                n.priority === 'CRITICAL' || n.severity === 'CRITICAL'
                  ? 'border-red-300'
                  : n.is_read
                    ? 'border-slate-200 opacity-80'
                    : 'border-amber-300'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-extrabold text-navy-900">
                <div className="flex flex-wrap items-center gap-2">
                  {!n.is_read && <span className="h-2 w-2 rounded-full bg-red-500" />}
                  <span>{n.title}</span>
                  <span className="px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-800 text-[9px] font-mono">
                    {n.check_post_id}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${n.priority === 'CRITICAL' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>
                    {tPriority(t, n.priority || n.severity)}
                  </span>
                </div>
                <span className="font-mono text-[10px] text-slate-400">{formatDateTimeIST(n.created_at)}</span>
              </div>
              <p className="text-slate-700 whitespace-pre-line">{n.message}</p>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px]">
                <span className="text-slate-400">{n.event_id} • {t('common.by')}: {n.created_by}</span>
                <div className="flex gap-2">
                  {onOpenEntity && n.entity_id && (
                    <button
                      type="button"
                      onClick={() => onOpenEntity(n.entity_type, n.entity_id)}
                      className="px-2 py-0.5 rounded bg-navy-900 text-white font-bold"
                    >
                      {t('admin.openRelatedIncident')}
                    </button>
                  )}
                  {!n.is_read && (
                    <button
                      type="button"
                      onClick={() => markRead(n.id)}
                      className="px-2 py-0.5 rounded border border-slate-300 bg-slate-50 font-bold"
                    >
                      {t('topbar.markRead')}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Delivery Logs */}
      {pushStatus && pushStatus.delivery_logs?.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-2 bg-navy-900 text-white font-bold uppercase text-[10px]">
            {t('admin.pushLogsTitle', { count: pushStatus.delivery_logs.length })}
          </div>
          <div className="max-h-52 overflow-y-auto">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-slate-50 border-b text-[9.5px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-1.5">{t('common.time')}</th>
                  <th className="px-3 py-1.5">{t('admin.colRecipient')}</th>
                  <th className="px-3 py-1.5">CP</th>
                  <th className="px-3 py-1.5">{t('common.status')}</th>
                  <th className="px-3 py-1.5">{t('admin.colDetail')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pushStatus.delivery_logs.map((l: any) => (
                  <tr key={l.id}>
                    <td className="px-3 py-1.5 font-mono text-[10px] text-slate-500 whitespace-nowrap">{formatDateTimeIST(l.created_at)}</td>
                    <td className="px-3 py-1.5 font-semibold">{l.recipient_name}</td>
                    <td className="px-3 py-1.5 font-mono">{l.check_post_id || '—'}</td>
                    <td className="px-3 py-1.5 font-bold">{l.status}</td>
                    <td className="px-3 py-1.5 text-slate-500 truncate max-w-[240px]">{l.error_detail || 'OK'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
