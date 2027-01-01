import React, { useState } from 'react';
import { Button, Card, StarRating } from '../shared/components';
import { portalApi } from '../shared/apiClient';
import { CATEGORY, REQUEST, STEP } from './Pro';
import { cents, date, Empty, Err, Field, image, mad, Page, Pill, State, Tabs, useAction, useLoad } from './ui';

function Work({ id }: { id: number }) {
  const work = useLoad(`/api/v1/tuning/tuners/${id}/portfolio`);
  return <State of={work}>{work.data?.items.length ? <div className="flex gap-2 overflow-x-auto">{work.data.items.flatMap((e: any) => e.photos.map((p: string) => <img key={p} src={image(p)} alt={e.title} className="h-24 rounded-lg" />))}</div>
    : <p className="text-sm text-slate-500">Aucune réalisation publiée.</p>}</State>;
}

function RequestForm({ service, done }: { service: any | null; done: () => void }) {
  const [f, setF] = useState({ make: '', model: '', year: '', wishes: '', budget: '' });
  const act = useAction();
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  return (
    <Card className="p-5"><form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void act.run(async () => {
      await portalApi('/api/v1/tuning/requests', { method: 'POST', body: { service_id: service?.id ?? null, make: f.make, model: f.model, year: Number(f.year), wishes: f.wishes, budget: f.budget ? cents(f.budget) : null } });
      done();
    }); }}>
      <h2 className="font-semibold">{service ? `${service.name}, ${service.tuner.name}` : 'Demande ouverte à tous les préparateurs'}</h2>
      <div className="grid grid-cols-3 gap-3"><Field label="Marque" value={f.make} onChange={set('make')} required minLength={2} maxLength={60} /><Field label="Modèle" value={f.model} onChange={set('model')} required maxLength={60} /><Field label="Année" value={f.year} onChange={set('year')} required type="number" min={1950} max={2035} /></div>
      <Field label="Ce que vous voulez" value={f.wishes} onChange={set('wishes')} rows={4} required maxLength={3000} hint="10 caractères au minimum" />
      <Field label="Budget (MAD, facultatif)" value={f.budget} onChange={set('budget')} inputMode="decimal" pattern="\d+([.,]\d{1,2})?" />
      <Err error={act.error} />
      <div className="flex gap-2"><Button type="submit" loading={act.busy}>Envoyer</Button><Button type="button" variant="ghost" onClick={done}>Annuler</Button></div>
    </form></Card>
  );
}

export function TuningScreen() {
  const [tab, setTab] = useState<'services' | 'mine'>('services');
  const [asking, setAsking] = useState<any | 'open' | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  const services = useLoad(tab === 'services' ? '/api/v1/tuning/services' : null);
  const mine = useLoad(tab === 'mine' ? '/api/v1/tuning/requests' : null, 30_000);
  const act = useAction();
  const post = (path: string, body?: any) => act.run(async () => { await portalApi(`/api/v1/tuning/${path}`, { method: 'POST', body }); await mine.reload(); });
  const d = mine.data;
  return (
    <Page>
      <Tabs value={tab} onChange={(t) => { setTab(t); setAsking(null); }} items={[['services', 'Prestations'], ['mine', 'Mes projets']]} />
      {asking ? <RequestForm service={asking === 'open' ? null : asking} done={() => { setAsking(null); setTab('mine'); }} /> : tab === 'services' ? <State of={services}>
        <Button fullWidth variant="secondary" onClick={() => setAsking('open')}>Décrire mon projet et recevoir un devis</Button>
        {services.data?.items.map((s: any) => (
          <Card key={s.id} className="space-y-2 p-4">
            <div className="flex items-start justify-between gap-3"><div><p className="font-semibold">{s.name}</p><p className="text-sm text-slate-600">{s.tuner.name}, {s.tuner.city}</p></div><Pill>{CATEGORY.find(([c]) => c === s.category)?.[1]}</Pill></div>
            {s.tuner.review_count > 0 && <StarRating rating={s.tuner.rating} />}
            {s.description && <p className="whitespace-pre-line text-sm text-slate-700">{s.description}</p>}
            {shown === s.id && <Work id={s.tuner.id} />}
            <div className="flex items-center justify-between"><strong>{s.price_from ? `À partir de ${mad(s.price_from)}` : 'Sur devis'}</strong>
              <span className="flex gap-2"><Button size="sm" variant="ghost" onClick={() => setShown(shown === s.id ? null : s.id)}>Réalisations</Button><Button size="sm" onClick={() => setAsking(s)}>Demander un devis</Button></span></div>
          </Card>))}
        {!services.data?.items.length && <Empty>Aucune prestation publiée pour le moment.</Empty>}
      </State> : <State of={mine}>
        <Err error={act.error} />
        {d?.appointments.map((a: any) => <Card key={a.id} className="border-emerald-200 bg-emerald-50 p-4 text-sm"><strong>{a.title}</strong> : {date(a.at)}, {a.minutes} min</Card>)}
        {d?.to_approve.map((e: any) => <Card key={e.id} className="space-y-3 border-amber-200 bg-amber-50 p-4"><p className="text-sm">Publier ces photos de votre voiture ?</p>
          <div className="flex gap-2 overflow-x-auto">{e.photos.map((p: string) => <img key={p} src={image(p)} alt={e.title} className="h-24 rounded-lg" />)}</div>
          <div className="flex gap-2"><Button size="sm" onClick={() => post(`portfolio/${e.id}/publish`)}>Accepter</Button><Button size="sm" variant="secondary" onClick={() => post(`portfolio/${e.id}/refuse`)}>Refuser</Button></div></Card>)}
        {d?.items.map((r: any) => (
          <Card key={r.id} className="space-y-3 p-4">
            <div className="flex justify-between gap-3"><p className="font-semibold">{r.vehicle}</p><Pill tone={r.status === 'completed' ? 'emerald' : r.status === 'cancelled' ? 'red' : 'amber'}>{r.status === 'quoted' ? 'Devis reçu' : REQUEST[r.status]}</Pill></div>
            <p className="text-sm text-slate-700">{r.wishes}</p>
            {r.tuner && <p className="text-sm text-slate-600">{[r.tuner.name, r.tuner.address, r.tuner.city].filter(Boolean).join(', ')}</p>}
            {r.project && r.status !== 'cancelled' && <div className="rounded-xl bg-slate-50 p-3 text-sm"><p className="font-medium">{r.project.title} : {mad(r.project.final ?? r.project.quote)}</p><p className="whitespace-pre-line text-slate-600">{r.project.description}</p>
              <ol className="mt-2 text-xs text-slate-500">{r.project.history.map((h: any, i: number) => <li key={i}>{STEP[h.status]}, {date(h.at)}{h.notes ? ` : ${h.notes}` : ''}</li>)}</ol></div>}
            {r.status === 'quoted' && <div className="flex gap-2"><Button size="sm" disabled={act.busy} onClick={() => post(`requests/${r.id}/quote/accept`)}>Accepter le devis</Button><Button size="sm" variant="secondary" disabled={act.busy} onClick={() => post(`requests/${r.id}/quote/reject`)}>Refuser</Button></div>}
            {['available', 'quoted'].includes(r.status) && <button className="text-xs text-red-700" onClick={() => confirm('Annuler cette demande ?') && post(`requests/${r.id}/cancel`)}>Annuler la demande</button>}
            {r.status === 'completed' && <div className="flex items-center gap-1 text-sm">Votre note : {[1, 2, 3, 4, 5].map((n) => <button key={n} aria-label={`${n} sur 5`} className="p-1.5 text-lg text-amber-500" onClick={() => post(`requests/${r.id}/rate`, { rating: n })}>★</button>)}</div>}
          </Card>))}
        {!d?.items.length && <Empty>Aucun projet pour le moment.</Empty>}
      </State>}
    </Page>
  );
}
