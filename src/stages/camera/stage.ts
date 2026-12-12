import { defineStage } from "@core/stage.ts";
import { CameraIn, CameraOut } from "@stages/camera/schema.ts";
import { clipUnits } from "@stages/ingest/clips.ts";

/** Measured once per clip and reused by every re-style (plan 07 §4.7, ADR 0025). */
export default defineStage<"camera">({
  kind: "camera",
  upstream: ["ingest"],
  io: { in: CameraIn, out: CameraOut },
  plan: async (upstream) => clipUnits("camera", upstream),
});
