import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card } from '../shared/components';
import { portalApi } from '../shared/apiClient';
import { useApp } from '../shared/context';
import { Empty, Err, Field, Page, Pill, State, Tabs, useAction, useLoad } from './ui';

const KIND: Record<string, string> = { mechanic: 'Mécanicien', seller: 'Vendeur de pièces', tuner: 'Préparateur' };

function Discount({ p, reload }: { p: any; reload: () => Promise<void> }) {
  const [v, setV] = useState(String(p.discount_percent));
  const act = useAction();
  return <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void act.run(async () => { await portalApi(`/api/v1/partnerships/partners/${p.id}/discount`, { method: 'PUT', body: { percent: Number(v) } }); await reload(); }); }}>
    <div className="flex items-end gap-2"><Field label="Remise sur vos pièces (%)" value={v} onChange={setV} type="number" min={0} max={50} required /><Button size="sm" variant="secondary" type="submit" loading={act.busy} disabled={v === String(p.discount_percent)}>Enregistrer</Button></div>
    <Err error={act.error} /></form>;
}

export function PartnersScreen() {
  const { user } = useApp();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'partners' | 'invitations' | 'find'>('partners');
  const right = useLoad('/api/v1/partnerships/entitlement');
  const partners = useLoad(tab === 'partners' ? '/api/v1/partnerships/partners' : null);
  const invites = useLoad(tab === 'invitations' ? '/api/v1/partnerships/invitations' : null);
  const found = useLoad(tab === 'find' && right.data?.allowed ? '/api/v1/partnerships/discover?limit=50' : null);
  const act = useAction();
  const [sent, setSent] = useState<number[]>([]);
  const respond = (id: number, action: string) => act.run(async () => { await portalApi(`/api/v1/partnerships/invitations/${id}/respond`, { method: 'POST', body: { action } }); await invites.reload(); });
  return (
    <Page>
      <Tabs value={tab} onChange={setTab} items={[['partners', 'Partenaires'], ['invitations', 'Invitations'], ['find', 'Trouver']]} />
      <Err error={act.error} />
      {tab === 'partners' && <State of={partners}>{partners.data?.items.length ? partners.data.items.map((p: any) => (
        <Card key={p.id} className="space-y-2 p-4"><div className="flex justify-between gap-2"><p className="font-semibold">{p.counterpart?.business_name}</p><Pill>{KIND[p.counterpart?.category]}</Pill></div>
          <p className="text-sm text-slate-600">{p.contact?.address || p.counterpart?.public_service_area}</p>
          {p.contact?.phone && <a href={`tel:${p.contact.phone}`} className="text-sm text-emerald-700 underline">{p.contact.phone}</a>}
          {user?.role === 'seller' ? <Discount p={p} reload={partners.reload} /> : p.discount_percent > 0 && <p className="text-sm font-medium text-emerald-800">{p.discount_percent} % de remise dans la boutique, appliquée automatiquement.</p>}
        </Card>)) : <Empty>Aucun partenaire pour le moment.</Empty>}</State>}
      {tab === 'invitations' && <State of={invites}>
        {invites.data?.incoming.map((i: any) => <Card key={i.id} className="space-y-3 p-4"><p className="font-semibold">{i.counterpart?.business_name} vous invite</p>{i.message && <p className="text-sm text-slate-700">{i.message}</p>}
          {i.status === 'pending' ? <div className="flex gap-2"><Button size="sm" disabled={act.busy} onClick={() => respond(i.id, 'accept')}>Accepter</Button><Button size="sm" variant="secondary" disabled={act.busy} onClick={() => respond(i.id, 'decline')}>Refuser</Button></div> : <Pill>{i.status === 'accepted' ? 'Acceptée' : 'Terminée'}</Pill>}</Card>)}
        {invites.data?.outgoing.map((i: any) => <Card key={i.id} className="flex justify-between p-4 text-sm"><span>Invitation à {i.counterpart?.business_name}</span><Pill>{{ pending: 'En attente', accepted: 'Acceptée', declined: 'Refusée' }[i.status as string] || 'Terminée'}</Pill></Card>)}
        {!invites.data?.incoming.length && !invites.data?.outgoing.length && <Empty>Aucune invitation.</Empty>}</State>}
      {tab === 'find' && <State of={right}>{!right.data?.allowed ? <Card className="space-y-3 p-5 text-sm"><p>Un pack professionnel permet d'inviter des partenaires. Accepter une invitation est gratuit.</p><Button onClick={() => navigate('/packs')}>Voir les packs</Button></Card>
        : <State of={found}>{found.data?.items.length ? found.data.items.map((p: any) => <Card key={p.provider_id} className="flex items-center justify-between gap-3 p-4"><div><p className="font-medium">{p.business_name}</p><p className="text-sm text-slate-600">{KIND[p.category]}, {p.public_service_area}</p></div>
          <Button size="sm" disabled={act.busy || sent.includes(p.provider_id)} onClick={() => act.run(async () => { await portalApi('/api/v1/partnerships/invite', { method: 'POST', body: { target_provider_id: p.provider_id } }); setSent([...sent, p.provider_id]); })}>{sent.includes(p.provider_id) ? 'Envoyée' : 'Inviter'}</Button></Card>) : <Empty>Aucun professionnel trouvé dans votre ville.</Empty>}</State>}</State>}
    </Page>
  );
}
