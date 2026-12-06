import type { Db } from "@core/db/client.ts";
import type { Artifact } from "@core/db/schema.ts";
import { byId, latestRun, listRun } from "@core/manifest.ts";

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

  let rows = listRun(db, runId);
  if (opts.stage !== undefined) rows = rows.filter((r) => r.stage === opts.stage);
  if (opts.unitId !== undefined) rows = rows.filter((r) => r.unitId === opts.unitId);
  if (opts.failedOnly === true) rows = rows.filter((r) => r.status === "error");

  if (opts.json === true) return { text: `${JSON.stringify(rows, null, 2)}\n`, found: rows.length > 0 };
  if (rows.length === 0) return { text: `run ${runId}: nothing matches\n`, found: false };

  // A single unit is the debugging case: show everything, including lineage.
  if (opts.unitId !== undefined) return { text: detail(db, rows), found: true };
  return { text: summary(runId, rows), found: true };
}

function summary(runId: string, rows: ReadonlyArray<Artifact>): string {
  const out: string[] = [`run ${runId}`, ""];
  const byStage = new Map<string, Artifact[]>();
  for (const r of rows) byStage.set(r.stage, [...(byStage.get(r.stage) ?? []), r]);

  let total = 0;
  out.push("  stage     units  ok  err      ms  provider");
  for (const [stage, group] of byStage) {
    const ms = group.reduce((t, r) => t + r.durationMs, 0);
    total += ms;
    const errors = group.filter((r) => r.status === "error").length;
    out.push(
      `  ${stage.padEnd(9)} ${String(group.length).padStart(5)} ` +
        `${String(group.length - errors).padStart(3)} ${String(errors).padStart(3)} ` +
        `${String(ms).padStart(7)}  ${group[0]?.providerId ?? "-"}`,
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

function detail(db: Db, rows: ReadonlyArray<Artifact>): string {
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
