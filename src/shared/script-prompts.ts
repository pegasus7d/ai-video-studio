/**
 * Prompt construction for LLM script providers. Pure string building, so it lives in
 * shared/ rather than beside the provider: two providers in one stage directory are
 * siblings, and `no-sibling-providers` rightly forbids them importing each other.
 */
export interface SectionPrompt {
  readonly title: string;
  readonly sections: ReadonlyArray<{ heading: string; covers: ReadonlyArray<string> }>;
  readonly index: number;
  readonly written: ReadonlyArray<string>;
  readonly words: number;
  readonly grounding: string;
}

/**
 * Carry real context between sections.
 *
 * Passing only the tail of the previous section was not enough: with grounding notes in
 * every prompt and no view of what had already been said, qwen rewrote section one as
 * section two almost verbatim. A section needs THREE things — where it sits in the whole
 * outline, everything written so far, and an explicit instruction about what is already
 * covered. Sections are a few hundred words each, so passing them whole costs little
 * against a 32k context.
 */
export function sectionPrompt(p: SectionPrompt): string {
  const plan = p.sections
    .map((s, i) => {
      const covers = s.covers.length === 0 ? "" : `\n     covers: ${s.covers.join("; ")}`;
      return `${i + 1}. ${s.heading}${i === p.index ? "   <- write THIS one" : ""}${covers}`;
    })
    .join("\n");

  const covered = p.written.length === 0
    ? "Nothing has been written yet; this opens the film."
    : `Already written — do NOT restate any of it, and do not reuse its facts or ` +
      `phrasing:\n"""${p.written.join("\n\n")}"""`;

  const remaining = p.sections.slice(p.index + 1).map((s) => s.heading);
  const ahead = remaining.length === 0
    ? "This is the final section; bring the story to a close."
    : `Later sections will cover: ${remaining.join("; ")}. Leave those to them.`;

  return `Documentary: "${p.title}".\n\nFull outline:\n${plan}\n\n${covered}\n\n` +
    `${ahead}\n\nWrite only section ${p.index + 1}, "${p.sections[p.index]?.heading ?? ""}", ` +
    `covering ONLY the facts allocated to it above.\n\n` +
    // A word QUOTA makes the model pad: given three facts and 150 words to fill, it
    // invents the rest. Allocating facts per section cut repetition from 49% to 7% and
    // immediately reintroduced invented detail, because the quota survived. A ceiling
    // lets a thin section simply be short.
    `Aim for at most ${p.words} words, and STOP once the allocated facts are told — a ` +
    `short section is correct, padding is not. Add nothing beyond those facts.\n` +
    `Return only the narration.${p.grounding}`;
}


/**
 * Critique, then revise — the one agentic pattern ADR 0013 sanctions, and deliberately
 * a plain loop rather than a framework. It improves phrasing, not factuality: a model
 * asked to critique its own invention will happily defend it, which is why the
 * grounding check in `shared/grounding.ts` is a separate, deterministic pass.
 */
export async function critiqueAndRevise(
  prose: string,
  ask: (prompt: string) => Promise<string>,
): Promise<string> {
  const notes = await ask(
    `Critique this narration in at most four short bullets. Name only concrete ` +
      `problems: vagueness, repetition, sentences hard to say aloud, claims with no ` +
      `detail.\n"""${prose}"""`,
  );
  return ask(
    `Rewrite this narration addressing the critique. Keep the length. Return only the ` +
      `narration.\n\nNARRATION:\n"""${prose}"""\n\nCRITIQUE:\n"""${notes}"""`,
  );
}
