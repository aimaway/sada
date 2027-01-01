import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card } from '../shared/components';
import { portalApi } from '../shared/apiClient';
import { useApp } from '../shared/context';
import { cents, date, Empty, Err, Field, image, mad, Page, Pill, State, Tabs, useAction, useLoad } from './ui';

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
      navigate(seller ? '/seller' : '/tuner');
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

/** Solde, validation en cours, et renvoi vers l'inscription si le profil manque. */
function useProfile(setup: string) {
  const navigate = useNavigate();
  const me = useLoad('/api/v1/pro/me', 30_000);
  useEffect(() => { if (me.error?.status === 404) navigate(setup, { replace: true }); }, [me.error, navigate, setup]);
  const banner = me.data && (
    <>
      {!me.data.approved && <Card className="border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><strong>Profil en cours de vérification.</strong> Préparez votre espace : les clients vous verront dès la validation.</Card>}
      {me.data.wallet_balance !== 0 && <p className="text-sm text-slate-600">{me.data.wallet_balance < 0 ? `Commissions dues à TomoBily : ${mad(-me.data.wallet_balance)}` : `Solde en votre faveur : ${mad(me.data.wallet_balance)}`}</p>}
    </>
  );
  return { me, banner };
}

// ============ Vendeur ============

const ORDER: Record<string, string> = { pending: 'À confirmer', confirmed: 'Confirmée', processing: 'En préparation', shipped: 'Expédiée', delivered: 'Livrée', cancelled: 'Annulée' };
const NEXT: Record<string, [string, string]> = {
  pending: ['confirmed', 'Confirmer'], confirmed: ['processing', 'Préparer'], processing: ['shipped', 'Marquer expédiée'], shipped: ['delivered', 'Livrée et payée'],
};
const EMPTY = { name: '', sku: '', category_id: '', price: '', stock: '1', makes: '', description: '', status: 'active' };

function ProductForm({ product, categories, done }: { product: any | null; categories: any[]; done: () => void }) {
  const [f, setF] = useState(product ? { name: product.name, sku: product.sku, category_id: String(product.category_id), price: String(product.price / 100), stock: String(product.stock_quantity),
    makes: (product.compatible_makes || []).join(', '), description: product.description || '', status: product.status } : { ...EMPTY, category_id: String(categories[0]?.id ?? '') });
  const [files, setFiles] = useState<FileList | null>(null);
  const [id, setId] = useState<number | null>(product?.id ?? null);
  const act = useAction();
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void act.run(async () => {
      const body: any = { name: f.name, category_id: Number(f.category_id), price: cents(f.price), stock_quantity: Number(f.stock), description: f.description || null,
        compatible_makes: f.makes.split(',').map((m: string) => m.trim()).filter(Boolean), status: f.status };
      if (!id) body.sku = f.sku;
      const saved = await portalApi(`/api/v1/seller/products${id ? `/${id}` : ''}`, { method: id ? 'PUT' : 'POST', body });
      setId(saved.id); // une photo refusée ne recrée pas le produit
      if (files?.length) {
        const form = new FormData();
        [...files].slice(0, 5).forEach((x) => form.append('files', x));
        await portalApi(`/api/v1/seller/products/${saved.id}/images`, { method: 'POST', body: form });
      }
      done();
    });
  };
  return (
    <Card className="p-5">
      <form onSubmit={save} className="space-y-3">
        <Field label="Nom du produit" value={f.name} onChange={set('name')} required maxLength={255} />
        {!product && <Field label="Référence" value={f.sku} onChange={set('sku')} required maxLength={100} />}
        <Field label="Catégorie" value={f.category_id} onChange={set('category_id')} options={categories.map((c) => [String(c.id), c.name])} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Prix (MAD)" value={f.price} onChange={set('price')} required inputMode="decimal" pattern="\d+([.,]\d{1,2})?" />
          <Field label="Stock" value={f.stock} onChange={set('stock')} required inputMode="numeric" pattern="\d+" />
        </div>
        <Field label="Marques compatibles" value={f.makes} onChange={set('makes')} placeholder="Dacia, Renault" />
        <Field label="Description" value={f.description} onChange={set('description')} rows={3} maxLength={5000} />
        <Field label="Visibilité" value={f.status} onChange={set('status')} options={[['active', 'En vente'], ['draft', 'Brouillon'], ['inactive', 'Masqué']]} />
        <label className="block text-sm font-medium text-slate-700">Photos (5 au plus)
          <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => setFiles(e.target.files)} className="mt-1 block w-full text-sm" /></label>
        <Err error={act.error} />
        <div className="flex gap-2"><Button type="submit" loading={act.busy}>Enregistrer</Button><Button type="button" variant="ghost" onClick={done}>Annuler</Button></div>
      </form>
    </Card>
  );
}

export function SellerHome() {
  const { me, banner } = useProfile('/seller/profile-setup');
  const [tab, setTab] = useState<'orders' | 'products' | 'stats'>('orders');
  const [editing, setEditing] = useState<any | 'new' | null>(null);
  const ready = !!me.data;
  const orders = useLoad(ready && tab === 'orders' ? '/api/v1/seller/orders?page_size=50' : null, 20_000);
  const products = useLoad(ready && tab === 'products' ? '/api/v1/seller/products?page_size=100' : null);
  const categories = useLoad<any[]>(ready ? '/api/v1/seller/categories' : null);
  const stats = useLoad(ready && tab === 'stats' ? '/api/v1/seller/analytics/sales?period=monthly' : null);
  const act = useAction();
  const status = (id: number, s: string) => act.run(async () => { await portalApi(`/api/v1/seller/orders/${id}/status?new_status=${s}`, { method: 'PUT' }); await orders.reload(); });
  return (
    <Page><State of={me}>
      {banner}
      <Tabs value={tab} onChange={(t) => { setTab(t); setEditing(null); }} items={[['orders', 'Commandes'], ['products', 'Produits'], ['stats', 'Ventes']]} />
      <Err error={act.error} />
      {tab === 'orders' && <State of={orders}>{orders.data?.orders.length ? orders.data.orders.map((o: any) => (
        <Card key={o.id} className="space-y-3 p-4">
          <div className="flex items-start justify-between gap-3"><div><p className="font-semibold">{o.order_number}</p><p className="text-xs text-slate-500">{date(o.created_at)}</p></div>
            <Pill tone={o.status === 'delivered' ? 'emerald' : o.status === 'cancelled' ? 'red' : 'amber'}>{ORDER[o.status]}</Pill></div>
          <ul className="text-sm">{o.items.map((i: any) => <li key={i.id}>{i.quantity} × {i.product_name}</li>)}</ul>
          <p className="text-sm text-slate-600">{o.shipping_address.mode === 'pickup' ? 'Retrait chez vous' : [o.shipping_address.full_name, o.shipping_address.phone, o.shipping_address.address_line, o.shipping_address.city].filter(Boolean).join(', ')}</p>
          {o.customer_notes && <p className="text-sm text-slate-600">« {o.customer_notes} »</p>}
          <div className="flex items-center justify-between"><strong>{mad(o.total)}</strong>
            <span className="flex gap-2">
              {['pending', 'confirmed', 'processing'].includes(o.status) && <Button size="sm" variant="ghost" disabled={act.busy} onClick={() => confirm('Annuler cette commande ?') && status(o.id, 'cancelled')}>Annuler</Button>}
              {NEXT[o.status] && <Button size="sm" disabled={act.busy} onClick={() => status(o.id, NEXT[o.status][0])}>{NEXT[o.status][1]}</Button>}
            </span></div>
        </Card>)) : <Empty>Aucune commande pour le moment.</Empty>}</State>}
      {tab === 'products' && (editing ? <ProductForm product={editing === 'new' ? null : editing} categories={categories.data || []} done={() => { setEditing(null); void products.reload(); }} /> : <State of={products}>
        <Button fullWidth onClick={() => setEditing('new')} disabled={!categories.data}>Ajouter un produit</Button>
        {products.data?.products.filter((p: any) => p.status !== 'archived').map((p: any) => (
          <Card key={p.id} className="flex items-center gap-3 p-3">
            {p.main_image ? <img src={image(p.main_image)} alt="" className="h-14 w-14 rounded-lg object-cover" /> : <div className="h-14 w-14 rounded-lg bg-slate-100" />}
            <div className="min-w-0 flex-1"><p className="truncate font-medium">{p.name}</p><p className="text-sm text-slate-600">{mad(p.price)}</p>
              <p className={`text-xs ${p.stock_quantity <= p.low_stock_threshold ? 'text-amber-700' : 'text-slate-500'}`}>{p.stock_quantity} en stock{p.status !== 'active' ? ', non visible' : ''}</p></div>
            <div className="flex flex-col items-end gap-1"><Button size="sm" variant="secondary" onClick={() => setEditing(p)}>Modifier</Button>
              <button className="px-2 py-1 text-xs text-red-700" onClick={() => confirm(`Supprimer « ${p.name} » ?`) && act.run(async () => { await portalApi(`/api/v1/seller/products/${p.id}`, { method: 'DELETE' }); await products.reload(); })}>Supprimer</button></div>
          </Card>))}
        {!products.data?.products.length && <Empty>Ajoutez votre premier produit.</Empty>}
      </State>)}
      {tab === 'stats' && <State of={stats}>
        <div className="grid grid-cols-3 gap-3">{[['Ventes', mad(stats.data?.total_revenue)], ['Commandes', stats.data?.total_orders], ['Articles', stats.data?.total_products_sold]].map(([l, v]) => (
          <Card key={String(l)} className="p-4"><p className="text-xs text-slate-500">{l}</p><p className="mt-1 font-semibold">{v}</p></Card>))}</div>
        <p className="text-xs text-slate-500">Commandes livrées ces 30 derniers jours.</p>
        {stats.data?.top_products.map((p: any) => <Card key={p.id} className="flex justify-between p-3 text-sm"><span>{p.name}</span><span>{p.quantity_sold} vendus</span></Card>)}
      </State>}
    </State></Page>
  );
}

// ============ Préparateur ============

export const CATEGORY: [string, string][] = [['ecu_tuning', 'Reprogrammation'], ['performance', 'Performance'], ['suspension', 'Suspension'], ['exhaust', 'Échappement'], ['brakes', 'Freinage'],
  ['wheels_tires', 'Jantes et pneus'], ['styling', 'Esthétique'], ['lighting', 'Éclairage'], ['electronics', 'Électronique'], ['diagnostics', 'Diagnostic'], ['dyno', 'Banc de puissance'], ['other', 'Autre']];
export const STEP: Record<string, string> = { awaiting_approval: 'Devis envoyé', approved: 'Devis accepté', parts_ordered: 'Pièces commandées', work_in_progress: 'Travaux en cours', quality_checks: 'Contrôle', customer_handover: 'Voiture prête', completed: 'Terminé', cancelled: 'Annulé' };
const STEPS = ['parts_ordered', 'work_in_progress', 'quality_checks', 'customer_handover', 'completed'];
export const REQUEST: Record<string, string> = { available: 'Sans devis', quoted: 'Devis envoyé', in_progress: 'En cours', completed: 'Terminé', cancelled: 'Annulée' };

function ServiceForm({ service, done }: { service: any | null; done: () => void }) {
  const [f, setF] = useState({ name: service?.name ?? '', category: service?.category ?? 'ecu_tuning', price: service?.price_from ? String(service.price_from / 100) : '', hours: service?.hours ? String(service.hours) : '', description: service?.description ?? '', available: String(service?.available ?? true) });
  const act = useAction();
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  return (
    <Card className="p-5"><form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void act.run(async () => {
      await portalApi(`/api/v1/tuner/services${service ? `/${service.id}` : ''}`, { method: service ? 'PUT' : 'POST', body: { name: f.name, category: f.category, description: f.description || null,
        price_from: f.price ? cents(f.price) : null, hours: f.hours ? parseFloat(f.hours.replace(',', '.')) : null, available: f.available === 'true' } });
      done();
    }); }}>
      <Field label="Prestation" value={f.name} onChange={set('name')} required minLength={3} maxLength={120} />
      <Field label="Catégorie" value={f.category} onChange={set('category')} options={CATEGORY} />
      <div className="grid grid-cols-2 gap-3"><Field label="À partir de (MAD)" value={f.price} onChange={set('price')} inputMode="decimal" pattern="\d+([.,]\d{1,2})?" />
        <Field label="Durée (heures)" value={f.hours} onChange={set('hours')} inputMode="decimal" pattern="\d+([.,]\d)?" /></div>
      <Field label="Description" value={f.description} onChange={set('description')} rows={3} maxLength={2000} />
      <Field label="Visibilité" value={f.available} onChange={set('available')} options={[['true', 'Proposée'], ['false', 'Masquée']]} />
      <Err error={act.error} />
      <div className="flex gap-2"><Button type="submit" loading={act.busy}>Enregistrer</Button><Button type="button" variant="ghost" onClick={done}>Annuler</Button></div>
    </form></Card>
  );
}

function TunerRequest({ r, reload }: { r: any; reload: () => Promise<void> }) {
  const [form, setForm] = useState<'quote' | 'rdv' | 'photos' | null>(null);
  const [f, setF] = useState({ title: '', description: '', amount: '', days: '3', at: '', minutes: '60' });
  const [files, setFiles] = useState<FileList | null>(null);
  const act = useAction();
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const p = r.project;
  const next = p && r.status === 'in_progress' ? STEPS.slice(STEPS.indexOf(p.status) + 1) : [];
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void act.run(async () => {
      if (form === 'quote') await portalApi(`/api/v1/tuner/requests/${r.id}/quote`, { method: 'POST', body: { title: f.title, description: f.description, amount: cents(f.amount), days: Number(f.days) } });
      if (form === 'rdv') await portalApi('/api/v1/tuner/appointments', { method: 'POST', body: { request_id: r.id, title: f.title, at: new Date(f.at).toISOString(), minutes: Number(f.minutes) } });
      if (form === 'photos') {
        const data = new FormData();
        [...(files || [])].slice(0, 5).forEach((x) => data.append('files', x));
        const { images } = await portalApi('/api/v1/pro/images', { method: 'POST', body: data });
        await portalApi('/api/v1/tuner/portfolio', { method: 'POST', body: { project_id: p.id, title: f.title, description: f.description || null, photos: images } });
      }
      setForm(null); await reload();
    });
  };
  const step = (status: string) => act.run(async () => { await portalApi(`/api/v1/tuner/projects/${p.id}/status`, { method: 'PUT', body: { status } }); await reload(); });
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-3"><p className="font-semibold">{r.vehicle}</p><Pill tone={r.status === 'completed' ? 'emerald' : 'amber'}>{r.status === 'in_progress' ? STEP[p.status === 'awaiting_approval' ? 'approved' : p.status] : REQUEST[r.status]}</Pill></div>
      <p className="whitespace-pre-line text-sm text-slate-700">{r.wishes}</p>
      <p className="text-xs text-slate-500">{r.budget ? `Budget ${mad(r.budget)}, ` : ''}{date(r.created_at)}</p>
      {r.customer && <p className="text-sm">{r.customer.name} <a className="text-emerald-700 underline" href={`tel:${r.customer.phone}`}>{r.customer.phone}</a></p>}
      {p && <p className="text-sm">{p.title} : <strong>{mad(p.final ?? p.approved ?? p.quote)}</strong></p>}
      {form ? (
        <form onSubmit={submit} className="space-y-3 border-t border-slate-200 pt-3">
          <Field label={form === 'rdv' ? 'Objet du rendez-vous' : 'Titre'} value={f.title} onChange={set('title')} required minLength={3} maxLength={200} />
          {form === 'quote' && <><Field label="Travaux prévus" value={f.description} onChange={set('description')} rows={3} required maxLength={3000} />
            <div className="grid grid-cols-2 gap-3"><Field label="Prix total (MAD)" value={f.amount} onChange={set('amount')} required inputMode="decimal" pattern="\d+([.,]\d{1,2})?" /><Field label="Délai (jours)" value={f.days} onChange={set('days')} required type="number" min={1} max={365} /></div></>}
          {form === 'rdv' && <div className="grid grid-cols-2 gap-3"><Field label="Date et heure" value={f.at} onChange={set('at')} type="datetime-local" required /><Field label="Durée (minutes)" value={f.minutes} onChange={set('minutes')} type="number" min={15} max={600} required /></div>}
          {form === 'photos' && <><input aria-label="Photos" type="file" required multiple accept="image/jpeg,image/png,image/webp" onChange={(e) => setFiles(e.target.files)} className="block w-full text-sm" /><p className="text-xs text-slate-500">Le client doit accepter avant la publication.</p></>}
          <Err error={act.error} />
          <div className="flex gap-2"><Button size="sm" type="submit" loading={act.busy}>Envoyer</Button><Button size="sm" type="button" variant="ghost" onClick={() => setForm(null)}>Annuler</Button></div>
        </form>
      ) : (<>
        <Err error={act.error} />
        <div className="flex flex-wrap gap-2">
          {r.status === 'available' && <Button size="sm" onClick={() => setForm('quote')}>Envoyer un devis</Button>}
          {['quoted', 'in_progress'].includes(r.status) && <Button size="sm" variant="secondary" onClick={() => setForm('rdv')}>Proposer un rendez-vous</Button>}
          {next.length > 0 && <select aria-label="Étape suivante" value="" disabled={act.busy} onChange={(e) => { const s = e.target.value; if (s && (s !== 'completed' || confirm('Projet terminé et payé ?'))) void step(s); }} className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm">
            <option value="">Étape suivante…</option>{next.map((s) => <option key={s} value={s}>{STEP[s]}</option>)}</select>}
          {r.status === 'completed' && <Button size="sm" variant="secondary" onClick={() => setForm('photos')}>Ajouter aux réalisations</Button>}
        </div></>)}
    </Card>
  );
}

export function TunerHome() {
  const { me, banner } = useProfile('/tuner/profile-setup');
  const [tab, setTab] = useState<'requests' | 'services' | 'agenda' | 'work'>('requests');
  const [editing, setEditing] = useState<any | 'new' | null>(null);
  const url = { requests: 'requests', services: 'services', agenda: 'appointments', work: 'portfolio' }[tab];
  const list = useLoad(me.data ? `/api/v1/tuner/${url}` : null, tab === 'requests' ? 30_000 : undefined);
  const rows = list.data?.items || [];
  return (
    <Page><State of={me}>
      {banner}
      <Tabs value={tab} onChange={(t) => { setTab(t); setEditing(null); }} items={[['requests', 'Demandes'], ['services', 'Prestations'], ['agenda', 'Agenda'], ['work', 'Réalisations']]} />
      <State of={list}>
        {tab === 'requests' && <>
          {(list.data?.mine || []).map((r: any) => <TunerRequest key={r.id} r={r} reload={list.reload} />)}
          {list.data?.open?.length > 0 && <h2 className="pt-2 text-sm font-semibold text-slate-600">Ouvertes à tous les préparateurs</h2>}
          {(list.data?.open || []).map((r: any) => <TunerRequest key={r.id} r={r} reload={list.reload} />)}
          {!list.data?.mine?.length && !list.data?.open?.length && <Empty>Aucune demande pour le moment.</Empty>}
        </>}
        {tab === 'services' && (editing ? <ServiceForm service={editing === 'new' ? null : editing} done={() => { setEditing(null); void list.reload(); }} /> : <>
          <Button fullWidth onClick={() => setEditing('new')}>Ajouter une prestation</Button>
          {rows.map((s: any) => <Card key={s.id} className="flex items-center justify-between gap-3 p-4"><div><p className="font-medium">{s.name}</p><p className="text-sm text-slate-600">{s.price_from ? `À partir de ${mad(s.price_from)}` : 'Sur devis'}{s.available ? '' : ', masquée'}</p></div><Button size="sm" variant="secondary" onClick={() => setEditing(s)}>Modifier</Button></Card>)}
        </>)}
        {tab === 'agenda' && (rows.length ? rows.map((a: any) => <Card key={a.id} className="p-4"><p className="font-medium">{a.title}</p><p className="text-sm text-slate-600">{date(a.at)}, {a.minutes} min</p></Card>) : <Empty>Aucun rendez-vous. Proposez-en un depuis une demande.</Empty>)}
        {tab === 'work' && (rows.length ? rows.map((e: any) => <Card key={e.id} className="p-4"><div className="flex justify-between gap-2"><p className="font-medium">{e.title}</p><Pill tone={e.published ? 'emerald' : 'amber'}>{e.published ? 'Publiée' : 'Accord attendu'}</Pill></div>
          <div className="mt-3 flex gap-2 overflow-x-auto">{e.photos.map((x: string) => <img key={x} src={image(x)} alt="" className="h-24 rounded-lg" />)}</div></Card>) : <Empty>Ajoutez des photos depuis un projet terminé.</Empty>)}
      </State>
    </State></Page>
  );
}
