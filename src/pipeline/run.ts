import type { Artifact } from "@core/db/schema.ts";
import { find, isFresh, linkRunArtifact, outOf, putRun, putStageRun, type ArtifactIdentity } from "@core/manifest.ts";
import { assertRegistryIsSound } from "@core/registry.ts";
import { orderNodes } from "@core/recipe-nodes.ts";
import type { RunContext } from "@core/run-context.ts";
import type { StageIn, StageKind } from "@core/stage-kinds.ts";
import type { WorkUnit } from "@core/provider.ts";
import { makeContext } from "@pipeline/context.ts";
import { freeze, refusal, toolGone } from "@pipeline/frozen.ts";
import { feed, named } from "@pipeline/nodes.ts";
import { pathsFor, persist } from "@pipeline/persist.ts";
import type { RunFailure, RunOptions, RunResult } from "@pipeline/run-options.ts";
import { resolveChain } from "@pipeline/resolve.ts";
import { Governor } from "@core/governor.ts";

export type { RunEvent, RunFailure, RunOptions, RunResult } from "@pipeline/run-options.ts";

export async function runPipeline(opts: RunOptions): Promise<RunResult> {
  assertRegistryIsSound();
  const emit = opts.onEvent ?? (() => {});
  const governor = new Governor();
  const produced = new Map<string, Artifact[]>();
  const fed = new Map<string, Artifact[]>();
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

  const { fromRun, force } = opts;
  // A redo: what is above its stage comes from the run it redoes, and nothing is paid for but that stage.
  const redo = fromRun === undefined || fromRun === "" || force === undefined ? undefined : { fromRun, split: freeze({ ...opts, fromRun, force }) };

  // ADR 0049: the run walks nodes. A node named for its kind is the stage it always was; `at` is what the run is kept by.
  for (const [seq, node] of orderNodes(opts.profile).entries()) {
    const [stage, at] = [node.stage, node.id];
    current = at;
    const chain = resolveChain(stage, opts.profile, node);
    const orphaned = chain.length === 0 && redo !== undefined && !node.added && toolGone(opts.db, redo.fromRun, stage.kind);
    if (chain.length === 0 && !orphaned) {
      emit({ kind: "stage:skip", stage: at, reason: "routed to none or unrouted" });
      continue;
    }

    const upstream = feed(opts.profile, node, produced, fed);
    fed.set(at, upstream);
    const rows: Artifact[] = [];
    const stageStarted = Date.now();
    let [plannedCount, reusedCount] = [0, 0];
    let lastProvider = chain[0]?.id ?? "-";
    // Units not yet satisfied. Each provider in the chain gets a pass at what is left.
    const planCtx: RunContext = { ...ctx, ...pathsFor(opts, lastProvider) };
    // ponytail: a redo freezes by kind, so an added node is planned fresh and the cache decides; freeze by node when a redo of one is wanted.
    const { kept, left } = redo === undefined || node.added ? { kept: [], left: named(node, await stage.plan(upstream, planCtx)) }
      : await redo.split(stage, upstream, planCtx, chain.some((r) => r.paid));
    let outstanding = orphaned ? [] : left; // nothing can make another
    let [lastError, refused]: [string | undefined, boolean] = [undefined, false];
    const reuse = (row: Artifact): void => {
      rows.push(row);
      reusedCount++;
      linkRunArtifact(opts.db, opts.runId, row, true, at);
      emit({ kind: "unit:done", stage: at, unitId: row.unitId, reused: true });
    };
    kept.forEach(reuse);
    if (kept.length > 0 && outstanding.length === 0) {
      [plannedCount, lastProvider] = [kept.length, kept[0]!.providerId];
      emit({ kind: "stage:start", stage: at, units: 0, reused: kept.length, providerId: lastProvider });
    }

    for (const runner of chain) {
      if (outstanding.length === 0) break;
      plannedCount = Math.max(plannedCount, outstanding.length + rows.length);
      lastProvider = currentProvider = runner.id;
      const stageCtx: RunContext = { ...ctx, ...pathsFor(opts, runner.id) };

      const available = await runner.isAvailable();
      if (!available.ok) {
        lastError = `${runner.id}: ${available.reason}`;
        emit({ kind: "stage:note", stage: at, unitId: "-", message: `skipping ${lastError}` }); continue;
      }

      const identityOf = (u: WorkUnit<StageIn<StageKind>>): ArtifactIdentity => ({
        projectId: opts.projectId, formatId: opts.format.id, stage: stage.kind,
        unitId: u.unitId, inputHash: u.inputHash, providerId: runner.id,
        providerVersion: runner.version, paramsHash: runner.paramsHash, seed: u.seed,
      });

      const pending: WorkUnit<StageIn<StageKind>>[] = [];
      for (const u of outstanding) {
        const forced = opts.force?.includes(at) === true;
        const cached = !forced && isFresh(opts.db, identityOf(u))
          ? find(opts.db, identityOf(u))
          : undefined;
        if (cached === undefined) pending.push(u);
        else reuse(cached);
      }

      if (redo !== undefined && runner.paid && pending.length > 0 && force?.includes(at) !== true) {
        [lastError, refused, outstanding] = [refusal(stage.kind, pending, runner.id, redo.fromRun), true, pending];
        break;
      }

      emit({
        kind: "stage:start", stage: at,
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
            if (!passedOn.has(result.error)) { emit({ kind: "stage:note", stage: at, unitId: result.unitId, message: `${runner.id} passed it on: ${result.error}` }); passedOn.add(result.error); }
            continue;
          }
          const row = persist(opts, identityOf(source), upstream, result, Date.now() - started);
          started = Date.now();
          if (result.ok) {
            rows.push(row);
            linkRunArtifact(opts.db, opts.runId, row, false, at);
            emit({ kind: "unit:done", stage: at, unitId: result.unitId, reused: false });
          } else {
            lastError = result.error;
            retry.push(source);
            emit({ kind: "unit:error", stage: at, unitId: result.unitId, error: result.error });
          }
        }
      }, runner.hooks(stageCtx));

      outstanding = retry;
    }

    putStageRun(opts.db, {
      runId: opts.runId, stage: at, seq, providerId: lastProvider,
      planned: plannedCount, reused: reusedCount,
      produced: rows.length - reusedCount, failed: outstanding.length,
      durationMs: Date.now() - stageStarted, startedAt: new Date(stageStarted),
    });

    // ADR 0014: a chain ending in `none` ships without what it could not make.
    const without = !refused && outstanding.length > 0 && node.tools.includes("none");
    if (without) emit({ kind: "stage:note", stage: at, unitId: "-", message: `shipping without ${outstanding.length} unit(s): ${lastError ?? "no provider could run them"}` });
    for (const u of without ? [] : refused ? outstanding.slice(0, 1) : outstanding) {
      failed.push({ stage: at, unitId: u.unitId, error: lastError ?? "no provider in the chain could run it" });
    }
    if (failed.length > 0) break; // downstream has nothing coherent to plan from
    produced.set(at, rows);

    if (stage.reduce !== undefined) {
      await stage.reduce(rows.map((r) => ({ unitId: r.unitId, ok: true as const, paths: r.paths, out: outOf(r, stage.io.out) })),
        planCtx);
    }
  }

  await governor.settle(); // a run that throws leaves it to Ollama's own keep-alive
  return { artifacts: produced, failed };
}
