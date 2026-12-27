import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { z } from "zod";
import { hashBytes } from "@core/hash.ts";
import { FIELD } from "@core/medium.ts";
import { defineProvider } from "@core/provider.ts";
import { comfyReady, openComfy } from "@shared/comfy.ts";
import { bindShot, slotsOf, SlotValues, workflowProblem } from "@shared/comfy-import.ts";
import { passOfFile } from "@shared/workflow-pass.ts";

/**
 * A dropped-in ComfyUI workflow as a step of its own (ADR 0049): it is given each clip, picture or
 * sound the node before it made, and what it saves of the same kind goes on in its place.
 * The file runs as it came (ADR 0045, milestone 2); its slots are this node's settings.
 */
const Params = z.strictObject({
  /** The dropped-in file. Empty until one is set: a node with none works on nothing, and says so when it is run. */
  workflow: z.string().default(""),
  /** The workflow's own settings, by slot name. */
  slots: SlotValues.optional(),
}).superRefine((p, ctx) => {
  if (p.workflow === "") return;
  const medium = passOfFile(p.workflow);
  const wrong = !existsSync(resolve(p.workflow)) ? `${p.workflow} is not there`
    : medium === undefined ? "this workflow does not give back the kind of thing it takes, so it cannot stand between two steps"
      : workflowProblem(p.workflow, { takes: medium, makes: medium }, p.slots ?? {});
  if (wrong !== undefined) ctx.addIssue({ code: "custom", path: [medium === undefined ? "workflow" : "slots"], message: wrong });
});
const SAVED: Record<string, RegExp> = { clip: /\.(?:mp4|mov|webm|mkv)$/iu, picture: /\.(?:png|jpe?g|webp)$/iu, sound: /\.(?:wav|flac|mp3|m4a|ogg)$/iu };

export default defineProvider<"workflow", z.infer<typeof Params>>({
  meta: {
    id: "comfy/pass", stage: "workflow", backend: "comfy",
    // ponytail: leased as `comfy/workflow` is (19.4 GB measured for Wan VACE); a pass's own model may need less.
    ramGB: 20, heavy: true, costPerUnit: 0, quality: 0.6, version: "1.0.1",
  },
  params: Params,
  identity: (params) => ({ workflow: params.workflow !== "" && existsSync(resolve(params.workflow)) ? hashBytes(readFileSync(resolve(params.workflow))) : "none" }),
  /** A server elsewhere is a rented GPU, as far as anybody here can tell. */
  paid: () => process.env["AVS_COMFY_URL"] !== undefined,
  passes: (params) => (params.workflow === "" ? undefined : passOfFile(params.workflow)),
  isAvailable: comfyReady,

  async *run(units, params, ctx) {
    if (units.length === 0) return;
    if (params.workflow === "") {
      for (const u of units) yield { unitId: u.unitId, ok: false, error: "no workflow file is set on this step: drop one on it in the workflow panel" };
      return;
    }
    const graph: unknown = JSON.parse(readFileSync(resolve(params.workflow), "utf8"));
    const slots = slotsOf(graph);
    const comfy = await openComfy({ signal: ctx.signal, report: (m) => ctx.report("workflow", m) }); // one server for the batch
    try {
      for (const u of units) {
        const { file, medium } = u.input;
        try {
          const bound = bindShot(slots, { [medium === "picture" ? "pictures" : medium]: medium === "picture" ? [file] : file, seed: u.seed });
          const out = ctx.artifactPath("workflow", u.unitId, u.inputHash, extname(file).slice(1) || "bin");
          const saved = await comfy.run({ graph, files: bound.files, values: { ...bound.values, ...params.slots }, outDir: `${out}.comfy`, signal: ctx.signal });
          const made = saved.find((p) => SAVED[medium]!.test(p));
          if (made === undefined) throw new Error(`the workflow saved no ${medium}`);
          copyFileSync(made, out);
          yield { unitId: u.unitId, ok: true, paths: [out], out: { [FIELD[medium]]: out } };
        } catch (err) {
          ctx.signal.throwIfAborted();
          yield { unitId: u.unitId, ok: false, error: String(err) };
        }
      }
    } finally {
      await comfy.close();
    }
  },
});
