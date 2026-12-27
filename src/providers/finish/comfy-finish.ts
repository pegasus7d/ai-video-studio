import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { hashBytes } from "@core/hash.ts";
import { defineProvider } from "@core/provider.ts";
import { comfyReady, openComfy } from "@shared/comfy.ts";
import { forShot, SlotValues, workflowProblem } from "@shared/comfy-import.ts";
import { probeFile } from "@shared/video-probe.ts";
import { FinishOut } from "@stages/finish/schema.ts";

/**
 * The finish of a chosen take in ComfyUI (ADR 0042): MiniMax H3 draws it again larger, then the film look
 * (colour, halation, grain) goes over it. The upscale needs a GPU server (AVS_COMFY_URL); the look runs on a CPU.
 */
const Params = z.strictObject({
  /** The re-draw, or false for the look alone. */
  upscale: z.union([z.literal(false), z.string().min(1)]).default("workflows/comfy/h3-upscale.json"),
  look: z.union([z.literal(false), z.string().min(1)]).default("workflows/comfy/film-look.json"),
  /** The upscaled picture's size in millions of pixels; the take keeps its shape. */
  megapixels: z.number().min(0.2).max(2).default(0.8),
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

/** The workflow without the pictures nobody gave: `picture3` and every link to it. */
function withPictures(graph: ReturnType<typeof read>, count: number) {
  const gone = (id: unknown) => typeof id === "string" && Number(/^picture(\d)$/u.exec(id)?.[1] ?? 0) > count;
  return Object.fromEntries(Object.entries(graph).filter(([id]) => !gone(id)).map(([id, node]) => [id, {
    ...node, inputs: Object.fromEntries(Object.entries(node.inputs).filter(([, v]) => !(Array.isArray(v) && gone(v[0])))),
  }]));
}

const look = async (path: string) => {
  const p = await probeFile(path);
  return { ...p, frames: Math.round((p.durationMs / 1000) * p.fps) };
};

export default defineProvider<"finish", z.infer<typeof Params>>({
  meta: {
    id: "comfy/finish", stage: "finish", backend: "comfy",
    // ponytail: a guess until a look run on this Mac is measured; the upscale never runs here.
    ramGB: 6, heavy: true, costPerUnit: 0, quality: 0.8, version: "1.0.0",
  },
  params: Params,
  identity: (params) => ({ upscale: hashOf(params.upscale), look: hashOf(params.look) }),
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
            const [made] = await comfy.run({ graph, ...given, outDir: `${out}.${name}`, signal: ctx.signal });
            const got = await look(made!);
            if (got.frames !== take.frames) throw new Error(`${got.frames} frames, not ${take.frames}`);
            [clip, now] = [made!, got];
            done.push(name);
            report(`${u.unitId}: ${name} ${got.width}x${got.height} in ${Math.round((performance.now() - t0) / 1000)}s`);
          } catch (err) {
            ctx.signal.throwIfAborted();
            report(`${u.unitId}: no ${name}: ${String(err)}`);
          }
        };
        if (params.upscale !== false && gpu) {
          const scale = Math.sqrt((params.megapixels * 1e6) / (take.width * take.height));
          const side = (n: number) => Math.round((n * scale) / 32) * 32;
          const pictures = u.input.references.map((p, i) => [i === 0 ? "image" : `image${i + 1}`, p] as const);
          await step("upscale", withPictures(read(params.upscale), pictures.length), Object.fromEntries(pictures),
            { prompt: u.input.prompt, width: side(take.width), height: side(take.height), frames: take.frames });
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
