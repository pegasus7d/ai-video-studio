import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { chat, evict, isUp, type JsonSchema } from "@shared/ollama.ts";
import { sectionPrompt } from "@shared/script-prompts.ts";
import "@stages/script/schema.ts";

/**
 * The script, written by a local LLM. This is the stage `00-overview.md` ranks FIRST for
 * perceived quality — above voice, pacing and images — so it is the one worth iterating
 * on, and the pipeline exists to make that cheap.
 *
 * ADR 0013 is explicit about the shape: outline, then section, then critique, then
 * revise, as a PLAIN LOOP inside the provider. No agentic framework. Every step's inputs
 * and outputs are known ahead of time; there is no runtime tool selection here.
 */
/**
 * The outline ALLOCATES facts, it does not just name sections.
 *
 * Headings alone let every section reach for the same material: with two sections and
 * one page of notes, qwen told the Odell sighting twice and the overlap between
 * sections stayed near 50% even with the full prior text in the prompt. Deciding up
 * front which notes belong where is what actually partitions the story.
 */
const OUTLINE_SCHEMA: JsonSchema = {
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

const VOICE =
  "You write narration for documentary videos. Plain declarative sentences a narrator " +
  "can speak aloud. No headings, no bullet points, no stage directions, no meta " +
  "commentary. Concrete detail over adjectives. Never address the viewer directly.";

export default defineProvider<"script", {
  model: string; temperature: number; wordsPerMinute: number; revise: boolean;
}>({
  meta: {
    id: "ollama/qwen", stage: "script", backend: "ollama",
    // qwen2.5:7b measured resident at 4.8 GB via /api/ps. heavy: true because ADR 0006
    // is about exactly this: 4.8 alongside FLUX's 6.03 is ~11 GB on a 16 GB machine.
    ramGB: 4.8, heavy: true, costPerUnit: 0, quality: 0.7, version: "1.0.0",
  },
  params: z.strictObject({
    model: z.string().default("qwen2.5:7b-instruct"),
    temperature: z.number().min(0).max(2).default(0.8),
    wordsPerMinute: z.number().positive().default(150),
    /** The critique-and-revise pass. Roughly doubles the time; skip it while iterating. */
    revise: z.boolean().default(true),
  }),

  async isAvailable() {
    return (await isUp())
      ? { ok: true }
      : { ok: false, reason: "ollama is not responding — start it with `ollama serve`" };
  },

  // ADR 0006: Ollama owns its own residency, so releasing the model is OUR job. Without
  // this the Governor's lease ends while qwen is still holding 4.8 GB.
  async unload() {
    await evict("qwen2.5:7b-instruct");
  },


  async *run(units, params, ctx) {
    for (const unit of units) {
      try {
        const words = Math.round(unit.input.targetMinutes * params.wordsPerMinute);
        const sources = unit.input.sources.trim();
        // Grounding, when it is available. A model asked to recall history invents it;
        // a model asked to retell supplied history mostly does not.
        const grounding = sources === ""
          ? ""
          : `\n\nUse ONLY the facts in these notes. If a detail is not here, leave it ` +
            `out — do not supply names, dates or places from memory.\n\nNOTES:\n"""${sources}"""`;
        const ask = (prompt: string, schema?: JsonSchema) =>
          chat({
            model: params.model, prompt, system: VOICE,
            temperature: params.temperature, signal: ctx.signal,
            ...(schema === undefined ? {} : { schema }),
          });

        ctx.report(unit.unitId, `outlining "${unit.input.topic}" (~${words} words)`);
        const outline = await outlineWithRetry(
          ask,
          `Outline a ${unit.input.targetMinutes}-minute narrated documentary about: ` +
            `${unit.input.topic}. Give a title and ${sectionCount(unit.input.targetMinutes)} ` +
            `section headings that tell the story in order.`,
          (msg) => ctx.report(unit.unitId, msg),
        );

        const perSection = Math.max(60, Math.round(words / outline.sections.length));
        const parts: string[] = [];
        for (const [i, section] of outline.sections.entries()) {
          ctx.report(unit.unitId, `section ${i + 1}/${outline.sections.length}: ${section.heading}`);
          let prose = await ask(sectionPrompt({
            title: outline.title, sections: outline.sections, index: i,
            written: parts, words: perSection, grounding,
          }));

          if (params.revise) {
            // Critique then revise — the one agentic pattern ADR 0013 sanctions, as a
            // loop rather than a framework.
            const notes = await ask(
              `Critique this narration in at most four short bullets. Name only concrete ` +
                `problems: vagueness, repetition, sentences hard to say aloud, claims ` +
                `with no detail.\n"""${prose}"""`,
            );
            prose = await ask(
              `Rewrite this narration addressing the critique. Keep the length. Return ` +
                `only the narration.\n\nNARRATION:\n"""${prose}"""\n\nCRITIQUE:\n"""${notes}"""`,
            );
          }
          parts.push(clean(prose));
        }

        yield {
          unitId: unit.unitId, ok: true, paths: [],
          out: { title: outline.title.trim(), body: parts.join("\n\n") },
        };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});

/**
 * A schema constrains the SHAPE of what a model returns, not whether it bothered to
 * fill it in: qwen occasionally answers with an empty `sections` array. One bad
 * generation should cost a retry, not the unit — and if it still fails, the error
 * carries what actually came back rather than just saying it was empty.
 */
async function outlineWithRetry(
  ask: (prompt: string, schema?: JsonSchema) => Promise<string>,
  prompt: string,
  report: (message: string) => void,
  attempts = 3,
): Promise<{ title: string; sections: Array<{ heading: string; covers: string[] }> }> {
  let last = "";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    last = await ask(prompt, OUTLINE_SCHEMA);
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

/** Roughly one section per 90 seconds, so sections stay short enough to stay coherent. */
function sectionCount(minutes: number): number {
  return Math.max(2, Math.min(12, Math.round(minutes / 1.5)));
}

/** Models leak scaffolding however firmly you ask them not to. */
function clean(text: string): string {
  return text
    .replace(/^\s*(?:narration|section)\s*:?\s*/giu, "")
    .replace(/^#+\s.*$/gmu, "")
    .replace(/^\s*[-*]\s+/gmu, "")
    .replace(/"""/gu, "")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}
