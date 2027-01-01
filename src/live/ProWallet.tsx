import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../shared/components';
import { useApp } from '../shared/context';
import { Empty, Err, mad, Page, State, useLoad } from './ui';
import { entryDate, entryState, TopUp, type WalletData, type WalletEntry } from './Wallet';

/** Solde, rechargement et mouvements du préparateur. */
export function ProWallet() {
  const navigate = useNavigate();
  const { user } = useApp();
  const seller = user?.role === 'seller';
  const wallet = useLoad<WalletData>('/api/v1/me/wallet', 30_000);
  const [all, setAll] = useState(false);
  const d = wallet.data;
  return (
    <Page><State of={wallet}>{d && <>
      <div className={`rounded-2xl bg-gradient-to-br p-6 text-white ${seller ? 'from-purple-600 to-pink-600' : 'from-red-600 to-orange-600'}`}><p className="text-sm text-white/80">{d.balance < 0 ? 'Commissions dues' : 'Solde disponible'}</p><p className="mt-1 text-3xl font-bold">{mad(Math.abs(d.balance))}</p>
        <p className="mt-2 text-sm text-white/80">Commission de {d.rate ?? 0} % {seller ? 'sur chaque commande livrée' : 'sur chaque projet terminé'}</p></div>
      <Card className="p-4"><TopUp data={d} reload={wallet.reload} /></Card>
      <button onClick={() => navigate(seller ? '/seller/payouts' : '/tuner/payouts')} className="text-sm font-medium text-slate-700 underline">Retirer mon solde</button>
      <h2 className="font-semibold">Mouvements</h2>
      <Err error={wallet.error} />
      {d.entries.slice(0, all ? undefined : 20).map((e: WalletEntry) => <Card key={e.id} className="flex justify-between gap-3 p-4 text-sm"><div><p className="font-medium">{e.label}</p><p className="text-xs text-slate-500">{entryDate(e)}{entryState(e) && `, ${entryState(e)}`}</p></div><strong className={e.amount < 0 ? 'text-red-600' : 'text-emerald-700'}>{e.amount > 0 ? '+' : ''}{mad(e.amount)}</strong></Card>)}
      {!d.entries.length && <Empty>Aucun mouvement pour le moment.</Empty>}
      {!all && d.entries.length > 20 && <button onClick={() => setAll(true)} className="text-sm font-medium text-slate-700 underline">Tout afficher</button>}
    </>}</State></Page>
  );
}
