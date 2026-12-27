import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy, latestRun } from "@core/manifest.ts";
import { captionsDrawn, timelineFromArtifact } from "@core/timeline-read.ts";
import { checkTimeline } from "@shared/film-check/timeline.ts";
import type { FilmFinding } from "@shared/film-check/rules.ts";

/**
 * `avs check-film [--run <id>] [--json]`
 *
 * What is wrong with a film, as numbers. The first thing in this project that
 * scores its own output: before it, the only detector was the person watching,
 * and a harness with no measurement in it cannot improve anything on purpose.
 *
 * Reads the compose artifact rather than re-deriving anything, so the answer is
 * about the film that was actually rendered.
 */
export function checkFilmCommand(flags: Record<string, string>): number {
  const db = createDb(join("artifacts", "manifest.db"));
  const runId = flags["run"] ?? latestRun(db);
  if (runId === undefined) {
    process.stderr.write("no runs recorded yet\n");
    return 2;
  }

  const compose = artifactsUsedBy(db, runId).find((a) => a.stage === "compose");
  const timeline = timelineFromArtifact(compose?.out as never);
  if (timeline === undefined) {
    process.stderr.write(`run ${runId}: no compose artifact — it never reached a timeline\n`);
    return 2;
  }

  const findings = checkTimeline(timeline, captionsDrawn(compose?.out as never));
  if (flags["json"] !== undefined) {
    process.stdout.write(`${JSON.stringify(findings, null, 2)}\n`);
    return findings.some((f) => f.level === "P0") ? 1 : 0;
  }

  process.stdout.write(render(runId, findings));
  return findings.some((f) => f.level === "P0") ? 1 : 0;
}

function render(runId: string, findings: ReadonlyArray<FilmFinding>): string {
  if (findings.length === 0) {
    return `run ${runId}: nothing the check can see is wrong.\n\n` +
      "That is not the same as good — it sees timing, pacing and whether the words\n" +
      "can be read, and cannot see a frame. See docs/plans/03-direction.md.\n";
  }
  const counts = findings.reduce<Record<string, number>>((acc, f) => {
    acc[f.level] = (acc[f.level] ?? 0) + 1;
    return acc;
  }, {});
  const head = ["P0", "P1", "P2", "info"]
    .filter((l) => counts[l] !== undefined)
    .map((l) => `${counts[l]} ${l}`)
    .join(", ");
  return [
    `run ${runId}: ${head}`, "",
    ...findings.map((f) => `  ${f.level.padEnd(4)} ${f.rule.padEnd(20)} ${f.message}`),
    "",
  ].join("\n");
}
