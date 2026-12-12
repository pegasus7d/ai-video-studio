import type { Shot } from "@core/timeline.ts";

/**
 * A Ken Burns rect as a CSS transform, in the order CSS actually applies.
 *
 * A transform list is applied RIGHT TO LEFT. The first version of this wrote
 * `translate(-x%, -y%) scale(1/w)`, so the scale ran first and the translate then
 * moved the element by a percentage of its UNSCALED size — every pan short by the
 * zoom factor, a rect at x = 0.5 under a 2x zoom moving half a frame instead of a
 * whole one. Nothing caught it in a year because nothing had ever rendered this
 * HTML.
 *
 * `scale(s) translate(-x%, -y%)` with `transform-origin: 0 0` is the correct order:
 * translate first, in the element's own coordinates, then scale the result.
 */
export type Rect = Shot["from"];

export function kenBurnsTransform(r: Rect): string {
  // A full-frame rect is the identity. `scale(1) translate(0%, 0%)` is the same
  // picture and reads, to anyone debugging the DOM, as if something is happening.
  if (r.x === 0 && r.y === 0 && r.w === 1 && r.h === 1) return "none";
  const scale = 1 / r.w;
  return `scale(${scale.toFixed(6)}) translate(${(-r.x * 100).toFixed(4)}%, ${(-r.y * 100).toFixed(4)}%)`;
}

/**
 * The same rect as a transform a tween can interpolate: the identity spelled out,
 * because "none" has no numbers to move from (anime.js interpolates the numbers of two
 * strings of one shape).
 */
export function tweenableTransform(r: Rect): string {
  const t = kenBurnsTransform(r);
  return t === "none" ? "scale(1.000000) translate(0.0000%, 0.0000%)" : t;
}

/**
 * Where a point in the unscaled image lands, doing what the browser does.
 *
 * Exists so the tests can check the MAPPING rather than the string: a test that
 * asserts a transform's text passes just as happily when the order is wrong.
 */
export function mapPoint(
  transform: string, p: { x: number; y: number }, width: number, height: number,
): { x: number; y: number } {
  if (transform === "none") return p;
  const scale = Number(/scale\(([-\d.]+)\)/u.exec(transform)?.[1] ?? 1);
  const tx = Number(/translate\(([-\d.]+)%/u.exec(transform)?.[1] ?? 0) / 100;
  const ty = Number(/translate\([-\d.]+%,\s*([-\d.]+)%/u.exec(transform)?.[1] ?? 0) / 100;
  // transform-origin is 0 0, so scaling is about the top-left corner.
  return { x: (p.x + tx * width) * scale, y: (p.y + ty * height) * scale };
}
