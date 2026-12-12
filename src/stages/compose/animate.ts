import { TimelineV2, type Timeline } from "@core/timeline.ts";
import type { ShotV2 } from "@core/timeline-elements.ts";
import { upgrade } from "@core/timeline-upgrade.ts";
import { clipFit } from "@shared/animate.ts";
import type { ComposeInput } from "@stages/compose/build.ts";
import { namedShots } from "@shared/sub-shots.ts";

/**
 * Image-to-video in the film (ADR 0027, 0029): an animated beat's shot plays its clip full
 * frame, over the still the clip starts and ends on — held while it plays, then making its
 * camera move for the rest of the shot.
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
        const still = shot.elements.flatMap((e): ShotV2["elements"][number][] => (e.kind === "image" ? underClip(e, fit.durationMs) : [e]));
        const top = Math.max(0, ...shot.elements.map((e) => e.z)) + 1;
        return { ...shot, elements: [...still, {
          id: `${shot.id}-anim`, kind: "video", assetId: anim.assetId, inMs: 0, rate: fit.rate, fit: "cover", keepAudio: false,
          startMs: 0, durationMs: fit.durationMs, z: top, frame: { x: 0, y: 0, w: 1, h: 1 }, motion: [],
        }] };
      }),
    })),
  });
}

/**
 * The still under a clip: held while the clip plays (the clip starts and ends on it), then,
 * for whatever the shot has left, making its own camera move (ADR 0029: a clip is ~2 s
 * forward and back, however long the shot).
 */
function underClip(e: Extract<ShotV2["elements"][number], { kind: "image" }>, clipMs: number) {
  const { kenBurns, ...held } = e;
  if (e.startMs + e.durationMs <= clipMs) return [held];
  const cut = Math.max(e.startMs, clipMs);
  const before = cut > e.startMs ? [{ ...held, durationMs: cut - e.startMs }] : [];
  return [...before, { ...e, id: `${e.id}-after`, startMs: cut, durationMs: e.startMs + e.durationMs - cut, ...(kenBurns === undefined ? {} : { kenBurns }) }];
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
