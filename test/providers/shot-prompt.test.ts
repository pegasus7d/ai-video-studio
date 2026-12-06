import { describe, expect, test } from "bun:test";
import { shotSystemPrompt } from "@shared/shot-prompts.ts";

/**
 * A diffusion model cannot be asked for a specific person, so every generated shot
 * invents a different face and a fourteen-shot film has fourteen strangers in it.
 *
 * Until identity conditioning exists (FLUX Kontext — see the image provider), the
 * mitigation is the one documentary editors already use when they have no footage of
 * someone: frame away from the face. Backs, hands, silhouettes, the room they left.
 * That removes the inconsistency rather than hiding it, and it is genre-correct.
 */
describe("shotSystemPrompt", () => {
  test("tells the model to keep identifiable faces out of the frame", () => {
    const p = shotSystemPrompt(true).toLowerCase();
    expect(p).toContain("face");
  });

  test("offers concrete alternatives, not just a prohibition", () => {
    // "no faces" alone yields empty streets. The model needs somewhere to go.
    const p = shotSystemPrompt(true).toLowerCase();
    expect(["silhouette", "from behind", "hands", "over-the-shoulder"].some((w) => p.includes(w)))
      .toBe(true);
  });

  test("still forbids names and on-screen text, which was already true", () => {
    const p = shotSystemPrompt(true).toLowerCase();
    expect(p).toContain("names");
    expect(p).toContain("text");
  });

  test("the constraint can be turned off for a run using supplied portraits", () => {
    // With local/folder supplying every beat there is no invented face to worry about.
    expect(shotSystemPrompt(false).toLowerCase()).not.toContain("silhouette");
  });

  test("both variants still describe what is on screen", () => {
    for (const on of [true, false]) {
      expect(shotSystemPrompt(on).toLowerCase()).toContain("on screen");
    }
  });
});
