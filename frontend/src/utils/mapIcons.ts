import L from 'leaflet';
import type { CheckPost, Vehicle, VehicleCategory } from '../types';

function getVehicleSvg(category: VehicleCategory): string {
  switch (category) {
    case 'Car':
      return `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9L18.7 10l-1.9-4.1C16.5 5.4 16 5 15.4 5H8.6c-.6 0-1.1.4-1.4.9L5.3 10l-1.8 1.1C2.7 11.3 2 12.1 2 13v3c0 .6.4 1 1 1h2"/>
        <circle cx="7" cy="17" r="2" fill="white"/>
        <path d="M9 17h6"/>
        <circle cx="17" cy="17" r="2" fill="white"/>
      </svg>`;
    case 'Bike':
      return `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="5.5" cy="17.5" r="3.5"/>
        <circle cx="18.5" cy="17.5" r="3.5"/>
        <path d="M15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm-3 11.5V14l-3-3 4-3 2 3h2"/>
      </svg>`;
    case 'Truck':
      return `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/>
        <path d="M15 18H9"/>
        <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/>
        <circle cx="17" cy="18" r="2" fill="white"/>
        <circle cx="7" cy="18" r="2" fill="white"/>
      </svg>`;
    case 'Bus':
      return `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M8 6v6"/>
        <path d="M15 6v6"/>
        <path d="M2 12h19.6"/>
        <path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/>
        <circle cx="7" cy="18" r="2" fill="white"/>
        <path d="M9 18h5"/>
        <circle cx="16" cy="18" r="2" fill="white"/>
      </svg>`;
    default:
      return `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="3" y="7" width="18" height="10" rx="2"/>
        <circle cx="7.5" cy="17" r="2" fill="white"/>
        <circle cx="16.5" cy="17" r="2" fill="white"/>
        <path d="M7 11h10"/>
      </svg>`;
  }
}

export function getVehicleStatusColor(vehicle: Vehicle, isSelected: boolean): {
  bg: string;
  labelClass: string;
  isSuspicious: boolean;
  isAmber: boolean;
} {
  // Preserve red marker styling for suspicious vehicles even when selected
  if (vehicle.risk_status === 'SUSPICIOUS') {
    return {
      bg: '#dc2626',
      labelClass: isSelected ? 'cp360-reg-label-red cp360-reg-label-selected' : 'cp360-reg-label-red',
      isSuspicious: true,
      isAmber: false,
    };
  }
  if (isSelected) {
    return {
      bg: '#0891b2',
      labelClass: 'cp360-reg-label-blue',
      isSuspicious: false,
      isAmber: false,
    };
  }
  if (vehicle.risk_status === 'UNDER_REVIEW' || vehicle.in_cp_proximity) {
    return { bg: '#d97706', labelClass: 'cp360-reg-label-amber', isSuspicious: false, isAmber: true };
  }
  return { bg: '#16a34a', labelClass: '', isSuspicious: false, isAmber: false };
}

export function createVehicleDivIcon(vehicle: Vehicle, isSelected: boolean): L.DivIcon {
  const { bg, labelClass, isSuspicious } = getVehicleStatusColor(vehicle, isSelected);
  const iconSvg = getVehicleSvg(vehicle.category);
  const heading = Math.round(vehicle.heading_deg || 0);
  const shortReg = vehicle.registration_number;

  // Keep vehicle upright and crisp; rotate directional pointer ring around it!
  // This makes cars/bikes/trucks/buses super recognizable while clearly showing travel direction.
  const isFrozen = Boolean(vehicle.movement_frozen || vehicle.risk_status === 'SUSPICIOUS');
  const html = `
    <div class="cp360-vehicle-wrap ${isSelected ? 'cp360-vehicle-selected' : ''}" data-vehicle="${vehicle.id}">
      <div style="position:relative; width:34px; height:34px;">
        ${isSelected ? '<span class="cp360-selected-ring"></span><span class="cp360-selected-ring-outer"></span>' : ''}
        ${isSuspicious ? '<span class="cp360-pulse-ring"></span>' : ''}
        ${
          !isFrozen
            ? `<div style="position:absolute; inset:-4px; transform:rotate(${heading}deg); pointer-events:none; color:${isSelected ? '#fde047' : bg};">
          <span class="cp360-heading-arrow"></span>
        </div>`
            : ''
        }
        <div class="cp360-vehicle-badge" style="background:${bg};">
          ${iconSvg}
        </div>
        ${isSuspicious ? '<span class="cp360-warn-dot" title="SUSPICIOUS — STATIC / FROZEN">!</span>' : ''}
      </div>
      <span class="cp360-reg-label ${labelClass}">${shortReg}${isFrozen && isSuspicious ? ' ■' : ''}</span>
    </div>
  `;

  return L.divIcon({
    className: 'cp360-vehicle-marker',
    html,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

export function createCheckPostDivIcon(cp: CheckPost, isSelected: boolean): L.DivIcon {
  const bg =
    cp.status === 'ACTIVE' ? '#0f766e' : cp.status === 'INCIDENT' ? '#dc2626' : '#64748b';
  const labelText = isSelected
    ? `${cp.id} — ${cp.name}`
    : `${cp.id}${cp.nearby_vehicles_count > 0 ? ` • ${cp.nearby_vehicles_count}` : ''}`;

  const html = `
    <div class="cp360-cp-wrap ${isSelected ? 'cp360-cp-selected' : ''}" data-checkpost="${cp.id}">
      <div style="position:relative; width:${isSelected ? 40 : 36}px; height:${isSelected ? 40 : 36}px; display:flex; align-items:center; justify-content:center;">
        ${isSelected ? '<span class="cp360-selected-ring"></span><span class="cp360-selected-ring-outer"></span>' : ''}
        <div class="cp360-cp-shield" style="background:${bg};">
          <svg viewBox="0 0 24 24" width="${isSelected ? 22 : 20}" height="${isSelected ? 22 : 20}" fill="none" stroke="white" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
            <path d="M9 12l2 2 4-4"/>
          </svg>
        </div>
      </div>
      <span class="cp360-cp-label ${isSelected ? 'cp360-cp-selected-label' : ''}">${labelText}</span>
    </div>
  `;

  return L.divIcon({
    className: 'cp360-cp-marker',
    html,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

export function createTownLabelIcon(name: string, isHub = false): L.DivIcon {
  return L.divIcon({
    className: 'cp360-town-label',
    html: `<span class="cp360-town-pill ${isHub ? 'cp360-town-hub' : ''}">${name}</span>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}
