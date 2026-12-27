import type { Db } from "@core/db/client.ts";
import type { Artifact } from "@core/db/schema.ts";
import { existsSync } from "node:fs";
import { artifactsUsedBy, runById, stageRunsFor } from "@core/manifest.ts";
import { chainFor, inputsOf } from "@core/config/load.ts";
import type { Profile } from "@core/config/profile.schema.ts";
import { Edits } from "@core/edits.ts";
import { hashJson } from "@core/hash.ts";
import { providersFor } from "@core/registry.ts";
import type { RunContext } from "@core/run-context.ts";
import type { Stage } from "@core/stage.ts";
import type { StageIn, StageKind } from "@core/stage-kinds.ts";
import type { WorkUnit } from "@core/provider.ts";

type Unit = WorkUnit<StageIn<StageKind>>;
type AnyStage = Stage<StageKind>;

/** What a redo keeps of the run it redoes, and what it still has to make. */
export interface Split { readonly kept: Artifact[]; readonly left: ReadonlyArray<Unit> }

/**
 * A redo's upstream, FROZEN: what the earlier run used, not what the cache would give for it today.
 * The cache answers by version and settings, so after any upgrade it has nothing, and a re-render
 * became a new film: a new script, new voices, and its painted shots paid for again.
 *
 * Above the redone stage, a unit is the earlier run's unless its input has changed since, by an
 * edit or by a tool set by hand. "Changed" is told by planning the stage twice with today's code,
 * for the earlier run and for this one: the plan's own code may have changed too.
 * Below it the cache decides as always, except for a paid stage, which keeps its clips the same way.
 */
export function freeze(
  opts: { db: Db; profile: Profile; fromRun: string; force: ReadonlyArray<string>; set?: ReadonlyArray<string> },
): (stage: AnyStage, upstream: ReadonlyArray<Artifact>, ctx: RunContext, paid: boolean) => Promise<Split> {
  const used = artifactsUsedBy(opts.db, opts.fromRun).filter((a) => a.status === "ok" && a.paths.every((p) => existsSync(p)));
  const complete = new Set(stageRunsFor(opts.db, opts.fromRun).filter((s) => s.failed === 0).map((s) => s.stage));
  const edits = Edits.parse(JSON.parse(runById(opts.db, opts.fromRun)?.edits ?? "{}"));
  /** One row a unit, the last one it used. */
  const rowsOf = (kind: string): Artifact[] =>
    [...new Map(used.filter((a) => a.stage === kind).sort((a, b) => Number(a.createdAt) - Number(b.createdAt)).map((a) => [a.unitId, a])).values()];
  const changed = new Set<string>();
  const below = new Set<string>(opts.force);

  return async (stage, upstream, ctx, paid) => {
    const inputs = inputsOf(opts.profile, stage);
    const moved = inputs.some((k) => changed.has(k));
    if (inputs.some((k) => below.has(k))) below.add(stage.kind);
    const setAgain = chainFor(opts.profile, stage.kind).some((id) => opts.set?.includes(id) === true);
    const rows = rowsOf(stage.kind);
    if (opts.force.includes(stage.kind) || setAgain || (below.has(stage.kind) && !paid)) {
      changed.add(stage.kind);
      return { kept: [], left: await stage.plan(upstream, ctx) };
    }
    const sameEdits = hashJson(edits) === hashJson(ctx.request.edits);
    // Nothing above it moved: the stage as it was, without asking today's code what it would plan.
    if (!moved && sameEdits && rows.length > 0 && complete.has(stage.kind)) return { kept: rows, left: [] };
    const now = await stage.plan(upstream, ctx);
    const then = new Map((await stage.plan(inputs.flatMap(rowsOf), { ...ctx, report: () => {}, request: { ...ctx.request, edits } })).map((u) => [u.unitId, u.inputHash]));
    const kept = new Map(rows.filter((r) => then.has(r.unitId)).map((r) => [r.unitId, r]));
    const same = (u: Unit): boolean => kept.has(u.unitId) && then.get(u.unitId) === u.inputHash;
    const left = now.filter((u) => !same(u));
    if (left.length > 0 || now.length !== rows.length) changed.add(stage.kind);
    return { kept: now.filter(same).map((u) => kept.get(u.unitId)!), left };
  };
}

/** Whether that run made this stage with a tool the studio no longer has (ADR 0050): its units stay, though the recipe now routes none. */
export const toolGone = (db: Db, fromRun: string, stage: StageKind): boolean =>
  artifactsUsedBy(db, fromRun).some((a) => a.stage === stage && !a.providerId.startsWith("pure:") && !providersFor(stage).some((p) => p.meta.id === a.providerId));

/** Why a redo stops at a paid stage nobody named: one line, for all its units. */
export const refusal = (stage: string, units: ReadonlyArray<{ unitId: string }>, providerId: string, fromRun: string): string =>
  `not painted: ${units.map((u) => u.unitId).join(", ")} would be made again by ${providerId}, which costs GPU units. To pay for it: avs redo ${stage} --from-run ${fromRun}`;
