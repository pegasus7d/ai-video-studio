import { describe, expect, test } from "bun:test";
import { budgetOf } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";
import findBlock from "@tools/find_block.ts";

/**
 * `find_block` (plan 07 S5, ADR 0022): what a model reads instead of a block's HTML.
 * A query in plain words finds the manifest; the manifest says what may be filled.
 */
const find = async (args: Record<string, unknown>) => {
  const res = await runTool(findBlock as never, args as never, { caller: "test", busy: () => false, budget: budgetOf(1) });
  if (!res.ok) throw new Error(res.detail);
  return (res.value as { blocks: Array<{ id: string; variables: Record<string, string> }> }).blocks;
};

describe("find_block", () => {
  test("words a person would use find the block meant", async () => {
    expect((await find({ query: "introduce the expedition doctor by name" }))[0]?.id).toBe("lower-third");
    expect((await find({ query: "how many people climbed it, as a number" }))[0]?.id).toBe("stat-counter");
    expect((await find({ query: "compare the four expeditions" }))[0]?.id).toBe("bar-chart");
    expect((await find({ query: "what Mallory said" }))[0]?.id).toBe("quote");
  });

  test("the look's blocks are found the same way, with no topic words in them", async () => {
    expect((await find({ query: "a table of the plan, rows still to fill in" }))[0]?.id).toBe("table-card");
    expect((await find({ query: "a small label tag naming the feeling" }))[0]?.id).toBe("pill-tag");
    expect((await find({ query: "the channel name in the corner" }))[0]?.id).toBe("brand-plate");
    expect((await find({ query: "how many people climbed it, as a number" }))[0]?.id).toBe("stat-counter");
  });

  test("never more than five, and each says what may be filled, with its range", async () => {
    const blocks = await find({ query: "" });
    expect(blocks.length).toBeLessThanOrEqual(5);
    const stat = (await find({ query: "number" })).find((b) => b.id === "stat-counter");
    expect(stat?.variables["value"]).toBe("content number 0..1000000000, default 8848");
  });

  test("role keeps only blocks with a variable of that role", async () => {
    const blocks = await find({ query: "title", role: "layout" });
    const ids = blocks.map((b) => b.id);
    expect(ids.length).toBeGreaterThan(0);
    // The blocks with no layout variable never come back, however well their words match.
    for (const id of ["bar-chart", "quote", "stat-counter"]) expect(ids).not.toContain(id);
  });
});
