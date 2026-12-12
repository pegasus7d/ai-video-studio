import { describe, expect, test } from "bun:test";
import { accept, fault, summarise, verdict } from "@scripts/eval-record.ts";
import { runEdit } from "@scripts/eval-editor.ts";
import { ORACLE } from "../../evals/edit/cases.ts";

/**
 * The eval spine: a score is numbers with their noise in them, "better" means outside
 * the spread, a baseline only ratchets, and the oracle tells a broken corpus from a
 * weak model before any model number is read (plan 07 §3, E2/E3/E5/E9).
 */
describe("a score is a spread, not a number", () => {
  test("three runs of 14, 16, 15 record min 14, median 15, max 16", () => {
    expect(summarise([14, 16, 15])).toEqual({ runs: 3, min: 14, median: 15, max: 16 });
  });

  test("a new min of 15 against an old max of 16 is `no change`", () => {
    expect(verdict(summarise([14, 16, 15]), summarise([15, 17, 16]))).toBe("no change");
  });

  test("better only when the new min clears the old max; worse is the mirror", () => {
    expect(verdict(summarise([14, 16]), summarise([17, 18]))).toBe("better");
    expect(verdict(summarise([14, 16]), summarise([12, 13]))).toBe("worse");
  });
});

describe("--accept only ratchets", () => {
  const base = { ...summarise([14, 16, 15]), corpusHash: "h" };

  test("refuses a min below the baseline's", () => {
    expect(() => accept(base, { ...summarise([13, 17, 16]), corpusHash: "h" })).toThrow(/min 13.*14/u);
  });

  test("a forced accept keeps the reason in the file", () => {
    const next = accept(base, { ...summarise([13, 17, 16]), corpusHash: "h" }, "new film, harder");
    expect(next.forced).toBe("new film, harder");
  });

  test("a min at or above the baseline's is accepted; so is the first one", () => {
    expect(accept(base, { ...summarise([14, 15]), corpusHash: "h" }).min).toBe(14);
    expect(accept(undefined, { ...summarise([3]), corpusHash: "h" }).min).toBe(3);
  });
});

describe("the edit corpus, through the oracle", () => {
  test("the hand-written reference answers score 20/20", async () => {
    const score = await runEdit({ caller: "oracle" });
    expect(score.failures).toEqual([]);
    expect(`${score.passed}/${score.total}`).toBe("20/20");
  });

  // Loop v2's arms (plan 07 §6 S9) must not break a correct answer: the oracle is the
  // check that repair, look and the ask-bounce are harness, not new ways to fail.
  for (const arms of [["repair"], ["repair", "look"], ["repair", "look", "bounce"]] as const) {
    test(`the oracle is still 20/20 --with ${arms.join(",")}`, async () => {
      const score = await runEdit({ caller: "oracle", with: arms });
      expect(score.failures).toEqual([]);
      expect(score.passed).toBe(20);
    });
  }

  test("'let the rain shot breathe' answered with a question passes", async () => {
    const rain = ORACLE.find((a) => a.u === "let the rain shot breathe");
    expect(rain?.ask).toBeTruthy();
    const score = await runEdit({ caller: "oracle", only: ["let the rain shot breathe"] });
    expect(score.passed).toBe(1);
  });

  test("the oracle goes through runTool and checkOp: a refused reference answer fails the corpus, not the model", async () => {
    const bad = ORACLE.map((a) => a.u === "give the first shot more room"
      ? { u: a.u, ops: [{ op: "retime", shot: "shot-0000", seconds: 3 }] }
      : a);
    const score = await runEdit({ caller: "oracle", oracle: bad });
    expect(score.passed).toBe(19);
    expect(score.failures).toHaveLength(1);
    expect(score.failures[0]?.kind).toBe("refused");
    // checkOp's own sentence, carried back through propose_edit and runTool.
    expect(score.failures[0]?.detail).toContain("narrates for 16.8s");
    expect(fault("oracle", score)).toBe("corpus");
    expect(fault("model", score)).toBe("model");
  });
});
