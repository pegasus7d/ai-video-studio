import type { JsonSchema } from "@shared/ollama.ts";
import { LENGTH_TOLERANCE } from "@shared/spoken-length.ts";

/**
 * The outline ALLOCATES facts, it does not just name sections.
 *
 * Headings alone let every section reach for the same material: with two sections and
 * one page of notes, qwen told the Odell sighting twice and the overlap between
 * sections stayed near 50% even with the full prior text in the prompt. Deciding up
 * front which notes belong where is what actually partitions the story.
 */
export const OUTLINE_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    title: { type: "string" },
    sections: {
      type: "array",
      items: {
        type: "object",
        properties: {
          heading: { type: "string" },
          covers: {
            type: "array",
            items: { type: "string" },
            description: "The specific facts this section covers, and no other section.",
          },
        },
        required: ["heading", "covers"],
      },
    },
  },
  required: ["title", "sections"],
};

/**
 * How many sentences, said to the model rather than cut afterwards.
 *
 * A beat is one image, so "four images" is a request for four sentences. Asked
 * for a twenty-second reel with four images, the pipeline produced two shots:
 * the script came back as two sentences and the outline's whole second section
 * had been trimmed away. Trimming is a backstop; asking is the plan.
 *
 * "About" rather than "exactly" on purpose. A 7B asked for exactly four writes
 * four and pads the fourth, and `fitToWords` is behind this anyway.
 */
export function sentenceBrief(images: number | undefined): string {
  if (images === undefined || images <= 0) return "";
  const plural = images === 1 ? "sentence" : "sentences";
  return ` Write about ${images} ${plural} in total — each one becomes a single ` +
    `image on screen, so each should describe something that can be pictured.`;
}

/** Roughly one section per 90 seconds, so sections stay short enough to stay coherent. */
export function sectionCount(minutes: number): number {
  return Math.max(2, Math.min(12, Math.round(minutes / 1.5)));
}

/** The outline request, for any kind of video. */
export function outlinePrompt(o: {
  topic: string; minutes: number; kind: string; sentences: number; grounding: string;
}): string {
  return `Outline a ${o.kind} about: ${o.topic}. Give a title and ` +
    `${sectionCount(o.minutes)} sections that cover it in order. For each, give a ` +
    `heading and the specific facts it covers. Every fact belongs to exactly ONE ` +
    `section — split the material, do not let sections overlap.` +
    sentenceBrief(o.sentences) + o.grounding;
}

/**
 * Prompt construction for LLM script providers. Pure string building, so it lives in
 * shared/ rather than beside the provider: two providers in one stage directory are
 * siblings, and `no-sibling-providers` rightly forbids them importing each other.
 */
export interface SectionPrompt {
  readonly title: string;
  /** What kind of video, from `videoKind`: never assumed to be a documentary. */
  readonly kind: string;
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
    // The hook (quality plan 2, F2): the volcano film's first 8.8 s had nothing to hold anyone.
    ? "Nothing has been written yet; this opens the film. Open with one striking, concrete fact in 12 words or fewer."
    : `Already written — do NOT restate any of it, and do not reuse its facts or ` +
      `phrasing:\n"""${p.written.join("\n\n")}"""`;

  const remaining = p.sections.slice(p.index + 1).map((s) => s.heading);
  const ahead = remaining.length === 0
    ? "This is the final section; bring the story to a close."
    : `Later sections will cover: ${remaining.join("; ")}. Leave those to them.`;

  const lo = Math.round(p.words * (1 - LENGTH_TOLERANCE));
  const hi = Math.round(p.words * (1 + LENGTH_TOLERANCE));
  return `A ${p.kind}: "${p.title}".\n\nFull outline:\n${plan}\n\n${covered}\n\n` +
    `${ahead}\n\nWrite only section ${p.index + 1}, "${p.sections[p.index]?.heading ?? ""}", ` +
    `covering ONLY the facts allocated to it above.\n\n` +
    // A target, not a ceiling: "at most N ... a short section is correct" gave a
    // 1-minute request a 39 s film. The quota's old failure was padding with invented
    // facts, so the room is filled by explaining the allocated ones more fully.
    `Write about ${p.words} words (${lo}–${hi}); the length was asked for. If the ` +
    `facts run short, explain them more fully — how, why, what it looks like — but ` +
    `add no new facts.\nReturn only the narration.${p.grounding}`;
}


/**
 * Critique, then revise — the one agentic pattern ADR 0013 sanctions, and deliberately
 * a plain loop rather than a framework. It improves phrasing, not factuality: a model
 * asked to critique its own invention will happily defend it, which is why the
 * grounding check in `shared/grounding.ts` is a separate, deterministic pass.
 */
export async function critiqueAndRevise(
  prose: string,
  ask: (prompt: string, purpose: string) => Promise<string>,
): Promise<string> {
  const notes = await ask(
    `Critique this narration in at most four short bullets. Name only concrete ` +
      `problems: vagueness, repetition, sentences hard to say aloud, claims with no ` +
      `detail.\n\nDo NOT comment on whether a fact is correct, and do not suggest ` +
      `changing any name, number, date or place — those are fixed.\n"""${prose}"""`,
    "critique",
  );
  return ask(
    // It once rewrote "Four years" as "Three years" while the critique had only called
    // the phrasing "clear but can be simplified". A revise pass is for wording.
    `Rewrite this narration addressing the critique. Keep the length.\n\n` +
      `Every name, number, date and place must survive the rewrite EXACTLY as written. ` +
      `Changing one is a worse fault than any problem the critique raises.\n\n` +
      `Return only the narration.\n\nNARRATION:\n"""${prose}"""\n\n` +
      `CRITIQUE:\n"""${notes}"""`,
    "revise",
  );
}

/**
 * A schema constrains the SHAPE of what a model returns, not whether it bothered to
 * fill it in: qwen occasionally answers with an empty `sections` array. One bad
 * generation should cost a retry, not the unit — and if it still fails, the error
 * carries what actually came back rather than just saying it was empty.
 */
export async function outlineWithRetry(
  ask: (prompt: string, purpose: string, schema?: JsonSchema) => Promise<string>,
  prompt: string,
  report: (message: string) => void,
  attempts = 3,
): Promise<{ title: string; sections: Array<{ heading: string; covers: string[] }> }> {
  let last = "";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    last = await ask(prompt, `outline:${attempt}`, OUTLINE_SCHEMA);
    try {
      const parsed = JSON.parse(last) as { title?: unknown; sections?: unknown };
      const sections = Array.isArray(parsed.sections)
        ? parsed.sections.flatMap((x) => {
            const o = x as { heading?: unknown; covers?: unknown };
            if (typeof o.heading !== "string" || o.heading.trim() === "") return [];
            const covers = Array.isArray(o.covers)
              ? o.covers.filter((c): c is string => typeof c === "string" && c.trim() !== "")
              : [];
            return [{ heading: o.heading, covers }];
          })
        : [];
      if (sections.length > 0 && typeof parsed.title === "string" && parsed.title.trim() !== "") {
        return { title: parsed.title, sections };
      }
    } catch {
      /* fall through to the retry */
    }
    report(`outline attempt ${attempt}/${attempts} unusable, retrying`);
  }
  throw new Error(`outline unusable after ${attempts} attempts; last response: ${last.slice(0, 200)}`);
}

