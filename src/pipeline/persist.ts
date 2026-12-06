import { join } from "node:path";
import type { Artifact } from "@core/db/schema.ts";
import { put, type ArtifactIdentity } from "@core/manifest.ts";
import type { RunContext } from "@core/run-context.ts";
import type { UnitResult } from "@core/provider.ts";
import type { Db } from "@core/db/client.ts";

/** What persisting a unit needs from the run, without dragging in RunOptions. */
export interface PersistTarget {
  readonly db: Db;
  readonly runId: string;
  readonly artifactsDir: string;
}

/** Artifact paths are scoped to the producing provider, so two providers in one chain
 *  cannot overwrite each other's output for the same unit. */
export function pathsFor(opts: PersistTarget, providerId: string): Pick<RunContext, "artifactPath"> {
  // Every character that is not plainly safe in a path becomes '-'. `pure:compose`
  // produced a directory with a colon in it: legal on macOS, illegal on Windows, and
  // awkward in a URL or a zip. Replacing only '/' was not enough.
  const slug = providerId.replace(/[^a-zA-Z0-9._-]+/gu, "-");
  return {
    artifactPath: (stage, unitId, inputHash, ext) =>
      join(opts.artifactsDir, stage, slug, `${unitId}-${inputHash.slice(0, 12)}.${ext}`),
  };
}

export function persist(
  opts: PersistTarget, identity: ArtifactIdentity, upstream: ReadonlyArray<Artifact>,
  result: UnitResult<unknown>, durationMs: number,
): Artifact {
  return put(opts.db, {
    ...identity,
    runId: opts.runId,
    status: result.ok ? "ok" : "error",
    paths: result.ok ? [...result.paths] : [],
    out: result.ok ? result.out : null,
    parents: upstream.map((a) => a.id),
    durationMs,
    costUsd: 0,
    error: result.ok ? null : result.error,
  });
}
