import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy, latestRun } from "@core/manifest.ts";
import { timelineFromArtifact } from "@core/timeline-read.ts";
import { hashJson } from "@core/hash.ts";
import { putEditNode } from "@core/edit-store.ts";
import { describeOp } from "@shared/describe-op.ts";
import { checkTimeline } from "@shared/film-check/timeline.ts";
import type { FilmLevel } from "@shared/film-check/rules.ts";
import { planPass, summarise, type Pass } from "@cli/review.ts";

/**
 * `avs review [--run <id>] [--apply]`
 *
 * Reads the check, proposes the fixes that are arithmetic, and says what it cannot
 * fix and why. With `--apply` it stages them; without, it only tells you. Staging is
 * free and undoable, and rendering is a separate word — a review that quietly spent
 * forty minutes of GPU would be a review nobody dared run.
 */
export function reviewCommand(flags: Record<string, string>): number {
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

  const shots = (timeline.segments[0]?.shots ?? [])
    .map((s) => ({ id: s.id, durationMs: s.durationMs }));
  const findings = checkTimeline(timeline);
  const counts = { P0: 0, P1: 0, P2: 0, info: 0 } as Record<FilmLevel, number>;
  for (const f of findings) counts[f.level] += 1;

  const plan = planPass(findings, shots, timeline.canvas);
  const pass: Pass = { n: 1, counts, ops: plan.ops, cannot: plan.cannot };

  process.stdout.write(`${summarise([pass]).text}\n\n`);

  if (plan.ops.length === 0) {
    process.stdout.write("Nothing here has a mechanical fix.\n");
  } else {
    process.stdout.write("Would stage:\n");
    for (const op of plan.ops) process.stdout.write(`  · ${describeOp(op)}\n`);
  }

  if (plan.cannot.length > 0) {
    process.stdout.write("\nCannot be fixed by an edit:\n");
    for (const why of plan.cannot) process.stdout.write(`  · ${why}\n`);
  }

  if (flags["apply"] === undefined) {
    process.stdout.write("\nNothing staged. Add --apply to stage these, then render.\n");
    return 0;
  }

  let parent = flags["head"];
  for (const op of plan.ops) {
    const id = hashJson(parent === undefined ? { op } : { parent, op });
    putEditNode(db, {
      id, rootRunId: runId, ...(parent === undefined ? {} : { parentId: parent }),
      op: JSON.stringify(op), instruction: "avs review",
      evidence: "review", createdAt: new Date(),
    });
    parent = id;
  }
  process.stdout.write(`\nStaged ${plan.ops.length} ops at ${parent ?? "(none)"}.\n`);
  process.stdout.write(`Render them: avs redo compose --from-run ${runId}\n`);
  return 0;
}
