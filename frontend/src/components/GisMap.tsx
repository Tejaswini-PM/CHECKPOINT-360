import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import L from 'leaflet';
import {
  AlertTriangle,
  Crosshair,
  Eye,
  Layers,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Navigation,
  Plus,
  RotateCcw,
  Route,
  Satellite,
  Search,
  Shield,
  X,
} from 'lucide-react';
import { formatTimeIST } from '../api/client';
import i18n from '../i18n/i18n';
import { tCategory, tCheckPostStatus, tRiskStatus } from '../i18n/helpers';
import type { CheckPost, RouteCorridor, Vehicle } from '../types';
import {
  createCheckPostDivIcon,
  createTownLabelIcon,
  createVehicleDivIcon,
} from '../utils/mapIcons';

function escapeHtml(val: string | number | null | undefined): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeSearchToken(val: string): string {
  return val.toLowerCase().replace(/[\s\-_]/g, '');
}

function buildVehiclePopupHtml(v: Vehicle): string {
  const t = i18n.t.bind(i18n);
  const isSusp = v.risk_status === 'SUSPICIOUS';
  const isReview = v.risk_status === 'UNDER_REVIEW';
  const statusColor = isSusp ? '#ef4444' : isReview ? '#f59e0b' : '#22c55e';
  const statusBg = isSusp ? '#450a0a' : isReview ? '#451a03' : '#052e16';
  const statusLabel = tRiskStatus(t, v.risk_status);
  const cpText = v.nearest_check_post_id
    ? `${v.nearest_check_post_id}${v.nearest_check_post_name ? ' — ' + v.nearest_check_post_name : ''}`
    : t('common.unassigned');
  const inspText = v.inspection_id_latest
    ? `${v.inspection_id_latest} (${statusLabel})`
    : statusLabel;
  const locText = `${v.latitude.toFixed(5)}, ${v.longitude.toFixed(5)}`;
  const lastUpdated = v.last_updated ? formatTimeIST(v.last_updated) : '—';

  return `
    <div style="font-family:Inter,'Noto Sans Kannada','Noto Sans Devanagari',system-ui,sans-serif;font-size:11px;line-height:1.45;color:#0f172a;">
      <div style="background:#0a1628;color:#fff;padding:8px 28px 8px 11px;border-bottom:2px solid #22d3ee;">
        <div style="font-size:9px;letter-spacing:0.08em;text-transform:uppercase;color:#67e8f9;font-weight:700;">${escapeHtml(t('map.popupSelectedVehicle'))} • ${escapeHtml(v.id)}</div>
        <div style="font-size:13px;font-weight:800;font-family:ui-monospace,monospace;color:#fef08a;margin-top:1px;">${escapeHtml(v.registration_number)}</div>
      </div>
      <div style="padding:8px 11px;background:#fff;display:grid;gap:4px;">
        <div style="display:flex;justify-content:space-between;gap:8px;">
          <span style="color:#64748b;font-weight:600;">${escapeHtml(t('map.popupType'))}</span>
          <span style="font-weight:700;text-align:right;">${escapeHtml(tCategory(t, v.category))}${v.make_model ? ' • ' + escapeHtml(v.make_model) : ''}</span>
        </div>
        <div style="display:flex;justify-content:space-between;gap:8px;">
          <span style="color:#64748b;font-weight:600;">${escapeHtml(t('map.popupLocation'))}</span>
          <span style="font-family:ui-monospace,monospace;font-size:10px;font-weight:700;text-align:right;">${escapeHtml(locText)}</span>
        </div>
        <div style="display:flex;justify-content:space-between;gap:8px;">
          <span style="color:#64748b;font-weight:600;">${escapeHtml(t('map.popupRoute'))}</span>
          <span style="font-weight:600;text-align:right;">${escapeHtml(v.origin)} → ${escapeHtml(v.destination)}</span>
        </div>
        <div style="display:flex;justify-content:space-between;gap:8px;">
          <span style="color:#64748b;font-weight:600;">${escapeHtml(t('map.popupAssignedCp'))}</span>
          <span style="font-weight:700;text-align:right;color:#0f766e;">${escapeHtml(cpText)}</span>
        </div>
        <div style="display:flex;justify-content:space-between;gap:8px;">
          <span style="color:#64748b;font-weight:600;">${escapeHtml(t('map.popupLastGps'))}</span>
          <span style="font-family:ui-monospace,monospace;font-size:10px;font-weight:700;">${escapeHtml(lastUpdated)}</span>
        </div>
        <div style="display:flex;justify-content:space-between;gap:8px;">
          <span style="color:#64748b;font-weight:600;">${escapeHtml(t('map.popupInspection'))}</span>
          <span style="font-weight:700;text-align:right;">${escapeHtml(inspText)}</span>
        </div>
        <div style="margin-top:3px;padding:4px 7px;border-radius:6px;background:${statusBg};color:${statusColor};border:1px solid ${statusColor};font-weight:800;font-size:10px;text-align:center;">
          ${isSusp ? `⚠ ${escapeHtml(t('map.popupSuspFlag'))}` : escapeHtml(statusLabel)}
          ${isSusp && v.flag_reason ? `<div style="font-weight:500;color:#fecaca;margin-top:2px;">${escapeHtml(v.flag_reason)}</div>` : ''}
        </div>
      </div>
    </div>
  `;
}

function buildCheckPostPopupHtml(cp: CheckPost): string {
  const t = i18n.t.bind(i18n);
  const statusColor =
    cp.status === 'ACTIVE' ? '#22c55e' : cp.status === 'INCIDENT' ? '#ef4444' : '#94a3b8';
  const officerName = cp.officer?.name || t('common.unassigned');
  const officerDesig = cp.officer?.designation ? ` (${cp.officer.designation})` : '';
  const direction = cp.corridor_label || cp.location_desc || t('map.centralHub');
  const coords = `${cp.latitude.toFixed(5)}, ${cp.longitude.toFixed(5)}`;

  return `
    <div style="font-family:Inter,'Noto Sans Kannada','Noto Sans Devanagari',system-ui,sans-serif;font-size:11px;line-height:1.45;color:#0f172a;">
      <div style="background:#083344;color:#fff;padding:8px 28px 8px 11px;border-bottom:2px solid #fde047;">
        <div style="font-size:9px;letter-spacing:0.08em;text-transform:uppercase;color:#67e8f9;font-weight:700;">${escapeHtml(t('map.popupSelectedCp'))}</div>
        <div style="font-size:13px;font-weight:800;color:#fef08a;margin-top:1px;">${escapeHtml(cp.id)} — ${escapeHtml(cp.name)}</div>
      </div>
      <div style="padding:8px 11px;background:#fff;display:grid;gap:4px;">
        <div style="display:flex;justify-content:space-between;gap:8px;">
          <span style="color:#64748b;font-weight:600;">${escapeHtml(t('map.popupAssignedOfficer'))}</span>
          <span style="font-weight:800;text-align:right;color:#0a1628;">${escapeHtml(officerName)}${escapeHtml(officerDesig)}</span>
        </div>
        <div style="display:flex;justify-content:space-between;gap:8px;">
          <span style="color:#64748b;font-weight:600;">${escapeHtml(t('map.popupCorridorDir'))}</span>
          <span style="font-weight:700;text-align:right;">${escapeHtml(direction)}</span>
        </div>
        <div style="display:flex;justify-content:space-between;gap:8px;">
          <span style="color:#64748b;font-weight:600;">${escapeHtml(t('map.popupGpsCoords'))}</span>
          <span style="font-family:ui-monospace,monospace;font-size:10px;font-weight:700;">${escapeHtml(coords)}</span>
        </div>
        <div style="display:flex;justify-content:space-between;gap:8px;">
          <span style="color:#64748b;font-weight:600;">${escapeHtml(t('map.popupNearbyVehicles'))}</span>
          <span style="font-weight:800;color:#0f766e;">${escapeHtml(cp.nearby_vehicles_count)}</span>
        </div>
        <div style="display:flex;justify-content:space-between;gap:8px;">
          <span style="color:#64748b;font-weight:600;">${escapeHtml(t('map.popupSuspNearby'))}</span>
          <span style="font-weight:800;color:${cp.nearby_suspicious_count > 0 ? '#dc2626' : '#475569'};">${escapeHtml(cp.nearby_suspicious_count)}</span>
        </div>
        <div style="margin-top:3px;padding:4px 7px;border-radius:6px;background:#0a1628;color:${statusColor};border:1px solid ${statusColor};font-weight:800;font-size:10px;text-align:center;">
          ${escapeHtml(t('map.popupStatus'))}: ${escapeHtml(tCheckPostStatus(t, cp.status))}
        </div>
      </div>
    </div>
  `;
}

const SHIVAMOGGA_CENTER: [number, number] = [13.9299, 75.5681];
const DEFAULT_ZOOM = 10;

// Key Shivamogga district towns requested by spec
const DISTRICT_TOWNS: { name: string; lat: number; lon: number; isHub?: boolean }[] = [
  { name: 'Shivamogga City • Hub', lat: 13.9299, lon: 75.5681, isHub: true },
  { name: 'Harige', lat: 13.9239, lon: 75.6054 },
  { name: 'Machenahalli', lat: 13.9035, lon: 75.6435 },
  { name: 'Bhadravathi', lat: 13.8485, lon: 75.7050 },
  { name: 'Ayanur', lat: 14.0067, lon: 75.4378 },
  { name: 'Anandapuram', lat: 14.0695, lon: 75.2356 },
  { name: 'Sagara', lat: 14.1670, lon: 75.0298 },
  { name: 'Mandli', lat: 13.9074, lon: 75.5453 },
  { name: 'Gajanuru', lat: 13.8473, lon: 75.5240 },
  { name: 'Thirthahalli', lat: 13.6889, lon: 75.2439 },
  { name: 'Holehonnur', lat: 14.0042, lon: 75.6762 },
  { name: 'Honnali', lat: 14.2389, lon: 75.6436 },
  { name: 'Sowlanga', lat: 14.1228, lon: 75.4744 },
  { name: 'Shikaripura', lat: 14.2704, lon: 75.3562 },
  { name: 'Umblebailu', lat: 13.8294, lon: 75.5917 },
  { name: 'Narasimharajapura', lat: 13.6143, lon: 75.5180 },
];

export type MapFilterMode =
  | 'ALL'
  | 'NORMAL'
  | 'SUSPICIOUS'
  | 'UNDER_REVIEW'
  | 'CAR'
  | 'BIKE'
  | 'TRUCK'
  | 'BUS'
  | 'CHECKPOSTS'
  | 'INACTIVE_CPS';

interface GisMapProps {
  vehicles: Vehicle[];
  previousVehiclesRef: React.MutableRefObject<Map<string, { lat: number; lon: number; heading: number }>>;
  lastUpdateEpoch: number;
  intervalSeconds?: number;
  routes: RouteCorridor[];
  checkPosts: CheckPost[];
  selectedVehicleId: string | null;
  selectedCheckPostId: string | null;
  onSelectVehicle: (vehicleId: string) => void;
  onSelectCheckPost: (checkPostId: string) => void;
  onClearSelection?: () => void;
  focusTarget?: { lat: number; lon: number; zoom?: number; seq: number } | null;
  highlightRouteId?: string | null;
  historyTrail?: [number, number][];
  pickCoordMode?: boolean;
  pickedCoords?: { lat: number; lon: number } | null;
  onPickCoords?: (lat: number, lon: number) => void;
  compact?: boolean;
  initialFilter?: MapFilterMode;
  className?: string;
}

export const GisMap: React.FC<GisMapProps> = ({
  vehicles,
  previousVehiclesRef,
  lastUpdateEpoch,
  intervalSeconds = 10,
  routes,
  checkPosts,
  selectedVehicleId,
  selectedCheckPostId,
  onSelectVehicle,
  onSelectCheckPost,
  onClearSelection,
  focusTarget,
  highlightRouteId,
  historyTrail,
  pickCoordMode = false,
  pickedCoords,
  onPickCoords,
  compact = false,
  initialFilter = 'ALL',
  className = '',
}) => {
  const { t, i18n: i18nHook } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapDivRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const corridorLayerRef = useRef<L.LayerGroup | null>(null);
  const townsLayerRef = useRef<L.LayerGroup | null>(null);
  const cpLayerRef = useRef<L.LayerGroup | null>(null);
  const trailLayerRef = useRef<L.LayerGroup | null>(null);
  const pickerMarkerRef = useRef<L.Marker | null>(null);
  const vehicleMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  const selectionPopupRef = useRef<L.Popup | null>(null);
  const openedPopupKeyRef = useRef<string | null>(null);
  const animFrameRef = useRef<number | null>(null);

  const [baseLayer, setBaseLayer] = useState<'road' | 'satellite'>('road');
  const [filterMode, setFilterMode] = useState<MapFilterMode>(initialFilter);
  const [mapSearch, setMapSearch] = useState('');
  const [searchResultsOpen, setSearchResultsOpen] = useState(false);
  const [showRoutes, setShowRoutes] = useState(true);
  const [showTownLabels, setShowTownLabels] = useState(!compact);
  const [showCorridorMenu, setShowCorridorMenu] = useState(false);
  const [enabledCorridors, setEnabledCorridors] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('cp360_enabled_corridors') || '{}');
    } catch {
      return {};
    }
  });
  const [enabledCps, setEnabledCps] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('cp360_enabled_cps') || '{}');
    } catch {
      return {};
    }
  });
  const [tileError, setTileError] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const onSelectVehicleRef = useRef(onSelectVehicle);
  const onSelectCheckPostRef = useRef(onSelectCheckPost);
  const onPickCoordsRef = useRef(onPickCoords);
  const pickCoordModeRef = useRef(pickCoordMode);

  onSelectVehicleRef.current = onSelectVehicle;
  onSelectCheckPostRef.current = onSelectCheckPost;
  onPickCoordsRef.current = onPickCoords;
  pickCoordModeRef.current = pickCoordMode;

  // Initialize enabledCorridors whenever routes arrive & sync live with Officer Dashboard
  useEffect(() => {
    if (routes.length === 0) return;
    setEnabledCorridors((prev) => {
      if (Object.keys(prev).length > 0) return prev;
      const init: Record<string, boolean> = {};
      for (const r of routes) init[r.corridor_id] = true;
      return init;
    });
  }, [routes]);

  useEffect(() => {
    const syncFromStorage = () => {
      try {
        setEnabledCorridors(JSON.parse(localStorage.getItem('cp360_enabled_corridors') || '{}'));
        setEnabledCps(JSON.parse(localStorage.getItem('cp360_enabled_cps') || '{}'));
      } catch {}
    };
    window.addEventListener('cp360:corridors-changed', syncFromStorage);
    window.addEventListener('storage', syncFromStorage);
    return () => {
      window.removeEventListener('cp360:corridors-changed', syncFromStorage);
      window.removeEventListener('storage', syncFromStorage);
    };
  }, []);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapDivRef.current || mapRef.current) return;

    const map = L.map(mapDivRef.current, {
      center: SHIVAMOGGA_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: false,
      attributionControl: true,
      preferCanvas: true,
    });

    corridorLayerRef.current = L.layerGroup().addTo(map);
    townsLayerRef.current = L.layerGroup().addTo(map);
    trailLayerRef.current = L.layerGroup().addTo(map);
    cpLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (pickCoordModeRef.current && onPickCoordsRef.current) {
        onPickCoordsRef.current(Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6)));
      }
    });

    mapRef.current = map;

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(mapDivRef.current);

    return () => {
      ro.disconnect();
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      map.remove();
      mapRef.current = null;
      vehicleMarkersRef.current.clear();
    };
  }, []);

  // Update tile layer (OSM Road / Esri Free Satellite)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }

    setTileError(false);
    let errCount = 0;

    const url =
      baseLayer === 'road'
        ? 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
        : 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
    const attribution =
      baseLayer === 'road'
        ? '&copy; OpenStreetMap contributors | CHECKPOINT 360 (Demo)'
        : 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics';

    const layer = L.tileLayer(url, {
      attribution,
      maxZoom: 19,
      subdomains: baseLayer === 'road' ? 'abc' : '',
    });

    layer.on('tileerror', () => {
      errCount += 1;
      if (errCount >= 3) setTileError(true);
    });
    layer.on('tileload', () => {
      errCount = 0;
      setTileError(false);
    });

    layer.addTo(map);
    layer.bringToBack();
    tileLayerRef.current = layer;
  }, [baseLayer]);

  // Cursor style during coordinate picking mode
  useEffect(() => {
    const el = mapDivRef.current;
    if (!el) return;
    el.style.cursor = pickCoordMode ? 'crosshair' : '';
  }, [pickCoordMode]);

  // Render picked coordinate preview pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (pickerMarkerRef.current) {
      map.removeLayer(pickerMarkerRef.current);
      pickerMarkerRef.current = null;
    }
    if (pickCoordMode && pickedCoords) {
      const icon = L.divIcon({
        className: 'cp360-cp-marker',
        html: `<div class="cp360-cp-wrap">
          <div class="cp360-cp-shield" style="background:#2563eb; border-color:#fef08a;">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="white" stroke-width="2.5">
              <path d="M12 5v14M5 12h14"/>
            </svg>
          </div>
          <span class="cp360-cp-label" style="background:#1d4ed8;">NEW CP</span>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      pickerMarkerRef.current = L.marker([pickedCoords.lat, pickedCoords.lon], {
        icon,
        zIndexOffset: 1200,
      }).addTo(map);
    }
  }, [pickCoordMode, pickedCoords]);

  // Render 7 Shivamogga corridor road polylines
  useEffect(() => {
    const group = corridorLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!showRoutes) return;

    for (const r of routes) {
      if (enabledCorridors[r.corridor_id] === false) continue;
      if (!r.coordinates || r.coordinates.length < 2) continue;

      const isHighlighted = highlightRouteId === r.id || highlightRouteId === r.corridor_id;
      const isFallback = r.geometry_source !== 'osrm_osm';

      // Subtle white casing for clarity on OSM tiles
      L.polyline(r.coordinates, {
        color: '#ffffff',
        weight: isHighlighted ? 8 : 5,
        opacity: isHighlighted ? 0.85 : 0.55,
      }).addTo(group);

      const line = L.polyline(r.coordinates, {
        color: r.color,
        weight: isHighlighted ? 5 : 3,
        opacity: isHighlighted ? 0.96 : 0.72,
        dashArray: isFallback ? '6 6' : undefined,
      }).addTo(group);

      line.bindTooltip(
        `<div style="font-size:11px;line-height:1.35">
          <strong>${r.direction_label}</strong><br/>
          ${r.highway} • ${r.distance_km} km<br/>
          <span style="color:#64748b">${
            isFallback ? 'Illustrative route segment' : 'OpenStreetMap road geometry'
          }</span>
        </div>`,
        { sticky: true }
      );
    }
  }, [routes, showRoutes, enabledCorridors, highlightRouteId]);

  // Render Shivamogga district town labels
  useEffect(() => {
    const group = townsLayerRef.current;
    const map = mapRef.current;
    if (!group || !map) return;
    group.clearLayers();
    if (!showTownLabels) return;

    for (const town of DISTRICT_TOWNS) {
      L.marker([town.lat, town.lon], {
        icon: createTownLabelIcon(town.name, town.isHub),
        interactive: false,
        zIndexOffset: town.isHub ? -200 : -400,
      }).addTo(group);
    }
  }, [showTownLabels]);

  // Render optional historical trail for selected/replayed vehicle
  useEffect(() => {
    const group = trailLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!historyTrail || historyTrail.length < 2) return;

    L.polyline(historyTrail, {
      color: '#1d4ed8',
      weight: 4,
      opacity: 0.9,
      dashArray: '8 5',
    }).addTo(group);

    const start = historyTrail[0];
    const end = historyTrail[historyTrail.length - 1];
    L.circleMarker(start, {
      radius: 6,
      color: '#ffffff',
      weight: 2,
      fillColor: '#16a34a',
      fillOpacity: 1,
    })
      .bindTooltip('Trail Start', { direction: 'top' })
      .addTo(group);
    L.circleMarker(end, {
      radius: 6,
      color: '#ffffff',
      weight: 2,
      fillColor: '#2563eb',
      fillOpacity: 1,
    })
      .bindTooltip('Latest Position', { direction: 'top' })
      .addTo(group);
  }, [historyTrail]);

  // Render Check-Post markers & proximity radius circles
  useEffect(() => {
    const group = cpLayerRef.current;
    if (!group) return;
    group.clearLayers();

    const cpsToShow =
      (filterMode === 'INACTIVE_CPS'
        ? checkPosts.filter((c) => c.status === 'INACTIVE' || c.id === selectedCheckPostId)
        : filterMode === 'CHECKPOSTS'
        ? checkPosts.filter((c) => c.status !== 'INACTIVE' || c.id === selectedCheckPostId)
        : checkPosts
      ).filter((c) => c.id === selectedCheckPostId || enabledCps[c.id] !== false);

    for (const cp of cpsToShow) {
      const isSelected = selectedCheckPostId === cp.id;
      const circleColor =
        isSelected
          ? '#06b6d4'
          : cp.status === 'ACTIVE'
          ? '#0f766e'
          : cp.status === 'INCIDENT'
          ? '#dc2626'
          : '#64748b';

      L.circle([cp.latitude, cp.longitude], {
        radius: cp.proximity_radius_km * 1000,
        color: circleColor,
        weight: isSelected ? 3 : 1.3,
        dashArray: isSelected ? undefined : '5 5',
        fillColor: circleColor,
        fillOpacity: isSelected ? 0.16 : 0.06,
        interactive: false,
      }).addTo(group);

      const marker = L.marker([cp.latitude, cp.longitude], {
        icon: createCheckPostDivIcon(cp, isSelected),
        zIndexOffset: isSelected ? 1250 : 500,
      }).addTo(group);

      if (!isSelected) {
        marker.bindTooltip(
          `<div style="font-size:11px;line-height:1.35">
            <strong>${escapeHtml(cp.id)}: ${escapeHtml(cp.name)}</strong><br/>
            Officer: ${escapeHtml(cp.officer?.name || 'Unassigned')}<br/>
            Status: <strong>${escapeHtml(cp.status)}</strong> • Nearby: ${cp.nearby_vehicles_count}
            ${cp.nearby_suspicious_count > 0 ? `<br/><span style="color:#dc2626;font-weight:700">${cp.nearby_suspicious_count} Suspicious Nearby</span>` : ''}
          </div>`,
          { direction: 'top', offset: [0, -18] }
        );
      }

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        if (pickCoordModeRef.current) return;
        // Re-open popup even if this check post was already selected
        openedPopupKeyRef.current = null;
        onSelectCheckPostRef.current(cp.id);
      });
    }
  }, [checkPosts, selectedCheckPostId, filterMode, enabledCps]);

  // Visible vehicles based on filter mode (keep explicitly selected vehicle visible)
  const visibleVehicles = useMemo(() => {
    let base: Vehicle[];
    switch (filterMode) {
      case 'CHECKPOSTS':
      case 'INACTIVE_CPS':
        base = [];
        break;
      case 'NORMAL':
        base = vehicles.filter((v) => v.risk_status === 'NORMAL');
        break;
      case 'SUSPICIOUS':
        base = vehicles.filter((v) => v.risk_status === 'SUSPICIOUS');
        break;
      case 'UNDER_REVIEW':
        base = vehicles.filter((v) => v.risk_status === 'UNDER_REVIEW');
        break;
      case 'CAR':
        base = vehicles.filter((v) => v.category === 'Car');
        break;
      case 'BIKE':
        base = vehicles.filter((v) => v.category === 'Bike');
        break;
      case 'TRUCK':
        base = vehicles.filter((v) => v.category === 'Truck');
        break;
      case 'BUS':
        base = vehicles.filter((v) => v.category === 'Bus');
        break;
      default:
        base = vehicles;
    }
    if (selectedVehicleId && !base.some((v) => v.id === selectedVehicleId)) {
      const sel = vehicles.find((v) => v.id === selectedVehicleId);
      if (sel) return [...base, sel];
    }
    return base;
  }, [vehicles, filterMode, selectedVehicleId]);

  // In-map search matches (vehicle reg normalized, ID, make/model/name, inspection ID, check-post name/ID/corridor, officer name)
  const searchMatches = useMemo(() => {
    const q = mapSearch.trim().toLowerCase();
    const qNorm = normalizeSearchToken(q);
    if (!q) return [];
    const out: { kind: 'vehicle' | 'cp'; id: string; label: string; sub: string; lat: number; lon: number }[] = [];
    for (const v of vehicles) {
      const hay = [
        v.id,
        v.registration_number,
        v.make_model || '',
        v.make || '',
        v.model || '',
        v.category,
        v.inspection_id_latest || '',
      ];
      const hit =
        hay.some((s) => s.toLowerCase().includes(q)) ||
        normalizeSearchToken(v.registration_number).includes(qNorm) ||
        normalizeSearchToken(v.id).includes(qNorm);
      if (hit) {
        out.push({
          kind: 'vehicle',
          id: v.id,
          label: `${v.id} • ${v.registration_number}`,
          sub: `${v.category}${v.make_model ? ' (' + v.make_model + ')' : ''} • ${v.risk_status.replace('_', ' ')}${v.inspection_id_latest ? ' • ' + v.inspection_id_latest : ''}`,
          lat: v.latitude,
          lon: v.longitude,
        });
      }
    }
    for (const cp of checkPosts) {
      if (
        cp.id.toLowerCase().includes(q) ||
        normalizeSearchToken(cp.id).includes(qNorm) ||
        cp.name.toLowerCase().includes(q) ||
        (cp.corridor_label || '').toLowerCase().includes(q) ||
        (cp.officer?.name || '').toLowerCase().includes(q)
      ) {
        out.push({
          kind: 'cp',
          id: cp.id,
          label: `${cp.id} — ${cp.name}`,
          sub: `Officer: ${cp.officer?.name || 'Unassigned'} • ${cp.status}`,
          lat: cp.latitude,
          lon: cp.longitude,
        });
      }
    }
    return out.slice(0, 10);
  }, [mapSearch, vehicles, checkPosts]);

  // Sync & smoothly animate all 20 vehicle markers (no duplicates!)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const markers = vehicleMarkersRef.current;
    const activeIds = new Set(visibleVehicles.map((v) => v.id));

    // Remove filtered-out markers
    for (const [id, marker] of markers.entries()) {
      if (!activeIds.has(id)) {
        map.removeLayer(marker);
        markers.delete(id);
      }
    }

    // Create/update icons and compute interpolation pairs
    const animTargets: {
      marker: L.Marker;
      fromLat: number;
      fromLon: number;
      toLat: number;
      toLon: number;
    }[] = [];

    for (const v of visibleVehicles) {
      const isSelected = selectedVehicleId === v.id;
      const icon = createVehicleDivIcon(v, isSelected);
      const zOffset = isSelected ? 1100 : v.risk_status === 'SUSPICIOUS' ? 850 : 650;

      let marker = markers.get(v.id);
      if (!marker) {
        marker = L.marker([v.latitude, v.longitude], { icon, zIndexOffset: zOffset });
        marker.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          if (pickCoordModeRef.current) return;
          // Re-open popup even if this vehicle was already selected
          openedPopupKeyRef.current = null;
          onSelectVehicleRef.current(v.id);
        });
        marker.addTo(map);
        markers.set(v.id, marker);
      } else {
        marker.setIcon(icon);
        marker.setZIndexOffset(zOffset);
      }

      marker.unbindTooltip();
      if (!isSelected) {
        marker.bindTooltip(
          `<div style="font-size:11px;line-height:1.35">
            <strong>${escapeHtml(v.id)} • ${escapeHtml(v.registration_number)}</strong> (${escapeHtml(v.category)})<br/>
            Speed: ${v.speed_kmh.toFixed(1)} km/h • Dir: ${escapeHtml(v.compass_dir)}<br/>
            Route: ${escapeHtml(v.origin)} → ${escapeHtml(v.destination)}<br/>
            Status: <strong style="color:${
              v.risk_status === 'SUSPICIOUS'
                ? '#dc2626'
                : v.risk_status === 'UNDER_REVIEW'
                ? '#d97706'
                : '#16a34a'
            }">${escapeHtml(v.risk_status.replace('_', ' '))}</strong>
          </div>`,
          { direction: 'top', offset: [0, -22] }
        );
      }

      const prev = previousVehiclesRef.current.get(v.id);
      const curPos = marker.getLatLng();
      const fromLat = prev ? prev.lat : curPos.lat;
      const fromLon = prev ? prev.lon : curPos.lng;
      const distSq = (v.latitude - fromLat) ** 2 + (v.longitude - fromLon) ** 2;

      // Only animate small road steps (avoid sweeping across map on reset)
      if (distSq > 1e-12 && distSq < 0.015) {
        animTargets.push({
          marker,
          fromLat,
          fromLon,
          toLat: v.latitude,
          toLon: v.longitude,
        });
      } else {
        marker.setLatLng([v.latitude, v.longitude]);
      }
    }

    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);

    if (animTargets.length > 0) {
      const durationMs = Math.min(intervalSeconds * 900, 8500);
      const startTime = performance.now();

      const step = (now: number) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / durationMs);
        // Smooth ease-out-quad so movement feels immediate and organic
        const eased = 1 - (1 - t) * (1 - t);
        for (const item of animTargets) {
          const lat = item.fromLat + (item.toLat - item.fromLat) * eased;
          const lon = item.fromLon + (item.toLon - item.fromLon) * eased;
          item.marker.setLatLng([lat, lon]);
        }
        if (t < 1) {
          animFrameRef.current = requestAnimationFrame(step);
        } else {
          animFrameRef.current = null;
        }
      };

      animFrameRef.current = requestAnimationFrame(step);
    }
  }, [visibleVehicles, selectedVehicleId, lastUpdateEpoch, intervalSeconds, previousVehiclesRef]);

  // Smooth pan/zoom when external focusTarget changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;
    map.flyTo([focusTarget.lat, focusTarget.lon], focusTarget.zoom ?? Math.max(map.getZoom(), 13), {
      duration: 0.75,
    });
  }, [focusTarget]);

  // Synchronize info popup for currently selected vehicle or check post
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const selVehicle = selectedVehicleId
      ? vehicles.find((v) => v.id === selectedVehicleId) || null
      : null;
    const selCp =
      !selVehicle && selectedCheckPostId
        ? checkPosts.find((c) => c.id === selectedCheckPostId) || null
        : null;

    if (!selVehicle && !selCp) {
      if (selectionPopupRef.current) {
        map.closePopup(selectionPopupRef.current);
        selectionPopupRef.current = null;
      }
      openedPopupKeyRef.current = null;
      return;
    }

    const key = selVehicle ? `v:${selVehicle.id}` : `cp:${selCp!.id}`;
    const latlng: [number, number] = selVehicle
      ? [selVehicle.latitude, selVehicle.longitude]
      : [selCp!.latitude, selCp!.longitude];
    const html = selVehicle
      ? buildVehiclePopupHtml(selVehicle)
      : buildCheckPostPopupHtml(selCp!);
    const offset: [number, number] = selVehicle ? [0, -28] : [0, -32];

    if (openedPopupKeyRef.current !== key) {
      if (selectionPopupRef.current) {
        map.closePopup(selectionPopupRef.current);
      }
      const popup = L.popup({
        className: 'cp360-info-popup',
        offset,
        autoPan: true,
        autoPanPadding: [48, 72],
        closeOnClick: false,
      })
        .setLatLng(latlng)
        .setContent(html)
        .openOn(map);
      selectionPopupRef.current = popup;
      openedPopupKeyRef.current = key;
    } else if (selectionPopupRef.current && map.hasLayer(selectionPopupRef.current)) {
      selectionPopupRef.current.setLatLng(latlng);
      selectionPopupRef.current.setContent(html);
    }
  }, [selectedVehicleId, selectedCheckPostId, vehicles, checkPosts, i18nHook.language]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const resetView = () => {
    mapRef.current?.flyTo(SHIVAMOGGA_CENTER, DEFAULT_ZOOM, { duration: 0.6 });
  };

  const locateHub = () => {
    mapRef.current?.flyTo(SHIVAMOGGA_CENTER, 12, { duration: 0.6 });
  };

  const toggleCorridor = (cid: string) => {
    setEnabledCorridors((prev) => {
      const next = { ...prev, [cid]: prev[cid] === false ? true : false };
      try {
        localStorage.setItem('cp360_enabled_corridors', JSON.stringify(next));
        const cpMap: Record<string, string> = { 'COR-1': 'CP-02', 'COR-2': 'CP-03', 'COR-3': 'CP-04', 'COR-4': 'CP-05', 'COR-5': 'CP-06', 'COR-6': 'CP-07' };
        if (cpMap[cid]) {
          const nextCps = { ...enabledCps, [cpMap[cid]]: next[cid] };
          setEnabledCps(nextCps);
          localStorage.setItem('cp360_enabled_cps', JSON.stringify(nextCps));
        }
        window.dispatchEvent(new Event('cp360:corridors-changed'));
      } catch {}
      return next;
    });
  };

  const suspiciousCount = vehicles.filter((v) => v.risk_status === 'SUSPICIOUS').length;
  const activeSelectedVehicle = selectedVehicleId
    ? vehicles.find((v) => v.id === selectedVehicleId) || null
    : null;
  const activeSelectedCp =
    !activeSelectedVehicle && selectedCheckPostId
      ? checkPosts.find((c) => c.id === selectedCheckPostId) || null
      : null;

  const selectSearchMatch = (m: (typeof searchMatches)[number]) => {
    setMapSearch(m.kind === 'vehicle' ? m.id : m.id);
    setSearchResultsOpen(false);
    openedPopupKeyRef.current = null;
    mapRef.current?.flyTo([m.lat, m.lon], m.kind === 'vehicle' ? 14 : 13, { duration: 0.75 });
    if (m.kind === 'vehicle') onSelectVehicleRef.current(m.id);
    else onSelectCheckPostRef.current(m.id);
  };

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full min-h-[380px] rounded-xl overflow-hidden border border-slate-300/80 shadow-sm bg-slate-200 ${className}`}
    >
      {/* Leaflet container */}
      <div ref={mapDivRef} className="w-full h-full z-0" />

      {/* Pick coordinate mode banner */}
      {pickCoordMode && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[1000] bg-blue-700 text-white px-4 py-2 rounded-full shadow-xl border border-blue-300/50 text-xs font-bold flex items-center gap-2">
          <Crosshair className="w-4 h-4 animate-pulse" />
          {t('map.pickBanner')}
          {pickedCoords && (
            <span className="font-mono bg-blue-900/70 px-2 py-0.5 rounded-full text-[11px]">
              {pickedCoords.lat.toFixed(4)}, {pickedCoords.lon.toFixed(4)}
            </span>
          )}
        </div>
      )}

      {/* Tile error fallback banner */}
      {tileError && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-[1000] bg-amber-50 border border-amber-300 text-amber-900 px-3.5 py-2 rounded-lg shadow-md text-xs flex items-center gap-2 max-w-md">
          <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />
          <span>
            {t('map.tileError')}
          </span>
        </div>
      )}

      {/* Top-Left Search + Filter Toolbar */}
      <div className="absolute top-3 left-3 z-[800] flex flex-wrap items-center gap-1.5 max-w-[82%]">
        {/* Direct In-Map Search Bar */}
        <div className="relative">
          <div className="flex items-center rounded-xl bg-white/95 backdrop-blur border border-slate-200 shadow-md px-2.5 py-1">
            <Search className="w-3.5 h-3.5 text-slate-400 mr-1.5 flex-shrink-0" />
            <input
              value={mapSearch}
              onFocus={() => setSearchResultsOpen(true)}
              onBlur={() => window.setTimeout(() => setSearchResultsOpen(false), 180)}
              onChange={(e) => {
                setMapSearch(e.target.value);
                setSearchResultsOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchMatches.length > 0) {
                  e.preventDefault();
                  selectSearchMatch(searchMatches[0]);
                } else if (e.key === 'Escape') {
                  setSearchResultsOpen(false);
                }
              }}
              placeholder={t('map.searchPlaceholder')}
              className="w-44 sm:w-56 text-[11px] bg-transparent focus:outline-none text-navy-900 placeholder-slate-400 font-medium"
            />
            {mapSearch && (
              <button
                type="button"
                onClick={() => {
                  setMapSearch('');
                  setSearchResultsOpen(false);
                }}
                className="text-slate-400 hover:text-slate-700 ml-1"
                title={t('map.clearSearch')}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          {searchResultsOpen && mapSearch.trim().length > 0 && (
            <div className="absolute top-full left-0 mt-1 w-72 sm:w-80 rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden z-[1200]">
              {searchMatches.length > 0 ? (
                searchMatches.map((m) => (
                  <button
                    key={`${m.kind}-${m.id}`}
                    type="button"
                    onMouseDown={() => selectSearchMatch(m)}
                    className="w-full text-left px-3 py-2 hover:bg-cyan-50 border-b border-slate-100 last:border-b-0 text-[11px] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-navy-900 truncate">{m.label}</div>
                      <div className="text-[10px] text-slate-500 truncate">{m.sub}</div>
                    </div>
                    <span
                      className={`text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded flex-shrink-0 ${
                        m.kind === 'cp'
                          ? 'bg-teal-100 text-teal-800'
                          : 'bg-cyan-100 text-cyan-800'
                      }`}
                    >
                      {m.kind === 'cp' ? 'CP' : 'VEH'}
                    </span>
                  </button>
                ))
              ) : (
                <div className="px-3 py-2.5 text-[11px] text-slate-600 flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                  <span>{t('map.noMatches', { query: mapSearch.trim() })}</span>
                </div>
              )}
            </div>
          )}
        </div>

        {(activeSelectedVehicle || activeSelectedCp) && onClearSelection && (
          <button
            type="button"
            onClick={() => {
              openedPopupKeyRef.current = null;
              if (selectionPopupRef.current && mapRef.current) {
                mapRef.current.closePopup(selectionPopupRef.current);
                selectionPopupRef.current = null;
              }
              onClearSelection();
            }}
            className="px-2.5 py-1.5 rounded-xl bg-cyan-950/95 hover:bg-cyan-900 text-yellow-200 border border-cyan-400 shadow-md backdrop-blur text-[11px] font-extrabold flex items-center gap-1.5 transition"
            title={t('map.clearSelectionTitle')}
          >
            <span className="h-2 w-2 rounded-full bg-cyan-300 animate-pulse" />
            <span className="max-w-[140px] truncate">
              {activeSelectedVehicle
                ? activeSelectedVehicle.registration_number
                : `${activeSelectedCp!.id} • ${activeSelectedCp!.name}`}
            </span>
            <X className="w-3.5 h-3.5 text-cyan-200 hover:text-white" />
            <span className="hidden sm:inline text-[10px] text-cyan-200 font-semibold">{t('map.clearSelection')}</span>
          </button>
        )}

        <select
          value={filterMode}
          onChange={(e) => setFilterMode(e.target.value as MapFilterMode)}
          className="px-2.5 py-1.5 rounded-xl bg-white/95 backdrop-blur border border-slate-200 shadow-md text-[11px] font-bold text-navy-900"
          title={t('map.filterTitle')}
        >
          <option value="ALL">{t('map.filterAll', { count: vehicles.length })}</option>
          <option value="NORMAL">{t('map.filterNormal')}</option>
          <option value="SUSPICIOUS">{t('map.filterSuspicious', { count: suspiciousCount })}</option>
          <option value="UNDER_REVIEW">{t('map.filterReview')}</option>
          <option value="CAR">{t('map.filterCar')}</option>
          <option value="BIKE">{t('map.filterBike')}</option>
          <option value="TRUCK">{t('map.filterTruck')}</option>
          <option value="BUS">{t('map.filterBus')}</option>
          <option value="CHECKPOSTS">{t('map.filterCheckPosts')}</option>
          <option value="INACTIVE_CPS">{t('map.filterInactiveCps')}</option>
        </select>

        {/* Route & Corridor layer toggles */}
        <button
          type="button"
          onClick={() => setShowRoutes((s) => !s)}
          className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border shadow-md backdrop-blur flex items-center gap-1.5 transition ${
            showRoutes
              ? 'bg-blue-600 text-white border-blue-700'
              : 'bg-white/95 text-slate-700 border-slate-200 hover:bg-slate-100'
          }`}
        >
          <Route className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{t('map.routes')}</span>
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setShowCorridorMenu((s) => !s)}
            className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold border border-slate-200 bg-white/95 backdrop-blur text-slate-700 hover:bg-slate-100 shadow-md flex items-center gap-1.5"
          >
            <Layers className="w-3.5 h-3.5 text-blue-700" />
            <span className="hidden sm:inline">{t('map.corridorsCount')}</span>
          </button>
          {showCorridorMenu && (
            <div className="absolute top-full left-0 mt-1.5 w-72 rounded-xl bg-white/98 backdrop-blur border border-slate-200 shadow-xl p-2.5 z-[1100]">
              <div className="flex items-center justify-between pb-2 mb-1.5 border-b border-slate-100">
                <span className="text-[11px] font-extrabold text-navy-900 uppercase tracking-wider">
                  {t('map.corridorsTitle')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const allOn = routes.every((r) => enabledCorridors[r.corridor_id] !== false);
                    const nextVal = !allOn;
                    const next: Record<string, boolean> = {};
                    routes.forEach((r) => (next[r.corridor_id] = nextVal));
                    const nextCps: Record<string, boolean> = {};
                    checkPosts.forEach((c) => (nextCps[c.id] = nextVal));
                    setEnabledCorridors(next);
                    setEnabledCps(nextCps);
                    try {
                      localStorage.setItem('cp360_enabled_corridors', JSON.stringify(next));
                      localStorage.setItem('cp360_enabled_cps', JSON.stringify(nextCps));
                      window.dispatchEvent(new Event('cp360:corridors-changed'));
                    } catch {}
                  }}
                  className="text-[10px] font-bold text-blue-700 hover:underline"
                >
                  {t('map.toggleAll')}
                </button>
              </div>
              <div className="space-y-1 max-h-72 overflow-y-auto">
                {routes.map((r) => {
                  const cpMeta: Record<string, { cp: string; name: string; info?: string }> = {
                    'COR-1': { cp: 'CP-02', name: t('map.cp02Name') },
                    'COR-2': { cp: 'CP-03', name: t('map.cp03Name') },
                    'COR-3': { cp: 'CP-04', name: t('map.cp04Name') },
                    'COR-4': { cp: 'CP-05', name: t('map.cp05Name') },
                    'COR-5': { cp: 'CP-06', name: t('map.cp06Name'), info: 'SH 25' },
                    'COR-6': { cp: 'CP-07', name: t('map.cp07Name') },
                  };
                  const meta = cpMeta[r.corridor_id];
                  const checked = enabledCorridors[r.corridor_id] !== false;
                  return (
                    <label
                      key={r.id}
                      className="flex items-start gap-2 p-1.5 rounded-lg hover:bg-slate-50 cursor-pointer text-[11px]"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCorridor(r.corridor_id)}
                        className="mt-0.5 rounded border-slate-300 text-blue-600"
                      />
                      <span
                        className="h-2.5 w-2.5 rounded-full flex-shrink-0 mt-1"
                        style={{ backgroundColor: r.color }}
                      />
                      <span className="leading-tight text-slate-700">
                        <strong className="text-navy-900">
                          {meta ? `${meta.cp} — ` : ''}
                          {r.direction_label}
                        </strong>
                        <span className="block font-semibold text-slate-800">
                          {meta ? meta.name : r.destination_name}
                        </span>
                        <span className="block text-[10px] text-slate-400">
                          {meta?.info
                            ? meta.info
                            : `${r.highway} • ${r.distance_km} ${t('common.km')} • ${r.geometry_source === 'osrm_osm' ? t('map.osmRoad') : t('map.illustrative')}`}
                        </span>
                      </span>
                    </label>
                  );
                })}
                {/* CP-01 Central Hub toggle */}
                <label className="flex items-start gap-2 p-1.5 rounded-lg hover:bg-slate-50 cursor-pointer text-[11px] border-t border-slate-100 mt-1 pt-2">
                  <input
                    type="checkbox"
                    checked={enabledCps['CP-01'] !== false}
                    onChange={() => {
                      const next = { ...enabledCps, 'CP-01': enabledCps['CP-01'] === false };
                      setEnabledCps(next);
                      try {
                        localStorage.setItem('cp360_enabled_cps', JSON.stringify(next));
                        window.dispatchEvent(new Event('cp360:corridors-changed'));
                      } catch {}
                    }}
                    className="mt-0.5 rounded border-slate-300 text-blue-600"
                  />
                  <span className="h-2.5 w-2.5 rounded-full flex-shrink-0 mt-1 bg-teal-700" />
                  <span className="leading-tight text-slate-700">
                    <strong className="text-navy-900">CP-01 — {t('map.cp01Name')}</strong>
                    <span className="block text-[10px] text-slate-400">{t('map.centralHub')}</span>
                  </span>
                </label>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowTownLabels((s) => !s)}
          className={`px-2 py-1.5 rounded-xl text-[11px] font-bold border shadow-md backdrop-blur flex items-center gap-1 transition ${
            showTownLabels
              ? 'bg-navy-900 text-white border-navy-800'
              : 'bg-white/95 text-slate-600 border-slate-200 hover:bg-slate-100'
          }`}
          title={t('map.toggleTownLabels')}
        >
          <Eye className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Right-side vertical Map Controls */}
      <div className="absolute top-3 right-3 z-[800] flex flex-col gap-1.5">
        <div className="flex flex-col rounded-xl bg-white/95 backdrop-blur border border-slate-200 shadow-md overflow-hidden">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            className="h-8 w-8 flex items-center justify-center text-slate-700 hover:bg-slate-100 border-b border-slate-100"
            title={t('map.zoomIn')}
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            className="h-8 w-8 flex items-center justify-center text-slate-700 hover:bg-slate-100"
            title={t('map.zoomOut')}
          >
            <Minus className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={locateHub}
          className="h-8 w-8 rounded-xl bg-white/95 backdrop-blur border border-slate-200 shadow-md flex items-center justify-center text-blue-700 hover:bg-blue-50"
          title={t('map.locateCity')}
        >
          <Navigation className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={resetView}
          className="h-8 w-8 rounded-xl bg-white/95 backdrop-blur border border-slate-200 shadow-md flex items-center justify-center text-slate-700 hover:bg-slate-100"
          title={t('map.resetView')}
        >
          <RotateCcw className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => setBaseLayer((b) => (b === 'road' ? 'satellite' : 'road'))}
          className={`h-8 w-8 rounded-xl backdrop-blur border shadow-md flex items-center justify-center transition ${
            baseLayer === 'satellite'
              ? 'bg-navy-900 text-sky-300 border-navy-800'
              : 'bg-white/95 text-slate-700 border-slate-200 hover:bg-slate-100'
          }`}
          title={baseLayer === 'road' ? t('map.switchSatellite') : t('map.switchRoad')}
        >
          {baseLayer === 'road' ? <Satellite className="w-4 h-4" /> : <MapIcon className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={toggleFullscreen}
          className="h-8 w-8 rounded-xl bg-white/95 backdrop-blur border border-slate-200 shadow-md flex items-center justify-center text-slate-700 hover:bg-slate-100"
          title={isFullscreen ? t('map.exitFullscreen') : t('map.fullscreen')}
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
      </div>

      {/* Bottom-left Map Legend */}
      <div className="absolute bottom-3 left-3 z-[800] rounded-xl bg-white/94 backdrop-blur border border-slate-200 shadow-lg px-3 py-2 text-[10px] max-w-[92%]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold text-slate-700">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" /> {t('map.legendNormal')}
          </span>
          <span className="inline-flex items-center gap-1.5 text-red-700">
            <span className="h-2.5 w-2.5 rounded-sm bg-red-600 ring-2 ring-red-300" /> {t('map.legendSuspicious')}
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-700">
            <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" /> {t('map.legendReview')}
          </span>
          <span className="inline-flex items-center gap-1.5 text-cyan-800">
            <span className="h-2.5 w-2.5 rounded-sm bg-cyan-600 ring-2 ring-yellow-300" /> {t('map.legendSelected')}
          </span>
          <span className="inline-flex items-center gap-1.5 text-teal-800 border-l border-slate-300 pl-2.5">
            <Shield className="w-3 h-3 text-teal-700" /> {t('map.legendCheckPost')}
          </span>
        </div>
        {!compact && (
          <div className="mt-1 text-[9px] text-slate-500 flex flex-wrap gap-x-2">
            <span>{t('map.legendNote')}</span>
            <span>• {t('map.legendDemo')}</span>
          </div>
        )}
      </div>
    </div>
  );
};
