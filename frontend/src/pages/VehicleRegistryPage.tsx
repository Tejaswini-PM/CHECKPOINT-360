import React, { useMemo, useState } from 'react';
import { Bike, Bus, Car, MapPin, Search, Truck } from 'lucide-react';
import { useTracking } from '../context/TrackingContext';
import { formatTimeIST } from '../api/client';

interface VehicleRegistryPageProps {
  onInspectVehicle: (vehicleId: string) => void;
}

const CatIcon = ({ category }: { category: string }) => {
  switch (category) {
    case 'Bike':
      return <Bike className="w-4 h-4" />;
    case 'Truck':
      return <Truck className="w-4 h-4" />;
    case 'Bus':
      return <Bus className="w-4 h-4" />;
    default:
      return <Car className="w-4 h-4" />;
  }
};

export const VehicleRegistryPage: React.FC<VehicleRegistryPageProps> = ({ onInspectVehicle }) => {
  const { vehicles } = useTracking();
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('ALL');
  const [riskFilter, setRiskFilter] = useState('ALL');

  const filtered = useMemo(() => {
    return vehicles.filter((v) => {
      if (catFilter !== 'ALL' && v.category !== catFilter) return false;
      if (riskFilter !== 'ALL' && v.risk_status !== riskFilter) return false;
      if (search.trim()) {
        const s = search.trim().toLowerCase();
        return (
          v.id.toLowerCase().includes(s) ||
          v.registration_number.toLowerCase().includes(s) ||
          v.origin.toLowerCase().includes(s) ||
          v.destination.toLowerCase().includes(s)
        );
      }
      return true;
    });
  }, [vehicles, search, catFilter, riskFilter]);

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-navy-900">
            Vehicle Registry ({filtered.length} / {vehicles.length} Simulated Records)
          </h2>
          <p className="text-xs text-slate-500">
            8 Cars • 5 Bikes • 4 Trucks • 3 Buses — Synthetic Karnataka-style demo registration numbers
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ID, reg no, town..."
              className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs focus:outline-none focus:border-blue-500 w-52"
            />
          </div>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white font-semibold"
          >
            <option value="ALL">All Categories</option>
            <option value="Car">Car</option>
            <option value="Bike">Bike</option>
            <option value="Truck">Truck</option>
            <option value="Bus">Bus</option>
          </select>
          <select
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white font-semibold"
          >
            <option value="ALL">All Statuses</option>
            <option value="NORMAL">Normal</option>
            <option value="SUSPICIOUS">Suspicious</option>
            <option value="UNDER_REVIEW">Under Review</option>
          </select>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3 font-bold">Vehicle</th>
                <th className="px-4 py-3 font-bold">Registration</th>
                <th className="px-4 py-3 font-bold">Category</th>
                <th className="px-4 py-3 font-bold">Route</th>
                <th className="px-4 py-3 font-bold">Speed / Dir</th>
                <th className="px-4 py-3 font-bold">Nearest CP</th>
                <th className="px-4 py-3 font-bold">Risk Status</th>
                <th className="px-4 py-3 font-bold">Updated</th>
                <th className="px-4 py-3 font-bold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((v) => {
                const badge =
                  v.risk_status === 'SUSPICIOUS'
                    ? 'bg-red-100 text-red-700 border-red-200'
                    : v.risk_status === 'UNDER_REVIEW'
                    ? 'bg-amber-100 text-amber-800 border-amber-200'
                    : 'bg-emerald-100 text-emerald-800 border-emerald-200';
                return (
                  <tr
                    key={v.id}
                    className={`hover:bg-blue-50/40 transition ${
                      v.risk_status === 'SUSPICIOUS' ? 'bg-red-50/35' : ''
                    }`}
                  >
                    <td className="px-4 py-2.5 font-extrabold text-navy-900">{v.id}</td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-slate-800">
                      {v.registration_number}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                        <CatIcon category={v.category} /> {v.category}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {v.origin} → {v.destination}
                    </td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-navy-900">
                      {v.speed_kmh.toFixed(1)} km/h • {v.compass_dir}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="font-semibold text-teal-800">{v.nearest_check_post_id}</span>
                      <span className="text-slate-400 ml-1">({v.distance_to_cp_km.toFixed(1)} km)</span>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge}`}>
                        {v.risk_status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">
                      {formatTimeIST(v.last_updated)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        onClick={() => onInspectVehicle(v.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-navy-900 hover:bg-blue-700 text-white text-[11px] font-bold transition"
                      >
                        <MapPin className="w-3 h-3" /> Locate
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
