import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Bell, CheckCircle, Clock, DollarSign, MapPin, Power, PowerOff } from 'lucide-react';
import { portalApi } from '../shared/apiClient';
import { useApp } from '../shared/context';
import { useSection } from '../shared/section';
import { ProviderJobCard } from '../ifix/JobCards';
import { jobsForProvider, listVisibleRequestsForProvider } from '../ifix/ifixStore';
import { categoryLabel, SERVICE_CATEGORIES, useMarketSync } from '../ifix/marketApi';
import { AREA, useActivity } from './mechanicData';
import { Empty, mad } from './ui';

const icon = (id: string) => SERVICE_CATEGORIES.find((c) => c.id === id)?.icon ?? '🔧';
const since = (iso: string) => Math.max(0, Math.round((Date.now() - new Date(/Z|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`).getTime()) / 60000));
const Alert = ({ children }: { children: React.ReactNode }) => <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{children}</p>;

/** Renvoie vers l'inscription tant que le profil n'existe pas. */
export function useMechanicProfile() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<any>(null);
  useEffect(() => {
    portalApi('/api/v1/marketplace/provider/me').then(setProfile)
      .catch((e: any) => { if (e.status === 404) navigate('/mechanic/profile-setup', { replace: true }); });
  }, [navigate]);
  return profile;
}

/** Portail Pro : même présentation que l'écran de démonstration, données réelles. */
export function LivePortal() {
  const navigate = useNavigate();
  const { user } = useApp();
  const me = user?.id ?? '';
  const { error } = useMarketSync();
  const profile = useMechanicProfile();
  const stats = useActivity();
  const area = useSection('area', AREA, AREA, true);
  const [tab, setTab] = useState<'live' | 'jobs' | 'stats'>('live');
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const online = area.value.isAvailableNow;
  const all = listVisibleRequestsForProvider(me).filter((r) => r.accepts_offers && !hidden.includes(r.id));
  const requests = urgentOnly ? all.filter((r) => r.urgency === 'urgent') : all;
  const jobs = jobsForProvider(me).filter((j) => j.status === 'scheduled' || j.status === 'in_progress');
  return (
    <div className="min-h-screen bg-slate-50 pb-20">
      <div className="bg-gradient-to-r from-blue-600 to-indigo-600 px-4 py-6 text-white">
        <div className="flex items-center gap-3">
          <h1 className="flex-1 text-lg font-bold">Portail Pro</h1>
          <button onClick={() => area.set({ ...area.value, isAvailableNow: !online })} disabled={!area.ready || area.saving} aria-pressed={online}
            className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium ${online ? 'bg-green-500' : 'bg-slate-500'}`}>{online ? <Power className="h-4 w-4" /> : <PowerOff className="h-4 w-4" />}{online ? 'En ligne' : 'Hors ligne'}</button>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-3 text-center">
          {[[all.length, 'Demandes'], [jobs.length, 'Jobs actifs'], [profile?.rating ? profile.rating : '—', 'Note']].map(([v, l]) => (
            <div key={l} className="rounded-xl bg-white/20 p-3"><p className="text-2xl font-bold">{v}</p><p className="text-xs">{l}</p></div>))}
        </div>
      </div>
      <div role="tablist" className="flex border-b border-slate-200 bg-white">
        {([['live', 'Demandes live', <Bell key="b" className="h-4 w-4" />], ['jobs', 'Mes jobs', <CheckCircle key="c" className="h-4 w-4" />], ['stats', 'Statistiques', <Clock key="k" className="h-4 w-4" />]] as const).map(([id, label, i]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`flex flex-1 items-center justify-center gap-2 border-b-2 py-3 text-sm font-medium ${tab === id ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500'}`}>{i}{label}</button>))}
      </div>
      <div className="mx-auto max-w-3xl space-y-4 p-4">
        {error && <Alert>{error}</Alert>}
        {tab === 'live' && <>
          <div className="flex gap-2">{([[false, 'Toutes'], [true, '🚨 Urgentes']] as const).map(([v, l]) => (
            <button key={l} onClick={() => setUrgentOnly(v)} className={`rounded-full px-4 py-2 text-sm ${urgentOnly === v ? 'bg-blue-600 text-white' : 'border border-slate-200 bg-white text-slate-600'}`}>{l}</button>))}</div>
          {!online && <div className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800"><AlertCircle className="h-5 w-5 shrink-0" /><div><p className="font-medium">Vous êtes hors ligne</p><p>Vous ne recevez plus d'alerte pour les nouvelles demandes.</p></div></div>}
          {profile && !profile.can_receive_requests && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Profil en cours de vérification. Les demandes arrivent dès la validation.</div>}
          {requests.length === 0 ? <Empty>Aucune demande pour le moment.</Empty> : requests.map((r) => (
            <div key={r.id} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-start gap-3"><span className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-2xl">{icon(r.category_id)}</span>
                <div className="min-w-0 flex-1"><p className="flex items-center gap-2 font-semibold text-slate-800">{categoryLabel(r.category_id)}{r.urgency === 'urgent' && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-600">URGENT</span>}</p>
                  <p className="text-sm text-slate-500">{r.vehicle_summary}</p></div></div>
              <p className="whitespace-pre-line text-sm text-slate-600">{r.description}</p>
              <div className="flex flex-wrap gap-4 text-sm text-slate-600"><span className="flex items-center gap-1"><MapPin className="h-4 w-4" />{r.location || 'Adresse après acceptation'}</span>
                <span className="flex items-center gap-1"><DollarSign className="h-4 w-4" />{r.budget ? `${r.budget} MAD` : 'Prix à proposer'}</span><span className="flex items-center gap-1"><Clock className="h-4 w-4" />il y a {since(r.created_at)} min</span></div>
              <div className="flex gap-2"><button onClick={() => navigate(`/mechanic/request/${r.id}`)} className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-sm font-medium text-white">Faire une offre</button>
                <button onClick={() => setHidden([...hidden, r.id])} className="rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-medium text-slate-600">Ignorer</button></div>
            </div>))}
        </>}
        {tab === 'jobs' && (jobs.length ? jobs.map((j) => <ProviderJobCard key={j.id} job={j} />) : <Empty>Aucun job en cours.</Empty>)}
        {tab === 'stats' && <div className="grid grid-cols-2 gap-3">{[['Jobs terminés', stats.jobs_completed], ['Gains', mad(stats.earned)], ['Offres envoyées', stats.offers_sent], ['Offres acceptées', stats.offers_accepted]].map(([l, v]) => (
          <div key={l} className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-sm text-slate-500">{l}</p><p className="mt-1 text-xl font-bold text-slate-800">{v}</p></div>))}</div>}
      </div>
    </div>
  );
}

/** Mes jobs (`current` : seulement l'intervention en cours). */
export function LiveJobs({ current = false }: { current?: boolean }) {
  const navigate = useNavigate();
  const { user } = useApp();
  const { loading, error } = useMarketSync();
  const all = jobsForProvider(user?.id ?? '');
  const jobs = current ? all.filter((j) => j.status === 'in_progress').concat(all.filter((j) => j.status === 'scheduled')).slice(0, 1) : all;
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      {!current && <div className="flex gap-3 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800"><Clock className="h-5 w-5 shrink-0" /><div><p className="font-medium">Clôture automatique après 24 h</p>
        <p>Une intervention démarrée et jamais terminée est clôturée, et la commission est prélevée.</p></div></div>}
      {error && <Alert>{error}</Alert>}
      {jobs.map((j) => <ProviderJobCard key={j.id} job={j} />)}
      {!loading && jobs.length === 0 && <Empty>{current ? 'Aucune intervention en cours.' : 'Aucun job pour le moment.'}</Empty>}
      {current && <button onClick={() => navigate('/mechanic/jobs')} className="text-sm font-medium text-blue-600">Voir tous mes jobs</button>}
    </div>
  );
}
