import { copyFile, mkdir } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { z } from "zod";
import { loadPack } from "@core/agent-pack.ts";
import { hashBytes } from "@core/hash.ts";
import { compose } from "@core/prompt.ts";
import { defineProvider } from "@core/provider.ts";
import { aboutShot, h3Prompt, shotProblem, type PlannedShot } from "@shared/h3-prompt.ts";
import { chat, evict, hasModel, isUp, NUM_PREDICT, tuned, type JsonSchema } from "@shared/ollama.ts";
import { loadSeries, type Series } from "@shared/series.ts";
import { splitIntoBeats } from "@stages/beats/split.ts";
import "@stages/beats/schema.ts";

/**
 * A narrated film of a series as H3 shots (ADR 0043), one a sentence. The brain plans the
 * whole film in one answer, so that a shot can open where the last one ended; the bible and
 * `h3-prompt.ts` turn each plan into a prompt.
 */
const WRITER = loadPack("agents", "shot-writer");
const TOKENS_A_SHOT = 400;
/** The narrator's pace: only a hint of how much can happen, the clip is cut to the real voice. */
const WORDS_A_SECOND = 2.5;

const Planned = z.object({
  line: z.number().int(), cast: z.array(z.string()), place: z.string(), opens: z.string(), action: z.string(),
  ends: z.string(), camera: z.string(), sounds: z.string(), once: z.string(),
});

const shotSchema = (series: Series): JsonSchema => {
  const words = { type: "string" } as const;
  const properties: Record<string, JsonSchema> = {
    line: { type: "integer" }, cast: { type: "array", items: { type: "string", enum: Object.keys(series.characters) } },
    place: { type: "string", enum: Object.keys(series.places) },
    opens: words, action: words, ends: words, camera: words, sounds: words, once: words,
  };
  return { type: "object", properties, required: Object.keys(properties) };
};

const bibleOf = (s: Series) => [
  "The characters:", ...Object.entries(s.characters).map(([name, c]) => `- ${name}: ${c.role}. A ${c.kind}.`),
  "", "The places:", ...Object.entries(s.places).map(([name, p]) => `- ${name}: ${p.what}; ${p.layout}.`),
].join("\n");

/** The pictures by content in the store: a finished run must not change with the bible, and a changed face is a new shot. */
async function stored(refs: readonly string[], artifactsDir: string): Promise<string[]> {
  const dir = join(artifactsDir, "refs");
  await mkdir(dir, { recursive: true });
  return await Promise.all(refs.map(async (from) => {
    const to = join(dir, `${hashBytes(readFileSync(from)).slice(0, 16)}${extname(from)}`);
    if (!existsSync(to)) await copyFile(from, to);
    return to;
  }));
}

let loaded: string | undefined;

export default defineProvider<"beats", { series: string; model: string; temperature: number }>({
  meta: {
    id: "ollama/h3-shots", stage: "beats", backend: "ollama",
    // The brain is 17.5 GB of weights, mapped: what the Mac can give it is its whole budget.
    ramGB: 11, heavy: true, costPerUnit: 0, quality: 0.8, version: "1.0.0",
  },
  params: z.strictObject({
    /** The bible the film is about: a folder of `series/`. */
    series: z.string().min(1).default("juno-and-pim"),
    model: z.string().default(WRITER.model.id),
    temperature: z.number().min(0).max(2).default(WRITER.model.temperature),
  }),
  identity: (params) => ({ pack: WRITER.hash, series: loadSeries(params.series).hash }),
  async isAvailable() {
    if (!(await isUp())) return { ok: false, reason: "ollama is not responding — start it with `ollama serve`" };
    return (await hasModel(WRITER.model.id)) ? { ok: true } : { ok: false, reason: `${WRITER.model.id} is not in ollama (docs/08-running.md, the brain)` };
  },
  async unload() {
    if (loaded !== undefined) await evict(loaded);
  },

  async *run(units, params, ctx) {
    loaded = params.model;
    for (const unit of units) {
      try {
        const series = loadSeries(params.series);
        const sentences = splitIntoBeats(unit.input.body, { beats: 0 });
        if (sentences.length === 0) throw new Error("no sentences in body");
        const lines = sentences.map((s, i) => `${i + 1}. (about ${Math.max(3, Math.ceil(s.text.split(/\s+/u).length / WORDS_A_SECOND))} seconds) ${s.text}`).join("\n");
        const { system, user } = compose(WRITER.template, { run: { bible: bibleOf(series) }, turn: { topic: ctx.request.topic, lines } });
        const ask = async (prompt: string, schema: JsonSchema, purpose: string) => JSON.parse(await chat(tuned({
          model: params.model, temperature: params.temperature, signal: ctx.signal, system, prompt, schema, purpose,
          numPredict: Math.max(NUM_PREDICT, sentences.length * TOKENS_A_SHOT),
          onCall: (call) => ctx.recordLlm({ unitId: unit.unitId, ...call }),
        }))) as unknown;

        ctx.report(unit.unitId, `planning ${sentences.length} shots of ${series.id}`);
        const reply = await ask(user, { type: "object", properties: { shots: { type: "array", items: shotSchema(series) } }, required: ["shots"] }, "shots") as { shots?: unknown };
        const read = (x: unknown): PlannedShot | undefined => Planned.safeParse(x).data;
        const wrong = (s: PlannedShot | undefined) => (s === undefined ? "it is missing" : shotProblem(series, s));
        // By its number, never by position: one shot left out must not move every other.
        const all = (Array.isArray(reply.shots) ? reply.shots : []) as Array<{ line?: unknown }>;
        const shots: PlannedShot[] = [];
        for (const [i] of sentences.entries()) {
          let shot = read(all.find((s) => s.line === i + 1));
          const why = wrong(shot);
          if (why !== undefined) {
            ctx.report(unit.unitId, `line ${i + 1}: asked again (${why})`);
            const sofar = shots.map((s, n) => `Shot ${n + 1} ended: ${s.ends}`).join("\n");
            shot = read(await ask(`${user}\n\n${sofar}\n\nYour shot for line ${i + 1} was rejected: ${why}. Give only that shot again.`, shotSchema(series), "shots:repair"));
          }
          const still = wrong(shot);
          if (shot === undefined || still !== undefined) throw new Error(`no usable shot for line ${i + 1}: ${still}`);
          shots.push(shot);
        }

        const beats = await Promise.all(sentences.map(async (s, i) => {
          const { prompt, refs } = h3Prompt(series, shots[i]!, shots[i - 1]);
          return { index: s.index, text: s.text, shot: { prompt, about: aboutShot(series, shots[i]!), refs: await stored(refs, ctx.artifactsDir) } };
        }));
        yield { unitId: unit.unitId, ok: true, paths: [], out: { beats } };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});
