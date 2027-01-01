// Mode de l'application, fixé au build.
//  - production : toujours l'API réelle, sauf VITE_DEMO_MODE=true (site de démo)
//  - npm run dev : données de démo, sauf VITE_DEMO_MODE=false
const flag = import.meta.env.VITE_DEMO_MODE;
export const IS_DEMO: boolean = flag === 'true' || (import.meta.env.DEV && flag !== 'false');

export const API_BASE: string = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:8000' : '');

// Le navigateur garde la session dans un cookie HttpOnly. Cet en-tête, qu'un autre site
// ne peut pas ajouter, est exigé par l'API sur chaque écriture (protection CSRF).
export const WEB_HEADERS = { 'Content-Type': 'application/json', 'X-Requested-With': 'tomobily' };

// Modules ouverts par l'admin, lus au démarrage (voir main.tsx).
export type ModuleId = 'store' | 'tuning' | 'partnerships' | 'packs' | 'ifix';
const MODULES_KEY = 'tomobily_modules';
let modules: Partial<Record<ModuleId, boolean>> = {};

export async function loadModules(): Promise<void> {
  if (IS_DEMO) return;
  try {
    const res = await fetch(`${API_BASE}/api/v1/modules`, { signal: AbortSignal.timeout(5000) });
    modules = (await res.json()).modules ?? {};
    localStorage.setItem(MODULES_KEY, JSON.stringify(modules));
  } catch {
    // Hors ligne : dernier état connu. L'API refuse de toute façon un module fermé.
    try { modules = JSON.parse(localStorage.getItem(MODULES_KEY) || '{}'); } catch { modules = {}; }
  }
}
export const isModuleOn = (id: ModuleId): boolean => !!modules[id];

// Écrans branchés sur l'API. Les autres sont masqués hors démo plutôt que
// d'afficher des données fictives. Ajouter une route ici quand elle est branchée.
const LIVE_ROUTES: RegExp[] = [
  /^\/$/, /^\/(login|about|contact|faq|terms|privacy|notifications)$/,
  /^\/customer\/(login|profile-setup|new-request|offers)$/,
  /^\/customer\/profile\/info$/,
  /^\/mechanic\/(login|profile-setup|inbox|request\/[^/]+)$/,
  /^\/admin(\/.*)?$/,
];
const MODULE_ROUTES: [ModuleId, RegExp][] = [
  ['store', /^\/(store|seller|seller\/(login|profile-setup))$/],
  ['tuning', /^\/(tuning|tuner|tuner\/(login|profile-setup))$/],
  ['partnerships', /^\/partners$/],
  ['packs', /^\/packs$/],
  ['ifix', /^\/(ifix|experts|experts\/\d+)$/],
];

export function isRouteLive(path: string): boolean {
  const clean = path.split(/[?#]/)[0].replace(/(.)\/+$/, '$1');
  return IS_DEMO || LIVE_ROUTES.some((r) => r.test(clean))
    || MODULE_ROUTES.some(([id, r]) => isModuleOn(id) && r.test(clean));
}

/** Application installée depuis un store : ses règles interdisent d'y vendre les packs numériques par un autre moyen. */
export const isNativeApp = (): boolean => !!(window as any).Capacitor?.isNativePlatform?.();
