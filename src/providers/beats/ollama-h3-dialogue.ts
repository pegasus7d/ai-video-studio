import { z } from "zod";
import { loadPack } from "@core/agent-pack.ts";
import { compose } from "@core/prompt.ts";
import { defineProvider } from "@core/provider.ts";
import { dialogueParts, DialogueScript, dialogueShots, scriptProblem, TALKS_IN } from "@shared/dialogue.ts";
import { castProblem } from "@shared/cast.ts";
import { EMOTIONS, SOUNDS } from "@shared/feeling.ts";
import { chat, evict, hasModel, isUp, NUM_PREDICT, tuned, type JsonSchema } from "@shared/ollama.ts";
import { bibleOf, loadSeries, storedRefs, type Series } from "@shared/series.ts";
import "@stages/beats/schema.ts";

/**
 * A film whose characters talk to each other (ADR 0044): the brain writes scenes of shots, one speaker
 * and one line in each, and `shared/dialogue.ts` makes each an H3 shot with its speaker's voice.
 */
const WRITER = loadPack("agents", "dialogue-writer");

/** `share`: a part of a long film is one scene of about that many shots, with a line in each. Asked in words alone, the brain wrote 6 of 12, or filled 12 of 18 with silence. */
const scriptSchema = (series: Series, share?: number): JsonSchema => {
  const words = { type: "string" } as const;
  const object = (properties: Record<string, JsonSchema>): JsonSchema => ({ type: "object", properties, required: Object.keys(properties) });
  const list = (items: JsonSchema, count: { minItems?: number; maxItems?: number }): JsonSchema => ({ type: "array", items, ...count });
  const shot = object({
    who: { type: "string", enum: Object.keys(series.characters) }, line: share === undefined ? words : { ...words, minLength: 2 }, opens: words, action: words, ends: words, camera: words, sounds: words,
    emotion: { type: "string", enum: ["none", ...EMOTIONS] }, intensity: { type: "integer" }, sound: { type: "string", enum: ["none", ...SOUNDS] },
  });
  const [scenes, shots] = share === undefined ? [{}, {}] : [{ minItems: 1, maxItems: 1 }, { minItems: Math.ceil(share * 0.8), maxItems: share }];
  return object({ scenes: list(object({ place: { type: "string", enum: Object.keys(series.places) }, shots: list(shot, shots) }), scenes) });
};

/** A part of a long film as the story it is asked for: what was told, what this part tells, and what was just said. Never what comes later: the brain told it at once. */
function partOf(parts: ReadonlyArray<{ story: string; shots: number }>, i: number, before: DialogueScript): string {
  const said = before.scenes.flatMap((s) => s.shots).filter((s) => s.line.trim() !== "").slice(-10).map((s) => `${s.who}: ${s.line}`);
  return [
    ...(i === 0 ? [] : ["What was told already, not to be told again:", ...parts.slice(0, i).map((p) => p.story), ""]),
    `This is part ${i + 1} of ${parts.length} of the film. Tell only this, moment by moment, in about ${parts[i]!.shots} shots, and stop where it stops:`, parts[i]!.story,
    ...(said.length === 0 ? [] : ["", "The last lines before this part. Go on from them, and do not say them again:", ...said]),
  ].join("\n");
}

let loaded: string | undefined;

export default defineProvider<"beats", { series: string; model: string; temperature: number; maxShots: number }>({
  meta: {
    id: "ollama/h3-dialogue", stage: "beats", backend: "ollama",
    // The brain is 17.5 GB of weights, mapped: what the Mac can give it is its whole budget.
    ramGB: 11, heavy: true, costPerUnit: 0, quality: 0.8, version: "1.4.0",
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
        // Before the brain is asked, not after: dialogueShots refuses it too.
        if (TALKS_IN[ctx.request.language] === undefined) throw new Error(`a film whose characters talk is in ${Object.values(TALKS_IN).join(" or ")}, not "${ctx.request.language}"`);
        const series = loadSeries(params.series);
        const parts = dialogueParts(unit.input.body, params.maxShots);
        const script: DialogueScript = { scenes: [] };
        for (const [i, part] of parts.entries()) {
          const at = parts.length === 1 ? "" : `part ${i + 1} of ${parts.length}: `;
          const story = parts.length === 1 ? part.story : partOf(parts, i, script);
          const { system, user } = compose(WRITER.template, {
            run: { bible: bibleOf(series) }, turn: { topic: ctx.request.topic, story, shots: String(part.shots) },
          });
          const ask = async (prompt: string, purpose: string) => DialogueScript.safeParse(JSON.parse(await chat(tuned({
            model: params.model, temperature: params.temperature, signal: ctx.signal, system, prompt, schema: scriptSchema(series, parts.length === 1 ? undefined : part.shots), purpose, numPredict: NUM_PREDICT,
            onCall: (call) => ctx.recordLlm({ unitId: unit.unitId, ...call }),
          })))).data;
          const wrong = (s: DialogueScript | undefined) => (s === undefined ? "it is not a list of scenes" : scriptProblem(series, s, part.shots));

          ctx.report(unit.unitId, `${at}writing a scene for ${Object.keys(series.characters).join(" and ")}`);
          let written = await ask(user, "dialogue");
          // One wrong answer in a long film would throw away all the parts before it, so a part has a second repair.
          for (let tries = parts.length === 1 ? 1 : 2; tries > 0; tries--) {
            const why = wrong(written);
            if (why === undefined) break;
            ctx.report(unit.unitId, `${at}asked again (${why})`);
            written = await ask(`${user}\n\nYou wrote:\n${JSON.stringify(written)}\n\nIt was rejected: ${why}. Give the whole script again with that put right.`, "dialogue:repair");
          }
          const still = wrong(written);
          if (written === undefined || still !== undefined) throw new Error(`${at}no usable script: ${still}`);
          script.scenes.push(...written.scenes);
        }

        // Before anything is painted: two characters in one voice, or one with none, is a film to throw away.
        const clash = castProblem(series, script.scenes.flatMap((s) => s.shots).filter((s) => s.line.trim() !== "").map((s) => s.who), ctx.request.language);
        if (clash !== undefined) throw new Error(clash);

        const beats = await Promise.all(dialogueShots(series, script, ctx.request.language).map(async ({ text, prompt, about, refs, who, voice, style, feeling }, index) => ({
          index, text, shot: { prompt, about, refs: await storedRefs(refs, ctx.artifactsDir), talk: voice === undefined ? {} : { ...(who === undefined ? {} : { who }), voice, ...(style === undefined ? {} : { style }), ...feeling } },
        })));
        yield { unitId: unit.unitId, ok: true, paths: [], out: { beats } };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});
