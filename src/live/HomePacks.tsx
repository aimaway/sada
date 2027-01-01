import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Award, Check, Wallet } from 'lucide-react';
import { IS_DEMO, isNativeApp, isRouteLive } from '../shared/runtime';
import { useRemote } from '../shared/section';
import { date, mad } from './ui';

const DEMO = { days: 30, active: null, pending: null, wallet_balance: 25000, plans: [
  { slug: 'ifix-solo', name: 'IFIX Solo', price: 4900, features: ['15 diagnostics IFIX AI', '1 conversation avec un mécanicien expert, texte et voix'] },
  { slug: 'ifix-plus', name: 'IFIX Plus', price: 9900, features: ['40 diagnostics IFIX AI', '3 conversations avec un mécanicien expert, texte et voix'] },
] };

/** Packs et crédit du client, sur son accueil. */
export function HomePacks() {
  const navigate = useNavigate();
  const on = IS_DEMO || isRouteLive('/packs');
  const packs = useRemote<any>('/api/v1/packs', DEMO, (r) => r);
  const ai = useRemote<any>('/api/v1/ifix/entitlement', { remaining: 2 }, (r) => r);
  const chats = useRemote<any>('/api/v1/experts/threads', { quota: { remaining: 0 } }, (r) => r);
  const d = packs.data;
  const native = isNativeApp();
  if (!on || !d || (native && !d.active)) return null;
  const open = (slug: string) => navigate(IS_DEMO ? '/gift-plans' : `/packs?choisir=${slug}`);
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-base font-bold text-slate-800"><Award className="h-5 w-5 text-emerald-600" /> Mes packs</h2>
        {!native && <button onClick={() => navigate('/customer/wallet')} className="flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700"><Wallet className="h-4 w-4" />{mad(d.wallet_balance ?? 0)} · Recharger</button>}</div>
      {d.active && <div className="mb-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4"><p className="font-semibold text-emerald-900">{d.active.name}, actif jusqu'au {date(d.active.expires_at)}</p>
        <p className="mt-1 text-sm text-emerald-800">{ai.data?.remaining ?? 0} diagnostic(s) IFIX et {chats.data?.quota?.remaining ?? 0} conversation(s) avec un expert restants</p>
        <div className="mt-3 flex flex-wrap gap-2"><button onClick={() => navigate('/customer/ifix')} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white">Diagnostic IFIX</button>
          {!IS_DEMO && <button onClick={() => navigate('/experts')} className="rounded-xl border border-emerald-300 bg-white px-4 py-2 text-sm font-medium text-emerald-800">Parler à un expert</button>}</div></div>}
      {d.pending && !native && <button onClick={() => navigate('/packs')} className="mb-3 w-full rounded-2xl border border-amber-200 bg-amber-50 p-4 text-left text-sm text-amber-950"><strong>{d.pending.plan.name} : {mad(d.pending.amount)} à régler.</strong> Voir les consignes de paiement</button>}
      {!native && <div className="grid gap-3 md:grid-cols-2">{d.plans.map((p: any) => (
        <div key={p.slug} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-baseline justify-between gap-2"><h3 className="font-semibold text-slate-900">{p.name}</h3><p className="text-sm text-slate-500"><strong className="text-base text-slate-900">{mad(p.price)}</strong> / {d.days} jours</p></div>
          <ul className="my-3 flex-1 space-y-1 text-sm text-slate-600">{p.features.map((f: string) => <li key={f} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{f}</li>)}</ul>
          <button onClick={() => open(p.slug)} className="rounded-xl bg-emerald-600 py-2.5 text-sm font-medium text-white hover:bg-emerald-700">{d.active?.slug === p.slug ? 'Prolonger' : `Choisir ${p.name}`}</button>
        </div>))}</div>}
    </section>
  );
}
