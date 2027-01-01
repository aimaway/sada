import { useCallback, useEffect, useState } from 'react';
import { portalApi } from './apiClient';
import { IS_DEMO } from './runtime';

// Shared localStorage-backed store for the Seller & Tuner portals.
// This replaces the "TODO: fetch real data from API" mocks with a simple
// client-side persistence layer until the backend endpoints are wired in.

export type OrderStatus = 'pending' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled';

export interface SellerProduct {
  id: number;
  name: string;
  sku: string;
  price: number; // cents
  stock: number;
  status: 'active' | 'draft' | 'inactive';
  category: string;
  image?: string | null;
}

export interface SellerOrderLine {
  productName: string;
  qty: number;
  unitPrice: number; // cents
}

export interface SellerOrder {
  id: number;
  orderNumber: string;
  customerName: string;
  total: number; // cents
  status: OrderStatus;
  date: string;
  items: SellerOrderLine[];
  address?: { mode?: string; full_name?: string; phone?: string; address_line?: string; city?: string };
  notes?: string | null;
}

export interface Appointment {
  id: number;
  vehicle: string;
  service: string;
  date: string;
  time: string;
  customerName: string;
  status: 'scheduled' | 'confirmed' | 'completed' | 'cancelled';
}

export interface TunerProject {
  id: number;
  vehicle: string;
  projectType: string;
  status: 'quote' | 'accepted' | 'work_in_progress' | 'quality_check' | 'completed';
  nextAppointment: string;
  budget: number; // cents
  progress: number; // 0-100
  customerName: string;
  /** Hors démo : étape exacte de l'API, demande liée et téléphone du client. */
  step?: string;
  requestId?: number;
  phone?: string;
}

export interface TunerRequest {
  id: number;
  customerName: string;
  vehicle: string;
  service: string;
  budget: number; // cents
  city: string;
  date: string;
  message: string;
  status: 'new' | 'quoted' | 'accepted' | 'declined';
  phone?: string;
  /** Adressée à ce préparateur, et non ouverte à tous. */
  direct?: boolean;
}

export function loadState<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function saveState<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage unavailable (private mode etc.) – keep working in memory only
  }
}

export const formatMoney = (value: number) =>
  new Intl.NumberFormat('fr-MA', {
    style: 'currency',
    currency: 'MAD',
    maximumFractionDigits: 0,
  }).format(value / 100);

// ---------- Seed data ----------

export const seedSellerProducts: SellerProduct[] = [
  { id: 1, name: 'Batterie Bosch S4 60Ah', sku: 'BAT-BOSCH-S4-60', price: 85000, stock: 15, status: 'active', category: 'Batteries' },
  { id: 2, name: 'Huile moteur Total 5W-30 5L', sku: 'OIL-TOTAL-5W30-5L', price: 32000, stock: 45, status: 'active', category: 'Huiles' },
  { id: 3, name: 'Filtre à huile Mann W712/75', sku: 'FIL-MANN-W712', price: 6500, stock: 3, status: 'active', category: 'Filtres' },
  { id: 4, name: 'Plaquettes de frein Brembo', sku: 'FRE-BREMBO-P85', price: 45000, stock: 0, status: 'active', category: 'Freins' },
  { id: 5, name: 'Kit distribution Gates', sku: 'DIS-GATES-K01', price: 125000, stock: 8, status: 'draft', category: 'Distribution' },
];

export const seedSellerOrders: SellerOrder[] = [
  {
    id: 1, orderNumber: 'CMD-2024-001', customerName: 'Amine Khalid', total: 35000, status: 'pending', date: '2024-03-15',
    items: [{ productName: 'Filtre à huile Mann W712/75', qty: 2, unitPrice: 6500 }, { productName: 'Huile moteur Total 5W-30 5L', qty: 1, unitPrice: 22000 }],
  },
  {
    id: 2, orderNumber: 'CMD-2024-002', customerName: 'Sara Mansouri', total: 48000, status: 'processing', date: '2024-03-14',
    items: [{ productName: 'Batterie Bosch S4 60Ah', qty: 1, unitPrice: 48000 }],
  },
  {
    id: 3, orderNumber: 'CMD-2024-003', customerName: 'Youssef Rachidi', total: 12500, status: 'shipped', date: '2024-03-13',
    items: [{ productName: 'Filtre à huile Mann W712/75', qty: 1, unitPrice: 6500 }, { productName: 'Filtre à air Bosch', qty: 1, unitPrice: 6000 }],
  },
  {
    id: 4, orderNumber: 'CMD-2024-004', customerName: 'Fatima Zahra', total: 67000, status: 'delivered', date: '2024-03-12',
    items: [{ productName: 'Kit distribution Gates', qty: 1, unitPrice: 67000 }],
  },
];

export const seedTunerAppointments: Appointment[] = [
  { id: 1, vehicle: 'Golf GTI 2019', service: 'Reprogrammation ECU', date: '2024-03-16', time: '10:00', customerName: 'Mohamed K.', status: 'confirmed' },
  { id: 2, vehicle: 'Clio RS 2018', service: 'Échappement sport', date: '2024-03-17', time: '14:30', customerName: 'Youssef B.', status: 'scheduled' },
  { id: 3, vehicle: 'Audi A4 2021', service: 'Diagnostic complet', date: '2024-03-18', time: '09:00', customerName: 'Karim L.', status: 'scheduled' },
];

export const seedTunerProjects: TunerProject[] = [
  { id: 1, vehicle: 'BMW M3 2020', projectType: 'Stage 2 Tuning', status: 'work_in_progress', nextAppointment: '2024-03-18 14:00', budget: 850000, progress: 60, customerName: 'Anas F.' },
  { id: 2, vehicle: 'Golf R 2021', projectType: 'Stage 1 + Admission', status: 'accepted', nextAppointment: '2024-03-20 09:30', budget: 450000, progress: 15, customerName: 'Sofia E.' },
  { id: 3, vehicle: 'Megane RS 2019', projectType: 'Ligne échappement', status: 'quality_check', nextAppointment: '2024-03-19 11:00', budget: 280000, progress: 90, customerName: 'Omar T.' },
  { id: 4, vehicle: 'Audi S3 2022', projectType: 'Stage 2 + Intercooler', status: 'completed', nextAppointment: '2024-03-10 10:00', budget: 950000, progress: 100, customerName: 'Leila B.' },
];

export const seedTunerRequests: TunerRequest[] = [
  { id: 1, customerName: 'Hamza A.', vehicle: 'Peugeot 308 GTi 2020', service: 'Stage 1', budget: 300000, city: 'Casablanca', date: '2024-03-15', message: 'Bonjour, je souhaite un Stage 1 avec gain de puissance équilibré pour un usage quotidien.', status: 'new' },
  { id: 2, customerName: 'Nadia R.', vehicle: 'Renault Clio RS 2017', service: 'Échappement + Stage 1', budget: 450000, city: 'Rabat', date: '2024-03-14', message: 'Intérêt pour une ligne inox et reprogrammation associée.', status: 'new' },
  { id: 3, customerName: 'Karim L.', vehicle: 'BMW 330i 2019', service: 'Diagnostic + Stage 1', budget: 350000, city: 'Marrakech', date: '2024-03-13', message: 'Voyant moteur allumé, diagnostic puis optimisation si possible.', status: 'quoted' },
  { id: 4, customerName: 'Mehdi S.', vehicle: 'Golf GTI Clubsport 2021', service: 'Stage 2', budget: 700000, city: 'Casablanca', date: '2024-03-12', message: 'Projet Stage 2 complet avec downpipe sport.', status: 'accepted' },
];

// ---------- Données réelles (hors démo) ----------

/** Montant en texte dans la fourchette de prix d'un stage, en centimes. */
export const firstPrice = (text: string): number | null => {
  const m = /\d[\d\s.]*/.exec(text);
  const n = m ? Number(m[0].replace(/[\s.]/g, '')) : NaN;
  return Number.isFinite(n) && n > 0 ? n * 100 : null;
};

const STEP_TO_STATUS: Record<string, TunerProject['status']> = {
  awaiting_approval: 'accepted', parts_ordered: 'accepted', work_in_progress: 'work_in_progress',
  quality_checks: 'quality_check', customer_handover: 'quality_check', completed: 'completed',
};
const PROGRESS: Record<string, number> = { awaiting_approval: 10, parts_ordered: 25, work_in_progress: 50, quality_checks: 75, customer_handover: 90, completed: 100 };
const REQUEST_STATUS: Record<string, TunerRequest['status']> = { available: 'new', quoted: 'quoted', in_progress: 'accepted', completed: 'accepted', declined: 'declined', cancelled: 'declined' };
/** Étape suivante d'un projet, telle que l'API l'attend. */
export const NEXT_STEP: Record<string, string> = {
  awaiting_approval: 'work_in_progress', parts_ordered: 'work_in_progress', work_in_progress: 'quality_checks', quality_checks: 'customer_handover', customer_handover: 'completed',
};

const iso = (d: string) => (/Z|[+-]\d\d:\d\d$/.test(d) ? d : `${d}Z`);

async function fetchPortal(key: string): Promise<any> {
  if (key === 'seller.products') {
    const [r, categories] = await Promise.all([portalApi('/api/v1/seller/products?page_size=100'), portalApi('/api/v1/seller/categories')]);
    const name = (id: number) => categories.find((c: any) => c.id === id)?.name ?? 'Divers';
    return r.products.filter((p: any) => p.status !== 'archived').map((p: any) => ({
      id: p.id, name: p.name, sku: p.sku, price: p.price, stock: p.stock_quantity, status: p.status, category: name(p.category_id), image: p.main_image }));
  }
  if (key === 'seller.orders') {
    const r = await portalApi('/api/v1/seller/orders?page_size=100');
    return r.orders.map((o: any) => ({
      id: o.id, orderNumber: o.order_number, customerName: o.shipping_address.mode === 'pickup' ? 'Retrait sur place' : o.shipping_address.full_name,
      total: o.total, status: o.status, date: iso(o.created_at), address: o.shipping_address, notes: o.customer_notes,
      items: o.items.map((i: any) => ({ productName: i.product_name, qty: i.quantity, unitPrice: i.unit_price })) }));
  }
  if (key === 'tuner.appointments') {
    const r = await portalApi('/api/v1/tuner/appointments');
    return r.items.map((a: any) => {
      const d = new Date(iso(a.at));
      return { id: a.id, vehicle: a.vehicle, service: a.title, date: d.toISOString(), time: d.toLocaleTimeString('fr-MA', { hour: '2-digit', minute: '2-digit' }), customerName: a.customer, status: a.status };
    });
  }
  const r = await portalApi('/api/v1/tuner/requests');
  if (key === 'tuner.requests') {
    return [...r.mine, ...r.open].map((x: any) => ({
      id: x.id, customerName: x.customer?.name ?? 'Client', phone: x.customer?.phone, vehicle: x.vehicle, service: x.service ?? 'Projet libre', budget: x.budget ?? 0,
      city: x.city ?? 'Ville non précisée', date: iso(x.created_at), message: x.wishes, status: REQUEST_STATUS[x.status] ?? 'declined', direct: !!x.service_id }));
  }
  const appointments: Appointment[] = await fetchPortal('tuner.appointments');
  const upcoming = (vehicle: string) => appointments.filter((a) => a.vehicle === vehicle && ['scheduled', 'confirmed'].includes(a.status) && new Date(a.date) > new Date()).sort((a, b) => a.date.localeCompare(b.date))[0]?.date ?? '';
  return r.mine.filter((x: any) => x.project && x.project.approved != null).map((x: any) => ({
    id: x.project.id, requestId: x.id, vehicle: x.vehicle, projectType: x.project.title, status: STEP_TO_STATUS[x.project.status] ?? 'accepted', step: x.project.status,
    nextAppointment: upcoming(x.vehicle), budget: x.project.final ?? x.project.approved, progress: PROGRESS[x.project.status] ?? 10, customerName: x.customer?.name ?? 'Client', phone: x.customer?.phone }));
}

/** Liste d'un écran vendeur ou préparateur : exemples en démo, API sinon. */
export function usePortal<T>(key: string, seed: T[]): { rows: T[]; loading: boolean; error: string | null; set: (rows: T[]) => void; act: (fn: () => Promise<unknown>) => Promise<boolean> } {
  const [rows, setRows] = useState<T[]>(() => (IS_DEMO ? loadState(key, seed) : []));
  const [loading, setLoading] = useState(!IS_DEMO);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (IS_DEMO) return;
    try { setRows(await fetchPortal(key)); setError(null); } catch (e: any) { setError(e.message); } finally { setLoading(false); }
  }, [key]);
  useEffect(() => {
    void reload();
    const t = IS_DEMO ? undefined : setInterval(() => { if (!document.hidden) void reload(); }, 30_000);
    return () => clearInterval(t);
  }, [reload]);
  const set = (next: T[]) => { setRows(next); if (IS_DEMO) saveState(key, next); };
  const act = async (fn: () => Promise<unknown>) => {
    try { await fn(); setError(null); await reload(); return true; } catch (e: any) { setError(e.message); return false; }
  };
  return { rows, loading, error, set, act };
}
