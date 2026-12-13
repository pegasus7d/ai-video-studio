import { describe, expect, test } from "bun:test";
import { loadPack } from "@core/agent-pack.ts";
import { compose } from "@core/prompt.ts";

/**
 * A shot description must be anchored in the film's own subject.
 *
 * Measured on a real film. Topic: "How a Roman aqueduct carried water". The
 * narration said "Workers carefully chisel stones, aligning them to form a sturdy
 * arch" — correct, and period-free. The shot designer never saw the topic, so its
 * description said "workers chiseling stones" — also period-free. FLUX then drew
 * men in HARD HATS and modern workwear, and the next shot was a Baroque facade with
 * cafe umbrellas and people in modern clothes.
 *
 * Both frames were technically excellent and historically wrong, which is the fault
 * a viewer notices in the first second and no check here can see. The era lived in
 * the topic and never reached the image prompt.
 */
const pack = loadPack("agents", "shot-designer");

describe("the pack", () => {
  test("declares a subject variable, so the topic can reach it at all", () => {
    expect(pack.template.variables["subject"]).toBeDefined();
  });

  test("the subject is a RUN variable: it is the film's, not one call's", () => {
    expect(pack.template.variables["subject"]?.scope).toBe("run");
  });

  test("the period rule demands the period, not merely the scene — sent when there is one", () => {
    expect(pack.snippets["period"]?.toLowerCase()).toContain("period");
    expect(pack.template.system).toContain("{{periodRule}}");
  });
});

describe("what a call actually carries", () => {
  const composed = compose(pack.template, {
    run: { subject: "How a Roman aqueduct carried water", gestureRule: "", languageRule: "", facesRule: "", periodRule: "" },
    turn: { task: "1. Workers carefully chisel stones." },
  });

  test("the topic is in the system half — it is standing, not per turn", () => {
    expect(composed.system).toContain("Roman aqueduct");
  });

  test("the lines to describe are in the user half", () => {
    expect(composed.user).toContain("chisel stones");
  });

  test("a call without a subject is refused rather than silently period-free", () => {
    // The whole failure was a missing anchor that nothing complained about.
    expect(() => compose(pack.template, {
      run: { gestureRule: "", languageRule: "", facesRule: "", periodRule: "" },
      turn: { task: "1. Workers chisel stones." },
    })).toThrow();
  });
});
