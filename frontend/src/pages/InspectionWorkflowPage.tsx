import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Navigation,
  ShieldAlert,
  Wallet,
} from 'lucide-react';
import { api } from '../api/client';
import { useTracking } from '../context/TrackingContext';

export const DocumentVerificationPage: React.FC = () => {
  const { vehicles } = useTracking();
  const [vehicleId, setVehicleId] = useState('');
  const [inspectionId, setInspectionId] = useState('');
  const [docs, setDocs] = useState<Record<string, any>[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [result, setResult] = useState<Record<string, any> | null>(null);
  const [busy, setBusy] = useState(false);

  const loadDocs = async () => {
    const res = await api.listDocuments({
      vehicle_id: vehicleId || undefined,
      inspection_id: inspectionId.trim() || undefined,
    });
    setDocs(res.documents);
    setSelectedIds(res.documents.map((d) => d.id));
  };

  useEffect(() => {
    loadDocs().catch(() => {});
  }, [vehicleId]);

  const runCompare = async () => {
    setBusy(true);
    try {
      const res = await api.compareDocuments({
        vehicle_id: vehicleId || undefined,
        inspection_id: inspectionId.trim() || undefined,
        document_ids: selectedIds,
      });
      setResult(res.verification);
    } finally {
      setBusy(false);
    }
  };

  const toggleId = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ClipboardCheck className="w-5 h-5 text-blue-700" />
          <div>
            <h2 className="text-base font-extrabold text-navy-900">
              Document Consistency Panel (Automatic Cross-Check)
            </h2>
            <p className="text-xs text-slate-500">
              GREEN = Match • AMBER = Missing / Pending • RED = Registration Mismatch / Expired / Duplicate
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold">
            <option value="">All Scanned Docs</option>
            {vehicles.map((v) => <option key={v.id} value={v.id}>{v.id} • {v.registration_number}</option>)}
          </select>
          <input value={inspectionId} onChange={(e) => setInspectionId(e.target.value.toUpperCase())} placeholder="INS-2026-..." className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono w-36" />
          <button onClick={loadDocs} className="px-3 py-1.5 rounded-lg border border-slate-300 font-bold">Load</button>
          <button onClick={runCompare} disabled={busy} className="px-4 py-1.5 rounded-lg bg-navy-900 hover:bg-blue-700 text-white font-bold">
            {busy ? 'Comparing...' : 'Compare Documents'}
          </button>
        </div>
      </div>

      {result && (
        <div
          className={`rounded-2xl border p-4 space-y-3 text-xs ${
            result.overall_status === 'INCONSISTENT'
              ? 'bg-red-50 border-red-300'
              : result.overall_status === 'PENDING'
              ? 'bg-amber-50 border-amber-300'
              : 'bg-emerald-50 border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-extrabold text-navy-900 flex items-center gap-2">
              {result.overall_status === 'INCONSISTENT' ? (
                <ShieldAlert className="w-5 h-5 text-red-600" />
              ) : result.overall_status === 'PENDING' ? (
                <AlertTriangle className="w-5 h-5 text-amber-600" />
              ) : (
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              )}
              Overall Result: {result.overall_status}
            </span>
            <span className="text-[10px] italic text-slate-600">{result.verification_note}</span>
          </div>

          {result.matched_checks?.length > 0 && (
            <div className="space-y-1">
              {result.matched_checks.map((m: string, i: number) => (
                <div key={i} className="px-3 py-1.5 rounded-lg bg-emerald-100/80 border border-emerald-300 text-emerald-900 font-semibold">
                  GREEN — {m}
                </div>
              ))}
            </div>
          )}

          {result.issues?.length > 0 && (
            <div className="space-y-1.5">
              {result.issues.map((iss: any, i: number) => (
                <div
                  key={i}
                  className={`px-3 py-2 rounded-lg border font-semibold ${
                    iss.severity === 'RED'
                      ? 'bg-red-100 border-red-300 text-red-900'
                      : 'bg-amber-100 border-amber-300 text-amber-900'
                  }`}
                >
                  <strong>{iss.severity} [{iss.code}]</strong> ({iss.field}): {iss.message}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 text-xs">
        <h3 className="font-extrabold text-navy-900 uppercase tracking-wider mb-3">
          Select Scanned Documents to Compare ({selectedIds.length} selected)
        </h3>
        {docs.length === 0 ? (
          <div className="text-slate-400 p-6 text-center">
            No scanned documents found yet. Scan documents using the scanners in the left menu.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {docs.map((d) => (
              <label key={d.id} className="flex items-start gap-2 rounded-xl border border-slate-200 p-3 hover:bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedIds.includes(d.id)}
                  onChange={() => toggleId(d.id)}
                  className="mt-1 rounded text-blue-600"
                />
                <div className="min-w-0">
                  <div className="font-bold text-navy-900">{d.id} — {d.doc_type.replace('_', ' ')}</div>
                  <div className="text-[11px] text-slate-600">
                    Reg: <strong className="font-mono">{d.effective_fields?.registration_number || '—'}</strong> • {d.status}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {d.verification_status.replace(/_/g, ' ')} • {d.confidence}%
                  </div>
                </div>
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const JourneyInfoPage: React.FC = () => {
  const { vehicles } = useTracking();
  const [vehicleId, setVehicleId] = useState(vehicles[0]?.id || '');
  const [inspectionId, setInspectionId] = useState('');
  const [purpose, setPurpose] = useState('');
  const [origin, setOrigin] = useState('Shivamogga City');
  const [destination, setDestination] = useState('');
  const [goods, setGoods] = useState('');
  const [explanation, setExplanation] = useState('');
  const [remarks, setRemarks] = useState('');
  const [msg, setMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await api.saveJourneyDetails({
      vehicle_id: vehicleId || undefined,
      inspection_id: inspectionId.trim().toUpperCase() || undefined,
      journey_purpose: purpose.trim(),
      starting_location: origin.trim(),
      destination: destination.trim(),
      declared_goods: goods.trim(),
      supporting_explanation: explanation.trim(),
      additional_remarks: remarks.trim(),
    });
    setMsg(`Journey purpose saved (ID #${res.journey.id}). You may now proceed to Cash & Goods Inspection and violation reporting.`);
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 max-w-3xl space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex items-center gap-2.5">
        <Navigation className="w-5 h-5 text-sky-600" />
        <div>
          <h2 className="text-base font-extrabold text-navy-900">Step 9 — Journey Information (Mandatory Before Flagging)</h2>
          <p className="text-xs text-slate-500">Officers must record the purpose of journey and destination before submitting a suspicious flag.</p>
        </div>
      </div>
      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-2.5 text-xs font-bold text-emerald-900">{msg}</div>}
      <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3 text-xs">
        <div className="grid grid-cols-2 gap-3">
          <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold">
            <option value="">Select Vehicle</option>
            {vehicles.map((v) => <option key={v.id} value={v.id}>{v.id} • {v.registration_number}</option>)}
          </select>
          <input value={inspectionId} onChange={(e) => setInspectionId(e.target.value.toUpperCase())} placeholder="Inspection ID (optional)" className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
        </div>
        <div>
          <label className="font-bold text-slate-600 block mb-1">Purpose of Journey *</label>
          <input required value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="e.g., Commercial agricultural delivery, personal travel..." className="w-full rounded-lg border border-slate-300 px-3 py-2" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="font-bold text-slate-600 block mb-1">Starting Location</label>
            <input value={origin} onChange={(e) => setOrigin(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          </div>
          <div>
            <label className="font-bold text-slate-600 block mb-1">Declared Destination *</label>
            <input required value={destination} onChange={(e) => setDestination(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          </div>
        </div>
        <input value={goods} onChange={(e) => setGoods(e.target.value)} placeholder="Declared goods (if any)" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
        <textarea rows={2} value={explanation} onChange={(e) => setExplanation(e.target.value)} placeholder="Supporting explanation" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
        <textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Additional inspection remarks" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
        <button type="submit" className="w-full py-2.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white font-extrabold">Save Journey Details</button>
      </form>
    </div>
  );
};

export const CashGoodsPage: React.FC = () => {
  const { vehicles, refreshAll } = useTracking();
  const [vehicleId, setVehicleId] = useState(vehicles[0]?.id || '');
  const [inspectionId, setInspectionId] = useState('');
  const [cashAmount, setCashAmount] = useState('0');
  const [currency, setCurrency] = useState('INR');
  const [cashPurpose, setCashPurpose] = useState('');
  const [cashDocStatus, setCashDocStatus] = useState('VERIFIED');
  const [goodsCat, setGoodsCat] = useState('Commercial goods');
  const [goodsDesc, setGoodsDesc] = useState('');
  const [qty, setQty] = useState('');
  const [declaredVal, setDeclaredVal] = useState('0');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [remarks, setRemarks] = useState('');
  const [raiseConcern, setRaiseConcern] = useState(false);
  const [concernReason, setConcernReason] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      const res = await api.saveCashGoods({
        vehicle_id: vehicleId || undefined,
        inspection_id: inspectionId.trim().toUpperCase() || undefined,
        cash_amount: parseFloat(cashAmount) || 0,
        currency,
        cash_purpose: cashPurpose,
        cash_doc_status: cashDocStatus,
        goods_category: goodsCat,
        goods_description: goodsDesc,
        quantity: qty,
        declared_value: parseFloat(declaredVal) || 0,
        invoice_ref: invoiceRef,
        remarks,
        raise_concern: raiseConcern,
        concern_reason: concernReason,
      });
      await refreshAll();
      setMsg(`Cash & Goods inspection saved — Result: ${res.result}${raiseConcern ? ' (Vehicle frozen RED on GIS map)' : ''}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save inspection');
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 max-w-4xl space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex items-center gap-2.5">
        <Wallet className="w-5 h-5 text-orange-600" />
        <div>
          <h2 className="text-base font-extrabold text-navy-900">Step 10–14 — Cash &amp; Goods Inspection</h2>
          <p className="text-xs text-slate-500">
            Requires journey purpose before raising a suspicious flag. Status uses <strong>SUSPICIOUS — AWAITING SUPERVISORY VERIFICATION</strong> (never automatic guilt).
          </p>
        </div>
      </div>
      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-2.5 text-xs font-bold text-emerald-900">{msg}</div>}
      {error && <div className="rounded-xl bg-red-50 border border-red-300 px-4 py-2.5 text-xs font-bold text-red-800">{error}</div>}
      <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4 text-xs">
        <div className="grid grid-cols-2 gap-3">
          <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold">
            <option value="">Select Vehicle</option>
            {vehicles.map((v) => <option key={v.id} value={v.id}>{v.id} • {v.registration_number}</option>)}
          </select>
          <input value={inspectionId} onChange={(e) => setInspectionId(e.target.value.toUpperCase())} placeholder="Inspection ID (optional)" className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="font-bold text-slate-600 block mb-1">Cash Amount Observed</label>
            <input type="number" min="0" value={cashAmount} onChange={(e) => setCashAmount(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
          </div>
          <div>
            <label className="font-bold text-slate-600 block mb-1">Currency</label>
            <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
              <option>INR</option><option>USD</option><option>Other</option>
            </select>
          </div>
          <div>
            <label className="font-bold text-slate-600 block mb-1">Supporting Doc Status</label>
            <select value={cashDocStatus} onChange={(e) => setCashDocStatus(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold">
              <option value="VERIFIED">Supporting Docs Present</option>
              <option value="MISSING">No Supporting Documentation</option>
              <option value="PARTIAL">Partial / Pending Review</option>
              <option value="NOT_APPLICABLE">Not Applicable</option>
            </select>
          </div>
        </div>
        <input value={cashPurpose} onChange={(e) => setCashPurpose(e.target.value)} placeholder="Declared purpose of cash" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
        <div className="grid grid-cols-3 gap-3">
          <select value={goodsCat} onChange={(e) => setGoodsCat(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold">
            <option>Cash</option>
            <option>Commercial goods</option>
            <option>Agricultural products</option>
            <option>Electronic items</option>
            <option>Liquor or restricted goods</option>
            <option>Other materials</option>
          </select>
          <input value={qty} onChange={(e) => setQty(e.target.value)} placeholder="Quantity" className="rounded-lg border border-slate-300 px-2.5 py-2" />
          <input type="number" min="0" value={declaredVal} onChange={(e) => setDeclaredVal(e.target.value)} placeholder="Declared value" className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <input value={goodsDesc} onChange={(e) => setGoodsDesc(e.target.value)} placeholder="Goods description" className="rounded-lg border border-slate-300 px-2.5 py-2" />
          <input value={invoiceRef} onChange={(e) => setInvoiceRef(e.target.value)} placeholder="Invoice / supporting doc ref" className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
        </div>
        <textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Officer remarks" className="w-full rounded-lg border border-slate-300 px-3 py-2" />

        <label className="flex items-center gap-2 p-3 rounded-xl bg-red-50 border border-red-200 font-bold text-red-900 cursor-pointer">
          <input type="checkbox" checked={raiseConcern} onChange={(e) => setRaiseConcern(e.target.checked)} className="rounded text-red-600" />
          Raise SUSPICIOUS — AWAITING SUPERVISORY VERIFICATION flag &amp; freeze vehicle on GIS map
        </label>
        {raiseConcern && (
          <input required value={concernReason} onChange={(e) => setConcernReason(e.target.value)} placeholder="Exact reason for flagging (requires Journey Purpose submitted first)..." className="w-full rounded-lg border border-red-300 px-3 py-2" />
        )}
        <button type="submit" className="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold">Save Cash &amp; Goods Inspection</button>
      </form>
    </div>
  );
};
