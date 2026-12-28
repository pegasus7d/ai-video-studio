import { copyFile, mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { hashJson } from "@core/hash.ts";
import { defineProvider, type WorkUnit } from "@core/provider.ts";
import type { RunContext } from "@core/run-context.ts";
import { runOrThrow } from "@core/sidecar.ts";
import type { StageIn, StageOut } from "@core/stage-kinds.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { loudnessOf } from "@shared/music-bed.ts";
import { cuesOf, loadLibrary } from "@shared/sounds.ts";
import { pickTake } from "@shared/take-pick.ts";
import "@stages/tts/schema.ts";

/**
 * Several takes of each line and the best one kept (ADR 0056), before a shot is painted from it. Each take is spoken by the
 * voice's own tool, laid over the scene's bed 15 dB under it, and heard by Whisper: a word can pass alone and be lost in the film.
 */
type Unit = WorkUnit<StageIn<"tts">>;
interface Spoken { readonly n: number; readonly out: StageOut<"tts"> }
const UNDER_DB = 15;

/** What the line is asked as: from the second take a full stop inside it is a comma, because a voice says a word twice after one. */
const wording = (text: string, take: number): string => (take === 1 ? text : text.replaceAll(/[.।](?=\s+\S)/gu, ","));

/** The scene's own bed: the first sound of the library that lies under it. */
function bedOf(ctx: RunContext): string | undefined {
  const cue = cuesOf(ctx.request.fixtureDir).find((c) => c.ask.loops && c.ask.from === "library");
  return cue?.ask.from === "library" ? loadLibrary()[cue.ask.name]?.path : undefined;
}

export default defineProvider<"tts", { tools: string[]; ear: string; takes: number; minMs: number; maxMs: number; bed: string }>({
  meta: {
    id: "takes/best", stage: "tts", backend: "mlx",
    // It speaks through the other voices one at a time, then listens: the largest of them, Maya 2, wants the most.
    ramGB: 11, heavy: true, costPerUnit: 0, quality: 0.95, version: "1.0.0",
  },
  params: z.strictObject({
    /** The voice tools, in order: each speaks the voices that are its own. */
    tools: z.array(z.string().min(1)).min(1).default(["mlx/libra", "mlx/zonos3", "mlx/voxcpm2", "mlx/maya2", "mlx/kokoro"]),
    /** Who listens. */
    ear: z.string().min(1).default("mlx/whisper-small"),
    takes: z.number().int().min(1).max(8).default(3),
    minMs: z.number().int().positive().default(2000), maxMs: z.number().int().positive().default(4000),
    /** A sound to hear every take over; empty: the scene's own bed. */
    bed: z.string().default(""),
  }),
  isAvailable: async () => ({ ok: true }),

  async *run(units, params, ctx) {
    if (units.length === 0) return;
    const tools = ctx.providersFor("tts").filter((p) => params.tools.includes(p.meta.id)).sort((a, b) => params.tools.indexOf(a.meta.id) - params.tools.indexOf(b.meta.id));
    const ear = ctx.providersFor("stt").find((p) => p.meta.id === params.ear);
    if (ear === undefined) throw new Error(`takes/best: there is no ${params.ear} to listen with`);
    const ready = await ear.isAvailable();
    if (!ready.ok) throw new Error(`takes/best: ${params.ear} cannot listen: ${ready.reason}`);

    const spoken = new Map<string, Spoken[]>(units.map((u) => [u.unitId, []]));
    const why = new Map<string, string>();
    let left: Array<{ of: Unit; n: number; unit: Unit }> = units.flatMap((of) => Array.from({ length: params.takes }, (_none, i) => {
      const input = { ...of.input, text: wording(of.input.text, i + 1), take: i + 1 };
      Reflect.deleteProperty(input, "keys");
      return { of, n: i + 1, unit: { unitId: `${of.unitId}-t${i + 1}`, input, inputHash: hashJson(input), seed: of.seed + i } };
    }));
    for (const tool of tools) {
      if (left.length === 0) break;
      const can = await tool.isAvailable();
      if (!can.ok) { ctx.report("-", `skipping ${tool.meta.id}: ${can.reason}`); continue; }
      const declined: typeof left = [];
      const byId = new Map(left.map((t) => [t.unit.unitId, t]));
      try {
        for await (const r of tool.run(left.map((t) => t.unit), tool.params.parse(ctx.paramsFor(tool.meta.id)), ctx)) {
          const t = byId.get(r.unitId);
          if (t === undefined) continue;
          if (r.ok) spoken.get(t.of.unitId)!.push({ n: t.n, out: r.out });
          else { why.set(t.of.unitId, r.error); if (r.declined === true) declined.push(t); }
        }
      } finally { await tool.unload?.(); }
      left = declined;
    }

    const { path: ffmpeg } = await resolveFfmpeg();
    const bed = params.bed === "" ? bedOf(ctx) : resolve(params.bed);
    const bedLufs = bed === undefined ? 0 : await loudnessOf(ffmpeg, bed);
    await mkdir(join(ctx.workDir, "takes"), { recursive: true });
    const over = async (id: string, path: string): Promise<string> => {
      if (bed === undefined) return path;
      const [out, voice] = [join(ctx.workDir, "takes", `${id}-over-bed.wav`), await loudnessOf(ffmpeg, path, { through: "apad=pad_dur=1" })];
      await runOrThrow(ffmpeg, ["-y", "-v", "error", "-nostdin", "-i", path, "-stream_loop", "-1", "-i", bed, "-filter_complex",
        `[1:a]volume=${(Math.max(voice, -40) - UNDER_DB - bedLufs).toFixed(1)}dB[b];[0:a][b]amix=inputs=2:duration=first:normalize=0[a]`, "-map", "[a]", "-ac", "1", out], { signal: ctx.signal });
      return out;
    };
    const asked = [];
    for (const u of units) for (const t of spoken.get(u.unitId)!) {
      const input = { audioPath: await over(`${u.unitId}-t${t.n}`, t.out.audioPath), text: u.input.text, durationMs: t.out.durationMs };
      asked.push({ unitId: `${u.unitId}-t${t.n}`, input, inputHash: hashJson(input), seed: 0 });
    }
    const heard = new Map<string, string>();
    if (asked.length > 0) try {
      for await (const r of ear.run(asked, ear.params.parse(ctx.paramsFor(params.ear)), ctx)) if (r.ok) heard.set(r.unitId, r.out.words.map((w) => w.word).join(" "));
    } finally { await ear.unload?.(); }

    for (const u of units) {
      const takes = spoken.get(u.unitId)!.sort((a, b) => a.n - b.n);
      if (takes.length === 0) { yield { unitId: u.unitId, ok: false, error: why.get(u.unitId) ?? "no voice could say it" }; continue; }
      const picked = pickTake(takes.map((t) => ({ n: t.n, durationMs: t.out.durationMs, heard: heard.get(`${u.unitId}-t${t.n}`) ?? "" })), { text: u.input.text, keys: u.input.keys ?? [], minMs: params.minMs, maxMs: params.maxMs });
      if ("why" in picked) { yield { unitId: u.unitId, ok: false, error: `"${u.input.text}": ${picked.why}` }; continue; }
      const { out } = takes.find((t) => t.n === picked.take.n)!;
      const seconds = (out.durationMs / 1000).toFixed(1);
      ctx.report(u.unitId, `take ${picked.take.n} of ${takes.length} is kept, ${seconds} s${out.durationMs < params.minMs ? `, under ${params.minMs / 1000} s: H3 may say so short a line twice` : ""}`);
      const audioPath = ctx.artifactPath("tts", u.unitId, u.inputHash, "wav");
      await mkdir(dirname(audioPath), { recursive: true });
      await copyFile(out.audioPath, audioPath);
      yield { unitId: u.unitId, ok: true, paths: [audioPath], out: { ...out, audioPath } };
    }
  },
});
