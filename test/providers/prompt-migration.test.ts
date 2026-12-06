import { describe, expect, test } from "bun:test";
import { compose } from "@core/prompt.ts";
import { loadPack } from "@core/agent-pack.ts";
import { shotSystemPrompt } from "@shared/shot-prompts.ts";

/**
 * Slice A0's whole promise: moving a prompt out of code must not change a frame.
 *
 * The literals below are what `ollama/qwen` and `ollama/qwen-beats` sent before the
 * packs existed, copied here deliberately. If a pack is edited, this fails — which
 * is correct for now and not forever: it will be relaxed by a slice that has an
 * eval to show the change is an improvement, rather than by someone who liked the
 * new wording. Until then, "identical bytes" is the only claim being made, and
 * `artifactId` hashes params, not prose, so a drift here would silently reuse
 * artifacts written under a different instruction.
 */
const VOICE =
  "You write narration for documentary videos. Plain declarative sentences a narrator " +
  "can speak aloud. No headings, no bullet points, no stage directions, no meta " +
  "commentary. Concrete detail over adjectives. Never address the viewer directly.";

const SHOTS_BASE =
  "You turn narration into shot descriptions for a documentary editor. " +
  "Each description says what is ON SCREEN — subject, setting, light, framing. " +
  "Never include names, dialogue, on-screen text, or abstract ideas.";

const SHOTS_NO_FACES = `${SHOTS_BASE} ` +
  "No identifiable face is ever the subject. Frame people from behind, in " +
  "silhouette, cropped at the shoulders, as hands or as a figure at distance — or " +
  "show the place and the objects instead of the person. Vary it: a run of empty " +
  "streets is as monotonous as a run of portraits.";

describe("agents/narrator", () => {
  test("composes the voice the script provider has always sent, to the byte", () => {
    const p = compose(loadPack("agents", "narrator").template, {
      run: {}, turn: { task: "anything" },
    });
    expect(p.system).toBe(VOICE);
  });

  test("the user half is this turn's task and nothing else", () => {
    const p = compose(loadPack("agents", "narrator").template, {
      run: {}, turn: { task: 'Documentary: "x".' },
    });
    expect(p.user).toBe('Documentary: "x".');
  });
});

describe("agents/shot-designer", () => {
  test("with faces allowed, byte-identical to shotSystemPrompt(false)", () => {
    // The empty rule carries no space of its own, so the sentence ends where it
    // always did. A trailing space would be invisible in review and would change
    // every hash downstream.
    const p = compose(loadPack("agents", "shot-designer").template, {
      run: { facesRule: "" }, turn: { task: "1. x" },
    });
    expect(p.system).toBe(SHOTS_BASE);
  });

  test("with faces avoided, byte-identical to shotSystemPrompt(true)", () => {
    const p = compose(loadPack("agents", "shot-designer").template, {
      run: {
        facesRule: " No identifiable face is ever the subject. Frame people from behind, in " +
          "silhouette, cropped at the shoulders, as hands or as a figure at distance — or " +
          "show the place and the objects instead of the person. Vary it: a run of empty " +
          "streets is as monotonous as a run of portraits.",
      },
      turn: { task: "1. x" },
    });
    expect(p.system).toBe(SHOTS_NO_FACES);
  });

  test("the two instructions hash differently, so a run says which one it used", () => {
    const pack = loadPack("agents", "shot-designer").template;
    const a = compose(pack, { run: { facesRule: "" }, turn: { task: "x" } });
    const b = compose(pack, { run: { facesRule: " No identifiable face." }, turn: { task: "x" } });
    expect(a.instructionHash).not.toBe(b.instructionHash);
  });
});

describe("the packs are loadable at all", () => {
  test("every pack in agents/ parses", () => {
    for (const id of ["narrator", "shot-designer"]) {
      expect(loadPack("agents", id).id).toBe(id);
    }
  });
});

describe("the provider's own composition", () => {
  /**
   * The beats provider builds its faces clause by subtracting the base from the
   * full prompt, so the pack and `shotSystemPrompt` cannot disagree. This asserts
   * the subtraction, because an off-by-one there would silently send a sentence
   * fragment as a standing rule.
   */
  test("the faces clause is exactly what shotSystemPrompt adds", () => {
    const base = shotSystemPrompt(false);
    const full = shotSystemPrompt(true);
    expect(full.startsWith(base)).toBe(true);
    const rule = full.slice(base.length);
    expect(rule.startsWith(" ")).toBe(true);
    const composed = compose(loadPack("agents", "shot-designer").template, {
      run: { facesRule: rule }, turn: { task: "x" },
    });
    expect(composed.system).toBe(full);
  });
});
