import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Button, Card } from '../shared/components';
import { portalApi } from '../shared/apiClient';
import { newId, useSection } from '../shared/section';
import { useToast } from '../shared/notify';
import { PrivateViewer, privateImage } from './PrivateImage';
import { Empty, Err, Field, Page, useAction } from './ui';

interface Doc { id: string; type: string; number: string; issueDate: string | null; expiryDate: string; file_id: number | null }
const TYPES: [string, string][] = [['permis', 'Permis de conduire'], ['assurance', 'Assurance auto'], ['carte_grise', 'Carte grise'], ['controle_technique', 'Contrôle technique'], ['vignette', 'Vignette']];
const BLANK = { id: '', type: 'assurance', number: '', issueDate: '', expiryDate: '', file_id: null as number | null };
const fr = (d: string) => new Date(d).toLocaleDateString('fr-FR');

export function LiveDocuments() {
  const toast = useToast();
  const docs = useSection<Doc[]>('documents', [], []);
  const [form, setForm] = useState<typeof BLANK | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const act = useAction();
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    void act.run(async () => {
      const old = docs.value.find((d) => d.id === form.id);
      let file_id = form.file_id;
      if (file) { const data = new FormData(); data.append('kind', 'document'); data.append('file', file); file_id = (await portalApi('/api/v1/me/files', { method: 'POST', body: data })).id; }
      const doc: Doc = { ...form, id: form.id || newId(), issueDate: form.issueDate || null, file_id };
      const next = old ? docs.value.map((d) => (d.id === doc.id ? doc : d)) : [...docs.value, doc];
      if (!(await docs.save(next))) return;
      docs.set(next);
      if (old?.file_id && old.file_id !== file_id) await portalApi(`/api/v1/me/files/${old.file_id}`, { method: 'DELETE' }).catch(() => undefined);
      setForm(null); setFile(null);
    });
  };
  const remove = (d: Doc) => act.run(async () => {
    const next = docs.value.filter((x) => x.id !== d.id);
    if (!(await docs.save(next))) return;
    docs.set(next);
    if (d.file_id) await portalApi(`/api/v1/me/files/${d.file_id}`, { method: 'DELETE' });
  });
  return (
    <Page>
      <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Mes documents</h2><Button size="sm" disabled={!docs.ready} onClick={() => { setForm(BLANK); setFile(null); }}>Ajouter</Button></div>
      <Err error={act.error} />
      {form && <Card className="p-5"><form onSubmit={save} className="space-y-3">
        <Field label="Type de document" value={form.type} onChange={(type) => setForm({ ...form, type })} options={TYPES} />
        <Field label="Numéro (facultatif)" value={form.number} onChange={(number) => setForm({ ...form, number })} maxLength={60} />
        <div className="grid grid-cols-2 gap-3"><Field label="Délivré le" type="date" value={form.issueDate} onChange={(issueDate) => setForm({ ...form, issueDate })} /><Field label="Expire le" type="date" required value={form.expiryDate} onChange={(expiryDate) => setForm({ ...form, expiryDate })} /></div>
        <label className="block text-sm font-medium text-slate-700">Photo (facultative, chiffrée)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm" /></label>
        <div className="flex gap-2"><Button type="submit" loading={act.busy}>Enregistrer</Button><Button type="button" variant="ghost" onClick={() => setForm(null)}>Annuler</Button></div>
      </form></Card>}
      {docs.value.map((d) => {
        const days = Math.ceil((new Date(d.expiryDate).getTime() - Date.now()) / 864e5);
        return <Card key={d.id} className={`space-y-3 border p-4 ${days < 0 ? 'border-red-200 bg-red-50' : days <= 30 ? 'border-amber-200 bg-amber-50' : ''}`}>
          <div className="flex items-start gap-3">{days <= 30 ? <AlertTriangle className="h-5 w-5 text-amber-600" /> : <CheckCircle2 className="h-5 w-5 text-emerald-600" />}<div><p className="font-semibold">{TYPES.find(([t]) => t === d.type)?.[1]}</p>{d.number && <p className="text-sm text-slate-600">N° {d.number}</p>}
            <p className="text-sm text-slate-600">{days < 0 ? `Expiré depuis ${-days} jour(s)` : days <= 30 ? `Expire dans ${days} jour(s)` : `Expire le ${fr(d.expiryDate)}`}</p></div></div>
          <div className="flex gap-2">{d.file_id && <Button size="sm" variant="secondary" onClick={async () => { try { setViewing(await privateImage(d.file_id!)); } catch (e: any) { toast(e.message); } }}>Voir</Button>}
            <Button size="sm" variant="secondary" onClick={() => { setForm({ ...d, issueDate: d.issueDate ?? '' }); setFile(null); }}>Modifier</Button><Button size="sm" variant="ghost" disabled={act.busy} onClick={() => confirm('Supprimer ce document ?') && remove(d)}>Supprimer</Button></div></Card>;
      })}
      {docs.ready && !docs.value.length && !form && <Empty>Ajoutez votre assurance ou votre contrôle technique pour être prévenu avant l'expiration.</Empty>}
      {viewing && <PrivateViewer src={viewing} close={() => setViewing(null)} />}
    </Page>
  );
}
