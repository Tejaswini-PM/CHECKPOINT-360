import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Camera,
  CheckCircle2,
  RotateCw,
  ScanLine,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useTracking } from '../context/TrackingContext';
import { tDocStatus, tDocType } from '../i18n/helpers';

const DOC_META: Record<string, { title: string; fields: string[] }> = {
  NUMBER_PLATE: {
    title: 'Number Plate Scanner',
    fields: ['registration_number', 'state_code', 'rto_code', 'sequence'],
  },
  DRIVING_LICENCE: {
    title: 'Driving Licence Scanner',
    fields: ['licence_number', 'holder_name', 'date_of_birth', 'valid_until', 'issuing_authority', 'vehicle_class'],
  },
  RC: {
    title: 'RC Certificate Scanner',
    fields: ['registration_number', 'owner_name', 'make', 'model', 'vehicle_class', 'fuel_type', 'registration_date', 'validity'],
  },
  INSURANCE: {
    title: 'Insurance Certificate Scanner',
    fields: ['policy_number', 'insurer_name', 'registration_number', 'start_date', 'expiry_date'],
  },
  FITNESS: {
    title: 'Fitness Certificate Scanner',
    fields: ['certificate_number', 'registration_number', 'validity_date', 'issuing_authority'],
  },
  PERMIT: {
    title: 'Vehicle Permit Scanner',
    fields: ['permit_number', 'permit_category', 'registration_number', 'validity', 'issuing_authority', 'restrictions'],
  },
};

interface DocumentScannerPageProps {
  docType: 'NUMBER_PLATE' | 'DRIVING_LICENCE' | 'RC' | 'INSURANCE' | 'FITNESS' | 'PERMIT';
  activeInspectionId?: string;
  activeVehicleId?: string;
  onScanned?: (doc: Record<string, any>) => void;
}

export const DocumentScannerPage: React.FC<DocumentScannerPageProps> = ({
  docType,
  activeInspectionId,
  activeVehicleId,
  onScanned,
}) => {
  const { t } = useTranslation();
  const { vehicles } = useTracking();
  const meta = DOC_META[docType];
  const localizedDocTitle = tDocType(t, docType);

  const [vehicleId, setVehicleId] = useState(activeVehicleId || '');
  const [inspectionId, setInspectionId] = useState(activeInspectionId || '');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rotation, setRotation] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [docRecord, setDocRecord] = useState<Record<string, any> | null>(null);
  const [editableFields, setEditableFields] = useState<Record<string, string>>({});
  const [naReason, setNaReason] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // Camera
  const [camOpen, setCamOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    setDocRecord(null);
    setEditableFields({});
    setPreviewUrl(null);
    setSelectedFile(null);
    setRotation(0);
    setMsg('');
    setError('');
  }, [docType]);

  useEffect(() => {
    if (activeVehicleId) setVehicleId(activeVehicleId);
    if (activeInspectionId) setInspectionId(activeInspectionId);
  }, [activeVehicleId, activeInspectionId]);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
  }, []);

  const startCamera = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = s;
      setCamOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      setError('Camera unavailable. Please upload a document photo or PDF.');
    }
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCamOpen(false);
  };

  const snapFrame = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const c = document.createElement('canvas');
    c.width = vid.videoWidth || 1280;
    c.height = vid.videoHeight || 720;
    c.getContext('2d')?.drawImage(vid, 0, 0, c.width, c.height);
    c.toBlob((blob) => {
      stopCamera();
      if (blob) {
        const f = new File([blob], `${docType.toLowerCase()}_${Date.now()}.jpg`, { type: 'image/jpeg' });
        setSelectedFile(f);
        setPreviewUrl(URL.createObjectURL(f));
        setRotation(0);
      }
    }, 'image/jpeg', 0.92);
  };

  const handleFilePick = (f: File) => {
    setSelectedFile(f);
    setPreviewUrl(URL.createObjectURL(f));
    setRotation(0);
    setMsg('');
    setError('');
  };

  // Apply rotation on canvas before uploading to OCR so rotated photos scan accurately!
  const prepareRotatedFile = async (file: File, deg: number): Promise<File> => {
    if (deg % 360 === 0 || !file.type.startsWith('image/')) return file;
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        const swap = deg % 180 !== 0;
        c.width = swap ? img.height : img.width;
        c.height = swap ? img.width : img.height;
        const ctx = c.getContext('2d');
        if (!ctx) return resolve(file);
        ctx.translate(c.width / 2, c.height / 2);
        ctx.rotate((deg * Math.PI) / 180);
        ctx.drawImage(img, -img.width / 2, -img.height / 2);
        c.toBlob((blob) => {
          resolve(blob ? new File([blob], file.name, { type: 'image/jpeg' }) : file);
        }, 'image/jpeg', 0.92);
      };
      img.onerror = () => resolve(file);
      img.src = URL.createObjectURL(file);
    });
  };

  const handleScan = async () => {
    if (!selectedFile) return;
    setScanning(true);
    setError('');
    setMsg('');
    try {
      const toSend = await prepareRotatedFile(selectedFile, rotation);
      const fd = new FormData();
      fd.append('file', toSend);
      fd.append('doc_type', docType);
      if (inspectionId.trim()) fd.append('inspection_id', inspectionId.trim().toUpperCase());
      if (vehicleId.trim()) fd.append('vehicle_id', vehicleId.trim().toUpperCase());

      const res = await api.scanDocument(fd);
      setDocRecord(res.document);
      setEditableFields(res.document.effective_fields || {});
      setMsg(res.message);
      onScanned?.(res.document);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document OCR failed.');
    } finally {
      setScanning(false);
    }
  };

  const handleSaveCorrection = async () => {
    if (!docRecord) return;
    try {
      const res = await api.correctDocument(
        docRecord.id,
        editableFields,
        'Officer reviewed & verified OCR extraction'
      );
      setDocRecord(res.document);
      setMsg('Officer correction saved separately with audit trail (original OCR preserved).');
      onScanned?.(res.document);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save correction');
    }
  };

  const handleMarkNA = async (status: 'NOT_APPLICABLE' | 'UNAVAILABLE') => {
    if (!naReason.trim()) {
      setError('Please enter a reason before marking a document unavailable or not applicable.');
      return;
    }
    try {
      const res = await api.markDocumentStatus({
        doc_type: docType,
        status,
        reason: naReason.trim(),
        inspection_id: inspectionId.trim() || undefined,
        vehicle_id: vehicleId.trim() || undefined,
      });
      setDocRecord(res.document);
      setMsg(`Marked ${meta.title} as ${status}.`);
      onScanned?.(res.document);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark status');
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ScanLine className="w-5 h-5 text-teal-700" />
          <div>
            <h2 className="text-base font-extrabold text-navy-900">{localizedDocTitle}</h2>
            <p className="text-xs text-slate-500">
              {t('scanner.ocrDisclaimer')}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <select
            value={vehicleId}
            onChange={(e) => setVehicleId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
          >
            <option value="">{t('incidents.vehicleOptional')}</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.id} • {v.registration_number}
              </option>
            ))}
          </select>
          <input
            value={inspectionId}
            onChange={(e) => setInspectionId(e.target.value.toUpperCase())}
            placeholder="INS-2026-..."
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono w-40"
          />
        </div>
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" /> {msg}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 text-xs">
        {/* Left: Capture / Upload / Rotate / Preview */}
        <div className="xl:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            <label className="px-3 py-2 rounded-xl bg-navy-900 hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-4 h-4" /> {t('scanner.uploadImagePdf')}
              <input
                type="file"
                accept="image/*,.pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFilePick(f);
                }}
              />
            </label>
            <button
              type="button"
              onClick={camOpen ? stopCamera : startCamera}
              className={`px-3 py-2 rounded-xl font-bold flex items-center gap-1.5 ${
                camOpen ? 'bg-red-600 text-white' : 'bg-teal-700 text-white'
              }`}
            >
              {camOpen ? <X className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
              {camOpen ? t('common.closeCamera') : t('scanner.captureCamera')}
            </button>
            {previewUrl && selectedFile?.type.startsWith('image/') && (
              <button
                type="button"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 font-bold flex items-center gap-1.5"
              >
                <RotateCw className="w-4 h-4" /> {t('common.rotate90')} ({rotation}°)
              </button>
            )}
          </div>

          {camOpen && (
            <div className="space-y-2">
              <video ref={videoRef} className="w-full max-h-64 rounded-xl bg-black" muted playsInline />
              <button onClick={snapFrame} className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white font-bold">
                {t('scanner.captureDocPhoto')}
              </button>
            </div>
          )}

          <div className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 min-h-[260px] p-4 flex items-center justify-center overflow-hidden">
            {previewUrl ? (
              selectedFile?.type === 'application/pdf' ? (
                <div className="text-center font-bold text-blue-700">
                  {t('scanner.pdfReady', { name: selectedFile.name })}
                </div>
              ) : (
                <img
                  src={previewUrl}
                  alt="Document preview"
                  style={{ transform: `rotate(${rotation}deg)` }}
                  className="max-h-72 object-contain transition-transform"
                />
              )
            ) : (
              <div className="text-slate-400 text-center">
                {t('scanner.docDropHint')}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!selectedFile || scanning}
            onClick={handleScan}
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold disabled:opacity-50"
          >
            {scanning ? t('scanner.runningOcr') : t('scanner.scanExtractBtn', { doc: localizedDocTitle })}
          </button>

          {/* Mark N/A or Unavailable */}
          <div className="pt-3 border-t border-slate-200 space-y-2">
            <div className="font-bold text-slate-600">{t('scanner.docNaQuestion')}</div>
            <div className="flex gap-2">
              <input
                value={naReason}
                onChange={(e) => setNaReason(e.target.value)}
                placeholder={t('scanner.docNaPlaceholder')}
                className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
              <button
                type="button"
                onClick={() => handleMarkNA('NOT_APPLICABLE')}
                className="px-2.5 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 font-bold"
              >
                {t('common.na')}
              </button>
              <button
                type="button"
                onClick={() => handleMarkNA('UNAVAILABLE')}
                className="px-2.5 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold"
              >
                {t('common.unavailable')}
              </button>
            </div>
          </div>
        </div>

        {/* Right: Extracted OCR Fields & Officer Correction */}
        <div className="xl:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h3 className="font-extrabold text-navy-900 uppercase tracking-wider">
              {t('scanner.extractedFieldsTitle')}
            </h3>
            {docRecord && (
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  docRecord.verification_status === 'OFFICER_REVIEWED'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {tDocStatus(t, docRecord.verification_status)}
              </span>
            )}
          </div>

          {docRecord ? (
            <>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
                  <div className="text-[9px] text-slate-500 uppercase font-bold">{t('scanner.docId')}</div>
                  <div className="font-mono font-extrabold text-navy-900">{docRecord.id}</div>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
                  <div className="text-[9px] text-slate-500 uppercase font-bold">{t('scanner.ocrConfidence')}</div>
                  <div className="font-mono font-extrabold text-teal-700">{docRecord.confidence}%</div>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
                  <div className="text-[9px] text-slate-500 uppercase font-bold">{t('scanner.origin')}</div>
                  <div className="font-bold text-blue-700">
                    {docRecord.is_officer_corrected ? t('scanner.officerReviewed') : t('scanner.ocrExtracted')}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                {meta.fields.map((fk) => {
                  const val = editableFields[fk] ?? '';
                  const missing = !val.trim();
                  return (
                    <div key={fk}>
                      <label className="flex justify-between font-semibold text-slate-600 mb-0.5">
                        <span className="capitalize">{fk.replace(/_/g, ' ')}</span>
                        {missing && <span className="text-amber-600 text-[10px] font-bold">{t('common.missing')}</span>}
                      </label>
                      <input
                        value={val}
                        onChange={(e) => setEditableFields((prev) => ({ ...prev, [fk]: e.target.value }))}
                        className={`w-full rounded-lg border px-2.5 py-1.5 font-mono ${
                          missing ? 'border-amber-300 bg-amber-50/40' : 'border-slate-300'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleSaveCorrection}
                className="w-full py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold"
              >
                {t('scanner.saveVerifiedFields')}
              </button>

              {docRecord.raw_text && (
                <details className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <summary className="font-bold text-slate-600 cursor-pointer">
                    {t('scanner.viewOriginalOcr')}
                  </summary>
                  <pre className="mt-1.5 whitespace-pre-wrap font-mono text-[10px] text-slate-700">
                    {docRecord.raw_text}
                  </pre>
                </details>
              )}
            </>
          ) : (
            <div className="p-10 text-center text-slate-400">
              {t('scanner.scanLeftPrompt')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
