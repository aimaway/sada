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

let support = { phone: '', email: '' };
/** Coordonnées du support saisies par l'admin. Vides : rien n'est affiché. */
export const getSupport = () => support;

export async function loadModules(): Promise<void> {
  if (IS_DEMO) return;
  try {
    const res = await fetch(`${API_BASE}/api/v1/modules`, { signal: AbortSignal.timeout(5000) });
    const body = await res.json();
    modules = body.modules ?? {};
    support = body.support ?? support;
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
  /^\/$/, /^\/(login|about|contact|faq|terms|privacy|notifications|discover)$/,
  /^\/customer\/(login|profile-setup|home|new-request|offers|tracking|history|orders|wallet|maintenance|documents-manage|vehicles|profile)$/,
  /^\/customer\/profile\/(info|security|vehicles|addresses|payment-methods|transactions|notifications|language|help|reviews|favorites)$/,
  /^\/mechanic\/(login|profile-setup|home|inbox|jobs|portal|active-job|wallet|earnings|profile|request\/[^/]+)$/,
  /^\/mechanic\/profile\/(info|services|area|pricing|verification|stats|reviews|payouts|notifications|visibility|security|help)$/,
  /^\/admin(\/.*)?$/,
];
const MODULE_ROUTES: [ModuleId, RegExp][] = [
  ['store', /^\/(customer\/shop|mechanic\/shop|seller\/(login|profile-setup|portal|orders|orders\/[^/]+|inventory|analytics|products|products\/new|settings|wallet|payouts))$/],
  ['tuning', /^\/(tuning|tuner\/(login|profile-setup|portal|requests|projects|projects\/[^/]+|calendar|appointments\/[^/]+|portfolio|gallery-upload|requests-map|services|profile-edit|wallet-recharge|payouts|payment-methods|notifications))$/],
  ['partnerships', /^\/(partners|seller\/partnerships)$/],
  ['packs', /^\/(packs|(mechanic|seller|tuner)\/plans)$/],
  ['ifix', /^\/(customer\/ifix|experts|experts\/\d+)$/],
];

export function isRouteLive(path: string): boolean {
  const clean = path.split(/[?#]/)[0].replace(/(.)\/+$/, '$1');
  return IS_DEMO || LIVE_ROUTES.some((r) => r.test(clean))
    || MODULE_ROUTES.some(([id, r]) => isModuleOn(id) && r.test(clean));
}

/** Application installée depuis un store : ses règles interdisent d'y vendre les packs numériques par un autre moyen. */
export const isNativeApp = (): boolean => !!(window as any).Capacitor?.isNativePlatform?.();

/** Page de retour des réglages communs à plusieurs rôles. */
export const settingsHome = (role?: string): string => ({ mechanic: '/mechanic/profile', seller: '/seller/portal', tuner: '/tuner/portal' } as Record<string, string>)[role ?? ''] ?? '/customer/profile';

// Anciennes adresses, et pages dont le contenu réel se trouve ailleurs.
export const LIVE_REDIRECTS: Record<string, string> = {
  '/ifix': '/customer/ifix', '/customer/ai-assistant': '/customer/ifix', '/store': '/customer/shop', '/customer/plans': '/packs', '/customer/subscription': '/packs', '/gift-plans': '/packs', '/choose-plan': '/packs',
  '/customer/notifications': '/notifications', '/customer/requests': '/customer/offers', '/customer/waiting': '/customer/offers', '/customer/portal': '/customer/home', '/customer/home-enhanced': '/customer/home',
  '/customer/explain-problem': '/customer/new-request', '/customer/diagnostic': '/customer/new-request', '/customer/maintenance-request': '/customer/new-request', '/customer/new-request-enhanced': '/customer/new-request',
  '/customer/rate': '/customer/tracking', '/customer/documents': '/customer/documents-manage', '/customer/addresses': '/customer/profile/addresses', '/customer/reminders': '/customer/maintenance',
  '/customer/maintenance-log': '/customer/history', '/customer/profile/maintenance-history': '/customer/history', '/customer/profile/settings': '/customer/profile/info',
  '/customer/profile/contact': '/contact', '/customer/profile/terms': '/terms', '/customer/profile/privacy': '/privacy',
  '/mechanic/dashboard': '/mechanic/home', '/mechanic/profile-settings': '/mechanic/profile', '/mechanic/profile-enhanced': '/mechanic/profile', '/mechanic/profile/performance': '/mechanic/profile/stats',
  '/mechanic/profile/contact': '/contact', '/mechanic/profile/terms': '/terms',
  '/seller': '/seller/portal', '/seller/dashboard': '/seller/portal', '/seller/portal-new': '/seller/portal', '/seller/register': '/seller/login',
  '/tuner': '/tuner/portal', '/tuner/dashboard': '/tuner/portal', '/tuner/portal-new': '/tuner/portal', '/tuner/register': '/tuner/login',
};

/** Le lien mène à un écran ouvert, directement ou par redirection. */
export const canOpen = (path: string): boolean => isRouteLive(path) || (!!LIVE_REDIRECTS[path] && isRouteLive(LIVE_REDIRECTS[path]));
