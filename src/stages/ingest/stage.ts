import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { defineStage, unit } from "@core/stage.ts";
import { IngestIn, IngestOut } from "@stages/ingest/schema.ts";

/** The upload folder for video (`api/upload-kinds.ts`), and the extensions it takes. */
export const VIDEO_DIR = "video";
const VIDEO = new Set([".mp4", ".mov", ".m4v", ".webm"]);
const pad = (n: number) => String(n).padStart(4, "0");

/**
 * Supplied footage in (ADR 0023): one unit per clip in the fixture's `video/` folder,
 * in name order, so the order a person sees in the folder is the order of the film.
 * A run with no such folder ingests nothing, which is every narrated film.
 */
export default defineStage<"ingest">({
  kind: "ingest",
  upstream: [],
  io: { in: IngestIn, out: IngestOut },

  async plan(_upstream, ctx) {
    if (ctx.request.fixtureDir === "") return [];
    const dir = join(ctx.request.fixtureDir, VIDEO_DIR);
    const names = (await readdir(dir).catch(() => [] as string[]))
      .filter((n) => VIDEO.has(extname(n).toLowerCase())).sort();
    return Promise.all(names.map(async (name, i) => {
      const sha256 = createHash("sha256").update(await readFile(join(dir, name))).digest("hex");
      return unit(`ingest-${pad(i)}`, { name, sha256 }, ctx.seed);
    }));
  },
});
