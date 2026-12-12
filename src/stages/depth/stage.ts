import { defineStage } from "@core/stage.ts";
import { DepthIn, DepthOut } from "@stages/depth/schema.ts";
import { clipUnits } from "@stages/ingest/clips.ts";

/**
 * Measured once per clip and reused by every re-style (plan 07 §4.7, ADR 0025). No
 * profile routes it: the S14 spike did not convince (docs/experiments.md, `camera`
 * spike) and nothing reads it yet. Route `depth: [python/depth-anything-v2-small]` to run it.
 */
export default defineStage<"depth">({
  kind: "depth",
  upstream: ["ingest"],
  io: { in: DepthIn, out: DepthOut },
  plan: async (upstream) => clipUnits("depth", upstream),
});
