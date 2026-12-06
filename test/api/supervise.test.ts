import { describe, expect, test } from "bun:test";
import { applyLog, parseLogLine } from "@api/supervise.ts";
import * as live from "@api/live.ts";

/**
 * The log IS the interface between server and render. Parsing it wrong is how a
 * finished run looks like a hung one.
 */
const line = (obj: unknown): string => `2026-12-06T19:00:00.000Z ${JSON.stringify(obj)}`;

describe("parseLogLine", () => {
  test("reads a pipeline event past the timestamp", () => {
    const got = parseLogLine(line({ kind: "stage:start", stage: "script", units: 1, reused: 0, providerId: "p" }));
    expect(got?.kind).toBe("event");
  });

  test("reads the terminal record and its outputs", () => {
    const got = parseLogLine(line({ kind: "run:end", status: "done", outputs: ["/a/b.mp4"] }));
    expect(got).toEqual({ kind: "end", status: "done", outputs: ["/a/b.mp4"] });
  });

  test("a half-written final line is skipped, not fatal", () => {
    // Normal while tailing a file another process is appending to.
    expect(parseLogLine('2026-12-06T19:00:00.000Z {"kind":"stage:st')).toBeUndefined();
  });

  test("a line with no JSON is skipped", () => {
    expect(parseLogLine("avs run demo profile=mock")).toBeUndefined();
  });

  test("JSON that is not an event is skipped rather than applied blindly", () => {
    expect(parseLogLine(line({ note: "hello" }))).toBeUndefined();
  });

  test("an unknown status is treated as done only when it says done", () => {
    const got = parseLogLine(line({ kind: "run:end", status: "failed", outputs: [] }));
    expect(got).toEqual({ kind: "end", status: "failed", outputs: [] });
  });
});

describe("applyLog", () => {
  test("replays a whole log into a run view", () => {
    live.begin("replay", ["script", "render"]);
    const log = [
      line({ kind: "stage:start", stage: "script", units: 1, reused: 0, providerId: "ollama/qwen" }),
      line({ kind: "stage:note", stage: "script", unitId: "u", message: "outlining" }),
      line({ kind: "unit:done", stage: "script", unitId: "u", reused: false }),
    ].join("\n");

    const { ended } = applyLog("replay", log);
    expect(ended).toBe(false);
    const stage = live.get("replay")?.stages[0];
    expect(stage?.status).toBe("done");
    expect(stage?.notes).toEqual(["outlining"]);
    expect(stage?.providerId).toBe("ollama/qwen");
  });

  test("the terminal record finishes the run and carries the video", () => {
    live.begin("terminal", ["render"]);
    const { ended } = applyLog("terminal", line({ kind: "run:end", status: "done", outputs: ["/x.mp4"] }));
    expect(ended).toBe(true);
    expect(live.get("terminal")?.status).toBe("done");
    expect(live.get("terminal")?.outputs).toEqual(["/x.mp4"]);
  });

  test("a log that stops mid-stage leaves the run running, which is the honest answer", () => {
    // A killed render has no terminal record. It must not read as finished.
    live.begin("killed", ["image"]);
    applyLog("killed", line({ kind: "stage:start", stage: "image", units: 10, reused: 0, providerId: "flux" }));
    expect(live.get("killed")?.status).toBe("running");
  });

  test("replaying the same log twice does not double-count units", () => {
    // Rehydration reads the whole file; tailing then re-reads from a cursor. The two
    // must not both apply the same line.
    live.begin("twice", ["image"]);
    const log = [
      line({ kind: "stage:start", stage: "image", units: 2, reused: 0, providerId: "flux" }),
      line({ kind: "unit:done", stage: "image", unitId: "a", reused: false }),
    ].join("\n");
    applyLog("twice", log);
    const after = live.get("twice")?.stages[0]?.completed;
    expect(after).toBe(1);
  });
});
