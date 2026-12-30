import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Crosshair, MapPin, ShieldPlus } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTracking } from '../context/TrackingContext';
import { GisMap } from '../components/GisMap';

interface AddCheckPostPageProps {
  onCheckPostCreated: (cpId: string) => void;
}

export const AddCheckPostPage: React.FC<AddCheckPostPageProps> = ({ onCheckPostCreated }) => {
  const { t } = useTranslation();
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
            {t('checkposts.addPageTitle')}
          </h2>
          <p className="text-xs text-slate-500">
            {t('checkposts.addPageSub', { id: `CP-${String(checkPosts.length + 1).padStart(2, '0')}` })}
          </p>
        </div>
      </div>

      {!isAdmin && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
          {t('checkposts.adminRequired')}
        </div>
      )}

      {createdId && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-emerald-900 text-xs font-bold">
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            {t('checkposts.cpCreatedMsg', { id: createdId })}
          </div>
          <button
            onClick={() => onCheckPostCreated(createdId)}
            className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center gap-1.5"
          >
            <MapPin className="w-3.5 h-3.5" /> {t('checkposts.inspectOnMap', { id: createdId })}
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
              {t('checkposts.sec1StationInfo')}
            </h3>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">{t('checkposts.cpId')}</label>
                <input disabled value={`CP-${String(checkPosts.length + 1).padStart(2, '0')}`} className="w-full rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-2 font-mono text-slate-500" />
              </div>
              <div className="col-span-2">
                <label className="font-semibold text-slate-600 block mb-1">{t('checkposts.cpName')} *</label>
                <input required value={name} onChange={(e) => setName(e.target.value)} placeholder={t('checkposts.cpNamePlaceholder')} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div className="col-span-1">
                <label className="font-semibold text-slate-600 block mb-1">{t('common.policeStation')} *</label>
                <input required value={policeStation} onChange={(e) => setPoliceStation(e.target.value)} placeholder="Tunga Nagar PS" className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">{t('common.district')}</label>
                <input value={district} onChange={(e) => setDistrict(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">{t('common.state')}</label>
                <input value={stateName} onChange={(e) => setStateName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
            </div>
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('checkposts.completeAddress')}</label>
              <input required value={address} onChange={(e) => setAddress(e.target.value)} placeholder={t('checkposts.addressPlaceholder')} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
            </div>
          </section>

          <section className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-1">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-900">
                {t('checkposts.sec2GeoInfo')}
              </h3>
              <button
                type="button"
                onClick={() => setPickMode((p) => !p)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 ${
                  pickMode ? 'bg-blue-700 text-white' : 'bg-blue-50 text-blue-700 border border-blue-200'
                }`}
              >
                <Crosshair className="w-3 h-3" /> {pickMode ? t('checkposts.clickMapActive') : t('checkposts.enableMapPicker')}
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">{t('common.latitude')} *</label>
                <input required type="number" step="any" value={lat} onChange={(e) => setLat(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">{t('common.longitude')} *</label>
                <input required type="number" step="any" value={lon} onChange={(e) => setLon(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">{t('common.radiusKm')}</label>
                <input type="number" step="0.5" min="0.5" max="15" value={radiusKm} onChange={(e) => setRadiusKm(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">{t('common.jurisdiction')}</label>
                <input value={jurisdiction} onChange={(e) => setJurisdiction(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">{t('checkposts.nearbyCorridor')}</label>
                <input value={corridorLabel} onChange={(e) => setCorridorLabel(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
            </div>
          </section>

          <section className="space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-900 border-b border-slate-200 pb-1">
              {t('checkposts.sec3OfficerInfo')}
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">{t('checkposts.officerName')}</label>
                <input required value={officerName} onChange={(e) => setOfficerName(e.target.value)} placeholder="e.g., SI Kiran Gowda" className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">{t('common.designation')}</label>
                <input value={officerDesig} onChange={(e) => setOfficerDesig(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">{t('checkposts.officerId')}</label>
                <input value={officerId} onChange={(e) => setOfficerId(e.target.value)} placeholder="KAR-SHM-208" className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">{t('checkposts.contactNumber')}</label>
                <input required value={contact} onChange={(e) => setContact(e.target.value)} placeholder="+91-8182-..." className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">{t('checkposts.operationalStatus')}</label>
                <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold">
                  <option value="ACTIVE">{t('common.active')}</option>
                  <option value="INCIDENT">{t('common.incident')}</option>
                  <option value="INACTIVE">{t('common.inactive')}</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">{t('checkposts.deploymentDate')}</label>
                <input type="date" value={deployDate} onChange={(e) => setDeployDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
            </div>
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('checkposts.deploymentRemarks')}</label>
              <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder={t('checkposts.deploymentRemarksPlaceholder')} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
            </div>
          </section>

          <button
            type="submit"
            disabled={busy || !isAdmin}
            className="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold transition disabled:opacity-50"
          >
            {busy ? t('checkposts.savingCheckPost') : t('checkposts.saveCheckPost')}
          </button>
        </form>

        <div className="xl:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm p-3 flex flex-col">
          <div className="text-xs font-extrabold text-navy-900 mb-2 px-1">
            {t('checkposts.clickMapHint')}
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
