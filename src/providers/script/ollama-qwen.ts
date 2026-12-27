import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { chat, evict, isUp, tuned, type JsonSchema } from "@shared/ollama.ts";
import { outlinePrompt, outlineWithRetry, sectionCount } from "@shared/script-prompts.ts";
import { writeSections } from "@shared/write-sections.ts";
import { loadPack } from "@core/agent-pack.ts";
import { compose } from "@core/prompt.ts";
import { LENGTH_TOLERANCE, videoKind, wordBudget } from "@shared/spoken-length.ts";
import { fitToWords } from "@shared/fit-length.ts";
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
  sentences: number; genre: string;
}>({
  meta: {
    id: "ollama/qwen", stage: "script", backend: "ollama",
    // The brain is 17.5 GB of weights, mapped: what the Mac can give it is its whole budget.
    // Until 2026-12-27 this was a 7B at 4.8 GB, chosen for headroom (docs/experiments.md).
    // 1.8.0: the pack's temperature and qwen's own sampling; the outline near-greedy with its schema in the prompt.
    // 1.7.0: a section that comes out short is expanded once (write-sections atLeast).
    // 1.6.0: no prompt assumes a documentary — the video's kind (length, `genre`)
    // is a parameter — and the words are a TARGET with a band, at kokoro's
    // measured rate, not a ceiling. 1.5.0: the script is asked for a SENTENCE COUNT when the brief names one,
    // and critique-and-revise is skipped on very short sections. 1.4.0: the word
    // budget binds — the script is trimmed at sentence boundaries, because a 7B
    // writes one length whatever the prompt asks, and a ten-second request
    // produced a thirty-eight second film.
    ramGB: 11, heavy: true, costPerUnit: 0, quality: 0.7, version: "1.8.0",
  },
  params: z.strictObject({
    model: z.string().default(NARRATOR.model.id),
    temperature: z.number().min(0).max(2).default(NARRATOR.model.temperature),
    /** Kokoro measured ~2.3 words a second on three real runs (docs/experiments.md). */
    wordsPerMinute: z.number().positive().default(140),
    /**
     * What genre the video is — "how-to", "product demo", "documentary" — named in
     * the prompts. Empty says only "video": a genre is the run's to give, never assumed.
     */
    genre: z.string().default(""),
    /** The critique-and-revise pass. Roughly doubles the time; skip it while iterating. */
    revise: z.boolean().default(true),
    /**
     * How many sentences to write, which is how many images the video has.
     *
     * Set from "with four images" in the chat. A beat is one image, so asking
     * the model for the count is the fix; `fitToWords` behind it is the
     * backstop. Without it, a trimmed script left two sentences where four
     * images had been asked for, and the outline's second section vanished.
     */
    sentences: z.number().int().min(0).default(0),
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
  // this the Governor's lease ends while the brain is still loaded.
  holds: (params) => params.model,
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
        const minutes = unit.input.targetMinutes;
        const kind = videoKind({ minutes, genre: params.genre });
        const words = wordBudget(minutes, params.wordsPerMinute, sectionCount(minutes)).target;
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
          return chat(tuned({
            model: params.model, prompt: composed.user, system: composed.system, purpose,
            temperature: params.temperature, signal: ctx.signal,
            onCall: (call) => ctx.recordLlm({ unitId: unit.unitId, ...call }),
            ...(schema === undefined ? {} : { schema }),
          }));
        };

        ctx.report(unit.unitId, `outlining "${unit.input.topic}" (~${words} words)`);
        const outline = await outlineWithRetry(
          ask,
          outlinePrompt({ topic: unit.input.topic, minutes, kind, sentences: params.sentences, grounding }),
          (msg) => ctx.report(unit.unitId, msg),
        );

        const parts = await writeSections({
          title: outline.title, kind, sections: outline.sections, words,
          grounding, language: lang, sources, topic: unit.input.topic,
          revise: params.revise,
          ask: (prompt, purpose) => ask(prompt, purpose),
          report: (m) => ctx.report(unit.unitId, m),
          clean,
        });

        yield {
          unitId: unit.unitId, ok: true, paths: [],
          out: { title: outline.title.trim(), body: fitToWords(parts.join("\n\n"), words, LENGTH_TOLERANCE) },
        };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});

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
