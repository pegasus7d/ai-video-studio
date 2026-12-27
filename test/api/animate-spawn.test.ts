import { describe, expect, test } from "bun:test";
import { contextFor } from "@api/tool-context.ts";
import { argvForRun } from "@api/spawn-run.ts";
import generateTool from "@tools/generate.ts";
import { cannotAnimate, videoMissing } from "@api/chat-actions.ts";

/** The animate level said in the chat (ADR 0027) reaches the child as `--animate`. */
describe("the animate level, chat to child", () => {
  test("generate carries it to the spawn", async () => {
    const started: Array<Record<string, unknown>> = [];
    const ctx = contextFor({ caller: "chat", spawnWith: (o) => { started.push(o as never); } });
    // The tool's own run, not runTool: busy-gating is not under test, and another test's live run would trip it.
    await generateTool.run(generateTool.input.parse({ topic: "Rome", animate: "all" }), ctx);
    expect(started[0]?.["animate"]).toBe("all");
  });

  test("the child's argv has --animate only when a level was said", () => {
    const base = { runId: "run_x", profileId: "hybrid-fast", formatId: "auto", projectId: "p", fixtureDir: "f", minutes: 1, stages: [] };
    expect(argvForRun({ ...base, animate: "off" }, "f").join(" ")).toContain("--animate off");
    expect(argvForRun(base, "f")).not.toContain("--animate");
  });

  test("the chat learns when animation cannot happen, so it does not promise it", async () => {
    const before = process.env["AVS_H3"];
    process.env["AVS_H3"] = "/nonexistent/h3.sh";
    try {
      expect(await videoMissing("animated-3d")).toContain("/nonexistent/h3.sh");
      expect(await videoMissing("hybrid-fast")).toContain("no image-to-video model");
    } finally {
      if (before === undefined) delete process.env["AVS_H3"];
      else process.env["AVS_H3"] = before;
    }
  });

  test("marking a shot to move is refused on a film of stills, rather than staged and quietly not done", async () => {
    const mark = (on: boolean) => [{ op: "animate", shot: "shot-0002", on }];
    expect(await cannotAnimate("hybrid-fast", mark(true))).toContain("stay still");
    expect(await cannotAnimate("hybrid-fast", mark(false))).toBeUndefined();
    expect(await cannotAnimate("hybrid-fast", [{ op: "cut", shot: "shot-0002" }])).toBeUndefined();
    expect(await cannotAnimate("animated-3d", mark(true))).toBeUndefined();
  });
});
