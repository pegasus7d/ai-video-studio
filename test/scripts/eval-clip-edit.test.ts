import { describe, expect, test } from "bun:test";
import { runCutter } from "@scripts/eval-cutter.ts";
import { fault } from "@scripts/eval-record.ts";
import { CASES, ORACLE } from "../../evals/clip-edit/cases.ts";

/**
 * The `clip-edit` corpus through the oracle (plan 07 E9.1, S7): hand-written answers
 * played through the same loop, `propose_edit`, `checkClipOps` and the preserve-set
 * gate a model faces. 30/30 or the fault is in a tool, a schema or a predicate.
 */
describe("the clip-edit corpus, through the oracle", () => {
  test("thirty cases, each with a reference answer", () => {
    expect(CASES).toHaveLength(30);
    expect(CASES.every((c) => ORACLE.some((a) => a.u === c.u))).toBe(true);
  });

  test("the hand-written reference answers score 30/30, with no collateral", async () => {
    const score = await runCutter({ caller: "oracle" });
    expect(score.failures).toEqual([]);
    expect(`${score.passed}/${score.total}`).toBe("30/30");
  });

  test("an answer that also touches a clip the case is not about fails as collateral", async () => {
    const u = "speed up the drone shot 2x";
    const bad = ORACLE.map((a) => a.u === u
      ? { u, ops: [{ op: "speed", clip: "clip-0002", rate: 2 }, { op: "audio", clip: "clip-0000", keep: false }] }
      : a);
    const score = await runCutter({ caller: "oracle", oracle: bad, only: [u] });
    expect(score.failures.map((f) => f.kind)).toEqual(["collateral"]);
    expect(fault("oracle", score)).toBe("corpus");
  });
});

describe("the one-pack ablation", () => {
  test("offers both vocabularies, and leaves the cutter's own schema as it was", async () => {
    const { schemaFor } = await import("@scripts/eval-cutter.ts");
    const { decisionSchema } = await import("@core/decision.ts");
    const opEnum = (s: unknown) => (s as { properties: { args: { properties: { ops: { items: { properties: { op: { enum: string[] } } } } } } } })
      .properties.args.properties.ops.items.properties.op.enum;
    expect(opEnum(schemaFor("one-pack"))).toEqual(expect.arrayContaining(["retime", "trim"]));
    expect(opEnum(decisionSchema([], { vocabulary: "clips" }))).not.toContain("retime");
  });
});
