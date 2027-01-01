// Demandes, offres et interventions : API réelle en production, magasin local en démo.
import { useEffect, useState } from 'react';
import { IS_DEMO } from '../shared/runtime';
import { portalApi, getPortalSession } from '../shared/apiClient';
import { splitPosition } from '../shared/MapPicker';
import { mockCategories } from '../shared/unifiedMockData';
import * as store from './ifixStore';
import type { AcceptedJob, JobContact, MarketplaceRequest, ProviderOffer, RequestStatus } from './ifixStore';

const M = '/api/v1/marketplace';
type Result<T = {}> = { ok: boolean; error?: string } & Partial<T>;

export const SERVICE_CATEGORIES = [
  { id: '1', name: 'Batterie et électricité', icon: '🔋' },
  { id: '2', name: 'Vidange, entretien, diagnostic', icon: '🛢️' },
  { id: '3', name: 'Freins', icon: '🔧' },
  { id: '4', name: 'Pneus', icon: '🛞' },
  { id: '9', name: 'Inspection avant achat', icon: '🔍' },
];

export function categoryLabel(id: string): string {
  return SERVICE_CATEGORIES.find((c) => c.id === id)?.name
    ?? mockCategories.find((c) => c.id === id)?.name_fr ?? 'Service';
}

const REQ_STATUS: Record<string, RequestStatus> = {
  open: 'open', offers_received: 'offered', accepted: 'accepted',
  cancelled: 'cancelled', expired: 'expired', closed: 'cancelled',
};
const OFFER_STATUS: Record<string, ProviderOffer['status']> = {
  pending: 'active', accepted: 'accepted', rejected: 'rejected', withdrawn: 'withdrawn',
};
const jobStatus = (s: string): AcceptedJob['status'] =>
  s === 'completed' || s === 'auto_closed' ? 'completed'
    : s === 'cancelled' ? 'cancelled'
      : s === 'pending' || s === 'accepted' ? 'scheduled' : 'in_progress';

function toRequest(r: any, me: string, asProvider: boolean): MarketplaceRequest {
  const status = r.job && jobStatus(r.job.status) === 'completed' ? 'completed' : REQ_STATUS[r.status] ?? 'open';
  return {
    id: String(r.id), customer_id: asProvider ? '' : me, customer_name: '',
    vehicle_summary: r.vehicle_summary || 'Véhicule non précisé',
    category_id: String(r.category_id ?? ''), category_label: categoryLabel(String(r.category_id ?? '')),
    description: r.description, urgency: r.urgency || 'normal',
    preferred_time: r.preferred_time || 'Dès que possible',
    location: splitPosition(asProvider ? r.address_masked : r.address).text,
    service_mode: r.service_mode || 'at_garage',
    budget: r.proposed_price ? r.proposed_price / 100 : null,
    status, accepts_offers: status === 'open' || status === 'offered',
    eligible_provider_ids: asProvider ? [me] : String(r.eligible_provider_ids || '').split(',').filter(Boolean),
    offer_count: r.offer_count ?? 0, accepted_offer_id: null,
    ai_session_id: r.ai_session_id ? String(r.ai_session_id) : null, source: r.source || 'customer',
    created_at: r.created_at, expires_at: r.expires_at,
  };
}

function toOffer(o: any, providerId: string): ProviderOffer {
  return {
    id: String(o.id), request_id: String(o.request_id), provider_id: providerId,
    provider_name: o.provider.name, price: o.price / 100, message: o.message || '',
    availability: o.estimated_arrival != null ? `Dans ${o.estimated_arrival} min` : 'À convenir',
    eta_min: o.estimated_arrival, warranty_days: 0, includes_parts: o.includes_parts,
    rating: o.provider.rating, jobs_done: o.provider.jobs_completed, verified: o.provider.verified,
    status: OFFER_STATUS[o.status] ?? 'expired', created_at: o.created_at,
  };
}

function toJob(j: any, customerId: string, providerId: string): AcceptedJob {
  return {
    id: String(j.id), request_id: String(j.request_id), offer_id: '',
    customer_id: customerId, provider_id: providerId, agreed_price: j.agreed_price / 100,
    status: jobStatus(j.status), created_at: j.created_at, reviewed: j.reviewed,
    contact: j.contact as JobContact, description: j.description, vehicle_summary: j.vehicle_summary,
  };
}

export async function refreshMarket(): Promise<void> {
  const s = getPortalSession();
  if (IS_DEMO || !s) return;
  const me = String(s.user.id);
  if (s.user.role === 'mechanic') {
    const [inbox, offers, jobs] = await Promise.all([
      portalApi(`${M}/providers/inbox`), portalApi(`${M}/provider/offers`), portalApi(`${M}/provider/jobs`),
    ]);
    store.replaceMarket({
      requests: inbox.requests.map((r: any) => toRequest(r, me, true)),
      offers: offers.offers.map((o: any) => toOffer(o, me)),
      jobs: jobs.jobs.map((j: any) => toJob(j, '', me)),
      notifications: [],
    });
  } else if (s.user.role === 'customer') {
    const { requests } = await portalApi(`${M}/requests/mine`);
    store.replaceMarket({
      requests: requests.map((r: any) => toRequest(r, me, false)),
      offers: requests.flatMap((r: any) => r.offers.map((o: any) => toOffer(o, String(o.provider.id)))),
      jobs: requests.filter((r: any) => r.job).map((r: any) => toJob(r.job, me, '')),
      notifications: [],
    });
  }
}

/** Garde les données à jour tant que l'écran est visible. */
export function useMarketSync(): { loading: boolean; error: string | null; rev: number } {
  const [loading, setLoading] = useState(!IS_DEMO);
  const [error, setError] = useState<string | null>(null);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    let alive = true;
    const unsubscribe = store.subscribeMarket(() => setRev((n) => n + 1));
    const load = async () => {
      if (document.hidden) return;
      try { await refreshMarket(); if (alive) setError(null); }
      catch (e: any) { if (alive) setError(e.message || 'Chargement impossible'); }
      finally { if (alive) setLoading(false); }
    };
    load();
    const timer = IS_DEMO ? undefined : window.setInterval(load, 10_000);
    return () => { alive = false; unsubscribe(); window.clearInterval(timer); };
  }, []);
  return { loading, error, rev };
}

async function call<T>(fn: () => Promise<T>): Promise<Result<T>> {
  let data: T;
  try { data = await fn(); }
  catch (e: any) { return { ok: false, error: e.message || 'Une erreur est survenue.' } as Result<T>; }
  // L'action a réussi : un échec de rafraîchissement ne doit pas la faire passer pour un échec.
  await refreshMarket().catch(() => undefined);
  return { ...(data as any), ok: true };
}

export async function createRequest(
  input: Parameters<typeof store.createRequest>[0] & { vehicle_type?: string },
): Promise<Result<{ request: { id: string } }>> {
  if (IS_DEMO) return store.createRequest({ ...input, location: splitPosition(input.location).text });
  return call(async () => {
    const res = await portalApi(`${M}/requests`, { method: 'POST', body: {
      category_id: input.category_id, description: input.description.trim(),
      vehicle_type: input.vehicle_type || 'car', vehicle_summary: input.vehicle_summary,
      urgency: input.urgency, preferred_time: input.preferred_time,
      service_mode: input.service_mode, location: input.location,
      proposed_price: input.budget ? Math.round(input.budget * 100) : null,
    } });
    return { request: { id: String(res.request.id) } };
  });
}

export async function submitOffer(input: Parameters<typeof store.submitOffer>[0]): Promise<Result> {
  if (IS_DEMO) return store.submitOffer(input);
  return call(() => portalApi(`${M}/offers`, { method: 'POST', body: {
    request_id: Number(input.request_id), price: Math.round(input.price * 100),
    message: `${input.message.trim()}\nDisponibilité : ${input.availability}`,
    estimated_arrival: input.eta_min ?? null, includes_parts: input.includes_parts,
  } }));
}

export async function acceptOffer(offerId: string, customerId: string): Promise<Result> {
  if (IS_DEMO) return store.acceptOffer(offerId, customerId);
  return call(() => portalApi(`${M}/offers/accept`, { method: 'POST', body: { offer_id: Number(offerId) } }));
}

export async function cancelRequest(requestId: string, customerId: string): Promise<Result> {
  if (IS_DEMO) return store.cancelRequest(requestId, customerId);
  return call(() => portalApi(`${M}/requests/cancel`, { method: 'POST', body: { request_id: Number(requestId) } }));
}

export async function withdrawOffer(offerId: string, providerId: string): Promise<Result> {
  if (IS_DEMO) return store.withdrawOffer(offerId, providerId);
  return call(() => portalApi(`${M}/offers/${offerId}/withdraw`, { method: 'POST' }));
}

export const startJob = (id: string): Promise<Result> =>
  call(() => portalApi(`/api/v1/jobs/${id}/status?new_status=in_progress`, { method: 'PUT' }));

export const closeJob = (id: string, amountMad: number): Promise<Result> =>
  call(() => portalApi(`/api/v1/jobs/${id}/close?final_amount=${Math.round(amountMad * 100)}`, { method: 'POST', body: {} }));

export const reviewJob = (id: string, rating: number, comment: string): Promise<Result> =>
  call(() => portalApi(`${M}/jobs/${id}/review`, { method: 'POST', body: { rating, comment: comment.trim() || null } }));
