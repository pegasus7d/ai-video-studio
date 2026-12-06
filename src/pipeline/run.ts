import { join } from "node:path";
import type { Db } from "@core/db/client.ts";
import type { Artifact } from "@core/db/schema.ts";
import { find, isFresh, outOf, put, type ArtifactIdentity } from "@core/manifest.ts";
import { assertRegistryIsSound, allStages, providersFor } from "@core/registry.ts";
import type { RunContext } from "@core/run-context.ts";
import type { StageIn, StageKind } from "@core/stage-kinds.ts";
import type { UnitResult, WorkUnit } from "@core/provider.ts";
import type { Format, Profile } from "@core/config/profile.schema.ts";
import { topoSort } from "@pipeline/topo.ts";
import { resolveChain } from "@pipeline/resolve.ts";
import { Governor } from "@core/governor.ts";

export interface RunOptions {
  readonly db: Db;
  readonly profile: Profile;
  readonly format: Format;
  readonly projectId: string;
  readonly runId: string;
  readonly workDir: string;
  /** Shared across runs of this project; survives `rm -rf runs/`. */
  readonly artifactsDir: string;
  readonly seed: number;
  readonly topic: string;
  readonly targetMinutes: number;
  readonly signal?: AbortSignal;
  readonly onEvent?: (e: RunEvent) => void;
}

export type RunEvent =
  | { kind: "stage:start"; stage: string; units: number; reused: number; providerId: string }
  | { kind: "unit:done"; stage: string; unitId: string; reused: boolean }
  | { kind: "unit:error"; stage: string; unitId: string; error: string }
  | { kind: "stage:note"; stage: string; unitId: string; message: string }
  | { kind: "stage:skip"; stage: string; reason: string };

export interface RunFailure { readonly stage: string; readonly unitId: string; readonly error: string }

export interface RunResult {
  readonly artifacts: ReadonlyMap<string, ReadonlyArray<Artifact>>;
  readonly failed: ReadonlyArray<RunFailure>;
}

export async function runPipeline(opts: RunOptions): Promise<RunResult> {
  assertRegistryIsSound();

  const emit = opts.onEvent ?? (() => {});
  const governor = new Governor();
  const produced = new Map<string, Artifact[]>();
  const failed: RunFailure[] = [];

  let current = "-";
  const ctx: RunContext = {
    runId: opts.runId,
    projectId: opts.projectId,
    formatId: opts.format.id,
    workDir: opts.workDir,
    artifactsDir: opts.artifactsDir,
    // Replaced per stage below, once the provider is known.
    artifactPath: (stage, unitId, inputHash, ext) =>
      join(opts.artifactsDir, stage, `${unitId}-${inputHash.slice(0, 12)}.${ext}`),
    seed: opts.seed,
    signal: opts.signal ?? new AbortController().signal,
    request: { topic: opts.topic, targetMinutes: opts.targetMinutes, canvas: opts.format.canvas },
    providersFor,
    report: (unitId, message) => emit({ kind: "stage:note", stage: current, unitId, message }),
  };

  for (const stage of topoSort(allStages())) {
    current = stage.kind;
    const chain = resolveChain(stage, opts.profile);
    if (chain.length === 0) {
      emit({ kind: "stage:skip", stage: stage.kind, reason: "routed to none or unrouted" });
      continue;
    }

    const upstream = stage.upstream.flatMap((k) => produced.get(k) ?? []);
    const rows: Artifact[] = [];
    // Units not yet satisfied. Each provider in the chain gets a pass at what is left.
    let outstanding = await stage.plan(upstream, { ...ctx, ...pathsFor(opts, chain[0]!.id) });
    let lastError: string | undefined;

    for (const runner of chain) {
      if (outstanding.length === 0) break;
      const stageCtx: RunContext = { ...ctx, ...pathsFor(opts, runner.id) };

      const available = await runner.isAvailable();
      if (!available.ok) {
        lastError = `${runner.id}: ${available.reason}`;
        emit({ kind: "stage:note", stage: stage.kind, unitId: "-", message: `skipping ${lastError}` });
        continue;
      }

      const identityOf = (u: WorkUnit<StageIn<StageKind>>): ArtifactIdentity => ({
        projectId: opts.projectId, formatId: opts.format.id, stage: stage.kind,
        unitId: u.unitId, inputHash: u.inputHash, providerId: runner.id,
        providerVersion: runner.version, paramsHash: runner.paramsHash, seed: u.seed,
      });

      const pending: WorkUnit<StageIn<StageKind>>[] = [];
      for (const u of outstanding) {
        const cached = isFresh(opts.db, identityOf(u)) ? find(opts.db, identityOf(u)) : undefined;
        if (cached === undefined) pending.push(u);
        else {
          rows.push(cached);
          emit({ kind: "unit:done", stage: stage.kind, unitId: u.unitId, reused: true });
        }
      }

      emit({
        kind: "stage:start", stage: stage.kind,
        units: pending.length, reused: rows.length, providerId: runner.id,
      });
      if (pending.length === 0) { outstanding = []; break; }

      // Fallback is a SECOND PASS over what failed, never inline per unit: swapping
      // models per unit is forbidden by the memory budget (ADR 0004).
      const retry: WorkUnit<StageIn<StageKind>>[] = [];
      const byId = new Map(pending.map((u) => [u.unitId, u]));
      await governor.lease(runner.meta, async () => {
        let started = Date.now();
        for await (const result of runner.run(pending, stageCtx)) {
          const source = byId.get(result.unitId);
          if (source === undefined) continue;
          const row = persist(opts, identityOf(source), upstream, result, Date.now() - started);
          started = Date.now();
          if (result.ok) {
            rows.push(row);
            emit({ kind: "unit:done", stage: stage.kind, unitId: result.unitId, reused: false });
          } else {
            lastError = result.error;
            retry.push(source);
            emit({ kind: "unit:error", stage: stage.kind, unitId: result.unitId, error: result.error });
          }
        }
      }, runner.hooks(stageCtx));

      outstanding = retry;
    }

    for (const u of outstanding) {
      failed.push({ stage: stage.kind, unitId: u.unitId, error: lastError ?? "no provider in the chain could run it" });
    }
    if (failed.length > 0) break; // downstream has nothing coherent to plan from
    produced.set(stage.kind, rows);

    if (stage.reduce !== undefined) {
      await stage.reduce(
        rows.map((r) => ({
          unitId: r.unitId, ok: true as const, paths: r.paths, out: outOf(r, stage.io.out),
        })),
        { ...ctx, ...pathsFor(opts, chain[0]!.id) },
      );
    }
  }

  return { artifacts: produced, failed };
}

/** Artifact paths are scoped to the producing provider, so two providers in one chain
 *  cannot overwrite each other's output for the same unit. */
function pathsFor(opts: RunOptions, providerId: string): Pick<RunContext, "artifactPath"> {
  const slug = providerId.replace(/\//gu, "-");
  return {
    artifactPath: (stage, unitId, inputHash, ext) =>
      join(opts.artifactsDir, stage, slug, `${unitId}-${inputHash.slice(0, 12)}.${ext}`),
  };
}

function persist(
  opts: RunOptions, identity: ArtifactIdentity, upstream: ReadonlyArray<Artifact>,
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
