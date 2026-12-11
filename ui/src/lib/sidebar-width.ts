/**
 * How wide the rail is, and remembering it.
 *
 * Not decoration: "The last climb of Mallory and Irvine" is cut to "The last climb of
 * Mallory a…" at the old fixed 260px, and a list of nine of those is unreadable.
 * Widening is how the list becomes usable, so it has to persist — a width that reset
 * on reload would be set over and over and never kept.
 */
export const MIN_WIDTH = 220;
export const MAX_WIDTH = 520;
export const DEFAULT_WIDTH = 260;

const KEY = "avs.sidebar.width";

/** Clamped on the way in AND on the way out: storage is a file a person can edit. */
export const clampWidth = (px: number): number =>
  Number.isFinite(px) ? Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(px))) : DEFAULT_WIDTH;

export function loadWidth(): number {
  try {
    const raw = localStorage.getItem(KEY);
    return raw === null ? DEFAULT_WIDTH : clampWidth(Number(raw));
  } catch {
    return DEFAULT_WIDTH;
  }
}

export function saveWidth(px: number): void {
  try {
    localStorage.setItem(KEY, String(clampWidth(px)));
  } catch {
    // A browser with storage disabled gets a rail that forgets, not one that breaks.
  }
}
