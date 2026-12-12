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

    parts.push(input.clean(prose));
  }

  return parts;
}
