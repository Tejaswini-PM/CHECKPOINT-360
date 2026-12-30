import React, { useState } from 'react';
import { CheckCircle2, Crosshair, MapPin, ShieldPlus } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTracking } from '../context/TrackingContext';
import { GisMap } from '../components/GisMap';

interface AddCheckPostPageProps {
  onCheckPostCreated: (cpId: string) => void;
}

export const AddCheckPostPage: React.FC<AddCheckPostPageProps> = ({ onCheckPostCreated }) => {
  const { isAdmin } = useAuth();
  const { vehicles, previousVehiclesRef, lastUpdateEpoch, routes, checkPosts, simulation, refreshAll } =
    useTracking();

  const [name, setName] = useState('');
  const [policeStation, setPoliceStation] = useState('');
  const [district, setDistrict] = useState('Shivamogga');
  const [stateName, setStateName] = useState('Karnataka');
  const [address, setAddress] = useState('');
  const [jurisdiction, setJurisdiction] = useState('Shivamogga Sub-Division');
  const [corridorLabel, setCorridorLabel] = useState('South — Umblebailu – Chikkamagaluru Dir.');
  const [lat, setLat] = useState('13.829400');
  const [lon, setLon] = useState('75.591700');
  const [radiusKm, setRadiusKm] = useState('3.0');
  const [officerName, setOfficerName] = useState('');
  const [officerDesig, setOfficerDesig] = useState('Sub-Inspector (SI)');
  const [officerId, setOfficerId] = useState('');
  const [contact, setContact] = useState('');
  const [status, setStatus] = useState<'ACTIVE' | 'INCIDENT' | 'INACTIVE'>('ACTIVE');
  const [deployDate, setDeployDate] = useState(new Date().toISOString().slice(0, 10));
  const [remarks, setRemarks] = useState('');

  const [pickMode, setPickMode] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [createdId, setCreatedId] = useState<string | null>(null);

  const parsedLat = parseFloat(lat);
  const parsedLon = parseFloat(lon);
  const pickedCoords =
    !isNaN(parsedLat) && !isNaN(parsedLon) ? { lat: parsedLat, lon: parsedLon } : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setCreatedId(null);
    if (!isAdmin) {
      setError('Only District Senior Officers (admin) can create new check posts.');
      return;
    }
    setBusy(true);
    try {
      const res = await api.createCheckPost({
        name: name.trim(),
        location_desc: address.trim() || corridorLabel.trim(),
        district: district.trim(),
        state: stateName.trim(),
        address: address.trim(),
        jurisdiction: jurisdiction.trim(),
        corridor_label: corridorLabel.trim(),
        latitude: parsedLat,
        longitude: parsedLon,
        proximity_radius_km: parseFloat(radiusKm) || 3.0,
        officer_name: officerName.trim(),
        officer_designation: officerDesig.trim(),
        officer_code_manual: officerId.trim(),
        police_station: policeStation.trim(),
        contact_number: contact.trim(),
        status,
        deployment_date: deployDate,
        deployment_remarks: remarks.trim(),
      });
      setCreatedId(res.check_post.id);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save check post.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex items-center gap-2.5">
        <ShieldPlus className="w-5 h-5 text-teal-700" />
        <div>
          <h2 className="text-base font-extrabold text-navy-900">
            Field Operations — Add New Check Post / Station
          </h2>
          <p className="text-xs text-slate-500">
            Auto-generates unique Check-Post ID (CP-{String(checkPosts.length + 1).padStart(2, '0')}), plots immediately on the GIS map, and updates proximity alerts across all vehicles.
          </p>
        </div>
      </div>

      {!isAdmin && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
          Administrator authorization required: sign in as <strong>admin</strong> (District Senior Officer) to add or deactivate check posts.
        </div>
      )}

      {createdId && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-emerald-900 text-xs font-bold">
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            Check Post <strong className="font-mono">{createdId}</strong> saved to database and added live to the Shivamogga GIS map!
          </div>
          <button
            onClick={() => onCheckPostCreated(createdId)}
            className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center gap-1.5"
          >
            <MapPin className="w-3.5 h-3.5" /> Inspect {createdId} on Map
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <form onSubmit={handleSubmit} className="xl:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4 text-xs">
          <section className="space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-900 border-b border-slate-200 pb-1">
              1. Station Information
            </h3>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Check-Post ID</label>
                <input disabled value={`Auto (CP-${String(checkPosts.length + 1).padStart(2, '0')})`} className="w-full rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-2 font-mono text-slate-500" />
              </div>
              <div className="col-span-2">
                <label className="font-semibold text-slate-600 block mb-1">Check-Post Name *</label>
                <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g., Umblebailu South Check Post" className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div className="col-span-1">
                <label className="font-semibold text-slate-600 block mb-1">Police Station *</label>
                <input required value={policeStation} onChange={(e) => setPoliceStation(e.target.value)} placeholder="Tunga Nagar PS" className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">District</label>
                <input value={district} onChange={(e) => setDistrict(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">State</label>
                <input value={stateName} onChange={(e) => setStateName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
            </div>
            <div>
              <label className="font-semibold text-slate-600 block mb-1">Complete Address *</label>
              <input required value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Highway junction, landmark, taluk..." className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
            </div>
          </section>

          <section className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-1">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-900">
                2. Geographical Information
              </h3>
              <button
                type="button"
                onClick={() => setPickMode((p) => !p)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 ${
                  pickMode ? 'bg-blue-700 text-white' : 'bg-blue-50 text-blue-700 border border-blue-200'
                }`}
              >
                <Crosshair className="w-3 h-3" /> {pickMode ? 'Click Map Active' : 'Enable Map Picker'}
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Latitude *</label>
                <input required type="number" step="any" value={lat} onChange={(e) => setLat(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Longitude *</label>
                <input required type="number" step="any" value={lon} onChange={(e) => setLon(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Radius (km)</label>
                <input type="number" step="0.5" min="0.5" max="15" value={radiusKm} onChange={(e) => setRadiusKm(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Jurisdiction</label>
                <input value={jurisdiction} onChange={(e) => setJurisdiction(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Nearby Road / Corridor</label>
                <input value={corridorLabel} onChange={(e) => setCorridorLabel(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
            </div>
          </section>

          <section className="space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-900 border-b border-slate-200 pb-1">
              3. Officer &amp; Operational Information
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Assigned Officer Name *</label>
                <input required value={officerName} onChange={(e) => setOfficerName(e.target.value)} placeholder="e.g., SI Kiran Gowda" className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Designation</label>
                <input value={officerDesig} onChange={(e) => setOfficerDesig(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Officer ID</label>
                <input value={officerId} onChange={(e) => setOfficerId(e.target.value)} placeholder="e.g., KAR-SHM-208" className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Contact Number *</label>
                <input required value={contact} onChange={(e) => setContact(e.target.value)} placeholder="+91-8182-..." className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Operational Status</label>
                <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold">
                  <option value="ACTIVE">Active (Green)</option>
                  <option value="INCIDENT">Incident Reported (Red)</option>
                  <option value="INACTIVE">Inactive (Gray)</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Deployment Date</label>
                <input type="date" value={deployDate} onChange={(e) => setDeployDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
            </div>
            <div>
              <label className="font-semibold text-slate-600 block mb-1">Deployment Remarks</label>
              <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Shift schedule, equipment notes..." className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
            </div>
          </section>

          <button
            type="submit"
            disabled={busy || !isAdmin}
            className="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold transition disabled:opacity-50"
          >
            {busy ? 'Saving Check Post...' : 'Save Check Post'}
          </button>
        </form>

        <div className="xl:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm p-3 flex flex-col">
          <div className="text-xs font-extrabold text-navy-900 mb-2 px-1">
            Click anywhere on the GIS map to place the new station marker
          </div>
          <div className="flex-1 min-h-[480px]">
            <GisMap
              vehicles={vehicles}
              previousVehiclesRef={previousVehiclesRef}
              lastUpdateEpoch={lastUpdateEpoch}
              intervalSeconds={simulation.interval_seconds}
              routes={routes}
              checkPosts={checkPosts}
              selectedVehicleId={null}
              selectedCheckPostId={null}
              onSelectVehicle={() => {}}
              onSelectCheckPost={onCheckPostCreated}
              pickCoordMode={pickMode}
              pickedCoords={pickedCoords}
              onPickCoords={(la, lo) => {
                setLat(la.toFixed(6));
                setLon(lo.toFixed(6));
              }}
              compact
            />
          </div>
        </div>
      </div>
    </div>
  );
};
