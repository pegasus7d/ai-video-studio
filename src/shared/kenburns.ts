import type { KenBurnsRect } from "@core/timeline.ts";

/**
 * Deterministic slow pan/zoom for one shot. Stills over narration is the genre
 * convention (ADR 0014); this is the only motion the long-form body has.
 */
export interface KenBurnsOptions {
  readonly seed: number;
  /** How far in to push, e.g. 0.12 == the tight end of the move covers 88% of the frame. */
  readonly zoom?: number;
  /**
   * How long this shot is on screen. The move scales with it.
   *
   * A fixed 12% push over a fifteen-second shot moves about eight pixels a
   * second at 1080p, which is below the threshold at which anyone sees motion
   * at all — three deep-sea images over forty-five seconds read as a slideshow
   * however good the transitions were. HyperFrames measures its own films at
   * shots of 1.8-3 seconds "with motion inside them"; ours are as long as their
   * narration, so the amplitude has to do the work instead of the cut.
   *
   * Not one bigger number for everything: a 30% push across two seconds is a
   * lurch. Omitted, the move is exactly what it always was.
   */
  readonly durationMs?: number;
}

export function kenBurnsPair(opts: KenBurnsOptions): { from: KenBurnsRect; to: KenBurnsRect } {
  const zoom = clamp(opts.zoom ?? paceFor(opts.durationMs ?? 0), 0.01, 0.5);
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

/**
 * How far to push, given how long the shot lasts.
 *
 * Roughly constant apparent speed: about 2.2% of the frame a second, so a
 * two-second shot moves ~5% and a fifteen-second shot ~33%. Capped at a third,
 * because past that a 1280px generation upscaled to 1920 is visibly soft and
 * the crop starts cutting heads off.
 */
function paceFor(durationMs: number): number {
  if (durationMs <= 0) return 0.12;
  return clamp((durationMs / 1000) * 0.022, 0.05, 0.33);
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}
