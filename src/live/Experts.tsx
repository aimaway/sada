import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Send } from 'lucide-react';
import { Button, Card } from '../shared/components';
import { portalApi } from '../shared/apiClient';
import { useApp } from '../shared/context';
import { isModuleOn } from '../shared/runtime';
import { SERVICE_CATEGORIES } from '../ifix/marketApi';
import { date, Empty, Err, Field, mad, Page, Pill, State, useAction, useLoad } from './ui';
import { Recorder, voiceForm, VoiceNote } from './voice';

const STATUS: Record<string, string> = { open: "En attente d'un expert", active: 'En cours', closed: 'Terminée', cancelled: 'Annulée' };

function AskForm({ done }: { done: (id: number) => void }) {
  const from = useLocation().state as { session?: number; vehicle?: string } | null;
  const [f, setF] = useState({ vehicle: from?.vehicle || '', subject: '', category: '' });
  const [share, setShare] = useState(false);
  const act = useAction();
  return <Card className="p-5"><form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void act.run(async () => {
    const r = await portalApi('/api/v1/experts/threads', { method: 'POST', body: { vehicle_summary: f.vehicle, subject: f.subject, category_id: f.category || null, ai_session_id: share ? from?.session : null } });
    done(r.thread.id);
  }); }}>
    <h2 className="font-semibold">Votre question</h2>
    <Field label="Votre voiture" value={f.vehicle} onChange={(v) => setF({ ...f, vehicle: v })} required minLength={2} maxLength={200} placeholder="Dacia Logan 2019" />
    <Field label="Domaine" value={f.category} onChange={(v) => setF({ ...f, category: v })} options={[['', 'Je ne sais pas'], ...SERVICE_CATEGORIES.map((c: any) => [String(c.id), c.label ?? c.name] as [string, string])]} />
    <Field label="Que se passe-t-il ?" value={f.subject} onChange={(v) => setF({ ...f, subject: v })} rows={3} required maxLength={2000} hint="10 caractères au minimum" />
    {from?.session && <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={share} onChange={(e) => setShare(e.target.checked)} />Montrer mon diagnostic IFIX AI à l'expert</label>}
    <Err error={act.error} />
    <Button type="submit" loading={act.busy}>Envoyer</Button>
  </form></Card>;
}

export function ExpertsScreen() {
  const { user } = useApp();
  const navigate = useNavigate();
  const list = useLoad('/api/v1/experts/threads', 15_000);
  const act = useAction();
  const client = user?.role === 'customer';
  const d = list.data;
  const row = (t: any, action?: React.ReactNode) => (
    <Card key={t.id} className="space-y-2 p-4"><div className="flex justify-between gap-3"><p className="font-semibold">{t.vehicle_summary}</p><Pill tone={t.status === 'active' ? 'emerald' : t.status === 'open' ? 'amber' : 'slate'}>{STATUS[t.status]}</Pill></div>
      <p className="line-clamp-3 text-sm text-slate-700">{t.subject}</p><div className="flex items-center justify-between"><span className="text-xs text-slate-500">{t.expert?.name || date(t.created_at)}</span>
        {action || <Button size="sm" variant="secondary" onClick={() => navigate(`/experts/${t.id}`)}>Ouvrir</Button>}</div></Card>);
  return (
    <Page><State of={list}>
      {client && (d?.quota.remaining > 0 ? <><p className="text-sm text-slate-600">{d.quota.remaining} conversation{d.quota.remaining > 1 ? 's' : ''} dans votre pack</p><AskForm done={(id) => navigate(`/experts/${id}`)} /></>
        : <Card className="space-y-3 p-5 text-sm"><p>Un mécanicien expert vous répond par texte et par note vocale, pour vous aider à réparer vous-même. Les conversations font partie des packs IFIX.</p>{isModuleOn('packs') && <Button onClick={() => navigate('/packs')}>Voir les packs</Button>}</Card>)}
      <Err error={act.error} />
      {!client && <p className="text-sm text-slate-600">{d?.fee ? `${mad(d.fee)} vous sont crédités pour chaque conversation terminée où vous avez répondu.` : ''}</p>}
      {d?.waiting.map((t: any) => row(t, <Button size="sm" disabled={act.busy} onClick={() => act.run(async () => { await portalApi(`/api/v1/experts/threads/${t.id}/take`, { method: 'POST' }); navigate(`/experts/${t.id}`); })}>Répondre</Button>))}
      {d?.threads.map((t: any) => row(t))}
      {!d?.waiting.length && !d?.threads.length && !client && <Empty>Aucune question en attente.</Empty>}
    </State></Page>
  );
}

export function ExpertThreadScreen() {
  const { pathname } = useLocation();
  const { user } = useApp();
  const id = Number(pathname.split('/').pop());
  const t = useLoad(`/api/v1/experts/threads/${id}`, 5_000);
  const [text, setText] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const act = useAction();
  const end = useRef<HTMLDivElement>(null);
  const count = t.data?.messages.length;
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [count]);
  const d = t.data?.thread;
  const client = user?.role === 'customer';
  const post = (path: string, body: any) => act.run(async () => { await portalApi(`/api/v1/experts/threads/${id}/${path}`, { method: 'POST', body }); if (path === 'messages') setText(''); await t.reload(); });
  const open = d && (d.status === 'active' || (d.status === 'open' && client));
  return (
    <Page><State of={t}>
      <Card className="space-y-2 p-4"><div className="flex justify-between gap-3"><p className="font-semibold">{d?.vehicle_summary}</p><Pill tone={d?.status === 'active' ? 'emerald' : d?.status === 'open' ? 'amber' : 'slate'}>{STATUS[d?.status]}</Pill></div>
        <p className="whitespace-pre-line text-sm">{d?.subject}</p>{d?.expert && client && <p className="text-sm text-slate-600">{d.expert.name}, {d.expert.city}</p>}
        {d?.ai_summary && <details className="text-sm text-slate-600"><summary>Diagnostic IFIX AI, non confirmé</summary><ul className="mt-2 list-disc pl-5">{[...d.ai_summary.symptoms_reported, ...d.ai_summary.possible_causes_unconfirmed.map((c: string) => `Cause possible : ${c}`)].map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></details>}</Card>
      <div className="space-y-3" aria-live="polite">{t.data?.messages.map((m: any) => (
        <div key={m.id} className={`w-fit max-w-[88%] rounded-2xl px-4 py-3 text-sm ${m.mine ? 'ml-auto bg-emerald-600 text-white' : 'border border-slate-200 bg-white'}`}>
          {m.has_audio ? <VoiceNote path={`/api/v1/experts/messages/${m.id}/audio`} /> : <p className="whitespace-pre-line">{m.content}</p>}
          <p className={`mt-1 text-xs ${m.mine ? 'text-emerald-100' : 'text-slate-400'}`}>{date(m.created_at)}</p></div>))}<div ref={end} /></div>
      <Err error={act.error} />
      {open ? <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void post('messages', { content: text }); }}>
        <textarea aria-label="Votre message" rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
        <Recorder disabled={act.busy} onError={act.setError} onDone={(b) => { void post('voice', voiceForm(b)); }} />
        <Button type="submit" aria-label="Envoyer" loading={act.busy} disabled={!text.trim()}><Send className="h-5 w-5" /></Button></form> : <p className="text-center text-sm text-slate-500">Cette conversation est terminée.</p>}
      {open && client && <div className="flex flex-wrap items-center gap-1 border-t border-slate-200 pt-3 text-sm">
        {d.status === 'active' && <>Votre note : {[1, 2, 3, 4, 5].map((n) => <button key={n} aria-label={`${n} sur 5`} aria-pressed={rating === n} onClick={() => setRating(n)} className={`p-1.5 text-lg ${rating && n <= rating ? 'text-amber-500' : 'text-slate-300'}`}>★</button>)}</>}
        <Button size="sm" variant="ghost" disabled={act.busy} onClick={() => confirm(d.status === 'open' ? 'Annuler votre question ? Elle sera rendue à votre pack.' : 'Terminer cette conversation ?') && post('close', { rating })}>{d.status === 'open' ? 'Annuler ma question' : 'Terminer'}</Button></div>}
    </State></Page>
  );
}
