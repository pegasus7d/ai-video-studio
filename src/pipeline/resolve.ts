import { hashJson } from "@core/hash.ts";
import { providersFor } from "@core/registry.ts";
import type { RunContext } from "@core/run-context.ts";
import type { Stage } from "@core/stage.ts";
import type { StageIn, StageKind, StageOut } from "@core/stage-kinds.ts";
import type { Availability, Provider, ProviderMeta, UnitResult, WorkUnit } from "@core/provider.ts";
import type { LeaseHooks } from "@core/governor.ts";
import { paramsFor, routeFor } from "@core/config/load.ts";
import type { Profile } from "@core/config/profile.schema.ts";

/**
 * A stage's work, with its provider's params already bound. Binding happens inside a
 * generic function so the existential params type never escapes — which is why this file
 * needs no narrowing cast of its own (the only sanctioned one is in core/registry.ts).
 */
export interface Runner<K extends StageKind> {
  readonly id: string;
  readonly version: string;
  readonly paramsHash: string;
  readonly meta: ProviderMeta;
  hooks(ctx: RunContext): LeaseHooks;
  isAvailable(): Promise<Availability>;
  run(
    units: ReadonlyArray<WorkUnit<StageIn<K>>>,
    ctx: RunContext,
  ): AsyncIterable<UnitResult<StageOut<K>>>;
}

export function resolve<K extends StageKind>(stage: Stage<K>, profile: Profile): Runner<K> | undefined {
  if (stage.pure === true) {
    const run = stage.run;
    if (run === undefined) throw new Error(`pure stage ${stage.kind} declares no run()`);
    return {
      id: `pure:${stage.kind}`, version: "1.0.0", paramsHash: hashJson({}),
      meta: {
        id: `pure:${stage.kind}`, stage: stage.kind, backend: "fixture",
        ramGB: 0, heavy: false, costPerUnit: 0, quality: 1, version: "1.0.0",
      },
      hooks: () => ({}),
      isAvailable: async () => ({ ok: true }),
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
    meta: provider.meta,
    // load/unload were declared in the contract from the start and never called. They
    // matter for a daemon we do not own: ADR 0006 has Ollama's unload send
    // keep_alive: 0, and nothing would have sent it.
    hooks: (ctx) => ({
      ...(provider.load === undefined ? {} : { load: async () => { await provider.load?.(ctx); } }),
      ...(provider.unload === undefined ? {} : { unload: async () => { await provider.unload?.(); } }),
    }),
    isAvailable: () => provider.isAvailable(),
    run: (units, ctx) => provider.run(units, params, ctx),
  };
}

