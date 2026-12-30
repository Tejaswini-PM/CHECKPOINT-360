import type { TFunction } from 'i18next';

/**
 * Translate backend enum / status strings for presentation only,
 * keeping original database records and API values unchanged.
 */
export function tEnum(t: TFunction, group: string, value: string | null | undefined, fallback?: string): string {
  if (!value) return fallback ?? '—';
  const key = `enums.${group}.${value}`;
  return t(key, { defaultValue: fallback ?? value.replace(/_/g, ' ') });
}

export function tRiskStatus(t: TFunction, status: string | null | undefined): string {
  return tEnum(t, 'risk', status);
}

export function tDocStatus(t: TFunction, status: string | null | undefined): string {
  return tEnum(t, 'docStatus', status);
}

export function tDocType(t: TFunction, docType: string | null | undefined): string {
  return tEnum(t, 'docType', docType);
}

export function tCategory(t: TFunction, category: string | null | undefined): string {
  return tEnum(t, 'vehicleCat', category);
}

export function tCheckPostStatus(t: TFunction, status: string | null | undefined): string {
  return tEnum(t, 'cpStatus', status);
}

export function tSeverity(t: TFunction, severity: string | null | undefined): string {
  return tEnum(t, 'severity', severity);
}

export function tAlertStatus(t: TFunction, status: string | null | undefined): string {
  return tEnum(t, 'alertStatus', status);
}

export function tRole(t: TFunction, role: string | null | undefined): string {
  if (!role) return '';
  if (role === 'admin') return t('roles.seniorOfficer');
  if (role === 'officer') return t('roles.checkPostOfficer');
  return tEnum(t, 'role', role, role);
}

export function tSeizureStatus(t: TFunction, status: string | null | undefined): string {
  return tEnum(t, 'seizureStatus', status);
}

export function tIncidentStatus(t: TFunction, status: string | null | undefined): string {
  return tEnum(t, 'incidentStatus', status);
}

export function tEvidenceCategory(t: TFunction, category: string | null | undefined): string {
  return tEnum(t, 'evidenceCategory', category);
}

export function tGoodsCategory(t: TFunction, category: string | null | undefined): string {
  return tEnum(t, 'goodsCategory', category);
}

export function tMediaType(t: TFunction, mediaType: string | null | undefined): string {
  return tEnum(t, 'mediaType', mediaType);
}

export function tUploadState(t: TFunction, state: string | null | undefined): string {
  return tEnum(t, 'uploadState', state);
}

export function tOcrState(t: TFunction, state: string | null | undefined): string {
  return tEnum(t, 'ocrState', state);
}

export function tPriority(t: TFunction, priority: string | null | undefined): string {
  return tEnum(t, 'priority', priority);
}

export function tLocationSource(t: TFunction, source: string | null | undefined): string {
  return tEnum(t, 'locationSource', source);
}

export function tInvoiceStatus(t: TFunction, status: string | null | undefined): string {
  return tEnum(t, 'invoiceStatus', status);
}

export function tRiskLevel(t: TFunction, level: string | null | undefined): string {
  return tEnum(t, 'riskLevel', level);
}

export function tFlagRule(t: TFunction, code: string | null | undefined): string {
  return tEnum(t, 'flagRule', code);
}

export function tTripPurpose(t: TFunction, purpose: string | null | undefined): string {
  return tEnum(t, 'tripPurpose', purpose);
}

export function tRecommendedAction(t: TFunction, action: string | null | undefined): string {
  return tEnum(t, 'recommendedAction', action);
}
