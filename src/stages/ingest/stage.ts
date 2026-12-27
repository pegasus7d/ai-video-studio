import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { defineStage, unit } from "@core/stage.ts";
import { clipNames } from "@shared/footage-format.ts";
import { IngestIn, IngestOut } from "@stages/ingest/schema.ts";

/** The upload folder for video (`api/upload-kinds.ts`). */
export const VIDEO_DIR = "video";
const pad = (n: number) => String(n).padStart(4, "0");

/**
 * Supplied footage in (ADR 0023): one unit per clip in the fixture's `video/` folder,
 * in `order.txt`'s order when there is one (a chat writes it), else name order.
 * A run with no such folder ingests nothing, which is every narrated film.
 */
export default defineStage<"ingest">({
  kind: "ingest",
  upstream: [],
  io: { in: IngestIn, out: IngestOut },

  async plan(_upstream, ctx) {
    if (ctx.request.fixtureDir === "") return [];
    const dir = join(ctx.request.fixtureDir, VIDEO_DIR);
    const names = await clipNames(dir);
    return Promise.all(names.map(async (name, i) => {
      const sha256 = createHash("sha256").update(await readFile(join(dir, name))).digest("hex");
      return unit(`ingest-${pad(i)}`, { name, sha256 }, ctx.seed);
    }));
  },
});
