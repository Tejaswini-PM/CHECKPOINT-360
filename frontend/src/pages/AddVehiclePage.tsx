import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Crosshair,
  Eye,
  FilePlus2,
  FileText,
  MapPin,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTracking } from '../context/TrackingContext';
import { GisMap } from '../components/GisMap';
import type { VehicleCategory } from '../types';

const STATUS_BADGE: Record<string, string> = {
  VERIFIED: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  EXPIRED: 'bg-red-100 text-red-800 border-red-300',
  MISMATCH: 'bg-red-100 text-red-800 border-red-300',
  MISSING: 'bg-amber-100 text-amber-800 border-amber-300',
  'NOT APPLICABLE': 'bg-slate-100 text-slate-700 border-slate-300',
  'MANUAL VERIFICATION REQUIRED': 'bg-blue-100 text-blue-800 border-blue-300',
};

const DOC_LABELS: { key: string; label: string }[] = [
  { key: 'RC', label: 'RC' },
  { key: 'NUMBER_PLATE', label: 'Number Plate' },
  { key: 'FITNESS', label: 'Fitness' },
  { key: 'INSURANCE', label: 'Insurance' },
  { key: 'PERMIT', label: 'Permit' },
  { key: 'DRIVING_LICENCE', label: 'Driving Licence' },
];

interface AddVehiclePageProps {
  prefilledPlate?: string | null;
  verifiedSession?: {
    draftId?: string;
    sessionId: string;
    registrationNumber: string;
    category?: string;
    make: string;
    model: string;
    colorDesc?: string;
    description?: string;
    ownerName?: string;
    driverName: string;
    driverLicense: string;
    driverContact?: string;
    overrideReason?: string;
    docStatuses?: Record<string, string>;
    regNumbers?: Record<string, string>;
    documents?: Record<string, any>[];
  } | null;
  onOpenUnifiedScanner?: () => void;
  onClearPrefill?: () => void;
  onVehicleCreated: (vehicleId: string, inspectionId: string) => void;
  onProceedToInspection?: (vehicleId: string) => void;
}

const TRIP_PURPOSE_EXAMPLES = [
  'Hospital emergency',
  'Agricultural transportation',
  'Personal travel',
  'Commercial goods transportation',
  'Election-related duty',
  'Business purpose',
  'Family function',
  'Other',
];

export const AddVehiclePage: React.FC<AddVehiclePageProps> = ({
  prefilledPlate,
  verifiedSession,
  onOpenUnifiedScanner,
  onClearPrefill,
  onVehicleCreated,
  onProceedToInspection,
}) => {
  const { user } = useAuth();
  const {
    vehicles,
    previousVehiclesRef,
    lastUpdateEpoch,
    routes,
    checkPosts,
    simulation,
    refreshAll,
  } = useTracking();

  const now = new Date();
  const defaultDate = now.toISOString().slice(0, 10);
  const defaultTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  const [regNo, setRegNo] = useState(prefilledPlate || '');
  const [category, setCategory] = useState<VehicleCategory>('Car');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [colorDesc, setColorDesc] = useState('');
  const [description, setDescription] = useState('');
  const [ownerName, setOwnerName] = useState('');

  const [driverName, setDriverName] = useState('');
  const [driverContact, setDriverContact] = useState('');
  const [driverLicense, setDriverLicense] = useState('');
  const [driverDob, setDriverDob] = useState('');
  const [driverAddress, setDriverAddress] = useState('');
  const [licenceValidity, setLicenceValidity] = useState('');

  const [activeDraft, setActiveDraft] = useState<{
    id: string;
    sessionId?: string | null;
    overallStatus?: string;
    overrideReason?: string;
    docStatuses: Record<string, string>;
    regNumbers: Record<string, string>;
    extracted: Record<string, string>;
    insuranceDetails: Record<string, string>;
    fitnessDetails: Record<string, string>;
    permitDetails: Record<string, string>;
    documents: Record<string, any>[];
  } | null>(null);
  const [showDocsModal, setShowDocsModal] = useState(false);

  const editStorageKey = (did: string) => `cp360_draft_edits_${did}`;
  const saveManualEdit = (field: string, value: string) => {
    const did = activeDraft?.id;
    if (!did) return;
    try {
      const cur = JSON.parse(sessionStorage.getItem(editStorageKey(did)) || '{}');
      cur[field] = value;
      sessionStorage.setItem(editStorageKey(did), JSON.stringify(cur));
    } catch {}
  };
  const readManualEdits = (did: string): Record<string, string> => {
    try {
      return JSON.parse(sessionStorage.getItem(editStorageKey(did)) || '{}');
    } catch {
      return {};
    }
  };

  const [origin, setOrigin] = useState('Shivamogga City');
  const [destination, setDestination] = useState('Bhadravathi');
  const [travelPurpose, setTravelPurpose] = useState('');
  const [expectedDuration, setExpectedDuration] = useState('');
  const [lat, setLat] = useState('13.929900');
  const [lon, setLon] = useState('75.568100');
  const [coordIsDemo, setCoordIsDemo] = useState(true);
  const [joinLiveSim, setJoinLiveSim] = useState(true);
  const [pickMode, setPickMode] = useState(false);

  const [checkPostId, setCheckPostId] = useState('CP-01');
  const [officerName, setOfficerName] = useState(user?.full_name || '');
  const [insDate, setInsDate] = useState(defaultDate);
  const [insTime, setInsTime] = useState(defaultTime);
  const [docStatus, setDocStatus] = useState<'VERIFIED' | 'PENDING' | 'DISCREPANCY' | 'MISSING'>('VERIFIED');
  const [insRemarks, setInsRemarks] = useState('');

  const [riskStatus, setRiskStatus] = useState<'NORMAL' | 'UNDER_REVIEW' | 'SUSPICIOUS'>('NORMAL');
  const [flagRule, setFlagRule] = useState('UNDOCUMENTED_CASH_REPORT');
  const [flagReason, setFlagReason] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [createdResult, setCreatedResult] = useState<{ vehicleId: string; inspectionId: string } | null>(null);

  const applyExtractedFields = (ef: Record<string, string>, did?: string) => {
    // Merge saved manual officer edits ON TOP of OCR fields so navigation/refresh never overwrites manual fixes!
    const manual = did ? readManualEdits(did) : {};
    const pick = (manualKey: string, ...ocrKeys: string[]) => {
      if (manual[manualKey] !== undefined) return manual[manualKey];
      for (const k of ocrKeys) {
        if (ef[k]) return ef[k];
      }
      return '';
    };

    const reg = pick('regNo', 'vehicle_registration_number', 'registration_number');
    if (reg) setRegNo(reg);
    const cat = pick('category', 'vehicle_category', 'category');
    if (cat && ['Car', 'Bike', 'Truck', 'Bus', 'Other'].includes(cat)) {
      setCategory(cat as VehicleCategory);
    }
    setMake(pick('make', 'vehicle_make', 'make'));
    setModel(pick('model', 'vehicle_model', 'model'));
    setColorDesc(pick('colorDesc', 'vehicle_colour', 'color_desc'));
    setDescription(pick('description', 'description'));
    // RC owner strictly separate from Driving Licence driver name!
    setOwnerName(pick('ownerName', 'rc_owner_name', 'owner_name'));
    setDriverName(pick('driverName', 'driver_name'));
    setDriverLicense(pick('driverLicense', 'driving_licence_number', 'driver_license'));
    setDriverContact(pick('driverContact', 'driver_contact_number', 'driver_contact'));
    setDriverDob(pick('driverDob', 'driver_dob'));
    setDriverAddress(pick('driverAddress', 'driver_address'));
    setLicenceValidity(ef.licence_validity || '');
    // NEVER overwrite Trip Purpose / Starting Location / Destination / Duration!
  };

  useEffect(() => {
    if (prefilledPlate) {
      setRegNo(prefilledPlate);
    }
  }, [prefilledPlate]);

  useEffect(() => {
    if (verifiedSession) {
      applyExtractedFields(
        {
          registration_number: verifiedSession.registrationNumber || '',
          category: verifiedSession.category || '',
          make: verifiedSession.make || '',
          model: verifiedSession.model || '',
          color_desc: verifiedSession.colorDesc || '',
          description: verifiedSession.description || '',
          owner_name: verifiedSession.ownerName || '',
          driver_name: verifiedSession.driverName || '',
          driver_license: verifiedSession.driverLicense || '',
          driver_contact: verifiedSession.driverContact || '',
        },
        verifiedSession.draftId
      );
      setActiveDraft({
        id: verifiedSession.draftId || '',
        sessionId: verifiedSession.sessionId,
        overrideReason: verifiedSession.overrideReason,
        docStatuses: verifiedSession.docStatuses || {},
        regNumbers: verifiedSession.regNumbers || {},
        extracted: {
          vehicle_registration_number: verifiedSession.registrationNumber || '',
          rc_owner_name: verifiedSession.ownerName || '',
          driver_name: verifiedSession.driverName || '',
          driving_licence_number: verifiedSession.driverLicense || '',
        },
        insuranceDetails: {},
        fitnessDetails: {},
        permitDetails: {},
        documents: verifiedSession.documents || [],
      });
    }
    // Always fetch latest pending draft from SQLite so page refresh & direct sidebar navigation work seamlessly
    api
      .getPendingDraft()
      .then((res) => {
        if (!res.draft) return;
        const dr = res.draft;
        const ef: Record<string, string> = {
          ...(dr.extracted_fields || {}),
          vehicle_registration_number: dr.vehicle_registration_number || dr.rc_registration_number || '',
          rc_owner_name: dr.rc_owner_name || dr.extracted_fields?.rc_owner_name || '',
          vehicle_category: dr.vehicle_category || dr.extracted_fields?.vehicle_category || '',
          vehicle_make: dr.vehicle_make || dr.extracted_fields?.vehicle_make || '',
          vehicle_model: dr.vehicle_model || dr.extracted_fields?.vehicle_model || '',
          vehicle_colour: dr.vehicle_colour || dr.extracted_fields?.vehicle_colour || '',
          driver_name: dr.driver_name || dr.extracted_fields?.driver_name || '',
          driving_licence_number: dr.driving_licence_number || dr.extracted_fields?.driving_licence_number || '',
          driver_dob: dr.driver_dob || dr.extracted_fields?.driver_dob || '',
          driver_address: dr.driver_address || dr.extracted_fields?.driver_address || '',
          driver_contact_number: dr.driver_contact_number || dr.extracted_fields?.driver_contact_number || '',
        };
        setActiveDraft({
          id: dr.id,
          sessionId: dr.verification_session_id,
          overallStatus: dr.overall_status,
          overrideReason: dr.override_reason,
          docStatuses: dr.doc_statuses || {},
          regNumbers: dr.reg_numbers || {},
          extracted: ef,
          insuranceDetails: dr.insurance_details || {},
          fitnessDetails: dr.fitness_details || {},
          permitDetails: dr.permit_details || {},
          documents: dr.documents || [],
        });
        applyExtractedFields(ef, dr.id);
        if (dr.overall_status === 'MATCH') setDocStatus('VERIFIED');
        else if (dr.overall_status === 'INCONSISTENT') setDocStatus('DISCREPANCY');
        else setDocStatus('PENDING');
      })
      .catch(() => {});
  }, [verifiedSession]);

  const handleClearDraft = async () => {
    const ok = window.confirm(
      'Clear the pending registration draft and reset prefilled fields? (Uploaded document history remains preserved in SQLite.)'
    );
    if (!ok) return;
    if (activeDraft?.id) {
      try {
        sessionStorage.removeItem(editStorageKey(activeDraft.id));
        await api.clearDraft(activeDraft.id);
      } catch {}
    }
    setActiveDraft(null);
    setRegNo('');
    setMake('');
    setModel('');
    setColorDesc('');
    setDescription('');
    setOwnerName('');
    setDriverName('');
    setDriverContact('');
    setDriverLicense('');
    setDriverDob('');
    setDriverAddress('');
    setLicenceValidity('');
    onClearPrefill?.();
  };

  const parsedLat = parseFloat(lat);
  const parsedLon = parseFloat(lon);
  const pickedCoords =
    !isNaN(parsedLat) && !isNaN(parsedLon) ? { lat: parsedLat, lon: parsedLon } : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setCreatedResult(null);
    if (!regNo.trim()) {
      setError('Vehicle registration number is required.');
      return;
    }
    if (isNaN(parsedLat) || isNaN(parsedLon)) {
      setError('Valid latitude and longitude coordinates are required.');
      return;
    }
    if (riskStatus !== 'NORMAL' && !flagReason.trim()) {
      setError('Please enter a flagging reason when marking a vehicle as Under Review or Suspicious.');
      return;
    }

    setBusy(true);
    try {
      const res = await api.createVehicle({
        registration_number: regNo.trim().toUpperCase(),
        category,
        make: make.trim(),
        model: model.trim(),
        color_desc: colorDesc.trim(),
        description: description.trim(),
        driver_name: driverName.trim(),
        driver_contact: driverContact.trim(),
        driver_license: driverLicense.trim(),
        owner_name: ownerName.trim(),
        origin: origin.trim(),
        destination: destination.trim(),
        travel_purpose: travelPurpose.trim(),
        expected_duration: expectedDuration.trim(),
        verification_session_id: activeDraft?.sessionId || verifiedSession?.sessionId || undefined,
        verification_override_reason: activeDraft?.overrideReason || verifiedSession?.overrideReason,
        draft_id: activeDraft?.id || undefined,
        latitude: parsedLat,
        longitude: parsedLon,
        nearest_check_post_id: checkPostId,
        coord_is_demo: coordIsDemo,
        join_live_sim: joinLiveSim,
        check_post_id: checkPostId,
        inspecting_officer: officerName.trim() || user?.full_name,
        inspection_date: insDate,
        inspection_time: insTime,
        inspection_remarks: insRemarks.trim(),
        document_status: docStatus,
        risk_status: riskStatus,
        flag_reason: riskStatus !== 'NORMAL' ? flagReason.trim() : undefined,
        flag_rule_code: riskStatus !== 'NORMAL' ? flagRule : undefined,
      });

      if (activeDraft?.id) {
        try {
          sessionStorage.removeItem(editStorageKey(activeDraft.id));
        } catch {}
      }
      await refreshAll();
      setCreatedResult({ vehicleId: res.vehicle.id, inspectionId: res.inspection.id });
      setActiveDraft(null);
      onClearPrefill?.();
      setPickMode(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save vehicle.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <FilePlus2 className="w-5 h-5 text-teal-700" />
          <div>
            <h2 className="text-base font-extrabold text-navy-900">
              Field Operations — Register New Vehicle
            </h2>
            <p className="text-xs text-slate-500">
              Automatically assigns unique Vehicle ID (VH-021+) and Inspection ID (INS-2026-xxxxx), persists to SQLite, and plots directly on the Shivamogga GIS map.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {activeDraft && (
            <button
              type="button"
              onClick={() => setShowDocsModal(true)}
              className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-800 font-bold flex items-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5" /> View Uploaded Documents ({activeDraft.documents.length})
            </button>
          )}
          {onOpenUnifiedScanner && (
            <button
              type="button"
              onClick={onOpenUnifiedScanner}
              className="px-3 py-1.5 rounded-lg bg-navy-900 hover:bg-blue-800 text-white font-bold flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Return to Document Scanner
            </button>
          )}
          {activeDraft && (
            <button
              type="button"
              onClick={handleClearDraft}
              className="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 font-bold flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" /> Clear Draft
            </button>
          )}
        </div>
      </div>

      {/* Uploaded Documents & Verification Results Panel */}
      {activeDraft && (
        <div className="bg-white rounded-2xl border-2 border-teal-200 shadow-sm p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <div>
              <h3 className="text-sm font-extrabold text-navy-900">
                Uploaded Documents &amp; Verification Results
              </h3>
              <p className="text-[11px] text-slate-500">
                Draft <span className="font-mono font-bold">{activeDraft.id || 'Active'}</span>
                {activeDraft.sessionId ? ` • Session ${activeDraft.sessionId}` : ''} • RC registration number is primary reference. All fields remain manually editable.
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full border text-[10px] font-extrabold ${
                activeDraft.overallStatus === 'MATCH'
                  ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                  : activeDraft.overallStatus === 'INCONSISTENT'
                    ? 'bg-red-100 text-red-800 border-red-300'
                    : 'bg-amber-100 text-amber-800 border-amber-300'
              }`}
            >
              {activeDraft.overallStatus || 'PENDING'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {DOC_LABELS.map(({ key, label }) => {
              const st = activeDraft.docStatuses?.[key] || 'MISSING';
              const value =
                key === 'DRIVING_LICENCE'
                  ? activeDraft.extracted?.driving_licence_number || activeDraft.extracted?.driver_name || 'NOT AVAILABLE'
                  : activeDraft.regNumbers?.[key] || 'NOT AVAILABLE';
              return (
                <div
                  key={key}
                  className={`rounded-xl border px-2.5 py-2 space-y-1 ${STATUS_BADGE[st] || 'bg-slate-50 border-slate-200 text-slate-700'}`}
                >
                  <div className="text-[10px] font-extrabold uppercase truncate">{label}</div>
                  <div className="font-mono text-[11px] font-extrabold truncate">{value}</div>
                  <div className="text-[9px] font-bold uppercase opacity-90">{st}</div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 space-y-0.5">
              <div className="text-[10px] font-extrabold uppercase text-navy-900">Insurance Details</div>
              <div>Policy: <span className="font-mono">{activeDraft.insuranceDetails?.policy_number || 'NOT AVAILABLE'}</span></div>
              <div>Type: {activeDraft.insuranceDetails?.policy_type || 'NOT AVAILABLE'}</div>
              <div>Valid: {activeDraft.insuranceDetails?.start_date || '—'} to {activeDraft.insuranceDetails?.expiry_date || 'NOT AVAILABLE'}</div>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 space-y-0.5">
              <div className="text-[10px] font-extrabold uppercase text-navy-900">Fitness Details</div>
              <div>Cert No: <span className="font-mono">{activeDraft.fitnessDetails?.certificate_number || 'NOT AVAILABLE'}</span></div>
              <div>Class: {activeDraft.fitnessDetails?.vehicle_class || 'NOT AVAILABLE'}</div>
              <div>Valid Upto: {activeDraft.fitnessDetails?.validity_date || 'NOT AVAILABLE'} ({activeDraft.fitnessDetails?.fitness_status || '—'})</div>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 space-y-0.5">
              <div className="text-[10px] font-extrabold uppercase text-navy-900">Permit Details</div>
              <div>Permit No: <span className="font-mono">{activeDraft.permitDetails?.permit_number || 'NOT AVAILABLE'}</span></div>
              <div>Type: {activeDraft.permitDetails?.permit_type || 'NOT AVAILABLE'}</div>
              <div>Valid Upto: {activeDraft.permitDetails?.validity || 'NOT AVAILABLE'}</div>
            </div>
          </div>

          <div className="text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 flex flex-wrap gap-4">
            <span><strong>RC Owner:</strong> {activeDraft.extracted?.rc_owner_name || 'NOT AVAILABLE'}</span>
            <span><strong>Driver (DL):</strong> {activeDraft.extracted?.driver_name || 'NOT AVAILABLE'}</span>
            <span><strong>DL No.:</strong> <span className="font-mono">{activeDraft.extracted?.driving_licence_number || 'NOT AVAILABLE'}</span></span>
            <span><strong>DOB (DL):</strong> {activeDraft.extracted?.driver_dob || 'NOT AVAILABLE'}</span>
            <span><strong>Address (DL):</strong> {activeDraft.extracted?.driver_address || 'NOT AVAILABLE'}</span>
          </div>
        </div>
      )}

      {createdResult && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-emerald-900">
            <CheckCircle2 className="w-6 h-6 text-emerald-600 flex-shrink-0" />
            <div className="text-xs">
              <div className="font-extrabold text-sm">
                Vehicle {createdResult.vehicleId} saved &amp; added to GIS Map!
              </div>
              <div>
                Linked Inspection ID: <strong className="font-mono">{createdResult.inspectionId}</strong> • Live map markers &amp; dashboard stats updated.
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {onProceedToInspection && (
              <button
                type="button"
                onClick={() => onProceedToInspection(createdResult.vehicleId)}
                className="px-4 py-2 rounded-xl bg-navy-900 hover:bg-blue-800 text-white text-xs font-bold"
              >
                Proceed to Vehicle Inspection
              </button>
            )}
            <button
              type="button"
              onClick={() => onVehicleCreated(createdResult.vehicleId, createdResult.inspectionId)}
              className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <MapPin className="w-4 h-4" /> View {createdResult.vehicleId} on Live Map
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <form onSubmit={handleSubmit} className="xl:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-5 text-xs">
          {/* Section 1: Vehicle Info */}
          <section className="space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-900 border-b border-slate-200 pb-1.5">
              1. Vehicle Information
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Vehicle ID</label>
                <input
                  disabled
                  value="Auto-generated (VH-021+)"
                  className="w-full rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-2 font-mono text-slate-500"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-semibold text-slate-600 block mb-1">Registration Number *</label>
                <input
                  required
                  value={regNo}
                  onChange={(e) => {
                    const v = e.target.value.toUpperCase();
                    setRegNo(v);
                    saveManualEdit('regNo', v);
                  }}
                  placeholder="e.g., KA-14-EX-2026"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono font-bold uppercase focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Category *</label>
                <select
                  value={category}
                  onChange={(e) => {
                    const v = e.target.value as VehicleCategory;
                    setCategory(v);
                    saveManualEdit('category', v);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold"
                >
                  <option value="Car">Car</option>
                  <option value="Bike">Bike</option>
                  <option value="Truck">Truck</option>
                  <option value="Bus">Bus</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Make</label>
                <input
                  value={make}
                  onChange={(e) => {
                    setMake(e.target.value);
                    saveManualEdit('make', e.target.value);
                  }}
                  placeholder="NOT AVAILABLE — enter manually"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Model</label>
                <input
                  value={model}
                  onChange={(e) => {
                    setModel(e.target.value);
                    saveManualEdit('model', e.target.value);
                  }}
                  placeholder="NOT AVAILABLE — enter manually"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Colour</label>
                <input
                  value={colorDesc}
                  onChange={(e) => {
                    setColorDesc(e.target.value);
                    saveManualEdit('colorDesc', e.target.value);
                  }}
                  placeholder="NOT AVAILABLE — enter manually"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Owner Details (from RC)</label>
                <input
                  value={ownerName}
                  onChange={(e) => {
                    setOwnerName(e.target.value);
                    saveManualEdit('ownerName', e.target.value);
                  }}
                  placeholder="NOT AVAILABLE — enter manually"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Vehicle Description</label>
                <input
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    saveManualEdit('description', e.target.value);
                  }}
                  placeholder="Distinguishing marks, cargo type, sticker notes..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </div>
          </section>

          {/* Section 2: Driver Info (Strictly from Driving Licence) */}
          <section className="space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-900 border-b border-slate-200 pb-1.5">
              2. Driver Information (Strictly from Driving Licence — Separate from RC Owner)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Driver Name (from DL)</label>
                <input
                  value={driverName}
                  onChange={(e) => {
                    setDriverName(e.target.value);
                    saveManualEdit('driverName', e.target.value);
                  }}
                  placeholder="NOT AVAILABLE — enter manually"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Contact Number</label>
                <input
                  value={driverContact}
                  onChange={(e) => {
                    setDriverContact(e.target.value);
                    saveManualEdit('driverContact', e.target.value);
                  }}
                  placeholder="NOT AVAILABLE — enter manually"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Driving Licence No.</label>
                <input
                  value={driverLicense}
                  onChange={(e) => {
                    const v = e.target.value.toUpperCase();
                    setDriverLicense(v);
                    saveManualEdit('driverLicense', v);
                  }}
                  placeholder="NOT AVAILABLE — enter manually"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Driver DOB (from DL)</label>
                <input
                  value={driverDob}
                  onChange={(e) => {
                    setDriverDob(e.target.value);
                    saveManualEdit('driverDob', e.target.value);
                  }}
                  placeholder="NOT AVAILABLE"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Driver Address (from DL)</label>
                <input
                  value={driverAddress}
                  onChange={(e) => {
                    setDriverAddress(e.target.value);
                    saveManualEdit('driverAddress', e.target.value);
                  }}
                  placeholder="NOT AVAILABLE"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Licence Validity (from DL)</label>
                <input
                  readOnly
                  value={licenceValidity || 'NOT AVAILABLE'}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-[11px] text-slate-600"
                />
              </div>
            </div>
          </section>

          {/* Section 3: Journey & GPS */}
          <section className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-900">
                3. Journey &amp; Geographical Coordinates
              </h3>
              <button
                type="button"
                onClick={() => setPickMode((p) => !p)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition ${
                  pickMode ? 'bg-blue-700 text-white' : 'bg-blue-50 text-blue-700 border border-blue-200'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                {pickMode ? 'Click Map to Set GPS...' : 'Pick Location on Map'}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Starting Location *</label>
                <input
                  required
                  value={origin}
                  onChange={(e) => setOrigin(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Destination *</label>
                <input
                  required
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Expected Journey Duration</label>
                <input
                  value={expectedDuration}
                  onChange={(e) => setExpectedDuration(e.target.value)}
                  placeholder="e.g., 1 hr 30 min"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="font-bold text-navy-900 block">
                Trip Purpose * <span className="text-[10px] font-normal text-slate-500">(Free-text mandatory — enter any legitimate explanation)</span>
              </label>
              <input
                required
                value={travelPurpose}
                onChange={(e) => setTravelPurpose(e.target.value)}
                placeholder="Type exact trip purpose (e.g., Hospital emergency, Agricultural transportation...)"
                className="w-full rounded-lg border-2 border-blue-300 bg-blue-50/30 px-3 py-2 font-medium focus:outline-none focus:border-blue-600"
              />
              <div className="flex flex-wrap gap-1.5">
                {TRIP_PURPOSE_EXAMPLES.map((ex) => (
                  <button
                    type="button"
                    key={ex}
                    onClick={() => setTravelPurpose(ex)}
                    className="px-2 py-0.5 rounded-full bg-slate-100 hover:bg-blue-100 border border-slate-200 text-[10px] font-semibold text-slate-700"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>
            {verifiedSession ? (
              <div className="rounded-lg bg-emerald-50 border border-emerald-300 px-3 py-2 text-[11px] font-bold text-emerald-900">
                Verified Session Linked: <span className="font-mono">{verifiedSession.sessionId}</span>
                {verifiedSession.overrideReason ? ` (Override: ${verifiedSession.overrideReason})` : ''}
              </div>
            ) : onOpenUnifiedScanner ? (
              <div className="rounded-lg bg-amber-50 border border-amber-300 px-3 py-2 text-[11px] text-amber-900 flex flex-wrap items-center justify-between gap-2">
                <span>Recommended: complete the <strong>Unified Vehicle Document Verification</strong> before registering a new vehicle.</span>
                <button type="button" onClick={onOpenUnifiedScanner} className="px-2.5 py-1 rounded bg-navy-900 text-white font-bold">
                  Open Unified Scanner
                </button>
              </div>
            ) : null}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Latitude *</label>
                <input
                  required
                  type="number"
                  step="any"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Longitude *</label>
                <input
                  required
                  type="number"
                  step="any"
                  value={lon}
                  onChange={(e) => setLon(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Nearest Check Post</label>
                <select
                  value={checkPostId}
                  onChange={(e) => setCheckPostId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold"
                >
                  {checkPosts.map((cp) => (
                    <option key={cp.id} value={cp.id}>
                      {cp.id} — {cp.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex flex-wrap gap-4 rounded-xl bg-slate-50 border border-slate-200 p-3">
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={joinLiveSim}
                  onChange={(e) => setJoinLiveSim(e.target.checked)}
                  className="rounded text-blue-600"
                />
                Join existing 10-second live GPS simulation (Demo tracking)
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-600">
                <input
                  type="checkbox"
                  checked={coordIsDemo}
                  onChange={(e) => setCoordIsDemo(e.target.checked)}
                  className="rounded text-amber-600"
                />
                Mark coordinates as demonstration location
              </label>
            </div>
          </section>

          {/* Section 4: Inspection Info */}
          <section className="space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-900 border-b border-slate-200 pb-1.5">
              4. Initial Inspection Information
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Inspection ID</label>
                <input
                  disabled
                  value="Auto (INS-2026-...)"
                  className="w-full rounded-lg border border-slate-200 bg-slate-100 px-2 py-2 font-mono text-[11px] text-slate-500"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Inspecting Officer</label>
                <input
                  value={officerName}
                  onChange={(e) => setOfficerName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Date</label>
                <input
                  type="date"
                  value={insDate}
                  onChange={(e) => setInsDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Time</label>
                <input
                  type="time"
                  value={insTime}
                  onChange={(e) => setInsTime(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Document Verification</label>
                <select
                  value={docStatus}
                  onChange={(e) => setDocStatus(e.target.value as typeof docStatus)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold"
                >
                  <option value="VERIFIED">Verified</option>
                  <option value="PENDING">Pending</option>
                  <option value="DISCREPANCY">Discrepancy</option>
                  <option value="MISSING">Missing</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="font-semibold text-slate-600 block mb-1">Inspection Remarks</label>
                <input
                  value={insRemarks}
                  onChange={(e) => setInsRemarks(e.target.value)}
                  placeholder="Observations recorded at check post..."
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
            </div>
          </section>

          {/* Section 5: Risk Info */}
          <section className="space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-900 border-b border-slate-200 pb-1.5">
              5. Risk Assessment Status
            </h3>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['NORMAL', 'Normal (Green)', 'bg-emerald-50 border-emerald-300 text-emerald-800'],
                  ['UNDER_REVIEW', 'Under Review (Amber)', 'bg-amber-50 border-amber-300 text-amber-800'],
                  ['SUSPICIOUS', 'Suspicious (Red)', 'bg-red-50 border-red-300 text-red-800'],
                ] as const
              ).map(([val, label, activeCls]) => (
                <button
                  type="button"
                  key={val}
                  onClick={() => setRiskStatus(val)}
                  className={`py-2 px-2.5 rounded-xl border font-bold text-xs transition ${
                    riskStatus === val
                      ? `${activeCls} ring-2 ring-offset-1 ring-current`
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {riskStatus !== 'NORMAL' && (
              <div className="rounded-xl border border-red-200 bg-red-50/70 p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-red-900 font-bold text-[11px]">
                  <ShieldAlert className="w-4 h-4" />
                  Status recorded as: {riskStatus === 'SUSPICIOUS' ? 'SUSPICIOUS — AWAITING VERIFICATION' : 'UNDER REVIEW'}
                </div>
                <select
                  value={flagRule}
                  onChange={(e) => setFlagRule(e.target.value)}
                  className="w-full rounded-lg border border-red-200 bg-white px-2.5 py-1.5"
                >
                  <option value="UNDOCUMENTED_CASH_REPORT">Cash recorded without supporting documentation</option>
                  <option value="RESTRICTED_GOODS_CONCERN">Suspected prohibited or restricted goods</option>
                  <option value="DOCUMENT_DISCREPANCY">Vehicle document discrepancy</option>
                  <option value="OFFICER_REPORTED_SUSPICIOUS">Officer-reported suspicious circumstances</option>
                  <option value="UNRESOLVED_INCIDENT">Unresolved inspection incident</option>
                </select>
                <textarea
                  required
                  rows={2}
                  value={flagReason}
                  onChange={(e) => setFlagReason(e.target.value)}
                  placeholder="Describe the exact reason requiring supervisory review..."
                  className="w-full rounded-lg border border-red-200 bg-white px-2.5 py-1.5"
                />
              </div>
            )}
          </section>

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="submit"
              disabled={busy}
              className="px-6 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold text-xs shadow-md transition disabled:opacity-60"
            >
              {busy ? 'Saving Vehicle & Inspection...' : 'Save Vehicle'}
            </button>
          </div>
        </form>

        {/* Right live coordinate picker GIS map */}
        <div className="xl:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm p-3 flex flex-col">
          <div className="flex items-center justify-between mb-2 px-1">
            <div>
              <div className="text-xs font-extrabold text-navy-900">
                Shivamogga GIS Coordinate Picker
              </div>
              <div className="text-[10px] text-slate-500">
                Click &ldquo;Pick Location on Map&rdquo; then click any road or check-post approach.
              </div>
            </div>
            <span className="font-mono text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-1 rounded">
              {lat}, {lon}
            </span>
          </div>
          <div className="flex-1 min-h-[460px]">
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
              onSelectCheckPost={() => {}}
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

      {/* View Uploaded Documents Modal */}
      {showDocsModal && activeDraft && (
        <div className="fixed inset-0 z-[2100] bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[85vh] overflow-y-auto p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h3 className="text-sm font-extrabold text-navy-900">
                Uploaded Documents — Draft {activeDraft.id}
              </h3>
              <button type="button" onClick={() => setShowDocsModal(false)} className="p-1 rounded hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {activeDraft.documents.map((d) => {
                const st = activeDraft.docStatuses?.[d.doc_type] || 'MISSING';
                const isPdf = (d.mime_type || '').includes('pdf') || (d.file_name || '').toLowerCase().endsWith('.pdf');
                return (
                  <div key={d.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-navy-900">{String(d.doc_type).replace('_', ' ')}</span>
                      <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${STATUS_BADGE[st] || 'bg-slate-100'}`}>
                        {st}
                      </span>
                    </div>
                    <div className="h-36 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center overflow-hidden">
                      {d.storage_url ? (
                        isPdf ? (
                          <a href={d.storage_url} target="_blank" rel="noreferrer" className="text-center text-blue-700 font-bold">
                            <FileText className="w-8 h-8 mx-auto mb-1" />
                            Open PDF
                          </a>
                        ) : (
                          <img src={d.storage_url} alt={d.doc_type} className="max-h-36 object-contain" />
                        )
                      ) : (
                        <span className="text-slate-400">No file stored</span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-600 truncate">
                      <strong>{d.id}</strong> • {d.file_name || d.status}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
