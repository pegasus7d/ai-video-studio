import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { loadPack } from "@core/agent-pack.ts";
import { compose } from "@core/prompt.ts";
import { defineProvider } from "@core/provider.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { look } from "@shared/ollama-look.ts";
import { evict, hasModel, isUp, type JsonSchema } from "@shared/ollama.ts";
import { DUPLICATE, likeness, PictureAnswer, problemsOf, sayProblems } from "@shared/picture-check.ts";
import type { JudgeIn } from "@stages/judge/schema.ts";

/**
 * A look at a finished picture (ADR 0036): Qwen3-VL 8B through Ollama, answering the
 * closed questions of `agents/picture-judge/AGENT.md`. Read-only. What counts as a
 * problem is `problemsOf`, and a repeat of the shot before is measured, not asked.
 */
const JUDGE = loadPack("agents", "picture-judge");
const [bool, words] = [{ type: "boolean" }, { type: "string" }] as const;
const object = (properties: Record<string, typeof bool | typeof words>): JsonSchema => ({ type: "object", properties, required: Object.keys(properties) });
const ABOUT = object({ seen: words, asked: words, subject: bool, people: bool, text: bool });
const COMPARE = object({ first: words, second: words, sameSubject: bool });

let loaded: string | undefined;

export default defineProvider<"judge", { model: string; side: number }>({
  meta: {
    id: "ollama/qwen3-vl", stage: "judge", backend: "ollama",
    // /api/ps: 6.4 GB with the 8k context `look` asks for, plus headroom.
    ramGB: 7.5, heavy: true, costPerUnit: 0, quality: 0.8, version: "1.1.0", // 1.1.0: the place behind a 3D subject is not asked for the subject (ADR 0037)
  },
  params: z.strictObject({
    model: z.string().default(JUDGE.model.id),
    /** The long side a picture is shown at: its tokens, and so its seconds, go with the area. */
    side: z.number().int().min(256).max(2048).default(1024),
  }),
  /** The pack's hash: editing agents/picture-judge/ must invalidate its verdicts. */
  identity: () => ({ pack: JUDGE.hash }),
  async isAvailable() {
    if (!(await isUp())) return { ok: false, reason: "ollama is not responding — start it with `ollama serve`" };
    return (await hasModel(JUDGE.model.id)) ? { ok: true } : { ok: false, reason: `${JUDGE.model.id} is not pulled — run \`ollama pull ${JUDGE.model.id}\`` };
  },
  async unload() {
    if (loaded !== undefined) await evict(loaded);
  },

  async *run(units, params, ctx) {
    if (units.length === 0) return;
    loaded = params.model;
    const { path: ffmpeg } = await resolveFfmpeg();
    for (const u of units) {
      try {
        const q = u.input;
        const name = `${u.unitId}-${u.inputHash.slice(0, 12)}`;
        const show = async (path: string, at: z.infer<typeof JudgeIn>["at"], n: number) => {
          const jpg = join(ctx.workDir, `${name}-look${n}.jpg`);
          await runOrThrow(ffmpeg, ["-y", "-loglevel", "error", ...(at === "last" ? ["-sseof", "-0.5"] : []), "-i", path,
            "-vf", `scale='min(iw,${params.side})':'min(ih,${params.side})':force_original_aspect_ratio=decrease`,
            // -update: every frame of the last half second is written over the one before.
            ...(at === "last" ? ["-update", "1"] : ["-frames:v", "1"]), "-q:v", "3", jpg], { signal: ctx.signal });
          const bytes = await readFile(jpg);
          await rm(jpg, { force: true });
          return bytes.toString("base64");
        };
        const ask = async (system: string, prompt: string, images: string[], schema: JsonSchema) => JSON.parse(await look({
          model: params.model, signal: ctx.signal, purpose: "judge", system, prompt, images, schema,
          onCall: (call) => ctx.recordLlm({ unitId: u.unitId, ...call }),
        })) as object;
        const picture = await show(q.path, q.at, 0);
        const { system, user } = compose(JUDGE.template, { run: {}, turn: { topic: q.topic, shot: q.prompt } });
        const about = await ask(system, user.trim(), [picture], ABOUT);
        // Its own look: with both attached to the first, the model described the reference
        // instead of the picture (an elephant in a close-up of a rope).
        const compared = q.reference === undefined ? {}
          : await ask(JUDGE.snippets["compare"] ?? "", `The film is about: ${q.topic}`, [picture, await show(q.reference, "still", 1)], COMPARE);
        const answer = PictureAnswer.parse({
          ...about, ...compared,
          ...(q.previous === undefined ? {} : { duplicate: await likeness(ffmpeg, q.previous, q.path, ctx.workDir, name) >= DUPLICATE }),
        });
        const out = { ...answer, problems: problemsOf(answer, q) };
        ctx.report(u.unitId, out.problems.length === 0 ? `shows ${out.seen}: ok` : sayProblems(out));
        yield { unitId: u.unitId, ok: true, paths: [], out };
      } catch (err) {
        yield { unitId: u.unitId, ok: false, error: String(err) };
      }
    }
  },
});
