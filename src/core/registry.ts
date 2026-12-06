import type { Provider } from "@core/provider.ts";
import type { Stage } from "@core/stage.ts";
import type { StageKind } from "@core/stage-kinds.ts";
import { PROVIDERS, STAGES, type AnyProvider } from "@generated/registry.ts";

/** `none` is a legal terminal in every chain (ADR 0014): the video ships without it. */
export const NONE = "none";

export function allStages(): ReadonlyArray<Stage<StageKind>> {
  return STAGES;
}

export function stageFor(kind: string): Stage<StageKind> | undefined {
  return STAGES.find((s) => s.kind === kind);
}

/**
 * Resolve providers for a stage by id. This narrowing cast is THE one sanctioned `any`-ish
 * narrowing in the tree (AGENTS.md): the registry is heterogeneous by construction, and
 * the alternative is a cast at every call site instead of exactly one here.
 */
export function providersFor<K extends StageKind>(stage: K): ReadonlyArray<Provider<K, unknown>> {
  return PROVIDERS.filter((p) => p.meta.stage === stage) as unknown as ReadonlyArray<Provider<K, unknown>>;
}

export function providerById(id: string): AnyProvider | undefined {
  return PROVIDERS.find((p) => p.meta.id === id);
}

/** Duplicate ids would make routing silently pick whichever happened to be imported first. */
export function assertRegistryIsSound(): void {
  const seen = new Set<string>();
  for (const p of PROVIDERS) {
    if (seen.has(p.meta.id)) throw new Error(`duplicate provider id: ${p.meta.id}`);
    seen.add(p.meta.id);
  }
  const kinds = new Set<string>();
  for (const s of STAGES) {
    if (kinds.has(s.kind)) throw new Error(`duplicate stage kind: ${s.kind}`);
    kinds.add(s.kind);
  }
}
