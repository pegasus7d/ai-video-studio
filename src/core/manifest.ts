import { eq } from "drizzle-orm";
import type { Db } from "@core/db/client.ts";
import { artifacts, type Artifact } from "@core/db/schema.ts";
import { hashJson, type Hash } from "@core/hash.ts";

/** Everything that makes a unit's output what it is. Two units with the same identity
 *  must have the same output, or caching is a lie. */
export interface ArtifactIdentity {
  readonly projectId: string;
  readonly formatId: string;
  readonly stage: string;
  readonly unitId: string;
  readonly inputHash: string;
  readonly providerId: string;
  readonly providerVersion: string;
  readonly paramsHash: string;
  readonly seed: number;
}

export interface PutArtifact extends ArtifactIdentity {
  readonly runId: string;
  readonly status: "ok" | "error";
  readonly paths: string[];
  readonly out: unknown;
  readonly parents: string[];
  readonly durationMs: number;
  readonly costUsd: number;
  readonly error: string | null;
}

/** Content address. Upstream change -> different inputHash -> different id: that IS the
 *  cascade (docs/01-architecture.md). No invalidation bookkeeping exists anywhere. */
export function artifactId(i: ArtifactIdentity): Hash {
  return hashJson({
    projectId: i.projectId,
    formatId: i.formatId,
    stage: i.stage,
    unitId: i.unitId,
    inputHash: i.inputHash,
    providerId: i.providerId,
    providerVersion: i.providerVersion,
    paramsHash: i.paramsHash,
    seed: i.seed,
  });
}

export function find(db: Db, identity: ArtifactIdentity): Artifact | undefined {
  return db.select().from(artifacts).where(eq(artifacts.id, artifactId(identity))).get();
}

/**
 * True only for a stored SUCCESS. A recorded error is history, not a cache hit — resuming
 * past a failed unit would silently ship a video with a hole in it.
 */
export function isFresh(db: Db, identity: ArtifactIdentity): boolean {
  return find(db, identity)?.status === "ok";
}

/** Idempotent: a resumed run re-putting a unit overwrites rather than throwing. */
export function put(db: Db, row: PutArtifact): Artifact {
  const id = artifactId(row);
  const values = { ...row, id, createdAt: new Date() };
  return db
    .insert(artifacts)
    .values(values)
    .onConflictDoUpdate({ target: artifacts.id, set: values })
    .returning()
    .get();
}
