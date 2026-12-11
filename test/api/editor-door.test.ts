import { describe, expect, test } from "bun:test";
import { shouldDirect } from "@api/editor-door.ts";

/**
 * When a sentence the router cannot parse should reach the editor agent.
 *
 * The router handles what it can deterministically — "make shot 2 seven seconds" —
 * and everything else arrives here as `needs-model`. That is the ONLY thing a local
 * model is asked to do in this product, which is the point of ADR 0016: the model is
 * in the conversation, never in the render path.
 *
 * Three conditions, and each exists because of something that went wrong.
 */
describe("when the editor runs", () => {
  test("a vague instruction with a film to work on", () => {
    expect(shouldDirect({ hasRun: true, busy: false, director: "editor" }).run).toBe(true);
  });
});

describe("when it does not", () => {
  test("no film: there is nothing to edit, and a model cannot invent one", () => {
    const d = shouldDirect({ hasRun: false, busy: false, director: "editor" });
    expect(d.run).toBe(false);
    expect(d.why).toContain("no video");
  });

  test("a render is going: qwen is 4.8 GB and FLUX is already holding eleven", () => {
    // Not politeness. Two heavy models on a fanless 16 GB machine is the swap thrash
    // that produced nothing for an evening.
    const d = shouldDirect({ hasRun: true, busy: true, director: "editor" });
    expect(d.run).toBe(false);
    expect(d.why).toContain("render");
  });

  test("the profile names no director: the feature is off, not broken", () => {
    const d = shouldDirect({ hasRun: true, busy: false });
    expect(d.run).toBe(false);
    expect(d.why).toContain("director");
  });
});

describe("what a person is told when it does not run", () => {
  test("the reason is specific enough to act on, never just 'cannot'", () => {
    for (const d of [
      shouldDirect({ hasRun: false, busy: false, director: "editor" }),
      shouldDirect({ hasRun: true, busy: true, director: "editor" }),
      shouldDirect({ hasRun: true, busy: false }),
    ]) {
      expect(d.why?.length ?? 0).toBeGreaterThan(20);
    }
  });
});
