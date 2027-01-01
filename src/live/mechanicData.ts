import { useRemote } from '../shared/section';

export const AREA = {
  radius: 25, workingDays: ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'], startTime: '08:00', endTime: '20:00', breakStart: '12:00', breakEnd: '13:00',
  isAvailableNow: true, acceptsUrgentJobs: true, acceptsScheduledJobs: true,
};

export interface Activity {
  offers_sent: number; offers_accepted: number; jobs_completed: number; jobs_active: number; earned: number; commission: number;
  completion_rate: number | null; rating: number; review_count: number; days: { date: string; jobs: number; earned: number }[];
}
const NONE: Activity = { offers_sent: 0, offers_accepted: 0, jobs_completed: 0, jobs_active: 0, earned: 0, commission: 0, completion_rate: null, rating: 0, review_count: 0, days: [] };
export const useActivity = (): Activity => useRemote<Activity>('/api/v1/me/activity', NONE, (r) => r).data ?? NONE;

const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Barres du graphique : 7 derniers jours, 6 derniers mois, ou 3 dernières années. */
export function periods(days: Activity['days'], range: 'week' | 'month' | 'year') {
  const now = new Date();
  const sum = (prefix: string, label: string) => {
    const rows = days.filter((d) => d.date.startsWith(prefix));
    return { label, jobs: rows.reduce((s, d) => s + d.jobs, 0), earnings: rows.reduce((s, d) => s + d.earned, 0) };
  };
  if (range === 'week') return [...Array(7)].map((_, i) => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i); return sum(key(d), d.toLocaleDateString('fr-FR', { weekday: 'short' })); });
  if (range === 'month') return [...Array(6)].map((_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1); return sum(key(d).slice(0, 7), d.toLocaleDateString('fr-FR', { month: 'short' })); });
  return [...Array(3)].map((_, i) => sum(String(now.getFullYear() - 2 + i), String(now.getFullYear() - 2 + i)));
}
