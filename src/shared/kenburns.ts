import type { KenBurnsRect } from "@core/timeline.ts";
import { THRESHOLDS } from "@shared/film-check/rules.ts";
import type { Point } from "@shared/demo-zoom.ts";
import { CENTRE, subMoves } from "@shared/sub-shots.ts";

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

type Move = { from: KenBurnsRect; to: KenBurnsRect };
const same = (a: Move, b: Move): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * One beat's shots: its picture, or several of the person's pictures splitting the
 * beat evenly, each with its own move. The first keeps the beat's id, so an edit
 * naming the shot still finds it; the rest are `<id>-1`, `<id>-2`. Only the PICTURE
 * changes inside a beat — narration and captions are placed by the beat, untouched.
 *
 * `after` is the previous shot's move when this beat HOLDS the same picture (fewer
 * pictures than beats). Seeds 2k and 2k+1 are mirror moves — in to a corner, then
 * back out of it — so a held picture played its move backwards. A held beat takes
 * the first nearby move that is neither that reverse nor a repeat. Only held beats:
 * every other film keeps exactly the moves it always had.
 *
 * A shot the film check would call overlong (`maxShotMs`) becomes several moves over
 * its picture (`sub-shots.ts`), pushing to `focus[assetId]`; the first keeps the id,
 * the rest are `<id>-m1`, `<id>-m2`. Shorter shots, and a move an edit asked for,
 * are untouched — every film without an overlong shot is the film it was.
 */
export function beatShots(beat: {
  id: string; assets: ReadonlyArray<string>; startMs: number; durationMs: number; seed: number;
  motion?: Move | undefined; after?: Move | undefined; focus?: Readonly<Record<string, Point>> | undefined;
}): Array<{ id: string; assetId: string; startMs: number; durationMs: number } & Move> {
  const n = Math.max(1, beat.assets.length);
  return beat.assets.flatMap((assetId, k) => {
    const startMs = beat.startMs + Math.round((k * beat.durationMs) / n);
    const durationMs = beat.startMs + Math.round(((k + 1) * beat.durationMs) / n) - startMs;
    const id = k === 0 ? beat.id : `${beat.id}-${k}`;
    const asked = k === 0 ? beat.motion : undefined;
    if (asked === undefined && durationMs > THRESHOLDS.shots.maxShotMs) {
      return subMoves(durationMs, beat.seed + k, beat.focus?.[assetId] ?? CENTRE).map((m, j) => ({
        id: j === 0 ? id : `${id}-m${j}`, assetId, startMs: startMs + m.offsetMs, durationMs: m.durationMs, from: m.from, to: m.to,
      }));
    }
    const pick = (j: number): Move => kenBurnsPair({ seed: beat.seed + k + j, durationMs });
    const prev = k === 0 ? beat.after : undefined;
    const move = asked ?? (prev === undefined ? pick(0)
      : [0, 1, 2, 3].map(pick).find((m) => !same(m, prev) && !same(m, { from: prev.to, to: prev.from })) ?? pick(0));
    return [{ id, assetId, startMs, durationMs, ...move }];
  });
}
