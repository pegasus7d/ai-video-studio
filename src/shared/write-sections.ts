import { critiqueAndRevise, sectionPrompt } from "@shared/script-prompts.ts";
import { groundedRevise } from "@shared/grounding.ts";

/**
 * Writing a script, section by section: draft, polish, check against the notes.
 *
 * The one agentic pattern this repo sanctions, and deliberately a plain loop
 * rather than a framework (ADR 0013, and 0016 does not change this shape — it
 * changes where the INSTRUCTION lives). Split out of the Ollama provider at the
 * 200-line budget, on the seam that was already there: that file knows how to
 * talk to Ollama, this one knows what a narrated script is made of.
 */
export interface SectionsInput {
  readonly title: string;
  readonly kind: string;
  readonly sections: ReadonlyArray<{ heading: string; covers: ReadonlyArray<string> }>;
  readonly words: number;
  readonly grounding: string;
  readonly language: string;
  readonly sources: string;
  readonly topic: string;
  readonly revise: boolean;
  readonly ask: (prompt: string, purpose: string) => Promise<string>;
  readonly report: (message: string) => void;
  readonly clean: (prose: string) => string;
}

export async function writeSections(input: SectionsInput): Promise<string[]> {
  // No floor: `max(60, …)` asked a ten-second film for 120 words (`wordBudget`).
  const perSection = Math.round(input.words / Math.max(1, input.sections.length));
  const parts: string[] = [];

  for (const [i, section] of input.sections.entries()) {
    input.report(`section ${i + 1}/${input.sections.length}: ${section.heading}`);
    let prose = await input.ask(sectionPrompt({
      title: input.title, kind: input.kind, sections: input.sections, index: i,
      written: parts, words: perSection, grounding: input.grounding + input.language,
    }), "section");

    // Critique-and-revise is two more model calls a section, around eight
    // seconds each. On a forty-two word film that is most of the wall clock
    // spent polishing two sentences — the debug trace showed exactly that.
    // Worth it for a four-minute script, not for a reel.
    if (input.revise && perSection >= 80) {
      prose = await critiqueAndRevise(prose, input.ask);
    }
    if (input.sources !== "") {
      prose = await groundedRevise({
        prose, sources: input.sources, grounding: input.grounding,
        allow: [input.topic, input.title],
        ask: (p) => input.ask(p, "ground"),
        report: input.report,
      });
    }

    parts.push(await atLeast(input.clean(prose), perSection, input));
  }

  return parts;
}

const count = (s: string): number => s.split(/\s+/u).filter((w) => w !== "").length;

/**
 * A 7B writes short whatever it is told (sky Short: asked 30-40 a section, wrote 22
 * and 25, so 30 s came out 20.8 s). Long is trimmed later (fitToWords); short was
 * never mended. One expand pass, kept only if it lands longer and not past the band.
 * ponytail: one retry, no loop; a second miss ships short rather than doubling the wait.
 */
async function atLeast(prose: string, words: number, input: SectionsInput): Promise<string> {
  const have = count(prose);
  if (words <= 0 || have >= Math.round(words * 0.85)) return prose;
  input.report(`section came out at ${have} words of ~${words}; expanding once`);
  const longer = input.clean(await input.ask(
    `This narration is ${have} words. It must be about ${words} words ` +
    `(${Math.round(words * 0.85)}-${Math.round(words * 1.15)}). Rewrite it to that length: ` +
    `explain the same facts more fully — how, why, what it looks like. Add no new facts, ` +
    `names, numbers or dates. Reply with the narration only.\n\n"""${prose}"""${input.language}`,
    "expand",
  ));
  const n = count(longer);
  return n > have && n <= Math.round(words * 1.3) ? longer : prose;
}
