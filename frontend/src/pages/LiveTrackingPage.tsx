import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Bell,
  FastForward,
  Pause,
  Play,
  RotateCcw,
  ShieldPlus,
  SkipForward,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTracking } from '../context/TrackingContext';
import { formatTimeIST } from '../api/client';
import { tCategory } from '../i18n/helpers';
import { GisMap } from '../components/GisMap';
import { VehicleDetailPanel } from '../components/VehicleDetailPanel';
import { CheckPostDetailPanel } from '../components/CheckPostDetailPanel';
import { LiveAlertDrawer } from '../components/LiveAlertDrawer';
import { AddCheckPostModal } from '../components/AddCheckPostModal';
import type { Vehicle } from '../types';

interface LiveTrackingPageProps {
  selectedVehicleId: string | null;
  selectedCheckPostId: string | null;
  onSelectVehicle: (id: string | null) => void;
  onSelectCheckPost: (id: string | null) => void;
  onViewHistory: (vehicleId: string) => void;
  openAddCpTrigger?: number;
}

export const LiveTrackingPage: React.FC<LiveTrackingPageProps> = ({
  selectedVehicleId,
  selectedCheckPostId,
  onSelectVehicle,
  onSelectCheckPost,
  onViewHistory,
}) => {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const {
    vehicles,
    previousVehiclesRef,
    lastUpdateEpoch,
    routes,
    checkPosts,
    alerts,
    simulation,
    startSim,
    pauseSim,
    resetSim,
    setSimSpeed,
    stepSimNow,
    refreshAll,
  } = useTracking();

  const [focusTarget, setFocusTarget] = useState<{ lat: number; lon: number; zoom?: number; seq: number } | null>(null);
  const [highlightRouteId, setHighlightRouteId] = useState<string | null>(null);
  const [showAddCp, setShowAddCp] = useState(false);
  const [pickCoordMode, setPickCoordMode] = useState(false);
  const [pickedCoords, setPickedCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [rightTab, setRightTab] = useState<'alerts' | 'fleet'>('alerts');
  const lastFocusedKeyRef = useRef<string | null>(null);

  const selectedVehicle = vehicles.find((v) => v.id === selectedVehicleId);
  const selectedCheckPost = checkPosts.find((cp) => cp.id === selectedCheckPostId);

  // Pan & zoom automatically when a vehicle or check post is passed in externally
  // (e.g., Check Post Management -> View on Map, or Alerts / Dashboard links)
  useEffect(() => {
    if (selectedCheckPostId && !selectedVehicleId) {
      const key = `cp:${selectedCheckPostId}`;
      if (lastFocusedKeyRef.current === key) return;
      const cp = checkPosts.find((c) => c.id === selectedCheckPostId);
      if (cp) {
        lastFocusedKeyRef.current = key;
        setFocusTarget({ lat: cp.latitude, lon: cp.longitude, zoom: 13, seq: Date.now() });
      }
      return;
    }
    if (selectedVehicleId) {
      const key = `v:${selectedVehicleId}`;
      if (lastFocusedKeyRef.current === key) return;
      const v = vehicles.find((item) => item.id === selectedVehicleId);
      if (v) {
        lastFocusedKeyRef.current = key;
        setHighlightRouteId(v.route_id);
        setFocusTarget({ lat: v.latitude, lon: v.longitude, zoom: 14, seq: Date.now() });
      }
      return;
    }
    lastFocusedKeyRef.current = null;
  }, [selectedCheckPostId, selectedVehicleId, checkPosts, vehicles]);

  const handleSelectVehicle = (id: string) => {
    onSelectCheckPost(null);
    onSelectVehicle(id);
    const v = vehicles.find((item) => item.id === id);
    if (v) {
      lastFocusedKeyRef.current = `v:${id}`;
      setHighlightRouteId(v.route_id);
      setFocusTarget({ lat: v.latitude, lon: v.longitude, zoom: 14, seq: Date.now() });
    }
  };

  const handleSelectCheckPost = (id: string) => {
    onSelectVehicle(null);
    onSelectCheckPost(id);
    const cp = checkPosts.find((item) => item.id === id);
    if (cp) {
      lastFocusedKeyRef.current = `cp:${id}`;
      setFocusTarget({ lat: cp.latitude, lon: cp.longitude, zoom: 13, seq: Date.now() });
    }
  };

  const handleClearSelection = () => {
    lastFocusedKeyRef.current = null;
    onSelectVehicle(null);
    onSelectCheckPost(null);
    setHighlightRouteId(null);
  };

  const handleFocusVehicle = (v: Vehicle) => {
    setFocusTarget({ lat: v.latitude, lon: v.longitude, zoom: 13, seq: Date.now() });
  };

  const suspiciousCount = vehicles.filter((v) => v.risk_status === 'SUSPICIOUS').length;
  const nearCpCount = vehicles.filter((v) => v.in_cp_proximity).length;

  return (
    <div className="flex flex-col h-full gap-3 p-3 lg:p-4 overflow-hidden">
      {/* Simulation Control Bar */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm px-3.5 py-2 flex flex-wrap items-center justify-between gap-2.5 flex-shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-navy-900 pr-2 border-r border-slate-200">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                simulation.running ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
              }`}
            />
            <span>{simulation.running ? t('tracking.liveSim') : t('tracking.simPaused')}</span>
          </div>

          <button
            onClick={simulation.running ? pauseSim : startSim}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
              simulation.running
                ? 'bg-amber-100 hover:bg-amber-200 text-amber-900'
                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
            }`}
          >
            {simulation.running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {simulation.running ? t('tracking.pause') : t('tracking.resume')}
          </button>

          <button
            onClick={stepSimNow}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1"
            title={t('tracking.stepNowTitle')}
          >
            <SkipForward className="w-3.5 h-3.5" />
            {t('tracking.stepNow')}
          </button>

          <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-0.5 text-[11px] font-bold">
            <FastForward className="w-3 h-3 text-slate-500 ml-1.5" />
            {[1, 2, 4].map((m) => (
              <button
                key={m}
                onClick={() => setSimSpeed(m)}
                className={`px-2 py-1 rounded-md transition ${
                  simulation.speed_multiplier === m
                    ? 'bg-navy-900 text-white'
                    : 'text-slate-600 hover:bg-white'
                }`}
              >
                {m}x
              </button>
            ))}
          </div>

          <button
            onClick={resetSim}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" /> {t('tracking.resetDemo')}
          </button>
        </div>

        <div className="flex items-center gap-2.5 text-[11px]">
          <div className="hidden xl:flex items-center gap-3 font-semibold text-slate-600 pr-2 border-r border-slate-200">
            <span>{t('tracking.fleet')} <strong className="text-navy-900">{vehicles.length}</strong></span>
            <span>{t('tracking.suspicious')} <strong className="text-red-600">{suspiciousCount}</strong></span>
            <span>{t('tracking.nearCp')} <strong className="text-amber-700">{nearCpCount}</strong></span>
            <span className="font-mono text-slate-500">
              {t('tracking.tick', { count: simulation.tick_count })} • {formatTimeIST(simulation.last_tick_at)}
            </span>
          </div>

          {isAdmin && (
            <button
              onClick={() => {
                setShowAddCp(true);
                setPickCoordMode(true);
              }}
              className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
            >
              <ShieldPlus className="w-3.5 h-3.5" />
              {t('tracking.addCheckPost')}
            </button>
          )}
        </div>
      </div>

      {/* Main Split: 70-75% GIS Map + 25-30% Right Detail/Alert Panel */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 relative">
        <div className="lg:col-span-8 xl:col-span-9 min-h-[420px] h-full relative">
          <GisMap
            vehicles={vehicles}
            previousVehiclesRef={previousVehiclesRef}
            lastUpdateEpoch={lastUpdateEpoch}
            intervalSeconds={simulation.interval_seconds}
            routes={routes}
            checkPosts={checkPosts}
            selectedVehicleId={selectedVehicleId}
            selectedCheckPostId={selectedCheckPostId}
            onSelectVehicle={handleSelectVehicle}
            onSelectCheckPost={handleSelectCheckPost}
            onClearSelection={handleClearSelection}
            focusTarget={focusTarget}
            highlightRouteId={highlightRouteId}
            pickCoordMode={pickCoordMode}
            pickedCoords={pickedCoords}
            onPickCoords={(lat, lon) => setPickedCoords({ lat, lon })}
          />

          {/* Floating Add Check Post Card when active */}
          {showAddCp && (
            <div className="absolute bottom-4 right-4 z-[1100] w-[360px] max-w-[92%]">
              <AddCheckPostModal
                existingCount={checkPosts.length}
                pickedCoords={pickedCoords}
                pickMode={pickCoordMode}
                onTogglePickMode={setPickCoordMode}
                onClose={() => {
                  setShowAddCp(false);
                  setPickCoordMode(false);
                  setPickedCoords(null);
                }}
                onCreated={(cpId) => {
                  setShowAddCp(false);
                  setPickedCoords(null);
                  refreshAll();
                  onSelectCheckPost(cpId);
                }}
              />
            </div>
          )}
        </div>

        {/* Right Side Panel */}
        <div className="lg:col-span-4 xl:col-span-3 min-h-[320px] h-full rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden flex flex-col">
          {selectedVehicleId ? (
            <VehicleDetailPanel
              vehicleId={selectedVehicleId}
              liveVehicle={selectedVehicle}
              onClose={() => {
                onSelectVehicle(null);
                setHighlightRouteId(null);
              }}
              onFocusOnMap={handleFocusVehicle}
              onViewHistory={onViewHistory}
              onViewRoute={(routeId) => {
                setHighlightRouteId(routeId);
                const r = routes.find((rt) => rt.id === routeId);
                if (r && r.coordinates.length > 0) {
                  const mid = r.coordinates[Math.floor(r.coordinates.length / 2)];
                  setFocusTarget({ lat: mid[0], lon: mid[1], zoom: 11, seq: Date.now() });
                }
              }}
              onUpdated={refreshAll}
            />
          ) : selectedCheckPostId ? (
            <CheckPostDetailPanel
              checkPostId={selectedCheckPostId}
              liveCheckPost={selectedCheckPost}
              onClose={() => onSelectCheckPost(null)}
              onSelectVehicle={handleSelectVehicle}
            />
          ) : (
            <div className="flex flex-col h-full">
              <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50">
                <button
                  onClick={() => setRightTab('alerts')}
                  className={`py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 border-b-2 transition ${
                    rightTab === 'alerts'
                      ? 'border-blue-600 text-blue-700 bg-white'
                      : 'border-transparent text-slate-500'
                  }`}
                >
                  <Bell className="w-3.5 h-3.5" />
                  {t('tracking.liveAlertsTab', { count: alerts.filter((a) => a.status === 'ACTIVE').length })}
                </button>
                <button
                  onClick={() => setRightTab('fleet')}
                  className={`py-2.5 text-xs font-bold border-b-2 transition ${
                    rightTab === 'fleet'
                      ? 'border-blue-600 text-blue-700 bg-white'
                      : 'border-transparent text-slate-500'
                  }`}
                >
                  {t('tracking.vehiclesTab', { count: vehicles.length })}
                </button>
              </div>
              {rightTab === 'alerts' ? (
                <div className="flex-1 min-h-0">
                  <LiveAlertDrawer
                    alerts={alerts}
                    onSelectVehicle={handleSelectVehicle}
                    onRefresh={refreshAll}
                  />
                </div>
              ) : (
                <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
                  {vehicles.map((v) => {
                    const dot =
                      v.risk_status === 'SUSPICIOUS'
                        ? 'bg-red-600'
                        : v.risk_status === 'UNDER_REVIEW' || v.in_cp_proximity
                        ? 'bg-amber-500'
                        : 'bg-emerald-600';
                    return (
                      <button
                        key={v.id}
                        onClick={() => handleSelectVehicle(v.id)}
                        className={`w-full text-left rounded-lg border px-2.5 py-2 text-xs transition hover:border-blue-400 ${
                          v.risk_status === 'SUSPICIOUS'
                            ? 'bg-red-50/70 border-red-200'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 font-extrabold text-navy-900">
                            <span className={`h-2 w-2 rounded-full ${dot}`} />
                            {v.id} • {tCategory(t, v.category)}
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-slate-600">
                            {v.speed_kmh.toFixed(0)} {t('common.kmh')}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-slate-500 mt-0.5">
                          <span className="font-mono">{v.registration_number}</span>
                          <span>{v.nearest_check_post_id} ({v.distance_to_cp_km.toFixed(1)} {t('common.km')})</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
