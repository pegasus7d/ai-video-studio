import type { CaptionTrack, Element } from "@core/timeline-elements.ts";

/**
 * Where a caption line may be drawn, in canvas px — one function for the composition
 * that draws it and the film check that judges it, so the two cannot disagree.
 *
 * Captions are centred in 80% of the width; a drawn narrator stands in the right 28%
 * from 28% down. run_mxkait9n (1080x1920) ran caption words across the narrator's body.
 * With a narrator in the caption band, the column is the side of the frame the narrator
 * is not on. Too narrow a column to read (under 40% of the width) is not taken: the
 * film check then reports the overlap rather than this hiding it.
 */

/** The narrator: a drawn rig, or a talking presenter's still and clips (ADR 0026). */
export const isNarrator = (e: Element): boolean => e.kind === "character" || e.id.startsWith("narrator-");

export interface Zone { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/** Matches v2.ts: type is 5.2% of the height, line-height 1.25. */
const LINE = 0.052 * 1.25;
/** ponytail: three lines is the tallest a 4-word group wraps to in the narrowest column. */
const LINES = 3;
const BOTTOM: Record<CaptionTrack["placement"], number> = { bottom: 0.89, lowerThird: 0.76, center: 0.5 + (LINE * LINES) / 2 };

export function captionZone(
  canvas: { width: number; height: number }, placement: CaptionTrack["placement"], overlays: ReadonlyArray<Element>,
): Zone {
  const { width: W, height: H } = canvas;
  const height = H * LINE * LINES;
  const y = H * BOTTOM[placement] - height;
  let left = W * 0.1;
  let right = W * 0.9;

  const narrators = overlays.filter(isNarrator)
    .map((e) => ({ x: e.frame.x * W, y: e.frame.y * H, w: e.frame.w * W, h: e.frame.h * H }))
    .filter((f) => f.y < y + height && y < f.y + f.h);
  if (narrators.length === 0) return { x: left, y, width: right - left, height };

  left = W * 0.04;
  right = W * 0.96;
  const gap = W * 0.02;
  for (const f of narrators) {
    if (f.x + f.w / 2 >= W / 2) right = Math.min(right, f.x - gap);
    else left = Math.max(left, f.x + f.w + gap);
  }
  return right - left >= W * 0.4
    ? { x: left, y, width: right - left, height }
    : { x: W * 0.1, y, width: W * 0.8, height };
}
