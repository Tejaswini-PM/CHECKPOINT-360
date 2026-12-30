import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Bike,
  Bus,
  Car,
  CheckCircle2,
  Compass,
  Flag,
  History,
  MapPin,
  Navigation,
  ShieldAlert,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { api, formatDateTimeIST, resolveMediaUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { tCategory, tFlagRule, tRiskStatus } from '../i18n/helpers';
import type { RiskFlag, TrackingEvent, Vehicle, VehicleDetailResponse } from '../types';

interface VehicleDetailPanelProps {
  vehicleId: string;
  liveVehicle?: Vehicle;
  onClose: () => void;
  onFocusOnMap: (v: Vehicle) => void;
  onViewHistory: (vehicleId: string) => void;
  onViewRoute: (routeId: string) => void;
  onUpdated: () => void;
}

const CategoryIcon = ({ category }: { category: string }) => {
  switch (category) {
    case 'Bike':
      return <Bike className="w-5 h-5" />;
    case 'Truck':
      return <Truck className="w-5 h-5" />;
    case 'Bus':
      return <Bus className="w-5 h-5" />;
    default:
      return <Car className="w-5 h-5" />;
  }
};

export const VehicleDetailPanel: React.FC<VehicleDetailPanelProps> = ({
  vehicleId,
  liveVehicle,
  onClose,
  onFocusOnMap,
  onViewHistory,
  onViewRoute,
  onUpdated,
}) => {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const [detail, setDetail] = useState<VehicleDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [showFlagForm, setShowFlagForm] = useState(false);
  const [showClearForm, setShowClearForm] = useState(false);
  const [flagStatus, setFlagStatus] = useState<'SUSPICIOUS' | 'UNDER_REVIEW'>('SUSPICIOUS');
  const [flagRule, setFlagRule] = useState('MANUAL_OFFICER_FLAG');
  const [flagReason, setFlagReason] = useState('');
  const [flagRemarks, setFlagRemarks] = useState('');
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [clearReason, setClearReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const loadDetail = async () => {
    setLoading(true);
    try {
      const res = await api.getVehicle(vehicleId);
      setDetail(res);
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof Error ? err.message : 'Failed to load details' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setFeedback(null);
    setShowFlagForm(false);
    setShowClearForm(false);
    loadDetail();
  }, [vehicleId]);

  const v = liveVehicle || detail?.vehicle;

  const handleFlagSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!flagReason.trim()) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      await api.flagVehicle(vehicleId, {
        status: flagStatus,
        rule_code: flagRule,
        reason: flagReason.trim(),
        officer_remarks: flagRemarks.trim(),
        evidence_label: evidenceFile ? evidenceFile.name : undefined,
        notify_senior: true,
      });
      if (evidenceFile) {
        await api.uploadEvidence(vehicleId, evidenceFile, 'Officer Flag Evidence');
      }
      setFlagReason('');
      setFlagRemarks('');
      setEvidenceFile(null);
      setShowFlagForm(false);
      setFeedback({ type: 'ok', msg: t('vehicles.flaggedSuccess', { id: vehicleId }) });
      await loadDetail();
      onUpdated();
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof Error ? err.message : 'Flagging failed' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleClearSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clearReason.trim()) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      await api.updateRiskStatus(vehicleId, {
        risk_status: 'NORMAL',
        reason: clearReason.trim(),
      });
      setClearReason('');
      setShowClearForm(false);
      setFeedback({ type: 'ok', msg: t('vehicles.clearedSuccess', { id: vehicleId }) });
      await loadDetail();
      onUpdated();
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof Error ? err.message : 'Clear failed' });
    } finally {
      setActionBusy(false);
    }
  };

  if (!v) {
    return (
      <div className="p-5 text-sm text-slate-500 flex items-center justify-between">
        <span>{t('vehicles.loadingTelemetry')}</span>
        <button onClick={onClose} className="p-1 hover:bg-slate-100 rounded-lg">
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  const isSuspicious = v.risk_status === 'SUSPICIOUS';
  const isReview = v.risk_status === 'UNDER_REVIEW';
  const badgeBg = isSuspicious
    ? 'bg-red-600 text-white'
    : isReview
    ? 'bg-amber-500 text-white'
    : 'bg-emerald-600 text-white';

  return (
    <div className="flex flex-col h-full bg-white">
      {/* Header */}
      <div className={`px-4 py-3.5 border-b flex items-start justify-between gap-2 ${
        isSuspicious ? 'bg-red-50 border-red-200' : isReview ? 'bg-amber-50 border-amber-200' : 'bg-navy-900 text-white border-navy-800'
      }`}>
        <div className="flex items-center gap-3 min-w-0">
          <div className={`h-11 w-11 rounded-xl flex items-center justify-center flex-shrink-0 shadow ${badgeBg}`}>
            <CategoryIcon category={v.category} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className={`font-extrabold text-sm ${isSuspicious || isReview ? 'text-navy-900' : 'text-white'}`}>
                {v.id}
              </span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${badgeBg}`}>
                {tRiskStatus(t, v.risk_status)}
              </span>
            </div>
            <div className={`font-mono text-xs font-semibold ${isSuspicious || isReview ? 'text-slate-700' : 'text-sky-300'}`}>
              {v.registration_number}
            </div>
            <div className={`text-[10px] truncate ${isSuspicious || isReview ? 'text-slate-500' : 'text-blue-200/70'}`}>
              {tCategory(t, v.category)} • {v.make_model}
            </div>
          </div>
        </div>
        <button
          onClick={onClose}
          className={`p-1.5 rounded-lg transition ${
            isSuspicious || isReview ? 'hover:bg-black/10 text-slate-700' : 'hover:bg-white/10 text-slate-300'
          }`}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {feedback && (
          <div
            className={`rounded-lg px-3 py-2 text-xs font-medium border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {feedback.msg}
          </div>
        )}

        {/* Prominent Red Warning Area for Suspicious Vehicles */}
        {(isSuspicious || isReview) && v.flag_reason && (
          <div
            className={`rounded-xl border p-3.5 ${
              isSuspicious
                ? 'bg-red-50 border-red-300 text-red-900'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2 font-extrabold text-xs uppercase tracking-wide">
              <ShieldAlert className={`w-4 h-4 ${isSuspicious ? 'text-red-600' : 'text-amber-600'}`} />
              {isSuspicious ? t('vehicles.suspiciousBanner') : t('vehicles.reviewBanner')}
            </div>
            <p className="mt-1.5 text-xs font-medium leading-relaxed">{v.flag_reason}</p>
            <p className="mt-2 text-[10px] opacity-80 italic">
              {t('vehicles.reviewDisclaimer')}
            </p>
          </div>
        )}

        {/* Live Telemetry Grid */}
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
            <div className="text-[10px] text-slate-500 font-semibold uppercase">{t('common.speed')}</div>
            <div className="font-mono font-extrabold text-navy-900 text-base">
              {v.speed_kmh.toFixed(1)} <span className="text-[10px] font-medium text-slate-500">{t('common.kmh')}</span>
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
            <div className="text-[10px] text-slate-500 font-semibold uppercase">{t('common.direction')}</div>
            <div className="font-mono font-extrabold text-navy-900 text-base flex items-center gap-1">
              <Compass className="w-4 h-4 text-blue-600" />
              {v.compass_dir} ({Math.round(v.heading_deg)}°)
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 col-span-2">
            <div className="text-[10px] text-slate-500 font-semibold uppercase flex items-center gap-1">
              <MapPin className="w-3 h-3 text-blue-600" /> {t('vehicles.currentGps')}
            </div>
            <div className="font-mono font-bold text-navy-900 mt-0.5">
              {v.latitude.toFixed(6)}, {v.longitude.toFixed(6)}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              {t('vehicles.lastUpdated')} {formatDateTimeIST(v.last_updated)}
            </div>
          </div>
        </div>

        {/* Route & Check Post */}
        <div className="rounded-xl border border-slate-200 p-3 space-y-2 text-xs">
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">{t('vehicles.originDest')}</span>
            <span className="font-bold text-navy-900 text-right">
              {v.origin} → {v.destination}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">{t('common.corridor')}</span>
            <span className="font-semibold text-blue-700 text-right">{v.highway || v.route_id}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">{t('vehicles.nearestCheckPost')}</span>
            <span className="font-bold text-teal-800 text-right">
              {v.nearest_check_post_id} ({v.distance_to_cp_km.toFixed(2)} {t('common.km')})
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">{t('vehicles.trackingStatus')}</span>
            <span className="font-semibold text-slate-800">
              {v.movement_frozen && v.risk_status === 'SUSPICIOUS'
                ? t('vehicles.frozenStatic')
                : v.in_cp_proximity
                ? t('vehicles.nearCpProximity')
                : v.tracking_status}
            </span>
          </div>
          {v.travel_purpose && (
            <div className="flex justify-between gap-2 pt-1 border-t border-slate-100">
              <span className="text-slate-500">{t('vehicles.tripPurpose')}</span>
              <span className="font-bold text-blue-800 text-right">{v.travel_purpose}</span>
            </div>
          )}
          {v.expected_duration && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">{t('vehicles.expectedDuration')}</span>
              <span className="font-semibold text-slate-700 text-right">{v.expected_duration}</span>
            </div>
          )}
          {v.officer_remarks && (
            <div className="pt-2 border-t border-slate-100">
              <div className="text-[10px] font-bold text-slate-500 uppercase">{t('vehicles.officerRemarks')}</div>
              <div className="text-slate-700 mt-0.5 leading-relaxed">{v.officer_remarks}</div>
            </div>
          )}
          {v.evidence_notes && (
            <div className="pt-1.5 text-[11px] text-slate-600">
              <strong className="text-navy-900">{t('vehicles.evidenceRef')}</strong> {v.evidence_notes}
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onViewRoute(v.route_id)}
            className="px-3 py-2 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-bold flex items-center justify-center gap-1.5 transition"
          >
            <Navigation className="w-3.5 h-3.5" /> {t('vehicles.viewLiveRoute')}
          </button>
          <button
            type="button"
            onClick={() => onFocusOnMap(v)}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5 transition"
          >
            <MapPin className="w-3.5 h-3.5" /> {t('vehicles.trackVehicle')}
          </button>
          <button
            type="button"
            onClick={() => onViewHistory(v.id)}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5 transition"
          >
            <History className="w-3.5 h-3.5" /> {t('vehicles.viewHistory')}
          </button>
          <button
            type="button"
            onClick={() => {
              setShowFlagForm((s) => !s);
              setShowClearForm(false);
            }}
            className="px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition"
          >
            <Flag className="w-3.5 h-3.5" /> {t('vehicles.markForReview')}
          </button>
        </div>

        {v.risk_status !== 'NORMAL' && isAdmin && (
          <button
            type="button"
            onClick={() => {
              setShowClearForm((s) => !s);
              setShowFlagForm(false);
            }}
            className="w-full px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition"
          >
            <CheckCircle2 className="w-4 h-4" /> {t('vehicles.clearFlagSenior')}
          </button>
        )}

        {/* Flag Vehicle Form */}
        {showFlagForm && (
          <form onSubmit={handleFlagSubmit} className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 space-y-2.5">
            <div className="text-xs font-extrabold text-amber-900 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" /> {t('vehicles.flagFormTitle')}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={flagStatus}
                onChange={(e) => setFlagStatus(e.target.value as 'SUSPICIOUS' | 'UNDER_REVIEW')}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
              >
                <option value="SUSPICIOUS">{tRiskStatus(t, 'SUSPICIOUS')}</option>
                <option value="UNDER_REVIEW">{tRiskStatus(t, 'UNDER_REVIEW')}</option>
              </select>
              <select
                value={flagRule}
                onChange={(e) => setFlagRule(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
              >
                <option value="UNDOCUMENTED_CASH_REPORT">{tFlagRule(t, 'UNDOCUMENTED_CASH_REPORT')}</option>
                <option value="RESTRICTED_GOODS_CONCERN">{tFlagRule(t, 'RESTRICTED_GOODS_CONCERN')}</option>
                <option value="DOCUMENT_DISCREPANCY">{tFlagRule(t, 'DOCUMENT_DISCREPANCY')}</option>
                <option value="UNRESOLVED_INCIDENT">{tFlagRule(t, 'UNRESOLVED_INCIDENT')}</option>
                <option value="MANUAL_OFFICER_FLAG">{tFlagRule(t, 'MANUAL_OFFICER_FLAG')}</option>
              </select>
            </div>
            <textarea
              required
              rows={2}
              value={flagReason}
              onChange={(e) => setFlagReason(e.target.value)}
              placeholder={t('vehicles.flagReasonPlaceholder')}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:outline-none focus:border-blue-500"
            />
            <input
              type="text"
              value={flagRemarks}
              onChange={(e) => setFlagRemarks(e.target.value)}
              placeholder={t('vehicles.flagRemarksPlaceholder')}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-blue-600" />
              <span className="truncate">{evidenceFile ? evidenceFile.name : t('vehicles.attachEvidence')}</span>
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.pdf,.txt"
                className="hidden"
                onChange={(e) => setEvidenceFile(e.target.files?.[0] || null)}
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowFlagForm(false)}
                className="px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-white rounded-lg"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={actionBusy}
                className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-60"
              >
                {actionBusy ? t('common.saving') : t('vehicles.submitNotifySenior')}
              </button>
            </div>
          </form>
        )}

        {/* Clear Flag Form */}
        {showClearForm && (
          <form onSubmit={handleClearSubmit} className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-3 space-y-2.5">
            <div className="text-xs font-extrabold text-emerald-900">{t('vehicles.clearFormTitle')}</div>
            <textarea
              required
              rows={2}
              value={clearReason}
              onChange={(e) => setClearReason(e.target.value)}
              placeholder={t('vehicles.clearReasonPlaceholder')}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowClearForm(false)}
                className="px-2.5 py-1 text-xs font-semibold text-slate-600"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={actionBusy}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
              >
                {actionBusy ? t('vehicles.clearing') : t('vehicles.confirmClearance')}
              </button>
            </div>
          </form>
        )}

        {/* Inspection & Flag History */}
        <div>
          <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-2">
            {t('vehicles.inspectionFlagHistory')}
          </h4>
          {loading ? (
            <div className="text-xs text-slate-400">{t('vehicles.loadingRecords')}</div>
          ) : detail && detail.flags.length > 0 ? (
            <div className="space-y-2">
              {detail.flags.map((rf: RiskFlag) => (
                <div
                  key={rf.id}
                  className={`rounded-lg border p-2.5 text-[11px] ${
                    rf.is_active ? 'bg-red-50/60 border-red-200' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-bold">
                    <span className={rf.is_active ? 'text-red-700' : 'text-emerald-700'}>
                      {tRiskStatus(t, rf.status)} ({tFlagRule(t, rf.rule_code)})
                    </span>
                    <span className="text-[10px] font-normal text-slate-400">
                      {formatDateTimeIST(rf.created_at)}
                    </span>
                  </div>
                  <div className="text-slate-700 mt-1">{rf.reason}</div>
                  <div className="text-[10px] text-slate-500 mt-1">{t('common.by')}: {rf.flagged_by}</div>
                  {rf.evidence_path && (
                    <a
                      href={resolveMediaUrl(rf.evidence_path)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block mt-1 text-blue-700 font-semibold underline"
                    >
                      {t('vehicles.viewEvidence')} {rf.evidence_label || 'Attachment'}
                    </a>
                  )}
                  {rf.cleared_by && (
                    <div className="mt-1 pt-1 border-t border-slate-200 text-emerald-700 text-[10px]">
                      {t('vehicles.clearedBy', { by: rf.cleared_by, reason: rf.clearance_reason })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-lg bg-slate-50 border border-dashed border-slate-200 p-3 text-xs text-slate-500">
              {t('vehicles.noFlagsRecorded')}
            </div>
          )}
        </div>

        {/* Recent Movement Events */}
        {detail && detail.events.length > 0 && (
          <div>
            <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-2">
              {t('vehicles.recentEvents')}
            </h4>
            <div className="space-y-1.5">
              {detail.events.slice(0, 6).map((ev: TrackingEvent) => (
                <div key={ev.id} className="rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5 text-[11px]">
                  <div className="font-semibold text-navy-900">{ev.title}</div>
                  <div className="text-[10px] text-slate-500">{formatDateTimeIST(ev.created_at)}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
