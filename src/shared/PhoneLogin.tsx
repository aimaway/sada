import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Wrench } from 'lucide-react';
import { useApp } from './context';
import { Button } from './components';
import { portalApi, setPortalSession } from './apiClient';
import { Turnstile, TURNSTILE_ON } from './Turnstile';

const TITLE = { customer: 'Connexion', mechanic: 'Espace mécanicien', seller: 'Espace vendeur', tuner: 'Espace préparateur' };
// Où vérifier le profil du professionnel, et son écran d'accueil.
const PRO = {
  mechanic: ['/api/v1/marketplace/provider/me', '/mechanic/home'],
  seller: ['/api/v1/pro/me', '/seller/portal'],
  tuner: ['/api/v1/pro/me', '/tuner/portal'],
} as const;

/** Connexion par SMS, branchée sur /api/v1/auth/otp. */
export function PhoneLogin({ role }: { role: keyof typeof TITLE }) {
  const { setUser } = useApp();
  const navigate = useNavigate();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'phone' | 'code' | 'totp'>('phone');
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  // Renvoyé par l'API en test uniquement : elle refuse de démarrer ainsi en production.
  const [devCode, setDevCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = (fn: () => Promise<void>) => async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true); setError(null);
    try { await fn(); } catch (err: any) { setError(err.message || 'Connexion impossible.'); }
    // Un jeton anti-robot ne sert qu'une fois : le widget en redemande un.
    finally { setBusy(false); setCaptcha(null); setRound((n) => n + 1); }
  };

  const open = async (res: any) => {
    const u = res.user;
    setPortalSession({ user: { id: String(u.id), full_name: u.full_name, role: u.role } });
    setUser({ id: String(u.id), phone: u.phone, role: u.role, full_name: u.full_name, status: 'active', language: 'fr', created_at: new Date().toISOString() });
    if (role === 'customer') { navigate(u.full_name ? '/customer/home' : '/customer/profile-setup'); return; }
    const [profile, home] = PRO[role];
    try { await portalApi(profile); navigate(home); }
    catch (e: any) { if (e.status === 404) navigate(`/${role}/profile-setup`); else throw e; }
  };

  const send = run(async () => {
    const res = await portalApi('/api/v1/auth/otp/request', { method: 'POST', body: { phone, role, captcha_token: captcha } });
    setDevCode(res.dev_code ?? null);
    setCode(''); setStep('code');
  });
  const verify = run(async () => {
    const res = await portalApi('/api/v1/auth/otp/verify', { method: 'POST', body: { phone, role, code } });
    if (!res.requires_2fa) return open(res);
    setCode(''); setStep('totp');
  });
  const verifyTotp = run(async () => {
    await open(await portalApi('/api/v1/auth/2fa/challenge', { method: 'POST', body: { code } }));
  });

  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-50 to-white flex flex-col items-center justify-center px-6">
      <div className="w-16 h-16 bg-emerald-600 rounded-2xl flex items-center justify-center mb-6 shadow-lg">
        <Wrench className="w-8 h-8 text-white" />
      </div>
      <h1 className="text-2xl font-bold text-slate-800 mb-4">{TITLE[role]}</h1>
      <form onSubmit={step === 'phone' ? send : step === 'code' ? verify : verifyTotp} className="w-full max-w-sm space-y-4">
        {step === 'phone' ? (
          <label className="block text-sm font-medium text-slate-700">Numéro de mobile
            <span className="mt-1.5 flex gap-2">
              <span className="px-3 py-2.5 bg-slate-100 rounded-xl">+212</span>
              <input type="tel" autoComplete="tel-national" required value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                placeholder="6XX XXX XXX" maxLength={10} className="flex-1 min-w-0 px-4 py-2.5 border border-slate-300 rounded-xl" />
            </span>
          </label>
        ) : (
          <label className="block text-sm font-medium text-slate-700">
            {step === 'code' ? `Code reçu par SMS au ${phone}` : "Code de votre application d'authentification"}
            <input type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus required value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} maxLength={6}
              className="mt-1.5 w-full px-4 py-3 border border-slate-300 rounded-xl text-center text-2xl tracking-widest font-mono" />
          </label>
        )}
        {step !== 'totp' && <Turnstile key={round} onToken={setCaptcha} />}
        {step === 'code' && devCode && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">Serveur de test, aucun SMS envoyé. Code : <strong className="select-all">{devCode}</strong></p>}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <Button fullWidth size="lg" type="submit" disabled={busy || (step === 'phone' ? phone.length < 9 || (TURNSTILE_ON && !captcha) : code.length !== 6)}>
          {busy ? 'Patientez…' : step === 'phone' ? 'Recevoir le code' : 'Se connecter'}
        </Button>
        {step === 'code' && (
          <div className="flex justify-between text-sm">
            <button type="button" onClick={() => { setStep('phone'); setError(null); }} className="text-emerald-700 font-medium">Changer de numéro</button>
            <button type="button" onClick={() => send()} disabled={busy || (TURNSTILE_ON && !captcha)} className="text-emerald-700 font-medium">Renvoyer le code</button>
          </div>
        )}
      </form>
    </div>
  );
}
