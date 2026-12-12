import type { TimelineV2 } from "@core/timeline.ts";
import { DEMO_LIMITS, demoParams, landed, zoomView } from "@shared/demo-zoom.ts";
import { line, type FilmFinding, type FilmRule } from "@shared/film-check/rules.ts";

/** The rules `checkDemo` evaluates; every other rule is `not_run` from here. */
export const DEMO_RULES: ReadonlyArray<FilmRule> = ["zoom_off_target", "cursor_size"];

/**
 * A product demo's two geometric promises (plan 07 §4.2), read from the Timeline's
 * block params — arithmetic, no browser: the golden render test is what proves the
 * block draws what this arithmetic says.
 *
 * - `zoom_off_target`: at the hold, the clicked point is more than 2 % of the frame
 *   from centre, because the zoom is clamped at the screen's edge.
 * - `cursor_size`: the pointer is outside 4–7 % of the frame — too small to follow,
 *   or big enough to cover what it points at.
 */
export function checkDemo(t: TimelineV2): FilmFinding[] {
  const out: FilmFinding[] = [];
  for (const seg of t.segments) {
    for (const shot of seg.shots) {
      for (const e of shot.elements) {
        if (e.kind !== "block" || (e.blockId !== "focus-zoom" && e.blockId !== "cursor")) continue;
        const atMs = seg.startMs + shot.startMs + e.startMs;
        const p = demoParams(e.blockId, e.params);
        if (e.blockId === "focus-zoom") {
          const target = { x: Number(p["targetX"]), y: Number(p["targetY"]) };
          const at = landed(target, zoomView(target, Number(p["scale"])));
          const offX = Math.abs(at.x - 0.5);
          const offY = Math.abs(at.y - 0.5);
          if (Math.max(offX, offY) <= DEMO_LIMITS.offCentre) continue;
          out.push({
            rule: "zoom_off_target", level: "P1", atMs, shot: shot.id, element: e.id,
            measured: { offX: round(offX), offY: round(offY), scale: Number(p["scale"]) },
            floor: { maxOff: DEMO_LIMITS.offCentre },
            message: line(atMs, shot.id,
              `the zoom holds with its target ${pct(Math.max(offX, offY))} off centre — the screen's edge stops it`,
              "zoom less, or point at it with a callout instead of a zoom"),
          });
        } else {
          const size = Number(p["size"]);
          const { min, max } = DEMO_LIMITS.cursor;
          if (size >= min && size <= max) continue;
          out.push({
            rule: "cursor_size", level: "P1", atMs, shot: shot.id, element: e.id,
            measured: { size }, floor: { min, max },
            message: line(atMs, shot.id,
              `the cursor is ${pct(size)} of the frame`,
              `size it between ${pct(min)} and ${pct(max)}`),
          });
        }
      }
    }
  }
  return out;
}

const round = (v: number): number => Math.round(v * 1000) / 1000;
const pct = (v: number): string => `${(v * 100).toFixed(1)}%`;
