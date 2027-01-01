import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card } from '../shared/components';
import { portalApi } from '../shared/apiClient';
import { useApp } from '../shared/context';
import { cents, Err, Field, mad, Page, useAction, useLoad } from './ui';

export function ProSetup() {
  const { user, setUser } = useApp();
  const navigate = useNavigate();
  const [f, setF] = useState({ name: '', city: 'Casablanca', address: '', bio: '' });
  const [exists, setExists] = useState(false);
  const act = useAction();
  useEffect(() => {
    portalApi('/api/v1/pro/me').then((p) => { setF({ name: p.name, city: p.city || '', address: p.address || '', bio: p.bio || '' }); setExists(true); }).catch(() => {});
  }, []);
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const seller = user?.role === 'seller';
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void act.run(async () => {
      await portalApi('/api/v1/pro/me', { method: 'PUT', body: { ...f, bio: f.bio || null } });
      if (user) setUser({ ...user, full_name: user.full_name || f.name });
      navigate(seller ? '/seller/portal' : '/tuner/portal');
    });
  };
  return (
    <Page>
      <Card className="p-5">
        <form onSubmit={save} className="space-y-4">
          <h2 className="text-lg font-semibold">{seller ? 'Votre boutique' : 'Votre atelier'}</h2>
          <Field label="Nom" value={f.name} onChange={set('name')} required minLength={2} maxLength={120} />
          <Field label="Ville" value={f.city} onChange={set('city')} required minLength={2} maxLength={100} />
          <Field label="Adresse" value={f.address} onChange={set('address')} required minLength={3} maxLength={300} />
          <Field label="Présentation" value={f.bio} onChange={set('bio')} rows={3} maxLength={1000} />
          <Err error={act.error} />
          <Button type="submit" fullWidth loading={act.busy}>{exists ? 'Enregistrer' : 'Envoyer mon inscription'}</Button>
        </form>
      </Card>
    </Page>
  );
}

/** Validation en cours et solde. Renvoie vers l'inscription si le profil manque. */
export function ProStatus() {
  const { user } = useApp();
  const navigate = useNavigate();
  const me = useLoad('/api/v1/pro/me', 30_000);
  useEffect(() => { if (me.error?.status === 404) navigate(`/${user?.role}/profile-setup`, { replace: true }); }, [me.error, navigate, user?.role]);
  if (!me.data) return null;
  const { approved, wallet_balance: balance } = me.data;
  return (
    <>
      {!approved && <Card className="border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><strong>Profil en cours de vérification.</strong> Préparez votre espace : les clients vous verront dès la validation.</Card>}
      {balance !== 0 && <p className="text-sm text-slate-600">{balance < 0 ? `Commissions dues à TomoBily : ${mad(-balance)}` : `Solde en votre faveur : ${mad(balance)}`}</p>}
    </>
  );
}

export const CATEGORY: [string, string][] = [['ecu_tuning', 'Reprogrammation'], ['performance', 'Performance'], ['suspension', 'Suspension'], ['exhaust', 'Échappement'], ['brakes', 'Freinage'],
  ['wheels_tires', 'Jantes et pneus'], ['styling', 'Esthétique'], ['lighting', 'Éclairage'], ['electronics', 'Électronique'], ['diagnostics', 'Diagnostic'], ['dyno', 'Banc de puissance'], ['other', 'Autre']];
export const STEP: Record<string, string> = { awaiting_approval: 'Devis envoyé', approved: 'Devis accepté', parts_ordered: 'Pièces commandées', work_in_progress: 'Travaux en cours', quality_checks: 'Contrôle', customer_handover: 'Voiture prête', completed: 'Terminé', cancelled: 'Annulé' };
export const REQUEST: Record<string, string> = { available: 'Sans devis', quoted: 'Devis envoyé', in_progress: 'En cours', completed: 'Terminé', cancelled: 'Annulée', declined: 'Refusée' };

/** Devis ou rendez-vous envoyé au client, depuis les écrans du préparateur. */
export function TunerForm({ kind, requestId, done, cancel }: { kind: 'quote' | 'rdv'; requestId: number; done: () => void; cancel: () => void }) {
  const [f, setF] = useState({ title: '', description: '', amount: '', days: '3', at: '', minutes: '60' });
  const act = useAction();
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  return (
    <form className="mt-4 space-y-3 border-t border-slate-200 pt-4" onSubmit={(e) => { e.preventDefault(); void act.run(async () => {
      if (kind === 'quote') await portalApi(`/api/v1/tuner/requests/${requestId}/quote`, { method: 'POST', body: { title: f.title, description: f.description, amount: cents(f.amount), days: Number(f.days) } });
      else await portalApi('/api/v1/tuner/appointments', { method: 'POST', body: { request_id: requestId, title: f.title, at: new Date(f.at).toISOString(), minutes: Number(f.minutes) } });
      done();
    }); }}>
      <Field label={kind === 'rdv' ? 'Objet du rendez-vous' : 'Titre du devis'} value={f.title} onChange={set('title')} required minLength={3} maxLength={200} />
      {kind === 'quote' ? <>
        <Field label="Travaux prévus" value={f.description} onChange={set('description')} rows={3} required maxLength={3000} hint="10 caractères au minimum" />
        <div className="grid grid-cols-2 gap-3"><Field label="Prix total (MAD)" value={f.amount} onChange={set('amount')} required inputMode="decimal" pattern="\d+([.,]\d{1,2})?" /><Field label="Délai (jours)" value={f.days} onChange={set('days')} required type="number" min={1} max={365} /></div>
      </> : <div className="grid grid-cols-2 gap-3"><Field label="Date et heure" value={f.at} onChange={set('at')} type="datetime-local" required /><Field label="Durée (minutes)" value={f.minutes} onChange={set('minutes')} type="number" min={15} max={600} required /></div>}
      <Err error={act.error} />
      <div className="flex gap-2"><Button size="sm" type="submit" loading={act.busy}>Envoyer</Button><Button size="sm" type="button" variant="ghost" onClick={cancel}>Annuler</Button></div>
    </form>
  );
}
