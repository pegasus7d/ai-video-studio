import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/**
 * THE trace. There is no separate trace file — this table serves caching, resume,
 * debugging and benchmark timings at once (ADR 0010). If a fact is not a column, it is
 * not recorded: anything an agent needs to debug a unit belongs here, not in a log.
 */
export const artifacts = sqliteTable(
  "artifacts",
  {
    /** Content hash of (inputHash, providerId, providerVersion, paramsHash, seed). */
    id: text("id").primaryKey(),

    projectId: text("project_id").notNull(),
    runId: text("run_id").notNull(),
    stage: text("stage").notNull(),
    formatId: text("format_id").notNull(),
    unitId: text("unit_id").notNull(),

    inputHash: text("input_hash").notNull(),
    providerId: text("provider_id").notNull(),
    providerVersion: text("provider_version").notNull(),
    paramsHash: text("params_hash").notNull(),
    seed: integer("seed").notNull(),

    status: text("status", { enum: ["ok", "error"] }).notNull(),

    /** JSON string[] — files on disk this unit produced. */
    paths: text("paths", { mode: "json" }).$type<string[]>().notNull(),
    /** JSON — the stage's `io.out`. Parsed with the CURRENT schema by manifest.outOf (ADR 0008). */
    out: text("out", { mode: "json" }).$type<unknown>(),
    /**
     * Upstream artifact ids. Because those ids ARE content hashes, freshness is
     * Merkle-style and no cascade bookkeeping exists, by design (docs/01-architecture.md).
     */
    parents: text("parents", { mode: "json" }).$type<string[]>().notNull(),

    durationMs: integer("duration_ms").notNull(),
    costUsd: real("cost_usd").notNull().default(0),
    error: text("error"),

    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    // The freshness lookup: "do I already have this exact unit?"
    uniqueIndex("artifacts_identity").on(
      t.projectId, t.formatId, t.stage, t.unitId,
      t.inputHash, t.providerId, t.providerVersion, t.paramsHash, t.seed,
    ),
    index("artifacts_run").on(t.runId, t.stage),
    index("artifacts_stage_unit").on(t.projectId, t.stage, t.unitId),
  ],
);

export type Artifact = typeof artifacts.$inferSelect;
export type NewArtifact = typeof artifacts.$inferInsert;
