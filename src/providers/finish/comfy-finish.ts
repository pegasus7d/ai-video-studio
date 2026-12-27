import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { hashBytes } from "@core/hash.ts";
import { defineProvider } from "@core/provider.ts";
import { comfyReady, openComfy } from "@shared/comfy.ts";
import { forShot, SlotValues, withPictures, workflowProblem } from "@shared/comfy-import.ts";
import { probeFile } from "@shared/video-probe.ts";
import { FinishOut } from "@stages/finish/schema.ts";

/**
 * The finish of a chosen take in ComfyUI (ADR 0042, 0046, 0047): it is made larger, by SeedVR2, by RelayVSR or, on a big GPU,
 * by MiniMax H3 drawing it again, then the film look goes over it. The upscale needs a GPU server (AVS_COMFY_URL); the look runs on a CPU.
 */
const Params = z.strictObject({
  /** What makes it larger, or false for the look alone: `seedvr2-x2.json`, `relayvsr-x2.json`, or `h3r-upscale.json` for a big GPU. Each file sets its own size. */
  // ponytail: RelayVSR is the default (owner 27 Dec: ~12x faster on a T4); SeedVR2 stays, pick it per take for a hero close-up.
  upscale: z.union([z.literal(false), z.string().min(1)]).default("workflows/comfy/relayvsr-x2.json"),
  /** SeedVR2 only: bring the larger clip's colours back to the take's. `lab` is the closest; its author ships `none`. */
  colorMatch: z.enum(["none", "lab", "wavelet", "adain"]).default("none"),
  look: z.union([z.literal(false), z.string().min(1)]).default("workflows/comfy/h3r-post.json"),
  /** A dropped-in workflow's own settings, by slot name (ADR 0045). */
  slots: SlotValues.optional(),
}).superRefine((p, ctx) => {
  // Typed by what goes in and out: each of this step's workflows takes a clip and gives a clip back.
  for (const key of ["upscale", "look"] as const) {
    const why = p[key] === false ? undefined : workflowProblem(p[key], { takes: "clip", makes: "clip" });
    if (why !== undefined && !/is not there$|^not a ComfyUI workflow/u.test(why)) ctx.addIssue({ code: "custom", path: [key], message: why });
  }
});
const hashOf = (file: string | false) => (file !== false && existsSync(resolve(file)) ? hashBytes(readFileSync(resolve(file))) : "none");
const read = (file: string) => JSON.parse(readFileSync(resolve(file), "utf8")) as Record<string, { inputs: Record<string, unknown> }>;

const look = async (path: string) => {
  const p = await probeFile(path);
  return { ...p, frames: Math.round((p.durationMs / 1000) * p.fps) };
};

export default defineProvider<"finish", z.infer<typeof Params>>({
  meta: {
    id: "comfy/finish", stage: "finish", backend: "comfy",
    // ponytail: a guess until a look run on this Mac is measured; the upscale never runs here.
    ramGB: 6, heavy: true, costPerUnit: 0, quality: 0.8, version: "3.0.0",
  },
  params: Params,
  identity: (params) => ({ upscale: hashOf(params.upscale), look: hashOf(params.look) }),
  /** Only the upscale needs the server: the look runs here. */
  paid: (params) => params.upscale !== false && process.env["AVS_COMFY_URL"] !== undefined,
  isAvailable: comfyReady,

  async *run(units, params, ctx) {
    if (units.length === 0) return;
    const report = (m: string) => ctx.report("finish", m);
    const gpu = process.env["AVS_COMFY_URL"] !== undefined;
    if (params.upscale !== false && !gpu) report("no GPU server (AVS_COMFY_URL): the look only, no upscale");
    const comfy = await openComfy({ signal: ctx.signal, report });
    try {
      for (const u of units) {
        const out = ctx.artifactPath("finish", u.unitId, u.inputHash, "mp4");
        const take = await look(u.input.clipPath);
        let [clip, now] = [u.input.clipPath, take];
        const done: ("upscale" | "look")[] = [];
        // Each step works on the last good clip, and one that fails or changes the length is left out.
        const step = async (name: "upscale" | "look", graph: unknown, files: Record<string, string>, values: Record<string, string | number>) => {
          const t0 = performance.now();
          try {
            const given = forShot(graph, { clip, pictures: u.input.references, prompt: u.input.prompt, seed: u.seed },
              { files: { clip, ...files }, values: { ...values, seed: u.seed } }, params.slots);
            const saved = await comfy.run({ graph, ...given, outDir: `${out}.${name}`, signal: ctx.signal });
            const made = saved.find((p) => /\.(?:mp4|mov|webm|mkv)$/u.test(p)); // H3R-UPSCALE saves its first frame too
            if (made === undefined) throw new Error("the workflow saved no video");
            const got = await look(made);
            if (got.frames !== take.frames) throw new Error(`${got.frames} frames, not ${take.frames}`);
            [clip, now] = [made, got];
            done.push(name);
            report(`${u.unitId}: ${name} ${got.width}x${got.height} in ${Math.round((performance.now() - t0) / 1000)}s`);
          } catch (err) {
            ctx.signal.throwIfAborted();
            report(`${u.unitId}: no ${name}: ${String(err)}`);
          }
        };
        if (params.upscale !== false && gpu) {
          const graph = read(params.upscale);
          const text = JSON.stringify(graph);
          // Only what the file has a slot for is sent: RelayVSR looks at the clip alone.
          const pictures = Object.fromEntries(u.input.references.map((p, i) => [i === 0 ? "image" : `image${i + 1}`, p] as const).filter(([name]) => text.includes(`{{${name}}}`)));
          await step("upscale", withPictures(graph, pictures), pictures, { prompt: u.input.prompt, color_match: params.colorMatch });
        }
        if (params.look !== false) await step("look", read(params.look), {}, {});
        if (done.length === 0) { yield { unitId: u.unitId, ok: false, error: "nothing could be done: the film keeps the clip as it was" }; continue; }
        copyFileSync(clip, out);
        yield { unitId: u.unitId, ok: true, paths: [out], out: FinishOut.parse({ clipPath: out, width: now.width, height: now.height, done }) };
      }
    } finally {
      await comfy.close();
    }
  },
});
