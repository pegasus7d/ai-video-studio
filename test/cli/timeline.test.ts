import { describe, expect, test } from "bun:test";
import { renderTimeline, timelineSteps, type TimelineFacts } from "@cli/timeline.ts";

/**
 * One run, step by step, in the order it happened.
 *
 * `trace`, `trace --llm` and `explain` each show one table. Debugging a run meant
 * running all three and joining stage → unit → model call by eye. The reader this
 * is for is an agent asked "why did this run fail / take so long": it should find
 * the first failure, the slowest step and the command for the full detail on the
 * first screen, without knowing the schema.
 */
const t0 = 1_000_000;
const facts: TimelineFacts = {
  runId: "run_x",
  topic: "How a Roman aqueduct carried water",
  profileId: "fast",
  startedAt: t0,
  stages: [
    { stage: "script", seq: 0, providerId: "llm/ollama", planned: 1, reused: 0, produced: 1,
      failed: 0, durationMs: 6000, startedAt: t0 + 1000 },
    { stage: "image", seq: 1, providerId: "mlx/flux2-klein", planned: 3, reused: 1, produced: 1,
      failed: 1, durationMs: 40_000, startedAt: t0 + 7000 },
  ],
  units: [
    { stage: "script", unitId: "script-0000", providerId: "llm/ollama", ok: true, reused: false,
      durationMs: 5000, endedAt: t0 + 6500, error: null },
    { stage: "image", unitId: "image-0000", providerId: "mlx/flux2-klein", ok: true, reused: true,
      durationMs: 9000, endedAt: t0 - 99_999, error: null },
    { stage: "image", unitId: "image-0001", providerId: "mlx/flux2-klein", ok: true, reused: false,
      durationMs: 25_000, endedAt: t0 + 33_000, error: null },
    { stage: "image", unitId: "image-0002", providerId: "mlx/flux2-klein", ok: false, reused: false,
      durationMs: 12_000, endedAt: t0 + 46_000, error: "sidecar exited 1: Metal OOM" },
  ],
  calls: [
    // Before any stage ran: the brief's era call, which has no stage_runs row.
    { stage: "brief", unitId: "-", purpose: "era", model: "qwen2.5:7b-instruct", seq: 0,
      durationMs: 800, endedAt: t0 + 900 },
    { stage: "script", unitId: "script-0000", purpose: "outline", model: "qwen2.5:7b-instruct",
      seq: 1, durationMs: 2000, endedAt: t0 + 3500 },
    { stage: "script", unitId: "script-0000", purpose: "section", model: "qwen2.5:7b-instruct",
      seq: 2, durationMs: 3000, endedAt: t0 + 6500 },
  ],
};

describe("the order things happened in", () => {
  const steps = timelineSteps(facts);
  const names = steps.map((s) => `${"  ".repeat(s.depth)}${s.kind}:${s.name}`);

  test("a call made before any stage still appears, first", () => {
    expect(names.indexOf("stage:brief")).toBeLessThan(names.indexOf("stage:script"));
  });

  test("calls nest under the unit that made them, in seq order", () => {
    const unit = names.indexOf("  unit:script-0000");
    expect(unit).toBeGreaterThan(-1);
    expect(names[unit + 1]).toBe("    call:outline");
    expect(names[unit + 2]).toBe("    call:section");
  });

  test("stages follow topo order, not start time", () => {
    expect(names.indexOf("stage:script")).toBeLessThan(names.indexOf("stage:image"));
  });

  test("offsets are from the start of the run, and a unit starts at end minus duration", () => {
    const fail = steps.find((s) => s.name === "image-0002");
    expect(fail?.atMs).toBe(34_000);
  });

  test("reused units collapse to one line: they cost nothing and would bury the rest", () => {
    expect(names).not.toContain("  unit:image-0000");
    expect(steps.some((s) => s.kind === "reused" && s.name === "1 unit reused")).toBe(true);
  });
});

describe("what an agent reads first", () => {
  const text = renderTimeline(facts, {});

  test("the first failure, with its error and where to look next", () => {
    const head = text.split("\n").slice(0, 6).join("\n");
    expect(head).toContain("first failure");
    expect(head).toContain("image-0002");
    expect(head).toContain("Metal OOM");
    expect(head).toContain("avs trace --run run_x --unit image-0002");
  });

  test("the slowest step, so 'where did the time go' needs no arithmetic", () => {
    const head = text.split("\n").slice(0, 6).join("\n");
    expect(head).toContain("slowest");
    expect(head).toContain("image-0001");
  });

  test("a model call says how to read its prompt", () => {
    expect(text).toContain("avs trace --llm --run run_x --unit script-0000 --full");
  });

  test("a call that belongs to no unit points at the run, not at a unit called '-'", () => {
    expect(text).toContain("avs trace --llm --run run_x --full");
    expect(text).not.toContain("--unit -");
  });

  test("a call made before the run started reads as minus, not '+-'", () => {
    const early = renderTimeline({ ...facts, startedAt: t0 + 5000 }, {});
    expect(early).toContain("-4.9s");
    expect(early).not.toContain("+-");
  });

  test("--failed keeps only the failure and what contains it", () => {
    // The header still names the slowest step; the TREE is what --failed narrows.
    const failed = renderTimeline(facts, { failedOnly: true }).split("\n\n")[1] ?? "";
    expect(failed).toContain("image-0002");
    expect(failed).not.toContain("image-0001");
    expect(failed).not.toContain("outline");
  });

  test("--json is the steps, verbatim", () => {
    const parsed = JSON.parse(renderTimeline(facts, { json: true })) as { steps: unknown[] };
    expect(parsed.steps.length).toBe(timelineSteps(facts).length);
  });

  test("a clean run says so instead of inventing a failure", () => {
    const clean = renderTimeline({ ...facts, units: facts.units.filter((u) => u.ok) }, {});
    expect(clean).toContain("no failures");
  });
});
