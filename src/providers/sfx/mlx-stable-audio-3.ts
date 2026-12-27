import { existsSync } from "node:fs";
import { copyFile, mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { defineProvider, type WorkUnit } from "@core/provider.ts";
import { runOrThrow, streamJsonl } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { listen, soundProblem } from "@shared/sound-check.ts";
import type { SoundAsk } from "@shared/sounds.ts";
import "@stages/sfx/schema.ts";

/**
 * Stable Audio 3 medium, for a sound the library does not have (ADR 0055). Every take is measured and a bad one is made
 * again with another seed; the one that passes is kept outside the run, so no film ever makes that sound twice.
 *
 * The weights are under the Stability AI Community License: whoever sells what they make has to register with Stability
 * first, and it ends at $1M of yearly revenue (sidecars/NOTICE.md).
 */
const SCRIPT = resolve("sidecars/mlx_sa3.py");
/** What `scripts/install-sa3.sh` downloads. */
const MODEL = "stabilityai/stable-audio-3-optimized@30cb2644da54bfa63275d1bc7f1fa67fc718680f";
const WEIGHTS = ["dit_medium_f16.npz", "same_l_decoder_f32.npz", "t5gemma_f16.npz"];
const python = (): string => process.env["AVS_SA3_PYTHON"] ?? resolve("sidecars/.venv-sa3/bin/python");
const code = (): string => process.env["AVS_SA3_CODE"] ?? resolve("vendor/stable-audio-3/optimized/mlx");
const model = (): string => resolve(process.env["AVS_SA3_MODEL"] ?? "models/stable-audio-3");
const INSTALL = "run `bun run sidecar:install:sa3`";
/** After the last thing heard. */
const TAIL_MS = 150;

type Made = Extract<SoundAsk, { from: "made" }>;

export default defineProvider<"sfx", { tries: number; keep: string }>({
  // Peak 3.4 GB in MLX, one part loaded at a time.
  meta: { id: "mlx/stable-audio-3", stage: "sfx", backend: "mlx", ramGB: 5, heavy: true, costPerUnit: 0, quality: 0.7, version: "1.0.0" },
  params: z.strictObject({
    /** Takes of one sound before it is given up. */
    tries: z.number().int().min(1).max(10).default(3),
    /** Where made sounds are kept for every film. */
    keep: z.string().min(1).default("sounds/made"),
  }),

  async isAvailable() {
    if (!existsSync(python()) || !existsSync(join(code(), "scripts/sa3_mlx.py"))) return { ok: false, reason: `Stable Audio 3 is not installed: ${INSTALL}` };
    const missing = WEIGHTS.find((f) => !existsSync(join(model(), "MLX", f)));
    return missing === undefined ? { ok: true } : { ok: false, reason: `Stable Audio 3 has no ${missing}: ${INSTALL}` };
  },

  async *run(units, params, ctx) {
    const { path: ffmpeg } = await resolveFfmpeg();
    const takes = join(ctx.workDir, "sa3");
    await Promise.all([mkdir(takes, { recursive: true }), mkdir(params.keep, { recursive: true })]);
    const keptAt = (u: WorkUnit<SoundAsk>): string => join(params.keep, `${u.unitId}.flac`);
    const deliver = async (u: WorkUnit<SoundAsk>) => {
      const audioPath = ctx.artifactPath("sfx", u.unitId, u.inputHash, "flac");
      await mkdir(dirname(audioPath), { recursive: true });
      await copyFile(keptAt(u), audioPath);
      const { durationMs, lufs } = await listen(ffmpeg, audioPath, ctx.signal);
      return { unitId: u.unitId, ok: true as const, paths: [audioPath], out: { audioPath, durationMs, lufs } };
    };

    let left: Array<WorkUnit<SoundAsk> & { input: Made }> = [];
    for (const u of units) {
      if (existsSync(keptAt(u))) { ctx.report(u.unitId, "made before: used again"); yield await deliver(u); }
      else if (u.input.from === "made") left.push({ ...u, input: u.input });
      else yield { unitId: u.unitId, ok: false, error: `${u.input.name} is a sound of the library, and could not be read from it` };
    }

    const wrong = new Map<string, string>();
    for (let go = 0; go < params.tries && left.length > 0; go++) {
      const jobs = left.map((u) => ({
        // The seed is the sound's own, not the run's: the take that is kept is the same whatever film asked first.
        unitId: u.unitId, prompt: `${u.input.prompt}, no music`, seconds: u.input.seconds, seed: u.input.take * 100 + go, outPath: join(takes, `${u.unitId}-${go}.wav`),
      }));
      const again: typeof left = [];
      const unheard = new Set(left);
      try {
        for await (const e of streamJsonl(python(), ["-I", SCRIPT], jobs, {
          env: { AVS_SA3_CODE: code(), AVS_SA3_MODEL: model() }, signal: ctx.signal, onLog: (l) => ctx.report("sfx", l),
        })) {
          if (e.type === "fatal") throw new Error(`mlx/stable-audio-3 failed to load: ${e.error}`);
          const u = e.type === "result" ? left.find((x) => x.unitId === e.unitId) : undefined;
          if (e.type !== "result" || u === undefined) continue;
          unheard.delete(u);
          const take = join(takes, `${u.unitId}-${go}.wav`);
          const heard = e.ok ? await listen(ffmpeg, take, ctx.signal) : undefined;
          const problem = heard === undefined ? (e.ok ? "" : e.error) : soundProblem(heard, u.input);
          if (heard === undefined || problem !== undefined) {
            wrong.set(u.unitId, problem ?? ""); again.push(u);
            ctx.report(u.unitId, `take ${go + 1} is no good: ${problem}`);
            continue;
          }
          const seconds = Math.min(heard.durationMs, heard.heardMs + TAIL_MS) / 1000;
          const whole = `${keptAt(u)}.part.flac`; // renamed when whole: a killed run must not leave half a sound to be used for good
          await runOrThrow(ffmpeg, ["-y", "-hide_banner", "-nostdin", "-i", take, "-af", `atrim=0:${seconds},afade=t=out:st=${seconds - 0.05}:d=0.05`, "-c:a", "flac", whole], { signal: ctx.signal });
          await writeFile(join(params.keep, `${u.unitId}.json`), `${JSON.stringify({ ...u.input, seed: u.input.take * 100 + go, model: MODEL, licence: "Stability AI Community License", heard }, null, 2)}\n`);
          await rename(whole, keptAt(u));
          yield await deliver(u);
        }
      } catch (err) {
        if (ctx.signal.aborted) throw err;
        for (const u of [...again, ...unheard]) yield { unitId: u.unitId, ok: false, error: String(err) };
        return;
      }
      left = [...again, ...unheard];
    }
    for (const u of left) yield { unitId: u.unitId, ok: false, error: `"${u.input.prompt}" did not come out right in ${params.tries} takes, the last because ${wrong.get(u.unitId) || "nothing came back"}` };
  },
});
