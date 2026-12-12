import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { shotDesignerSystem } from "@providers/beats/ollama-qwen-beats.ts";
import { outlinePrompt, sectionPrompt } from "@shared/script-prompts.ts";
import { videoKind } from "@shared/spoken-length.ts";
import { ERA_SYSTEM } from "@shared/era.ts";
import { withoutNarrator } from "@shared/narrator-text.ts";

/**
 * The tool makes explainers, how-tos, product demos, character videos and shorts — not
 * only history documentaries. Every prompt used to assume one: "You write narration for
 * documentary videos", "Outline a 1-minute narrated documentary", and a worked example
 * about Roman aqueducts sent to a film about rockets. The owner read those prompts in
 * `avs trace --llm` for a rocket, a sky and a Romans film; this pins them generic.
 */
const ONE_SUBJECT = /documentar|aqueduct|\broman|\brome\b|new york|\bnyc\b|spider/iu;

/** A pack's text as the model sees it: front-matter comments are for people, not models. */
const packText = (id: string): string => {
  const raw = readFileSync(join("agents", id, "AGENT.md"), "utf8");
  const [, front = "", ...body] = raw.split(/^---$/mu);
  return front.split("\n").filter((l) => !/^\s*#/u.test(l)).join("\n") + body.join("---");
};

describe("no prompt is tied to one subject or genre", () => {
  test("no agent pack sends documentary, Roman, aqueduct, New York or Spider-Man wording", () => {
    for (const id of readdirSync("agents").filter((d) => !d.includes("."))) {
      expect({ id, hit: packText(id).match(ONE_SUBJECT)?.[0] }).toEqual({ id, hit: undefined });
    }
  });

  test("the outline asks for the run's kind of video, not a documentary", () => {
    const kind = videoKind({ minutes: 1, genre: "" });
    const p = outlinePrompt({ topic: "how a rocket reaches orbit", minutes: 1, kind, sentences: 0, grounding: "" });
    expect(p).not.toMatch(ONE_SUBJECT);
    expect(p).toContain("1-minute narrated video");
    expect(p).toContain("how a rocket reaches orbit");
  });

  test("a genre given by the run is named — documentary only when the run says so", () => {
    expect(videoKind({ minutes: 2, genre: "how-to" })).toBe("2-minute narrated how-to");
    expect(videoKind({ minutes: 0.5, genre: "documentary" })).toBe("30-second narrated documentary");
  });

  test("a section is written for the video's kind", () => {
    const p = sectionPrompt({
      title: "Reaching orbit", kind: "1-minute narrated video",
      sections: [{ heading: "Liftoff", covers: ["thrust"] }], index: 0, written: [], words: 70, grounding: "",
    });
    expect(p).not.toMatch(ONE_SUBJECT);
    expect(p).toContain("1-minute narrated video");
  });

  test("the era question is about a video's subject, not a documentary's", () => {
    expect(ERA_SYSTEM).not.toMatch(ONE_SUBJECT);
  });
});

describe("the period paragraph is sent only when there is a period", () => {
  test("no era: no period rule and no worked example about another subject", () => {
    const s = shotDesignerSystem(true, "how a rocket reaches orbit", false, "");
    expect(s).not.toMatch(ONE_SUBJECT);
    expect(s).not.toMatch(/\bperiod\b/iu);
  });

  test("an era: the rule names it, in words that fit any period", () => {
    const s = shotDesignerSystem(true, "how ukiyo-e prints were made", false, "Edo-period Japan");
    expect(s).toContain("Edo-period Japan");
    expect(s).toMatch(/\bperiod\b/iu);
    expect(s).not.toMatch(ONE_SUBJECT);
  });
});

describe("the drawn narrator stays out of the picture", () => {
  test("with a narrator, the shot designer is told never to describe it in imagePrompt", () => {
    const s = shotDesignerSystem(true, "why the sky is blue", true, "");
    expect(s).toMatch(/never describe the narrator/iu);
  });

  test("a sentence about the narrator is cut from an image prompt; the rest survives", () => {
    expect(withoutNarrator("A wide shot of a clear blue sky with white clouds. The narrator nods while pointing upward."))
      .toBe("A wide shot of a clear blue sky with white clouds.");
    expect(withoutNarrator("The narrator points at the ruler. A wooden ruler on a desk, marked in centimetres."))
      .toBe("A wooden ruler on a desk, marked in centimetres.");
    expect(withoutNarrator("Close-up of a ruler; the narrator's hand rests beside it.")).toBe("");
  });

  test("a prompt that never mentions a narrator is untouched", () => {
    const p = "A rocket on a launchpad at night, flames at its base.";
    expect(withoutNarrator(p)).toBe(p);
  });
});
