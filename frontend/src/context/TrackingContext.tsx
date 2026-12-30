import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import i18n from '../i18n/i18n';
import { api, getWsUrl } from '../api/client';
import type { AlertItem, CheckPost, RouteCorridor, SimulationStatus, Vehicle } from '../types';
import { useAuth } from './AuthContext';

export interface ToastNotice {
  id: string;
  severity: 'CRITICAL' | 'WARNING' | 'INFO' | 'RESOLVED';
  title: string;
  message: string;
  vehicleId?: string | null;
}

interface TrackingContextValue {
  vehicles: Vehicle[];
  previousVehiclesRef: React.MutableRefObject<Map<string, { lat: number; lon: number; heading: number }>>;
  lastUpdateEpoch: number;
  routes: RouteCorridor[];
  checkPosts: CheckPost[];
  alerts: AlertItem[];
  simulation: SimulationStatus;
  wsConnected: boolean;
  wsStatusText: string;
  activeAlertCount: number;
  toasts: ToastNotice[];
  dismissToast: (id: string) => void;
  refreshAll: () => Promise<void>;
  startSim: () => Promise<void>;
  pauseSim: () => Promise<void>;
  resetSim: () => Promise<void>;
  setSimSpeed: (multiplier: number) => Promise<void>;
  stepSimNow: () => Promise<void>;
}

const defaultSim: SimulationStatus = {
  running: true,
  interval_seconds: 10,
  speed_multiplier: 1.0,
  tick_count: 0,
  last_tick_at: null,
};

const TrackingContext = createContext<TrackingContextValue | null>(null);

export const TrackingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token, user } = useAuth();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [routes, setRoutes] = useState<RouteCorridor[]>([]);
  const [checkPosts, setCheckPosts] = useState<CheckPost[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [simulation, setSimulation] = useState<SimulationStatus>(defaultSim);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsStatusText, setWsStatusText] = useState('Offline');
  const [lastUpdateEpoch, setLastUpdateEpoch] = useState<number>(Date.now());
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const previousVehiclesRef = useRef<Map<string, { lat: number; lon: number; heading: number }>>(new Map());
  const currentVehiclesRef = useRef<Vehicle[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const pushToast = useCallback((notice: Omit<ToastNotice, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [{ ...notice, id }, ...prev].slice(0, 4));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 6000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const applyVehiclesUpdate = useCallback((incoming: Vehicle[]) => {
    // Save previous positions for smooth frontend interpolation
    const prevMap = new Map<string, { lat: number; lon: number; heading: number }>();
    for (const v of currentVehiclesRef.current) {
      prevMap.set(v.id, { lat: v.latitude, lon: v.longitude, heading: v.heading_deg });
    }
    previousVehiclesRef.current = prevMap;
    currentVehiclesRef.current = incoming;
    setVehicles(incoming);
    setLastUpdateEpoch(Date.now());
  }, []);

  const refreshAll = useCallback(async () => {
    if (!token) return;
    try {
      const [live, alertRes] = await Promise.all([api.liveTracking(), api.listAlerts()]);
      applyVehiclesUpdate(live.vehicles);
      setRoutes(live.routes);
      setCheckPosts(live.check_posts);
      setSimulation(live.simulation);
      setAlerts(alertRes.alerts);
    } catch (err) {
      console.error('Failed to refresh tracking state:', err);
    }
  }, [token, applyVehiclesUpdate]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Load initial REST snapshot + connect single shared WebSocket with auto-reconnect
  useEffect(() => {
    if (!token || !user) {
      setVehicles([]);
      setCheckPosts([]);
      setRoutes([]);
      setAlerts([]);
      setWsConnected(false);
      setWsStatusText('Offline');
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    refreshAll();

    let attempt = 0;
    const connectWs = () => {
      if (!mountedRef.current || !token) return;
      setWsStatusText(attempt === 0 ? 'Connecting...' : 'Reconnecting...');
      const ws = new WebSocket(getWsUrl(token));
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        if (!mountedRef.current) return;
        setWsConnected(true);
        setWsStatusText('LIVE');
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.simulation) setSimulation(data.simulation);
          if (Array.isArray(data.vehicles)) applyVehiclesUpdate(data.vehicles);
          if (Array.isArray(data.check_posts)) setCheckPosts(data.check_posts);
          if (Array.isArray(data.alerts)) {
            setAlerts(data.alerts);
          } else if (Array.isArray(data.new_alerts) && data.new_alerts.length > 0) {
            setAlerts((prev) => {
              const existingIds = new Set(prev.map((a) => a.id));
              const fresh = (data.new_alerts as AlertItem[]).filter((a) => !existingIds.has(a.id));
              return [...fresh, ...prev].slice(0, 100);
            });
          }

          if (Array.isArray(data.new_alerts) && data.new_alerts.length > 0 && data.type !== 'state_sync') {
            for (const a of data.new_alerts as AlertItem[]) {
              pushToast({
                severity: a.severity,
                title: a.title,
                message: a.reason,
                vehicleId: a.vehicle_id,
              });
            }
          }
        } catch (err) {
          console.error('WS parse error:', err);
        }
      };

      ws.onerror = () => {
        ws.close();
      };

      ws.onclose = () => {
        if (!mountedRef.current) return;
        setWsConnected(false);
        setWsStatusText('Reconnecting...');
        attempt += 1;
        const delay = Math.min(8000, 1000 * attempt);
        reconnectTimerRef.current = window.setTimeout(connectWs, delay);
      };
    };

    connectWs();

    return () => {
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [token, user, refreshAll, applyVehiclesUpdate, pushToast]);

  const startSim = useCallback(async () => {
    const res = await api.startSimulation();
    setSimulation(res);
    pushToast({ severity: 'INFO', title: i18n.t('tracking.simResumed'), message: res.message });
  }, [pushToast]);

  const pauseSim = useCallback(async () => {
    const res = await api.pauseSimulation();
    setSimulation(res);
    pushToast({ severity: 'WARNING', title: i18n.t('tracking.simPausedTitle'), message: res.message });
  }, [pushToast]);

  const resetSim = useCallback(async () => {
    const res = await api.resetSimulation();
    setSimulation(res);
    await refreshAll();
    pushToast({ severity: 'INFO', title: i18n.t('tracking.demoResetComplete'), message: res.message });
  }, [refreshAll, pushToast]);

  const setSimSpeed = useCallback(async (multiplier: number) => {
    const res = await api.setSimulationSpeed(multiplier);
    setSimulation(res);
  }, []);

  const stepSimNow = useCallback(async () => {
    const res = await api.stepSimulationNow();
    setSimulation(res);
  }, []);

  const activeAlertCount = alerts.filter((a) => a.status === 'ACTIVE').length;

  return (
    <TrackingContext.Provider
      value={{
        vehicles,
        previousVehiclesRef,
        lastUpdateEpoch,
        routes,
        checkPosts,
        alerts,
        simulation,
        wsConnected,
        wsStatusText,
        activeAlertCount,
        toasts,
        dismissToast,
        refreshAll,
        startSim,
        pauseSim,
        resetSim,
        setSimSpeed,
        stepSimNow,
      }}
    >
      {children}
    </TrackingContext.Provider>
  );
};

export function useTracking(): TrackingContextValue {
  const ctx = useContext(TrackingContext);
  if (!ctx) throw new Error('useTracking must be used inside TrackingProvider');
  return ctx;
}
