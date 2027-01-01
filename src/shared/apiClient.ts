// Client API partagé pour les portails TomoBily (customer/mécanicien…).
// Réutilise le même schéma de session que src/admin/apiClient.ts mais avec une
// clé localStorage distincte alimentée par l'écran de connexion.
import { API_BASE, IS_DEMO, WEB_HEADERS } from './runtime';

// Affichage uniquement : le jeton est dans un cookie que JavaScript ne peut pas lire,
// et l'API revérifie les droits à chaque requête.
export interface PortalSession {
  user: { id: string; full_name: string; role: string };
}

const KEY = 'tomobily_session';
export const SESSION_EXPIRED = 'tomobily:session-expired';

export function getPortalSession(): PortalSession | null {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}
export function setPortalSession(s: PortalSession | null) {
  if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY);
}

/**
 * portalApi. En démo uniquement, repli sur des données fictives :
 * - Network failure / 404 / 5xx → realistic demo data (shared/demoFallback).
 * - 401/403 still throws (auth must stay honest).
 */
export async function portalApi<T = any>(path: string, opts: { method?: string; body?: any } = {}): Promise<T> {
  let res: Response | null = null;
  let networkError: any = null;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: opts.method || 'GET',
      // Fichier : le navigateur fixe lui-même le Content-Type du formulaire.
      headers: opts.body instanceof FormData ? { 'X-Requested-With': WEB_HEADERS['X-Requested-With'] } : WEB_HEADERS,
      credentials: 'include',
      body: opts.body instanceof FormData ? opts.body : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch (e) {
    networkError = e; // TypeError: Failed to fetch — backend down
  }

  if (networkError || !res) {
    if (!IS_DEMO) throw new Error('Connexion au serveur impossible. Vérifiez votre réseau puis réessayez.');
    const { resolveWithFallback, setLastDataSource } = await import('./demoFallback');
    setLastDataSource('mock');
    return resolveWithFallback<T>(path, opts);
  }

  if (IS_DEMO && (res.status === 404 || res.status >= 500)) {
    // endpoint missing on this server build → serve demo data instead of a dead screen
    const { resolveWithFallback, setLastDataSource } = await import('./demoFallback');
    setLastDataSource('mock');
    return resolveWithFallback<T>(path, opts);
  }

  if (!res.ok) {
    if (res.status === 401 && !IS_DEMO && getPortalSession() && !path.includes('/auth/')) window.dispatchEvent(new Event(SESSION_EXPIRED));
    let detail: any = `Erreur ${res.status}`;
    try { const j = await res.json(); detail = (typeof j.detail === 'string' || (j.detail && typeof j.detail === 'object' && !Array.isArray(j.detail))) ? j.detail
      : Array.isArray(j.detail) ? 'Certaines informations sont invalides.' : detail; } catch {}
    const e: any = new Error(typeof detail === 'string' ? detail : (detail?.message || 'Requête refusée'));
    e.detail = detail; e.status = res.status;
    throw e;
  }

  const { setLastDataSource } = await import('./demoFallback');
  setLastDataSource('api');
  return res.json();
}
