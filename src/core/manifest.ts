import { and, asc, desc, eq } from "drizzle-orm";
import type { Db } from "@core/db/client.ts";
import {
  artifacts, llmCalls, runArtifacts, runs, stageRuns,
  type Artifact, type LlmCall, type Run, type StageRun,
} from "@core/db/schema.ts";
import { existsSync } from "node:fs";
import type { z } from "zod";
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
  const artifact = find(db, identity);
  if (artifact?.status !== "ok") return false;

  // A row is not enough: the FILES it names must still be there. Deleting artifacts/
  // used to leave the manifest claiming everything was fresh, so a run reported
  // "14 reused, done in 0.1s" and produced nothing at all. Resume is a promise about
  // output, not about rows.
  for (const path of artifact.paths) {
    if (!existsSync(path)) return false;
  }
  return true;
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

/**
 * Read an artifact's `out` through a schema. Deliberately re-parses rather than casting:
 * a schema change must fail loudly on stale artifacts instead of flowing a shape the
 * current code cannot handle into the middle of a render (ADR 0008).
 */
export function outOf<T>(artifact: Artifact, schema: z.ZodType<T>): T {
  const parsed = schema.safeParse(artifact.out);
  if (!parsed.success) {
    throw new Error(
      `artifact ${artifact.id} (${artifact.stage}/${artifact.unitId}) does not match the ` +
        `current output schema — regenerate it: ${parsed.error.message}`,
    );
  }
  return parsed.data;
}

/**
 * Most recent runId. Read from `stage_runs`, which has a row for every run — a run that
 * reused everything creates no artifacts, so ordering the artifacts table by createdAt
 * returns the last run that happened to WRITE something, not the last one that ran.
 */
export function latestRun(db: Db, projectId?: string): string | undefined {
  const latest = db.select().from(stageRuns).orderBy(desc(stageRuns.startedAt), desc(stageRuns.seq)).all();
  for (const row of latest) {
    if (projectId === undefined) return row.runId;
    const any = db.select().from(artifacts)
      .where(and(eq(artifacts.runId, row.runId), eq(artifacts.projectId, projectId))).get();
    if (any !== undefined) return row.runId;
    // A fully-reused run writes no artifacts of its own; fall back to the link table.
    const link = db.select().from(runArtifacts).where(eq(runArtifacts.runId, row.runId)).get();
    if (link !== undefined) {
      const art = db.select().from(artifacts).where(eq(artifacts.id, link.artifactId)).get();
      if (art?.projectId === projectId) return row.runId;
    }
  }
  const fallback = projectId === undefined
    ? db.select().from(artifacts).orderBy(desc(artifacts.createdAt)).limit(1).all()
    : db.select().from(artifacts).where(eq(artifacts.projectId, projectId))
        .orderBy(desc(artifacts.createdAt)).limit(1).all();
  return fallback[0]?.runId;
}

/** Every artifact a run touched, oldest first — the order the pipeline produced them. */
export function listRun(db: Db, runId: string): Artifact[] {
  return db.select().from(artifacts).where(eq(artifacts.runId, runId))
    .orderBy(asc(artifacts.createdAt)).all();
}

/** One artifact by id, for walking a unit's lineage through `parents`. */
export function byId(db: Db, id: string): Artifact | undefined {
  return db.select().from(artifacts).where(eq(artifacts.id, id)).get();
}

/** Record that a run used an artifact, whether it produced it or reused it. */
export function linkRunArtifact(
  db: Db, runId: string, artifact: Artifact, reused: boolean,
): void {
  db.insert(runArtifacts)
    .values({ runId, artifactId: artifact.id, stage: artifact.stage, unitId: artifact.unitId, reused })
    .onConflictDoNothing()
    .run();
}

export function putStageRun(db: Db, row: StageRun): void {
  db.insert(stageRuns).values(row)
    .onConflictDoUpdate({ target: [stageRuns.runId, stageRuns.stage], set: row })
    .run();
}

/** Every artifact a run USED — the honest answer, unlike filtering artifacts by runId. */
export function artifactsUsedBy(db: Db, runId: string): Array<Artifact & { reused: boolean }> {
  const links = db.select().from(runArtifacts).where(eq(runArtifacts.runId, runId)).all();
  const out: Array<Artifact & { reused: boolean }> = [];
  for (const link of links) {
    const artifact = db.select().from(artifacts).where(eq(artifacts.id, link.artifactId)).get();
    if (artifact !== undefined) out.push({ ...artifact, reused: link.reused });
  }
  return out;
}

export function stageRunsFor(db: Db, runId: string): StageRun[] {
  return db.select().from(stageRuns).where(eq(stageRuns.runId, runId))
    .orderBy(asc(stageRuns.seq)).all();
}

/** Record what a run was asked for, so it can be replayed or read back later. */
export function putRun(db: Db, row: Run): void {
  db.insert(runs).values(row).onConflictDoUpdate({ target: runs.runId, set: row }).run();
}

export function runById(db: Db, runId: string): Run | undefined {
  return db.select().from(runs).where(eq(runs.runId, runId)).get();
}

export function putLlmCall(db: Db, row: LlmCall): void {
  db.insert(llmCalls).values(row).onConflictDoNothing().run();
}

/** Every LLM exchange in a run, in the order they were made. */
export function llmCallsFor(db: Db, runId: string, unitId?: string): LlmCall[] {
  const where = unitId === undefined
    ? eq(llmCalls.runId, runId)
    : and(eq(llmCalls.runId, runId), eq(llmCalls.unitId, unitId));
  return db.select().from(llmCalls).where(where).orderBy(asc(llmCalls.seq)).all();
}
