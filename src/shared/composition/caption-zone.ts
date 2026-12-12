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
 *
 * Inside what the platform leaves (report youtube-look Part 1): on an upright canvas a
 * Short's title, channel and caption own the bottom quarter and its buttons the right
 * fifth, so the column there is 6-80 % of the width and ends at 75 % of the height. A
 * landscape film keeps the 10-90 % column it always had.
 */

/** The narrator: a drawn rig, or a talking presenter's still and clips (ADR 0026). */
export const isNarrator = (e: Element): boolean => e.kind === "character" || e.id.startsWith("narrator-");

export interface Zone { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/**
 * Caption type, as an em: Shorts-sized — 5.5 % of an upright frame's height (106 px on
 * 1920, no more than a tenth of its width), 4 % of a landscape one's (43 px on 1080).
 * The owner, on run_mxkhpf9a: the 76 px ASS size libass drew as a 43 px face was too small.
 */
export const captionPx = (c: { width: number; height: number }): number =>
  Math.round(c.height > c.width ? Math.min(c.height * 0.055, c.width * 0.1) : c.height * 0.04);
/** ponytail: three lines is the tallest a 4-word group wraps to in the narrowest column. */
const LINES = 3;
const SAFE = {
  wide: { left: 0.1, right: 0.9, nearLeft: 0.04, nearRight: 0.96, bottom: 0.89, lowerThird: 0.76 },
  tall: { left: 0.06, right: 0.8, nearLeft: 0.06, nearRight: 0.8, bottom: 0.75, lowerThird: 0.66 },
} as const;

export function captionZone(
  canvas: { width: number; height: number }, placement: CaptionTrack["placement"], overlays: ReadonlyArray<Element>,
): Zone {
  const { width: W, height: H } = canvas;
  const safe = H > W ? SAFE.tall : SAFE.wide;
  const height = captionPx(canvas) * 1.25 * LINES;
  const y = placement === "center" ? (H - height) / 2 : H * safe[placement] - height;
  let left = W * safe.left;
  let right = W * safe.right;

  const narrators = overlays.filter(isNarrator)
    .map((e) => ({ x: e.frame.x * W, y: e.frame.y * H, w: e.frame.w * W, h: e.frame.h * H }))
    .filter((f) => f.y < y + height && y < f.y + f.h);
  if (narrators.length === 0) return { x: left, y, width: right - left, height };

  left = W * safe.nearLeft;
  right = W * safe.nearRight;
  const gap = W * 0.02;
  for (const f of narrators) {
    if (f.x + f.w / 2 >= W / 2) right = Math.min(right, f.x - gap);
    else left = Math.max(left, f.x + f.w + gap);
  }
  return right - left >= W * 0.4
    ? { x: left, y, width: right - left, height }
    : { x: W * safe.left, y, width: W * (safe.right - safe.left), height };
}
