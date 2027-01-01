import { mapUrl, splitPosition } from '../shared/MapPicker';
import { useState } from 'react';
import { Phone } from 'lucide-react';
import { Button, Card, StatusBadge } from '../shared/components';
import type { AcceptedJob } from './ifixStore';
import { closeJob, reviewJob, startJob } from './marketApi';

const STATUS: Record<AcceptedJob['status'], [string, string]> = {
  scheduled: ['info', 'À planifier'], in_progress: ['success', 'En cours'],
  completed: ['info', 'Terminé'], cancelled: ['danger', 'Annulé'],
};

const errorText = (msg: string) => <p role="alert" className="text-sm text-red-600">{msg}</p>;

function CallLink({ contact }: { contact: NonNullable<AcceptedJob['contact']> }) {
  return (
    <a href={`tel:${contact.phone}`} className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700">
      <Phone className="w-4 h-4" /> Appeler {contact.name || contact.phone}
    </a>
  );
}

/** Client : coordonnées du professionnel retenu, puis avis une fois l'intervention terminée. */
function ContactAddress({ value }: { value?: string | null }) {
  const { text, position } = splitPosition(value);
  if (!text && !position) return null;
  return <p className="text-xs text-slate-600">Adresse : {text} {position && <a href={mapUrl(position)} target="_blank" rel="noreferrer" className="font-semibold text-blue-600 underline">Ouvrir l'itinéraire</a>}</p>;
}

export function JobContactCard({ job }: { job: AcceptedJob }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!job.contact) return null;

  const send = async () => {
    setBusy(true);
    const res = await reviewJob(job.id, rating, comment);
    setBusy(false);
    setError(res.ok ? null : res.error ?? 'Erreur');
  };

  return (
    <div className="rounded-xl border border-emerald-200 bg-white p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <CallLink contact={job.contact} />
        <StatusBadge status={STATUS[job.status][0]} label={STATUS[job.status][1]} />
      </div>
      <ContactAddress value={job.contact.address} />
      {job.status === 'completed' && (job.reviewed ? <p className="text-sm text-slate-600">Merci pour votre avis.</p> : (
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <p className="text-sm font-medium text-slate-800">Notez l’intervention</p>
          <div className="flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" onClick={() => setRating(n)} aria-label={`${n} sur 5`} aria-pressed={rating === n}
                className={`text-2xl ${n <= rating ? 'text-amber-500' : 'text-slate-300'}`}>★</button>
            ))}
          </div>
          <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} maxLength={1000} aria-label="Commentaire"
            placeholder="Votre commentaire (facultatif)" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          {error && errorText(error)}
          <Button size="sm" disabled={!rating} loading={busy} onClick={send}>Envoyer mon avis</Button>
        </div>
      ))}
    </div>
  );
}

/** Mécanicien : coordonnées du client et avancement de l'intervention. */
export function ProviderJobCard({ job }: { job: AcceptedJob }) {
  const [amount, setAmount] = useState(String(job.agreed_price));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => ReturnType<typeof startJob>) => {
    setBusy(true);
    const res = await fn();
    setBusy(false);
    setError(res.ok ? null : res.error ?? 'Erreur');
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold text-slate-900">{job.agreed_price} MAD{job.vehicle_summary ? ` • ${job.vehicle_summary}` : ''}</p>
        <StatusBadge status={STATUS[job.status][0]} label={STATUS[job.status][1]} />
      </div>
      {job.description && <p className="text-sm text-slate-600 whitespace-pre-line">{job.description}</p>}
      {job.contact && (
        <div className="space-y-1">
          <CallLink contact={job.contact} />
          <ContactAddress value={job.contact.address} />
        </div>
      )}
      {error && errorText(error)}
      {job.contact && job.status === 'scheduled' && (
        <Button size="sm" loading={busy} onClick={() => run(() => startJob(job.id))}>Démarrer l’intervention</Button>
      )}
      {job.contact && job.status === 'in_progress' && (
        <div className="flex items-end gap-2">
          <label className="text-xs font-medium text-slate-600">Montant final (MAD)
            <input type="number" min={0} max={20000} value={amount} onChange={(e) => setAmount(e.target.value)}
              className="mt-1 block w-32 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <Button size="sm" loading={busy} disabled={amount === ''} onClick={() => run(() => closeJob(job.id, Number(amount)))}>Terminer</Button>
        </div>
      )}
    </Card>
  );
}
