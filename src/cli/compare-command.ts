import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy } from "@core/manifest.ts";
import { captionsDrawn, timelineFromArtifact } from "@core/timeline-read.ts";
import { checkTimeline } from "@shared/film-check/timeline.ts";
import { compareFilms, type Film } from "@cli/compare.ts";

/**
 * `avs compare <before> <after>`
 *
 * Two runs, their findings side by side, and whether it got better. Exits non-zero
 * when it did not, so a loop or a person can branch on the answer rather than read
 * the table and decide.
 */
export function compareCommand(args: ReadonlyArray<string>): number {
  const [a, b] = args;
  if (a === undefined || b === undefined) {
    process.stderr.write("usage: avs compare <before-run> <after-run>\n");
    return 2;
  }

  const db = createDb(join("artifacts", "manifest.db"));
  const read = (runId: string): Film | undefined => {
    const compose = artifactsUsedBy(db, runId).find((x) => x.stage === "compose");
    const timeline = timelineFromArtifact(compose?.out as never);
    return timeline === undefined ? undefined : { runId, findings: checkTimeline(timeline, captionsDrawn(compose?.out as never)) };
  };

  const before = read(a);
  const after = read(b);
  for (const [id, film] of [[a, before], [b, after]] as const) {
    if (film === undefined) {
      process.stderr.write(`run ${id}: no compose artifact — it never reached a timeline\n`);
      return 2;
    }
  }

  const out = compareFilms(before as Film, after as Film);
  process.stdout.write(out.text);
  return out.better ? 0 : 1;
}
