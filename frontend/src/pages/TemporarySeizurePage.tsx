import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  Download,
  PackageSearch,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { api, formatDateTimeIST } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTracking } from '../context/TrackingContext';
import { tGoodsCategory, tInvoiceStatus, tRiskLevel, tSeizureStatus } from '../i18n/helpers';

const ALL_STATUSES = [
  'FLAGGED FOR REVIEW',
  'DOCUMENT VERIFICATION PENDING',
  'GOODS INSPECTION PENDING',
  'INSPECTION INITIATED',
  'DOCUMENTS UNDER REVIEW',
  'SUPERVISOR REVIEW',
  'TEMPORARILY SEIZED',
  'RELEASED',
  'HANDED OVER TO AUTHORITY',
  'CASE CLOSED',
];

const RISK_BADGE: Record<string, string> = {
  LOW: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  MEDIUM: 'bg-amber-100 text-amber-800 border-amber-300',
  HIGH: 'bg-red-100 text-red-800 border-red-300',
};

export const TemporarySeizurePage: React.FC<{
  initialVehicleId?: string | null;
  onInspectVehicle?: (vehicleId: string) => void;
}> = ({ initialVehicleId, onInspectVehicle }) => {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const { vehicles, checkPosts } = useTracking();
  const [tab, setTab] = useState<'form' | 'cases'>('cases');
  const [cases, setCases] = useState<Record<string, any>[]>([]);
  const [categories, setCategories] = useState<string[]>([
    'Cash',
    'Commercial goods',
    'Agricultural products',
    'Electronic items',
    'Precious metals / Jewellery',
    'Liquor or restricted goods',
    'Other materials',
  ]);

  // Form state
  const [regNo, setRegNo] = useState('');
  const [driverName, setDriverName] = useState('');
  const [checkPostId, setCheckPostId] = useState('CP-01');
  const [goodsCategory, setGoodsCategory] = useState('Commercial goods');
  const [goodsDesc, setGoodsDesc] = useState('');
  const [qty, setQty] = useState('');
  const [estValue, setEstValue] = useState('0');
  const [declaredPurpose, setDeclaredPurpose] = useState('');
  const [invoiceStatus, setInvoiceStatus] = useState('PRESENT_CONSISTENT');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [descConsistent, setDescConsistent] = useState(true);
  const [suspDecl, setSuspDecl] = useState(false);
  const [otherConcern, setOtherConcern] = useState('');
  const [requestedAction, setRequestedAction] = useState('FURTHER_INSPECTION');
  const [legalAuthority, setLegalAuthority] = useState('');
  const [seizureReason, setSeizureReason] = useState('');
  const [custodyDetails, setCustodyDetails] = useState('');
  const [remarks, setRemarks] = useState('');
  const [inventory, setInventory] = useState<{ item: string; qty: string; unit: string; est_value: string; condition: string }[]>([
    { item: '', qty: '1', unit: 'pcs', est_value: '', condition: 'Sealed' },
  ]);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [docFile, setDocFile] = useState<File | null>(null);

  // Transition modal state
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [nextStatus, setNextStatus] = useState('TEMPORARILY SEIZED');
  const [transitionReason, setTransitionReason] = useState('');
  const [transitionAuth, setTransitionAuth] = useState('');
  const [transitionCustody, setTransitionCustody] = useState('');

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const loadData = () => {
    api.listSeizureCases().then((r) => setCases(r.cases)).catch(() => {});
    api.getSystemConfigs().then((r) => {
      const cats = r.configs?.inspection_categories?.value;
      if (Array.isArray(cats) && cats.length > 0) setCategories(cats);
    }).catch(() => {});
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (!initialVehicleId) return;
    api.getVehicleContext(initialVehicleId).then((ctx) => {
      setRegNo(ctx.vehicle.registration_number);
      setDriverName(ctx.vehicle.driver_name || '');
      setDeclaredPurpose(ctx.vehicle.travel_purpose || '');
      if (ctx.vehicle.nearest_check_post_id) setCheckPostId(ctx.vehicle.nearest_check_post_id);
      if (ctx.seizure_cases?.length > 0) setTab('cases');
    }).catch(() => {});
  }, [initialVehicleId]);

  // Client-side advisory preview (matches backend decision-support logic)
  const numVal = parseFloat(estValue) || 0;
  let previewScore = 0;
  if (numVal >= 50000) previewScore += 1;
  if (invoiceStatus === 'MISSING' || invoiceStatus === 'INCONSISTENT') previewScore += 2;
  else if (invoiceStatus === 'PARTIAL') previewScore += 1;
  if (!descConsistent) previewScore += 2;
  if (suspDecl) previewScore += 2;
  if (otherConcern.trim()) previewScore += 1;
  const previewRisk = previewScore >= 3 ? 'HIGH' : previewScore >= 1 ? 'MEDIUM' : 'LOW';

  const submitCase = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    setBusy(true);
    try {
      const cleanInv = inventory.filter((row) => row.item.trim());
      const res = await api.createSeizureCase({
        registration_number: regNo.trim().toUpperCase(),
        driver_name: driverName.trim(),
        check_post_id: checkPostId,
        goods_category: goodsCategory,
        goods_description: goodsDesc.trim(),
        approx_quantity: qty.trim(),
        estimated_value: numVal,
        currency: 'INR',
        declared_purpose: declaredPurpose.trim(),
        invoice_status: invoiceStatus,
        invoice_ref: invoiceRef.trim(),
        description_consistent: descConsistent,
        suspicious_declaration: suspDecl,
        other_concern_notes: otherConcern.trim(),
        inventory: cleanInv,
        requested_action: requestedAction,
        legal_authority: legalAuthority.trim(),
        seizure_reason: seizureReason.trim(),
        custody_details: custodyDetails.trim(),
        officer_remarks: remarks.trim(),
      });
      const cid = res.case.id;
      if (photoFile) await api.uploadSeizureAttachment(cid, photoFile, 'photo');
      if (docFile) await api.uploadSeizureAttachment(cid, docFile, 'document');

      setMsg(
        t('seizures.caseCreatedMsg', {
          id: cid,
          risk: tRiskLevel(t, res.case.risk_level),
          status: tSeizureStatus(t, res.case.status),
        })
      );
      setPhotoFile(null);
      setDocFile(null);
      setGoodsDesc('');
      setSeizureReason('');
      setTab('cases');
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setBusy(false);
    }
  };

  const applyTransition = async (id: string) => {
    if (!transitionReason.trim()) return;
    setError('');
    try {
      await api.transitionSeizureStatus(id, {
        status: nextStatus,
        reason: transitionReason.trim(),
        legal_authority: transitionAuth.trim() || undefined,
        custody_details: transitionCustody.trim() || undefined,
      });
      setActiveCaseId(null);
      setTransitionReason('');
      setMsg(`${id} → ${tSeizureStatus(t, nextStatus)}`);
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transition failed.');
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <PackageSearch className="w-5 h-5 text-amber-600" />
          <div>
            <h2 className="text-base font-extrabold text-navy-900">
              {t('seizures.title')}
            </h2>
            <p className="text-xs text-slate-500">
              {t('seizures.sub')}
            </p>
          </div>
        </div>
        <div className="flex rounded-xl bg-slate-100 p-1 gap-1 text-xs font-bold">
          <button
            onClick={() => setTab('form')}
            className={`px-3 py-1.5 rounded-lg ${tab === 'form' ? 'bg-navy-900 text-white' : 'text-slate-600'}`}
          >
            {t('seizures.newGoodsTab')}
          </button>
          <button
            onClick={() => setTab('cases')}
            className={`px-3 py-1.5 rounded-lg ${tab === 'cases' ? 'bg-navy-900 text-white' : 'text-slate-600'}`}
          >
            {t('seizures.casesQueueTab', { count: cases.length })}
          </button>
        </div>
      </div>

      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-2 text-xs font-bold text-emerald-900 flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600" />{msg}</div>}
      {error && <div className="rounded-xl bg-red-50 border border-red-300 px-4 py-2 text-xs font-bold text-red-800">{error}</div>}

      {tab === 'form' && (
        <form onSubmit={submitCase} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
            <span className="font-extrabold text-navy-900 uppercase">{t('seizures.formTitle')}</span>
            <span className={`px-3 py-1 rounded-full border font-extrabold ${RISK_BADGE[previewRisk]}`}>
              {t('seizures.advisoryRisk', { risk: tRiskLevel(t, previewRisk) })}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="font-bold text-slate-600 block mb-1">{t('vehicles.regNoRequired')}</label>
              <input
                required
                list="reg-list"
                value={regNo}
                onChange={(e) => setRegNo(e.target.value.toUpperCase())}
                placeholder="KA-14-..."
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono font-bold"
              />
              <datalist id="reg-list">
                {vehicles.map((v) => <option key={v.id} value={v.registration_number}>{v.id}</option>)}
              </datalist>
            </div>
            <div>
              <label className="font-bold text-slate-600 block mb-1">{t('vehicles.driverNameDl')}</label>
              <input value={driverName} onChange={(e) => setDriverName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
            </div>
            <div>
              <label className="font-bold text-slate-600 block mb-1">{t('common.checkPost')}</label>
              <select value={checkPostId} onChange={(e) => setCheckPostId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold">
                {checkPosts.map((c) => <option key={c.id} value={c.id}>{c.id} — {c.name}</option>)}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="font-bold text-slate-600 block mb-1">{t('seizures.goodsCategory')}</label>
              <select value={goodsCategory} onChange={(e) => setGoodsCategory(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold">
                {categories.map((cat) => <option key={cat} value={cat}>{tGoodsCategory(t, cat)}</option>)}
              </select>
            </div>
            <div>
              <label className="font-bold text-slate-600 block mb-1">{t('seizures.approxQty')}</label>
              <input value={qty} onChange={(e) => setQty(e.target.value)} placeholder={t('seizures.qty')} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
            </div>
            <div>
              <label className="font-bold text-slate-600 block mb-1">{t('seizures.estValueInr')}</label>
              <input type="number" min="0" value={estValue} onChange={(e) => setEstValue(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
            </div>
            <div>
              <label className="font-bold text-slate-600 block mb-1">{t('seizures.invoiceDoc')}</label>
              <select value={invoiceStatus} onChange={(e) => setInvoiceStatus(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold">
                <option value="PRESENT_CONSISTENT">{tInvoiceStatus(t, 'PRESENT_CONSISTENT')}</option>
                <option value="PARTIAL">{tInvoiceStatus(t, 'PARTIAL')}</option>
                <option value="MISSING">{tInvoiceStatus(t, 'MISSING')}</option>
                <option value="INCONSISTENT">{tInvoiceStatus(t, 'INCONSISTENT')}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <textarea required rows={2} value={goodsDesc} onChange={(e) => setGoodsDesc(e.target.value)} placeholder={t('seizures.goodsDescPlaceholder')} className="rounded-lg border border-slate-300 px-2.5 py-2" />
            <div className="space-y-2">
              <input value={declaredPurpose} onChange={(e) => setDeclaredPurpose(e.target.value)} placeholder={t('seizures.declaredPurposePlaceholder')} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              <input value={invoiceRef} onChange={(e) => setInvoiceRef(e.target.value)} placeholder={t('seizures.invoiceRefPlaceholder')} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 rounded-xl bg-slate-50 border border-slate-200 p-3">
            <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
              <input type="checkbox" checked={descConsistent} onChange={(e) => setDescConsistent(e.target.checked)} />
              {t('seizures.goodsMatchDocs')}
            </label>
            <label className="flex items-center gap-2 font-semibold text-amber-800 cursor-pointer">
              <input type="checkbox" checked={suspDecl} onChange={(e) => setSuspDecl(e.target.checked)} />
              {t('seizures.suspDeclaration')}
            </label>
            <input value={otherConcern} onChange={(e) => setOtherConcern(e.target.value)} placeholder={t('seizures.otherConcernPlaceholder')} className="flex-1 min-w-[200px] rounded-lg border border-slate-300 bg-white px-2.5 py-1" />
          </div>

          {/* Inventory list */}
          <div className="space-y-2">
            <div className="flex items-center justify-between font-bold text-navy-900">
              <span>{t('seizures.inventoryList')}</span>
              <button type="button" onClick={() => setInventory((p) => [...p, { item: '', qty: '1', unit: 'pcs', est_value: '', condition: 'Sealed' }])} className="text-blue-700 flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" /> {t('seizures.addRow')}
              </button>
            </div>
            {inventory.map((row, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2">
                <input className="col-span-4 rounded-lg border border-slate-300 px-2 py-1.5" placeholder={t('seizures.itemName')} value={row.item} onChange={(e) => setInventory((p) => p.map((r, i) => i === idx ? { ...r, item: e.target.value } : r))} />
                <input className="col-span-2 rounded-lg border border-slate-300 px-2 py-1.5" placeholder={t('seizures.qty')} value={row.qty} onChange={(e) => setInventory((p) => p.map((r, i) => i === idx ? { ...r, qty: e.target.value } : r))} />
                <input className="col-span-2 rounded-lg border border-slate-300 px-2 py-1.5" placeholder={t('seizures.unit')} value={row.unit} onChange={(e) => setInventory((p) => p.map((r, i) => i === idx ? { ...r, unit: e.target.value } : r))} />
                <input className="col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 font-mono" placeholder={t('seizures.value')} value={row.est_value} onChange={(e) => setInventory((p) => p.map((r, i) => i === idx ? { ...r, est_value: e.target.value } : r))} />
                <button type="button" onClick={() => setInventory((p) => p.filter((_, i) => i !== idx))} className="col-span-2 text-red-600 flex items-center justify-center"><Trash2 className="w-4 h-4" /></button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 flex items-center gap-2 cursor-pointer">
              <Upload className="w-4 h-4 text-blue-700" />
              <span className="truncate">{photoFile ? photoFile.name : t('seizures.uploadGoodsPhoto')}</span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => setPhotoFile(e.target.files?.[0] || null)} />
            </label>
            <label className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 flex items-center gap-2 cursor-pointer">
              <Upload className="w-4 h-4 text-teal-700" />
              <span className="truncate">{docFile ? docFile.name : t('seizures.uploadInvoicePdf')}</span>
              <input type="file" accept="image/*,.pdf" className="hidden" onChange={(e) => setDocFile(e.target.files?.[0] || null)} />
            </label>
          </div>

          {/* Action Selection */}
          <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-4 space-y-3">
            <div className="font-extrabold text-amber-900">{t('seizures.selectAction')}</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                ['FURTHER_INSPECTION', t('seizures.furtherInspection')],
                ['SUPERVISOR_REVIEW', t('seizures.requestSupervisor')],
                ['TEMPORARY_SEIZURE', t('seizures.requestSeizure')],
              ].map(([val, lbl]) => (
                <button
                  type="button"
                  key={val}
                  onClick={() => setRequestedAction(val)}
                  className={`py-2 px-3 rounded-lg border font-bold ${requestedAction === val ? 'bg-navy-900 text-white border-navy-900' : 'bg-white text-slate-700 border-slate-300'}`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            {requestedAction === 'TEMPORARY_SEIZURE' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                <input required value={legalAuthority} onChange={(e) => setLegalAuthority(e.target.value)} placeholder={t('seizures.legalAuthorityPlaceholder')} className="rounded-lg border border-amber-400 bg-white px-2.5 py-2" />
                <input required value={seizureReason} onChange={(e) => setSeizureReason(e.target.value)} placeholder={t('seizures.seizureReasonPlaceholder')} className="rounded-lg border border-amber-400 bg-white px-2.5 py-2" />
                <input value={custodyDetails} onChange={(e) => setCustodyDetails(e.target.value)} placeholder={t('seizures.custodyPlaceholder')} className="rounded-lg border border-amber-400 bg-white px-2.5 py-2" />
              </div>
            )}
            <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder={t('common.remarks')} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2" />
          </div>

          <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold disabled:opacity-50">
            {busy ? t('seizures.submitting') : requestedAction === 'TEMPORARY_SEIZURE' ? t('seizures.submitSeizureBtn') : t('seizures.saveCaseBtn')}
          </button>
        </form>
      )}

      {tab === 'cases' && (
        <div className="space-y-3 text-xs">
          {cases.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-400">
              {t('seizures.noCases')}
            </div>
          ) : (
            cases.map((c) => (
              <div key={c.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-extrabold text-navy-900">
                    <span className="font-mono text-blue-700">{c.id}</span>
                    <span>• {c.registration_number}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] border ${RISK_BADGE[c.risk_level] || ''}`}>
                      {tRiskLevel(t, c.risk_level)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-navy-900 text-white text-[10px] font-bold">
                      {tSeizureStatus(t, c.status)}
                    </span>
                    <button
                      onClick={() => api.downloadSeizureMemo(c.id)}
                      className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-[10px] flex items-center gap-1"
                    >
                      <Download className="w-3 h-3" /> {t('seizures.memoPdf')}
                    </button>
                  </div>
                </div>
                <div className="text-slate-700">
                  <strong>{tGoodsCategory(t, c.goods_category)}</strong> — {c.goods_description} ({c.currency} {Number(c.estimated_value).toLocaleString()}) • {tInvoiceStatus(t, c.invoice_status)}
                </div>
                <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-2">
                  <span>{t('seizures.source')} <strong className="text-blue-700">{c.source_module || 'TEMPORARY_SEIZURE'}</strong></span>
                  {c.vehicle_id && <span>• {t('common.vehicle')}: <strong className="font-mono">{c.vehicle_id}</strong></span>}
                  {c.inspection_id && <span>• {t('evidence.inspectionId')}: <strong className="font-mono">{c.inspection_id}</strong></span>}
                  <span>• CP: {c.check_post_id}</span>
                  <span>• {t('common.officer')}: {c.responsible_officer}</span>
                  {c.approved_by && <span>• {t('seizures.approvedBy')} {c.approved_by}</span>}
                  {c.legal_authority && <span>• {t('seizures.authority')} {c.legal_authority}</span>}
                  {onInspectVehicle && c.vehicle_id && (
                    <button
                      type="button"
                      onClick={() => onInspectVehicle(c.vehicle_id)}
                      className="text-blue-700 underline font-bold ml-1"
                    >
                      {t('seizures.viewLinkedVehicle')}
                    </button>
                  )}
                </div>
                {c.risk_indicators?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {c.risk_indicators.map((ind: string, i: number) => (
                      <span key={i} className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] text-slate-700">
                        {ind}
                      </span>
                    ))}
                  </div>
                )}

                {isAdmin && (
                  <div className="pt-2 border-t border-slate-100">
                    {activeCaseId === c.id ? (
                      <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                        <select value={nextStatus} onChange={(e) => setNextStatus(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold">
                          {ALL_STATUSES.map((st) => <option key={st} value={st}>{tSeizureStatus(t, st)}</option>)}
                        </select>
                        <input value={transitionReason} onChange={(e) => setTransitionReason(e.target.value)} placeholder={t('seizures.decisionReasonPlaceholder')} className="rounded-lg border border-slate-300 px-2.5 py-1.5" />
                        <input value={transitionAuth} onChange={(e) => setTransitionAuth(e.target.value)} placeholder={t('seizures.legalAuthSeizing')} className="rounded-lg border border-slate-300 px-2.5 py-1.5" />
                        <div className="flex gap-1.5">
                          <input value={transitionCustody} onChange={(e) => setTransitionCustody(e.target.value)} placeholder={t('seizures.custodyPlaceholder')} className="flex-1 min-w-0 rounded-lg border border-slate-300 px-2 py-1.5" />
                          <button onClick={() => applyTransition(c.id)} className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-bold">{t('common.save')}</button>
                          <button onClick={() => setActiveCaseId(null)} className="text-slate-500 px-1">✕</button>
                        </div>
                      </div>
                    ) : (
                      <button onClick={() => setActiveCaseId(c.id)} className="px-3 py-1.5 rounded-lg bg-navy-900 text-white font-bold text-[11px]">
                        {t('seizures.approveReleaseBtn')}
                      </button>
                    )}
                  </div>
                )}

                {c.history?.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 space-y-0.5 text-[10px] text-slate-600">
                    {c.history.slice(0, 3).map((h: any) => (
                      <div key={h.id}>
                        <strong>{tSeizureStatus(t, h.to_status)}</strong> ({h.actor}): {h.reason} ({formatDateTimeIST(h.created_at)})
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
