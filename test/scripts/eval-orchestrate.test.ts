import { describe, expect, test } from "bun:test";
import { runOrchestrate } from "@scripts/eval-orchestrate.ts";
import { CASES, ORACLE } from "../../evals/orchestrate/cases.ts";

/**
 * The `orchestrate` corpus, through the oracle first (plan 07 E9.1): the hand-written
 * stagings must pass every case through the SAME loop, tools and fold the model gets.
 * Anything less is a bug in a predicate, the fold or the loop — never a model fact.
 */
describe("orchestrate, through the oracle", () => {
  test("every case has a reference answer of at most three ops a staging", () => {
    expect(ORACLE.map((o) => o.u)).toEqual(CASES.map((c) => c.u));
    for (const o of ORACLE) for (const s of o.stagings) expect(s.length).toBeLessThanOrEqual(3);
  });

  test("loop v2 (repair, look, bounce): the oracle passes all 20", async () => {
    const score = await runOrchestrate({ caller: "oracle", with: ["repair", "look", "bounce"] });
    expect(score.failures).toEqual([]);
    expect(score.passed).toBe(20);
  });

  test("today's loop (one staging a turn) cannot finish the five multi-step tasks, by construction", async () => {
    const score = await runOrchestrate({ caller: "oracle" });
    const multi = CASES.filter((c) => c.multi).map((c) => c.u);
    expect(multi).toHaveLength(5);
    expect(score.failures.map((f) => f.case).sort()).toEqual([...multi].sort());
  });
});
