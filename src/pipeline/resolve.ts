import { hashJson } from "@core/hash.ts";
import { providersFor } from "@core/registry.ts";
import type { RunContext } from "@core/run-context.ts";
import type { Stage } from "@core/stage.ts";
import type { StageIn, StageKind, StageOut } from "@core/stage-kinds.ts";
import type { Availability, Provider, ProviderMeta, UnitResult, WorkUnit } from "@core/provider.ts";
import type { LeaseHooks } from "@core/governor.ts";
import { chainFor, paramsFor } from "@core/config/load.ts";
import type { Profile } from "@core/config/profile.schema.ts";
import { paramsOf, type RunNode } from "@core/recipe-nodes.ts";

/**
 * A stage's work, with its provider's params already bound. Binding happens inside a
 * function generic in P so the existential params type never escapes — which is why
 * neither this file nor the pipeline needs a narrowing cast of its own.
 */
export interface Runner<K extends StageKind> {
  readonly id: string;
  readonly version: string;
  readonly paramsHash: string;
  readonly meta: ProviderMeta;
  readonly paid: boolean;
  hooks(ctx: RunContext): LeaseHooks;
  isAvailable(): Promise<Availability>;
  run(
    units: ReadonlyArray<WorkUnit<StageIn<K>>>,
    ctx: RunContext,
  ): AsyncIterable<UnitResult<StageOut<K>>>;
}

/**
 * Every provider in a stage's chain, in profile order.
 *
 * `none` TERMINATES the chain rather than being skipped. ADR 0014 makes it a legal
 * terminal, so `[comfy/workflow, none]` means "try it, otherwise ship without video" —
 * not "try it, then try whatever is listed after none".
 */
export function resolveChain<K extends StageKind>(
  stage: Stage<K>,
  profile: Profile,
  /** The node of this kind to resolve (ADR 0049). Without one, the node named for the kind. */
  node?: RunNode,
): ReadonlyArray<Runner<K>> {
  if (stage.pure === true) {
    const only = pureRunner(stage);
    return only === undefined ? [] : [only];
  }

  const runners: Runner<K>[] = [];
  for (const id of node?.tools ?? chainFor(profile, stage.kind)) {
    if (id === "none") break;
    const provider = providersFor(stage.kind).find((p) => p.meta.id === id);
    if (provider === undefined) {
      throw new Error(
        `profile routes ${stage.kind} to ${id}, which is not a registered ${stage.kind} provider`,
      );
    }
    runners.push(bind(provider, node === undefined ? paramsFor(profile, id) : paramsOf(profile, node, id)));
  }
  return runners;
}

/** The head of the chain, for callers that do not do fallback. */
export function resolve<K extends StageKind>(
  stage: Stage<K>,
  profile: Profile,
): Runner<K> | undefined {
  return resolveChain(stage, profile)[0];
}

/** A pure stage has no provider and supplies run() itself (ADR 0005: `compose`). */
function pureRunner<K extends StageKind>(stage: Stage<K>): Runner<K> | undefined {
  const run = stage.run;
  if (run === undefined) throw new Error(`pure stage ${stage.kind} declares no run()`);
  const version = stage.version ?? "1.0.0";
  return {
    id: `pure:${stage.kind}`,
    version,
    paramsHash: hashJson({}),
    meta: {
      id: `pure:${stage.kind}`, stage: stage.kind, backend: "fixture",
      ramGB: 0, heavy: false, costPerUnit: 0, quality: 1, version,
    },
    paid: false,
    hooks: () => ({}),
    isAvailable: async () => ({ ok: true }),
    run: (units, ctx) => run.call(stage, units, ctx),
  };
}

/**
 * Everything about this provider that decides its output, hashed.
 *
 * The params block alone was enough while behaviour lived entirely in code, since
 * a code change bumps `meta.version`. It stopped being enough when an instruction
 * moved into `agents/<id>/AGENT.md`: editing the narrator's voice changes every
 * script this project writes, and without `identity()` a run after the edit would
 * reuse narration produced by a wording that no longer exists.
 *
 * A provider that declares no `identity()` hashes exactly as it always did, so
 * adding this invalidated nothing on its own.
 */
export function paramsHashFor<K extends StageKind, P>(
  provider: Provider<K, P>, raw: unknown,
): string {
  const params = provider.params.parse(raw);
  const extra = provider.identity?.(params);
  return extra === undefined ? hashJson(params) : hashJson({ params, identity: extra });
}

/** Generic in P, so the provider's params type is captured here and never leaks out. */
function bind<K extends StageKind, P>(provider: Provider<K, P>, raw: unknown): Runner<K> {
  const params = provider.params.parse(raw);
  return {
    id: provider.meta.id,
    version: provider.meta.version,
    paramsHash: paramsHashFor(provider, raw),
    meta: provider.meta,
    paid: provider.paid?.(params) ?? false,
    // load/unload were declared in the contract from the start and never called. They
    // matter for a daemon we do not own: ADR 0006 has Ollama's unload send
    // keep_alive: 0, and nothing would have sent it.
    hooks: (ctx) => ({
      ...(provider.load === undefined ? {} : { load: async () => { await provider.load?.(ctx); } }),
      ...(provider.unload === undefined ? {} : { unload: async () => { await provider.unload?.(); } }),
      ...(provider.holds === undefined ? {} : { holds: provider.holds(params) }),
    }),
    isAvailable: () => provider.isAvailable(),
    run: (units, ctx) => provider.run(units, params, ctx),
  };
}
