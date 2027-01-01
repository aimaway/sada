import React, { useEffect, useState } from 'react';
import { portalApi } from '../shared/apiClient';
import { IS_DEMO } from '../shared/runtime';
import { privateImage } from './PrivateImage';

/** Photo de la voiture, ou 🚗. Le fichier est chiffré et lisible par son propriétaire seulement. */
export function VehiclePhoto({ id, url, className = 'h-16 w-16' }: { id?: number | null; url?: string | null; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (IS_DEMO || !id) { setSrc(null); return; }
    let alive = true, made: string | null = null;
    privateImage(id).then((u) => { made = u; if (alive) setSrc(u); else URL.revokeObjectURL(u); }).catch(() => undefined);
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [id]);
  const shown = url ?? src;
  return <div className={`${className} flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-100 text-3xl`}>{shown ? <img src={shown} alt="Photo du véhicule" className="h-full w-full object-cover" /> : '🚗'}</div>;
}

export async function uploadVehiclePhoto(file: File): Promise<number> {
  const data = new FormData(); data.append('kind', 'document'); data.append('file', file);
  return (await portalApi('/api/v1/me/files', { method: 'POST', body: data })).id;
}
export const removePhoto = (id?: number | null) => { if (!IS_DEMO && id) void portalApi(`/api/v1/me/files/${id}`, { method: 'DELETE' }).catch(() => undefined); };
