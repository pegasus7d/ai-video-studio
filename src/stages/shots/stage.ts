import { defineStage } from "@core/stage.ts";
import { clipUnits } from "@stages/ingest/clips.ts";
import { ShotsIn, ShotsOut } from "@stages/shots/schema.ts";

/** Measured once per clip and reused by every re-style (plan 07 §4.7, ADR 0025). */
export default defineStage<"shots">({
  kind: "shots",
  upstream: ["ingest"],
  io: { in: ShotsIn, out: ShotsOut },
  plan: async (upstream) => clipUnits("shots", upstream),
});
