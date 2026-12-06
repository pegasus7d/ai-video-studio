import type { KenBurnsRect } from "@core/timeline.ts";

/**
 * Deterministic slow pan/zoom for one shot. Stills over narration is the genre
 * convention (ADR 0014); this is the only motion the long-form body has.
 */
export interface KenBurnsOptions {
  readonly seed: number;
  /** How far in to push, e.g. 0.12 == the tight end of the move covers 88% of the frame. */
  readonly zoom?: number;
}

export function kenBurnsPair(opts: KenBurnsOptions): { from: KenBurnsRect; to: KenBurnsRect } {
  const zoom = clamp(opts.zoom ?? 0.12, 0.01, 0.5);
  const seed = Math.abs(Math.trunc(opts.seed));

  const tight = 1 - zoom;
  // Alternate direction per shot so consecutive images do not all drift the same way.
  const zoomingIn = seed % 2 === 0;
  const wide: KenBurnsRect = { x: 0, y: 0, w: 1, h: 1 };

  // Park the tight rect in one of four corners, chosen by the seed.
  const corner = Math.floor(seed / 2) % 4;
  const offset = 1 - tight;
  const close: KenBurnsRect = {
    x: corner === 1 || corner === 3 ? offset : 0,
    y: corner === 2 || corner === 3 ? offset : 0,
    w: tight,
    h: tight,
  };

  return zoomingIn ? { from: wide, to: close } : { from: close, to: wide };
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}
