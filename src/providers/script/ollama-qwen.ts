import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { chat, evict, isUp, type JsonSchema } from "@shared/ollama.ts";
import { critiqueAndRevise, outlineWithRetry, sectionPrompt } from "@shared/script-prompts.ts";
import { loadPack } from "@core/agent-pack.ts";
import { compose } from "@core/prompt.ts";
import { spokenLength } from "@shared/spoken-length.ts";
import { fitToWords } from "@shared/fit-length.ts";
import { groundedRevise } from "@shared/grounding.ts";
import { languageInstruction } from "@shared/voices.ts";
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
 * The voice lives in `agents/narrator/AGENT.md`, not here.
 *
 * It is the thing that decides what the narration sounds like, and the same model
 * on one corpus scored 30%, 15% and 85% across three wordings of an instruction
 * (`docs/experiments.md`). Behaviour that swings that far on an edit belongs in a
 * file a person reviews and diffs, beside the eval that judges it — not in a
 * string literal where changing it looks like changing code.
 *
 * `test/providers/prompt-migration.test.ts` holds the old literal and fails if the
 * pack drifts a byte from it, so this move changed no frame of any video.
 */
const NARRATOR = loadPack("agents", "narrator");

/** The model the last run actually used, so unload() can release the right one. */
let loaded: string | undefined;

export default defineProvider<"script", {
  model: string; temperature: number; wordsPerMinute: number; revise: boolean;
}>({
  meta: {
    id: "ollama/qwen", stage: "script", backend: "ollama",
    // qwen2.5:7b measured resident at 4.8 GB via /api/ps, against an 11 GB budget.
    //
    // 14b was tried and reverted. It measured 9.48 GB — it fits, but it leaves 1.5 GB
    // of headroom instead of 6.2, so nothing survives a mistake: one orphaned sidecar
    // and the machine is in swap. That is not theoretical. An evening of it ended with
    // ~1 GB free, four stranded FLUX processes and a model Ollama would not release,
    // because a killed run never reaches the Governor's finally block and never sends
    // evict. 7b leaks 4.8 GB in that situation; 14b leaks 9.5.
    //
    // The accuracy argument for 14b still stands (docs/experiments.md), so this is a
    // headroom decision, not a quality one. Raise `model` in a profile when the machine
    // is otherwise idle and the take matters.
    // 1.4.0: the word budget BINDS. The script is trimmed to it at sentence
    // boundaries, because a 7B writes one length whatever the prompt asks — a
    // ten-second request produced a thirty-eight second film.
    ramGB: 4.8, heavy: true, costPerUnit: 0, quality: 0.7, version: "1.4.0",
  },
  params: z.strictObject({
    model: z.string().default("qwen2.5:7b-instruct"),
    temperature: z.number().min(0).max(2).default(0.8),
    wordsPerMinute: z.number().positive().default(150),
    /** The critique-and-revise pass. Roughly doubles the time; skip it while iterating. */
    revise: z.boolean().default(true),
  }),

  /**
   * The pack's hash, so editing agents/narrator/ invalidates the scripts the old
   * wording wrote. Without this the instruction would be the one input to this
   * provider that `artifactId` could not see.
   */
  identity() {
    return { pack: NARRATOR.hash };
  },

  async isAvailable() {
    return (await isUp())
      ? { ok: true }
      : { ok: false, reason: "ollama is not responding — start it with `ollama serve`" };
  },

  // ADR 0006: Ollama owns its own residency, so releasing the model is OUR job. Without
  // this the Governor's lease ends while qwen is still holding 4.8 GB.
  async unload() {
    // Evict whatever was actually loaded, not a hardcoded name. `unload()` takes no
    // params by contract, so the model is remembered from the last run. Hardcoding it
    // meant that switching the `model` param would evict a model that was not loaded
    // and leave the real one resident — exactly the OOM ADR 0006 exists to prevent,
    // and it would have fired the first time a bigger model was tried.
    if (loaded !== undefined) await evict(loaded);
  },


  async *run(units, params, ctx) {
    loaded = params.model;
    for (const unit of units) {
      try {
        const words = Math.round(unit.input.targetMinutes * params.wordsPerMinute);
        const sources = unit.input.sources.trim();
        // Grounding, when it is available. A model asked to recall history invents it;
        // a model asked to retell supplied history mostly does not.
        // The run's language, stated by name, appended to every prompt in the loop.
        const lang = languageInstruction(ctx.request.language);
        const grounding = sources === ""
          ? ""
          : `\n\nUse ONLY the facts in these notes. If a detail is not here, leave it ` +
            `out — do not supply names, dates or places from memory.\n\nNOTES:\n"""${sources}"""`;
        // Every exchange is recorded, so `avs trace --llm` can show exactly which
        // prompt produced which sentence.
        const ask = (prompt: string, purpose: string, schema?: JsonSchema) => {
          const composed = compose(NARRATOR.template, { run: {}, turn: { task: prompt } });
          return chat({
            model: params.model, prompt: composed.user, system: composed.system, purpose,
            temperature: params.temperature, signal: ctx.signal,
            onCall: (call) => ctx.recordLlm({ unitId: unit.unitId, ...call }),
            ...(schema === undefined ? {} : { schema }),
          });
        };

        ctx.report(unit.unitId, `outlining "${unit.input.topic}" (~${words} words)`);
        const outline = await outlineWithRetry(
          ask,
          // Said the way a person would. The raw number produced "outline a
          // 0.16666666666666666-minute narrated documentary", found by reading
          // the debug trace of a real run.
          `Outline a ${spokenLength(unit.input.targetMinutes)} narrated documentary about: ` +
            `${unit.input.topic}. Give a title and ${sectionCount(unit.input.targetMinutes)} ` +
            `sections that tell the story in order. For each, give a heading and the ` +
            `specific facts it covers. Every fact belongs to exactly ONE section — split ` +
            `the material, do not let sections overlap.${grounding}`,
          (msg) => ctx.report(unit.unitId, msg),
        );

        const askSection = (prompt: string) => ask(prompt, "section");
        const perSection = Math.max(60, Math.round(words / outline.sections.length));
        const parts: string[] = [];
        for (const [i, section] of outline.sections.entries()) {
          ctx.report(unit.unitId, `section ${i + 1}/${outline.sections.length}: ${section.heading}`);
          let prose = await askSection(sectionPrompt({
            title: outline.title, sections: outline.sections, index: i,
            written: parts, words: perSection, grounding: grounding + lang,
          }));

          if (params.revise) {
            prose = await critiqueAndRevise(prose, (p, purpose) => ask(p, purpose));
          }
          if (sources !== "") {
            prose = await groundedRevise({
              prose, sources, grounding,
              allow: [unit.input.topic, outline.title],
              ask: (p) => ask(p, "ground"),
              report: (m) => ctx.report(unit.unitId, m),
            });
          }

          parts.push(clean(prose));
        }

        yield {
          unitId: unit.unitId, ok: true, paths: [],
          // The budget BINDS. A 7B writes documentary at one length whatever the
          // prompt asks, and a forty-five second film from a twenty second
          // request is three fifteen-second shots — a slideshow by arithmetic.
          out: { title: outline.title.trim(), body: fitToWords(parts.join("\n\n"), words) },
        };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});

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
