import { describe, expect, test } from "bun:test";
import * as live from "@api/live.ts";
import { applyLog } from "@api/run-log-parse.ts";

// A server restart rebuilds runs from run.log. Times taken from the clock at rebuild
// made every finished stage read "thought for 0ms"; the log line's own time is right.
describe("a rebuilt run keeps its stage times", () => {
  test("durations come from the log's timestamps, not the moment it was read", () => {
    live.begin("run_times", ["image"]);
    applyLog("run_times", [
      `2026-12-12T10:00:00.000Z {"kind":"stage:start","stage":"image","units":1,"reused":0,"providerId":"x"}`,
      `2026-12-12T10:01:45.000Z {"kind":"unit:done","stage":"image","unitId":"image-0000","reused":false}`,
    ].join("\n"));
    const s = live.get("run_times")!.stages.find((x) => x.stage === "image")!;
    expect(s.endedAt! - s.startedAt!).toBe(105_000);
  });
});
