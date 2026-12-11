import { describe, expect, test } from "bun:test";
import { explainRun, type RunFacts } from "@cli/explain.ts";

/**
 * One view of why a film looks the way it does.
 *
 * Everything needed to answer that is already recorded — the brief, the era, the
 * pack hashes, every model call, the stage timings, the findings — across five
 * commands and three tables. Joining them in your head is a skill nobody should
 * need, and it is the reason a bad film gets shrugged at instead of diagnosed.
 */
const facts: RunFacts = {
  runId: "run_x",
  topic: "How a Roman aqueduct carried water",
  profileId: "fast-animated",
  notes: ["era: Roman Period — leads the style of every image", "4 images"],
  calls: [
    { stage: "brief", purpose: "era", model: "qwen2.5:7b-instruct", durationMs: 900,
      instructionHash: "aaaa1111", promptHash: "bbbb2222" },
    { stage: "script", purpose: "section", model: "qwen2.5:7b-instruct", durationMs: 5300,
      instructionHash: "cccc3333", promptHash: "dddd4444" },
  ],
  stages: [
    { stage: "image", providerId: "hybrid/photo-or-generate", produced: 4, reused: 0, durationMs: 240000 },
    { stage: "render", providerId: "browser/hyperframes", produced: 1, reused: 0, durationMs: 19000 },
  ],
  findings: [{ level: "P1", rule: "shot_overlong", message: "shot-0000 on screen 10.3s" }],
  video: { durationMs: 28300, width: 1920, height: 1080, peakDb: -7.1 },
};

describe("what it answers", () => {
  const text = explainRun(facts);

  test("what was asked for, which is where every explanation starts", () => {
    expect(text).toContain("How a Roman aqueduct carried water");
    expect(text).toContain("fast-animated");
  });

  test("the decisions taken before anything ran", () => {
    expect(text).toContain("era: Roman Period");
  });

  test("every model call, with the instruction that produced it", () => {
    expect(text).toContain("era");
    expect(text).toContain("section");
    expect(text).toContain("aaaa1111");
  });

  test("where the time actually went, worst first", () => {
    const image = text.indexOf("image");
    const render = text.indexOf("render");
    expect(image).toBeLessThan(render);
    expect(text).toContain("240.0s");
  });

  test("what is wrong with the result", () => {
    expect(text).toContain("shot_overlong");
  });

  test("and what the file actually is, not what the Timeline planned", () => {
    expect(text).toContain("1920x1080");
    expect(text).toContain("-7.1");
  });
});

describe("when something is missing", () => {
  test("a run that never rendered says so rather than printing nothing", () => {
    const text = explainRun({ ...facts, video: undefined, findings: [] });
    expect(text.toLowerCase()).toContain("no video");
  });

  test("a run with no model calls is a fixture run, and says that too", () => {
    const text = explainRun({ ...facts, calls: [] });
    expect(text.toLowerCase()).toContain("no model calls");
  });

  test("a clean film says what the check cannot see, not just 'nothing wrong'", () => {
    // "Nothing wrong" would read as "this is good", and the check has never once
    // looked at a picture.
    const text = explainRun({ ...facts, findings: [] });
    expect(text).toContain("cannot see");
  });
});
