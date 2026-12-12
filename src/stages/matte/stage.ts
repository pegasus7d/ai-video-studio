import { defineStage } from "@core/stage.ts";
import { clipUnits } from "@stages/ingest/clips.ts";
import { MatteIn, MatteOut } from "@stages/matte/schema.ts";

/** Measured once per clip and reused by every re-style (plan 07 §4.7, ADR 0025). */
export default defineStage<"matte">({
  kind: "matte",
  upstream: ["ingest"],
  io: { in: MatteIn, out: MatteOut },
  plan: async (upstream) => clipUnits("matte", upstream),
});
