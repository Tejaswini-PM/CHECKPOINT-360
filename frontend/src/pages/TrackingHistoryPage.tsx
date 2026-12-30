import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ClipboardCheck, FolderOpen, History, Search } from 'lucide-react';
import { api, formatDateTimeIST, resolveMediaUrl } from '../api/client';
import { useTracking } from '../context/TrackingContext';
import { tCategory, tDocStatus, tMediaType, tRiskStatus } from '../i18n/helpers';
import { GisMap } from '../components/GisMap';
import type {
  EvidenceRecord,
  GpsPosition,
  InspectionHistoryEntry,
  InspectionRecord,
  TrackingEvent,
  VehicleHistoryEntry,
} from '../types';

interface TrackingHistoryPageProps {
  initialVehicleId?: string | null;
}

export const TrackingHistoryPage: React.FC<TrackingHistoryPageProps> = ({ initialVehicleId }) => {
  const { t } = useTranslation();
  const { vehicles, previousVehiclesRef, lastUpdateEpoch, routes, checkPosts, simulation } =
    useTracking();

  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(initialVehicleId || 'VH-013');
  const [inspectionSearch, setInspectionSearch] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('ALL');
  const [riskStatus, setRiskStatus] = useState('ALL');
  const [records, setRecords] = useState<GpsPosition[]>([]);
  const [events, setEvents] = useState<TrackingEvent[]>([]);
  const [vehicleHistory, setVehicleHistory] = useState<VehicleHistoryEntry[]>([]);
  const [inspections, setInspections] = useState<InspectionRecord[]>([]);
  const [evidenceItems, setEvidenceItems] = useState<EvidenceRecord[]>([]);
  const [inspectionDetail, setInspectionDetail] = useState<{
    inspection: InspectionRecord;
    history: InspectionHistoryEntry[];
    evidence: EvidenceRecord[];
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');

  useEffect(() => {
    if (initialVehicleId) setSelectedVehicleId(initialVehicleId);
  }, [initialVehicleId]);

  const loadHistory = async () => {
    setLoading(true);
    try {
      const res = await api.trackingHistory({
        vehicle_id: selectedVehicleId !== 'ALL' ? selectedVehicleId : undefined,
        registration: search.trim() || undefined,
        category,
        risk_status: riskStatus,
        limit: 200,
      });
      setRecords(res.records);
      setEvents(res.events);

      if (selectedVehicleId !== 'ALL') {
        const vh = await api.getVehicleHistory(selectedVehicleId);
        setVehicleHistory(vh.vehicle_history || []);
        setInspections(vh.inspections || []);
        setEvidenceItems(vh.evidence || []);
      } else {
        setVehicleHistory([]);
        const ins = await api.listInspections({ risk_status: riskStatus });
        setInspections(ins.inspections);
        const ev = await api.listEvidence();
        setEvidenceItems(ev.evidence);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, [selectedVehicleId, category, riskStatus]);

  const handleInspectionLookup = async () => {
    setLookupError('');
    setInspectionDetail(null);
    const id = inspectionSearch.trim().toUpperCase();
    if (!id) return;
    try {
      const res = await api.getInspectionHistory(id);
      setInspectionDetail(res);
      setSelectedVehicleId(res.inspection.vehicle_id);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : `Inspection ${id} not found.`);
    }
  };

  const trailCoords = useMemo<[number, number][]>(() => {
    if (selectedVehicleId === 'ALL') return [];
    return [...records]
      .filter((r) => r.vehicle_id === selectedVehicleId)
      .reverse()
      .map((r) => [r.latitude, r.longitude] as [number, number]);
  }, [records, selectedVehicleId]);

  const focusTarget = useMemo(() => {
    if (trailCoords.length === 0) return null;
    const last = trailCoords[trailCoords.length - 1];
    return { lat: last[0], lon: last[1], zoom: 11, seq: trailCoords.length };
  }, [trailCoords.length, selectedVehicleId]);

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-blue-700" />
            <div>
              <h2 className="text-base font-extrabold text-navy-900">
                {t('inspection.historyTitle')}
              </h2>
              <p className="text-xs text-slate-500">
                {t('inspection.historySub')}
              </p>
            </div>
          </div>

          {/* Dedicated Inspection ID Search */}
          <div className="flex items-center gap-1.5">
            <input
              value={inspectionSearch}
              onChange={(e) => setInspectionSearch(e.target.value.toUpperCase())}
              onKeyDown={(e) => e.key === 'Enter' && handleInspectionLookup()}
              placeholder={t('inspection.lookupPlaceholder')}
              className="px-3 py-1.5 rounded-lg border border-blue-300 bg-blue-50/40 font-mono text-xs w-48"
            />
            <button
              onClick={handleInspectionLookup}
              className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center gap-1"
            >
              <ClipboardCheck className="w-3.5 h-3.5" /> {t('inspection.findInspection')}
            </button>
          </div>
        </div>

        {lookupError && <div className="text-xs font-semibold text-red-700">{lookupError}</div>}

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
          <select
            value={selectedVehicleId}
            onChange={(e) => setSelectedVehicleId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
          >
            <option value="ALL">{t('inspection.allVehicles')}</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.id} • {v.registration_number} ({tCategory(t, v.category)})
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadHistory()}
              placeholder={t('inspection.regPlaceholder')}
              className="pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-300 text-xs w-40"
            />
          </div>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
          >
            <option value="ALL">{t('common.allTypes')}</option>
            <option value="Car">{tCategory(t, 'Car')}</option>
            <option value="Bike">{tCategory(t, 'Bike')}</option>
            <option value="Truck">{tCategory(t, 'Truck')}</option>
            <option value="Bus">{tCategory(t, 'Bus')}</option>
            <option value="Other">{tCategory(t, 'Other')}</option>
          </select>

          <select
            value={riskStatus}
            onChange={(e) => setRiskStatus(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
          >
            <option value="ALL">{t('common.allStatuses')}</option>
            <option value="NORMAL">{tRiskStatus(t, 'NORMAL')}</option>
            <option value="SUSPICIOUS">{tRiskStatus(t, 'SUSPICIOUS')}</option>
            <option value="UNDER_REVIEW">{tRiskStatus(t, 'UNDER_REVIEW')}</option>
          </select>

          <button
            onClick={loadHistory}
            className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
          >
            {t('common.apply')}
          </button>
        </div>
      </div>

      {/* Inspection Lookup Result Card */}
      {inspectionDetail && (
        <div className="rounded-2xl border border-teal-300 bg-teal-50/60 p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-extrabold text-teal-900 text-sm">
              {t('inspection.inspectionRecord')} <span className="font-mono">{inspectionDetail.inspection.id}</span> ({inspectionDetail.inspection.vehicle_id} • {inspectionDetail.inspection.registration_number})
            </div>
            <span className="px-2 py-0.5 rounded-full bg-white border border-teal-300 font-bold text-teal-800">
              {tRiskStatus(t, inspectionDetail.inspection.risk_status)}
            </span>
          </div>
          <div className="text-slate-700">
            {t('common.officer')}: <strong>{inspectionDetail.inspection.officer_name}</strong> • {t('common.checkPost')}: <strong>{inspectionDetail.inspection.check_post_id}</strong> • {t('inspection.documentsStatus')}: <strong>{tDocStatus(t, inspectionDetail.inspection.document_status)}</strong> • {t('common.remarks')}: {inspectionDetail.inspection.remarks}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="bg-white rounded-xl border border-teal-200 p-3 space-y-1.5">
              <div className="font-bold text-navy-900">{t('inspection.inspectionTimeline')}</div>
              {inspectionDetail.history.map((h) => (
                <div key={h.id} className="border-l-2 border-teal-500 pl-2.5 py-0.5">
                  <div className="font-bold">{h.title}</div>
                  <div className="text-[11px] text-slate-600">{h.description}</div>
                  <div className="text-[10px] font-mono text-slate-400">{formatDateTimeIST(h.created_at)}</div>
                </div>
              ))}
            </div>
            <div className="bg-white rounded-xl border border-teal-200 p-3 space-y-1.5">
              <div className="font-bold text-navy-900 flex items-center gap-1.5">
                <FolderOpen className="w-3.5 h-3.5 text-teal-700" /> {t('inspection.linkedEvidence', { count: inspectionDetail.evidence.length })}
              </div>
              {inspectionDetail.evidence.length === 0 ? (
                <div className="text-slate-400">{t('inspection.noLinkedEvidence')}</div>
              ) : (
                inspectionDetail.evidence.map((ev) => (
                  <a
                    key={ev.id}
                    href={resolveMediaUrl(ev.storage_url)}
                    target="_blank"
                    rel="noreferrer"
                    className="block rounded-lg border border-slate-200 hover:border-blue-400 px-2.5 py-1.5"
                  >
                    <strong className="font-mono text-blue-700">{ev.id}</strong> — {ev.category} ({ev.file_name})
                  </a>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Map Replay + Chronological Vehicle History Timeline */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm p-3">
          <div className="text-xs font-extrabold text-navy-900 mb-2 px-1">
            {t('inspection.routeReplay')}{' '}
            {selectedVehicleId !== 'ALL' && (
              <span className="text-blue-700">
                — {selectedVehicleId} ({t('inspection.gpsPoints', { count: trailCoords.length })})
              </span>
            )}
          </div>
          <div className="h-[380px]">
            <GisMap
              vehicles={
                selectedVehicleId === 'ALL'
                  ? vehicles
                  : vehicles.filter((v) => v.id === selectedVehicleId)
              }
              previousVehiclesRef={previousVehiclesRef}
              lastUpdateEpoch={lastUpdateEpoch}
              intervalSeconds={simulation.interval_seconds}
              routes={routes}
              checkPosts={checkPosts}
              selectedVehicleId={selectedVehicleId === 'ALL' ? null : selectedVehicleId}
              selectedCheckPostId={null}
              onSelectVehicle={(id) => setSelectedVehicleId(id)}
              onSelectCheckPost={() => {}}
              focusTarget={focusTarget}
              historyTrail={trailCoords}
              compact
            />
          </div>
        </div>

        <div className="xl:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col max-h-[430px]">
          <div className="px-4 py-2.5 bg-navy-900 text-white text-xs font-extrabold uppercase tracking-wider">
            {t('inspection.chronologicalHistory', { count: vehicleHistory.length + events.length })}
          </div>
          <div className="p-3 overflow-y-auto space-y-2 text-xs">
            {vehicleHistory.map((h) => (
              <div key={`vh-${h.id}`} className="rounded-lg border border-blue-200 bg-blue-50/50 p-2.5">
                <div className="flex items-center justify-between font-bold text-navy-900">
                  <span>{h.title}</span>
                  {h.inspection_id && (
                    <span className="font-mono text-[10px] text-teal-800">{h.inspection_id}</span>
                  )}
                </div>
                <div className="text-[11px] text-slate-700 mt-0.5">{h.description}</div>
                <div className="text-[10px] font-mono text-slate-500 mt-1">
                  {formatDateTimeIST(h.created_at)} • {h.officer_name}
                  {h.evidence_id ? ` • Evidence: ${h.evidence_id}` : ''}
                </div>
              </div>
            ))}
            {events.map((ev) => (
              <div key={`ev-${ev.id}`} className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                <div className="font-bold text-navy-900">{ev.title}</div>
                <div className="text-[11px] text-slate-600 mt-0.5">{ev.description}</div>
                <div className="text-[10px] font-mono text-slate-400 mt-1">
                  {formatDateTimeIST(ev.created_at)}
                </div>
              </div>
            ))}
            {vehicleHistory.length === 0 && events.length === 0 && (
              <div className="text-slate-400 text-center p-4">{t('inspection.noEventsFilter')}</div>
            )}
          </div>
        </div>
      </div>

      {/* Linked Inspections & Evidence Summary */}
      {(inspections.length > 0 || evidenceItems.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
            <h3 className="font-extrabold text-navy-900 uppercase tracking-wider">
              {t('inspection.linkedInspections', { count: inspections.length })}
            </h3>
            {inspections.slice(0, 6).map((ins) => (
              <button
                key={ins.id}
                onClick={() => {
                  setInspectionSearch(ins.id);
                  api.getInspectionHistory(ins.id).then(setInspectionDetail).catch(() => {});
                }}
                className="w-full text-left rounded-lg border border-slate-200 hover:border-teal-400 p-2.5"
              >
                <div className="flex justify-between font-bold">
                  <span className="font-mono text-blue-700">{ins.id}</span>
                  <span>{tRiskStatus(t, ins.risk_status)}</span>
                </div>
                <div className="text-[11px] text-slate-600">
                  {ins.vehicle_id} • {ins.check_post_id} • {ins.officer_name}
                </div>
              </button>
            ))}
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
            <h3 className="font-extrabold text-navy-900 uppercase tracking-wider">
              {t('inspection.linkedEvidence', { count: evidenceItems.length })}
            </h3>
            {evidenceItems.slice(0, 6).map((ev) => (
              <a
                key={ev.id}
                href={resolveMediaUrl(ev.storage_url)}
                target="_blank"
                rel="noreferrer"
                className="block rounded-lg border border-slate-200 hover:border-blue-400 p-2.5"
              >
                <div className="flex justify-between font-bold">
                  <span className="font-mono text-teal-800">{ev.id}</span>
                  <span className="uppercase text-[10px]">{tMediaType(t, ev.media_type)}</span>
                </div>
                <div className="text-[11px] text-slate-600">
                  {ev.category}: {ev.file_name}
                </div>
              </a>
            ))}
          </div>
        </div>
      )}

      {/* GPS Breadcrumbs Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 text-xs font-extrabold text-navy-900">
          {t('inspection.gpsBreadcrumbLog', {
            info: loading ? t('common.loading') : t('inspection.rowsCount', { count: records.length }),
          })}
        </div>
        <div className="overflow-x-auto max-h-[300px]">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 text-[10px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2 font-bold">{t('vehicles.colVehicle')}</th>
                <th className="px-4 py-2 font-bold">{t('vehicles.colReg')}</th>
                <th className="px-4 py-2 font-bold">{t('vehicles.colCategory')}</th>
                <th className="px-4 py-2 font-bold">{t('common.coordinates')}</th>
                <th className="px-4 py-2 font-bold">{t('common.speed')}</th>
                <th className="px-4 py-2 font-bold">{t('vehicles.colNearestCp')}</th>
                <th className="px-4 py-2 font-bold">{t('vehicles.colRiskStatus')}</th>
                <th className="px-4 py-2 font-bold">{t('common.timestamp')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {records.slice(0, 100).map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2 font-bold text-navy-900">{r.vehicle_id}</td>
                  <td className="px-4 py-2 font-mono">{r.registration_number || '—'}</td>
                  <td className="px-4 py-2">{r.category ? tCategory(t, r.category) : '—'}</td>
                  <td className="px-4 py-2 font-mono text-[11px]">
                    {r.latitude.toFixed(5)}, {r.longitude.toFixed(5)}
                  </td>
                  <td className="px-4 py-2 font-mono">{r.speed_kmh.toFixed(1)} {t('common.kmh')}</td>
                  <td className="px-4 py-2 font-semibold text-teal-800">{r.check_post_id || '—'}</td>
                  <td className="px-4 py-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        r.risk_status === 'SUSPICIOUS'
                          ? 'bg-red-100 text-red-700'
                          : r.risk_status === 'UNDER_REVIEW'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {tRiskStatus(t, r.risk_status)}
                    </span>
                  </td>
                  <td className="px-4 py-2 font-mono text-[11px] text-slate-500">
                    {formatDateTimeIST(r.recorded_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
