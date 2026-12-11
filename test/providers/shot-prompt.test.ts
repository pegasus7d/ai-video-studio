import { describe, expect, test } from "bun:test";
import { shotDesignerSystem } from "@providers/beats/ollama-qwen-beats.ts";

/**
 * A diffusion model cannot be asked for a specific person, so every generated shot
 * invents a different face and a fourteen-shot film has fourteen strangers in it.
 *
 * The words now live in agents/shot-designer/AGENT.md, where they are reviewed,
 * diffed and hashed into artifactId; this asserts what they must still SAY, which
 * is the part a reader of the pack could quietly lose.
 *
 * Until identity conditioning exists (FLUX Kontext — see the image provider), the
 * mitigation is the one documentary editors already use when they have no footage of
 * someone: frame away from the face. Backs, hands, silhouettes, the room they left.
 * That removes the inconsistency rather than hiding it, and it is genre-correct.
 */
describe("the shot designer's instruction", () => {
  test("tells the model to keep identifiable faces out of the frame", () => {
    const p = shotDesignerSystem(true, "a test film").toLowerCase();
    expect(p).toContain("face");
  });

  test("offers concrete alternatives, not just a prohibition", () => {
    // "no faces" alone yields empty streets. The model needs somewhere to go.
    const p = shotDesignerSystem(true, "a test film").toLowerCase();
    expect(["silhouette", "from behind", "hands", "over-the-shoulder"].some((w) => p.includes(w)))
      .toBe(true);
  });

  test("still forbids names and on-screen text, which was already true", () => {
    const p = shotDesignerSystem(true, "a test film").toLowerCase();
    expect(p).toContain("names");
    expect(p).toContain("text");
  });

  test("the constraint can be turned off for a run using supplied portraits", () => {
    // With local/folder supplying every beat there is no invented face to worry about.
    expect(shotDesignerSystem(false, "a test film").toLowerCase()).not.toContain("silhouette");
  });

  test("both variants still describe what is on screen", () => {
    for (const on of [true, false]) {
      expect(shotDesignerSystem(on, "a test film").toLowerCase()).toContain("on screen");
    }
  });
});
