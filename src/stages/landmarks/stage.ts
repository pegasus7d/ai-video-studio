import { defineStage } from "@core/stage.ts";
import { clipUnits } from "@stages/ingest/clips.ts";
import { LandmarksIn, LandmarksOut } from "@stages/landmarks/schema.ts";

/** Measured once per clip and reused by every re-style (plan 07 §4.7, ADR 0025). */
export default defineStage<"landmarks">({
  kind: "landmarks",
  upstream: ["ingest"],
  io: { in: LandmarksIn, out: LandmarksOut },
  plan: async (upstream) => clipUnits("landmarks", upstream),
});
