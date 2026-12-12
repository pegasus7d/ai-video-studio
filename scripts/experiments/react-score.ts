import { bakeParticles } from "@shared/bake/particles.ts";
import { followedPath } from "@shared/composition/v2-bake.ts";
import type { LandmarkTracks } from "@shared/tracks.ts";

/**
 * The `react` corpus's measure (plan 07 §3.2, S13), pure: `star-particles` with its
 * defaults placed at `placedMs` of the clip (where `read_tracks` puts a reach) for
 * `seconds`, baked from the clip's tracks exactly as the page bakes it. Fired = the
 * first frame a star is pushed; scored against the labelled reach in frames. `left`:
 * of the stars inside the radius at the fired frame, the share outside it — around the
 * hand where it was then — ten frames later.
 */
export const DEFAULTS = { count: 120, radius: 0.12, front: 0.5, seed: 1 };
const LATER = 10;

export interface ReactScore {
  readonly fireMs?: number;
  readonly errorFrames?: number;
  readonly inside: number;
  readonly left: number;
}

export function reactScore(tracks: LandmarkTracks, o: { placedMs: number; labelMs?: number; fps: number; seconds?: number }): ReactScore {
  const frames = Math.round((o.seconds ?? 2) * o.fps);
  const path = followedPath(tracks, "hand.index", o.placedMs, frames, o.fps);
  const b = bakeParticles(path, DEFAULTS, o.fps);
  if (b.firstPush === undefined) return { inside: 0, left: 0 };
  const f = b.firstPush;
  const fireMs = Math.round(o.placedMs + (f * 1000) / o.fps);
  // Every hand in view at the firing frame pushes; a star counts if it is in reach of any.
  const hands = path[f] ?? [];
  const near = (xy: number[], i: number) => hands.some((h) => Math.hypot(xy[2 * i]! - h[0], xy[2 * i + 1]! - h[1]) < DEFAULTS.radius);
  const inside = b.layer.map((_, i) => i).filter((i) => near(b.xy[f]!, i));
  const later = b.xy[Math.min(b.xy.length - 1, f + LATER)]!;
  const left = inside.length === 0 ? 0 : inside.filter((i) => !near(later, i)).length / inside.length;
  return {
    fireMs, inside: inside.length, left,
    ...(o.labelMs === undefined ? {} : { errorFrames: Math.round((Math.abs(fireMs - o.labelMs) * o.fps) / 1000) }),
  };
}
