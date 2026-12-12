import { defineStage, unit } from "@core/stage.ts";
import { outOf } from "@core/manifest.ts";
import { DepthIn, DepthOut } from "@stages/depth/schema.ts";
import { ImageOut } from "@stages/image/schema.ts";
import { clipUnits } from "@stages/ingest/clips.ts";

/**
 * Measured once per clip and reused by every re-style (plan 07 §4.7, ADR 0025). No
 * profile routes it: the S14 spike did not convince (docs/experiments.md, `camera`
 * spike). Route `depth: [python/depth-anything-v2-small]` to run it.
 *
 * Also the person's own pictures (motion B): each supplied still once, however many
 * beats hold it, as `depth-img-<beat>[-n]` — the asset compose shows it as — so compose
 * can draw it as parallax layers. Generated images are not layered.
 */
export default defineStage<"depth">({
  kind: "depth",
  upstream: ["ingest", "image"],
  io: { in: DepthIn, out: DepthOut },
  plan: async (upstream) => {
    const seen = new Set<string>();
    const stills = upstream.filter((a) => a.stage === "image").sort((a, b) => a.unitId.localeCompare(b.unitId)).flatMap((a) => {
      const o = outOf(a, ImageOut);
      if (o.source === undefined) return [];
      const beat = `img-${a.unitId.split("-").at(-1)}`;
      return [o.imagePath, ...(o.morePaths ?? [])].map((p, n) => [n === 0 ? beat : `${beat}-${n}`, p] as const)
        .filter(([, p]) => !seen.has(p) && seen.add(p) !== undefined)
        .map(([id, p]) => unit(`depth-${id}`, { clipPath: p, durationMs: 1 }, 0));
    });
    return [...clipUnits("depth", upstream), ...stills];
  },
});
