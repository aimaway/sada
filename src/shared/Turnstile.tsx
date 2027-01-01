import { useEffect, useRef } from 'react';

// Anti-robot Cloudflare. Clé publique, visible par nature ; la clé secrète reste côté API.
const SITE_KEY: string | undefined = import.meta.env.VITE_TURNSTILE_SITE_KEY;
export const TURNSTILE_ON = Boolean(SITE_KEY);
const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

declare global { interface Window { turnstile?: any } }

let loading: Promise<void> | null = null;
function load(): Promise<void> {
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SRC; s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { loading = null; s.remove(); reject(new Error('turnstile')); };
    document.head.appendChild(s);
  });
  return loading;
}

export function Turnstile({ onToken }: { onToken: (token: string | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const callback = useRef(onToken);
  callback.current = onToken;

  useEffect(() => {
    if (!SITE_KEY) return;
    let id: string | undefined;
    let alive = true;
    load().then(() => {
      if (!alive || !box.current) return;
      id = window.turnstile.render(box.current, {
        sitekey: SITE_KEY, language: 'fr',
        callback: (t: string) => callback.current(t),
        'expired-callback': () => callback.current(null),
        'error-callback': () => callback.current(null),
      });
    }).catch(() => {
      if (box.current) box.current.textContent = 'Vérification anti-robot bloquée. Désactivez votre bloqueur de publicité puis rechargez la page.';
    });
    return () => { alive = false; if (id) window.turnstile?.remove(id); };
  }, []);

  return SITE_KEY ? <div ref={box} className="min-h-[65px] text-sm text-red-600" /> : null;
}
