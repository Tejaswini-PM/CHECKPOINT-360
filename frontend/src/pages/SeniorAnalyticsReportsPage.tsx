import React, { useEffect, useRef, useState } from 'react';
import { BarChart3, ChevronDown, Download, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api/client';
import { useTracking } from '../context/TrackingContext';

export const SeniorAnalyticsPage: React.FC = () => {
  const [data, setData] = useState<{ kpis: Record<string, number>; charts: Record<string, any[]> } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .seniorAnalytics()
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Senior Officer access required.'));
  }, []);

  if (error) {
    return <div className="p-6 text-sm font-bold text-red-700">{error}</div>;
  }
  if (!data) {
    return <div className="p-6 text-sm text-slate-500">Loading centralized district analytics...</div>;
  }

  const k = data.kpis;
  const c = data.charts;

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex items-center gap-2.5">
        <BarChart3 className="w-5 h-5 text-blue-700" />
        <div>
          <h2 className="text-base font-extrabold text-navy-900">District Analytics — Senior Officer Command</h2>
          <p className="text-xs text-slate-500">10 live database KPIs &amp; 8 dynamic operational charts</p>
        </div>
      </div>

      {/* 10 KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
        {[
          ['Active Check Posts', k.active_check_posts, 'text-teal-700'],
          ['Vehicles Inspected', k.total_vehicles_inspected, 'text-navy-900'],
          ['Completed Inspections', k.completed_inspections, 'text-emerald-700'],
          ['Pending Inspections', k.pending_inspections, 'text-amber-700'],
          ['Suspicious Vehicles', k.suspicious_vehicles, 'text-red-600'],
          ['Doc Inconsistencies', k.document_inconsistencies, 'text-red-700'],
          ['Missing Documents', k.missing_documents, 'text-amber-700'],
          ['Reported Incidents', k.reported_incidents, 'text-blue-700'],
          ['Open Cases', k.open_cases, 'text-orange-700'],
          ['Evidence Uploaded', k.evidence_files_uploaded, 'text-purple-700'],
        ].map(([label, val, cls]) => (
          <div key={label as string} className="bg-white rounded-xl border border-slate-200 shadow-sm p-3">
            <div className={`text-2xl font-extrabold font-mono ${cls}`}>{val as number}</div>
            <div className="text-[10px] font-bold uppercase text-slate-500 mt-0.5">{label as string}</div>
          </div>
        ))}
      </div>

      {/* 8 Real DB Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <h3 className="text-xs font-extrabold uppercase text-navy-900 mb-2">1. Check-Post-Wise Vehicle Inspections</h3>
          <div className="h-52"><ResponsiveContainer width="100%" height="100%"><BarChart data={c.cp_inspections}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="check_post" /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="count" fill="#0f766e" radius={[5,5,0,0]} /></BarChart></ResponsiveContainer></div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <h3 className="text-xs font-extrabold uppercase text-navy-900 mb-2">2. Vehicle Category Statistics</h3>
          <div className="h-52"><ResponsiveContainer width="100%" height="100%"><BarChart data={c.vehicle_categories}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="category" /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="count" fill="#1d4ed8" radius={[5,5,0,0]} /></BarChart></ResponsiveContainer></div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <h3 className="text-xs font-extrabold uppercase text-navy-900 mb-2">3. Document Verification Status</h3>
          <div className="h-52"><ResponsiveContainer width="100%" height="100%"><BarChart data={c.doc_verification_status}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="status" /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="count">{c.doc_verification_status.map((d: any) => <Cell key={d.status} fill={d.color} />)}</Bar></BarChart></ResponsiveContainer></div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <h3 className="text-xs font-extrabold uppercase text-navy-900 mb-2">4. Suspicious vs Normal Vehicles</h3>
          <div className="h-52"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={c.suspicious_vs_normal} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={42} outerRadius={72} label>{c.suspicious_vs_normal.map((r: any) => <Cell key={r.name} fill={r.color} />)}</Pie><Legend /><Tooltip /></PieChart></ResponsiveContainer></div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <h3 className="text-xs font-extrabold uppercase text-navy-900 mb-2">5. Daily Inspection Trends</h3>
          <div className="h-52"><ResponsiveContainer width="100%" height="100%"><LineChart data={c.daily_trends}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" /><YAxis allowDecimals={false} /><Tooltip /><Line type="monotone" dataKey="count" stroke="#0284c7" strokeWidth={2.5} /></LineChart></ResponsiveContainer></div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <h3 className="text-xs font-extrabold uppercase text-navy-900 mb-2">6. Incident Category Distribution</h3>
          <div className="h-52"><ResponsiveContainer width="100%" height="100%"><BarChart data={c.incident_categories}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="category" tick={{ fontSize: 10 }} /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="count" fill="#ea580c" radius={[5,5,0,0]} /></BarChart></ResponsiveContainer></div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <h3 className="text-xs font-extrabold uppercase text-navy-900 mb-2">7. Check-Post Operational Status</h3>
          <div className="h-52"><ResponsiveContainer width="100%" height="100%"><BarChart data={c.cp_operational_status}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="status" /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="count">{c.cp_operational_status.map((d: any) => <Cell key={d.status} fill={d.color} />)}</Bar></BarChart></ResponsiveContainer></div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <h3 className="text-xs font-extrabold uppercase text-navy-900 mb-2">8. Pending vs Completed Investigations</h3>
          <div className="h-52"><ResponsiveContainer width="100%" height="100%"><BarChart data={c.pending_vs_completed}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="label" /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="count" fill="#7c3aed" radius={[5,5,0,0]} /></BarChart></ResponsiveContainer></div>
        </div>
      </div>
    </div>
  );
};

const REPORT_TYPES = [
  ['daily', 'Daily Inspection Report'],
  ['weekly', 'Weekly Inspection Report'],
  ['monthly', 'Monthly Inspection Report'],
  ['vehicle', 'Vehicle-Wise Inspection Report'],
  ['checkpost', 'Check-Post-Wise Report'],
  ['discrepancy', 'Document Discrepancy Report'],
  ['suspicious', 'Suspicious Vehicle Report'],
  ['cash_goods', 'Cash & Goods Inspection Report'],
  ['incident', 'Incident Management Report'],
  ['evidence', 'Evidence Summary Report'],
  ['officer_activity', 'Officer Activity Report'],
];

export const SeniorReportsPage: React.FC = () => {
  const { checkPosts } = useTracking();
  const [cpFilter, setCpFilter] = useState('ALL');
  const [catFilter, setCatFilter] = useState('ALL');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const download = async (rt: string, fmt: 'pdf' | 'excel' | 'csv') => {
    setOpenMenu(null);
    setBusyKey(`${rt}-${fmt}`);
    setMsg('');
    setError('');
    try {
      const fn = await api.downloadSeniorReport(rt, fmt, cpFilter, catFilter);
      setMsg(`Downloaded ${fn}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Download className="w-5 h-5 text-blue-700" />
          <div>
            <h2 className="text-base font-extrabold text-navy-900">Senior Officer Report Generator (PDF / Excel / CSV)</h2>
            <p className="text-xs text-slate-500">Strictly restricted to District Senior Officer (RBAC enforced on backend APIs).</p>
          </div>
        </div>
        <div className="flex gap-2 text-xs">
          <select value={cpFilter} onChange={(e) => setCpFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold">
            <option value="ALL">All Check Posts</option>
            {checkPosts.map((c) => <option key={c.id} value={c.id}>{c.id}</option>)}
          </select>
          <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold">
            <option value="ALL">All Categories</option>
            <option>Car</option><option>Bike</option><option>Truck</option><option>Bus</option><option>Other</option>
          </select>
        </div>
      </div>

      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-2 text-xs font-bold text-emerald-900">{msg}</div>}
      {error && <div className="rounded-xl bg-red-50 border border-red-300 px-4 py-2 text-xs font-bold text-red-800">{error}</div>}

      <div ref={containerRef} className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 text-xs">
        {REPORT_TYPES.map(([rt, label]) => {
          const isBusy = busyKey?.startsWith(`${rt}-`);
          const isOpen = openMenu === rt;
          return (
            <div
              key={rt}
              className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex items-center justify-between gap-3 relative"
            >
              <div className="font-extrabold text-navy-900">{label}</div>
              <div className="relative flex-shrink-0">
                <button
                  type="button"
                  disabled={Boolean(isBusy)}
                  onClick={() => setOpenMenu(isOpen ? null : rt)}
                  className="px-3.5 py-2 rounded-xl bg-navy-900 hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-60 whitespace-nowrap"
                >
                  {isBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>{isBusy ? 'Generating...' : 'Download Report'}</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
                {isOpen && (
                  <div className="absolute right-0 mt-1.5 w-44 rounded-xl bg-white border border-slate-200 shadow-xl py-1 z-30">
                    <button
                      type="button"
                      onClick={() => download(rt, 'pdf')}
                      className="w-full px-3 py-2 text-left hover:bg-red-50 text-slate-800 font-semibold flex items-center gap-2"
                    >
                      <FileText className="w-3.5 h-3.5 text-red-600" /> PDF (.pdf)
                    </button>
                    <button
                      type="button"
                      onClick={() => download(rt, 'excel')}
                      className="w-full px-3 py-2 text-left hover:bg-emerald-50 text-slate-800 font-semibold flex items-center gap-2"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" /> Excel (.xlsx)
                    </button>
                    <button
                      type="button"
                      onClick={() => download(rt, 'csv')}
                      className="w-full px-3 py-2 text-left hover:bg-blue-50 text-slate-800 font-semibold flex items-center gap-2"
                    >
                      <Download className="w-3.5 h-3.5 text-blue-700" /> CSV (.csv)
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
