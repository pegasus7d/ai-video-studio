import { describe, expect, test } from "bun:test";
import { diffInstructions } from "@cli/prompt-diff.ts";
import { hashBytes } from "@core/hash.ts";

/**
 * Two runs, and the question: was the instruction the same?
 *
 * This is the most useful debugging view this product can have and it is nearly
 * free once prompts are data. Three wordings of one instruction scored 30%, 15%
 * and 85% on an unchanged corpus — so when two runs differ in quality, "which
 * instruction produced this video" is the first thing to ask and, until now, the
 * only thing nobody could answer.
 *
 * It compares HASHES, not text: paragraphs look alike and a hash does not.
 */
const call = (over: Record<string, unknown>) => ({
  stage: "script", purpose: "outline:1",
  system: "You write narration.",
  instructionHash: hashBytes("You write narration."),
  ...over,
}) as never;

describe("diffInstructions", () => {
  test("says so plainly when nothing changed", () => {
    const out = diffInstructions("run_a", "run_b", [call({})], [call({})]);
    expect(out).toContain("identical");
    expect(out).toContain("script");
  });

  test("names the stage whose instruction changed", () => {
    const changed = call({
      system: "You write narration. Be brief.",
      instructionHash: hashBytes("You write narration. Be brief."),
    });
    const out = diffInstructions("run_a", "run_b", [call({})], [changed]);
    expect(out).toContain("differs");
    expect(out).toContain("script/outline:1");
  });

  test("shows the lines that changed, not the whole instruction", () => {
    // A system prompt is paragraphs. Printing both in full is how a diff becomes
    // something nobody reads.
    const a = call({ system: "One.\nTwo.\nThree.", instructionHash: hashBytes("One.\nTwo.\nThree.") });
    const b = call({ system: "One.\nTwo and a half.\nThree.", instructionHash: hashBytes("One.\nTwo and a half.\nThree.") });
    const out = diffInstructions("run_a", "run_b", [a], [b]);
    expect(out).toContain("- Two.");
    expect(out).toContain("+ Two and a half.");
    expect(out).not.toContain("  One.\n  One.");
  });

  test("a step one run made and the other did not is reported, not skipped", () => {
    const out = diffInstructions("run_a", "run_b", [call({}), call({ purpose: "section" })], [call({})]);
    expect(out).toContain("only in run_a");
    expect(out).toContain("section");
  });

  test("a run from before the hashes existed says so, rather than claiming identical", () => {
    // Two nulls compare equal, and the first thing this tool did on real data was
    // report six steps "identical" across two runs that had never recorded a hash
    // at all. A tool that cannot tell "the same" from "unknown" is worse than none.
    const old = call({ instructionHash: null });
    const out = diffInstructions("run_a", "run_b", [old], [old]);
    expect(out).toContain("not recorded");
    expect(out).not.toContain("identical");
  });

  test("one side recorded and the other not is also unknown, not a difference", () => {
    const out = diffInstructions("run_a", "run_b", [call({ instructionHash: null })], [call({})]);
    expect(out).toContain("not recorded");
  });

  test("two runs with no calls at all say so rather than printing nothing", () => {
    expect(diffInstructions("run_a", "run_b", [], [])).toContain("no LLM calls");
  });
});
