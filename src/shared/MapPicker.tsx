import React, { useRef, useState } from 'react';
import { LocateFixed, Map as MapIcon, MapPin, Minus, Plus } from 'lucide-react';

export interface Position { lat: number; lng: number }
const T = 256, H = 260, CASABLANCA: Position = { lat: 33.5731, lng: -7.5898 };
const round = (n: number) => Math.round(n * 1e5) / 1e5;
const toPx = (p: Position, z: number) => {
  const s = T * 2 ** z, r = (p.lat * Math.PI) / 180;
  return { x: ((p.lng + 180) / 360) * s, y: ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * s };
};
const toPos = (x: number, y: number, z: number): Position => {
  const s = T * 2 ** z;
  return { lat: round((Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / s))) * 180) / Math.PI), lng: round((x / s) * 360 - 180) };
};

// La position voyage à la fin de l'adresse : chiffrée avec elle, et transmise seulement au professionnel choisi.
const TAIL = /\s*\((-?\d{1,2}\.\d+), (-?\d{1,3}\.\d+)\)$/;
export const withPosition = (address: string, p: Position | null) => (p ? `${address.replace(TAIL, '').trim()} (${p.lat}, ${p.lng})` : address.trim());
export function splitPosition(address?: string | null): { text: string; position: Position | null } {
  const m = TAIL.exec(address ?? '');
  return { text: (address ?? '').replace(TAIL, ''), position: m ? { lat: Number(m[1]), lng: Number(m[2]) } : null };
}
export const mapUrl = (p: Position) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;

const WHY: Record<number, string> = {
  1: "Accès à la position refusé. Autorisez-le avec l'icône à gauche de l'adresse du site, ou choisissez sur la carte.",
  2: 'Position introuvable pour le moment. Choisissez sur la carte.',
  3: 'La recherche a pris trop de temps. Réessayez ou choisissez sur la carte.',
};

/** Position actuelle (le navigateur demande l'autorisation) ou point choisi sur la carte. */
export function MapPicker({ value, onChange }: { value: Position | null; onChange: (p: Position | null) => void }) {
  const [open, setOpen] = useState(!!value);
  const [z, setZ] = useState(value ? 16 : 12);
  const [view, setView] = useState<Position>(value ?? CASABLANCA);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [width, setWidth] = useState(340);
  const box = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const measure = (el: HTMLDivElement | null) => { box.current = el; if (el && el.clientWidth && el.clientWidth !== width) setWidth(el.clientWidth); };

  const choose = (p: Position) => { setView(p); onChange(p); };
  const locate = () => {
    if (!navigator.geolocation) { setError(WHY[2]); return; }
    setBusy(true); setError(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { setBusy(false); setOpen(true); setZ(16); choose({ lat: round(coords.latitude), lng: round(coords.longitude) }); },
      (e) => { setBusy(false); setOpen(true); setError(WHY[e.code] ?? WHY[2]); },
      { enableHighAccuracy: true, timeout: 12_000 },
    );
  };
  const c = toPx(view, z), left = c.x - width / 2, top = c.y - H / 2, n = 2 ** z;
  const tiles: React.ReactNode[] = [];
  for (let x = Math.floor(left / T); x * T < left + width; x++) for (let y = Math.max(0, Math.floor(top / T)); y < n && y * T < top + H; y++) {
    tiles.push(<img key={`${z}/${x}/${y}`} alt="" draggable={false} src={`https://tile.openstreetmap.org/${z}/${((x % n) + n) % n}/${y}.png`} onError={() => setError('La carte ne se charge pas. Vérifiez votre connexion.')}
      className="pointer-events-none absolute max-w-none select-none" style={{ left: Math.round(x * T - left), top: Math.round(y * T - top), width: T, height: T }} />);
  }
  const at = (dx: number, dy: number, from = c) => toPos(from.x + dx, Math.min(Math.max(from.y + dy, 0), n * T), z);
  const button = 'flex flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium';
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={locate} disabled={busy} className={`${button} border-blue-200 bg-blue-50 text-blue-700 disabled:opacity-60`}><LocateFixed className="h-4 w-4 shrink-0" />{busy ? 'Recherche…' : 'Ma position actuelle'}</button>
        <button type="button" onClick={() => { setOpen(!open); setError(null); }} aria-expanded={open} className={`${button} border-slate-200 bg-white text-slate-700`}><MapIcon className="h-4 w-4 shrink-0" />Choisir sur la carte</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {open && <>
        <div ref={measure} role="application" aria-label="Carte. Flèches pour déplacer." tabIndex={0} style={{ height: H, touchAction: 'none' }}
          className="relative cursor-grab overflow-hidden rounded-xl border border-slate-200 bg-slate-200 active:cursor-grabbing"
          onPointerDown={(e) => { if ((e.target as Element).closest('button,a')) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, cx: c.x, cy: c.y }; }}
          onPointerMove={(e) => { const d = drag.current; if (d) setView(at(d.x - e.clientX, d.y - e.clientY, { x: d.cx, y: d.cy })); }}
          onPointerUp={(e) => {
            const d = drag.current; drag.current = null;
            if (!d) return;
            const moved = Math.hypot(d.x - e.clientX, d.y - e.clientY) > 5;
            const r = e.currentTarget.getBoundingClientRect();
            choose(moved ? at(d.x - e.clientX, d.y - e.clientY, { x: d.cx, y: d.cy }) : at(e.clientX - r.left - width / 2, e.clientY - r.top - H / 2)); // simple appui : le point touché
          }}
          onPointerCancel={() => { drag.current = null; }}
          onKeyDown={(e) => { const k = ({ ArrowLeft: [-40, 0], ArrowRight: [40, 0], ArrowUp: [0, -40], ArrowDown: [0, 40] } as Record<string, number[]>)[e.key]; if (k) { e.preventDefault(); choose(at(k[0], k[1])); } }}>
          {tiles}
          <MapPin className="pointer-events-none absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-full fill-red-500 text-white drop-shadow" />
          <div className="absolute right-2 top-2 flex flex-col overflow-hidden rounded-lg bg-white shadow">
            <button type="button" aria-label="Zoomer" disabled={z >= 18} onClick={() => setZ(z + 1)} className="p-2 disabled:opacity-40"><Plus className="h-4 w-4" /></button>
            <button type="button" aria-label="Dézoomer" disabled={z <= 5} onClick={() => setZ(z - 1)} className="p-2 disabled:opacity-40"><Minus className="h-4 w-4" /></button>
          </div>
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="absolute bottom-0 right-0 bg-white/85 px-1.5 text-[10px] text-slate-700">© OpenStreetMap</a>
        </div>
        {value ? <p className="flex justify-between gap-2 text-xs text-slate-600"><span>Point enregistré : {value.lat}, {value.lng}</span><button type="button" onClick={() => onChange(null)} className="font-medium text-red-600">Retirer</button></p>
          : <p className="text-xs text-slate-600">Touchez la carte ou faites-la glisser pour placer le repère.</p>}
      </>}
    </div>
  );
}
