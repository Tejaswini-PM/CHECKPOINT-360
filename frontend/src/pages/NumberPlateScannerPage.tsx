import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Camera,
  CheckCircle2,
  FilePlus2,
  MapPin,
  ScanLine,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { tCategory, tRiskStatus } from '../i18n/helpers';
import type { OcrScanResult, Vehicle } from '../types';

interface NumberPlateScannerPageProps {
  onProceedToAddVehicle: (plate: string) => void;
  onInspectVehicle: (vehicleId: string) => void;
}

export const NumberPlateScannerPage: React.FC<NumberPlateScannerPageProps> = ({
  onProceedToAddVehicle,
  onInspectVehicle,
}) => {
  const { t } = useTranslation();
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<OcrScanResult | null>(null);
  const [editablePlate, setEditablePlate] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupState, setLookupState] = useState<{
    checked: boolean;
    valid: boolean;
    exists: boolean;
    match: Vehicle | null;
  } | null>(null);
  const [error, setError] = useState('');

  // Camera capture
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraActive(false);
  };

  useEffect(() => () => stopCamera(), []);

  const startCamera = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 50);
    } catch {
      setError('Camera permission denied or unavailable. Please upload a vehicle photograph instead.');
    }
  };

  const runOcrFile = async (file: File) => {
    setError('');
    setResult(null);
    setLookupState(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(file));

    setScanning(true);
    try {
      const res = await api.scanNumberPlate(file);
      setResult(res);
      setEditablePlate(res.extracted_text || '');
      if (res.extracted_text) {
        setLookupState({
          checked: true,
          valid: res.format_valid,
          exists: res.exists_in_registry,
          match: res.registry_match,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OCR scanning failed. Enter plate manually.');
    } finally {
      setScanning(false);
    }
  };

  const captureFrame = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const canvas = document.createElement('canvas');
    canvas.width = vid.videoWidth || 1280;
    canvas.height = vid.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        stopCamera();
        if (blob) {
          const f = new File([blob], `plate_capture_${Date.now()}.jpg`, { type: 'image/jpeg' });
          runOcrFile(f);
        }
      },
      'image/jpeg',
      0.92
    );
  };

  const checkRegistry = async () => {
    if (!editablePlate.trim()) return;
    setLookupBusy(true);
    try {
      const res = await api.lookupPlate(editablePlate.trim().toUpperCase());
      setLookupState({
        checked: true,
        valid: res.format_valid,
        exists: res.exists_in_registry,
        match: res.registry_match,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registry lookup failed');
    } finally {
      setLookupBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ScanLine className="w-5 h-5 text-teal-700" />
          <div>
            <h2 className="text-base font-extrabold text-navy-900">
              {t('scanner.plateTitle')}
            </h2>
            <p className="text-xs text-slate-500">
              {t('scanner.plateSub')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <label className="px-3.5 py-2 rounded-xl bg-navy-900 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-4 h-4" /> {t('scanner.uploadPhoto')}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) runOcrFile(f);
              }}
            />
          </label>
          <button
            onClick={cameraActive ? stopCamera : startCamera}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              cameraActive ? 'bg-red-600 text-white' : 'bg-teal-700 hover:bg-teal-800 text-white'
            }`}
          >
            {cameraActive ? <X className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
            {cameraActive ? t('common.stopCamera') : t('common.useCamera')}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Image / Camera Preview Panel */}
        <div className="xl:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-col items-center justify-center min-h-[380px]">
          {cameraActive ? (
            <div className="w-full space-y-3">
              <video ref={videoRef} className="w-full max-h-[380px] rounded-xl bg-black object-contain" muted playsInline />
              <div className="flex justify-center">
                <button
                  onClick={captureFrame}
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-2"
                >
                  <Camera className="w-4 h-4" /> {t('scanner.captureScanPlate')}
                </button>
              </div>
            </div>
          ) : previewUrl ? (
            <div className="relative inline-block max-w-full">
              <img
                src={previewUrl}
                alt="Uploaded vehicle"
                className="max-h-[420px] rounded-xl border border-slate-200 object-contain"
              />
              {result?.plate_box && (
                <div
                  style={{
                    left: `${result.plate_box.x}%`,
                    top: `${result.plate_box.y}%`,
                    width: `${result.plate_box.w}%`,
                    height: `${result.plate_box.h}%`,
                  }}
                  className="absolute border-2 border-emerald-400 bg-emerald-400/15 rounded pointer-events-none shadow"
                >
                  <span className="absolute -top-5 left-0 bg-emerald-600 text-white font-mono text-[10px] font-bold px-1.5 rounded">
                    PLATE REGION
                  </span>
                </div>
              )}
              {scanning && (
                <div className="absolute inset-0 bg-navy-950/60 rounded-xl flex flex-col items-center justify-center text-white gap-2">
                  <div className="h-8 w-8 rounded-full border-4 border-sky-400 border-t-transparent animate-spin" />
                  <span className="text-xs font-bold tracking-wider uppercase">
                    {t('scanner.runningOcr')}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="text-center text-slate-400 space-y-2 p-8">
              <ScanLine className="w-12 h-12 mx-auto opacity-40" />
              <div className="text-sm font-bold text-slate-600">{t('scanner.plateDropHint')}</div>
              <div className="text-xs">
                {t('scanner.plateDropSub')}
              </div>
            </div>
          )}
        </div>

        {/* OCR Extraction & Registry Match Panel */}
        <div className="xl:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4 text-xs">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-900 border-b border-slate-200 pb-1.5">
            {t('scanner.recognitionTitle')}
          </h3>

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-[10px] uppercase text-slate-500 font-bold">{t('scanner.scanStatus')}</div>
              <div className="font-extrabold text-navy-900 mt-0.5">
                {scanning ? t('scanner.runningOcr') : result ? (result.success ? t('scanner.detected') : t('scanner.manualEntry')) : t('scanner.idle')}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-[10px] uppercase text-slate-500 font-bold">{t('common.confidence')}</div>
              <div className="font-mono font-extrabold text-teal-700 mt-0.5">
                {result ? `${result.confidence.toFixed(1)}%` : '—'}
              </div>
            </div>
          </div>

          {result?.message && (
            <div className="rounded-lg bg-blue-50 border border-blue-200 px-3 py-2 text-blue-900">
              {result.message}
              <span className="block text-[10px] text-blue-700/70 font-mono mt-0.5">
                Engine: {result.engine}
              </span>
            </div>
          )}

          <div>
            <label className="font-semibold text-slate-600 block mb-1">
              {t('scanner.extractedRegLabel')}
            </label>
            <div className="flex gap-2">
              <input
                value={editablePlate}
                onChange={(e) => setEditablePlate(e.target.value.toUpperCase())}
                placeholder="KA-14-AB-1234"
                className="flex-1 rounded-xl border-2 border-navy-800 px-3 py-2.5 font-mono text-base font-extrabold tracking-widest uppercase text-navy-900 focus:outline-none focus:border-blue-600"
              />
              <button
                type="button"
                disabled={lookupBusy || !editablePlate.trim()}
                onClick={checkRegistry}
                className="px-3.5 rounded-xl bg-navy-900 hover:bg-blue-700 text-white font-bold flex items-center gap-1 disabled:opacity-50"
              >
                <Search className="w-4 h-4" /> {t('scanner.verifyBtn')}
              </button>
            </div>
          </div>

          {lookupState && (
            <div
              className={`rounded-xl border p-3 space-y-2 ${
                lookupState.exists
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : lookupState.valid
                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              <div className="flex items-center justify-between font-bold">
                <span>
                  {lookupState.exists
                    ? t('scanner.matchFound')
                    : t('scanner.notFound')}
                </span>
                <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-white/80">
                  {t('common.format')}: {lookupState.valid ? t('common.valid') : t('common.check')}
                </span>
              </div>
              {lookupState.match && (
                <div className="rounded-lg bg-white p-2.5 border border-emerald-200 space-y-1">
                  <div className="font-extrabold text-navy-900">
                    {lookupState.match.id} • {lookupState.match.registration_number} ({tCategory(t, lookupState.match.category)})
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {t('common.route')}: {lookupState.match.origin} → {lookupState.match.destination} • {t('common.status')}:{' '}
                    <strong>{tRiskStatus(t, lookupState.match.risk_status)}</strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => onInspectVehicle(lookupState.match!.id)}
                    className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 text-white font-bold text-[11px]"
                  >
                    <MapPin className="w-3 h-3" /> {t('scanner.openVehicleOnMap')}
                  </button>
                </div>
              )}
            </div>
          )}

          {result && result.raw_texts.length > 0 && (
            <div>
              <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">
                {t('scanner.allDetectedCandidates')}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {result.raw_texts.map((rt, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setEditablePlate(rt.text.toUpperCase())}
                    className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-blue-100 border border-slate-200 font-mono text-[10px]"
                  >
                    {rt.text} ({rt.confidence}%)
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-slate-200">
            <button
              type="button"
              disabled={!editablePlate.trim()}
              onClick={() => onProceedToAddVehicle(editablePlate.trim().toUpperCase())}
              className="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <FilePlus2 className="w-4 h-4" />
              {t('scanner.proceedAddVehicle')}
            </button>
            <p className="text-[10px] text-slate-400 text-center mt-1.5">
              <CheckCircle2 className="w-3 h-3 inline mr-1" />
              {t('scanner.confirmBeforeSave')}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
