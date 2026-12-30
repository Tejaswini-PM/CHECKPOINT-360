import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  CreditCard,
  FileCheck,
  FileSpreadsheet,
  FileText,
  Layers,
  RotateCw,
  ScanLine,
  Shield,
  ShieldAlert,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { api, formatBytes } from '../api/client';
import {
  optimizeDocumentImage,
  pollBatchDocumentStatus,
  runWithConcurrency,
  uploadDocumentWithProgress,
} from '../utils/fastUpload';

type DocTypeKey =
  | 'RC'
  | 'DRIVING_LICENCE'
  | 'FITNESS'
  | 'INSURANCE'
  | 'NUMBER_PLATE'
  | 'PERMIT';

type UploadState = 'IDLE' | 'PENDING' | 'UPLOADING' | 'COMPLETED' | 'FAILED';
type OcrState = 'IDLE' | 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'CACHED' | 'FAILED';

interface DocSlotMeta {
  key: DocTypeKey;
  label: string;
  short: string;
  icon: React.FC<{ className?: string }>;
  requiredHint: boolean;
}

const DOC_SPECS: DocSlotMeta[] = [
  { key: 'RC', label: 'RC – Registration Certificate', short: 'RC', icon: FileText, requiredHint: true },
  { key: 'DRIVING_LICENCE', label: 'Driving Licence', short: 'Licence', icon: CreditCard, requiredHint: true },
  { key: 'FITNESS', label: 'Vehicle Fitness Certificate', short: 'Fitness', icon: FileCheck, requiredHint: false },
  { key: 'INSURANCE', label: 'Vehicle Insurance Certificate', short: 'Insurance', icon: Shield, requiredHint: true },
  { key: 'NUMBER_PLATE', label: 'Number Plate (ANPR/OCR)', short: 'Number Plate', icon: ScanLine, requiredHint: true },
  { key: 'PERMIT', label: 'Vehicle Permit', short: 'Permit', icon: FileSpreadsheet, requiredHint: false },
];

const VERIFY_BADGE: Record<string, string> = {
  VERIFIED: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  EXPIRED: 'bg-red-100 text-red-800 border-red-300',
  MISMATCH: 'bg-red-100 text-red-800 border-red-300',
  MISSING: 'bg-amber-100 text-amber-800 border-amber-300',
  'NOT APPLICABLE': 'bg-slate-100 text-slate-700 border-slate-300',
  'MANUAL VERIFICATION REQUIRED': 'bg-blue-100 text-blue-800 border-blue-300',
};

const UPLOAD_BADGE: Record<UploadState, string> = {
  IDLE: 'bg-slate-100 text-slate-500',
  PENDING: 'bg-slate-200 text-slate-700',
  UPLOADING: 'bg-blue-100 text-blue-800',
  COMPLETED: 'bg-emerald-100 text-emerald-800',
  FAILED: 'bg-red-100 text-red-800',
};

export interface VerifiedSessionHandoff {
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
}

interface SlotStatus {
  uploadState: UploadState;
  uploadPct: number;
  ocrState: OcrState;
  originalBytes?: number;
  compressedBytes?: number;
  uploadMs?: number;
  ocrMs?: number;
  error?: string;
  fileHash?: string;
}

const DEFAULT_SLOT: SlotStatus = { uploadState: 'IDLE', uploadPct: 0, ocrState: 'IDLE' };

function guessDocTypeFromName(filename: string, used: Set<DocTypeKey>): DocTypeKey | null {
  const n = filename.toLowerCase();
  const tryKey = (k: DocTypeKey): DocTypeKey | null => (!used.has(k) ? k : null);
  if (n.includes('plate') || n.includes('anpr') || n.includes('no.') || n.includes('number')) {
    return tryKey('NUMBER_PLATE');
  }
  if (n.includes('insur') || n.includes('inssur') || n.includes('policy')) {
    return tryKey('INSURANCE');
  }
  if (n.includes('licen') || n.includes('liscen') || n.includes('lisenc') || n.includes('dl') || n.includes('driv')) {
    return tryKey('DRIVING_LICENCE');
  }
  if (n.includes('fit')) return tryKey('FITNESS');
  if (n.includes('perm')) return tryKey('PERMIT');
  if (n.includes('rc') || n.includes('regist')) return tryKey('RC');
  const open = DOC_SPECS.find((d) => !used.has(d.key));
  return open ? open.key : null;
}

export const UnifiedDocumentScannerPage: React.FC<{
  onProceedToRegistration: (handoff: VerifiedSessionHandoff) => void;
}> = ({ onProceedToRegistration }) => {
  const [activeDoc, setActiveDoc] = useState<DocTypeKey>('RC');
  const [slots, setSlots] = useState<Record<DocTypeKey, SlotStatus>>(() => {
    const init = {} as Record<DocTypeKey, SlotStatus>;
    DOC_SPECS.forEach((d) => (init[d.key] = { ...DEFAULT_SLOT }));
    return init;
  });
  const [scannedMap, setScannedMap] = useState<Record<DocTypeKey, Record<string, any>>>({} as any);
  const [editRegMap, setEditRegMap] = useState<Record<DocTypeKey, string>>({} as any);
  const [previewMap, setPreviewMap] = useState<Record<DocTypeKey, string>>({} as any);
  const [rotationMap, setRotationMap] = useState<Record<DocTypeKey, number>>({} as any);
  const [concurrency, setConcurrency] = useState<number>(6);
  const [naReason, setNaReason] = useState('');

  const [sessionResult, setSessionResult] = useState<{
    session_id: string;
    draft_id?: string;
    overall_status: string;
    doc_statuses: Record<string, string>;
    reg_numbers?: Record<string, string>;
    can_proceed_registration: boolean;
    verification: Record<string, any>;
    prefill: Record<string, string>;
    draft?: Record<string, any>;
    note: string;
  } | null>(null);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [showExtractedModal, setShowExtractedModal] = useState(false);

  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideApplied, setOverrideApplied] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [camOpen, setCamOpen] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const activeHashesRef = useRef<Map<string, DocTypeKey>>(new Map());
  const slotsRef = useRef<Record<DocTypeKey, SlotStatus>>(slots);
  const scannedMapRef = useRef<Record<DocTypeKey, Record<string, any>>>(scannedMap);
  const lastFilesRef = useRef<Partial<Record<DocTypeKey, File>>>({});
  const summaryRef = useRef<HTMLDivElement | null>(null);
  const [isPdfMap, setIsPdfMap] = useState<Partial<Record<DocTypeKey, boolean>>>({});
  const mountedRef = useRef(true);

  useEffect(() => {
    slotsRef.current = slots;
  }, [slots]);

  useEffect(() => {
    scannedMapRef.current = scannedMap;
  }, [scannedMap]);

  useEffect(() => {
    mountedRef.current = true;
    // Restore officer's latest pending draft on mount (survives navigation & page refresh)
    api
      .getPendingDraft()
      .then((res) => {
        if (!mountedRef.current || !res.draft) return;
        const dr = res.draft;
        setDraftId(dr.id);
        const restoredMap: Record<DocTypeKey, Record<string, any>> = {} as any;
        const restoredSlots: Record<DocTypeKey, SlotStatus> = {} as any;
        const restoredRegs: Record<DocTypeKey, string> = {} as any;
        const restoredPreviews: Record<DocTypeKey, string> = {} as any;
        const restoredPdf: Partial<Record<DocTypeKey, boolean>> = {};
        DOC_SPECS.forEach((ds) => (restoredSlots[ds.key] = { ...DEFAULT_SLOT }));

        for (const d of dr.documents || []) {
          const dt = d.doc_type as DocTypeKey;
          restoredMap[dt] = d;
          restoredSlots[dt] = {
            uploadState: 'COMPLETED',
            uploadPct: 100,
            ocrState:
              d.processing_status === 'FAILED'
                ? 'FAILED'
                : d.processing_status === 'PROCESSING'
                  ? 'PROCESSING'
                  : d.cache_hit
                    ? 'CACHED'
                    : 'COMPLETED',
            uploadMs: d.upload_ms || 0,
            ocrMs: d.ocr_ms || 0,
            fileHash: d.file_hash || undefined,
            error: d.error_message || undefined,
          };
          const reg = d.effective_fields?.registration_number || '';
          if (reg) restoredRegs[dt] = reg;
          if (d.storage_url) {
            restoredPreviews[dt] = d.storage_url;
            if ((d.mime_type || '').includes('pdf') || (d.file_name || '').toLowerCase().endsWith('.pdf')) {
              restoredPdf[dt] = true;
            }
          }
        }
        setScannedMap(restoredMap);
        setSlots(restoredSlots);
        setEditRegMap(restoredRegs);
        setPreviewMap(restoredPreviews);
        setIsPdfMap(restoredPdf);
        if (dr.verification_session_id) {
          setSessionResult({
            session_id: dr.verification_session_id,
            draft_id: dr.id,
            overall_status: dr.overall_status || 'PENDING',
            doc_statuses: dr.doc_statuses || {},
            reg_numbers: dr.reg_numbers || {},
            can_proceed_registration: Boolean(dr.can_proceed_registration),
            verification: { matched_checks: [], issues: [] },
            prefill: dr.extracted_fields || {},
            draft: dr,
            note: 'Restored pending draft from SQLite — OCR extraction & RC-reference consistency check only.',
          });
        }
      })
      .catch(() => {});

    return () => {
      mountedRef.current = false;
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const updateSlot = (key: DocTypeKey, patch: Partial<SlotStatus>) => {
    setSlots((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
  };

  // Single lightweight batched OCR status poll for all PROCESSING docs
  useEffect(() => {
    const processingIds = Object.values(scannedMap)
      .filter((d) => d?.processing_status === 'PROCESSING')
      .map((d) => d.id as string);

    if (processingIds.length === 0) {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }

    if (pollTimerRef.current) return;

    pollTimerRef.current = window.setInterval(async () => {
      const ids = Object.values(scannedMapRef.current)
        .filter((d) => d?.processing_status === 'PROCESSING')
        .map((d) => d.id as string);
      if (ids.length === 0) {
        if (pollTimerRef.current) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        return;
      }
      try {
        const docs = await pollBatchDocumentStatus(ids);
        if (!mountedRef.current) return;
        for (const doc of docs) {
          const dt = doc.doc_type as DocTypeKey;
          if (doc.processing_status === 'COMPLETED' || doc.processing_status === 'FAILED') {
            setScannedMap((p) => ({ ...p, [dt]: doc }));
            const reg = doc.effective_fields?.registration_number || '';
            if (reg) setEditRegMap((p) => ({ ...p, [dt]: reg }));
            updateSlot(dt, {
              ocrState: doc.processing_status === 'FAILED' ? 'FAILED' : doc.cache_hit ? 'CACHED' : 'COMPLETED',
              ocrMs: doc.ocr_ms,
              error: doc.error_message || undefined,
            });
          }
        }
      } catch {
        // Silent retry on next tick
      }
    }, 450);

    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [scannedMap]);

  // Process & upload one document asynchronously (compression + SHA-256 + XHR progress + retry)
  const processSingleUpload = async (docKey: DocTypeKey, rawFile: File) => {
    setSessionResult(null);
    setOverrideApplied(false);
    setError('');
    lastFilesRef.current[docKey] = rawFile;
    const isPdf = rawFile.type === 'application/pdf' || rawFile.name.toLowerCase().endsWith('.pdf');
    setIsPdfMap((p) => ({ ...p, [docKey]: isPdf }));
    setPreviewMap((p) => {
      const prevUrl = p[docKey];
      if (prevUrl) URL.revokeObjectURL(prevUrl);
      return { ...p, [docKey]: URL.createObjectURL(rawFile) };
    });
    updateSlot(docKey, {
      uploadState: 'PENDING',
      uploadPct: 0,
      ocrState: 'QUEUED',
      error: undefined,
    });

    try {
      const opt = await optimizeDocumentImage(rawFile, rotationMap[docKey] || 0);

      // Prevent duplicate in-slot re-upload of identical file hash
      const existingSlotHash = slotsRef.current[docKey]?.fileHash;
      if (existingSlotHash === opt.sha256 && scannedMapRef.current[docKey]?.processing_status === 'COMPLETED') {
        updateSlot(docKey, { uploadState: 'COMPLETED', uploadPct: 100, ocrState: 'CACHED' });
        setMsg(`${docKey.replace('_', ' ')} already uploaded — reused existing extraction.`);
        return;
      }

      activeHashesRef.current.set(opt.sha256, docKey);
      updateSlot(docKey, {
        uploadState: 'UPLOADING',
        originalBytes: opt.originalBytes,
        compressedBytes: opt.optimizedBytes,
        fileHash: opt.sha256,
      });

      const res = await uploadDocumentWithProgress(
        opt.file,
        docKey,
        opt.sha256,
        (pct) => updateSlot(docKey, { uploadPct: pct }),
        2 // automatic limited retry count
      );

      const doc = res.document;
      setScannedMap((p) => ({ ...p, [docKey]: doc }));
      const reg = doc.effective_fields?.registration_number || '';
      if (reg) setEditRegMap((p) => ({ ...p, [docKey]: reg }));

      const isDone = doc.processing_status === 'COMPLETED';
      updateSlot(docKey, {
        uploadState: 'COMPLETED',
        uploadPct: 100,
        uploadMs: res.clientUploadMs,
        ocrMs: doc.ocr_ms || 0,
        ocrState: isDone ? (doc.cache_hit ? 'CACHED' : 'COMPLETED') : 'PROCESSING',
      });
    } catch (err) {
      updateSlot(docKey, {
        uploadState: 'FAILED',
        ocrState: 'FAILED',
        error: err instanceof Error ? err.message : 'Upload failed.',
      });
    }
  };

  // Upload multiple documents simultaneously with configurable concurrency limit!
  const handleBatchUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setMsg('');
    const used = new Set<DocTypeKey>();
    const assignments: { key: DocTypeKey; file: File }[] = [];

    for (const f of Array.from(fileList).slice(0, 6)) {
      const target = guessDocTypeFromName(f.name, used);
      if (target) {
        used.add(target);
        assignments.push({ key: target, file: f });
      }
    }
    if (assignments.length === 0) return;

    // Mark all PENDING immediately so UI shows instant queue feedback
    assignments.forEach((a) => updateSlot(a.key, { uploadState: 'PENDING', uploadPct: 0, ocrState: 'QUEUED' }));
    setMsg(`Uploading ${assignments.length} document(s) concurrently (limit: ${concurrency})...`);

    await runWithConcurrency(assignments, concurrency, async (item) => {
      await processSingleUpload(item.key, item.file);
    });
  };

  const startCam = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = s;
      setCamOpen(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      setError('Camera unavailable — please upload a photo or PDF.');
    }
  };

  const stopCam = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCamOpen(false);
  };

  const snapPhoto = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const c = document.createElement('canvas');
    c.width = vid.videoWidth || 1280;
    c.height = vid.videoHeight || 720;
    c.getContext('2d')?.drawImage(vid, 0, 0, c.width, c.height);
    c.toBlob((blob) => {
      stopCam();
      if (blob) processSingleUpload(activeDoc, new File([blob], `${activeDoc.toLowerCase()}.jpg`, { type: 'image/jpeg' }));
    }, 'image/jpeg', 0.9);
  };

  const saveRegCorrection = async () => {
    const rec = scannedMap[activeDoc];
    if (!rec) return;
    const rawVal =
      editRegMap[activeDoc] !== undefined
        ? editRegMap[activeDoc]
        : rec.effective_fields?.registration_number || '';
    const val = rawVal.trim().toUpperCase();
    if (!val) {
      setError('Enter a valid registration number (e.g. KA-14-AB-4829) before clicking Save Fix.');
      return;
    }
    try {
      setError('');
      const res = await api.correctDocument(
        rec.id,
        { ...(rec.effective_fields || {}), registration_number: val },
        'Officer corrected registration number in fast scanner'
      );
      setScannedMap((p) => ({ ...p, [activeDoc]: res.document }));
      setEditRegMap((p) => ({ ...p, [activeDoc]: val }));
      setSessionResult(null);
      setMsg(`Saved officer-verified registration number (${val}) for ${activeDoc.replace('_', ' ')}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save correction');
    }
  };

  const resetAllSlots = () => {
    const fresh = {} as Record<DocTypeKey, SlotStatus>;
    DOC_SPECS.forEach((d) => (fresh[d.key] = { ...DEFAULT_SLOT }));
    Object.values(previewMap).forEach((u) => u && URL.revokeObjectURL(u));
    setSlots(fresh);
    setScannedMap({} as any);
    setEditRegMap({} as any);
    setPreviewMap({} as any);
    setIsPdfMap({});
    setRotationMap({} as any);
    setSessionResult(null);
    setOverrideApplied(false);
    setOverrideOpen(false);
    setMsg('');
    setError('');
    lastFilesRef.current = {};
    activeHashesRef.current.clear();
  };

  const reassignActiveDocTo = (targetKey: DocTypeKey) => {
    if (targetKey === activeDoc) return;
    const srcFile = lastFilesRef.current[activeDoc];
    if (!srcFile) return;
    processSingleUpload(targetKey, srcFile);
    setActiveDoc(targetKey);
  };

  const markNA = async (status: 'NOT_APPLICABLE' | 'UNAVAILABLE') => {
    if (!naReason.trim()) {
      setError('Enter a reason before marking N/A or Unavailable.');
      return;
    }
    try {
      const res = await api.markDocumentStatus({ doc_type: activeDoc, status, reason: naReason.trim() });
      setScannedMap((p) => ({ ...p, [activeDoc]: res.document }));
      updateSlot(activeDoc, { uploadState: 'COMPLETED', uploadPct: 100, ocrState: 'COMPLETED' });
      setNaReason('');
      setSessionResult(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed');
    }
  };

  const runUnifiedVerification = async (): Promise<typeof sessionResult> => {
    const readyDocs = Object.values(scannedMap).filter(
      (d) => d && d.id && d.processing_status !== 'PROCESSING'
    );
    if (readyDocs.length === 0) {
      setError('No completed documents ready to verify yet. Wait for OCR to finish or mark documents N/A.');
      return null;
    }
    setVerifying(true);
    setError('');
    setMsg('');
    try {
      const ids = readyDocs.map((d) => d.id as string);
      const res = await api.createVerifySession({ document_ids: ids });
      setSessionResult(res);
      if (res.draft_id) setDraftId(res.draft_id);
      setOverrideApplied(false);
      setMsg(`Saved pending draft ${res.draft_id} & verification session ${res.session_id} (${res.overall_status}).`);
      window.setTimeout(() => {
        summaryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
      return res;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Compare & Verify failed.');
      return null;
    } finally {
      setVerifying(false);
    }
  };

  const handleSaveAndContinue = async () => {
    let target = sessionResult;
    if (!target || !target.draft_id) {
      target = await runUnifiedVerification();
    }
    if (!target) return;
    const pre = target.prefill || {};
    onProceedToRegistration({
      draftId: target.draft_id || draftId || undefined,
      sessionId: target.session_id,
      registrationNumber: pre.registration_number || '',
      category: pre.category || '',
      make: pre.make || '',
      model: pre.model || '',
      colorDesc: pre.color_desc || '',
      description: pre.description || '',
      ownerName: pre.owner_name || '',
      driverName: pre.driver_name || '',
      driverLicense: pre.driver_license || '',
      driverContact: pre.driver_contact || '',
      overrideReason: overrideApplied ? overrideReason : target.draft?.override_reason || undefined,
      docStatuses: target.doc_statuses,
      regNumbers: target.reg_numbers,
      documents: target.draft?.documents || Object.values(scannedMap),
    });
  };

  const handleReprocessFailed = async (docKey: DocTypeKey) => {
    const rec = scannedMap[docKey];
    if (!rec?.id) {
      const f = lastFilesRef.current[docKey];
      if (f) processSingleUpload(docKey, f);
      return;
    }
    try {
      setError('');
      updateSlot(docKey, { ocrState: 'PROCESSING', error: undefined });
      const res = await api.reprocessDocument(rec.id);
      setScannedMap((p) => ({ ...p, [docKey]: res.document }));
      setMsg(`Reprocessing ${docKey.replace('_', ' ')} (${rec.id}) in background...`);
    } catch (err) {
      updateSlot(docKey, {
        ocrState: 'FAILED',
        error: err instanceof Error ? err.message : 'Reprocess failed',
      });
    }
  };

  const handleOverride = async () => {
    if (!sessionResult || overrideReason.trim().length < 5) {
      setError('Provide a documented reason (min 5 characters).');
      return;
    }
    try {
      await api.overrideVerifySession(sessionResult.session_id, overrideReason.trim());
      setOverrideApplied(true);
      setSessionResult({ ...sessionResult, can_proceed_registration: true });
      setOverrideOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Override failed');
    }
  };

  const spec = DOC_SPECS.find((d) => d.key === activeDoc)!;
  const activeSlot = slots[activeDoc];
  const activeRecord = scannedMap[activeDoc];
  const processingCount = Object.values(slots).filter(
    (s) => s.uploadState === 'UPLOADING' || s.ocrState === 'PROCESSING'
  ).length;
  const readyDocsCount = Object.values(scannedMap).filter(
    (d) => d && d.id && d.processing_status !== 'PROCESSING'
  ).length;
  const completedCount = Object.values(slots).filter((s) => s.ocrState === 'COMPLETED' || s.ocrState === 'CACHED').length;

  // Auto-save pending registration draft whenever completed docs settle (so direct sidebar nav works!)
  const lastSavedKeyRef = useRef<string>('');
  useEffect(() => {
    const readyDocs = Object.values(scannedMap).filter(
      (d) => d && d.id && d.processing_status !== 'PROCESSING'
    );
    if (readyDocs.length === 0 || processingCount > 0) return;
    const key = readyDocs
      .map((d) => `${d.id}:${d.effective_fields?.registration_number || ''}:${d.is_officer_corrected ? 1 : 0}`)
      .sort()
      .join('|');
    if (key === lastSavedKeyRef.current) return;
    const t = window.setTimeout(() => {
      lastSavedKeyRef.current = key;
      api
        .saveRegistrationDraft({ document_ids: readyDocs.map((d) => d.id as string) })
        .then((res) => {
          if (mountedRef.current && res.draft?.id) {
            setDraftId(res.draft.id);
          }
        })
        .catch(() => {});
    }, 500);
    return () => window.clearTimeout(t);
  }, [scannedMap, processingCount]);

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      {/* Header with Simultaneous Batch Upload Control */}
      <div className="rounded-2xl bg-gradient-to-r from-navy-900 via-blue-900 to-navy-850 text-white p-4 shadow flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-sky-300 flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-amber-300" />
            High-Speed Unified Document Verification (Parallel Upload + Cached Reg-Only OCR)
          </div>
          <h2 className="text-lg font-extrabold mt-0.5">
            All 6 Vehicle Documents — {completedCount}/6 Verified Ready
          </h2>
          <p className="text-[11px] text-blue-100/80">
            Client-side WebP compression • SHA-256 deduplication cache • Non-blocking background OCR (navigate freely while processing)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 bg-white/10 rounded-xl px-2.5 py-1.5">
            <Layers className="w-3.5 h-3.5 text-sky-300" />
            <span className="text-[10px] font-bold">Parallel:</span>
            <select
              value={concurrency}
              onChange={(e) => setConcurrency(Number(e.target.value))}
              className="bg-navy-950 text-white rounded px-1.5 py-0.5 text-[11px] font-bold"
            >
              <option value={2}>2</option>
              <option value={3}>3</option>
              <option value={6}>6</option>
            </select>
          </div>

          <label className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-extrabold flex items-center gap-2 cursor-pointer shadow">
            <Upload className="w-4 h-4" /> Upload All 6 Together
            <input
              type="file"
              multiple
              accept="image/*,.pdf"
              className="hidden"
              onChange={(e) => {
                handleBatchUpload(e.target.files);
                e.target.value = '';
              }}
            />
          </label>

          <button
            type="button"
            onClick={runUnifiedVerification}
            disabled={verifying || readyDocsCount === 0}
            title={
              readyDocsCount === 0
                ? 'Upload at least 1 document and wait for OCR to complete'
                : processingCount > 0
                  ? `Verify ${readyDocsCount} ready document(s) now (${processingCount} still processing)`
                  : 'Compare & Verify all uploaded documents'
            }
            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold flex items-center gap-2 shadow disabled:opacity-50"
          >
            <ShieldAlert className="w-4 h-4" />
            {verifying
              ? 'Verifying...'
              : processingCount > 0 && readyDocsCount > 0
                ? `Compare & Verify (${readyDocsCount} ready)`
                : 'Compare & Verify'}
          </button>

          {readyDocsCount > 0 && (
            <>
              <button
                type="button"
                onClick={() => setShowExtractedModal(true)}
                className="px-3 py-2.5 rounded-xl bg-sky-700 hover:bg-sky-600 text-white font-bold text-[11px]"
              >
                View Extracted Information
              </button>
              <button
                type="button"
                onClick={handleSaveAndContinue}
                disabled={verifying || processingCount > 0}
                className="px-3.5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-navy-950 font-extrabold text-[11px] flex items-center gap-1.5 shadow disabled:opacity-50"
              >
                Save Verification &amp; Continue to Registration <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (draftId) {
                    try {
                      await api.clearDraft(draftId);
                    } catch {}
                  }
                  resetAllSlots();
                  setDraftId(null);
                }}
                className="px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-[11px]"
              >
                Clear All
              </button>
            </>
          )}
        </div>
      </div>

      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-2 text-xs font-semibold text-emerald-900">{msg}</div>}
      {error && <div className="rounded-xl bg-red-50 border border-red-300 px-4 py-2 text-xs font-semibold text-red-800">{error}</div>}

      {/* 6 Document Cards with Separate Upload Progress & OCR Status */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5">
        {DOC_SPECS.map((ds) => {
          const Icon = ds.icon;
          const st = slots[ds.key];
          const rec = scannedMap[ds.key];
          const vStat = sessionResult?.doc_statuses?.[ds.key];
          const isActive = activeDoc === ds.key;
          const reg = editRegMap[ds.key] || rec?.effective_fields?.registration_number || '';

          return (
            <button
              key={ds.key}
              type="button"
              onClick={() => {
                setActiveDoc(ds.key);
                stopCam();
              }}
              className={`rounded-xl border p-3 text-left transition flex flex-col gap-1.5 ${
                isActive
                  ? 'bg-navy-900 text-white border-sky-400 shadow-md'
                  : 'bg-white text-slate-800 border-slate-200 hover:border-blue-400'
              }`}
            >
              <div className="flex items-center justify-between">
                <Icon className={`w-4 h-4 ${isActive ? 'text-sky-300' : 'text-blue-700'}`} />
                <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${UPLOAD_BADGE[st.uploadState]}`}>
                  {st.uploadState}
                </span>
              </div>

              <div className="text-xs font-extrabold truncate">{ds.short}</div>

              {/* Individual Upload Progress Bar */}
              <div className="w-full h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
                <div
                  className={`h-full transition-all duration-150 ${
                    st.uploadState === 'FAILED' ? 'bg-red-500' : st.uploadState === 'COMPLETED' ? 'bg-emerald-500' : 'bg-blue-500'
                  }`}
                  style={{ width: `${st.uploadPct}%` }}
                />
              </div>

              {/* Separate OCR Status */}
              <div className="flex items-center justify-between text-[9.5px] font-mono">
                <span className={st.ocrState === 'CACHED' ? 'text-amber-500 font-bold' : st.ocrState === 'PROCESSING' ? 'text-sky-400 animate-pulse font-bold' : ''}>
                  OCR: {st.ocrState}
                </span>
                {st.ocrMs !== undefined && st.ocrMs > 0 && (
                  <span className="opacity-75">{Math.round(st.ocrMs)}ms</span>
                )}
              </div>

              {reg && (
                <div className={`font-mono text-[10px] font-extrabold truncate ${isActive ? 'text-emerald-300' : 'text-teal-800'}`}>
                  {reg}
                </div>
              )}

              {st.compressedBytes !== undefined && st.originalBytes !== undefined && (
                <div className="text-[9px] opacity-70 truncate">
                  {formatBytes(st.originalBytes)} → {formatBytes(st.compressedBytes)}
                </div>
              )}

              {vStat && (
                <span className={`mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-extrabold border text-center ${VERIFY_BADGE[vStat] || ''}`}>
                  {vStat === 'MANUAL VERIFICATION REQUIRED' ? 'MANUAL REVIEW' : vStat}
                </span>
              )}

              {st.error && <div className="text-[9px] text-red-400 truncate">{st.error}</div>}
              {(st.uploadState === 'FAILED' || st.ocrState === 'FAILED') && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (st.uploadState === 'FAILED' && lastFilesRef.current[ds.key]) {
                      processSingleUpload(ds.key, lastFilesRef.current[ds.key]!);
                    } else {
                      handleReprocessFailed(ds.key);
                    }
                  }}
                  className="mt-0.5 w-full rounded bg-red-600 hover:bg-red-700 text-white py-0.5 text-[9px] font-bold"
                >
                  Reprocess Failed Document
                </button>
              )}
            </button>
          );
        })}
      </div>

      {/* Final Verification Summary & Gated Registration Button */}
      {sessionResult && (
        <div
          ref={summaryRef}
          className={`rounded-2xl border p-4 space-y-3 text-xs ${
            sessionResult.can_proceed_registration ? 'bg-emerald-50 border-emerald-300' : 'bg-red-50 border-red-300'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-extrabold text-navy-900 flex items-center gap-2">
                {sessionResult.can_proceed_registration ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-red-600" />
                )}
                Session {sessionResult.session_id} — {sessionResult.overall_status}
                {overrideApplied && <span className="px-2 py-0.5 rounded bg-blue-700 text-white text-[10px]">OVERRIDE APPROVED</span>}
              </div>
              <p className="text-[11px] text-slate-600 mt-0.5">{sessionResult.note}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {!sessionResult.can_proceed_registration && (
                <button onClick={() => setOverrideOpen((o) => !o)} className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold">
                  Manual Verification / Override
                </button>
              )}
              <button
                onClick={handleSaveAndContinue}
                className="px-4 py-2 rounded-xl bg-navy-900 hover:bg-blue-700 text-white font-extrabold flex items-center gap-1.5"
              >
                Save Verification &amp; Continue to Registration <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {DOC_SPECS.map((ds) => {
              const st = sessionResult.doc_statuses[ds.key] || 'MISSING';
              const regVal =
                scannedMap[ds.key]?.effective_fields?.registration_number ||
                editRegMap[ds.key] ||
                '';
              return (
                <div key={ds.key} className={`rounded-lg border px-2.5 py-1.5 text-[10px] font-bold ${VERIFY_BADGE[st] || 'bg-white'}`}>
                  <div className="truncate">{ds.short}</div>
                  <div className="mt-0.5">{st}</div>
                  {ds.key !== 'DRIVING_LICENCE' && (
                    <div className="mt-0.5 font-mono text-[9.5px] opacity-85 truncate">
                      {regVal || 'No reg found'}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {Array.isArray(sessionResult.verification?.matched_checks) &&
            sessionResult.verification.matched_checks.length > 0 && (
              <div className="rounded-lg bg-emerald-100/70 border border-emerald-300 px-3 py-2 text-[11px] text-emerald-900 space-y-0.5">
                {sessionResult.verification.matched_checks.map((mc: string, idx: number) => (
                  <div key={idx}>• {mc}</div>
                ))}
              </div>
            )}

          {Array.isArray(sessionResult.verification?.issues) &&
            sessionResult.verification.issues.length > 0 && (
              <div className="rounded-lg bg-white/80 border border-red-200 px-3 py-2 text-[11px] space-y-1">
                <div className="font-extrabold text-red-800 uppercase text-[10px]">
                  Detected Issues ({sessionResult.verification.issues.length})
                </div>
                {sessionResult.verification.issues.map((iss: any, idx: number) => (
                  <div key={idx} className={iss.severity === 'RED' ? 'text-red-800 font-semibold' : 'text-amber-800'}>
                    [{iss.severity}] {iss.message}
                  </div>
                ))}
              </div>
            )}

          {overrideOpen && (
            <div className="pt-2 border-t border-red-200 flex flex-wrap gap-2 items-center">
              <input
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="Authorized reason for manual override (audit-logged)..."
                className="flex-1 min-w-[260px] rounded-lg border border-amber-400 bg-white px-3 py-2"
              />
              <button onClick={handleOverride} className="px-4 py-2 rounded-lg bg-amber-600 text-white font-bold">
                Confirm Authorized Override
              </button>
            </div>
          )}
        </div>
      )}

      {/* Active Slot Detail & Manual Correction */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 text-xs">
        <div className="xl:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-extrabold text-navy-900 text-sm">{spec.label}</h3>
            <div className="flex gap-2">
              <label className="px-3 py-1.5 rounded-lg bg-navy-900 hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> Select File
                <input
                  type="file"
                  accept="image/*,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) processSingleUpload(activeDoc, f);
                    e.target.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                onClick={camOpen ? stopCam : startCam}
                className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 ${camOpen ? 'bg-red-600 text-white' : 'bg-teal-700 text-white'}`}
              >
                {camOpen ? <X className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
                {camOpen ? 'Stop' : 'Camera'}
              </button>
              <button
                type="button"
                onClick={() => setRotationMap((p) => ({ ...p, [activeDoc]: ((p[activeDoc] || 0) + 90) % 360 }))}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 font-bold flex items-center gap-1"
              >
                <RotateCw className="w-3.5 h-3.5" /> {rotationMap[activeDoc] || 0}°
              </button>
            </div>
          </div>

          {camOpen ? (
            <div className="space-y-2">
              <video ref={videoRef} className="w-full max-h-60 rounded-xl bg-black" muted playsInline />
              <button onClick={snapPhoto} className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white font-bold">
                Capture &amp; Fast Upload
              </button>
            </div>
          ) : (
            <div className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 min-h-[210px] flex items-center justify-center p-3 overflow-hidden">
              {previewMap[activeDoc] ? (
                isPdfMap[activeDoc] ? (
                  <div className="text-center space-y-2 text-navy-900">
                    <FileText className="w-10 h-10 mx-auto text-blue-700" />
                    <div className="font-bold text-xs">{lastFilesRef.current[activeDoc]?.name || 'PDF Document'}</div>
                    <a
                      href={previewMap[activeDoc]}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block px-3 py-1 rounded bg-navy-900 text-white text-[10px] font-bold"
                    >
                      Open PDF Preview
                    </a>
                  </div>
                ) : (
                  <img
                    src={previewMap[activeDoc]}
                    alt={spec.label}
                    style={{ transform: `rotate(${rotationMap[activeDoc] || 0}deg)` }}
                    className="max-h-60 object-contain transition-transform"
                  />
                )
              ) : (
                <div className="text-slate-400 text-center">
                  Select a photo/PDF for <strong>{spec.label}</strong> or use <strong>Upload All 6 Together</strong> above.
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 items-center">
            {lastFilesRef.current[activeDoc] && (
              <select
                value={activeDoc}
                onChange={(e) => reassignActiveDocTo(e.target.value as DocTypeKey)}
                title="Move this uploaded file to a different document slot"
                className="rounded-lg border border-blue-300 bg-blue-50 text-blue-900 font-bold px-2 py-1.5 text-[11px]"
              >
                {DOC_SPECS.map((d) => (
                  <option key={d.key} value={d.key}>
                    Slot: {d.short}
                  </option>
                ))}
              </select>
            )}
            <input value={naReason} onChange={(e) => setNaReason(e.target.value)} placeholder="If N/A or unavailable, enter reason..." className="flex-1 min-w-[160px] rounded-lg border border-slate-300 px-2.5 py-1.5" />
            <button onClick={() => markNA('NOT_APPLICABLE')} className="px-2.5 py-1.5 rounded-lg bg-slate-200 font-bold">N/A</button>
            <button onClick={() => markNA('UNAVAILABLE')} className="px-2.5 py-1.5 rounded-lg bg-amber-100 text-amber-900 font-bold">Unavailable</button>
          </div>
        </div>

        <div className="xl:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h3 className="font-extrabold text-navy-900 uppercase">Registration Number Extraction — {spec.short}</h3>
            {activeSlot.ocrState === 'CACHED' && (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">CACHE HIT (0ms OCR)</span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
              <div className="text-[9px] text-slate-500 uppercase font-bold">Upload Time</div>
              <div className="font-mono font-extrabold text-blue-700">
                {activeSlot.uploadMs !== undefined ? `${activeSlot.uploadMs} ms` : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
              <div className="text-[9px] text-slate-500 uppercase font-bold">OCR Time</div>
              <div className="font-mono font-extrabold text-teal-700">
                {activeSlot.ocrMs !== undefined ? `${Math.round(activeSlot.ocrMs)} ms` : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
              <div className="text-[9px] text-slate-500 uppercase font-bold">Confidence</div>
              <div className="font-mono font-extrabold text-navy-900">
                {activeRecord ? `${activeRecord.confidence}%` : '—'}
              </div>
            </div>
          </div>

          <div>
            <label className="font-semibold text-slate-600 block mb-1">
              Extracted / Officer-Verified Registration Number
            </label>
            <div className="flex gap-2">
              <input
                value={editRegMap[activeDoc] ?? activeRecord?.effective_fields?.registration_number ?? ''}
                onChange={(e) => setEditRegMap((p) => ({ ...p, [activeDoc]: e.target.value.toUpperCase() }))}
                placeholder="KA-14-AB-1234"
                className="flex-1 rounded-xl border-2 border-navy-800 px-3 py-2 font-mono text-base font-extrabold tracking-widest uppercase"
              />
              <button
                type="button"
                disabled={!activeRecord}
                onClick={saveRegCorrection}
                className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold disabled:opacity-50"
              >
                Save Fix
              </button>
            </div>
            <p className="text-[10px] text-slate-500 mt-1.5">
              Extracts registration numbers from all vehicle docs for RC-reference cross-matching, plus mapped RC/DL fields for automatic transfer to <strong>Register New Vehicle</strong>.
            </p>
          </div>
        </div>
      </div>

      {/* View Extracted Information Modal */}
      {showExtractedModal && (
        <div className="fixed inset-0 z-[2100] bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h3 className="text-sm font-extrabold text-navy-900">
                Extracted Information (Auto-Mapped for Register New Vehicle)
              </h3>
              <button
                type="button"
                onClick={() => setShowExtractedModal(false)}
                className="p-1 rounded hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {[
                ['RC Registration Number', scannedMap.RC?.effective_fields?.registration_number],
                ['RC Category', scannedMap.RC?.effective_fields?.category],
                ['RC Manufacturer (Make)', scannedMap.RC?.effective_fields?.make],
                ['RC Model', scannedMap.RC?.effective_fields?.model],
                ['RC Colour', scannedMap.RC?.effective_fields?.color_desc],
                ['RC Owner Name', scannedMap.RC?.effective_fields?.owner_name],
                ['RC Description', scannedMap.RC?.effective_fields?.description],
                ['Number Plate Reg No.', scannedMap.NUMBER_PLATE?.effective_fields?.registration_number],
                ['Fitness Reg No.', scannedMap.FITNESS?.effective_fields?.registration_number],
                ['Insurance Reg No.', scannedMap.INSURANCE?.effective_fields?.registration_number],
                ['Permit Reg No.', scannedMap.PERMIT?.effective_fields?.registration_number],
                ['DL Holder Name (Driver)', scannedMap.DRIVING_LICENCE?.effective_fields?.holder_name],
                ['Driving Licence No.', scannedMap.DRIVING_LICENCE?.effective_fields?.licence_number],
                ['Driver DOB', scannedMap.DRIVING_LICENCE?.effective_fields?.date_of_birth],
                ['Driver Address', scannedMap.DRIVING_LICENCE?.effective_fields?.address],
                ['Licence Validity', scannedMap.DRIVING_LICENCE?.effective_fields?.validity],
                ['Driver Contact', scannedMap.DRIVING_LICENCE?.effective_fields?.contact_number],
                ['Insurance Policy / Expiry', scannedMap.INSURANCE?.effective_fields?.expiry_date],
                ['Fitness Valid Upto', scannedMap.FITNESS?.effective_fields?.validity_date],
                ['Permit Type / Valid Upto', [scannedMap.PERMIT?.effective_fields?.permit_type, scannedMap.PERMIT?.effective_fields?.validity].filter(Boolean).join(' • ')],
              ].map(([label, val]) => (
                <div key={String(label)} className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">{label}</div>
                  <div className="font-mono font-bold text-navy-900 mt-0.5 truncate">{val || 'NOT AVAILABLE'}</div>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              OCR extraction only — NOT official government database verification. Driving Licence number is never treated as a vehicle registration number. Trip Purpose, Origin, Destination, and Duration are always entered manually.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowExtractedModal(false)}
                className="px-3 py-2 rounded-lg border border-slate-300 font-bold"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowExtractedModal(false);
                  handleSaveAndContinue();
                }}
                className="px-4 py-2 rounded-lg bg-teal-700 text-white font-extrabold"
              >
                Save &amp; Continue to Registration
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
