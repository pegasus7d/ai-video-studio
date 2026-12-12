import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

/**
 * Where a focus zoom puts the screen, as numbers (plan 07 §4.2, [HF §B]).
 *
 * The screenshot is scaled about its top-left corner and shifted so the target lands
 * on the centre of the frame — unless that would pull an edge of the screen into the
 * frame, in which case it is clamped and the target lands off centre. That clamp is
 * the whole of `zoom_off_target`: a corner button cannot be centred at 2x, and the
 * check says so with the distance rather than the zoom silently showing grey.
 *
 * `compositions/blocks/focus-zoom/block.html` does the same arithmetic in the page;
 * the browser golden (`test/providers/demo-blocks.test.ts`) is what keeps the two
 * equal.
 */
export interface Point { readonly x: number; readonly y: number }
/** The screen's scale and its top-left corner, in fractions of the frame. */
interface ZoomView { readonly scale: number; readonly x: number; readonly y: number }

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function zoomView(target: Point, scale: number): ZoomView {
  const s = Math.max(1, scale);
  return { scale: s, x: clamp(0.5 - target.x * s, 1 - s, 0), y: clamp(0.5 - target.y * s, 1 - s, 0) };
}

/** The block's own ceiling (`focus-zoom/block.yaml`); past it a 720p screenshot is mush. */
const MAX_SCALE = 3;

/**
 * As far as the zoom must go to centre the target, never less than `base` and never
 * past 3x. A target nothing up to 3x can centre keeps `base`: zooming harder would
 * only blur a view that still holds it off centre, and `zoom_off_target` says so.
 */
export function scaleFor(target: Point, base: number): number {
  const need = 0.5 / Math.min(target.x, 1 - target.x, target.y, 1 - target.y);
  return need <= MAX_SCALE ? Math.max(base, need) : base;
}

/** Where a point of the screen is drawn in the frame under a view. */
export const landed = (p: Point, v: ZoomView): Point => ({ x: p.x * v.scale + v.x, y: p.y * v.scale + v.y });

/** Ours, from [HF §B]: "zoom centre within 2 % of target", and a cursor of 4–7 % of the frame. */
export const DEMO_LIMITS = { offCentre: 0.02, cursor: { min: 0.04, max: 0.07 } } as const;

/**
 * A block element's params under its manifest's defaults.
 * ponytail: reads the yaml itself; S5's `paramsOf` (src/shared/composition/v2-blocks.ts) replaces it once merged.
 */
export function demoParams(blockId: string, params: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const manifest = parse(readFileSync(join("compositions/blocks", blockId, "block.yaml"), "utf8")) as
    { variables: Record<string, { default: unknown }> };
  const defaults = Object.fromEntries(Object.entries(manifest.variables).map(([k, v]) => [k, v.default]));
  return { ...defaults, ...params };
}
