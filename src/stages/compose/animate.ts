import { TimelineV2, type Timeline } from "@core/timeline.ts";
import { upgrade } from "@core/timeline-upgrade.ts";
import { clipFit } from "@shared/animate.ts";
import type { ComposeInput } from "@stages/compose/build.ts";

/**
 * Image-to-video in the film (ADR 0027): an animated beat's shot plays its clip full
 * frame, over the still the clip starts on — held, not moved, so where the clip ends
 * early (a shot retimed past four times its length) the picture does not jump.
 * Nothing animated, and the film is returned as it was: still, v1, ffmpeg-renderable.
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
      shots: seg.shots.map((shot) => {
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
