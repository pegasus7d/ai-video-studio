import type { TimelineV2 } from "@core/timeline.ts";
import { captionZone } from "@shared/composition/caption-zone.ts";
import { line, type FilmFinding } from "@shared/film-check/rules.ts";

/**
 * Captions drawn across the drawn narrator (run_mxkait9n: caption words over its body).
 *
 * Geometry over the Timeline: the caption column the composition draws, against every
 * character overlay's frame. The composition steers captions to the free side, so
 * this fires when no readable column exists — a narrator too wide or too central.
 */
export function checkNarrator(t: TimelineV2): FilmFinding[] {
  const seg = t.segments[0];
  if (seg === undefined || seg.captions.cues.length === 0) return [];
  const { width: W, height: H } = t.canvas;
  const zone = captionZone(t.canvas, seg.captions.placement, seg.overlays);

  return seg.overlays.filter((e) => e.kind === "character").flatMap((e) => {
    const fx = e.frame.x * W, fy = e.frame.y * H;
    const ox = Math.min(zone.x + zone.width, fx + e.frame.w * W) - Math.max(zone.x, fx);
    const oy = Math.min(zone.y + zone.height, fy + e.frame.h * H) - Math.max(zone.y, fy);
    if (ox <= 0 || oy <= 0) return [];
    const at = seg.startMs + e.startMs;
    return [{
      rule: "caption_over_narrator" as const, level: "P1" as const, atMs: at,
      measured: { overlapPx2: Math.round(ox * oy) }, floor: { overlapPx2: 0 },
      message: line(at, e.id, "captions are drawn across the narrator",
        "move the narrator to one side, or make it narrower, so captions have a clear column"),
      element: e.id,
    }];
  });
}
