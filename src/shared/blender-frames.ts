import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { runCommand } from "@core/sidecar.ts";
import { lastWords, peakGB } from "@shared/time-l.ts";

/** Frames Blender rendered, or rendered once before; a cost that was not paid is not there. */
export interface BlenderFrames { readonly dir: string; readonly cost: { readonly msPerFrame?: number; readonly peakMemoryGB?: number } }

const cacheDir = () => resolve(process.env["AVS_BLENDER_CACHE"] ?? ".cache/blender");

/**
 * One headless Blender render (GPL, a separate program: job file in, PNG frames out), cached
 * by content across films: rendered into a side folder and renamed in, so a killed render never looks finished.
 */
export async function blenderFrames(o: { blender: string; script: string; key: string; frames: number; job: (outDir: string) => object;
  /** The folder under the job's own that the counted frames are in. */
  within?: string; signal: AbortSignal }): Promise<BlenderFrames> {
  const dir = join(cacheDir(), o.key);
  if (existsSync(dir)) return { dir, cost: {} };
  await mkdir(cacheDir(), { recursive: true });
  const outDir = await mkdtemp(join(cacheDir(), "making-"));
  try {
    const job = join(outDir, "job.json");
    await writeFile(job, JSON.stringify(o.job(outDir)));
    const t0 = performance.now();
    const r = await runCommand("/usr/bin/time", ["-l", o.blender, "-b", "--factory-startup", "--disable-autoexec",
      "--python-exit-code", "1", "--python", o.script, "--", job], { signal: o.signal });
    const took = performance.now() - t0;
    const made = (await readdir(join(outDir, o.within ?? ".")).catch(() => [])).filter((f) => f.endsWith(".png")).length;
    if (r.code !== 0 || made !== o.frames) throw new Error(`Blender exited ${r.code} with ${made} of ${o.frames} frames: ${lastWords(r.stderr)}`);
    await rename(outDir, dir);
    const peak = peakGB(r.stderr);
    return { dir, cost: { msPerFrame: Math.round((took / o.frames) * 10) / 10, ...(peak === undefined || peak <= 0 ? {} : { peakMemoryGB: peak }) } };
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}
