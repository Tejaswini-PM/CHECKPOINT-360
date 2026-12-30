import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { api, formatDateTimeIST } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTracking } from '../context/TrackingContext';
import { tEnum, tIncidentStatus } from '../i18n/helpers';

const STATUSES = ['Submitted', 'Acknowledged', 'Under Investigation', 'Action Recorded', 'Closed'];

export const IncidentsPage: React.FC = () => {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const { vehicles, checkPosts } = useTracking();
  const [incidents, setIncidents] = useState<Record<string, any>[]>([]);
  const [vehicleId, setVehicleId] = useState('');
  const [inspectionId, setInspectionId] = useState('');
  const [checkPostId, setCheckPostId] = useState('CP-01');
  const [category, setCategory] = useState('Cash without documentation');
  const [description, setDescription] = useState('');
  const [flagReason, setFlagReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [nextStatus, setNextStatus] = useState('Acknowledged');
  const [actionNote, setActionNote] = useState('');

  const loadList = () => {
    api.listIncidents().then((r) => setIncidents(r.incidents)).catch(() => {});
  };

  useEffect(() => {
    loadList();
  }, []);

  const submitIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) return;
    setBusy(true);
    setMsg('');
    try {
      const res = await api.createIncident({
        vehicle_id: vehicleId || undefined,
        inspection_id: inspectionId.trim().toUpperCase() || undefined,
        check_post_id: checkPostId || undefined,
        violation_category: category,
        description: description.trim(),
        flagging_reason: flagReason.trim(),
      });
      setMsg(t('incidents.submittedMsg', { id: res.incident.id }));
      setDescription('');
      setFlagReason('');
      loadList();
    } finally {
      setBusy(false);
    }
  };

  const updateIncident = async (id: string) => {
    if (!actionNote.trim()) return;
    await api.updateIncident(id, { status: nextStatus, note: actionNote.trim(), supervisory_remarks: actionNote.trim() });
    setActiveId(null);
    setActionNote('');
    setMsg(t('incidents.updatedMsg', { id, status: tIncidentStatus(t, nextStatus) }));
    loadList();
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex items-center gap-2.5">
        <ShieldAlert className="w-5 h-5 text-red-600" />
        <div>
          <h2 className="text-base font-extrabold text-navy-900">
            {isAdmin ? t('incidents.titleSenior') : t('incidents.titleOfficer')}
          </h2>
          <p className="text-xs text-slate-500">
            {t('incidents.sub')}
          </p>
        </div>
      </div>

      {msg && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-2.5 text-xs font-bold text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" /> {msg}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 text-xs">
        <form onSubmit={submitIncident} className="xl:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
          <h3 className="font-extrabold text-navy-900 uppercase tracking-wider border-b border-slate-200 pb-1.5">
            {t('incidents.submitTitle')}
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
              <option value="">{t('incidents.vehicleOptional')}</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>{v.id} • {v.registration_number}</option>
              ))}
            </select>
            <select value={checkPostId} onChange={(e) => setCheckPostId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
              {checkPosts.map((c) => <option key={c.id} value={c.id}>{c.id}</option>)}
            </select>
          </div>
          <input value={inspectionId} onChange={(e) => setInspectionId(e.target.value.toUpperCase())} placeholder="INS-2026-..." className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold">
            {['Cash without documentation', 'Suspected prohibited or restricted goods', 'Document discrepancy / expiry', 'Liquor or restricted materials', 'Other suspected violation'].map((opt) => (
              <option key={opt} value={opt}>{tEnum(t, 'incidentCategory', opt, opt)}</option>
            ))}
          </select>
          <textarea required rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('incidents.descPlaceholder')} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
          <input value={flagReason} onChange={(e) => setFlagReason(e.target.value)} placeholder={t('incidents.flagReasonPlaceholder')} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
          <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-extrabold">
            {busy ? t('incidents.submitting') : t('incidents.submitBtn')}
          </button>
        </form>

        <div className="xl:col-span-7 space-y-3">
          {incidents.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-400">
              {t('incidents.noIncidents')}
            </div>
          ) : (
            incidents.map((inc) => (
              <div key={inc.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-extrabold text-navy-900">
                    <span className="font-mono text-red-700">{inc.id}</span> — {tEnum(t, 'incidentCategory', inc.violation_category, inc.violation_category)}
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-bold">
                    {tIncidentStatus(t, inc.status)}
                  </span>
                </div>
                <p className="text-slate-700">{inc.description}</p>
                <div className="text-[11px] text-slate-500">
                  {t('common.vehicle')}: <strong>{inc.vehicle_id || '—'}</strong> • {t('evidence.inspectionId')}: <strong>{inc.inspection_id || '—'}</strong> • {t('common.checkPost')}: <strong>{inc.check_post_id || '—'}</strong> • {t('common.officer')}: {inc.officer_name}
                </div>
                {inc.actions && inc.actions.length > 0 && (
                  <div className="border-t border-slate-100 pt-2 space-y-1">
                    {inc.actions.slice(0, 3).map((a: any) => (
                      <div key={a.id} className="text-[10px] text-slate-600">
                        <strong>{tIncidentStatus(t, a.to_status)}</strong> ({a.actor}): {a.note} ({formatDateTimeIST(a.created_at)})
                      </div>
                    ))}
                  </div>
                )}
                {isAdmin && (
                  <div className="pt-2">
                    {activeId === inc.id ? (
                      <div className="flex flex-wrap gap-2">
                        <select value={nextStatus} onChange={(e) => setNextStatus(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1">
                          {STATUSES.map((s) => <option key={s} value={s}>{tIncidentStatus(t, s)}</option>)}
                        </select>
                        <input value={actionNote} onChange={(e) => setActionNote(e.target.value)} placeholder={t('incidents.actionNotePlaceholder')} className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1" />
                        <button onClick={() => updateIncident(inc.id)} className="px-3 py-1 rounded-lg bg-navy-900 text-white font-bold">{t('common.save')}</button>
                        <button onClick={() => setActiveId(null)} className="text-slate-500">{t('common.cancel')}</button>
                      </div>
                    ) : (
                      <button onClick={() => setActiveId(inc.id)} className="px-3 py-1 rounded-lg bg-navy-900 text-white font-bold text-[11px]">
                        {t('incidents.updateStatusBtn')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
