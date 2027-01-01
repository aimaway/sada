import { useNavigate } from 'react-router-dom';
import { IS_DEMO } from '../shared/runtime';
import { useRemote } from '../shared/section';

export interface PlanCard { id: string; name: string; price: number; color: string; icon: string; benefits: string[]; current: boolean; popular?: boolean }

/**
 * Cartes d'abonnement d'origine, avec les vrais prix et droits hors démo.
 * Seuls les avantages que le serveur applique sont affichés.
 */
export function usePlanCards(cards: PlanCard[], freeBenefits: string[]) {
  const navigate = useNavigate();
  const packs = useRemote<any>('/api/v1/packs', null, (r) => r);
  const wallet = useRemote<any>('/api/v1/me/wallet', null, (r) => r);
  const subscribe = (card: PlanCard) => { if (!IS_DEMO) navigate(`/packs?choisir=${card.id}`); };
  if (IS_DEMO) return { cards, rate: null as string | null, currentName: null as string | null, subscribe, error: null as string | null };
  const active = packs.data?.active;
  const rate = wallet.data ? `${wallet.data.rate ?? 0} %` : '…';
  const style = (name: string) => cards.find((c) => c.name === name) ?? cards[1];
  const live: PlanCard[] = packs.data ? [
    { ...cards[0], benefits: freeBenefits, current: !active },
    ...packs.data.plans.map((p: any) => ({ ...style(p.name), id: p.slug, name: p.name, price: p.price / 100, benefits: p.features, current: active?.slug === p.slug })),
  ] : [];
  return { cards: live, rate, currentName: active?.name ?? cards[0].name, subscribe, error: packs.error };
}
