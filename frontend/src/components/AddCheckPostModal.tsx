import React, { useEffect, useState } from 'react';
import { Crosshair, ShieldPlus, X } from 'lucide-react';
import { api } from '../api/client';

interface AddCheckPostModalProps {
  existingCount: number;
  pickedCoords: { lat: number; lon: number } | null;
  pickMode: boolean;
  onTogglePickMode: (enabled: boolean) => void;
  onClose: () => void;
  onCreated: (cpId: string) => void;
}

export const AddCheckPostModal: React.FC<AddCheckPostModalProps> = ({
  existingCount,
  pickedCoords,
  pickMode,
  onTogglePickMode,
  onClose,
  onCreated,
}) => {
  const nextNum = String(existingCount + 1).padStart(2, '0');
  const [id, setId] = useState(`CP-${nextNum}`);
  const [name, setName] = useState('Umblebailu South Check Post');
  const [locationDesc, setLocationDesc] = useState('Umblebailu – NR Pura Road, South Corridor');
  const [corridorLabel, setCorridorLabel] = useState('South — Umblebailu – Chikkamagaluru Dir.');
  const [lat, setLat] = useState('13.8294');
  const [lon, setLon] = useState('75.5917');
  const [officerName, setOfficerName] = useState('SI Kiran Gowda');
  const [officerDesig, setOfficerDesig] = useState('Sub-Inspector (SI)');
  const [policeStation, setPoliceStation] = useState('Tunga Nagar PS, Shivamogga');
  const [contact, setContact] = useState('+91-8182-255108 (Demo)');
  const [status, setStatus] = useState<'ACTIVE' | 'INCIDENT' | 'INACTIVE'>('ACTIVE');
  const [radiusKm, setRadiusKm] = useState('3.0');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (pickedCoords) {
      setLat(pickedCoords.lat.toFixed(6));
      setLon(pickedCoords.lon.toFixed(6));
    }
  }, [pickedCoords]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await api.createCheckPost({
        id: id.trim().toUpperCase(),
        name: name.trim(),
        location_desc: locationDesc.trim(),
        latitude: parseFloat(lat),
        longitude: parseFloat(lon),
        officer_name: officerName.trim(),
        officer_designation: officerDesig.trim(),
        police_station: policeStation.trim(),
        contact_number: contact.trim(),
        status,
        proximity_radius_km: parseFloat(radiusKm) || 2.5,
        corridor_label: corridorLabel.trim(),
      });
      onTogglePickMode(false);
      onCreated(res.check_post.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create check post');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden w-full max-w-md">
      <div className="px-4 py-3 bg-navy-900 text-white flex items-center justify-between">
        <div className="flex items-center gap-2 font-extrabold text-sm">
          <ShieldPlus className="w-4 h-4 text-sky-400" />
          Add New Check Post
        </div>
        <button
          onClick={() => {
            onTogglePickMode(false);
            onClose();
          }}
          className="p-1 rounded hover:bg-white/10"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-4 space-y-2.5 text-xs max-h-[80vh] overflow-y-auto">
        {error && (
          <div className="rounded-lg bg-red-50 border border-red-200 text-red-800 px-3 py-2 text-xs">
            {error}
          </div>
        )}

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="font-semibold text-slate-600 block mb-1">Check-Post ID</label>
            <input
              required
              value={id}
              onChange={(e) => setId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono font-bold"
            />
          </div>
          <div className="col-span-2">
            <label className="font-semibold text-slate-600 block mb-1">Check-Post Name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
          </div>
        </div>

        <div>
          <label className="font-semibold text-slate-600 block mb-1">Location Description</label>
          <input
            required
            value={locationDesc}
            onChange={(e) => setLocationDesc(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
          />
        </div>

        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-bold text-blue-900">Geographical Coordinates</span>
            <button
              type="button"
              onClick={() => onTogglePickMode(!pickMode)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition ${
                pickMode
                  ? 'bg-blue-700 text-white'
                  : 'bg-white text-blue-700 border border-blue-300 hover:bg-blue-100'
              }`}
            >
              <Crosshair className="w-3 h-3" />
              {pickMode ? 'Click Map Now...' : 'Pick on GIS Map'}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              required
              type="number"
              step="any"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              placeholder="Latitude"
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
            />
            <input
              required
              type="number"
              step="any"
              value={lon}
              onChange={(e) => setLon(e.target.value)}
              placeholder="Longitude"
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="font-semibold text-slate-600 block mb-1">Assigned Officer</label>
            <input
              required
              value={officerName}
              onChange={(e) => setOfficerName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="font-semibold text-slate-600 block mb-1">Designation</label>
            <input
              required
              value={officerDesig}
              onChange={(e) => setOfficerDesig(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
          </div>
        </div>

        <div>
          <label className="font-semibold text-slate-600 block mb-1">Police Station</label>
          <input
            required
            value={policeStation}
            onChange={(e) => setPoliceStation(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
          />
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-1">
            <label className="font-semibold text-slate-600 block mb-1">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as 'ACTIVE' | 'INCIDENT' | 'INACTIVE')}
              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 bg-white"
            >
              <option value="ACTIVE">Active</option>
              <option value="INCIDENT">Incident</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </div>
          <div className="col-span-1">
            <label className="font-semibold text-slate-600 block mb-1">Radius (km)</label>
            <input
              type="number"
              step="0.5"
              min="0.5"
              max="15"
              value={radiusKm}
              onChange={(e) => setRadiusKm(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
            />
          </div>
          <div className="col-span-1">
            <label className="font-semibold text-slate-600 block mb-1">Contact</label>
            <input
              required
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 font-mono text-[11px]"
            />
          </div>
        </div>

        <div>
          <label className="font-semibold text-slate-600 block mb-1">Corridor Label</label>
          <input
            value={corridorLabel}
            onChange={(e) => setCorridorLabel(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
          />
        </div>

        <div className="pt-2 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              onTogglePickMode(false);
              onClose();
            }}
            className="px-3 py-2 rounded-lg text-slate-600 hover:bg-slate-100 font-semibold"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-bold disabled:opacity-60"
          >
            {submitting ? 'Saving Check Post...' : 'Save Check Post'}
          </button>
        </div>
      </form>
    </div>
  );
};
