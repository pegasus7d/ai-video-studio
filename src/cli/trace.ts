import type { Db } from "@core/db/client.ts";
import type { Artifact, StageRun } from "@core/db/schema.ts";
import { artifactsUsedBy, byId, latestRun, listRun, stageRunsFor } from "@core/manifest.ts";

/**
 * Reads the manifest back (ADR 0010: the trace IS the manifest, and `--json` is an
 * export, never a source). Every column here is one the resume logic also reads, so the
 * two cannot drift — a trace that disagreed with resume would break resume.
 */
export interface TraceOptions {
  readonly runId?: string;
  readonly projectId?: string;
  readonly stage?: string;
  readonly unitId?: string;
  readonly failedOnly?: boolean;
  readonly json?: boolean;
}

export function trace(db: Db, opts: TraceOptions): { text: string; found: boolean } {
  const runId = opts.runId ?? latestRun(db, opts.projectId);
  if (runId === undefined) return { text: "no runs recorded yet\n", found: false };

  // What the run USED, not what it happened to create. Filtering artifacts by runId
  // omits everything reused from an earlier run, so a resumed run reported "image: 4
  // units" for a video with 8 shots. Falls back for runs recorded before this existed.
  const used = artifactsUsedBy(db, runId);
  let rows: Array<Artifact & { reused?: boolean }> =
    used.length > 0 ? used : listRun(db, runId);
  if (opts.stage !== undefined) rows = rows.filter((r) => r.stage === opts.stage);
  if (opts.unitId !== undefined) rows = rows.filter((r) => r.unitId === opts.unitId);
  if (opts.failedOnly === true) rows = rows.filter((r) => r.status === "error");

  if (opts.json === true) return { text: `${JSON.stringify(rows, null, 2)}\n`, found: rows.length > 0 };
  if (rows.length === 0) return { text: `run ${runId}: nothing matches\n`, found: false };

  // A single unit is the debugging case: show everything, including lineage.
  if (opts.unitId !== undefined) return { text: detail(db, rows), found: true };

  // The stage timings must honour the same filter, or a --stage view seeds empty rows
  // for every other stage and reports providers the filter was meant to exclude.
  const stages = stageRunsFor(db, runId)
    .filter((st) => opts.stage === undefined || st.stage === opts.stage);
  return { text: summary(runId, rows, stages), found: true };
}

function summary(
  runId: string,
  rows: ReadonlyArray<Artifact & { reused?: boolean }>,
  stages: ReadonlyArray<StageRun>,
): string {
  const out: string[] = [`run ${runId}`, ""];
  const byStage = new Map<string, Array<Artifact & { reused?: boolean }>>();
  // Seed in execution order: run_artifacts is keyed on (runId, artifactId), so iterating
  // it yields stages in hash order, which reads as alphabetical noise.
  for (const s of stages) byStage.set(s.stage, []);
  for (const r of rows) byStage.set(r.stage, [...(byStage.get(r.stage) ?? []), r]);
  const timing = new Map(stages.map((s) => [s.stage, s]));

  let total = 0;
  out.push("  stage     units  new  reused  err       ms  provider");
  for (const [stage, group] of byStage) {
    // Prefer the stage's own wall clock: it includes lease waits and reused units,
    // which summing per-artifact durations cannot see.
    const recorded = timing.get(stage);
    const ms = recorded?.durationMs ?? group.reduce((t, r) => t + r.durationMs, 0);
    total += ms;
    const errors = group.filter((r) => r.status === "error").length;
    const reused = group.filter((r) => r.reused === true).length;
    out.push(
      `  ${stage.padEnd(9)} ${String(group.length).padStart(5)} ` +
        `${String(group.length - reused).padStart(4)} ${String(reused).padStart(7)} ` +
        `${String(errors).padStart(4)} ${String(ms).padStart(8)}  ` +
        `${recorded?.providerId ?? group[0]?.providerId ?? "-"}`,
    );
  }
  out.push("", `  total ${total} ms across ${rows.length} units`);

  const failed = rows.filter((r) => r.status === "error");
  if (failed.length > 0) {
    out.push("", "  failures:");
    for (const f of failed) out.push(`    ${f.stage}/${f.unitId}: ${f.error ?? "(no message)"}`);
  }
  out.push("", `  one unit: avs trace --unit <unitId>     raw: avs trace --json`);
  return `${out.join("\n")}\n`;
}

function detail(db: Db, rows: ReadonlyArray<Artifact & { reused?: boolean }>): string {
  const out: string[] = [];
  for (const r of rows) {
    out.push(
      `${r.stage}/${r.unitId}  [${r.status}]`,
      `  artifact     ${r.id}`,
      `  provider     ${r.providerId} v${r.providerVersion}`,
      `  inputHash    ${r.inputHash}`,
      `  paramsHash   ${r.paramsHash}`,
      `  seed         ${r.seed}`,
      `  duration     ${r.durationMs} ms`,
      `  paths        ${r.paths.length === 0 ? "(none)" : r.paths.join("\n               ")}`,
      `  out          ${JSON.stringify(r.out)?.slice(0, 300) ?? "null"}`,
    );
    if (r.error !== null) out.push(`  error        ${r.error}`);

    // Lineage is the point: an artifact id IS the content hash of its input, so walking
    // parents shows exactly which upstream units this one was built from.
    out.push(`  parents      ${r.parents.length === 0 ? "(root)" : ""}`);
    for (const parentId of r.parents) {
      const p = byId(db, parentId);
      out.push(`    ${p === undefined ? `${parentId} (missing)` : `${p.stage}/${p.unitId}  ${p.providerId}`}`);
    }
    out.push("");
  }
  return out.join("\n");
}
