import { sql } from "drizzle-orm";
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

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

/**
 * Every artifact a run USED, produced or reused.
 *
 * `artifacts.runId` records only which run first created a row, so a resumed run's
 * trace shows the handful of units it recomputed and silently omits everything it
 * reused — reporting "image: 4 units" for a video with 8 shots. This table is what a
 * run actually consumed.
 */
export const runArtifacts = sqliteTable(
  "run_artifacts",
  {
    runId: text("run_id").notNull(),
    artifactId: text("artifact_id").notNull(),
    stage: text("stage").notNull(),
    unitId: text("unit_id").notNull(),
    /** False when this run produced it, true when it came from the manifest. */
    reused: integer("reused", { mode: "boolean" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.runId, t.artifactId] }),
    index("run_artifacts_run").on(t.runId, t.stage),
  ],
);

/** One row per stage per run: what was planned, reused, produced and how long it took. */
export const stageRuns = sqliteTable(
  "stage_runs",
  {
    runId: text("run_id").notNull(),
    stage: text("stage").notNull(),
    /**
     * Position in the topo order, 0-based. Execution order must NOT be derived from
     * `startedAt`: mock stages finish inside a millisecond, so two stages routinely
     * share a timestamp and the tie breaks arbitrarily — which showed up as a flaky
     * test reporting `beats` before `script`.
     */
    // Defaulted so the migration can add it to a table that already has rows: SQLite
    // refuses ADD COLUMN NOT NULL without a default unless the table is empty, and
    // every test used a fresh database, so nothing caught it until a real one did.
    seq: integer("seq").notNull().default(0),
    /** The provider that ended up doing the work — the last one tried in the chain. */
    providerId: text("provider_id").notNull(),
    planned: integer("planned").notNull(),
    reused: integer("reused").notNull(),
    produced: integer("produced").notNull(),
    failed: integer("failed").notNull(),
    /** Wall clock for the stage, including waiting on a Governor lease. */
    durationMs: integer("duration_ms").notNull(),
    startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.runId, t.stage] })],
);

export type RunArtifact = typeof runArtifacts.$inferSelect;
export type StageRun = typeof stageRuns.$inferSelect;

/**
 * What a run was ASKED for.
 *
 * ADR 0010: if it is not a column, it is not recorded. The topic, the source notes and
 * the target length are hashed into a unit's inputHash but were stored nowhere, so
 * nothing could reconstruct a run — `avs redo` could not replay one, and neither could
 * a person reading the manifest six months later.
 */
export const runs = sqliteTable("runs", {
  runId: text("run_id").primaryKey(),
  projectId: text("project_id").notNull(),
  profileId: text("profile_id").notNull(),
  formatId: text("format_id").notNull(),
  topic: text("topic").notNull(),
  sources: text("sources").notNull().default(""),
  /**
   * Where this run's fixtures were, so `avs redo` can reproduce the params `avs run`
   * injected. Without it a redo recomputed `script` on identical input because the
   * fixture provider's params differed.
   */
  fixtureDir: text("fixture_dir").notNull().default(""),
  /** The folded edit document this run rendered. "{}" for a clean render. */
  edits: text("edits").notNull().default("{}"),
  /**
   * The run this one re-rendered, and the edit node it rendered at. A re-render was
   * otherwise a run with no past: its edits were recorded, not where they came from.
   * "" for a run made from a topic.
   */
  fromRun: text("from_run").notNull().default(""),
  fromNode: text("from_node").notNull().default(""),
  /** The animate level this run rendered at (ADR 0027), so a re-render keeps it. "" before it existed. */
  animate: text("animate").notNull().default(""),
  targetMinutes: real("target_minutes").notNull(),
  seed: integer("seed").notNull(),
  startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
});

export type Run = typeof runs.$inferSelect;

/**
 * Every LLM exchange: the prompt sent and the response that came back.
 *
 * The script provider makes roughly a dozen calls per run — outline, draft, critique,
 * revise, grounding revise — and none of it was recorded. Asking "why did it name the
 * wrong director" meant re-running and hoping it reproduced. ADR 0010's rule applies:
 * anything needed to debug a unit must be a column, not a log line that scrolls past.
 *
 * Prompts are large, so this is the one table expected to dominate the database.
 * `avs trace --llm` reads it; nothing in the pipeline depends on it, so it can be
 * pruned without affecting resume.
 */
export const llmCalls = sqliteTable(
  "llm_calls",
  {
    id: text("id").primaryKey(),
    runId: text("run_id").notNull(),
    stage: text("stage").notNull(),
    unitId: text("unit_id").notNull(),
    providerId: text("provider_id").notNull(),
    model: text("model").notNull(),
    /** Which step in the provider's loop: outline, section, critique, revise, ground. */
    purpose: text("purpose").notNull(),
    seq: integer("seq").notNull(),
    system: text("system"),
    /**
     * Of the system text alone: which INSTRUCTION produced this video.
     *
     * Comparing two runs meant reading paragraphs, and the only question worth
     * asking of a prompt is whether it is the same one. Three wordings of a single
     * instruction scored 30%, 15% and 85% on one corpus; a project that cannot say
     * which wording a video came from cannot learn from its own runs.
     */
    instructionHash: text("instruction_hash"),
    /** Of both halves: the exact bytes sent. */
    promptHash: text("prompt_hash"),
    prompt: text("prompt").notNull(),
    response: text("response").notNull(),
    durationMs: integer("duration_ms").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("llm_calls_run").on(t.runId, t.stage, t.unitId)],
);

export type LlmCall = typeof llmCalls.$inferSelect;
