import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy } from "@core/manifest.ts";
import { captionsDrawn, filmFromArtifact, isFootage } from "@core/timeline-read.ts";
import { downgrade } from "@core/timeline-upgrade.ts";
import type { Timeline } from "@core/timeline.ts";
import { editNodesFor } from "@core/edit-store.ts";
import { isClipOp, type EditOp } from "@core/edits.ts";
import { applyClipOps } from "@shared/clip-apply.ts";
import { pathToNode, type TimelineLike } from "@api/edit-graph.ts";

/**
 * A run's film, for the chat and the editor routes, from the compose artifact it USED
 * (artifactsUsedBy rather than listRun: a run that reused its compose records none).
 */
const db = (): ReturnType<typeof createDb> => createDb(join("artifacts", "manifest.db"));

export function filmOf(runId: string): Timeline | undefined {
  const compose = artifactsUsedBy(db(), runId).find((a) => a.stage === "compose");
  return filmFromArtifact(compose?.out as never);
}

/** Whether the run's film draws its captions. Joined clips from before they could be captioned say nothing, and have none. */
export function captionsOf(runId: string): "on" | "off" {
  const out = artifactsUsedBy(db(), runId).find((a) => a.stage === "compose")?.out as { captions?: string } | undefined;
  const film = filmFromArtifact(out as never);
  return captionsDrawn(out as never) && (film === undefined || !isFootage(film) || out?.captions === "on") ? "on" : "off";
}

/** A footage film with clip edits made on it since; any other film as it is. */
export const withStaged = (film: Timeline, ops: ReadonlyArray<EditOp>): Timeline => {
  const clips = ops.filter(isClipOp);
  return clips.length === 0 || film.version !== 2 ? film : applyClipOps(film, clips);
};

/** The film a chat stands on: the run's, with what is staged up to `head`. The next op is checked against this. */
export function filmAt(runId: string, head: string | undefined): Timeline | undefined {
  const film = filmOf(runId);
  return film === undefined || head === undefined ? film : withStaged(film, pathToNode(editNodesFor(db(), runId), head));
}

/** A narrated film's shots, for the deterministic parser. A footage film has clips, not shots (S7). */
export function timelineOf(runId: string): TimelineLike | undefined {
  const film = filmOf(runId);
  return film === undefined || isFootage(film) ? undefined : downgrade(film) as TimelineLike;
}
