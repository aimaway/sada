import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { Button, Card } from '../shared/components';
import { portalApi } from '../shared/apiClient';
import { isNativeApp } from '../shared/runtime';
import { date, Empty, Err, mad, Page, State, useAction, useLoad } from './ui';

/** Envoie le navigateur sur la page de paiement de la banque. */
function leaveFor({ url, fields }: { url: string; fields: Record<string, string> }) {
  const form = document.createElement('form');
  form.method = 'POST'; form.action = url;
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement('input');
    input.type = 'hidden'; input.name = name; input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

export function PacksScreen() {
  const s = useLoad('/api/v1/packs', 20_000);
  const act = useAction();
  const [chosen, setChosen] = useState<string | null>(() => new URLSearchParams(location.search).get('choisir'));
  const d = s.data;
  const native = isNativeApp();
  const order = (slug: string, method: 'manual' | 'cmi' | 'wallet') => act.run(async () => {
    const r = await portalApi('/api/v1/packs/orders', { method: 'POST', body: { slug, method } });
    if (r.redirect) leaveFor(r.redirect); else { setChosen(null); await s.reload(); }
  });
  return (
    <Page><State of={s}>
      {d?.active && <Card className="border-emerald-200 bg-emerald-50 p-4"><p className="font-semibold text-emerald-900">Pack {d.active.name} actif</p><p className="text-sm text-emerald-800">Jusqu'au {date(d.active.expires_at)}</p></Card>}
      {d?.pending && <Card className="space-y-2 border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
        <p className="font-semibold">Pack {d.pending.plan.name} : {mad(d.pending.amount)} à régler</p>
        <p className="whitespace-pre-line">{d.instructions}</p>
        <p>Indiquez la référence <strong className="select-all">{d.pending.reference}</strong>. Le pack s'active dès que nous confirmons votre paiement.</p>
        <button className="text-red-700 underline" onClick={() => act.run(async () => { await portalApi(`/api/v1/packs/orders/${d.pending.id}/cancel`, { method: 'POST' }); await s.reload(); })}>Annuler cette commande</button>
      </Card>}
      <Err error={act.error} />
      {native ? <Empty>{d?.active ? 'Votre pack est utilisable dans cette application.' : "Aucun pack actif. Les packs ne s'achètent pas dans cette application."}</Empty> : d?.plans.map((p: any) => (
        <Card key={p.slug} className="space-y-3 p-5">
          <div className="flex items-baseline justify-between gap-3"><h2 className="text-lg font-semibold">{p.name}</h2><p><strong className="text-lg">{mad(p.price)}</strong> <span className="text-sm text-slate-500">pour {d.days} jours</span></p></div>
          <ul className="space-y-1.5 text-sm text-slate-700">{p.features.map((f: string) => <li key={f} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{f}</li>)}</ul>
          {chosen === p.slug ? <div className="flex flex-wrap gap-2">
            {d.wallet_balance >= p.price && <Button size="sm" loading={act.busy} onClick={() => confirm(`Payer ${mad(p.price)} avec votre crédit ?`) && order(p.slug, 'wallet')}>Payer avec mon crédit ({mad(d.wallet_balance)})</Button>}
            {d.card_payment && <Button size="sm" loading={act.busy} onClick={() => order(p.slug, 'cmi')}>Payer par carte</Button>}
            {d.instructions && <Button size="sm" variant={d.card_payment ? 'secondary' : 'primary'} loading={act.busy} onClick={() => order(p.slug, 'manual')}>Virement ou espèces</Button>}
            {!d.card_payment && !d.instructions && d.wallet_balance < p.price && <p className="text-sm text-slate-600">Le paiement ouvre bientôt.</p>}
            <Button size="sm" variant="ghost" onClick={() => setChosen(null)}>Annuler</Button>
          </div> : <Button fullWidth onClick={() => setChosen(p.slug)}>Choisir {p.name}</Button>}
        </Card>))}
      {!native && !d?.plans.length && <Empty>Aucun pack n'est proposé pour le moment.</Empty>}
      {!native && <p className="text-xs text-slate-500">Pas de renouvellement automatique.</p>}
    </State></Page>
  );
}
