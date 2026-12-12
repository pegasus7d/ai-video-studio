import type { KenBurnsRect } from "@core/timeline.ts";
import type { Point } from "@shared/demo-zoom.ts";

/**
 * A long shot as several moves over the same picture.
 *
 * run_mxkeuevl held one supplied photo for 12.2 s under a single 27% pull and the
 * owner said "animation did not happen": one slow move across twelve seconds is a
 * photograph. HyperFrames' films run 1.8–3 s a shot "with motion inside them". So any
 * shot over 4 s (owner: "a picture should never sit on one move for long") is cut into
 * moves of at most ~4 s — push to
 * what the picture is about, pan across, pull back to wide — each starting where the
 * last ended, so the cut between them is invisible: one camera, changing its mind.
 * Narration and captions are placed by the beat and never see this.
 */
export const MAX_MOVE_MS = 4000;

type Move = { from: KenBurnsRect; to: KenBurnsRect };
export const CENTRE: Point = { x: 0.5, y: 0.5 };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * The moves, in order, with their lengths; they sum to `durationMs` exactly. `seed`'s
 * parity picks which side the camera visits first, so a picture held across two
 * beats does not repeat itself.
 */
export function subMoves(durationMs: number, seed: number, focus: Point = CENTRE): Array<{ offsetMs: number; durationMs: number } & Move> {
  const n = Math.max(2, Math.ceil(durationMs / MAX_MOVE_MS));
  // ~5% of the frame a second (~96 px/s at 1920 over 3 s): seen, never a lurch (film check: 20–160 px/s).
  const zoom = clamp(0.05 * (durationMs / n / 1000), 0.08, 0.2);
  const w = 1 - zoom;
  const offset = 1 - w;
  const wide: KenBurnsRect = { x: 0, y: 0, w: 1, h: 1 };
  // A tight rect of side `w` centred on the region of interest, kept inside the picture.
  const on = (p: Point, side: number): KenBurnsRect => ({
    x: clamp(clamp(p.x, 0, 1) - side / 2, 0, 1 - side), y: clamp(clamp(p.y, 0, 1) - side / 2, 0, 1 - side), w: side, h: side,
  });
  const roi = on(focus, w);
  // The lateral pan goes to the far side, so a centred subject still gets a real pan.
  const side: KenBurnsRect = { ...roi, x: roi.x <= offset / 2 ? offset : 0 };
  // Then, on a long shot, a closer look at the subject (≤ 24%: the pull from it stays under the lurch floor).
  const closer = on(focus, 1 - Math.min(zoom * 1.5, 0.24));
  const [a, b] = Math.abs(Math.trunc(seed)) % 2 === 0 ? [roi, side] : [side, roi];
  const middle = [a, b, closer];
  const keys = [wide, ...Array.from({ length: n - 1 }, (_, k) => middle[k % 3]!), wide];
  return keys.slice(1).map((to, k) => {
    const offsetMs = Math.round((k * durationMs) / n);
    return { offsetMs, durationMs: Math.round(((k + 1) * durationMs) / n) - offsetMs, from: keys[k]!, to };
  });
}

/**
 * Shots as a person names them: each `<id>-mN` folded back into `<id>`, whose span it
 * extends. An edit, a title and the editor's shot list all mean the beat's picture,
 * not one move of it — a retime checked against a 3 s move of a 12 s beat would pass
 * the check and then fail the fold.
 */
export function namedShots<S extends { id: string; startMs: number; durationMs: number }>(shots: ReadonlyArray<S>): S[] {
  const out: S[] = [];
  for (const s of [...shots].sort((a, b) => a.startMs - b.startMs)) {
    const parent = /-m\d+$/u.test(s.id) ? out.findLast((p) => p.id === s.id.replace(/-m\d+$/u, "")) : undefined;
    if (parent === undefined) out.push({ ...s });
    else parent.durationMs = s.startMs + s.durationMs - parent.startMs;
  }
  return out;
}
