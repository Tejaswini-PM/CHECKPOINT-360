import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Mic, Save, Square, Trash2, Upload } from 'lucide-react';
import { api, formatDateTimeIST } from '../api/client';
import { useTracking } from '../context/TrackingContext';

interface AudioRecordingPageProps {
  reviewOnly?: boolean;
}

export const AudioRecordingPage: React.FC<AudioRecordingPageProps> = ({ reviewOnly = false }) => {
  const { vehicles, checkPosts } = useTracking();
  const [recordings, setRecordings] = useState<Record<string, any>[]>([]);
  const [vehicleId, setVehicleId] = useState('');
  const [inspectionId, setInspectionId] = useState('');
  const [checkPostId, setCheckPostId] = useState('CP-01');
  const [lang, setLang] = useState<'en-IN' | 'kn-IN'>('en-IN');

  const [isRec, setIsRec] = useState(false);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [durationSec, setDurationSec] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'draft' } | { kind: 'saved'; id: string; fileName: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const mrRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const speechRef = useRef<any>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  audioUrlRef.current = audioUrl;

  const loadList = () => {
    api.listAudioRecordings().then((r) => setRecordings(r.recordings)).catch(() => {});
  };

  useEffect(() => {
    loadList();
    return () => {
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      speechRef.current?.stop?.();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    };
  }, []);

  const clearDraftRecording = () => {
    if (recTimerRef.current) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    try {
      speechRef.current?.stop?.();
    } catch {}
    speechRef.current = null;
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
    }
    chunksRef.current = [];
    mrRef.current = null;
    setIsRec(false);
    setAudioBlob(null);
    setAudioUrl(null);
    setLiveTranscript('');
    setDurationSec(0);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setError('');
    if (deleteTarget.kind === 'draft') {
      clearDraftRecording();
      setDeleteTarget(null);
      setMsg('Audio recording deleted and transcript cleared. You can record a fresh statement.');
      return;
    }
    setDeleting(true);
    try {
      await api.deleteAudioRecording(deleteTarget.id);
      if (editingId === deleteTarget.id) {
        setEditingId(null);
        setEditText('');
      }
      setDeleteTarget(null);
      setMsg(`Audio recording ${deleteTarget.id} (${deleteTarget.fileName}) deleted permanently.`);
      loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete audio recording.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const startRecording = async () => {
    setError('');
    setMsg('');
    setLiveTranscript('');
    setDurationSec(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const b = new Blob(chunksRef.current, { type: 'audio/webm' });
        if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
        setAudioBlob(b);
        setAudioUrl(URL.createObjectURL(b));
      };
      mrRef.current = mr;
      mr.start();
      setIsRec(true);

      const t0 = Date.now();
      recTimerRef.current = window.setInterval(() => {
        setDurationSec(Math.round((Date.now() - t0) / 1000));
      }, 500);

      // Start Web Speech API live STT (supports English en-IN and Kannada kn-IN in Chromium!)
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition) {
        const sr = new SpeechRecognition();
        sr.lang = lang;
        sr.continuous = true;
        sr.interimResults = true;
        sr.onresult = (evt: any) => {
          let txt = '';
          for (let i = 0; i < evt.results.length; i++) {
            txt += evt.results[i][0].transcript + ' ';
          }
          setLiveTranscript(txt.trim());
        };
        sr.onerror = () => {};
        speechRef.current = sr;
        try {
          sr.start();
        } catch {}
      }
    } catch {
      setError('Microphone permission denied or unavailable. You can upload an existing audio file instead.');
    }
  };

  const stopRecording = () => {
    mrRef.current?.stop();
    speechRef.current?.stop?.();
    if (recTimerRef.current) window.clearInterval(recTimerRef.current);
    setIsRec(false);
  };

  const handleSaveRecording = async () => {
    if (!audioBlob) return;
    setError('');
    try {
      const fd = new FormData();
      const f = audioBlob instanceof File ? audioBlob : new File([audioBlob], `statement_${Date.now()}.webm`, { type: audioBlob.type || 'audio/webm' });
      fd.append('file', f);
      fd.append('language', lang);
      fd.append('duration_sec', String(durationSec));
      fd.append('original_transcript', liveTranscript.trim());
      if (vehicleId) fd.append('vehicle_id', vehicleId);
      if (inspectionId) fd.append('inspection_id', inspectionId.toUpperCase());
      if (checkPostId) fd.append('check_post_id', checkPostId);

      const res = await api.uploadAudio(fd);
      setMsg(`Saved ${res.recording.id} with original audio & transcript preserved.`);
      setAudioBlob(null);
      setAudioUrl(null);
      setLiveTranscript('');
      setDurationSec(0);
      loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save audio');
    }
  };

  const handleSaveEdit = async (id: string) => {
    try {
      await api.editAudioTranscript(id, editText);
      setEditingId(null);
      setMsg(`Corrected transcript saved on ${id} (original machine transcript preserved).`);
      loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save transcript edit');
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-5 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex items-center gap-2.5">
        <Mic className="w-5 h-5 text-rose-600" />
        <div>
          <h2 className="text-base font-extrabold text-navy-900">
            {reviewOnly ? 'Audio Transcript Review (Senior Officer)' : 'Audio Recording & Speech-to-Text (English / Kannada)'}
          </h2>
          <p className="text-xs text-slate-500">
            Preserves both the <strong>original audio recording</strong>, the <strong>machine-generated transcript</strong>, and any <strong>officer-corrected transcript</strong> with full audit trail.
          </p>
        </div>
      </div>

      {msg && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-2.5 text-xs font-semibold text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" /> {msg}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-red-50 border border-red-300 px-4 py-2.5 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}

      {!reviewOnly && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
              <option value="">Link Vehicle (Optional)</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>{v.id} • {v.registration_number}</option>
              ))}
            </select>
            <input value={inspectionId} onChange={(e) => setInspectionId(e.target.value.toUpperCase())} placeholder="Inspection ID (optional)" className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
            <select value={checkPostId} onChange={(e) => setCheckPostId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
              {checkPosts.map((cp) => (
                <option key={cp.id} value={cp.id}>{cp.id}</option>
              ))}
            </select>
            <select value={lang} onChange={(e) => setLang(e.target.value as 'en-IN' | 'kn-IN')} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-bold">
              <option value="en-IN">English (en-IN)</option>
              <option value="kn-IN">Kannada (kn-IN)</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={isRec ? stopRecording : startRecording}
              className={`px-4 py-2.5 rounded-xl font-bold flex items-center gap-2 ${
                isRec ? 'bg-red-600 text-white animate-pulse' : 'bg-rose-600 hover:bg-rose-700 text-white'
              }`}
            >
              {isRec ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              {isRec ? `Stop Recording (${durationSec}s)` : 'Record Audio Statement'}
            </button>
            <label className="px-4 py-2.5 rounded-xl bg-navy-900 hover:bg-blue-700 text-white font-bold flex items-center gap-2 cursor-pointer">
              <Upload className="w-4 h-4" /> Upload Audio File
              <input
                ref={fileInputRef}
                type="file"
                accept=".webm,.mp3,.wav,.m4a,.ogg"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
                    setLiveTranscript('');
                    setDurationSec(0);
                    setAudioBlob(f);
                    setAudioUrl(URL.createObjectURL(f));
                    setMsg('');
                  }
                }}
              />
            </label>
          </div>

          {audioUrl && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex flex-col sm:flex-row sm:items-center gap-3">
              <audio src={audioUrl} controls className="w-full flex-1" />
              <button
                type="button"
                onClick={() => setDeleteTarget({ kind: 'draft' })}
                className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold flex items-center justify-center gap-1.5 flex-shrink-0 shadow-sm transition"
              >
                <Trash2 className="w-4 h-4" />
                Delete Recording
              </button>
            </div>
          )}

          <div>
            <label className="font-bold text-slate-600 block mb-1">
              Converted Transcript (Editable before saving)
            </label>
            <textarea
              rows={3}
              value={liveTranscript}
              onChange={(e) => setLiveTranscript(e.target.value)}
              placeholder="Speech-to-text transcript appears here automatically during recording, or type/correct manually..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2"
            />
          </div>

          <button
            type="button"
            disabled={!audioBlob}
            onClick={handleSaveRecording}
            className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold flex items-center gap-2 disabled:opacity-50"
          >
            <Save className="w-4 h-4" /> Save Recording &amp; Transcript
          </button>
        </div>
      )}

      {/* Saved Recordings & Dual Transcripts */}
      <div className="space-y-3">
        {recordings.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-400">
            No audio recordings saved yet.
          </div>
        ) : (
          recordings.map((r) => (
            <div key={r.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-extrabold text-navy-900">
                  <span className="font-mono text-rose-700">{r.id}</span> • {r.file_name} ({r.language})
                </div>
                <div className="text-[10px] font-mono text-slate-500">
                  {r.vehicle_id || '—'} • {r.inspection_id || '—'} • {formatDateTimeIST(r.created_at)}
                </div>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <audio src={r.storage_url} controls className="w-full flex-1" />
                {!reviewOnly && (
                  <button
                    type="button"
                    onClick={() => setDeleteTarget({ kind: 'saved', id: r.id, fileName: r.file_name })}
                    className="px-3 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold flex items-center justify-center gap-1.5 flex-shrink-0 transition"
                    title={`Delete ${r.id}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Recording
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Original Machine-Generated Transcript
                  </div>
                  <p className="text-slate-700 whitespace-pre-wrap">{r.original_transcript || '—'}</p>
                </div>
                <div className="rounded-xl bg-emerald-50/60 border border-emerald-200 p-3 space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] font-bold uppercase text-emerald-800">
                      Officer-Corrected Transcript
                    </span>
                    <button
                      onClick={() => {
                        setEditingId(r.id);
                        setEditText(r.corrected_transcript || r.original_transcript || '');
                      }}
                      className="text-[10px] font-bold text-blue-700 hover:underline"
                    >
                      Edit
                    </button>
                  </div>
                  {editingId === r.id ? (
                    <div className="space-y-2">
                      <textarea
                        rows={3}
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5"
                      />
                      <div className="flex justify-end gap-2">
                        <button onClick={() => setEditingId(null)} className="text-slate-500">Cancel</button>
                        <button onClick={() => handleSaveEdit(r.id)} className="px-3 py-1 rounded bg-emerald-700 text-white font-bold">
                          Save Edit
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-navy-900 whitespace-pre-wrap">
                      {r.corrected_transcript || r.original_transcript || '—'}
                    </p>
                  )}
                  {r.is_corrected && (
                    <div className="text-[10px] text-emerald-700">Edited by {r.edited_by}</div>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Confirmation Dialog for Deleting Audio Recording */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[1500] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-red-100 text-red-600 flex items-center justify-center flex-shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-navy-900">Delete Audio Recording</h3>
                <p className="text-xs text-slate-600 mt-1">
                  Are you sure you want to delete this audio recording?
                </p>
                {deleteTarget.kind === 'saved' && (
                  <p className="text-[11px] font-mono text-red-700 mt-1.5 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1">
                    {deleteTarget.id} • {deleteTarget.fileName}
                  </p>
                )}
                <p className="text-[11px] text-slate-500 mt-1.5">
                  The audio preview and its associated speech-to-text transcript will be permanently removed. Other inspection records and documents remain unaffected.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
