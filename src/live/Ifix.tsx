import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Send, Volume2, VolumeX } from 'lucide-react';
import { Button, Card } from '../shared/components';
import { portalApi } from '../shared/apiClient';
import { isModuleOn } from '../shared/runtime';
import { useSection } from '../shared/section';
import { IfixMascot } from '../ifix/IfixMascot';
import { date, Err, Field, Page, State, useAction, useLoad } from './ui';
import { canSpeak, Dictation, speak, voiceForm } from './voice';

const QUICK_PROMPTS = ['Ma batterie ne démarre plus', 'Mes freins grincent', 'Voyant température allumé', 'Besoin d’une vidange'];

type Msg = { role: 'user' | 'assistant'; content: string };

export function IfixScreen() {
  const navigate = useNavigate();
  const right = useLoad('/api/v1/ifix/entitlement');
  const past = useLoad('/api/v1/ifix/sessions');
  const [id, setId] = useState<number | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [vehicle, setVehicle] = useState('');
  const [text, setText] = useState('');
  const [aloud, setAloud] = useState(false);
  const garage = useSection<any[]>('vehicles', [], []);
  const act = useAction();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [msgs]);
  useEffect(() => () => { if (canSpeak()) speechSynthesis.cancel(); }, []);

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    const content = text.trim();
    if (!content) return;
    void act.run(async () => {
      const r = id
        ? await portalApi(`/api/v1/ifix/sessions/${id}/messages`, { method: 'POST', body: { content } })
        : await portalApi('/api/v1/ifix/sessions', { method: 'POST', body: { first_message: content, vehicle_summary: vehicle.trim() || null } });
      setMsgs((m) => [...m, { role: 'user', content }, { role: 'assistant', content: r.reply }]);
      setText('');
      if (aloud) speak(r.reply);
      if (!id) { setId(r.session_id); void right.reload(); void past.reload(); }
    });
  };
  const open = (sid: number) => act.run(async () => {
    const s = await portalApi(`/api/v1/ifix/sessions/${sid}`);
    setId(s.id); setVehicle(s.vehicle_summary || ''); setMsgs(s.messages);
  });
  const d = right.data;
  const blocked = act.error?.status === 402 || (d && !id && d.remaining === 0);
  return (
    <Page><State of={right}>
      <div className="flex items-center gap-3"><IfixMascot state="idle" size={34} />
        <div className="min-w-0 flex-1"><p className="font-bold leading-tight text-slate-900">IFIX AI</p><p className="truncate text-xs text-slate-500">Votre copilote auto et moto</p></div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${d?.remaining > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{d?.remaining} diagnostic{d?.remaining > 1 ? 's' : ''} restant{d?.remaining > 1 ? 's' : ''}</span></div>
      {msgs.length === 0 ? <Card className="p-6 text-center"><div className="mb-3 flex justify-center"><IfixMascot state={act.busy ? 'thinking' : 'welcome'} size={120} wordmark /></div>
        <p className="mb-1 text-sm font-medium text-emerald-700">« Un problème ? IFIX AI vous guide. »</p><p className="mx-auto max-w-md text-sm text-slate-500">Décrivez le symptôme, par écrit ou à voix haute. Je vous oriente, sans remplacer l’œil d’un professionnel.</p>
        <button onClick={() => navigate('/customer/new-request')} className="mt-3 text-sm text-slate-600 underline">Je sais ce dont j’ai besoin : créer une demande</button></Card>
        : <Card className="overflow-hidden"><div className="flex items-center gap-3 bg-gradient-to-r from-slate-900 to-slate-800 px-4 py-3"><IfixMascot state={act.busy ? 'thinking' : 'explaining'} size={44} /><div className="min-w-0 flex-1"><p className="text-sm font-semibold text-white">IFIX AI</p><p className="truncate text-xs text-slate-300">{vehicle || 'Mon véhicule'}</p></div></div>
          <div className="max-h-[50vh] space-y-3 overflow-y-auto bg-slate-50 p-4" aria-live="polite">{msgs.map((m, i) => (
            <div key={i} className={`flex gap-2 ${m.role === 'user' ? 'justify-end' : ''}`}>{m.role === 'assistant' && <IfixMascot state="explaining" size={30} className="mt-1 shrink-0" />}
              <div className={`max-w-[80%] whitespace-pre-line rounded-2xl px-3.5 py-2.5 text-sm ${m.role === 'user' ? 'rounded-br-sm bg-emerald-600 text-white' : 'rounded-bl-sm border border-slate-200 bg-white text-slate-800'}`}>{m.content}</div></div>))}
            {act.busy && <p className="animate-pulse text-xs text-slate-500">IFIX analyse vos symptômes…</p>}<div ref={end} /></div></Card>}
      {canSpeak() && <button onClick={() => { if (aloud) speechSynthesis.cancel(); setAloud(!aloud); }} aria-pressed={aloud} className="flex items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-sm">{aloud ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}Lire à voix haute</button>}
      {act.error?.status !== 402 && <Err error={act.error} />}
      {blocked && !id ? <Card className="space-y-3 p-5 text-sm"><p>Vous avez utilisé vos diagnostics.</p>{isModuleOn('packs') && <Button onClick={() => navigate('/packs')}>Voir les packs</Button>}</Card> : (
        <form onSubmit={send} className="space-y-3">
          {!id && <Field label="Votre voiture" value={vehicle} onChange={setVehicle} maxLength={200} placeholder="Dacia Logan 2019" />}
          {!id && garage.value.length > 0 && <div className="flex flex-wrap gap-1.5">{garage.value.map((v) => <button type="button" key={v.id} onClick={() => setVehicle(`${v.make} ${v.model} ${v.year}`)} className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs">🚗 {v.make} {v.model} {v.year}</button>)}</div>}
          {!id && <div className="flex flex-wrap gap-1.5">{QUICK_PROMPTS.map((q) => <button type="button" key={q} onClick={() => setText(q)} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-200">{q}</button>)}</div>}
          <div className="flex items-end gap-2">
            <textarea aria-label="Votre message" value={text} onChange={(e) => setText(e.target.value)} rows={2} minLength={3} maxLength={2000} placeholder="Ma voiture ne démarre pas…" className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
            <Dictation server={!!d?.voice_transcription} onText={(t) => setText((x) => `${x} ${t}`.trim())} onError={act.setError}
              transcribe={async (b) => (await portalApi('/api/v1/ifix/transcribe', { method: 'POST', body: voiceForm(b) })).text} />
            <Button type="submit" aria-label="Envoyer" loading={act.busy} disabled={text.trim().length < 3}><Send className="h-5 w-5" /></Button>
          </div>
        </form>)}
      {id && <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => navigate('/experts', { state: { session: id, vehicle } })}>Parler à un mécanicien expert</Button>
        <Button size="sm" variant="secondary" onClick={() => navigate('/customer/new-request')}>Demander une réparation</Button>
        <Button size="sm" variant="ghost" onClick={() => { setId(null); setMsgs([]); act.setError(null); }}>Nouveau diagnostic</Button>
      </div>}
      <p className="text-xs text-slate-500">IFIX AI donne des pistes, pas un diagnostic certain. Freins, direction, fumée ou fuite de carburant : arrêtez-vous et appelez un professionnel.</p>
      {!id && past.data?.sessions.length > 0 && <section className="space-y-2"><h3 className="text-sm font-semibold text-slate-600">Diagnostics précédents</h3>
        {past.data.sessions.slice(0, 10).map((s: any) => <button key={s.id} onClick={() => open(s.id)} className="flex w-full justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-sm"><span>{s.vehicle_summary || 'Diagnostic'}</span><span className="text-slate-500">{date(s.created_at)}</span></button>)}</section>}
    </State></Page>
  );
}
