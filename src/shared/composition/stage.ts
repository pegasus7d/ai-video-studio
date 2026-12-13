import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Timeline } from "@core/timeline.ts";
import { toComposition } from "@shared/composition.ts";
import { toCompositionV2 } from "@shared/composition/v2.ts";
import { downgrade, requirements } from "@core/timeline-upgrade.ts";
export { RUNTIME_SCRIPTS } from "@shared/composition/runtime.ts";
import { brandFaces, DEVANAGARI, devanagariFile, fontFile, FONTS_DIR, loadBrand, type BrandKit } from "@shared/brand.ts";

/**
 * A composition on disk, ready for a browser: `index.html` plus the vendored runtime.
 * The renderer and the pixel check open the same page, so they share this.
 */
// ponytail: the pixel check and `look` stage with the default kit, so a profile naming another
// brand is judged in the neutral look; pass the kit through PixelOptions when that matters.
export async function stageComposition(dir: string, timeline: Timeline, assetBase: string,
  patch: (html: string) => string = (h) => h, brand: BrandKit = loadBrand()): Promise<{ page: string; html: string }> {
  vendorRuntime(dir);
  mkdirSync(join(dir, "vendor", "fonts"), { recursive: true });
  for (const f of brandFaces(brand)) copyFileSync(join(FONTS_DIR, fontFile(f)), join(dir, "vendor", "fonts", fontFile(f)));
  for (const f of DEVANAGARI.weights.map(devanagariFile)) copyFileSync(join(FONTS_DIR, f), join(dir, "vendor", "fonts", f));
  // A film that needs nothing v2 adds is drawn as the v1 it is, so a still film is the
  // same page whichever version carried it. The v2 builder refuses, by name, what it
  // cannot draw yet (video, blocks).
  const opts = { assetBase, brand };
  const html = patch(timeline.version === 2 && requirements(timeline).size > 0
    ? toCompositionV2(timeline, opts)
    : toComposition(downgrade(timeline), opts));
  // A Lottie character draws with dotlottie-web, vendored like anime.js; only pages that use it carry it.
  if (html.includes("./vendor/dotlottie/")) {
    await mkdir(join(dir, "vendor", "dotlottie"), { recursive: true });
    for (const f of ["index.js", "dotlottie-player.wasm"]) await copyFile(vendored("@lottiefiles/dotlottie-web/dist", f), join(dir, "vendor", "dotlottie", f));
  }
  const page = join(dir, "index.html");
  await writeFile(page, html);
  return { page, html };
}

/** anime.js and the wrapper into `<dir>/vendor`, for a page that loads RUNTIME_SCRIPTS. */
export function vendorRuntime(dir: string): void {
  mkdirSync(join(dir, "vendor"), { recursive: true });
  copyFileSync(vendored("animejs/dist/bundles", "anime.umd.min.js"), join(dir, "vendor", "anime.umd.min.js"));
  copyFileSync(join(process.cwd(), "compositions", "runtime", "timeline.js"), join(dir, "vendor", "timeline.js"));
}

/** The vendored copy, from the dependency rather than a CDN. */
function vendored(dir: string, file: string): string {
  const path = join(process.cwd(), "node_modules", dir, file);
  if (!existsSync(path)) throw new Error(`${dir}/${file} is not installed: bun install`);
  return path;
}
