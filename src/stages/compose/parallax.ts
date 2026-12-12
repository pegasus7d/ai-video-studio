import { relative } from "node:path";
import type { Artifact } from "@core/db/schema.ts";
import { outOf } from "@core/manifest.ts";
import { TimelineV2, type Timeline } from "@core/timeline.ts";
import { upgrade } from "@core/timeline-upgrade.ts";
import { DepthOut } from "@stages/depth/schema.ts";

/**
 * 2.5D parallax (motion B): a supplied still, split by its depth into a near layer over
 * an inpainted far one (`sidecars/track_depth.py`), the near layer sliding further than
 * the far — on top of the shot's Ken Burns move, not instead of it.
 *
 * Offsets are per RUN of shots showing the same picture, so the slide across an overlong
 * shot's moves (`sub-shots.ts`) is one sweep with no jump at the seams. Direction
 * alternates run by run. Absent layers, the film is returned as it was.
 */
type Layers = Readonly<Record<string, { foreground: string; background: string }>>;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round = (n: number) => Math.round(n * 1e6) / 1e6;

export function withParallax(film: Timeline, layers: Layers | undefined): Timeline {
  if (layers === undefined || Object.keys(layers).length === 0) return film;
  const v2 = upgrade(film);
  let runs = 0;
  const segments = v2.segments.map((seg) => {
    const shots = [...seg.shots].sort((a, b) => a.startMs - b.startMs);
    // A shot an i2v clip plays over is not layered: its still is under the clip, never seen.
    const picture = (i: number) => {
      const els = shots[i]?.elements ?? [];
      return els[0]?.kind === "image" && !els.some((e) => e.kind === "video") ? els[0].assetId : undefined;
    };
    const out: typeof shots = [];
    for (let i = 0; i < shots.length;) {
      const asset = picture(i);
      const l = asset === undefined ? undefined : layers[asset];
      if (l === undefined) { out.push(shots[i]!); i += 1; continue; }
      let j = i;
      while (picture(j) === asset) j += 1;
      const startMs = shots[i]!.startMs;
      const spanMs = shots[j - 1]!.startMs + shots[j - 1]!.durationMs - startMs;
      // ~1.2% of the frame a second, 3–8% in all: the near layer sweeps ±4% at most (the layers' 5% margin).
      const amp = clamp(0.012 * (spanMs / 1000), 0.03, 0.08) * (runs++ % 2 === 0 ? 1 : -1);
      const at = (ms: number) => round(amp * ((ms - startMs) / spanMs - 0.5));
      for (const s of shots.slice(i, j)) {
        out.push({ ...s, elements: s.elements.map((e) => (e.kind === "image" && e.assetId === asset
          ? { ...e, parallax: { ...l, from: at(s.startMs), to: at(s.startMs + s.durationMs) } } : e)) });
      }
      i = j;
    }
    return { ...seg, shots: out };
  });
  return TimelineV2.parse({ ...v2, segments });
}

/**
 * The depth stage's layers for this film's pictures, added to `assets` as `<id>-fg` /
 * `<id>-bg`. By path, so a picture held across beats (one depth unit) is layered on each.
 * Undefined when there are none, so no other film's input moves.
 */
export function layersFrom(upstream: ReadonlyArray<Artifact>, artifactsDir: string, assets: Record<string, string>): Layers | undefined {
  const byPath = new Map<string, { foreground: string; background: string }>();
  for (const a of upstream) {
    if (a.stage !== "depth" || !a.unitId.startsWith("depth-img-")) continue;
    const layers = outOf(a, DepthOut).layers;
    const path = assets[a.unitId.slice("depth-".length)];
    if (layers !== undefined && path !== undefined) byPath.set(path, layers);
  }
  let out: Record<string, { foreground: string; background: string }> | undefined;
  for (const [id, path] of Object.entries(assets)) {
    const l = id.startsWith("img-") ? byPath.get(path) : undefined;
    if (l === undefined) continue;
    assets[`${id}-fg`] = relative(artifactsDir, l.foreground);
    assets[`${id}-bg`] = relative(artifactsDir, l.background);
    (out ??= {})[id] = { foreground: `${id}-fg`, background: `${id}-bg` };
  }
  return out;
}
