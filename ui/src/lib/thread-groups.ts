import type { ThreadSummary } from "@/lib/use-thread";

/**
 * Conversations, in dated groups.
 *
 * The title is taken from the first thing asked for, so making the same film nine
 * times produces nine identical rows — which is exactly what the rail looked like.
 * The date is the only thing that tells them apart, and the grouping is what lets
 * someone find this morning's without reading all nine.
 *
 * The groups are the ones every chat product settled on, and for a reason worth
 * keeping: people remember recent things by day and older things by month.
 */
export interface ThreadGroup {
  readonly label: string;
  readonly threads: ThreadSummary[];
}

const startOfDay = (ms: number): number => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Which bucket, and how it sorts. Lower sorts first; months sort by their own time. */
function bucket(ms: number, now: number): { label: string; rank: number } {
  const today = startOfDay(now);
  const days = Math.round((today - startOfDay(ms)) / 86_400_000);
  if (days <= 0) return { label: "Today", rank: 0 };
  if (days === 1) return { label: "Yesterday", rank: 1 };
  if (days <= 7) return { label: "Previous 7 days", rank: 2 };
  const d = new Date(ms);
  // The year is always shown rather than only when it differs: "November" alone is
  // ambiguous the moment a project is a year old, and that ambiguity is invisible.
  return { label: `${MONTHS[d.getMonth()]} ${d.getFullYear()}`, rank: 3 + (8_640_000_000_000 - ms) / 1e9 };
}

export function groupThreads(threads: ThreadSummary[], now: number): ThreadGroup[] {
  const by = new Map<string, { rank: number; threads: ThreadSummary[] }>();
  for (const t of [...threads].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const { label, rank } = bucket(t.updatedAt, now);
    const g = by.get(label) ?? { rank, threads: [] };
    g.threads.push(t);
    by.set(label, g);
  }
  return [...by.entries()]
    .sort((a, b) => a[1].rank - b[1].rank)
    .map(([label, g]) => ({ label, threads: g.threads }));
}

/**
 * What goes on the row itself.
 *
 * A clock time for today, because that is what distinguishes two runs an hour apart;
 * a date for anything older, because by then the hour tells you nothing.
 */
export function shortTime(ms: number, now: number): string {
  const d = new Date(ms);
  if (startOfDay(ms) === startOfDay(now)) {
    return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
