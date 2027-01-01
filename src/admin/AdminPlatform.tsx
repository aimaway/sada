import React, { useState } from 'react';
import { Button, Card } from '../shared/components';
import { api } from './apiClient';
import { PrivateViewer, privateImage } from '../live/PrivateImage';
import { date, Empty, Err, Field, mad, Pill, Tabs, useAction } from '../live/ui';

function useAdmin<T = any>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<any>(null);
  const reload = React.useCallback(async () => { try { setData(await api<T>(path)); setError(null); } catch (e) { setError(e); } }, [path]);
  React.useEffect(() => { void reload(); }, [reload]);
  return { data, error, reload };
}

const GROUP: Record<string, [string, string]> = {
  sms: ['SMS', 'Codes de connexion et alertes. Sans ce connecteur, personne ne peut se connecter par téléphone.'],
  ai: ['Intelligence artificielle', 'Sans clé, IFIX répond avec ses guides intégrés.'],
  payment: ['Paiement des packs', 'Les consignes suffisent pour vendre : vous confirmez chaque paiement dans « Packs ».'],
  support: ['Contact du support', "Affichés dans le centre d'aide. Laissez vide pour ne rien afficher."],
  fees: ['Commissions et versements', 'Appliqués aux prochaines interventions et commandes.'],
};

function Setting({ f, reload }: { f: any; reload: () => Promise<void> }) {
  const [v, setV] = useState(f.value ?? '');
  const act = useAction();
  const save = (value: string | null) => act.run(async () => {
    await api(`/api/v1/admin/platform/settings/${f.key}`, { method: 'PUT', body: { value } });
    if (f.secret) setV('');
    await reload();
  });
  const choice = f.kind.startsWith('choice:') ? f.kind.slice(7).split(',').map((c: string) => [c, c] as [string, string]) : undefined;
  return <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void save(v); }}>
    <Field label={f.label} value={v} onChange={setV} options={choice} rows={f.kind === 'text' ? 4 : undefined} type={f.secret ? 'password' : 'text'} autoComplete="off"
      placeholder={f.secret && f.filled ? 'Enregistré. Saisissez une valeur pour la remplacer.' : undefined} maxLength={2000} />
    <div className="flex items-center gap-3"><Button size="sm" type="submit" variant="secondary" loading={act.busy} disabled={!v.trim() || v === (f.value ?? '')}>Enregistrer</Button>
      {f.from_console && <button type="button" className="text-xs text-red-700" onClick={() => confirm(`Retirer « ${f.label} » ?`) && save(null)}>Retirer</button>}</div>
    <Err error={act.error} /></form>;
}

export function PlatformControl() {
  const s = useAdmin('/api/v1/admin/platform');
  const act = useAction();
  const [note, setNote] = useState<string | null>(null);
  const d = s.data;
  if (!d) return s.error ? <Err error={s.error} /> : <p className="text-sm text-slate-500">Chargement…</p>;
  const test = (target: string) => act.run(async () => { setNote(null); setNote((await api('/api/v1/admin/platform/test', { method: 'POST', body: { target } })).message); });
  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold">Modules et connecteurs</h1>
      <Err error={act.error} />{note && <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{note}</p>}
      <Card className="divide-y divide-slate-100">{d.modules.map((m: any) => (
        <div key={m.id} className="flex items-center justify-between gap-4 p-4"><div><p className="font-medium">{m.name}</p><p className="text-sm text-slate-600">{m.description}</p></div>
          <button role="switch" aria-checked={m.on} aria-label={m.name} disabled={act.busy} onClick={() => act.run(async () => { await api(`/api/v1/admin/platform/settings/MODULE_${m.id.toUpperCase()}`, { method: 'PUT', body: { value: String(!m.on) } }); await s.reload(); })}
            className={`relative h-7 w-12 shrink-0 rounded-full transition ${m.on ? 'bg-emerald-600' : 'bg-slate-300'}`}><span className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white transition ${m.on ? 'translate-x-5' : ''}`} /></button></div>))}</Card>
      {Object.entries(GROUP).map(([g, [title, help]]) => (
        <Card key={g} className="space-y-4 p-5">
          <div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold">{title}</h2><p className="text-sm text-slate-600">{help}</p></div>{g in d.ready && <Pill tone={d.ready[g] ? 'emerald' : 'amber'}>{d.ready[g] ? 'Branché' : 'À brancher'}</Pill>}</div>
          {d.fields.filter((f: any) => f.group === g).map((f: any) => <Setting key={f.key + f.value} f={f} reload={s.reload} />)}
          {(g === 'sms' || g === 'ai') && d.ready[g] && <Button size="sm" loading={act.busy} onClick={() => test(g)}>{g === 'sms' ? "M'envoyer un SMS d'essai" : "Tester l'IA"}</Button>}
        </Card>))}
      <p className="text-xs text-slate-500">Les clés sont chiffrées et ne sont plus jamais affichées. Chaque changement est inscrit au journal d'audit.</p>
    </div>
  );
}

function PlanRow({ p, reload }: { p: any; reload: () => Promise<void> }) {
  const [price, setPrice] = useState(String(p.price / 100));
  const act = useAction();
  const save = (body: any) => act.run(async () => { await api(`/api/v1/admin/platform/plans/${p.id}`, { method: 'PUT', body }); await reload(); });
  return <Card className="space-y-2 p-4"><div className="flex justify-between gap-2"><p className="font-semibold">{p.name}</p><Pill>{({ client: 'Client', mechanic: 'Mécanicien', seller: 'Vendeur', tuner: 'Préparateur' } as any)[p.audience]}</Pill></div>
    <ul className="text-sm text-slate-600">{p.features.map((f: string) => <li key={f}>{f}</li>)}</ul>
    <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void save({ price: Math.round(Number(price) * 100) }); }}><Field label="Prix (MAD, 30 jours)" value={price} onChange={setPrice} type="number" min={1} max={10000} step="0.01" required />
      <Button size="sm" type="submit" variant="secondary" disabled={act.busy || Number(price) * 100 === p.price}>Enregistrer</Button><Button size="sm" type="button" variant="ghost" disabled={act.busy} onClick={() => save({ active: !p.active })}>{p.active ? 'Retirer de la vente' : 'Remettre en vente'}</Button></form>
    <Err error={act.error} /></Card>;
}

export function PacksControl() {
  const [tab, setTab] = useState<'pending' | 'paid' | 'plans' | 'experts'>('pending');
  const orders = useAdmin(`/api/v1/admin/platform/pack-orders?status=${tab === 'paid' ? 'paid' : 'pending'}`);
  const plans = useAdmin('/api/v1/admin/platform/plans');
  const threads = useAdmin('/api/v1/admin/platform/expert-threads');
  const act = useAction();
  const decide = (id: number, d: string) => act.run(async () => { await api(`/api/v1/admin/platform/pack-orders/${id}/${d}`, { method: 'POST' }); await orders.reload(); });
  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="text-2xl font-bold">Packs</h1>
      <Tabs value={tab} onChange={setTab} items={[['pending', 'À confirmer'], ['paid', 'Payés'], ['plans', 'Offres et prix'], ['experts', 'Conversations']]} />
      <Err error={act.error || orders.error} />
      {(tab === 'pending' || tab === 'paid') && (orders.data?.items.length ? orders.data.items.map((o: any) => (
        <Card key={o.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><div><p className="font-medium">{o.user.name || o.user.phone}, {o.plan.name}</p><p className="text-sm text-slate-600">{mad(o.amount)}, {o.reference}, {o.method === 'cmi' ? 'carte' : o.method === 'wallet' ? 'crédit' : 'virement ou espèces'}, {date(o.created_at)}</p></div>
          {o.status === 'pending' && <span className="flex gap-2"><Button size="sm" disabled={act.busy} onClick={() => confirm(`Avez-vous bien reçu ${mad(o.amount)} avec la référence ${o.reference} ?`) && decide(o.id, 'confirm')}>Paiement reçu</Button><Button size="sm" variant="ghost" disabled={act.busy} onClick={() => confirm('Annuler cette commande ?') && decide(o.id, 'cancel')}>Annuler</Button></span>}</Card>)) : <Empty>{tab === 'pending' ? 'Aucun paiement à confirmer.' : 'Aucun pack payé.'}</Empty>)}
      {tab === 'plans' && plans.data?.items.map((p: any) => <PlanRow key={p.id + String(p.price) + p.active} p={p} reload={plans.reload} />)}
      {tab === 'experts' && (threads.data?.items.length ? threads.data.items.map((t: any) => <Card key={t.id} className="flex justify-between gap-3 p-4 text-sm"><span>{t.vehicle}{t.expert ? `, ${t.expert}` : ''}{t.rating ? `, ${t.rating}/5` : ''}</span><Pill>{({ open: 'Sans expert', active: 'En cours', closed: 'Terminée', cancelled: 'Annulée' } as any)[t.status]}</Pill></Card>) : <Empty>Aucune conversation.</Empty>)}
    </div>
  );
}

const ROLE: Record<string, string> = { customer: 'Client', mechanic: 'Mécanicien', seller: 'Vendeur', tuner: 'Préparateur' };
const PIECE: Record<string, string> = { id_card: "Carte d'identité", workshop: "Photo de l'atelier", certificate: 'Certificat', insurance: 'Assurance', reference: 'Référence' };
const ACCOUNT: Record<string, string> = { bank: 'Virement', orange_money: 'Orange Money', inwi_money: 'inwi Money', iam: 'Maroc Telecom' };

/** Rechargements, retraits et pièces justificatives à traiter. */
export function WorkspaceControl() {
  const money = useAdmin('/api/v1/admin/workspace/wallet-requests');
  const files = useAdmin('/api/v1/admin/workspace/files');
  const [view, setView] = useState<string | null>(null);
  const act = useAction();
  const decide = (e: any, d: string) => act.run(async () => { await api(`/api/v1/admin/workspace/wallet-requests/${e.id}/${d}`, { method: 'POST' }); await money.reload(); });
  const check = (id: number, status: string, note: string | null) => act.run(async () => { await api(`/api/v1/admin/workspace/files/${id}`, { method: 'PUT', body: { status, note } }); await files.reload(); });
  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold">Portefeuilles et pièces</h1>
      <Err error={act.error || money.error || files.error} />
      <section className="space-y-3"><h2 className="font-semibold">Argent à confirmer</h2>
        {money.data?.items.map((e: any) => { const out = e.kind === 'payout'; return <Card key={e.id} className="space-y-3 p-4"><div><p className="font-medium">{out ? 'Retrait' : 'Rechargement'} de {mad(Math.abs(e.amount))}, {e.user.name || e.user.phone}</p>
          <p className="text-sm text-slate-600">{ROLE[e.user.role]}, {e.user.phone}, référence {e.reference}, {date(e.created_at)}</p>
          {e.pay_to && <p className="text-sm">À verser sur : <strong className="select-all">{[ACCOUNT[e.pay_to.type], e.pay_to.bankName, e.pay_to.accountNumber].filter(Boolean).join(' ')}</strong></p>}</div>
          <span className="flex gap-2"><Button size="sm" disabled={act.busy} onClick={() => confirm(out ? `Avez-vous bien envoyé ${mad(-e.amount)} ?` : `Avez-vous bien reçu ${mad(e.amount)} avec la référence ${e.reference} ?`) && decide(e, 'confirm')}>{out ? 'Argent envoyé' : 'Argent reçu'}</Button><Button size="sm" variant="ghost" disabled={act.busy} onClick={() => confirm('Refuser cette demande ?') && decide(e, 'refuse')}>Refuser</Button></span></Card>; })}
        {money.data?.items.length === 0 && <Empty>Aucune demande en attente.</Empty>}</section>
      <section className="space-y-3"><h2 className="font-semibold">Pièces à vérifier</h2>
        {files.data?.items.map((f: any) => <Card key={f.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><div><p className="font-medium">{PIECE[f.kind]}, {f.user.name || f.user.phone}</p><p className="text-sm text-slate-600">{date(f.created_at)}</p></div>
          <span className="flex gap-2"><Button size="sm" variant="secondary" onClick={() => act.run(async () => setView(await privateImage(f.id)))}>Voir</Button><Button size="sm" disabled={act.busy} onClick={() => check(f.id, 'verified', null)}>Accepter</Button>
            <Button size="sm" variant="ghost" disabled={act.busy} onClick={() => { const note = prompt('Pourquoi refuser cette pièce ?')?.trim(); if (note) void check(f.id, 'rejected', note.slice(0, 300)); }}>Refuser</Button></span></Card>)}
        {files.data?.items.length === 0 && <Empty>Aucune pièce à vérifier.</Empty>}</section>
      {view && <PrivateViewer src={view} close={() => setView(null)} />}
    </div>
  );
}
