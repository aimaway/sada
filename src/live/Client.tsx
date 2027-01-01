import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, FileText, Gauge, Receipt, Wrench } from 'lucide-react';
import { Button, Card, EmptyState } from '../shared/components';
import { useApp } from '../shared/context';
import { useRemote, useSection, utc } from '../shared/section';
import { jobsForCustomer, listRequestsForCustomer } from '../ifix/ifixStore';
import { JobContactCard } from '../ifix/JobCards';
import { useMarketSync } from '../ifix/marketApi';
import { useLoad, mad } from './ui';

export interface Spending { id: string; date: string; amount: number; description: string }
/** Dépenses réelles du client : réparations, commandes, préparations et packs. */
export const useSpending = (demo: Spending[] = []) =>
  useRemote<Spending[]>('/api/v1/me/transactions', demo, (r) => r.items.map((t: any) => ({ ...t, date: utc(t.date) })));
const day = (iso: string) => new Date(iso).toLocaleDateString('fr-FR');
const Problem = ({ children }: { children: React.ReactNode }) => <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{children}</p>;

const STEPS = [['scheduled', 'Accepté', '✅'], ['in_progress', 'En cours', '🔧'], ['completed', 'Terminé', '✨']] as const;

/** Suivi de l'intervention en cours. */
export function LiveTracking() {
  const navigate = useNavigate();
  const { user } = useApp();
  const { loading, error } = useMarketSync();
  const jobs = jobsForCustomer(user?.id ?? '').filter((j) => j.status !== 'cancelled');
  const job = jobs.find((j) => j.status === 'in_progress') ?? jobs.find((j) => j.status === 'scheduled') ?? jobs.find((j) => j.status === 'completed' && !j.reviewed);
  const request = listRequestsForCustomer(user?.id ?? '').find((r) => r.id === job?.request_id);
  const step = STEPS.findIndex(([s]) => s === job?.status);
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      {error && <Problem>{error}</Problem>}
      {!loading && !job && <EmptyState icon="🔧" title="Aucune intervention en cours" description="Acceptez une offre pour suivre l'intervention ici." action={<Button onClick={() => navigate('/customer/offers')}>Voir mes offres</Button>} />}
      {job && <>
        <Card className="p-5"><p className="text-lg font-semibold">{request?.category_label}</p><p className="text-sm text-slate-600">{request?.vehicle_summary}</p>
          <ol className="mt-5 flex items-start">{STEPS.map(([id, label, icon], i) => (
            <li key={id} className="flex flex-1 items-start last:flex-none"><div className="flex w-16 flex-col items-center gap-1 text-center"><span className={`flex h-10 w-10 items-center justify-center rounded-full ${i <= step ? 'bg-emerald-500 text-white' : 'bg-slate-200'}`}>{i < step ? <CheckCircle2 className="h-5 w-5" /> : icon}</span>
              <span className={`text-xs ${i <= step ? 'font-semibold text-emerald-700' : 'text-slate-400'}`}>{label}</span></div>{i < STEPS.length - 1 && <div className={`mt-5 h-1 flex-1 rounded ${i < step ? 'bg-emerald-500' : 'bg-slate-200'}`} />}</li>))}</ol></Card>
        <JobContactCard job={job} />
        <Card className="flex justify-between p-4"><span className="text-slate-600">Prix convenu</span><strong>{job.agreed_price} MAD</strong></Card>
        <p className="text-xs text-slate-500">Vous réglez le professionnel directement, une fois le travail terminé.</p>
      </>}
    </div>
  );
}

const ORDER: Record<string, string> = { pending: 'En attente du vendeur', confirmed: 'Confirmée', processing: 'En préparation', shipped: 'Expédiée', delivered: 'Livrée', cancelled: 'Annulée' };

/** Commandes de pièces et interventions, en cours ou passées. */
export function LiveOrders() {
  const navigate = useNavigate();
  const { user } = useApp();
  const { error } = useMarketSync();
  const [tab, setTab] = React.useState<'active' | 'history'>('active');
  const store = useLoad('/api/v1/store/orders', 30_000);
  const rows = useMemo(() => {
    const requests = listRequestsForCustomer(user?.id ?? '');
    return [
      ...jobsForCustomer(user?.id ?? '').map((j) => ({ id: `j${j.id}`, icon: '🔧', name: requests.find((r) => r.id === j.request_id)?.category_label ?? 'Intervention', who: j.contact?.name ?? '', phone: j.contact?.phone, price: j.agreed_price * 100,
        open: j.status === 'scheduled' || j.status === 'in_progress', state: { scheduled: 'À planifier', in_progress: 'En cours', completed: 'Terminée', cancelled: 'Annulée' }[j.status] as string, date: utc(j.created_at), to: '/customer/tracking' })),
      ...(store.data?.items ?? []).map((o: any) => ({ id: `o${o.id}`, icon: '📦', name: o.items.map((i: any) => `${i.qty} × ${i.name}`).join(', '), who: o.seller?.name ?? '', phone: o.seller?.phone, price: o.total,
        open: !['delivered', 'cancelled'].includes(o.status), state: ORDER[o.status], date: utc(o.created_at), to: '/customer/shop' })),
    ].sort((a, b) => b.date.localeCompare(a.date));
  }, [store.data, user?.id, error]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = rows.filter((r) => r.open === (tab === 'active'));
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      <div role="tablist" className="flex rounded-xl bg-slate-100 p-1">{([['active', 'En cours'], ['history', 'Historique']] as const).map(([id, label]) => (
        <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`flex-1 rounded-lg py-2 text-sm font-medium ${tab === id ? 'bg-white shadow-sm' : 'text-slate-500'}`}>{label} ({rows.filter((r) => r.open === (id === 'active')).length})</button>))}</div>
      {error && <Problem>{error}</Problem>}
      {shown.map((o) => (
        <Card key={o.id} className="flex items-center gap-3 p-4"><span className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-2xl">{o.icon}</span>
          <div className="min-w-0 flex-1"><p className="truncate font-semibold">{o.name}</p><p className="text-xs text-slate-500">{o.who}{o.who && ', '}{day(o.date)}</p>{o.phone && <a href={`tel:${o.phone}`} className="text-xs font-medium text-emerald-700">{o.phone}</a>}</div>
          <div className="text-right"><p className="text-sm font-bold">{mad(o.price)}</p><button onClick={() => navigate(o.to)} className="text-xs font-medium text-emerald-700">{o.state}</button></div></Card>))}
      {shown.length === 0 && <EmptyState icon="📋" title="Rien ici pour le moment" description="Vos interventions et vos commandes de pièces apparaissent ici." />}
    </div>
  );
}

export function LiveHistory() {
  const navigate = useNavigate();
  const { data, error } = useSpending();
  return (
    <div className="mx-auto max-w-2xl space-y-3 p-4">
      {error && <Problem>{error}</Problem>}
      {(data ?? []).map((t) => <Card key={t.id} className="flex justify-between gap-3 p-4"><div><p className="font-medium">{t.description}</p><p className="text-xs text-slate-500">{day(t.date)}</p></div><strong>{mad(t.amount)}</strong></Card>)}
      {data?.length === 0 && <EmptyState icon="📋" title="Aucun historique" description="Vos interventions et achats terminés apparaîtront ici." action={<Button onClick={() => navigate('/customer/new-request')}>Nouvelle demande</Button>} />}
    </div>
  );
}

/** Entretien : rappels calculés depuis le garage, les documents et les dépenses. */
export function LiveMaintenance() {
  const navigate = useNavigate();
  const vehicles = useSection<any[]>('vehicles', [], []);
  const documents = useSection<any[]>('documents', [], []);
  const spending = useSpending();
  const soon = documents.value.map((d) => ({ ...d, days: Math.ceil((new Date(d.expiryDate).getTime() - Date.now()) / 864e5) })).filter((d) => d.days <= 30).sort((a, b) => a.days - b.days);
  const NAMES: Record<string, string> = { permis: 'Permis de conduire', assurance: 'Assurance auto', carte_grise: 'Carte grise', controle_technique: 'Contrôle technique', vignette: 'Vignette' };
  const row = (icon: React.ReactNode, title: string, text: string, to: string, late = false) => (
    <button key={title + text} onClick={() => navigate(to)} className={`flex w-full items-center gap-3 rounded-2xl border p-4 text-left ${late ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-white'}`}>{icon}<span><span className="block font-semibold text-slate-900">{title}</span><span className="text-sm text-slate-600">{text}</span></span></button>);
  return (
    <div className="mx-auto max-w-2xl space-y-3 p-4">
      <h2 className="text-lg font-semibold">Rappels</h2>
      {vehicles.value.filter((v) => v.next_service_km).map((v) => { const left = v.next_service_km - v.mileage; return row(<Gauge className="h-5 w-5 text-emerald-600" />, `${v.make} ${v.model}`, left > 0 ? `Révision dans ${left.toLocaleString('fr-FR')} km` : `Révision dépassée de ${(-left).toLocaleString('fr-FR')} km`, '/customer/new-request', left <= 0); })}
      {soon.map((d) => row(<FileText className="h-5 w-5 text-amber-600" />, NAMES[d.type], d.days >= 0 ? `Expire dans ${d.days} jour(s)` : `Expiré depuis ${-d.days} jour(s)`, '/customer/documents-manage', d.days < 0))}
      {vehicles.ready && documents.ready && !soon.length && !vehicles.value.some((v) => v.next_service_km) && row(<Wrench className="h-5 w-5 text-slate-500" />, 'Aucun rappel', 'Indiquez le kilométrage de la prochaine révision dans votre garage.', '/customer/profile/vehicles')}
      <h2 className="pt-3 text-lg font-semibold">Dépenses</h2>
      {row(<Receipt className="h-5 w-5 text-slate-500" />, mad((spending.data ?? []).reduce((s, t) => s + t.amount, 0)), `${spending.data?.length ?? 0} intervention(s) et achat(s)`, '/customer/history')}
    </div>
  );
}
