import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contextFor } from "@api/tool-context.ts";
import { argvForRun } from "@api/spawn-run.ts";
import { writeFixtureSync } from "@api/fixture-dir.ts";
import generateTool from "@tools/generate.ts";

/** The owner's narration and the run's language, chat to child (ADR 0032). */
describe("narration and language reach the child", () => {
  test("generate carries both to the spawn", async () => {
    const started: Array<Record<string, unknown>> = [];
    const ctx = contextFor({ caller: "chat", spawnWith: (o) => { started.push(o as never); } });
    await generateTool.run(generateTool.input.parse({ topic: "ants", narration: "एक चींटी।", language: "hi" }), ctx);
    expect(started[0]).toMatchObject({ narration: "एक चींटी।", language: "hi" });
  });

  test("a language that is not ISO 639-1 is refused at the tool", () => {
    expect(generateTool.input.safeParse({ topic: "ants", language: "Hindi" }).success).toBe(false);
  });

  test("the child's argv has --language only when one was said", () => {
    const base = { runId: "run_x", profileId: "hybrid-fast", formatId: "auto", projectId: "p", fixtureDir: "f", minutes: 1, stages: [] };
    expect(argvForRun({ ...base, language: "hi" }, "f").join(" ")).toContain("--language hi");
    expect(argvForRun(base, "f")).not.toContain("--language");
  });

  test("the narration is written into the run's fixture, one sentence per line", () => {
    const dir = join(mkdtempSync(join(tmpdir(), "avs-nar-")), "fixture");
    writeFixtureSync(dir, { topic: "ants", narration: "एक चींटी पहाड़ नहीं हिला सकती। लेकिन एक टीम हिला सकती है।  ज़िंदगी मुश्किल होती है।" });
    expect(readFileSync(join(dir, "narration.txt"), "utf8"))
      .toBe("एक चींटी पहाड़ नहीं हिला सकती।\nलेकिन एक टीम हिला सकती है।\nज़िंदगी मुश्किल होती है।\n");
  });

  test("no narration, no file: the script is written as before", () => {
    const dir = join(mkdtempSync(join(tmpdir(), "avs-nar-")), "fixture");
    writeFixtureSync(dir, { topic: "ants" });
    expect(existsSync(join(dir, "narration.txt"))).toBe(false);
  });
});
