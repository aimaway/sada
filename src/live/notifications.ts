import { useEffect } from 'react';
import { IS_DEMO } from '../shared/runtime';
import { useSection } from '../shared/section';
import { useToast } from '../shared/notify';

const CHANNELS = ['push', 'email', 'whatsapp', 'sms'];
interface Prefs { muted: string[]; sms: boolean; quiet: { enabled: boolean; start: string; end: string } }
const EMPTY: Prefs = { muted: [], sms: true, quiet: { enabled: false, start: '22:00', end: '08:00' } };

/**
 * Relie un écran de préférences d'origine au serveur, qui s'en sert avant chaque SMS.
 * `load` remplit les boutons ; `save` renvoie leur état.
 */
export function useNotificationPrefs(load: (flags: Record<string, boolean>, quiet: { enabled: boolean; from: string; to: string }) => void, keys: string[]) {
  const toast = useToast();
  const stored = useSection<Prefs>('notifications', EMPTY, EMPTY);
  useEffect(() => {
    if (IS_DEMO || !stored.ready) return;
    const { muted, sms, quiet } = stored.value;
    const flags = Object.fromEntries(keys.map((k) => [k, CHANNELS.includes(k) ? k === 'sms' && sms : !muted.includes(k)]));
    load(flags, { enabled: quiet.enabled, from: quiet.start, to: quiet.end });
  }, [stored.ready]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    /** Faux, avec une explication, pour un canal qui n'est pas encore branché. */
    canToggle(key: string): boolean {
      if (IS_DEMO || key === 'sms' || !CHANNELS.includes(key)) return true;
      toast('Ce canal ouvre bientôt. Les SMS et les notifications de l\'application fonctionnent déjà.');
      return false;
    },
    save: (flags: Record<string, boolean>, quiet: { enabled: boolean; from: string; to: string }) => stored.save({
      muted: keys.filter((k) => !CHANNELS.includes(k) && !flags[k]), sms: !!flags.sms, quiet: { enabled: quiet.enabled, start: quiet.from, end: quiet.to },
    }),
  };
}
