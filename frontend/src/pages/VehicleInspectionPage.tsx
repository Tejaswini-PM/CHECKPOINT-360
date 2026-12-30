import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  MessageSquare,
  Search,
  Upload,
} from 'lucide-react';
import { api, formatDateTimeIST, resolveMediaUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTracking } from '../context/TrackingContext';
import { LinkedCaseBadges } from '../components/LinkedCaseBadges';
import {
  tCategory,
  tDocStatus,
  tDocType,
  tFlagRule,
  tGoodsCategory,
  tInvoiceStatus,
  tRecommendedAction,
  tRiskStatus,
} from '../i18n/helpers';
import type { InspectionRecord } from '../types';

interface VehicleInspectionPageProps {
  initialVehicleId?: string | null;
  onOpenHistory: (vehicleId: string) => void;
  onOpenSeizure?: (vehicleId: string) => void;
  onOpenScanner?: () => void;
}

const DOC_STATUS_CLS: Record<string, string> = {
  VERIFIED: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  MISMATCH: 'bg-red-100 text-red-800 border-red-300',
  EXPIRED: 'bg-red-100 text-red-800 border-red-300',
  MISSING: 'bg-amber-100 text-amber-800 border-amber-300',
  'NOT APPLICABLE': 'bg-slate-100 text-slate-600 border-slate-300',
  'MANUAL VERIFICATION REQUIRED': 'bg-blue-100 text-blue-800 border-blue-300',
};

const ALL_DOC_TYPES = ['RC', 'NUMBER_PLATE', 'FITNESS', 'INSURANCE', 'PERMIT', 'DRIVING_LICENCE'];

export const VehicleInspectionPage: React.FC<VehicleInspectionPageProps> = ({
  initialVehicleId,
  onOpenHistory,
  onOpenSeizure,
  onOpenScanner,
}) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { vehicles, checkPosts, refreshAll } = useTracking();

  const now = new Date();
  const [vehicleId, setVehicleId] = useState(initialVehicleId || vehicles[0]?.id || 'VH-001');
  const [ctx, setCtx] = useState<any | null>(null);
  const [ctxLoading, setCtxLoading] = useState(false);

  const [checkPostId, setCheckPostId] = useState('CP-01');
  const [officerName, setOfficerName] = useState(user?.full_name || '');
  const [insDate, setInsDate] = useState(now.toISOString().slice(0, 10));
  const [insTime, setInsTime] = useState(
    `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  );
  const [docStatus, setDocStatus] = useState<'VERIFIED' | 'PENDING' | 'DISCREPANCY' | 'MISSING'>('VERIFIED');
  const [riskStatus, setRiskStatus] = useState<'NORMAL' | 'UNDER_REVIEW' | 'SUSPICIOUS'>('NORMAL');
  const [flagRule, setFlagRule] = useState('OFFICER_REPORTED_SUSPICIOUS');
  const [flagReason, setFlagReason] = useState('');
  const [tripPurpose, setTripPurpose] = useState('');
  const [expectedDuration, setExpectedDuration] = useState('');
  const [driverName, setDriverName] = useState('');
  const [remarks, setRemarks] = useState('');

  // Extended unified inspection fields
  const [physicalCondition, setPhysicalCondition] = useState('Good / Roadworthy');
  const [goodsCarried, setGoodsCarried] = useState('None');
  const [goodsDescription, setGoodsDescription] = useState('');
  const [approxQty, setApproxQty] = useState('');
  const [estValue, setEstValue] = useState('0');
  const [invoiceAvail, setInvoiceAvail] = useState('NOT_APPLICABLE');
  const [supportingDocAvail, setSupportingDocAvail] = useState('COMPLETE');
  const [observations, setObservations] = useState('');
  const [recommendedAction, setRecommendedAction] = useState('NO_FURTHER_ACTION');
  const [photoFile, setPhotoFile] = useState<File | null>(null);

  const [inspections, setInspections] = useState<InspectionRecord[]>([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [createdInfo, setCreatedInfo] = useState<{
    inspectionId: string;
    linkedCaseId?: string | null;
    flagCount: number;
  } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (initialVehicleId) setVehicleId(initialVehicleId);
  }, [initialVehicleId]);

  const loadList = async () => {
    try {
      const res = await api.listInspections({ search: search.trim() || undefined });
      setInspections(res.inspections);
    } catch {}
  };

  const loadVehicleContext = async (vid: string) => {
    if (!vid) return;
    setCtxLoading(true);
    try {
      const data = await api.getVehicleContext(vid);
      setCtx(data);
      const v = data.vehicle;
      if (v.nearest_check_post_id) setCheckPostId(v.nearest_check_post_id);
      if (v.driver_name) setDriverName(v.driver_name);
      if (v.travel_purpose) setTripPurpose(v.travel_purpose);
      if (v.expected_duration) setExpectedDuration(v.expected_duration);
      if (data.counts.documents_missing > 0) setDocStatus('MISSING');
      else if (data.counts.documents_uploaded > 0) setDocStatus('VERIFIED');
    } catch {
      setCtx(null);
    } finally {
      setCtxLoading(false);
    }
  };

  useEffect(() => {
    loadList();
  }, []);

  useEffect(() => {
    if (vehicleId) loadVehicleContext(vehicleId);
  }, [vehicleId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setCreatedInfo(null);
    setBusy(true);
    try {
      const res = await api.createInspection({
        vehicle_id: vehicleId,
        check_post_id: checkPostId,
        officer_name: officerName.trim() || user?.full_name,
        inspection_date: insDate,
        inspection_time: insTime,
        document_status: docStatus,
        remarks: remarks.trim(),
        trip_purpose: tripPurpose.trim() || ctx?.vehicle?.travel_purpose || t('inspection.defaultTripPurpose'),
        expected_duration: expectedDuration.trim(),
        driver_name: driverName.trim(),
        risk_status: riskStatus,
        flag_reason: riskStatus !== 'NORMAL' ? flagReason.trim() || remarks.trim() : undefined,
        flag_rule_code: riskStatus !== 'NORMAL' ? flagRule : undefined,
        physical_condition: physicalCondition,
        goods_carried: goodsCarried,
        goods_description: goodsDescription.trim(),
        approx_quantity: approxQty.trim(),
        estimated_goods_value: parseFloat(estValue) || 0,
        invoice_availability: invoiceAvail,
        supporting_doc_availability: supportingDocAvail,
        officer_observations: observations.trim(),
        recommended_action: recommendedAction,
      });

      if (photoFile) {
        await api.uploadInspectionPhoto(res.inspection.id, photoFile);
        setPhotoFile(null);
      }

      setCreatedInfo({
        inspectionId: res.inspection.id,
        linkedCaseId: res.linked_seizure_case_id,
        flagCount: res.created_flags?.length || 0,
      });
      setRemarks('');
      setObservations('');
      setFlagReason('');
      await Promise.all([loadList(), loadVehicleContext(vehicleId), refreshAll()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('inspection.failedCreate'));
    } finally {
      setBusy(false);
    }
  };

  const docsByType: Record<string, any> = {};
  (ctx?.documents || []).forEach((d: any) => {
    docsByType[d.doc_type] = d;
  });

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ClipboardCheck className="w-5 h-5 text-teal-700" />
          <div>
            <h2 className="text-base font-extrabold text-navy-900">
              {t('inspection.title')}
            </h2>
            <p className="text-xs text-slate-500">
              {t('inspection.sub')}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {onOpenScanner && (
            <button
              type="button"
              onClick={onOpenScanner}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-navy-900"
            >
              {t('nav.unified_scanner')}
            </button>
          )}
          {onOpenSeizure && (
            <button
              type="button"
              onClick={() => onOpenSeizure(vehicleId)}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1"
            >
              {t('nav.seizures')} <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Vehicle selector + Live Linked-Case Indicator Badges */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-xs font-extrabold text-navy-900 uppercase">{t('inspection.selectVehicle')}</label>
          <select
            value={vehicleId}
            onChange={(e) => setVehicleId(e.target.value)}
            className="flex-1 min-w-[260px] rounded-xl border-2 border-navy-800 bg-white px-3 py-2 text-xs font-bold"
          >
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.id} • {v.registration_number} ({tCategory(t, v.category)}) — {v.origin} → {v.destination}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onOpenHistory(vehicleId)}
            className="px-3 py-2 rounded-lg bg-navy-900 text-white text-xs font-bold"
          >
            {t('inspection.viewFullHistory')}
          </button>
        </div>

        {ctx?.counts && (
          <LinkedCaseBadges
            counts={ctx.counts}
            onClickFlags={() => onOpenSeizure?.(vehicleId)}
            onClickInspections={() => onOpenHistory(vehicleId)}
          />
        )}
      </div>

      {/* Automatically Loaded Vehicle / Driver / Documents / Journey / Remarks */}
      {ctxLoading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-xs text-slate-500">
          {t('inspection.loadingContext')}
        </div>
      ) : ctx ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
          {/* A & B: Vehicle + Driver */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
            <div className="font-extrabold text-navy-900 uppercase text-[11px] border-b border-slate-100 pb-1">
              {t('inspection.secVehicleDriver')}
            </div>
            <div><strong>{t('inspection.regNoShort')}</strong> <span className="font-mono font-bold">{ctx.vehicle.registration_number}</span></div>
            <div><strong>{t('vehicles.rcOwner')}:</strong> {ctx.vehicle.owner_demo_name || t('common.notAvailable')}</div>
            <div><strong>{t('inspection.makeModel')}</strong> {[ctx.vehicle.make, ctx.vehicle.model].filter(Boolean).join(' ') || ctx.vehicle.make_model || t('common.notAvailable')}</div>
            <div><strong>{t('inspection.catColour')}</strong> {tCategory(t, ctx.vehicle.category)} • {ctx.vehicle.color_desc || t('common.notAvailable')}</div>
            <div className="pt-1 border-t border-slate-100">
              <div><strong>{t('vehicles.driverDl')}:</strong> {ctx.vehicle.driver_name || t('common.notAvailable')}</div>
              <div><strong>{t('vehicles.dlNo')}</strong> <span className="font-mono">{ctx.vehicle.driver_license || t('common.notAvailable')}</span></div>
              <div><strong>{t('common.contact')}:</strong> <span className="font-mono">{ctx.vehicle.driver_contact || t('common.notAvailable')}</span></div>
            </div>
          </div>

          {/* C: All 6 Uploaded Documents */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
            <div className="font-extrabold text-navy-900 uppercase text-[11px] border-b border-slate-100 pb-1">
              {t('inspection.secUploadedDocs', { count: ctx.counts.documents_uploaded })}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {ALL_DOC_TYPES.map((dt) => {
                const d = docsByType[dt];
                const st = ctx.doc_statuses?.[dt] || 'MISSING';
                return (
                  <div key={dt} className={`rounded-lg border px-2 py-1.5 text-[10px] ${DOC_STATUS_CLS[st] || 'bg-slate-50 border-slate-200'}`}>
                    <div className="font-extrabold truncate">{t(`enums.docShort.${dt}`, { defaultValue: tDocType(t, dt) })}</div>
                    <div className="text-[9px] font-bold">{tDocStatus(t, st)}</div>
                    {d?.storage_url && (
                      <a href={resolveMediaUrl(d.storage_url)} target="_blank" rel="noreferrer" className="underline inline-flex items-center gap-0.5 mt-0.5 font-semibold">
                        <FileText className="w-2.5 h-2.5" /> {t('common.preview')}
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* D & E: Journey + Previous Remarks */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
            <div className="font-extrabold text-navy-900 uppercase text-[11px] border-b border-slate-100 pb-1">
              {t('inspection.secJourneyRemarks', { count: ctx.remarks?.length || 0 })}
            </div>
            <div><strong>{t('vehicles.tripPurpose')}:</strong> {ctx.vehicle.travel_purpose || t('common.notAvailable')}</div>
            <div><strong>{t('common.route')}:</strong> {ctx.vehicle.origin} → {ctx.vehicle.destination}</div>
            <div><strong>{t('vehicles.expectedDuration')}:</strong> {ctx.vehicle.expected_duration || t('common.notAvailable')}</div>
            <div className="pt-1 border-t border-slate-100 max-h-28 overflow-y-auto space-y-1">
              {(ctx.remarks || []).length === 0 ? (
                <div className="text-slate-400 text-[11px]">{t('inspection.noPriorRemarks')}</div>
              ) : (
                ctx.remarks.map((r: any) => (
                  <div key={r.id} className="rounded bg-slate-50 border border-slate-200 px-2 py-1 text-[10px]">
                    <span className="font-bold text-blue-800">[{r.source_module}]</span> {r.remark_text}
                    <div className="text-[9px] text-slate-400">{r.officer_name} • {formatDateTimeIST(r.created_at)}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <form
          onSubmit={handleSubmit}
          className="xl:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3 text-xs"
        >
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-900 border-b border-slate-200 pb-1.5">
            {t('inspection.newLinkedRecord')}
          </h3>

          {createdInfo && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-3 py-2.5 text-emerald-900 space-y-1.5">
              <div className="font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                {t('inspection.inspectionSavedMsg', { id: createdInfo.inspectionId, vehicleId })}
              </div>
              {createdInfo.linkedCaseId && (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-100 border border-amber-300 rounded-lg px-2.5 py-1.5 text-amber-900 font-bold">
                  <span className="flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {t('inspection.flagRoutedMsg', { count: createdInfo.flagCount, caseId: createdInfo.linkedCaseId })}
                  </span>
                  {onOpenSeizure && (
                    <button
                      type="button"
                      onClick={() => onOpenSeizure(vehicleId)}
                      className="px-2.5 py-1 rounded bg-navy-900 text-white text-[10px]"
                    >
                      {t('inspection.openCase')}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {error && <div className="rounded-xl bg-red-50 border border-red-300 px-3 py-2 text-red-800">{error}</div>}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('common.checkPost')}</label>
              <select value={checkPostId} onChange={(e) => setCheckPostId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-semibold">
                {checkPosts.map((cp) => (
                  <option key={cp.id} value={cp.id}>{cp.id}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('common.officer')}</label>
              <input value={officerName} onChange={(e) => setOfficerName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-1.5" />
            </div>
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('common.date')}</label>
              <input type="date" value={insDate} onChange={(e) => setInsDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-1.5" />
            </div>
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('common.time')}</label>
              <input type="time" value={insTime} onChange={(e) => setInsTime(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-1.5" />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('inspection.physicalCondition')}</label>
              <input value={physicalCondition} onChange={(e) => setPhysicalCondition(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-1.5" />
            </div>
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('inspection.documentsStatus')}</label>
              <select value={docStatus} onChange={(e) => setDocStatus(e.target.value as typeof docStatus)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-semibold">
                <option value="VERIFIED">{tDocStatus(t, 'VERIFIED')}</option>
                <option value="PENDING">{tDocStatus(t, 'PENDING')}</option>
                <option value="DISCREPANCY">{tDocStatus(t, 'DISCREPANCY')}</option>
                <option value="MISSING">{tDocStatus(t, 'MISSING')}</option>
              </select>
            </div>
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('inspection.supportingDocs')}</label>
              <select value={supportingDocAvail} onChange={(e) => setSupportingDocAvail(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-semibold">
                <option value="COMPLETE">{tInvoiceStatus(t, 'COMPLETE')}</option>
                <option value="PARTIAL">{tInvoiceStatus(t, 'PARTIAL')}</option>
                <option value="MISSING">{tDocStatus(t, 'MISSING')}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('inspection.goodsCarried')}</label>
              <select value={goodsCarried} onChange={(e) => setGoodsCarried(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-semibold">
                <option value="None">{tGoodsCategory(t, 'None')}</option>
                <option value="Commercial goods">{tGoodsCategory(t, 'Commercial goods')}</option>
                <option value="Agricultural products">{tGoodsCategory(t, 'Agricultural products')}</option>
                <option value="Electronic items">{tGoodsCategory(t, 'Electronic items')}</option>
                <option value="Cash">{tGoodsCategory(t, 'Cash')}</option>
                <option value="Precious metals / Jewellery">{tGoodsCategory(t, 'Precious metals / Jewellery')}</option>
                <option value="Liquor or restricted goods">{tGoodsCategory(t, 'Liquor or restricted goods')}</option>
                <option value="Other materials">{tGoodsCategory(t, 'Other materials')}</option>
              </select>
            </div>
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('inspection.approxQty')}</label>
              <input value={approxQty} onChange={(e) => setApproxQty(e.target.value)} placeholder={t('inspection.approxQtyPlaceholder')} className="w-full rounded-lg border border-slate-300 px-2 py-1.5" />
            </div>
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('inspection.estValue')}</label>
              <input type="number" min="0" value={estValue} onChange={(e) => setEstValue(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-1.5 font-mono" />
            </div>
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('inspection.invoiceAvailability')}</label>
              <select value={invoiceAvail} onChange={(e) => setInvoiceAvail(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-semibold">
                <option value="NOT_APPLICABLE">{tInvoiceStatus(t, 'NOT_APPLICABLE')}</option>
                <option value="AVAILABLE">{tInvoiceStatus(t, 'AVAILABLE')}</option>
                <option value="MISSING">{tInvoiceStatus(t, 'MISSING')}</option>
                <option value="INCONSISTENT">{tInvoiceStatus(t, 'INCONSISTENT')}</option>
              </select>
            </div>
          </div>

          <input
            value={goodsDescription}
            onChange={(e) => setGoodsDescription(e.target.value)}
            placeholder={t('inspection.goodsDescPlaceholder')}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('inspection.purposeOfJourney')}</label>
              <input required value={tripPurpose} onChange={(e) => setTripPurpose(e.target.value)} className="w-full rounded-lg border-2 border-blue-300 bg-blue-50/30 px-2.5 py-1.5 font-medium" />
            </div>
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('common.driver')}</label>
              <input value={driverName} onChange={(e) => setDriverName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5" />
            </div>
          </div>

          <div>
            <label className="font-semibold text-slate-600 block mb-1">{t('inspection.observations')}</label>
            <input value={observations} onChange={(e) => setObservations(e.target.value)} placeholder={t('inspection.observationsPlaceholder')} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5" />
          </div>

          <div>
            <label className="font-semibold text-slate-600 block mb-1 flex items-center gap-1">
              <MessageSquare className="w-3.5 h-3.5" /> {t('inspection.remarksShared')}
            </label>
            <textarea
              required
              rows={2}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder={t('inspection.remarksPlaceholder')}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('inspection.recommendedAction')}</label>
              <select value={recommendedAction} onChange={(e) => setRecommendedAction(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-bold">
                <option value="NO_FURTHER_ACTION">{tRecommendedAction(t, 'NO_FURTHER_ACTION')}</option>
                <option value="ADDITIONAL_DOCUMENT_VERIFICATION">{tRecommendedAction(t, 'ADDITIONAL_DOCUMENT_VERIFICATION')}</option>
                <option value="FURTHER_GOODS_INSPECTION">{tRecommendedAction(t, 'FURTHER_GOODS_INSPECTION')}</option>
                <option value="SUPERVISOR_REVIEW">{tRecommendedAction(t, 'SUPERVISOR_REVIEW')}</option>
                <option value="TEMPORARY_SEIZURE">{tRecommendedAction(t, 'TEMPORARY_SEIZURE')}</option>
              </select>
            </div>
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('inspection.riskDetermination')}</label>
              <select value={riskStatus} onChange={(e) => setRiskStatus(e.target.value as typeof riskStatus)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-bold">
                <option value="NORMAL">{t('vehicles.riskNormalBtn')}</option>
                <option value="UNDER_REVIEW">{t('vehicles.riskReviewBtn')}</option>
                <option value="SUSPICIOUS">{t('vehicles.riskSuspiciousLong')}</option>
              </select>
            </div>
          </div>

          <label className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2 flex items-center gap-2 cursor-pointer">
            <Upload className="w-4 h-4 text-teal-700" />
            <span className="truncate">{photoFile ? t('inspection.photoAttached', { name: photoFile.name }) : t('inspection.attachPhoto')}</span>
            <input type="file" accept="image/*" className="hidden" onChange={(e) => setPhotoFile(e.target.files?.[0] || null)} />
          </label>

          {riskStatus !== 'NORMAL' && (
            <div className="rounded-xl border border-red-200 bg-red-50/70 p-2.5 space-y-1.5">
              <select value={flagRule} onChange={(e) => setFlagRule(e.target.value)} className="w-full rounded border border-red-200 bg-white px-2 py-1">
                <option value="DOCUMENT_DISCREPANCY">{tFlagRule(t, 'DOCUMENT_DISCREPANCY')}</option>
                <option value="RESTRICTED_GOODS_CONCERN">{tFlagRule(t, 'RESTRICTED_GOODS_CONCERN')}</option>
                <option value="UNDOCUMENTED_CASH_REPORT">{tFlagRule(t, 'UNDOCUMENTED_CASH_REPORT')}</option>
                <option value="OFFICER_REPORTED_SUSPICIOUS">{tFlagRule(t, 'OFFICER_REPORTED_SUSPICIOUS')}</option>
              </select>
              <input value={flagReason} onChange={(e) => setFlagReason(e.target.value)} placeholder={t('inspection.specificFlagPlaceholder')} className="w-full rounded border border-red-200 bg-white px-2 py-1" />
            </div>
          )}

          <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold disabled:opacity-60">
            {busy ? t('inspection.savingInspection') : t('inspection.saveInspection')}
          </button>
        </form>

        {/* Recorded Inspections Table */}
        <div className="xl:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-navy-900 uppercase tracking-wider">
              {t('inspection.recordedInspections', { count: inspections.length })}
            </span>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && loadList()}
                  placeholder={t('inspection.searchPlaceholder')}
                  className="pl-8 pr-2.5 py-1 rounded-lg border border-slate-300 text-xs w-44"
                />
              </div>
              <button onClick={loadList} className="px-2.5 py-1 rounded-lg bg-navy-900 text-white text-xs font-bold">
                {t('common.search')}
              </button>
            </div>
          </div>
          <div className="overflow-x-auto flex-1">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-bold">{t('inspection.colInspectionId')}</th>
                  <th className="px-3 py-2 font-bold">{t('common.vehicle')}</th>
                  <th className="px-3 py-2 font-bold">{t('inspection.colDocs')}</th>
                  <th className="px-3 py-2 font-bold">{t('inspection.colRisk')}</th>
                  <th className="px-3 py-2 font-bold">{t('common.created')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {inspections.map((ins) => (
                  <tr
                    key={ins.id}
                    onClick={() => setVehicleId(ins.vehicle_id)}
                    className={`hover:bg-blue-50/40 cursor-pointer ${ins.vehicle_id === vehicleId ? 'bg-blue-50/60' : ''}`}
                  >
                    <td className="px-3 py-2 font-mono font-bold text-blue-700">{ins.id}</td>
                    <td className="px-3 py-2 font-bold text-navy-900">
                      {ins.vehicle_id}
                      <span className="block text-[10px] font-mono font-normal text-slate-500">{ins.registration_number}</span>
                    </td>
                    <td className="px-3 py-2 font-semibold">{tDocStatus(t, ins.document_status)}</td>
                    <td className="px-3 py-2">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${ins.risk_status === 'SUSPICIOUS' ? 'bg-red-100 text-red-700' : ins.risk_status === 'UNDER_REVIEW' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                        {tRiskStatus(t, ins.risk_status)}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono text-[10px] text-slate-500">{formatDateTimeIST(ins.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
