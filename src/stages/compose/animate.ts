import { TimelineV2, type Timeline } from "@core/timeline.ts";
import type { ShotV2 } from "@core/timeline-elements.ts";
import { upgrade } from "@core/timeline-upgrade.ts";
import { clipFit } from "@shared/animate.ts";
import type { ComposeInput } from "@stages/compose/build.ts";
import { namedShots } from "@shared/sub-shots.ts";

/**
 * Image-to-video in the film (ADR 0027): an animated beat's shot plays its clip full
 * frame, over the still the clip starts on — held, not moved, so where the clip ends
 * early (a shot retimed past four times its length) the picture does not jump.
 * Nothing animated, and the film is returned as it was: still, v1, ffmpeg-renderable.
 *
 * An overlong animated beat was split into moves (`sub-shots.ts`); they fold back into
 * one shot spanning the beat, so the clip covers all of it instead of the first move
 * and then a jump back to the still. A beat without a clip keeps its moves.
 */
export function withAnimation(film: Timeline, input: ComposeInput): Timeline {
  const clips = new Map(input.beats.filter((b) => b.animation !== undefined)
    .map((b) => [`shot-${String(b.index).padStart(4, "0")}`, b.animation!]));
  const t = upgrade(film);
  if (!t.segments.some((seg) => seg.shots.some((s) => clips.has(s.id)))) return film;

  return TimelineV2.parse({
    ...t,
    segments: t.segments.map((seg) => ({
      ...seg,
      shots: spanAnimated(seg.shots, clips).map((shot) => {
        const anim = clips.get(shot.id);
        if (anim === undefined) return shot;
        const fit = clipFit(anim.durationMs, shot.durationMs);
        const still = shot.elements.map((e) => (e.kind === "image" ? (({ kenBurns: _, ...rest }) => rest)(e) : e));
        const top = Math.max(0, ...shot.elements.map((e) => e.z)) + 1;
        return { ...shot, elements: [...still, {
          id: `${shot.id}-anim`, kind: "video", assetId: anim.assetId, inMs: 0, rate: fit.rate, fit: "cover", keepAudio: false,
          startMs: 0, durationMs: fit.durationMs, z: top, frame: { x: 0, y: 0, w: 1, h: 1 }, motion: [],
        }] };
      }),
    })),
  });
}

/** Each animated beat's `-mN` moves folded into its first shot, which (with every element that ran to its end) then spans the beat. */
function spanAnimated(shots: ReadonlyArray<ShotV2>, clips: ReadonlyMap<string, unknown>): ShotV2[] {
  const move = /-m\d+$/u;
  const span = new Map(namedShots(shots).map((s) => [s.id, s.durationMs]));
  return shots.filter((s) => !(move.test(s.id) && clips.has(s.id.replace(move, "")))).map((s) => {
    const d = clips.has(s.id) ? span.get(s.id) ?? s.durationMs : s.durationMs;
    if (d === s.durationMs) return s;
    return { ...s, durationMs: d, elements: s.elements.map((e) => (e.startMs + e.durationMs === s.durationMs ? { ...e, durationMs: d - e.startMs } : e)) };
  });
}
