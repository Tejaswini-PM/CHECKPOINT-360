import React, { useEffect, useState } from 'react';
import { CheckCircle2, Plus, Settings, Trash2 } from 'lucide-react';
import { api } from '../api/client';

const ALL_DOCS = ['RC', 'DRIVING_LICENCE', 'FITNESS', 'INSURANCE', 'NUMBER_PLATE', 'PERMIT'];

export const AdminConfigPage: React.FC = () => {
  const [reqDocs, setReqDocs] = useState<string[]>(['RC', 'DRIVING_LICENCE', 'INSURANCE', 'NUMBER_PLATE']);
  const [allowOverride, setAllowOverride] = useState(true);
  const [categories, setCategories] = useState<string[]>([]);
  const [newCat, setNewCat] = useState('');
  const [thresholdInr, setThresholdInr] = useState('50000');
  const [permissions, setPermissions] = useState<Record<string, string[]>>({});
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api.getSystemConfigs().then((r) => {
      const cfg = r.configs;
      if (cfg.doc_verification_requirements) {
        setReqDocs(cfg.doc_verification_requirements.value.required_docs || []);
        setAllowOverride(Boolean(cfg.doc_verification_requirements.value.allow_authorized_override));
      }
      if (cfg.inspection_categories) setCategories(cfg.inspection_categories.value || []);
      if (cfg.risk_thresholds) setThresholdInr(String(cfg.risk_thresholds.value.high_value_inr ?? 50000));
      if (cfg.role_permissions) setPermissions(cfg.role_permissions.value || {});
    }).catch((e) => setError(e.message));
  }, []);

  const toggleDoc = (doc: string) => {
    setReqDocs((prev) => (prev.includes(doc) ? prev.filter((x) => x !== doc) : [...prev, doc]));
  };

  const saveDocs = async () => {
    setMsg('');
    await api.updateSystemConfig('doc_verification_requirements', {
      required_docs: reqDocs,
      optional_docs: ALL_DOCS.filter((d) => !reqDocs.includes(d)),
      allow_authorized_override: allowOverride,
    });
    setMsg('Document verification requirements saved.');
  };

  const saveCategories = async () => {
    setMsg('');
    await api.updateSystemConfig('inspection_categories', categories);
    setMsg('Inspection categories saved.');
  };

  const saveThresholds = async () => {
    setMsg('');
    await api.updateSystemConfig('risk_thresholds', {
      high_value_inr: parseFloat(thresholdInr) || 50000,
      require_supervisor_for_seizure: true,
    });
    setMsg('Advisory risk threshold updated.');
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4 max-w-4xl text-xs">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-2.5">
        <Settings className="w-5 h-5 text-blue-700" />
        <div>
          <h2 className="text-base font-extrabold text-navy-900">Administrator Configuration &amp; Permissions</h2>
          <p className="text-xs text-slate-500">Configure document verification rules, goods inspection categories, and advisory thresholds.</p>
        </div>
      </div>

      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-2 font-bold text-emerald-900 flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600" />{msg}</div>}
      {error && <div className="rounded-xl bg-red-50 border border-red-300 px-4 py-2 font-bold text-red-800">{error}</div>}

      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h3 className="font-extrabold uppercase text-navy-900">1. Required Documents for Registration</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {ALL_DOCS.map((d) => (
            <label key={d} className="flex items-center gap-2 rounded-lg border border-slate-200 p-2.5 cursor-pointer font-semibold">
              <input type="checkbox" checked={reqDocs.includes(d)} onChange={() => toggleDoc(d)} />
              {d.replace('_', ' ')}
            </label>
          ))}
        </div>
        <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
          <input type="checkbox" checked={allowOverride} onChange={(e) => setAllowOverride(e.target.checked)} />
          Allow authorized manual override with documented reason &amp; audit trail
        </label>
        <button onClick={saveDocs} className="px-4 py-2 rounded-xl bg-navy-900 text-white font-bold">Save Verification Rules</button>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h3 className="font-extrabold uppercase text-navy-900">2. Goods Inspection Categories</h3>
        <div className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <span key={c} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-300 font-semibold">
              {c}
              <button onClick={() => setCategories((p) => p.filter((x) => x !== c))} className="text-red-600"><Trash2 className="w-3 h-3" /></button>
            </span>
          ))}
        </div>
        <div className="flex gap-2">
          <input value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="Add new category..." className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5" />
          <button type="button" onClick={() => { if (newCat.trim() && !categories.includes(newCat.trim())) { setCategories((p) => [...p, newCat.trim()]); setNewCat(''); } }} className="px-3 py-1.5 rounded-lg bg-slate-200 font-bold flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Add</button>
          <button onClick={saveCategories} className="px-4 py-1.5 rounded-lg bg-teal-700 text-white font-bold">Save Categories</button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h3 className="font-extrabold uppercase text-navy-900">3. Advisory Risk Threshold (Decision-Support Only)</h3>
        <div className="flex items-center gap-3">
          <input type="number" min="0" value={thresholdInr} onChange={(e) => setThresholdInr(e.target.value)} className="w-40 rounded-lg border border-slate-300 px-3 py-2 font-mono font-bold" />
          <span className="text-slate-600">INR (flags advisory HIGH-VALUE indicator — never auto-seizes)</span>
          <button onClick={saveThresholds} className="px-4 py-2 rounded-lg bg-navy-900 text-white font-bold">Save Threshold</button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h3 className="font-extrabold uppercase text-navy-900">4. Active Role Permissions Matrix (Backend Enforced)</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {Object.entries(permissions).map(([role, perms]) => (
            <div key={role} className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="font-extrabold uppercase text-blue-800 mb-1.5">{role}</div>
              <div className="flex flex-wrap gap-1">
                {perms.map((p) => (
                  <span key={p} className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px]">{p}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
