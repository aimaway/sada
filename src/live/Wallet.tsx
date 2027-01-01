import React, { useState } from 'react';
import { portalApi } from '../shared/apiClient';
import { useRemote, utc } from '../shared/section';

export interface WalletEntry { id: number; amount: number; kind: 'commission' | 'credit' | 'top_up' | 'payout' | 'pack'; label: string; status: 'done' | 'pending' | 'refused'; method: string | null; reference: string | null; created_at: string }
export interface WalletData { balance: number; rate: number | null; instructions: string; entries: WalletEntry[] }

/** Portefeuille du professionnel. `demo` garde les exemples de l'écran d'origine. */
export const useWallet = (demo: WalletData) => useRemote<WalletData>('/api/v1/me/wallet', demo, (r) => r);

export const askWallet = (kind: 'top_up' | 'payout', amount: number, method: string) =>
  portalApi('/api/v1/me/wallet/requests', { method: 'POST', body: { kind, amount, method } });

export const entryDate = (e: WalletEntry) => new Date(utc(e.created_at)).toLocaleDateString('fr-FR');
export const entryState = (e: WalletEntry) => ({ done: '', pending: 'En attente de confirmation', refused: 'Refusé' })[e.status];

/** Consignes à suivre après une demande de rechargement. */
export function TopUpInstructions({ entry, instructions }: { entry: WalletEntry; instructions: string }) {
  return (
    <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
      <p className="font-semibold">{(entry.amount / 100).toLocaleString('fr-FR')} MAD à régler</p>
      <p className="whitespace-pre-line">{instructions}</p>
      <p>Indiquez la référence <strong className="select-all">{entry.reference}</strong>. Votre solde change dès que nous confirmons le paiement.</p>
    </div>
  );
}

/** Formulaire de rechargement, commun au mécanicien et au vendeur. */
export function TopUp({ data, reload }: { data: WalletData; reload: () => Promise<void> }) {
  const [amount, setAmount] = useState('100');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const waiting = data.entries.find((e) => e.kind === 'top_up' && e.status === 'pending');
  if (waiting) return <TopUpInstructions entry={waiting} instructions={data.instructions} />;
  if (!data.instructions) return <p className="text-sm text-slate-500">Le rechargement ouvre bientôt.</p>;
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try { await askWallet('top_up', Math.round(Number(amount) * 100), 'Virement ou espèces'); await reload(); }
    catch (x: any) { setError(x.message); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={send} className="space-y-2">
      <label className="block text-sm font-medium text-slate-700">Montant à recharger (MAD)
        <span className="mt-1 flex gap-2"><input type="number" min={10} max={50000} required value={amount} onChange={(e) => setAmount(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2.5" />
          <button disabled={busy} className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">Recharger</button></span>
      </label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </form>
  );
}
