// Mode de l'application, fixé au build.
//  - production : toujours l'API réelle, sauf VITE_DEMO_MODE=true (site de démo)
//  - npm run dev : données de démo, sauf VITE_DEMO_MODE=false
const flag = import.meta.env.VITE_DEMO_MODE;
export const IS_DEMO: boolean = flag === 'true' || (import.meta.env.DEV && flag !== 'false');

export const API_BASE: string = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:8000' : '');

// Le navigateur garde la session dans un cookie HttpOnly. Cet en-tête, qu'un autre site
// ne peut pas ajouter, est exigé par l'API sur chaque écriture (protection CSRF).
export const WEB_HEADERS = { 'Content-Type': 'application/json', 'X-Requested-With': 'tomobily' };

// Écrans branchés sur l'API. Les autres sont masqués hors démo plutôt que
// d'afficher des données fictives. Ajouter une route ici quand elle est branchée.
const LIVE_ROUTES: RegExp[] = [
  /^\/$/, /^\/(login|about|contact|faq|terms|privacy)$/,
  /^\/customer\/(login|profile-setup|new-request|offers)$/,
  /^\/customer\/profile\/info$/,
  /^\/mechanic\/(login|profile-setup|inbox|request\/[^/]+)$/,
  /^\/admin(\/.*)?$/,
];

export function isRouteLive(path: string): boolean {
  const clean = path.split(/[?#]/)[0].replace(/(.)\/+$/, '$1');
  return IS_DEMO || LIVE_ROUTES.some((r) => r.test(clean));
}
