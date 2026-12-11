import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Timeline } from "@core/timeline.ts";
import { toComposition } from "@shared/composition.ts";

/**
 * A composition on disk, ready for a browser: `index.html` plus the vendored GSAP.
 * The renderer and the pixel check open the same page, so they share this.
 */
export async function stageComposition(dir: string, timeline: Timeline, assetBase: string,
  patch: (html: string) => string = (h) => h): Promise<{ page: string; html: string }> {
  await mkdir(join(dir, "vendor"), { recursive: true });
  await copyFile(gsapPath(), join(dir, "vendor", "gsap.min.js"));
  const html = patch(toComposition(timeline, { assetBase }));
  const page = join(dir, "index.html");
  await writeFile(page, html);
  return { page, html };
}

/** The vendored copy, from the dependency rather than a CDN. */
function gsapPath(): string {
  const path = join(process.cwd(), "node_modules", "gsap", "dist", "gsap.min.js");
  if (!existsSync(path)) throw new Error("gsap is not installed: bun add gsap");
  return path;
}
