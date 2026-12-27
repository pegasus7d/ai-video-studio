import type { Db } from "@core/db/client.ts";
import type { Artifact } from "@core/db/schema.ts";
import { find, isFresh, linkRunArtifact, outOf, putRun, putStageRun, type ArtifactIdentity } from "@core/manifest.ts";
import { assertRegistryIsSound, allStages } from "@core/registry.ts";
import type { RunContext } from "@core/run-context.ts";
import type { StageIn, StageKind } from "@core/stage-kinds.ts";
import type { WorkUnit } from "@core/provider.ts";
import type { AnimateLevel, Format, Profile } from "@core/config/profile.schema.ts";
import type { Edits } from "@core/edits.ts";
import { topoSort } from "@pipeline/topo.ts";
import { makeContext } from "@pipeline/context.ts";
import { pathsFor, persist } from "@pipeline/persist.ts";
import { resolveChain } from "@pipeline/resolve.ts";
import { chainFor, inputsOf } from "@core/config/load.ts";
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
  readonly sources?: string;
  /** Folded edits for this run; absent means a clean render. */
  readonly edits?: Edits;
  /** `--animate` over the profile's level (ADR 0027); recorded on the run so a re-render keeps it. */ readonly animate?: AnimateLevel;
  /** Where the fixtures came from, recorded so a redo reproduces the same params. */
  readonly fixtureDir?: string;
  /** A re-render's parent run and the edit node it rendered at (runs.from_run/from_node). */
  readonly fromRun?: string; readonly fromNode?: string;
  readonly signal?: AbortSignal;
  readonly onEvent?: (e: RunEvent) => void;
  /**
   * Stages to recompute even when the manifest says they are fresh. `avs redo` uses it
   * to re-run one stage against frozen upstream instead of paying for a whole render.
   */
  readonly force?: ReadonlyArray<string>;
  /** Recorded with the run so it can be replayed; defaults to the profile's own id. */
  readonly profileId?: string;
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
  let [current, currentProvider] = ["-", "-"];
  const ctx = makeContext(opts, {
    stage: () => current,
    provider: () => currentProvider,
    note: (stage, unitId, message) => emit({ kind: "stage:note", stage, unitId, message }),
  });

  putRun(opts.db, {
    runId: opts.runId, projectId: opts.projectId,
    profileId: opts.profileId ?? opts.profile.id, formatId: opts.format.id,
    topic: opts.topic, sources: opts.sources ?? "",
    targetMinutes: opts.targetMinutes, seed: opts.seed,
    // Recorded so `avs redo` can reproduce this run exactly: the fixture dir (`avs run` injects
    // it into the fixture provider's params) and the edits (a rendered edit must be replayable).
    fixtureDir: opts.fixtureDir ?? "",
    edits: JSON.stringify(opts.edits ?? {}), animate: ctx.request.animate, fromRun: opts.fromRun ?? "", fromNode: opts.fromNode ?? "",
    startedAt: new Date(),
  });

  for (const [seq, stage] of topoSort(allStages()).entries()) {
    current = stage.kind;
    const chain = resolveChain(stage, opts.profile);
    if (chain.length === 0) {
      emit({ kind: "stage:skip", stage: stage.kind, reason: "routed to none or unrouted" });
      continue;
    }

    const upstream = inputsOf(opts.profile, stage).flatMap((k) => produced.get(k) ?? []);
    const rows: Artifact[] = [];
    const stageStarted = Date.now();
    let [plannedCount, reusedCount] = [0, 0];
    let lastProvider = chain[0]?.id ?? "-";
    // Units not yet satisfied. Each provider in the chain gets a pass at what is left.
    let outstanding = await stage.plan(upstream, { ...ctx, ...pathsFor(opts, chain[0]!.id) });
    let lastError: string | undefined;

    for (const runner of chain) {
      if (outstanding.length === 0) break;
      plannedCount = Math.max(plannedCount, outstanding.length + rows.length);
      lastProvider = currentProvider = runner.id;
      const stageCtx: RunContext = { ...ctx, ...pathsFor(opts, runner.id) };

      const available = await runner.isAvailable();
      if (!available.ok) {
        lastError = `${runner.id}: ${available.reason}`;
        emit({ kind: "stage:note", stage: stage.kind, unitId: "-", message: `skipping ${lastError}` }); continue;
      }

      const identityOf = (u: WorkUnit<StageIn<StageKind>>): ArtifactIdentity => ({
        projectId: opts.projectId, formatId: opts.format.id, stage: stage.kind,
        unitId: u.unitId, inputHash: u.inputHash, providerId: runner.id,
        providerVersion: runner.version, paramsHash: runner.paramsHash, seed: u.seed,
      });

      const pending: WorkUnit<StageIn<StageKind>>[] = [];
      for (const u of outstanding) {
        const forced = opts.force?.includes(stage.kind) === true;
        const cached = !forced && isFresh(opts.db, identityOf(u))
          ? find(opts.db, identityOf(u))
          : undefined;
        if (cached === undefined) pending.push(u);
        else {
          rows.push(cached);
          reusedCount++;
          linkRunArtifact(opts.db, opts.runId, cached, true);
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
      // One note per reason: a voice passing on all 200 lines of an English film is one fact.
      const passedOn = new Set<string>();
      await governor.lease(runner.meta, async () => {
        let started = Date.now();
        for await (const result of runner.run(pending, stageCtx)) {
          const source = byId.get(result.unitId);
          if (source === undefined) continue;
          if (!result.ok && result.declined === true) {
            [lastError, started] = [result.error, Date.now()]; retry.push(source);
            if (!passedOn.has(result.error)) { emit({ kind: "stage:note", stage: stage.kind, unitId: result.unitId, message: `${runner.id} passed it on: ${result.error}` }); passedOn.add(result.error); }
            continue;
          }
          const row = persist(opts, identityOf(source), upstream, result, Date.now() - started);
          started = Date.now();
          if (result.ok) {
            rows.push(row);
            linkRunArtifact(opts.db, opts.runId, row, false);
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

    putStageRun(opts.db, {
      runId: opts.runId, stage: stage.kind, seq, providerId: lastProvider,
      planned: plannedCount, reused: reusedCount,
      produced: rows.length - reusedCount, failed: outstanding.length,
      durationMs: Date.now() - stageStarted, startedAt: new Date(stageStarted),
    });

    // ADR 0014: a chain ending in `none` ships without what it could not make.
    const without = outstanding.length > 0 && chainFor(opts.profile, stage.kind).includes("none");
    if (without) emit({ kind: "stage:note", stage: stage.kind, unitId: "-", message: `shipping without ${outstanding.length} unit(s): ${lastError ?? "no provider could run them"}` });
    for (const u of without ? [] : outstanding) {
      failed.push({ stage: stage.kind, unitId: u.unitId, error: lastError ?? "no provider in the chain could run it" });
    }
    if (failed.length > 0) break; // downstream has nothing coherent to plan from
    produced.set(stage.kind, rows);

    if (stage.reduce !== undefined) {
      await stage.reduce(rows.map((r) => ({ unitId: r.unitId, ok: true as const, paths: r.paths, out: outOf(r, stage.io.out) })),
        { ...ctx, ...pathsFor(opts, chain[0]!.id) });
    }
  }

  await governor.settle(); // a run that throws leaves it to Ollama's own keep-alive
  return { artifacts: produced, failed };
}
