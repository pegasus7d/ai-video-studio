import { access, mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import os, { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { Governor } from "@core/governor.ts";
import { defineProvider } from "@core/provider.ts";
import { runOrThrow, streamJsonl } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { Mood, MOODS } from "@shared/mood.ts";
import { EVEN, fitArgs, loudnessOf } from "@shared/music-bed.ts";
import "@stages/music/schema.ts";

/**
 * ACE-Step 1.5 turbo, instrumental only (ADR 0035). MIT, code and weights: sidecars/NOTICE.md.
 *
 * What is asked for comes from a table keyed by the film's mood, never from free text. The
 * take is cut to the film, faded and brought to the bed loudness here, so the sidecar only
 * generates. It has its own venv: its transformers pin is not the main sidecar's.
 *
 * No `weights()`: `doctor --fetch` pulls whole repos, and this one carries a 1.7B language
 * model we do not use. `isAvailable` names the download instead.
 */
const SCRIPT = resolve("sidecars/mlx_ace.py");
const REPO = "ACE-Music/Ace-Step1.5";
const python = (): string => process.env["AVS_ACE_PYTHON"] ?? resolve("sidecars/.venv-ace/bin/python");
const WEIGHTS = ["acestep-v15-turbo/model.safetensors", "vae/diffusion_pytorch_model.safetensors", "Qwen3-Embedding-0.6B/model.safetensors"];
/** The model's own floor (its `DURATION_MIN`). */
const MIN_TAKE_S = 10;
/** Asked for beyond the film's end: the model may stop early, and the fade must land on music. */
const SPARE_S = 6;
/** Peak footprint, measured over seven takes; the same for a 36 s and a 150 s film. */
const RAM_GB = 13;
/** Quieter than this is a failed take, not quiet music. */
const SILENT_LUFS = -50;

/** The downloaded snapshot, or undefined when nothing was. */
function modelDir(): string | undefined {
  if (process.env["AVS_ACE_MODEL"] !== undefined) return process.env["AVS_ACE_MODEL"];
  const repo = join(process.env["HF_HOME"] ?? join(homedir(), ".cache/huggingface"), "hub", `models--${REPO.replace("/", "--")}`);
  try {
    return join(repo, "snapshots", readFileSync(join(repo, "refs/main"), "utf8").trim());
  } catch {
    return undefined;
  }
}

export default defineProvider<"music", { mood?: Mood | undefined; steps: number; fadeMs: number; maxTakeSeconds: number }>({
  meta: {
    id: "mlx/ace-step-1.5", stage: "music", backend: "mlx",
    ramGB: RAM_GB, heavy: true, costPerUnit: 0, quality: 0.8, version: "1.0.0",
  },
  params: z.strictObject({
    /** The film's, from the brief; set here it wins and nothing is asked. */
    mood: Mood.optional(),
    /** Turbo is distilled for 8. */
    steps: z.number().int().min(1).max(20).default(8),
    fadeMs: z.number().int().min(0).default(1500),
    /** A longer film repeats the take, crossfaded: memory and time grow with its length. */
    maxTakeSeconds: z.number().int().min(MIN_TAKE_S).max(600).default(120),
  }),

  async isAvailable() {
    // The Governor throws on a model that does not fit, and that ends the run: music is not worth a film.
    const { budgetGB } = new Governor({ totalGB: Math.round(os.totalmem() / 1024 ** 3) });
    if (RAM_GB > budgetGB) return { ok: false, reason: `ACE-Step needs ${RAM_GB} GB and this machine has ${budgetGB} GB for models` };
    try {
      await access(python());
      await access(SCRIPT);
    } catch {
      return { ok: false, reason: "ACE-Step venv missing — run `bun run sidecar:install:ace`" };
    }
    const dir = modelDir();
    try {
      for (const f of WEIGHTS) await access(join(dir ?? "", f));
      return { ok: true };
    } catch {
      return { ok: false, reason: `ACE-Step weights missing — run \`sidecars/.venv/bin/hf download ${REPO} --exclude "acestep-5Hz-lm-1.7B/*"\`` };
    }
  },

  async *run(units, params, ctx) {
    if (units.length === 0) return;
    const ffmpeg = (await resolveFfmpeg()).path;
    const takeDir = join(ctx.workDir, "ace");
    await mkdir(takeDir, { recursive: true });
    const jobs = units.map((u) => ({
      ...MOODS[params.mood ?? Mood.catch("calm").parse(u.input.mood)],
      unitId: u.unitId, outPath: join(takeDir, `${u.unitId}-${u.inputHash.slice(0, 12)}.wav`), seed: u.seed, steps: params.steps,
      seconds: Math.min(params.maxTakeSeconds, Math.max(MIN_TAKE_S, Math.ceil(u.input.durationMs / 1000) + SPARE_S)),
    }));

    // A crash fails the units it left, so the chain moves on to ffmpeg/bed. Thrown, it ends the film.
    const left = new Set(units.map((u) => u.unitId));
    try {
      for await (const e of streamJsonl(python(), ["-I", SCRIPT], jobs, {
        env: { AVS_ACE_MODEL: modelDir() ?? "", AVS_ACE_WORK: takeDir }, signal: ctx.signal, onLog: (l) => ctx.report("music", l),
      })) {
        if (e.type === "fatal") throw new Error(`mlx/ace-step-1.5 failed to load: ${e.error}`);
        if (e.type !== "result") continue;
        left.delete(e.unitId);
        const i = jobs.findIndex((j) => j.unitId === e.unitId);
        const [unit, job] = [units[i], jobs[i]];
        if (unit === undefined || job === undefined) continue;
        if (!e.ok) { yield { unitId: e.unitId, ok: false, error: e.error }; continue; }
        try {
          const { durationMs, gainDb } = unit.input;
          const takeLufs = await loudnessOf(ffmpeg, job.outPath, { through: EVEN, signal: ctx.signal });
          if (takeLufs < SILENT_LUFS) throw new Error(`the take is silent (${takeLufs} LUFS)`);
          const audioPath = ctx.artifactPath("music", unit.unitId, unit.inputHash, "wav");
          await mkdir(dirname(audioPath), { recursive: true });
          await runOrThrow(ffmpeg, fitArgs({
            takePath: job.outPath, takeMs: Number(e["audioDurationMs"]), takeLufs, durationMs, fadeMs: params.fadeMs, outPath: audioPath,
          }), { signal: ctx.signal });
          yield { unitId: unit.unitId, ok: true, paths: [audioPath], out: { audioPath, durationMs, gainDb } };
        } catch (err) {
          yield { unitId: unit.unitId, ok: false, error: String(err) };
        }
      }
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      for (const unitId of left) yield { unitId, ok: false, error: String(err) };
    }
  },
});
