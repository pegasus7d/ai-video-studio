import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { streamJsonl } from "@core/sidecar.ts";
import { driveFrames } from "@shared/character/drive.ts";
import { loadRig } from "@shared/character/rig.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { mouthTrack } from "@shared/mouth-track.ts";
import { canImport } from "@shared/track-sidecar.ts";
import { readMonoPcm } from "@shared/wav.ts";
import { LipsyncOut } from "@stages/lipsync/schema.ts";

/**
 * The talking presenter (ADR 0026): LivePortrait's networks on MLX
 * (`vanch007/mlx-liveportrait`, MIT, e789d64; weights `vanch007/LivePortrait-MLX`, MIT)
 * turn the presenter's front portrait into one silent clip per beat.
 *
 * Driven by the narration itself, with no driving video and no audio model: the same
 * loudness mouth track `envelope/rms` makes, turned into one lip, blink and head value
 * a frame (`shared/character/drive.ts`), which the sidecar adds to the portrait's own
 * keypoints with upstream LivePortrait's hand-set offsets. The portrait is generated
 * already framed, so no face detector — and so none of InsightFace's non-commercial
 * models — is ever loaded.
 *
 * Off by default: only `profiles/presenter.yaml` routes it, with `envelope/rms` behind it.
 */
const RATE = 16_000;
const python = (): string => process.env["AVS_PYTHON"] ?? resolve("sidecars/.venv/bin/python");
const SCRIPT = resolve("sidecars/talk_liveportrait.py");

export default defineProvider<"lipsync", {
  character: string; charactersDir: string; repo: string; revision: string;
  lipOpen: number; blink: number; swayDeg: number;
}>({
  meta: {
    id: "mlx/liveportrait", stage: "lipsync", backend: "mlx",
    // ponytail: the author's figure (1.8 GB peak, M3 Max) plus headroom. The sidecar reports
    // peakMemoryGB on every unit; the `presenter` batch eval replaces this with this M4's.
    ramGB: 2.5, heavy: true, costPerUnit: 0, quality: 0.7, version: "1.0.0",
  },
  params: z.strictObject({
    /** A `portrait` rig in `characters/`; its `sheet/front.png` is animated. */
    character: z.string().regex(/^[a-z0-9][a-z0-9-]*$/u).default("presenter"),
    charactersDir: z.string().default("characters"),
    repo: z.string().default("vanch007/LivePortrait-MLX"),
    /** Pinned: the revision whose LICENSE was read (MIT) — a moved `main` is a new licence read. */
    revision: z.string().default("5bf3b818aef30ba62b2a22e7da7a18f288e93573"),
    /** LivePortrait's lip-open value at mouth level 3 (its slider runs to 120). */
    lipOpen: z.number().min(0).max(120).default(100),
    /** Its eyelid value at a full blink. */
    blink: z.number().min(0).max(40).default(30),
    swayDeg: z.number().min(0).max(8).default(2),
  }),
  weights: (params) => [params.repo],
  isAvailable: () => canImport(["mlx_liveportrait", "cv2"]),

  async *run(units, params, ctx) {
    if (units.length === 0) return;
    const rig = loadRigOrUndefined(params.character, params.charactersDir);
    if (rig === undefined || !existsSync(rig.portraitPath)) {
      for (const u of units) {
        yield { unitId: u.unitId, ok: false, error: `no portrait for ${params.character}: run \`avs character sheet ${params.character}\` first` };
      }
      return;
    }
    const { path: ffmpeg } = await resolveFfmpeg();
    const mouths = new Map<string, Array<[number, number]>>();
    const jobs = [];
    for (const u of units) {
      const { audioPath, fps, words } = u.input;
      const pcm = await readMonoPcm(ffmpeg, audioPath, RATE);
      const mouth = mouthTrack({ pcm, sampleRate: RATE, fps, ...(words === undefined ? {} : { words }) });
      mouths.set(u.unitId, mouth);
      const durationMs = Math.round((pcm.length / RATE) * 1000);
      jobs.push({
        unitId: u.unitId, portraitPath: rig.portraitPath, fps, ffmpeg,
        outPath: ctx.artifactPath("lipsync", u.unitId, u.inputHash, "mp4"),
        stillPath: ctx.artifactPath("lipsync", u.unitId, u.inputHash, "png"),
        drive: driveFrames({ mouth, fps, durationMs, seed: u.seed, lipOpen: params.lipOpen, blink: params.blink, swayDeg: params.swayDeg }),
      });
    }

    const events = streamJsonl(python(), ["-I", SCRIPT], jobs, {
      env: { AVS_LP_REPO: params.repo, AVS_LP_REVISION: params.revision },
      signal: ctx.signal, onLog: (line) => ctx.report("lipsync", line),
    });
    for await (const e of events) {
      if (e.type === "fatal") throw new Error(`mlx/liveportrait failed to load: ${e.error}`);
      if (e.type !== "result") continue;
      if (!e.ok) { yield { unitId: e.unitId, ok: false, error: e.error }; continue; }
      try {
        const out = LipsyncOut.parse({
          characterId: params.character, mouth: mouths.get(e.unitId) ?? [[0, 0]],
          clipPath: e["clipPath"], stillPath: e["stillPath"], msPerFrame: e["msPerFrame"], peakMemoryGB: e["peakMemoryGB"],
        });
        yield { unitId: e.unitId, ok: true, paths: [out.clipPath!, out.stillPath!], out };
      } catch (err) {
        yield { unitId: e.unitId, ok: false, error: String(err) };
      }
    }
  },
});

function loadRigOrUndefined(id: string, root: string) {
  try {
    const rig = loadRig(id, root);
    return rig.kind === "portrait" ? rig : undefined;
  } catch {
    return undefined;
  }
}
