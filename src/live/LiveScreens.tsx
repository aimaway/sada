import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { PortalSidebar } from '../components/PortalSidebar';
import { MechanicStoreScreen } from '../components/MechanicStore';
import { Card } from '../shared/components';
import { PhoneLogin } from '../shared/PhoneLogin';
import { portalApi } from '../shared/apiClient';
import { useApp } from '../shared/context';
import { ExpertsScreen, ExpertThreadScreen } from './Experts';
import { IfixScreen } from './Ifix';
import { PacksScreen } from './Packs';
import { PartnersScreen } from './Partners';
import { MechanicPayouts } from '../components/MechanicPayouts';
import { CustomerHelp } from '../components/CustomerHelp';
import { ProSetup } from './Pro';
import { ProWallet } from './ProWallet';
import { LiveSecurity } from './Security';
import { TuningScreen } from './Tuning';
import { date, Empty, Page, State, useLoad } from './ui';

function Notifications() {
  const list = useLoad('/api/v1/notifications', 30_000);
  const [unread, setUnread] = useState<number[] | null>(null);
  useEffect(() => {
    if (!list.data || unread) return;
    setUnread(list.data.items.filter((n: any) => !n.read).map((n: any) => n.id));
    void portalApi('/api/v1/notifications/read', { method: 'POST' }).catch(() => {});
  }, [list.data, unread]);
  return <Page><State of={list}>{list.data?.items.length ? list.data.items.map((n: any) => (
    <Card key={n.id} className={`p-4 ${unread?.includes(n.id) ? 'border-emerald-300' : ''}`}><p className="font-medium">{n.title}</p><p className="text-sm text-slate-600">{n.body}</p><p className="mt-1 text-xs text-slate-400">{date(n.created_at)}</p></Card>)) : <Empty>Aucune notification.</Empty>}</State></Page>;
}

const ALL = ['customer', 'mechanic', 'seller', 'tuner'];
const SCREENS: [RegExp, string, string[], () => React.ReactElement, string?][] = [
  [/^\/seller\/profile-setup$/, 'Profil vendeur', ['seller'], ProSetup],
  [/^\/seller\/settings$/, 'Réglages boutique', ['seller'], ProSetup],
  [/^\/seller\/partnerships$/, 'Partenariats', ['seller'], PartnersScreen],
  [/^\/seller\/wallet$/, 'Portefeuille', ['seller'], ProWallet],
  [/^\/(seller|tuner)\/payouts$/, 'Retraits', ['seller', 'tuner'], () => <MechanicPayouts />],
  [/^\/tuner\/profile-setup$/, 'Profil préparateur', ['tuner'], ProSetup],
  [/^\/customer\/shop$/, 'Boutique Auto', ['customer'], () => <MechanicStoreScreen />],
  [/^\/mechanic\/shop$/, 'Boutique pièces', ['mechanic'], () => <MechanicStoreScreen />],
  [/^\/mechanic\/profile\/security$/, 'Sécurité du compte', ['mechanic'], LiveSecurity, '/mechanic/profile'],
  [/^\/mechanic\/profile\/help$/, "Centre d'aide", ['mechanic'], () => <CustomerHelp />, '/mechanic/profile'],
  [/^\/tuning$/, 'Préparation auto', ['customer'], TuningScreen],
  [/^\/partners$/, 'Partenariats', ['mechanic', 'seller', 'tuner'], PartnersScreen],
  [/^\/packs$/, 'Packs', ALL, PacksScreen],
  [/^\/customer\/ifix$/, 'IFIX AI', ['customer'], IfixScreen],
  [/^\/experts$/, 'Experts', ['customer', 'mechanic'], ExpertsScreen],
  [/^\/experts\/\d+$/, 'Conversation', ['customer', 'mechanic'], ExpertThreadScreen, '/experts'],
  [/^\/notifications$/, 'Notifications', ALL, Notifications],
];

/** Écrans des modules, branchés sur l'API. L'API revérifie le rôle et les droits à chaque appel. */
export function LiveScreens({ path }: { path: string }) {
  const { user } = useApp();
  if (path === '/seller/login') return <PhoneLogin role="seller" />;
  if (path === '/tuner/login') return <PhoneLogin role="tuner" />;
  const screen = SCREENS.find(([r]) => r.test(path));
  if (!screen) return <Navigate to="/" replace />;
  const [, title, roles, Screen, back] = screen;
  if (!user) return <Navigate to="/login" replace />;
  if (!roles.includes(user.role)) return <Navigate to="/" replace />;
  return <PortalSidebar title={title} backRoute={back}><Screen key={path} /></PortalSidebar>;
}
