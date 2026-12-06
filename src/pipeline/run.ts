import { join } from "node:path";
import type { Db } from "@core/db/client.ts";
import type { Artifact } from "@core/db/schema.ts";
import { hashJson } from "@core/hash.ts";
import { find, isFresh, outOf, put, type ArtifactIdentity } from "@core/manifest.ts";
import { assertRegistryIsSound, allStages, providersFor } from "@core/registry.ts";
import type { RunContext } from "@core/run-context.ts";
import type { Stage } from "@core/stage.ts";
import type { StageIn, StageKind, StageOut } from "@core/stage-kinds.ts";
import type { Provider, UnitResult, WorkUnit } from "@core/provider.ts";
import { paramsFor, routeFor } from "@core/config/load.ts";
import type { Format, Profile } from "@core/config/profile.schema.ts";
import { topoSort } from "@pipeline/topo.ts";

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

/**
 * A stage's work, with its provider's params already bound. Binding happens inside a
 * generic function so the existential params type never escapes — which is why this file
 * needs no narrowing cast of its own (the only sanctioned one is in core/registry.ts).
 */
interface Runner<K extends StageKind> {
  readonly id: string;
  readonly version: string;
  readonly paramsHash: string;
  run(
    units: ReadonlyArray<WorkUnit<StageIn<K>>>,
    ctx: RunContext,
  ): AsyncIterable<UnitResult<StageOut<K>>>;
}

export async function runPipeline(opts: RunOptions): Promise<RunResult> {
  assertRegistryIsSound();

  const emit = opts.onEvent ?? (() => {});
  const produced = new Map<string, Artifact[]>();
  const failed: RunFailure[] = [];

  let current = "-";
  const ctx: RunContext = {
    runId: opts.runId,
    projectId: opts.projectId,
    formatId: opts.format.id,
    workDir: opts.workDir,
    artifactsDir: opts.artifactsDir,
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
    const runner = resolve(stage, opts.profile);
    if (runner === undefined) {
      emit({ kind: "stage:skip", stage: stage.kind, reason: "routed to none or unrouted" });
      continue;
    }

    const upstream = stage.upstream.flatMap((k) => produced.get(k) ?? []);
    const units = await stage.plan(upstream, ctx);

    const identityOf = (u: WorkUnit<StageIn<StageKind>>): ArtifactIdentity => ({
      projectId: opts.projectId, formatId: opts.format.id, stage: stage.kind, unitId: u.unitId,
      inputHash: u.inputHash, providerId: runner.id, providerVersion: runner.version,
      paramsHash: runner.paramsHash, seed: u.seed,
    });

    const pending: WorkUnit<StageIn<StageKind>>[] = [];
    const rows: Artifact[] = [];
    for (const u of units) {
      const identity = identityOf(u);
      const cached = isFresh(opts.db, identity) ? find(opts.db, identity) : undefined;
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

    const byId = new Map(pending.map((u) => [u.unitId, u]));
    let started = Date.now();
    for await (const result of runner.run(pending, ctx)) {
      const source = byId.get(result.unitId);
      if (source === undefined) continue;
      const row = persist(opts, identityOf(source), upstream, result, Date.now() - started);
      started = Date.now();
      if (result.ok) {
        rows.push(row);
        emit({ kind: "unit:done", stage: stage.kind, unitId: result.unitId, reused: false });
      } else {
        failed.push({ stage: stage.kind, unitId: result.unitId, error: result.error });
        emit({ kind: "unit:error", stage: stage.kind, unitId: result.unitId, error: result.error });
      }
    }

    if (failed.length > 0) break; // downstream has nothing coherent to plan from
    produced.set(stage.kind, rows);

    if (stage.reduce !== undefined) {
      // Re-parsed through the stage's CURRENT out schema rather than trusting the row
      // (ADR 0008) — which also makes this type-safe without a cast.
      await stage.reduce(
        rows.map((r) => ({
          unitId: r.unitId, ok: true as const, paths: r.paths, out: outOf(r, stage.io.out),
        })),
        ctx,
      );
    }
  }

  return { artifacts: produced, failed };
}

function resolve<K extends StageKind>(stage: Stage<K>, profile: Profile): Runner<K> | undefined {
  if (stage.pure === true) {
    const run = stage.run;
    if (run === undefined) throw new Error(`pure stage ${stage.kind} declares no run()`);
    return {
      id: `pure:${stage.kind}`, version: "1.0.0", paramsHash: hashJson({}),
      run: (units, ctx) => run.call(stage, units, ctx),
    };
  }

  const id = routeFor(profile, stage.kind);
  if (id === undefined || id === "none") return undefined;

  const provider = providersFor(stage.kind).find((p) => p.meta.id === id);
  if (provider === undefined) {
    throw new Error(`profile routes ${stage.kind} to ${id}, which is not a registered ${stage.kind} provider`);
  }
  return bind(provider, paramsFor(profile, id));
}

/** Generic in P, so the provider's params type is captured here and never leaks out. */
function bind<K extends StageKind, P>(provider: Provider<K, P>, raw: unknown): Runner<K> {
  const params = provider.params.parse(raw);
  return {
    id: provider.meta.id,
    version: provider.meta.version,
    paramsHash: hashJson(params),
    run: (units, ctx) => provider.run(units, params, ctx),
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
