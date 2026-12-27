import { expect, test } from "bun:test";
import * as live from "@api/live.ts";

/** What the line under a film needs: when the last shot landed, and what the film spent. */
test("a run's view says when its last unit landed, and its units once it is over", () => {
  const id = "run_live_units";
  live.begin(id, ["video"]);
  live.apply(id, { kind: "stage:start", stage: "video", providerId: "sdcpp/minimax-h3", units: 2, reused: 0 } as never, 0);
  live.apply(id, { kind: "unit:done", stage: "video", unitId: "a", reused: false } as never, 900_000);
  expect(live.get(id)?.stages[0]?.lastUnitAt).toBe(900_000);
  expect(live.get(id)?.units).toBeUndefined();
  live.apply(id, { kind: "unit:done", stage: "video", unitId: "b", reused: false } as never, 1_800_000);
  live.finish(id, "done", [], 1_800_000);
  expect(live.get(id)?.units).toBeCloseTo(1.085, 2);
  live.forget(id);
});
