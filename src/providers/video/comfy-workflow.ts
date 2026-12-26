import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { hashBytes } from "@core/hash.ts";
import { defineProvider } from "@core/provider.ts";
import { SLOW_AFTER_MS } from "@shared/animate.ts";
import { clipVerdict, makeLoop } from "@shared/cinemagraph.ts";
import { comfyReady, openComfy } from "@shared/comfy.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { VideoOut } from "@stages/video/schema.ts";

/**
 * Image-to-video by whatever ComfyUI workflow the profile names (ADR 0041): an API-format JSON with
 * {{image}}, {{prompt}}, {{width}}, {{height}}, {{frames}}, {{fps}} and {{seed}} where the shot goes.
 * A new model is then a file in `workflows/comfy/`, not a provider. The clip is made the same
 * seamless loop, and passes the same check, as sd.cpp's (ADR 0030).
 */
const Params = z.strictObject({
  workflow: z.string().min(1).default("workflows/comfy/wan2.2-ti2v.json"),
  /** What the workflow is asked for; a model has its own rule (Wan 4n+1, H3 17k+5). */
  frames: z.number().int().min(9).default(49),
  fps: z.number().positive().default(24),
  /** The model's size (Wan2.2 breaks up at 512x288: docs/experiments.md, `comfy`), long side first, turned to the canvas's orientation; a square canvas gets the short side twice. */
  size: z.tuple([z.number().int().positive(), z.number().int().positive()]).default([832, 480]),
});
const hashOf = (file: string) => (existsSync(file) ? hashBytes(readFileSync(file)) : "none");

export default defineProvider<"video", z.infer<typeof Params>>({
  meta: {
    id: "comfy/workflow", stage: "video", backend: "comfy",
    // Measured: a 19.4 GB peak footprint for Wan2.1 VACE 1.3B at 480x832, 17 frames (docs/experiments.md, `comfy`).
    // ponytail: leased the same when the server is elsewhere.
    ramGB: 20, heavy: true, costPerUnit: 0, quality: 0.6, version: "1.0.0",
  },
  params: Params,
  identity: (params) => ({ workflow: hashOf(resolve(params.workflow)) }),
  isAvailable: comfyReady,

  async *run(units, params, ctx) {
    // Its 3D subject was not drawn (ADR 0033), and a painted shot is H3's (ADR 0043): neither is a still to animate.
    const mine = units.filter((u) => u.input.subject === undefined && u.input.refs === undefined);
    for (const u of units) if (!mine.includes(u)) yield { unitId: u.unitId, ok: false, declined: true, error: "a 3D or painted shot, not a still to animate" };
    if (mine.length === 0) return;
    const graph: unknown = JSON.parse(readFileSync(resolve(params.workflow), "utf8"));
    const { path: ffmpeg } = await resolveFfmpeg();
    const [long, short] = params.size;
    const { frames, fps } = params;
    const comfy = await openComfy({ signal: ctx.signal, report: (m) => ctx.report("video", m) }); // one server for the batch
    try {
      for (const u of mine) {
        const { imagePath, prompt, durationMs, width: w, height: h } = u.input;
        const out = ctx.artifactPath("video", u.unitId, u.inputHash, "mp4");
        const t0 = performance.now();
        try {
          const [raw] = await comfy.run({ graph, files: { image: imagePath }, outDir: `${out}.comfy`, signal: ctx.signal,
            values: { prompt, width: w > h ? long : short, height: h > w ? long : short, frames, fps, seed: u.seed } });
          const took = performance.now() - t0;
          const loop = await makeLoop(ffmpeg, { raw: raw!, still: imagePath, out, frames, fps, slow: durationMs > SLOW_AFTER_MS, signal: ctx.signal });
          ctx.report("video", `${u.unitId}: ${frames} frames in ${Math.round(took / 1000)}s`);
          const why = clipVerdict(loop);
          yield why !== undefined ? { unitId: u.unitId, ok: false, declined: true, error: `${why} — still + camera move` }
            : { unitId: u.unitId, ok: true, paths: [out], out: VideoOut.parse({ clipPath: out, durationMs: loop.durationMs, msPerFrame: Math.max(0.1, Math.round((took / frames) * 10) / 10) }) };
        } catch (err) {
          yield { unitId: u.unitId, ok: false, error: String(err) };
        }
      }
    } finally {
      await comfy.close();
    }
  },
});
