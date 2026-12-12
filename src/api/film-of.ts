import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy } from "@core/manifest.ts";
import { filmFromArtifact, isFootage } from "@core/timeline-read.ts";
import { downgrade } from "@core/timeline-upgrade.ts";
import type { Timeline } from "@core/timeline.ts";
import type { TimelineLike } from "@api/edit-graph.ts";

/**
 * A run's film, for the chat and the editor routes, from the compose artifact it USED
 * (artifactsUsedBy rather than listRun: a run that reused its compose records none).
 */
const db = (): ReturnType<typeof createDb> => createDb(join("artifacts", "manifest.db"));

export function filmOf(runId: string): Timeline | undefined {
  const compose = artifactsUsedBy(db(), runId).find((a) => a.stage === "compose");
  return filmFromArtifact(compose?.out as never);
}

/** A narrated film's shots, for the deterministic parser. A footage film has clips, not shots (S7). */
export function timelineOf(runId: string): TimelineLike | undefined {
  const film = filmOf(runId);
  return film === undefined || isFootage(film) ? undefined : downgrade(film) as TimelineLike;
}
