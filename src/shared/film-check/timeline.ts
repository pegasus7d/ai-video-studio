import type { TimelineV1 as Timeline, Shot, Segment } from "@core/timeline.ts";
import { line, ranked, THRESHOLDS, type FilmFinding, type FilmRule } from "@shared/film-check/rules.ts";
import { captions, sound } from "@shared/film-check/captions.ts";
import { repeats } from "@shared/film-check/repeats.ts";

/** The rules `checkTimeline` actually evaluates; every other rule is `not_run` from here. */
export const TIMELINE_RULES: ReadonlyArray<FilmRule> = [
  "shot_overlong", "move_imperceptible", "move_lurch", "dead_stretch",
  "caption_flash", "caption_overfull", "caption_at_zero", "last_line_short",
  "first_frame_empty", "blank_span", "film_silent", "repeats_itself",
];

/** Rules about reading a line on the screen: nothing to judge when no line is drawn. */
const READING: ReadonlyArray<FilmRule> = ["caption_flash", "caption_overfull", "caption_at_zero", "last_line_short"];
export const timelineRules = (captionsDrawn: boolean): ReadonlyArray<FilmRule> =>
  (captionsDrawn ? TIMELINE_RULES : TIMELINE_RULES.filter((r) => !READING.includes(r)));

/**
 * What is wrong with this film, as numbers, from the Timeline alone.
 *
 * No browser, no model, no IR change: every rule here is arithmetic over data
 * the compose fold already produced, which is why it is the first slice. It
 * turns "it does not look as good" into a ranked list with a measurement and a
 * floor on every line — the thing this project has never had.
 *
 * One rule is one function so each has its own test and its own name in the
 * message. Rules that need elements or transitions the IR cannot express yet
 * live in `info` (see `rules.ts`), because a check that silently omits what it
 * cannot see teaches the wrong lesson about what is fine.
 */
export function checkTimeline(timeline: Timeline, captionsDrawn = true): FilmFinding[] {
  const seg = timeline.segments[0];
  if (seg === undefined) return [];
  const { width, height } = timeline.canvas;

  return ranked([
    ...seg.shots.flatMap((s, i) => [
      ...shotLength(s, i),
      ...shotMovement(s, width, height),
    ]),
    ...gaps(seg, timeline.canvas.fps),
    ...(captionsDrawn ? captions(seg) : []),
    ...sound(timeline),
    // What the film SAYS, not how long it shows it. The only rule here that reads
    // words rather than time, and the one a viewer notices first.
    ...repeats(seg.shots.map((s) => ({
      id: s.id, startMs: s.startMs, durationMs: s.durationMs,
      cues: seg.captions
        .filter((c) => c.startMs >= s.startMs && c.startMs < s.startMs + s.durationMs)
        .map((c) => c.text),
    }))),
  ]);
}

/** film.md: a scene is about 19 words — nine seconds — and two may reach twelve. */
function shotLength(s: Shot, index: number): FilmFinding[] {
  const { maxShotMs, hardShotMs } = THRESHOLDS.shots;
  if (s.durationMs <= maxShotMs) return [];
  const hard = index >= 2 && s.durationMs > hardShotMs;
  return [{
    rule: "shot_overlong", level: hard ? "P0" : "P1",
    atMs: s.startMs, shot: s.id,
    measured: { durationMs: s.durationMs },
    floor: { maxShotMs, hardShotMs },
    message: line(s.startMs, s.id,
      `on screen ${(s.durationMs / 1000).toFixed(1)}s with one image`,
      "shorten the narration for this beat, or reveal something inside the shot"),
  }];
}

/**
 * How fast the picture actually moves, in pixels a second.
 *
 * The normalised rect is the trap: 12% sounds like motion and is eight pixels
 * a second across a fifteen-second shot. A viewer sees a photograph. The
 * conversion to pixels is the whole value of this rule.
 */
function shotMovement(s: Shot, width: number, height: number): FilmFinding[] {
  const seconds = s.durationMs / 1000;
  if (seconds <= 0) return [];

  const dx = Math.abs(s.to.x - s.from.x) * width;
  const dy = Math.abs(s.to.y - s.from.y) * height;
  const dw = Math.abs(s.to.w - s.from.w) * width;
  const dh = Math.abs(s.to.h - s.from.h) * height;
  const travel = Math.max(dx, dy, dw, dh);

  // Nothing moves at all: that is a dead stretch, a different fault with a
  // different fix, and reporting both would double-count one still image.
  if (travel === 0) {
    if (s.durationMs <= THRESHOLDS.shots.deadStretchMs) return [];
    return [{
      rule: "dead_stretch", level: "P1", atMs: s.startMs, shot: s.id,
      measured: { durationMs: s.durationMs },
      floor: { deadStretchMs: THRESHOLDS.shots.deadStretchMs },
      message: line(s.startMs, s.id,
        `${(s.durationMs / 1000).toFixed(1)}s with nothing changing`,
        "give the shot a move, or cut it shorter"),
    }];
  }

  const pxPerSecond = travel / seconds;
  const { minPxPerSecond, maxPxPerSecond } = THRESHOLDS.motion;
  if (pxPerSecond < minPxPerSecond) {
    return [{
      rule: "move_imperceptible", level: "P1", atMs: s.startMs, shot: s.id,
      measured: { pxPerSecond: Math.round(pxPerSecond * 10) / 10 },
      floor: { minPxPerSecond },
      message: line(s.startMs, s.id,
        `the move travels ${pxPerSecond.toFixed(1)} px/s, below what anyone sees`,
        `push further, or shorten the shot — ${minPxPerSecond} px/s is the floor`),
    }];
  }
  if (pxPerSecond > maxPxPerSecond) {
    return [{
      rule: "move_lurch", level: "P1", atMs: s.startMs, shot: s.id,
      measured: { pxPerSecond: Math.round(pxPerSecond) },
      floor: { maxPxPerSecond },
      message: line(s.startMs, s.id,
        `the move travels ${Math.round(pxPerSecond)} px/s, which reads as a lurch`,
        "give the shot more time, or push less far"),
    }];
  }
  return [];
}

/** The first frame is the thumbnail, and shots abut by invariant. */
function gaps(seg: Segment, fps: number): FilmFinding[] {
  const out: FilmFinding[] = [];
  const ordered = [...seg.shots].sort((a, b) => a.startMs - b.startMs);
  const first = ordered[0];

  if (first === undefined || first.startMs > 0) {
    out.push({
      rule: "first_frame_empty", level: "P0", atMs: 0,
      measured: { startsAtMs: first?.startMs ?? 0 }, floor: { startsAtMs: 0 },
      message: line(0, undefined,
        "the film opens on nothing, and that frame is the thumbnail",
        "start the first shot at zero"),
    });
  }

  const frameMs = 1000 / fps;
  for (const [i, s] of ordered.entries()) {
    const next = ordered[i + 1];
    if (next === undefined) continue;
    const gap = next.startMs - (s.startMs + s.durationMs);
    if (gap < frameMs) continue;
    out.push({
      rule: "blank_span", level: "P0", atMs: s.startMs + s.durationMs, shot: next.id,
      measured: { gapMs: Math.round(gap) }, floor: { frameMs: Math.round(frameMs) },
      message: line(s.startMs + s.durationMs, next.id,
        `${Math.round(gap)}ms of nothing between two shots`,
        "abut them, or hold the outgoing shot across the gap"),
    });
  }
  return out;
}
