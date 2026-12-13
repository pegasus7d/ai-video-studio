import { describe, expect, test } from "bun:test";
import { compose } from "@core/prompt.ts";
import { loadPack } from "@core/agent-pack.ts";
import { shotDesignerSystem } from "@providers/beats/ollama-qwen-beats.ts";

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
// The documentary wording was retired on purpose (owner audit, flow-fix): the tool
// makes any kind of video, so the voice names none. The rest is the original, byte for byte.
const VOICE =
  "You write the spoken narration for a video — an explainer, a how-to, a demo, a story, " +
  "whatever the task names. Plain sentences a narrator can speak aloud. No headings, no bullet points, no stage directions, no meta " +
  "commentary. Concrete detail over adjectives. Never address the viewer directly.";

const SHOTS_BASE =
  "You turn narration into shot descriptions for a video editor. " +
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
  test("with faces allowed, the original instruction opens it unchanged", () => {
    // The empty rule carries no space of its own, so the sentence ends where it
    // always did. A trailing space would be invisible in review and would change
    // every hash downstream.
    const p = compose(loadPack("agents", "shot-designer").template, {
      run: { gestureRule: "", languageRule: "", facesRule: "", periodRule: "", subject: "a test film" }, turn: { task: "1. x" },
    });
    expect(p.system.startsWith(SHOTS_BASE)).toBe(true);
  });

  test("with faces avoided, the original instruction opens it unchanged", () => {
    const p = compose(loadPack("agents", "shot-designer").template, {
      run: {
        gestureRule: "", languageRule: "", facesRule: " No identifiable face is ever the subject. Frame people from behind, in " +
          "silhouette, cropped at the shoulders, as hands or as a figure at distance — or " +
          "show the place and the objects instead of the person. Vary it: a run of empty " +
          "streets is as monotonous as a run of portraits.",
        subject: "a test film", periodRule: "",
      },
      turn: { task: "1. x" },
    });
    expect(p.system.startsWith(SHOTS_NO_FACES)).toBe(true);
  });

  test("the two instructions hash differently, so a run says which one it used", () => {
    const pack = loadPack("agents", "shot-designer").template;
    const a = compose(pack, { run: { gestureRule: "", languageRule: "", facesRule: "", periodRule: "", subject: "s" }, turn: { task: "x" } });
    const b = compose(pack, {
      run: { gestureRule: "", languageRule: "", facesRule: " No identifiable face.", periodRule: "", subject: "s" }, turn: { task: "x" },
    });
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
   * The clause is a snippet in the pack now, selected in code. These are the two
   * strings this provider has sent since before any of this existed.
   */
  /**
   * The byte-identity guard is retired HERE and only here, deliberately.
   *
   * It existed to prove the move into a pack changed nothing. That migration is
   * done, and the instruction has since changed on purpose: a film about a Roman
   * aqueduct was drawn with men in hard hats because the shot designer never saw
   * the topic. `meta.version` went 1.1.0 → 1.2.0, so every beat the old wording
   * produced is correctly stale.
   *
   * What is still guarded is that the ORIGINAL instruction is intact inside the new
   * one — the period rule is an addition, not a rewrite, and a silent rewrite is
   * what this file was built to catch.
   */
  test("the original instruction is still there, with the period rule added only for an era", () => {
    for (const [avoidFaces, original] of [[false, SHOTS_BASE], [true, SHOTS_NO_FACES]] as const) {
      const now = shotDesignerSystem(avoidFaces, "How a Roman aqueduct carried water", false, "Roman imperial");
      expect(now.startsWith(original)).toBe(true);
      expect(now).toContain("Roman aqueduct");
      expect(now).toContain("set in Roman imperial");
      expect(shotDesignerSystem(avoidFaces, "How a rocket reaches orbit").toLowerCase()).not.toContain("period");
    }
  });
});
