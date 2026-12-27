import { z } from "zod";
import { loadPack } from "@core/agent-pack.ts";
import { compose } from "@core/prompt.ts";
import { defineProvider } from "@core/provider.ts";
import { DialogueScript, dialogueShots, scriptProblem } from "@shared/dialogue.ts";
import { chat, evict, hasModel, isUp, NUM_PREDICT, tuned, type JsonSchema } from "@shared/ollama.ts";
import { bibleOf, loadSeries, storedRefs, type Series } from "@shared/series.ts";
import "@stages/beats/schema.ts";

/**
 * A film whose characters talk to each other (ADR 0044): the brain writes scenes of shots, one speaker
 * and one line in each, and `shared/dialogue.ts` makes each an H3 shot with its speaker's voice.
 */
const WRITER = loadPack("agents", "dialogue-writer");

const scriptSchema = (series: Series): JsonSchema => {
  const words = { type: "string" } as const;
  const object = (properties: Record<string, JsonSchema>): JsonSchema => ({ type: "object", properties, required: Object.keys(properties) });
  const list = (items: JsonSchema): JsonSchema => ({ type: "array", items });
  const shot = object({
    who: { type: "string", enum: Object.keys(series.characters) }, line: words, opens: words, action: words, ends: words, camera: words, sounds: words,
  });
  return object({ scenes: list(object({ place: { type: "string", enum: Object.keys(series.places) }, shots: list(shot) })) });
};

let loaded: string | undefined;

export default defineProvider<"beats", { series: string; model: string; temperature: number; maxShots: number }>({
  meta: {
    id: "ollama/h3-dialogue", stage: "beats", backend: "ollama",
    // The brain is 17.5 GB of weights, mapped: what the Mac can give it is its whole budget.
    ramGB: 11, heavy: true, costPerUnit: 0, quality: 0.8, version: "1.0.0",
  },
  params: z.strictObject({
    /** The bible the film is about: a folder of `series/`. Whoever speaks needs a `voice` in it. */
    series: z.string().min(1).default("juno-and-pim"),
    model: z.string().default(WRITER.model.id),
    temperature: z.number().min(0).max(2).default(WRITER.model.temperature),
    /** Each shot is 8 to 9 minutes of a GPU for one small preview. */
    maxShots: z.number().int().min(1).default(8),
  }),
  identity: (params) => ({ pack: WRITER.hash, series: loadSeries(params.series).hash }),
  async isAvailable() {
    if (!(await isUp())) return { ok: false, reason: "ollama is not responding — start it with `ollama serve`" };
    return (await hasModel(WRITER.model.id)) ? { ok: true } : { ok: false, reason: `${WRITER.model.id} is not in ollama (docs/08-running.md, the brain)` };
  },
  holds: (params) => params.model,
  async unload() {
    if (loaded !== undefined) await evict(loaded);
  },

  async *run(units, params, ctx) {
    loaded = params.model;
    for (const unit of units) {
      try {
        // ponytail: English only, as the voices of the bible and the prompt's [English] are; another language needs both.
        if (ctx.request.language !== "en") throw new Error(`a film whose characters talk is in English, not "${ctx.request.language}"`);
        const series = loadSeries(params.series);
        const { system, user } = compose(WRITER.template, {
          run: { bible: bibleOf(series) }, turn: { topic: ctx.request.topic, story: unit.input.body, shots: String(params.maxShots) },
        });
        const ask = async (prompt: string, purpose: string) => DialogueScript.safeParse(JSON.parse(await chat(tuned({
          model: params.model, temperature: params.temperature, signal: ctx.signal, system, prompt, schema: scriptSchema(series), purpose, numPredict: NUM_PREDICT,
          onCall: (call) => ctx.recordLlm({ unitId: unit.unitId, ...call }),
        })))).data;
        const wrong = (s: DialogueScript | undefined) => (s === undefined ? "it is not a list of scenes" : scriptProblem(series, s, params.maxShots));

        ctx.report(unit.unitId, `writing a scene for ${Object.keys(series.characters).join(" and ")}`);
        let script = await ask(user, "dialogue");
        const why = wrong(script);
        if (why !== undefined) {
          ctx.report(unit.unitId, `asked again (${why})`);
          script = await ask(`${user}\n\nYou wrote:\n${JSON.stringify(script)}\n\nIt was rejected: ${why}. Give the whole script again with that put right.`, "dialogue:repair");
        }
        const still = wrong(script);
        if (script === undefined || still !== undefined) throw new Error(`no usable script: ${still}`);

        const beats = await Promise.all(dialogueShots(series, script).map(async ({ text, prompt, about, refs, voice }, index) => ({
          index, text, shot: { prompt, about, refs: await storedRefs(refs, ctx.artifactsDir), talk: voice === undefined ? {} : { voice } },
        })));
        yield { unitId: unit.unitId, ok: true, paths: [], out: { beats } };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});
