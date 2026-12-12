import { copyFile, mkdir, readdir, stat } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, resolve } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { runCommand } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { keysFor, matchImage } from "@shared/image-match.ts";
import "@stages/image/schema.ts";

/**
 * Use images you supply, instead of generating them.
 *
 * A diffusion model has no reliable notion of a specific licensed character — asked for
 * Spider-Man it produces a generic figure, or a spider logo on a car. For anything where
 * the subject must actually look like itself, supplying stills beats generating them,
 * and the image stage is a provider seam precisely so this is a routing choice rather
 * than a rewrite.
 *
 * Images are COPIED into the artifact store, so a run stays reproducible even if the
 * source folder later changes.
 */
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".avif"]);

export default defineProvider<"image", { dir: string; cycle: boolean; assign: Record<string, string[]> }>({
  meta: {
    id: "local/folder", stage: "image", backend: "fixture",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.9, version: "1.1.0", // 1.1.0: several pictures a beat (morePaths), and the source file named
  },
  params: z.strictObject({
    /** Where your images live. Sorted by filename; beat N takes the Nth. */
    dir: z.string().default(""),
    /** Reuse images from the start when there are fewer than beats. */
    cycle: z.boolean().default(true),
    /**
     * unitId -> absolute file paths, set by a router that has already decided; the
     * first is the beat's picture, the rest its `morePaths`. Without it this provider
     * matches by filename and falls back to index order.
     */
    assign: z.record(z.string(), z.array(z.string())).default({}),
  }),

  async isAvailable() {
    return { ok: true };
  },

  async *run(units, params, ctx) {
    if (units.length === 0) return;

    if (params.dir === "") {
      for (const unit of units) {
        yield {
          unitId: unit.unitId, ok: false,
          error: "local/folder has no images: attach them to the run (its fixture images/), or set providers.local/folder.dir",
        };
      }
      return;
    }

    const dir = resolve(params.dir);
    let files: string[];
    try {
      files = (await readdir(dir))
        .filter((f) => IMAGE_EXT.has(extname(f).toLowerCase()))
        .sort();
    } catch {
      for (const unit of units) {
        yield { unitId: unit.unitId, ok: false, error: `cannot read image folder ${dir}` };
      }
      return;
    }

    if (files.length === 0) {
      for (const unit of units) {
        yield {
          unitId: unit.unitId, ok: false,
          error: `no images in ${dir} (looked for ${[...IMAGE_EXT].join(", ")})`,
        };
      }
      return;
    }
    if (files.length < units.length && !params.cycle) {
      ctx.report(units[0]?.unitId ?? "-", `only ${files.length} images for ${units.length} beats`);
    }

    const bin = await resolveFfmpeg();

    const supplied = files.map((f) => ({ path: f, keys: keysFor(f) }));

    for (const [i, unit] of units.entries()) {
      try {
        // Prefer the image whose filename names something the beat mentions, so
        // `peter.png` lands on a beat about Peter rather than on beat 0. Index order
        // is only the fallback when nothing matches.
        const [assigned, ...more] = params.assign[unit.unitId] ?? [];
        const matched = assigned ?? matchImage(unit.input.prompt, supplied)?.path;
        const name = matched
          ?? files[params.cycle ? i % files.length : Math.min(i, files.length - 1)];
        if (name === undefined) throw new Error("no image available for this beat");

        // `assign` carries ABSOLUTE paths from a router; the internal matcher returns
        // bare filenames. Joining an absolute path onto dir produced
        // ".../images/Users/.../images/punisher.jpg" and every photo beat failed.
        const source = isAbsolute(name) ? name : join(dir, name);
        const store = async (from: string, n: number): Promise<string> => {
          const to = ctx.artifactPath("image", n === 0 ? unit.unitId : `${unit.unitId}-${n}`, unit.inputHash, extname(from).slice(1));
          await mkdir(dirname(to), { recursive: true });
          await copyFile(from, to);
          await stat(to);
          return to;
        };
        const target = await store(source, 0);
        const morePaths = await Promise.all(more.map((m, n) => store(m, n + 1)));

        const { width, height } = await probeSize(bin.path.replace(/ffmpeg$/u, "ffprobe"), target);
        ctx.report(unit.unitId, [source, ...more].map((p) => basename(p)).join(" + ") + ` (${width}x${height})`);
        yield {
          unitId: unit.unitId, ok: true, paths: [target, ...morePaths],
          out: { imagePath: target, width, height, source, ...(morePaths.length === 0 ? {} : { morePaths }) },
        };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});

/** Read the real dimensions rather than trusting the request (docs/07-conventions.md). */
async function probeSize(ffprobe: string, file: string): Promise<{ width: number; height: number }> {
  const res = await runCommand(ffprobe, [
    "-v", "error", "-select_streams", "v:0",
    "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", file,
  ], { timeoutMs: 20_000 });
  const [w, h] = res.stdout.trim().split("x").map(Number);
  if (w === undefined || h === undefined || Number.isNaN(w) || Number.isNaN(h)) {
    throw new Error(`could not read dimensions of ${file}`);
  }
  return { width: w, height: h };
}
