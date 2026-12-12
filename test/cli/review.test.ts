import { describe, expect, test } from "bun:test";
import { planPass, summarise, type Pass } from "@cli/review.ts";

/**
 * The loop HyperFrames has and we did not: check, fix, render, check again.
 *
 * Their films get good because that loop runs with a growing list of banned defaults;
 * ours rendered once and stopped. What makes it safe to automate is the progress
 * measure — a pass that does not lower the counts has achieved nothing, and a loop
 * that cannot tell is a loop that polishes forever.
 */
const canvas = { width: 1920, height: 1080 };
const shots = [
  { id: "shot-0000", durationMs: 9000 },
  { id: "shot-0001", durationMs: 5000 },
];

const finding = (rule: string, over: Record<string, unknown> = {}) => ({
  rule, level: "P1", atMs: 0, measured: {}, floor: {}, message: "", ...over,
} as never);

describe("what one pass proposes", () => {
  test("a mechanical finding becomes an op", () => {
    const plan = planPass([
      finding("last_line_short", { measured: { shownMs: 480 }, floor: { lastLineMs: 2000 } }),
    ], shots, canvas);
    expect(plan.ops).toHaveLength(1);
    expect(plan.ops[0]?.op).toBe("retime");
  });

  test("worst first: a P1 is fixed before a P2, however they arrived", () => {
    const plan = planPass([
      finding("move_lurch", { level: "P2", shot: "shot-0001" }),
      finding("move_imperceptible", { level: "P1", shot: "shot-0000" }),
    ], shots, canvas);
    expect(plan.ops[0]?.shot).toBe("shot-0000");
  });

  test("at most three ops a pass, like every other edit this system makes", () => {
    const many = ["shot-0000", "shot-0001", "shot-0000", "shot-0001"]
      .map((shot) => finding("move_imperceptible", { shot }));
    expect(planPass(many, shots, canvas).ops.length).toBeLessThanOrEqual(3);
  });

  test("one op per shot: two findings on one shot would fight", () => {
    const plan = planPass([
      finding("move_imperceptible", { shot: "shot-0000" }),
      finding("move_lurch", { shot: "shot-0000" }),
    ], shots, canvas);
    expect(plan.ops).toHaveLength(1);
  });

  test("findings with no mechanical fix are reported, not silently dropped", () => {
    const plan = planPass([finding("shot_overlong", { shot: "shot-0000" })], shots, canvas);
    expect(plan.ops).toHaveLength(0);
    expect(plan.cannot[0]).toContain("narration");
  });

  test("a clean film proposes nothing and says so", () => {
    expect(planPass([], shots, canvas).ops).toEqual([]);
  });
});

describe("whether to keep going", () => {
  const pass = (n: number, p1: number): Pass =>
    ({ n, counts: { P0: 0, P1: p1, P2: 0, info: 0 }, ops: [], cannot: [] });

  test("counts fell: another pass is worth running", () => {
    expect(summarise([pass(1, 5), pass(2, 3)]).improving).toBe(true);
  });

  test("counts did not fall: stop, because the loop is not working", () => {
    const out = summarise([pass(1, 5), pass(2, 5)]);
    expect(out.improving).toBe(false);
    expect(out.why).toContain("did not fall");
  });

  test("counts ROSE: stop and say so, because a fix made it worse", () => {
    const out = summarise([pass(1, 3), pass(2, 4)]);
    expect(out.improving).toBe(false);
    expect(out.why).toContain("worse");
  });

  test("a single pass has nothing to compare, and is not called a failure", () => {
    expect(summarise([pass(1, 3)]).improving).toBe(true);
  });

  test("the summary reports the delta a person actually cares about", () => {
    expect(summarise([pass(1, 5), pass(2, 2)]).text).toContain("5");
    expect(summarise([pass(1, 5), pass(2, 2)]).text).toContain("2");
  });
});
