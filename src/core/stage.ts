import type { z } from "zod";
import type { StageIn, StageKind, StageOut } from "@core/stage-kinds.ts";
import type { RunContext } from "@core/run-context.ts";
import type { UnitResult, WorkUnit } from "@core/provider.ts";
import type { Artifact } from "@core/db/schema.ts";
import { hashJson } from "@core/hash.ts";

/**
 * The step seam. A stage knows its upstream ARTIFACTS and never imports a provider or
 * another stage — stages communicate through the manifest, which is data
 * (.dependency-cruiser.cjs enforces this; type-only imports are allowed).
 */
export interface Stage<K extends StageKind> {
  readonly kind: K;

  /** Stage kinds whose artifacts `plan()` reads. Drives the pipeline's topo-sort. */
  readonly upstream: ReadonlyArray<StageKind>;
  /** The `upstream` kinds this stage plans without (ADR 0045). An input not listed is required: its wire cannot be cut, nor its node switched off. */
  readonly optional?: ReadonlyArray<StageKind>;

  /**
   * A pure stage has no provider and supplies `run` itself (ADR 0005: `compose`).
   * The pipeline routes through the profile only for stages where `pure` is not true.
   */
  readonly pure?: boolean;
  /** A pure stage's `meta.version` (default 1.0.0): bump it when its logic changes, as a provider would, so its artifacts go stale. */
  readonly version?: string;

  readonly io: {
    readonly in: z.ZodType<StageIn<K>>;
    readonly out: z.ZodType<StageOut<K>>;
  };

  /** Derive this stage's work units from upstream artifacts. Must be deterministic:
   *  the same upstream must yield the same unitIds, or resume cannot match them. */
  plan(upstream: ReadonlyArray<Artifact>, ctx: RunContext): Promise<ReadonlyArray<WorkUnit<StageIn<K>>>>;

  /** Pure stages only: the pipeline calls this instead of resolving a provider. */
  run?(
    units: ReadonlyArray<WorkUnit<StageIn<K>>>,
    ctx: RunContext,
  ): AsyncIterable<UnitResult<StageOut<K>>>;

  /** Optional fold after every unit lands — e.g. concatenating audio. */
  reduce?(results: ReadonlyArray<UnitResult<StageOut<K>>>, ctx: RunContext): Promise<void>;
}

export function defineStage<K extends StageKind>(s: Stage<K>): Stage<K> {
  return s;
}

/** Build a work unit. Centralised so inputHash is derived identically by every stage —
 *  a stage hashing its input differently would silently break resume for that stage. */
export function unit<T>(unitId: string, input: T, seed: number): WorkUnit<T> {
  return { unitId, input, inputHash: hashJson(input), seed };
}
