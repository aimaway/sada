import React, { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '../shared/components';
import { portalApi } from '../shared/apiClient';
import { API_BASE } from '../shared/runtime';

export const mad = (cents: number | null | undefined) =>
  cents == null ? '—' : `${(cents / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} MAD`;
export const cents = (v: string) => Math.round(parseFloat(v.replace(',', '.')) * 100);
export const date = (iso: string | null | undefined) => {
  if (!iso) return '';
  // L'API envoie de l'UTC, parfois sans le préciser.
  return new Date(/Z|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`).toLocaleString('fr-MA', { dateStyle: 'medium', timeStyle: 'short' });
};
export const image = (path?: string | null) => (path ? `${API_BASE}${path}` : undefined);

/** Charge une adresse de l'API ; `every` (ms) la relit tant que l'écran est visible. */
export function useLoad<T = any>(path: string | null, every?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<any>(null);
  const reload = useCallback(async () => {
    if (!path) return;
    try { setData(await portalApi<T>(path)); setError(null); } catch (e) { setError(e); }
  }, [path]);
  useEffect(() => {
    setData(null);
    void reload();
    if (!every) return;
    const t = setInterval(() => { if (!document.hidden) void reload(); }, every);
    return () => clearInterval(t);
  }, [reload, every]);
  return { data, error, reload };
}

/** Lance une action, garde son erreur et empêche le double envoi. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<any>(null);
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return { busy, error, run, setError };
}

export const Err = ({ error }: { error: any }) =>
  error ? <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error.message || 'Une erreur est survenue.'}</p> : null;

export function State({ of, children }: { of: { data: any; error: any; reload: () => void }; children: React.ReactNode }) {
  if (of.data) return <>{children}</>;
  if (of.error) return <div className="space-y-3"><Err error={of.error} /><Button size="sm" variant="secondary" onClick={of.reload}>Réessayer</Button></div>;
  return <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>;
}

export const Page = ({ children }: { children: React.ReactNode }) => <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">{children}</div>;

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, string][] }) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto rounded-xl bg-slate-200/60 p-1">
      {items.map(([id, label]) => (
        <button key={id} role="tab" aria-selected={value === id} onClick={() => onChange(id)}
          className={`flex-1 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium ${value === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}>{label}</button>
      ))}
    </div>
  );
}

const box = 'mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm';
type FieldProps = { label: string; value: string; onChange: (v: string) => void; rows?: number; options?: [string, string][]; hint?: string }
  & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'>;
export function Field({ label, value, onChange, rows, options, hint, ...rest }: FieldProps) {
  const set = (e: { target: { value: string } }) => onChange(e.target.value);
  return (
    <label className="block text-sm font-medium text-slate-700">{label}
      {options ? <select className={box} value={value} onChange={set} required={rest.required}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        : rows ? <textarea className={box} rows={rows} value={value} onChange={set} required={rest.required} maxLength={rest.maxLength} placeholder={rest.placeholder} />
        : <input {...rest} className={box} value={value} onChange={set} />}
      {hint && <span className="mt-1 block text-xs font-normal text-slate-500">{hint}</span>}
    </label>
  );
}

export const Pill = ({ tone = 'slate', children }: { tone?: 'slate' | 'emerald' | 'amber' | 'red'; children: React.ReactNode }) => (
  <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-medium ${{ slate: 'bg-slate-100 text-slate-700', emerald: 'bg-emerald-100 text-emerald-800', amber: 'bg-amber-100 text-amber-800', red: 'bg-red-100 text-red-800' }[tone]}`}>{children}</span>
);

export const Empty = ({ children }: { children: React.ReactNode }) => <p className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">{children}</p>;
