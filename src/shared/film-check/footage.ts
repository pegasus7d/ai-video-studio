import type { TimelineV1, TimelineV2 } from "@core/timeline.ts";
import type { FilmFinding, FilmRule } from "@shared/film-check/rules.ts";
import { checkTimeline } from "@shared/film-check/timeline.ts";

/**
 * The Timeline rules that mean something for a footage film (S7). The rest are about
 * narrated stills — a twenty-second phone clip is not an overlong shot, a clip has no
 * Ken Burns to lurch — so from here they are `not_run`, never a pass.
 */
export const FOOTAGE_RULES: ReadonlyArray<FilmRule> = ["first_frame_empty", "blank_span", "film_silent"];

export function checkFootage(t: TimelineV2): FilmFinding[] {
  const full = { x: 0, y: 0, w: 1, h: 1 };
  // The base track, as the v1 rules read it: where each clip is, and whether there is sound.
  const view: TimelineV1 = {
    version: 1, canvas: t.canvas, assets: t.assets,
    segments: t.segments.map((seg) => ({
      id: seg.id, kind: seg.kind, startMs: seg.startMs, durationMs: seg.durationMs, captions: seg.captions.cues,
      shots: seg.shots.map((s) => ({ id: s.id, assetId: s.id, startMs: s.startMs, durationMs: s.durationMs, from: full, to: full })),
    })),
    audio: t.audio.map((a) => ({ id: a.id, assetId: a.assetId, role: a.role === "source" ? "sfx" : a.role, startMs: a.startMs, gainDb: a.gainDb })),
  };
  // "No bed under the narration" is advice for a narrated film; silence itself is a fault in any.
  return checkTimeline(view).filter((f) => FOOTAGE_RULES.includes(f.rule) && !(f.rule === "film_silent" && f.level === "P2"));
}
