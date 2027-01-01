import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Shield, Smartphone } from 'lucide-react';
import { Button, Card } from '../shared/components';
import { portalApi } from '../shared/apiClient';
import { useApp } from '../shared/context';
import { Err, Field, Page, Pill, State, useAction, useLoad } from './ui';

export function LiveSecurity() {
  const { user, logout } = useApp();
  const navigate = useNavigate();
  const status = useLoad('/api/v1/auth/2fa/status');
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const act = useAction();
  const on = status.data?.enabled_method === 'totp';
  const confirmCode = (e: React.FormEvent) => {
    e.preventDefault();
    void act.run(async () => {
      if (on) await portalApi('/api/v1/auth/2fa/disable', { method: 'POST', body: { method: 'totp', code } });
      else await portalApi('/api/v1/auth/2fa/totp/verify', { method: 'POST', body: { code } });
      setSecret(null); setCode(''); await status.reload();
    });
  };
  const codeField = <Field label="Code à 6 chiffres" value={code} onChange={(v) => setCode(v.replace(/\D/g, ''))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />;
  return (
    <Page>
      <Card className="space-y-2 p-5 text-sm"><h2 className="flex items-center gap-2 font-semibold"><Shield className="h-5 w-5 text-emerald-600" />Votre compte</h2>
        <p className="flex justify-between"><span className="text-slate-600">Nom</span>{user?.full_name}</p><p className="flex justify-between"><span className="text-slate-600">Téléphone</span>{user?.phone}</p>
        <p className="text-slate-600">Vous vous connectez par code SMS. Aucun mot de passe n'est enregistré.</p></Card>
      <Card className="space-y-3 p-5"><State of={status}>
        <div className="flex items-center justify-between"><h2 className="flex items-center gap-2 font-semibold"><Smartphone className="h-5 w-5 text-emerald-600" />Double authentification</h2><Pill tone={on ? 'emerald' : 'slate'}>{on ? 'Activée' : 'Désactivée'}</Pill></div>
        <p className="text-sm text-slate-600">En plus du SMS, un code de votre application (Google Authenticator, Authy…) est demandé à chaque connexion.</p>
        <Err error={act.error} />
        {on ? <form onSubmit={confirmCode} className="space-y-3">{codeField}<Button type="submit" size="sm" variant="secondary" loading={act.busy} disabled={code.length !== 6}>Désactiver</Button></form>
          : secret ? <form onSubmit={confirmCode} className="space-y-3"><p className="text-sm">Ajoutez cette clé dans votre application, puis saisissez le code affiché. Gardez-la en lieu sûr : sans elle, vous ne pourrez plus vous connecter si vous perdez votre téléphone.</p>
            <p className="select-all break-all rounded-xl bg-slate-100 p-3 font-mono text-sm">{secret}</p>{codeField}<Button type="submit" size="sm" loading={act.busy} disabled={code.length !== 6}>Activer</Button></form>
            : <Button size="sm" loading={act.busy} onClick={() => act.run(async () => setSecret((await portalApi('/api/v1/auth/2fa/totp/enroll', { method: 'POST' })).secret))}>Configurer</Button>}
      </State></Card>
      <Card className="space-y-3 p-5"><h2 className="font-semibold">Appareils connectés</h2><p className="text-sm text-slate-600">Téléphone perdu ou ordinateur partagé ? Fermez la session partout, y compris ici.</p>
        <Button size="sm" variant="secondary" onClick={() => { logout(); navigate('/'); }}>Déconnecter tous les appareils</Button></Card>
    </Page>
  );
}
