import { useCallback, useEffect, useRef, useState } from 'react';
import { portalApi } from './apiClient';
import { useToast } from './notify';
import { IS_DEMO } from './runtime';

/**
 * Contenu d'un écran de réglages.
 * En démo : les exemples, en mémoire. Sinon : ce que la personne a enregistré sur le serveur.
 * `auto` enregistre chaque changement ; sans lui, l'écran appelle `save()`.
 */
export function useSection<T>(key: string, demo: T, empty: T, auto = false) {
  const toast = useToast();
  const [value, setValue] = useState<T>(IS_DEMO ? demo : empty);
  const [ready, setReady] = useState(IS_DEMO);
  const [saving, setSaving] = useState(false);
  const last = useRef<T>(value);
  const base = useRef(empty);

  useEffect(() => {
    if (IS_DEMO) return;
    let alive = true;
    portalApi(`/api/v1/me/sections/${key}`).then(({ data }) => {
      if (!alive) return;
      const loaded = data == null ? base.current : Array.isArray(data) ? data : { ...base.current, ...data };
      last.current = loaded; setValue(loaded); setReady(true);
    }).catch((e) => { if (alive) toast(e.message); });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useCallback(async (next: T = last.current): Promise<boolean> => {
    if (IS_DEMO) return true;
    setSaving(true);
    try { await portalApi(`/api/v1/me/sections/${key}`, { method: 'PUT', body: { data: next } }); return true; }
    catch (e: any) { toast(e.message); return false; }
    finally { setSaving(false); }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = useCallback((next: T) => {
    const before = last.current;
    last.current = next; setValue(next);
    // Un refus du serveur remet l'écran dans son état réel.
    if (auto && !IS_DEMO) void save(next).then((ok) => { if (!ok) { last.current = before; setValue(before); } });
  }, [auto, save]);

  return { value, set, save, ready, saving };
}

/** Données en lecture seule : `demo` en démonstration, l'API sinon. `null` pendant le chargement. */
export function useRemote<T>(path: string, demo: T, map: (raw: any) => T): { data: T | null; error: string | null; reload: () => Promise<void> } {
  const [data, setData] = useState<T | null>(IS_DEMO ? demo : null);
  const [error, setError] = useState<string | null>(null);
  const mapper = useRef(map);
  const reload = useCallback(async () => {
    if (IS_DEMO) return;
    try { setData(mapper.current(await portalApi(path))); setError(null); } catch (e: any) { setError(e.message); }
  }, [path]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, reload };
}

export const newId = () => `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const utc = (iso: string | null | undefined) => (iso ? (/Z|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`) : '');
