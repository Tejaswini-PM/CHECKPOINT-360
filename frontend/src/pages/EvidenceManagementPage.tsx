import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Camera,
  CheckCircle2,
  Clock,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  MapPin,
  Mic,
  RefreshCw,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import { api, formatBytes, formatDateTimeIST, resolveMediaUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTracking } from '../context/TrackingContext';
import { tEvidenceCategory, tLocationSource, tMediaType } from '../i18n/helpers';
import type { EvidenceRecord, InspectionRecord } from '../types';

function formatISTNow(date = new Date()): string {
  const formatted = date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
  return `${formatted} IST`;
}

const EVIDENCE_CATEGORIES = [
  'Vehicle Photograph',
  'Number Plate Photograph',
  'Inspection Photograph',
  'Cash-Related Evidence',
  'Goods Photograph',
  'Short Video',
  'Audio Recording',
  'Driving Licence Document',
  'Vehicle Registration Document',
  'Insurance Document',
  'Other Supporting File',
];

export const EvidenceManagementPage: React.FC<{ initialTab?: 'upload' | 'library' }> = ({
  initialTab = 'upload',
}) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { vehicles, checkPosts } = useTracking();
  const [tab, setTab] = useState<'upload' | 'library'>(initialTab);
  const [inspections, setInspections] = useState<InspectionRecord[]>([]);
  const [items, setItems] = useState<EvidenceRecord[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);

  const [category, setCategory] = useState(EVIDENCE_CATEGORIES[0]);
  const [description, setDescription] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [inspectionId, setInspectionId] = useState('');
  const [checkPostId, setCheckPostId] = useState(() => {
    try {
      return localStorage.getItem('cp360_selected_station') || 'CP-01';
    } catch {
      return 'CP-01';
    }
  });
  const [deviceLat, setDeviceLat] = useState<string>('');
  const [deviceLon, setDeviceLon] = useState<string>('');
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'fetching' | 'locked' | 'unavailable'>('idle');
  const [captureTimestamp, setCaptureTimestamp] = useState<string>('');
  const [locSource, setLocSource] = useState<'DEVICE_REPORTED' | 'OFFICER_VERIFIED' | 'UNAVAILABLE'>('UNAVAILABLE');

  const assignedCheckPost = checkPosts.find((cp) => cp.id === checkPostId);
  const departureCheckpointName =
    assignedCheckPost
      ? `${assignedCheckPost.id} — ${assignedCheckPost.name}`
      : user?.station || checkPostId || 'Shivamogga Check Post';

  const latestGpsRef = useRef<{ lat: string; lon: string; acc: number | null }>({
    lat: '',
    lon: '',
    acc: null,
  });
  latestGpsRef.current = { lat: deviceLat, lon: deviceLon, acc: gpsAccuracy };

  const [filterMedia, setFilterMedia] = useState('ALL');
  const [filterVehicle, setFilterVehicle] = useState('ALL');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // Camera & Mic recording
  const [camOn, setCamOn] = useState(false);
  const [recAudio, setRecAudio] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const audioRecRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  useEffect(() => setTab(initialTab), [initialTab]);

  const loadData = async () => {
    try {
      const [insRes, evRes] = await Promise.all([
        api.listInspections(),
        api.listEvidence({
          media_type: filterMedia,
          vehicle_id: filterVehicle,
        }),
      ]);
      setInspections(insRes.inspections);
      setItems(evRes.evidence);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadData();
  }, [filterMedia, filterVehicle]);

  useEffect(() => {
    return () => {
      camStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (filePreview) URL.revokeObjectURL(filePreview);
    };
  }, []);

  const pickFile = (f: File) => {
    if (filePreview) URL.revokeObjectURL(filePreview);
    setSelectedFile(f);
    setFilePreview(URL.createObjectURL(f));
    setMsg('');
    setError('');
  };

  const getBrowserGps = (silent = false): Promise<{ lat: string; lon: string; acc: number | null } | null> => {
    if (!navigator.geolocation) {
      setGpsStatus('unavailable');
      if (!silent) setError('Geolocation is not supported in this browser. You can enter coordinates manually.');
      return Promise.resolve(null);
    }
    setGpsStatus('fetching');
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude.toFixed(6);
          const lon = pos.coords.longitude.toFixed(6);
          const acc = typeof pos.coords.accuracy === 'number' ? Math.round(pos.coords.accuracy * 10) / 10 : null;
          setDeviceLat(lat);
          setDeviceLon(lon);
          setGpsAccuracy(acc);
          setLocSource('DEVICE_REPORTED');
          setGpsStatus('locked');
          if (!captureTimestamp) setCaptureTimestamp(formatISTNow());
          resolve({ lat, lon, acc });
        },
        () => {
          setGpsStatus('unavailable');
          if (!silent) {
            setError('GPS unavailable or permission denied — you can enter coordinates manually or upload without GPS.');
          }
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }
      );
    });
  };

  const toggleCam = async () => {
    if (camOn) {
      camStreamRef.current?.getTracks().forEach((t) => t.stop());
      setCamOn(false);
      return;
    }
    // Automatically fetch officer GPS when opening camera (non-blocking)
    getBrowserGps(true);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      camStreamRef.current = s;
      setCamOn(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      setError('Camera unavailable. Please choose a file from device.');
    }
  };

  const snapPhoto = async () => {
    const vid = videoRef.current;
    if (!vid) return;
    // Capture frame immediately before async GPS wait so shot isn't missed
    const c = document.createElement('canvas');
    c.width = vid.videoWidth || 1280;
    c.height = vid.videoHeight || 720;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.drawImage(vid, 0, 0, c.width, c.height);
    }

    // Use already locked/manual coordinates immediately; otherwise attempt a quick non-blocking GPS fetch
    let latVal = latestGpsRef.current.lat.trim();
    let lonVal = latestGpsRef.current.lon.trim();
    let accVal = latestGpsRef.current.acc;
    if (!latVal || !lonVal) {
      const fetched = await Promise.race([
        getBrowserGps(true),
        new Promise<null>((r) => window.setTimeout(() => r(null), 2500)),
      ]);
      if (fetched) {
        latVal = fetched.lat;
        lonVal = fetched.lon;
        accVal = fetched.acc;
      }
    }

    const istStamp = formatISTNow();
    setCaptureTimestamp(istStamp);

    // Stamp dark translucent geo-tag footer onto JPEG canvas
    if (ctx) {
      const fontSize = Math.max(13, Math.round(c.width * 0.02));
      const lineGap = Math.round(fontSize * 1.4);
      const padX = Math.max(14, Math.round(c.width * 0.022));
      const padY = Math.max(10, Math.round(fontSize * 0.7));
      const footerH = padY * 2 + lineGap * 3;
      const y0 = c.height - footerH;

      ctx.fillStyle = 'rgba(10, 22, 40, 0.80)';
      ctx.fillRect(0, y0, c.width, footerH);

      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(0, y0, c.width, Math.max(2, Math.round(fontSize * 0.14)));

      ctx.font = `700 ${fontSize}px Inter, "Segoe UI", system-ui, sans-serif`;
      ctx.textBaseline = 'top';
      const coordText =
        latVal && lonVal
          ? `${latVal}, ${lonVal}${accVal !== null ? ` (±${accVal}m)` : ''}`
          : 'GPS Unavailable';

      ctx.fillStyle = '#fef08a';
      ctx.fillText(`Departure Checkpoint: ${departureCheckpointName}`, padX, y0 + padY);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`Latitude and Longitude: ${coordText}`, padX, y0 + padY + lineGap);
      ctx.fillStyle = '#bae6fd';
      ctx.fillText(`Capture Date & Time: ${istStamp}`, padX, y0 + padY + lineGap * 2);
    }

    c.toBlob(
      (blob) => {
        camStreamRef.current?.getTracks().forEach((t) => t.stop());
        setCamOn(false);
        if (blob) {
          pickFile(new File([blob], `photo_geotag_${Date.now()}.jpg`, { type: 'image/jpeg' }));
          setCategory('Inspection Photograph');
        }
      },
      'image/jpeg',
      0.92
    );
  };

  const toggleAudioRec = async () => {
    if (recAudio && audioRecRef.current) {
      audioRecRef.current.stop();
      setRecAudio(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      audioChunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        pickFile(new File([blob], `audio_${Date.now()}.webm`, { type: 'audio/webm' }));
        setCategory('Audio Recording');
      };
      audioRecRef.current = mr;
      mr.start();
      setRecAudio(true);
    } catch {
      setError('Microphone permission denied or unavailable.');
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Please select, capture, or record an evidence file.');
      return;
    }
    setBusy(true);
    setError('');
    setMsg('');
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('category', category);
      fd.append('description', description.trim());
      if (vehicleId) fd.append('vehicle_id', vehicleId);
      if (inspectionId) fd.append('inspection_id', inspectionId);
      if (checkPostId) fd.append('check_post_id', checkPostId);
      const tsToSend = captureTimestamp || formatISTNow();
      fd.append('capture_timestamp', tsToSend);
      fd.append('departure_checkpoint', departureCheckpointName);
      if (gpsAccuracy !== null) fd.append('gps_accuracy', String(gpsAccuracy));

      if (deviceLat && deviceLon) {
        fd.append('device_lat', deviceLat);
        fd.append('device_lon', deviceLon);
        fd.append('latitude', deviceLat);
        fd.append('longitude', deviceLon);
        fd.append('location_source', locSource === 'UNAVAILABLE' ? 'DEVICE_REPORTED' : locSource);
      } else {
        fd.append('location_source', 'UNAVAILABLE');
      }

      const res = await api.uploadEvidenceRecord(fd);
      setMsg(t('evidence.uploadedSuccess', { id: res.evidence.id, name: res.evidence.file_name }));
      setSelectedFile(null);
      if (filePreview) URL.revokeObjectURL(filePreview);
      setFilePreview(null);
      setDescription('');
      setCaptureTimestamp('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <FolderOpen className="w-5 h-5 text-teal-700" />
          <div>
            <h2 className="text-base font-extrabold text-navy-900">{t('evidence.title')}</h2>
            <p className="text-xs text-slate-500">
              {t('evidence.sub')}
            </p>
          </div>
        </div>
        <div className="flex rounded-xl bg-slate-100 p-1 gap-1 text-xs font-bold">
          <button
            onClick={() => setTab('upload')}
            className={`px-3 py-1.5 rounded-lg transition ${tab === 'upload' ? 'bg-navy-900 text-white' : 'text-slate-600'}`}
          >
            {t('evidence.uploadTab')}
          </button>
          <button
            onClick={() => setTab('library')}
            className={`px-3 py-1.5 rounded-lg transition ${tab === 'library' ? 'bg-navy-900 text-white' : 'text-slate-600'}`}
          >
            {t('evidence.archiveTab', { count: items.length })}
          </button>
        </div>
      </div>

      {msg && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-2.5 text-xs font-bold text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" /> {msg}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-red-50 border border-red-300 px-4 py-2.5 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}

      {tab === 'upload' && (
        <form onSubmit={handleUpload} className="grid grid-cols-1 xl:grid-cols-12 gap-4 text-xs">
          <div className="xl:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-900 border-b border-slate-200 pb-1.5">
              {t('evidence.sec1Media')}
            </h3>
            <div className="flex flex-wrap gap-2">
              <label className="px-3 py-2 rounded-xl bg-navy-900 hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-4 h-4" /> {t('common.chooseFile')}
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.mp4,.webm,.mov,.mp3,.wav,.m4a,.pdf,.doc,.docx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) pickFile(f);
                  }}
                />
              </label>
              <button
                type="button"
                onClick={toggleCam}
                className={`px-3 py-2 rounded-xl font-bold flex items-center gap-1.5 ${
                  camOn ? 'bg-red-600 text-white' : 'bg-teal-700 text-white'
                }`}
              >
                <Camera className="w-4 h-4" /> {camOn ? t('common.closeCamera') : t('evidence.capturePhoto')}
              </button>
              <button
                type="button"
                onClick={toggleAudioRec}
                className={`px-3 py-2 rounded-xl font-bold flex items-center gap-1.5 ${
                  recAudio ? 'bg-red-600 text-white animate-pulse' : 'bg-amber-600 text-white'
                }`}
              >
                {recAudio ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                {recAudio ? t('evidence.stopRecording') : t('evidence.recordAudio')}
              </button>
            </div>

            {camOn && (
              <div className="space-y-2">
                <video ref={videoRef} className="w-full max-h-64 rounded-xl bg-black" muted playsInline />
                <button
                  type="button"
                  onClick={snapPhoto}
                  className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white font-bold"
                >
                  {t('evidence.takeSnapshot')}
                </button>
              </div>
            )}

            <div className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-4 min-h-[160px] flex flex-col items-center justify-center text-center">
              {selectedFile && filePreview ? (
                <div className="space-y-2 w-full">
                  {selectedFile.type.startsWith('image/') && (
                    <img src={filePreview} className="max-h-56 mx-auto rounded-lg" alt="Preview" />
                  )}
                  {selectedFile.type.startsWith('video/') && (
                    <video src={filePreview} controls className="max-h-56 mx-auto rounded-lg" />
                  )}
                  {selectedFile.type.startsWith('audio/') && (
                    <audio src={filePreview} controls className="mx-auto w-full max-w-sm" />
                  )}
                  {!selectedFile.type.startsWith('image/') &&
                    !selectedFile.type.startsWith('video/') &&
                    !selectedFile.type.startsWith('audio/') && (
                      <FileText className="w-10 h-10 mx-auto text-blue-600" />
                    )}
                  <div className="font-bold text-navy-900">
                    {selectedFile.name}{' '}
                    <span className="text-slate-500 font-normal">({formatBytes(selectedFile.size)})</span>
                  </div>
                </div>
              ) : (
                <div className="text-slate-500 space-y-1">
                  <div className="font-bold text-slate-700">{t('evidence.noFileSelected')}</div>
                  <div className="text-[11px]">
                    {t('evidence.fileHint')}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="xl:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-900 border-b border-slate-200 pb-1.5">
              {t('evidence.sec2Metadata')}
            </h3>
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('evidence.evidenceCategory')}</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold"
              >
                {EVIDENCE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{tEvidenceCategory(t, c)}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">{t('evidence.vehicleId')}</label>
                <select
                  value={vehicleId}
                  onChange={(e) => setVehicleId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2"
                >
                  <option value="">— {t('common.optional')} —</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.id} ({v.registration_number})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">{t('evidence.inspectionId')}</label>
                <select
                  value={inspectionId}
                  onChange={(e) => setInspectionId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2"
                >
                  <option value="">— {t('common.optional')} —</option>
                  {inspections.map((ins) => (
                    <option key={ins.id} value={ins.id}>
                      {ins.id} ({ins.vehicle_id})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">{t('common.checkPost')}</label>
                <select
                  value={checkPostId}
                  onChange={(e) => setCheckPostId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2"
                >
                  {checkPosts.map((cp) => (
                    <option key={cp.id} value={cp.id}>{cp.id}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="font-semibold text-slate-600 block mb-1">{t('common.description')}</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t('evidence.descPlaceholder')}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
              />
            </div>

            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-blue-900">{t('evidence.geoTagTitle')}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      gpsStatus === 'locked'
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                        : gpsStatus === 'fetching'
                        ? 'bg-sky-100 text-sky-800 border-sky-300 animate-pulse'
                        : gpsStatus === 'unavailable'
                        ? 'bg-amber-100 text-amber-800 border-amber-300'
                        : 'bg-slate-100 text-slate-600 border-slate-300'
                    }`}
                  >
                    {gpsStatus === 'locked'
                      ? `${t('evidence.gpsLocked')}${gpsAccuracy !== null ? ` (±${gpsAccuracy}m)` : ''}`
                      : gpsStatus === 'fetching'
                      ? t('evidence.gpsFetching')
                      : gpsStatus === 'unavailable'
                      ? t('evidence.gpsUnavailable')
                      : t('evidence.gpsIdle')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => getBrowserGps(false)}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-blue-100 border border-blue-300 text-blue-700 font-bold text-[11px] flex items-center gap-1 transition"
                >
                  <RefreshCw className={`w-3 h-3 ${gpsStatus === 'fetching' ? 'animate-spin' : ''}`} /> {t('evidence.refreshGps')}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  value={deviceLat}
                  onChange={(e) => {
                    setDeviceLat(e.target.value);
                    if (e.target.value.trim() && deviceLon.trim() && locSource === 'UNAVAILABLE') {
                      setLocSource('OFFICER_VERIFIED');
                    }
                  }}
                  placeholder={`${t('common.latitude')} (13.929900)`}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono"
                />
                <input
                  value={deviceLon}
                  onChange={(e) => {
                    setDeviceLon(e.target.value);
                    if (deviceLat.trim() && e.target.value.trim() && locSource === 'UNAVAILABLE') {
                      setLocSource('OFFICER_VERIFIED');
                    }
                  }}
                  placeholder={`${t('common.longitude')} (75.568100)`}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono"
                />
                <select value={locSource} onChange={(e) => setLocSource(e.target.value as typeof locSource)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-semibold">
                  <option value="UNAVAILABLE">{tLocationSource(t, 'UNAVAILABLE')}</option>
                  <option value="DEVICE_REPORTED">{tLocationSource(t, 'DEVICE_REPORTED')}</option>
                  <option value="OFFICER_VERIFIED">{tLocationSource(t, 'OFFICER_VERIFIED')}</option>
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-blue-900/90 font-medium">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-teal-700" />
                  {t('evidence.departureCheckpoint')} <strong>{departureCheckpointName}</strong>
                </span>
                {captureTimestamp && (
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Clock className="w-3 h-3 text-blue-700" />
                    {captureTimestamp}
                  </span>
                )}
              </div>
              <p className="text-[10px] text-blue-800/80 italic">
                {t('evidence.geoTagNote')}
              </p>
            </div>

            <button
              type="submit"
              disabled={busy || !selectedFile}
              className="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold disabled:opacity-50"
            >
              {busy ? t('evidence.uploading') : t('evidence.storeEvidence')}
            </button>
          </div>
        </form>
      )}

      {tab === 'library' && (
        <div className="space-y-3">
          <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap gap-2 items-center text-xs">
            <select
              value={filterMedia}
              onChange={(e) => setFilterMedia(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
            >
              <option value="ALL">{t('evidence.allMediaTypes')}</option>
              <option value="image">{t('evidence.images')}</option>
              <option value="video">{t('evidence.videos')}</option>
              <option value="audio">{t('evidence.audio')}</option>
              <option value="document">{t('evidence.documents')}</option>
            </select>
            <select
              value={filterVehicle}
              onChange={(e) => setFilterVehicle(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
            >
              <option value="ALL">{t('inspection.allVehicles')}</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>{v.id} • {v.registration_number}</option>
              ))}
            </select>
          </div>

          {items.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-400">
              {t('evidence.noEvidence')}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {items.map((ev) => (
                <div key={ev.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
                  <div className="px-3.5 py-2 bg-navy-900 text-white flex items-center justify-between text-xs">
                    <span className="font-mono font-extrabold text-sky-300">{ev.id}</span>
                    <span className="uppercase text-[10px] font-bold flex items-center gap-1">
                      {ev.media_type === 'image' && <ImageIcon className="w-3 h-3" />}
                      {ev.media_type === 'video' && <Film className="w-3 h-3" />}
                      {ev.media_type === 'audio' && <Volume2 className="w-3 h-3" />}
                      {ev.media_type === 'document' && <FileText className="w-3 h-3" />}
                      {tMediaType(t, ev.media_type)}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-50 flex items-center justify-center min-h-[130px]">
                    {ev.media_type === 'image' && (
                      <img src={resolveMediaUrl(ev.storage_url)} alt={ev.file_name} className="max-h-40 rounded-lg object-contain" />
                    )}
                    {ev.media_type === 'video' && (
                      <video src={resolveMediaUrl(ev.storage_url)} controls className="max-h-40 w-full rounded-lg" />
                    )}
                    {ev.media_type === 'audio' && (
                      <audio src={resolveMediaUrl(ev.storage_url)} controls className="w-full" />
                    )}
                    {ev.media_type === 'document' && (
                      <a href={resolveMediaUrl(ev.storage_url)} target="_blank" rel="noreferrer" className="px-3 py-2 rounded-lg bg-blue-600 text-white font-bold text-xs">
                        {t('common.view')} {ev.file_name}
                      </a>
                    )}
                  </div>
                  <div className="p-3.5 text-xs space-y-1 flex-1">
                    <div className="font-bold text-navy-900">{tEvidenceCategory(t, ev.category)}</div>
                    <div className="text-[11px] text-slate-600 truncate">{ev.file_name} ({formatBytes(ev.file_size_bytes)})</div>
                    {ev.description && <p className="text-[11px] text-slate-700">{ev.description}</p>}
                    <div className="text-[10px] text-slate-500 pt-1 space-y-0.5">
                      <div>{t('common.vehicle')}: <strong>{ev.vehicle_id || '—'}</strong> • {t('evidence.inspectionId')}: <strong>{ev.inspection_id || '—'}</strong></div>
                      <div>{t('common.checkPost')}: <strong>{ev.departure_checkpoint || ev.check_post_id || '—'}</strong> • {t('common.by')}: {ev.uploaded_by}</div>
                      {(ev.latitude ?? ev.device_lat) !== null && (ev.longitude ?? ev.device_lon) !== null && (
                        <div className="font-mono text-teal-800 font-semibold">
                          {t('topbar.gpsLabel')}: {(ev.latitude ?? ev.device_lat)?.toFixed(6)}, {(ev.longitude ?? ev.device_lon)?.toFixed(6)}
                          {ev.gps_accuracy != null ? ` (±${ev.gps_accuracy}m)` : ''}
                        </div>
                      )}
                      <div>{t('evidence.locationSource')} <strong className={ev.location_source === 'OFFICER_VERIFIED' ? 'text-emerald-700' : 'text-amber-700'}>{tLocationSource(t, ev.location_source)}</strong></div>
                      <div className="font-mono">{ev.capture_timestamp || formatDateTimeIST(ev.created_at)}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
