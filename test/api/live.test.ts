import { beforeEach, describe, expect, test } from "bun:test";
import * as live from "@api/live.ts";
import type { RunEvent } from "@pipeline/run.ts";

/**
 * The fold from RunEvent to RunView. This is the only place that decides what a stage
 * "looks like", so a page can never disagree with the server — and every edge case
 * below is one where a naive fold leaves a spinner running forever.
 */
const STAGES = ["script", "beats", "image", "render"];
let id = 0;
const fresh = (): string => {
  const runId = `t${id++}`;
  live.begin(runId, STAGES);
  return runId;
};

const start = (stage: string, units: number, reused = 0): RunEvent =>
  ({ kind: "stage:start", stage, units, reused, providerId: `p/${stage}` });

describe("begin", () => {
  test("every stage starts pending, so the page shows the whole shape up front", () => {
    const run = live.begin("shape", STAGES);
    expect(run.stages.map((s) => s.stage)).toEqual(STAGES);
    expect(run.stages.every((s) => s.status === "pending")).toBe(true);
    expect(run.status).toBe("running");
  });
});

describe("stage:start", () => {
  test("marks a stage running and records what it will do", () => {
    const runId = fresh();
    live.apply(runId, start("image", 10, 4));
    const stage = live.get(runId)?.stages.find((s) => s.stage === "image");
    expect(stage?.status).toBe("running");
    expect(stage?.units).toBe(10);
    expect(stage?.reused).toBe(4);
    expect(stage?.providerId).toBe("p/image");
  });

  test("a stage with nothing to compute is done immediately, not left spinning", () => {
    // "tts 0 to run, 14 reused" is a real line from a real run. Without this the page
    // shows a spinner on a stage that will never emit another event.
    const runId = fresh();
    live.apply(runId, start("script", 0, 1));
    expect(live.get(runId)?.stages[0]?.status).toBe("done");
    expect(live.get(runId)?.stages[0]?.endedAt).toBeDefined();
  });
});

describe("unit:done", () => {
  test("counts up and finishes the stage on the last unit", () => {
    const runId = fresh();
    live.apply(runId, start("image", 2));
    live.apply(runId, { kind: "unit:done", stage: "image", unitId: "a", reused: false });
    expect(live.get(runId)?.stages[2]?.status).toBe("running");
    live.apply(runId, { kind: "unit:done", stage: "image", unitId: "b", reused: false });
    const stage = live.get(runId)?.stages[2];
    expect(stage?.status).toBe("done");
    expect(stage?.completed).toBe(2);
  });

  test("a late unit does not resurrect a failed stage", () => {
    const runId = fresh();
    live.apply(runId, start("image", 2));
    live.apply(runId, { kind: "unit:error", stage: "image", unitId: "a", error: "boom" });
    live.apply(runId, { kind: "unit:done", stage: "image", unitId: "b", reused: false });
    expect(live.get(runId)?.stages[2]?.status).toBe("failed");
  });
});

describe("notes are the thinking", () => {
  test("messages accumulate in order", () => {
    const runId = fresh();
    live.apply(runId, start("script", 1));
    for (const message of ["outlining", "section 1/3", "section 2/3"]) {
      live.apply(runId, { kind: "stage:note", stage: "script", unitId: "u", message });
    }
    expect(live.get(runId)?.stages[0]?.notes).toEqual(["outlining", "section 1/3", "section 2/3"]);
  });
});

describe("stage:skip", () => {
  test("records the reason rather than leaving the row blank", () => {
    const runId = fresh();
    live.apply(runId, { kind: "stage:skip", stage: "render", reason: "routed to none" });
    const stage = live.get(runId)?.stages[3];
    expect(stage?.status).toBe("skipped");
    expect(stage?.skipReason).toBe("routed to none");
  });
});

describe("finish", () => {
  test("a stage still running when the pipeline stopped is resolved, not abandoned", () => {
    const runId = fresh();
    live.apply(runId, start("image", 10));
    live.finish(runId, "failed", []);
    expect(live.get(runId)?.stages[2]?.status).toBe("failed");
    expect(live.get(runId)?.status).toBe("failed");
  });

  test("outputs are carried so the page can play the result", () => {
    const runId = fresh();
    live.finish(runId, "done", ["/artifacts/x/render/a.mp4"]);
    expect(live.get(runId)?.outputs).toEqual(["/artifacts/x/render/a.mp4"]);
  });
});

describe("subscribe", () => {
  test("a subscriber sees events and stops after unsubscribing", () => {
    const runId = fresh();
    const seen: string[] = [];
    const off = live.subscribe(runId, (e) => seen.push(e.kind));
    live.apply(runId, start("script", 1));
    off();
    live.apply(runId, start("beats", 1));
    expect(seen).toEqual(["event"]);
  });

  test("one throwing subscriber does not stop the others being told", () => {
    const runId = fresh();
    const seen: string[] = [];
    live.subscribe(runId, () => { throw new Error("a dead page"); });
    live.subscribe(runId, (e) => seen.push(e.kind));
    live.apply(runId, start("script", 1));
    expect(seen).toEqual(["event"]);
  });
});

describe("unknown ids", () => {
  beforeEach(() => { /* no shared state to reset: each test makes its own run */ });

  test("applying to a run that does not exist is ignored, not fatal", () => {
    expect(() => live.apply("nope", start("script", 1))).not.toThrow();
    expect(live.get("nope")).toBeUndefined();
  });
});

describe("a node the recipe added (ADR 0049)", () => {
  test("is not in the list a run begins with, and joins it when it first speaks", () => {
    const runId = fresh();
    live.apply(runId, start("image-2", 3));
    live.apply(runId, { kind: "unit:done", stage: "image-2", unitId: "image-2-000", reused: false });
    const run = live.get(runId)!;
    expect(run.stages.map((s) => s.stage)).toEqual([...STAGES, "image-2"]);
    expect(run.stages.at(-1)).toMatchObject({ status: "running", units: 3, completed: 1 });
  });
});
