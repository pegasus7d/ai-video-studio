import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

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
  withFixtureSeries(providers, fixtureDir);
  const images = join(fixtureDir, "images");
  // An empty images/ directory is not images: `local/folder` would fail the run
  // outright rather than fall through to generation.
  if (attachedImages(fixtureDir) === 0) return false;

  let changed = false;
  for (const params of Object.values(providers)) {
    if (params === null || typeof params !== "object") continue;
    // A photo router needs `dir` whether or not its profile wrote one: the general
    // profiles stopped naming a folder (fdb5d27), and a key that is not there is not
    // rewritten — so attached photos never reached the router and every beat generated.
    if ("photoProvider" in params) params["dir"] = "";
    for (const key of DIR_PARAMS) {
      if (!(key in params)) continue;
      params[key] = images;
      changed = true;
    }
  }
  return changed;
}

/**
 * A painted film's own bible and quality (ADR 0043), when the run brought them: its shots are planned
 * from `series.yaml` in place of the profile's series. Only for a profile that paints. True if it has a bible.
 */
export function withFixtureSeries(providers: Record<string, Record<string, unknown>>, fixtureDir: string): boolean {
  const [shots, h3] = [providers["ollama/h3-shots"] ?? providers["ollama/h3-dialogue"], providers["sdcpp/minimax-h3"]];
  if (shots === undefined || h3 === undefined) return false;
  const file = join(fixtureDir, "quality.txt");
  if (existsSync(file)) {
    const quality = readFileSync(file, "utf8").trim();
    if (quality !== "preview" && quality !== "final") throw new Error(`${file}: preview or final, not "${quality}"`);
    h3["quality"] = quality;
  }
  if (!existsSync(join(fixtureDir, "series.yaml"))) return false;
  shots["series"] = resolve(fixtureDir);
  return true;
}

/** How many images the run brought with it (its fixture `images/`). */
export function attachedImages(fixtureDir: string): number {
  const images = join(fixtureDir, "images");
  return existsSync(images) ? readdirSync(images).filter((n) => IMAGE_EXT.test(n)).length : 0;
}
