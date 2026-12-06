import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * A run that brought its own images uses them.
 *
 * Every profile in this repo ships `dir: fixtures/spiderman/images`, because that
 * was the only folder of stills on disk when they were written. So a face attached
 * in the chat landed in the run's fixture and the image stage went on reading
 * Spider-Man — "the image the UI uploads is not used across the scenes" is exactly
 * that, and it is a routing bug, not a model one.
 *
 * Both parameter names are rewritten because both name a directory of SUPPLIED
 * images: `dir` is where the photo providers look, and `referenceDir` is what the
 * generator steers towards — an attached face should do both, which is the only
 * way a generated shot can resemble a specific person.
 */
const IMAGE_EXT = /\.(png|jpe?g|webp|avif)$/iu;
const DIR_PARAMS = ["dir", "referenceDir"] as const;

export function withFixtureImages(
  providers: Record<string, Record<string, unknown>>,
  fixtureDir: string,
): boolean {
  const images = join(fixtureDir, "images");
  // An empty images/ directory is not images: `local/folder` would fail the run
  // outright rather than fall through to generation.
  if (!existsSync(images)) return false;
  if (!readdirSync(images).some((n) => IMAGE_EXT.test(n))) return false;

  let changed = false;
  for (const params of Object.values(providers)) {
    if (params === null || typeof params !== "object") continue;
    for (const key of DIR_PARAMS) {
      if (!(key in params)) continue;
      params[key] = images;
      changed = true;
    }
  }
  return changed;
}
