import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isStale, markInterrupted, withLogs } from "@api/supervise.ts";
import { applyLog, parseLogLine } from "@api/run-log-parse.ts";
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
    expect(got).toMatchObject({ kind: "end", status: "done", outputs: ["/a/b.mp4"] });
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
    expect(got).toMatchObject({ kind: "end", status: "failed", outputs: [] });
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

describe("a run whose process died", () => {
  test("is reported interrupted, not left running forever", () => {
    // Two runs sat on "running" in the UI with no process alive and no terminal record
    // in their logs. A status page that cannot tell a dead render from a slow one is
    // worse than no status page.
    live.begin("interrupted-one", ["script", "image"]);
    applyLog("interrupted-one", line({ kind: "stage:start", stage: "image", units: 10, reused: 0, providerId: "flux" }));
    markInterrupted("interrupted-one");

    const run = live.get("interrupted-one");
    expect(run?.status).toBe("failed");
    expect(run?.stages.find((s) => s.stage === "image")?.status).toBe("failed");
  });

  test("says so in the stage's errors, so the page can explain itself", () => {
    live.begin("interrupted-two", ["image"]);
    applyLog("interrupted-two", line({ kind: "stage:start", stage: "image", units: 4, reused: 0, providerId: "flux" }));
    markInterrupted("interrupted-two");
    expect(live.get("interrupted-two")?.stages[0]?.errors.join()).toContain("interrupted");
  });

  test("leaves an already-finished run alone", () => {
    live.begin("finished", ["render"]);
    applyLog("finished", line({ kind: "run:end", status: "done", outputs: ["/x.mp4"] }));
    markInterrupted("finished");
    expect(live.get("finished")?.status).toBe("done");
  });
});

describe("isStale", () => {
  test("a log untouched for longer than the grace period is stale", () => {
    expect(isStale(Date.now() - 600_000, 120_000)).toBe(true);
  });

  test("a log written seconds ago is not — FLUX is silent for 65s at a time", () => {
    expect(isStale(Date.now() - 30_000, 120_000)).toBe(false);
  });
});

describe("rehydrate picks runs, not directories", () => {
  /**
   * It took the last 20 directories alphabetically and THEN skipped those without
   * a log. Forty empty dirs — left by a test that spawns a child with a bogus
   * profile — crowded out every real run, and the rail went blank while 17 logs
   * sat on disk. Filter first, then take.
   */
  test("a directory with no log does not consume a slot", async () => {
    const root = mkdtempSync(join(tmpdir(), "avs-rehydrate-"));
    const runs = join(root, "runs");
    mkdirSync(runs, { recursive: true });
    // 25 empty dirs that sort AFTER the one real run.
    mkdirSync(join(runs, "run_aaaa"), { recursive: true });
    writeFileSync(join(runs, "run_aaaa", "run.log"),
      `2026-01-01T00:00:00.000Z ${JSON.stringify({ kind: "run:end", status: "done", outputs: [] })}\n`);
    for (let i = 0; i < 25; i++) mkdirSync(join(runs, `run_zzz${i}`), { recursive: true });

    expect(withLogs(runs, 20)).toEqual(["run_aaaa"]);
  });

  test("and still caps how many it takes", () => {
    const root = mkdtempSync(join(tmpdir(), "avs-rehydrate2-"));
    const runs = join(root, "runs");
    mkdirSync(runs, { recursive: true });
    for (let i = 0; i < 30; i++) {
      const d = join(runs, `run_${String(i).padStart(3, "0")}`);
      mkdirSync(d, { recursive: true });
      writeFileSync(join(d, "run.log"), "\n");
    }
    expect(withLogs(runs, 20)).toHaveLength(20);
  });
});
