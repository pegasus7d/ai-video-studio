import type { TimelineV1 as Timeline } from "@core/timeline.ts";

/**
 * What this IR cannot say, named by the thing that wanted to say it.
 *
 * The more valuable half of this module. Each entry is a specification for the
 * Timeline's next version, derived from attempting a real translation rather than
 * guessed at a whiteboard.
 */
export function unsupported(timeline: Timeline): string[] {
  const gaps: string[] = [];
  const seg = timeline.segments[0];
  if (seg === undefined) return gaps;

  gaps.push(
    "layers: a Shot holds ONE assetId, so nothing can sit over anything — no lower " +
    "thirds, no logo, no two images composited. Shot would need an array of elements " +
    "with a track index rather than a single asset.",
  );
  gaps.push(
    "transitions: shots abut at startMs + durationMs and the IR has no word for what " +
    "happens between them — no crossfade, wipe or dip. Needs either a transition on " +
    "the boundary or overlapping shots, which the segment's own invariant forbids.",
  );
  gaps.push(
    "captions are a flat array on the segment with absolute times, not elements " +
    "belonging to a shot, so a caption cannot be animated, positioned or styled per " +
    "shot. Making text animate means captions become first-class elements.",
  );
  gaps.push(
    "per-element motion: `from` and `to` describe a rect over the whole frame, so " +
    "motion applies to the image and nothing else. Animating a title in, or moving " +
    "one layer while another holds, has nowhere to live.",
  );
  if (timeline.audio.some((a) => a.role === "music")) {
    gaps.push(
      "a music track spans shots, which a per-shot renderer cannot cut at a shot " +
      "boundary — it has to be mixed after the clips are joined.",
    );
  }
  return gaps;
}
