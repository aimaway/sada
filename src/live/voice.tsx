import React, { useEffect, useRef, useState } from 'react';
import { Mic, Play, Square } from 'lucide-react';
import { API_BASE } from '../shared/runtime';

const TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
const MAX_SECONDS = 120;
export const canRecord = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

/** Enregistre une note vocale, puis la remet à `onDone`. */
export function Recorder({ onDone, onError, disabled, label = 'Note vocale' }: { onDone: (b: Blob) => void; onError: (e: Error) => void; disabled?: boolean; label?: string }) {
  const [seconds, setSeconds] = useState<number | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const keep = useRef(true);
  useEffect(() => {
    if (seconds === null) return;
    const t = setTimeout(() => { if (seconds + 1 >= MAX_SECONDS) rec.current?.stop(); else setSeconds(seconds + 1); }, 1000);
    return () => clearTimeout(t);
  }, [seconds]);
  useEffect(() => () => { keep.current = false; if (rec.current?.state === 'recording') rec.current.stop(); }, []);
  if (!canRecord()) return null;
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      const r = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 32_000 });
      const parts: Blob[] = [];
      r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop()); // éteint le micro
        setSeconds(null);
        if (keep.current && parts.length) onDone(new Blob(parts, { type: r.mimeType }));
      };
      rec.current = r; keep.current = true;
      r.start(); setSeconds(0);
    } catch { onError(new Error('Autorisez le micro dans les réglages de votre navigateur.')); }
  };
  return seconds === null
    ? <button type="button" onClick={start} disabled={disabled} aria-label={label} title={label} className="rounded-xl bg-slate-100 p-3 text-slate-700 hover:bg-slate-200 disabled:opacity-50"><Mic className="h-5 w-5" /></button>
    : <button type="button" onClick={() => rec.current?.stop()} aria-label="Terminer l'enregistrement" className="flex items-center gap-2 rounded-xl bg-red-600 px-3 py-3 text-sm font-medium tabular-nums text-white"><Square className="h-4 w-4" />{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</button>;
}

export const voiceForm = (b: Blob) => { const f = new FormData(); f.append('file', b, 'note'); return f; };

/** Lecture d'une note privée : chargée avec la session, à la demande. */
export function VoiceNote({ path }: { path: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);
  const load = async () => {
    try {
      const r = await fetch(`${API_BASE}${path}`, { credentials: 'include' });
      if (!r.ok) throw new Error();
      setSrc(URL.createObjectURL(await r.blob())); setFailed(false);
    } catch { setFailed(true); }
  };
  return src ? <audio controls autoPlay src={src} className="h-10 w-60 max-w-full" />
    : <button onClick={load} className="flex items-center gap-2 text-sm font-medium"><Play className="h-4 w-4" />{failed ? 'Lecture impossible. Réessayer' : 'Écouter la note vocale'}</button>;
}

const Speech = (): any => (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

/** Dictée : reconnaissance du navigateur, sinon transcription par le serveur si elle est branchée. */
export function Dictation({ server, transcribe, onText, onError }: { server: boolean; transcribe: (b: Blob) => Promise<string>; onText: (t: string) => void; onError: (e: Error) => void }) {
  const [on, setOn] = useState(false);
  if (server && canRecord()) return <Recorder label="Dicter" onDone={(b) => { transcribe(b).then(onText, onError); }} onError={onError} />;
  const Engine = Speech();
  if (!Engine) return null;
  const listen = () => {
    const r = new Engine();
    r.lang = 'fr-FR'; r.interimResults = false;
    r.onresult = (e: any) => onText(e.results[0][0].transcript);
    r.onerror = (e: any) => { if (e.error !== 'no-speech' && e.error !== 'aborted') onError(new Error('La dictée ne fonctionne pas ici. Écrivez votre message.')); };
    r.onend = () => setOn(false);
    setOn(true); r.start();
  };
  return <button type="button" onClick={listen} disabled={on} aria-label="Dicter" title="Dicter" className={`rounded-xl p-3 ${on ? 'animate-pulse bg-red-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}><Mic className="h-5 w-5" /></button>;
}

export const canSpeak = () => 'speechSynthesis' in window;
export function speak(text: string) {
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/⚠️/g, 'Attention. '));
  u.lang = /[\u0600-\u06ff]/.test(text) ? 'ar' : 'fr-FR';
  speechSynthesis.speak(u);
}
