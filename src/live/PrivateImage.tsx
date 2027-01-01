import React, { useEffect } from 'react';
import { API_BASE } from '../shared/runtime';

/** Charge une pièce privée avec la session en cours. */
export async function privateImage(id: string | number): Promise<string> {
  const r = await fetch(`${API_BASE}/api/v1/me/files/${id}/content`, { credentials: 'include' });
  if (!r.ok) throw new Error('Document introuvable.');
  return URL.createObjectURL(await r.blob());
}

export function PrivateViewer({ src, close }: { src: string; close: () => void }) {
  useEffect(() => () => URL.revokeObjectURL(src), [src]);
  return (
    <div role="dialog" aria-label="Document" className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-black/80 p-4" onClick={close}>
      <img src={src} alt="Document" className="max-h-[80vh] max-w-full rounded-xl" />
      <button onClick={close} className="rounded-xl bg-white px-5 py-2.5 text-sm font-medium">Fermer</button>
    </div>
  );
}
