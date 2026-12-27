import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { hashBytes, hashJson } from "@core/hash.ts";
import { defineProvider } from "@core/provider.ts";
import type { RunContext } from "@core/run-context.ts";
import { runCommand, runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { H3_FPS, h3Frames } from "@shared/h3-prompt.ts";
import { judgeFor } from "@shared/judge-for.ts";
import { cutToSpeech, speechSpan } from "@shared/speech.ts";
import { lastWords } from "@shared/time-l.ts";
import { readMonoPcm } from "@shared/wav.ts";
import "@stages/video/schema.ts";

/**
 * MiniMax H3 (ADR 0043): a shot of a series from its prompt and reference pictures, with its own
 * sound, on whatever GPU `scripts/h3.sh` finds. Small previews first, the picture judge picks, and
 * the pick's seed is painted again at the final size. A shot with a line is then cut to where it is heard (ADR 0044).
 */
const SIZE = /^[1-9]\d*x[1-9]\d*$/u;
const script = () => process.env["AVS_H3"] ?? resolve("scripts/h3.sh");
const cacheDir = () => resolve(process.env["AVS_H3_CACHE"] ?? ".cache/h3");
/** scripts/gpu.sh: no backend has a GPU. */
const NO_GPU = 75;
class NoGpu extends Error {}
const SAYS_NOTHING = "nobody is heard speaking in it";

interface Shot { readonly prompt: string; readonly refs: readonly string[]; readonly frames: number; readonly model: string; readonly voice?: string }

/** One painting, by content: a film that fails at its last shot must not pay for the others again. */
async function paint(shot: Shot, size: string, seed: number, ctx: RunContext): Promise<string> {
  const refs = await Promise.all(shot.refs.map(async (r) => hashBytes(await Bun.file(r).bytes())));
  const voice = shot.voice === undefined ? {} : { voice: hashBytes(await Bun.file(shot.voice).bytes()) };
  const out = join(cacheDir(), `${hashJson({ ...shot, ...voice, refs, size, seed }).slice(0, 24)}.mp4`);
  if (existsSync(out)) return out;
  await mkdir(cacheDir(), { recursive: true });
  const dir = await mkdtemp(join(cacheDir(), "shot-"));
  try {
    const { path: ffmpeg } = await resolveFfmpeg();
    for (const [i, ref] of shot.refs.entries()) await runOrThrow(ffmpeg, ["-v", "error", "-y", "-i", ref, "-frames:v", "1", join(dir, `ref-${i + 1}.png`)], { signal: ctx.signal });
    for (const [name, text] of Object.entries({ "prompt.txt": shot.prompt, size: `${size.replace("x", " ")} ${shot.frames}`, seed: String(seed), model: shot.model })) await writeFile(join(dir, name), text);
    if (shot.voice !== undefined) await copyFile(shot.voice, join(dir, "voice.wav"));
    const made = join(dir, "out.mp4");
    const r = await runCommand(script(), [dir, made], { signal: ctx.signal });
    if (r.code === NO_GPU) throw new NoGpu(`no GPU for MiniMax H3: ${lastWords(r.stderr)}`);
    if (r.code !== 0) throw new Error(`MiniMax H3 failed: ${lastWords(r.stderr)}`);
    const count = await framesOf(made, ffmpeg);
    if (count !== shot.frames) throw new Error(`MiniMax H3 gave ${count} frames of ${shot.frames}`);
    for (const ext of ["log", "json", "vram"]) if (existsSync(join(dir, `out.${ext}`))) await rename(join(dir, `out.${ext}`), out.replace(/mp4$/u, ext));
    await rename(made, out); // last: a painting is there whole, or not at all
    return out;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function framesOf(file: string, ffmpeg: string): Promise<number> {
  const r = await runOrThrow(ffmpeg.replace(/ffmpeg$/u, "ffprobe"), ["-v", "error", "-select_streams", "v:0", "-count_packets", "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", file]);
  return Number.parseInt(r.stdout, 10);
}

export default defineProvider<"video", { model: "turbo" | "flash"; quality: "preview" | "final"; preview: string; final: string; takes: number; judgeProvider: string }>({
  meta: {
    id: "sdcpp/minimax-h3", stage: "video", backend: "sdcpp",
    // It runs on another machine. On this one, the last resort, it wants all there is: nothing else may be loaded.
    ramGB: 11, heavy: true, costPerUnit: 0, quality: 0.95, version: "1.2.0",
  },
  params: z.strictObject({
    /** turbo: the full model with its 8-step LoRA. flash: HyperFlow, smaller and weaker. */
    model: z.enum(["turbo", "flash"]).default("turbo"),
    /** preview stops at the picked take: a film to look at, before its finals are paid for. */
    quality: z.enum(["preview", "final"]).default("final"),
    /** Upright; a wide film swaps them. */
    preview: z.string().regex(SIZE).default("352x608"),
    final: z.string().regex(SIZE).default("480x832"),
    /** Previews a shot; 1 paints none before a final. */
    takes: z.number().int().min(1).max(4).default(2),
    /** Who picks. Empty, or not there: the first take. */
    judgeProvider: z.string().default("ollama/qwen3-vl"),
  }),
  paid: () => true,
  async isAvailable() {
    return existsSync(script()) ? { ok: true } : { ok: false, reason: `${script()} is not there` };
  },

  async *run(units, params, ctx) {
    if (units.length === 0) return;
    const judge = params.takes > 1 ? await judgeFor(params.judgeProvider, ctx) : undefined;
    let noGpu: string | undefined;
    try {
      for (const u of units) {
        const { refs, prompt, about, width, height, voicePath } = u.input;
        if (refs === undefined) { yield { unitId: u.unitId, ok: false, declined: true, error: "not a shot of a series: it has no reference pictures" }; continue; }
        if (noGpu !== undefined) { yield { unitId: u.unitId, ok: false, error: noGpu }; continue; }
        try {
          const shot: Shot = { prompt, refs, frames: h3Frames(u.input.durationMs), model: params.model, ...(voicePath === undefined ? {} : { voice: voicePath }) };
          const { path: ffmpeg } = await resolveFfmpeg();
          const sized = (s: string) => (width > height ? s.split("x").reverse().join("x") : s);
          const painted = async (size: string, take: number, what: string) => {
            ctx.report(u.unitId, `${what}: ${shot.frames} frames at ${size}`);
            return await paint(shot, size, u.seed + take, ctx);
          };
          let picked = 0;
          if (judge !== undefined) {
            let fewest = Number.POSITIVE_INFINITY;
            for (let take = 0; take < params.takes; take++) {
              const path = await painted(sized(params.preview), take, `preview ${take + 1} of ${params.takes}`);
              const looks = [];
              for (const at of ["first", "last"] as const) looks.push(await judge.judge(`${u.unitId}-take${take + 1}`, { path, prompt: about ?? prompt, at }));
              const problems = looks.flatMap((l) => l.problems);
              // More than any fault of the picture: without its line a take cannot be used.
              const mute = voicePath !== undefined && speechSpan(await readMonoPcm(ffmpeg, path, 16_000), 16_000) === undefined;
              const faults = problems.length + (mute ? 100 : 0);
              if (faults > 0) ctx.report(u.unitId, `take ${take + 1}: ${[...problems, ...(mute ? [SAYS_NOTHING] : [])].join("; ")}`);
              if (faults < fewest) [picked, fewest] = [take, faults];
            }
            ctx.report(u.unitId, `take ${picked + 1} is picked`);
          }
          const preview = params.quality === "preview";
          const from = await painted(sized(preview ? params.preview : params.final), picked, preview ? "the picked preview" : "final");
          const clipPath = ctx.artifactPath("video", u.unitId, u.inputHash, "mp4");
          await mkdir(dirname(clipPath), { recursive: true });
          const cut = voicePath === undefined ? undefined : await cutToSpeech(ffmpeg, from, clipPath, shot.frames, { signal: ctx.signal, voicePath });
          if (voicePath === undefined) await copyFile(from, clipPath);
          else if (cut === undefined) throw new Error(`${SAYS_NOTHING}: paint it again with another --seed`);
          if (cut?.voice === "h3") ctx.report(u.unitId, `H3 said the line ${cut.offByMs} ms longer or shorter than the recording, so its own voice is heard: look at this shot`);
          const { frames } = cut ?? shot;
          yield { unitId: u.unitId, ok: true, paths: [clipPath], out: { clipPath, durationMs: Math.floor((frames * 1000) / H3_FPS), frames, ...(cut === undefined ? {} : { speech: cut.speech }) } };
        } catch (err) {
          if (err instanceof NoGpu) noGpu = err.message;
          yield { unitId: u.unitId, ok: false, error: String(err) };
        }
      }
    } finally {
      await judge?.release();
    }
  },
});
