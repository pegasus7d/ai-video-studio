import type { z } from "zod";
import type { StageIn, StageKind, StageOut } from "@core/stage-kinds.ts";
import type { RunContext } from "@core/run-context.ts";
import type { UnitResult, WorkUnit } from "@core/provider.ts";
import type { Artifact } from "@core/db/schema.ts";

/**
 * The step seam. A stage knows its upstream ARTIFACTS and never imports a provider or
 * another stage — stages communicate through the manifest, which is data
 * (.dependency-cruiser.cjs enforces this; type-only imports are allowed).
 */
export interface Stage<K extends StageKind> {
  readonly kind: K;

  /** Stage kinds whose artifacts `plan()` reads. Drives the pipeline's topo-sort. */
  readonly upstream: ReadonlyArray<StageKind>;

  /** Phase 0's `script` is a fixture and `compose` is pure — both legal. */
  readonly pure?: boolean;

  readonly io: {
    readonly in: z.ZodType<StageIn<K>>;
    readonly out: z.ZodType<StageOut<K>>;
  };

  /** Derive this stage's work units from upstream artifacts. Must be deterministic:
   *  the same upstream must yield the same unitIds, or resume cannot match them. */
  plan(upstream: ReadonlyArray<Artifact>, ctx: RunContext): Promise<ReadonlyArray<WorkUnit<StageIn<K>>>>;

  /** Optional fold after every unit lands — e.g. concatenating audio. */
  reduce?(results: ReadonlyArray<UnitResult<StageOut<K>>>, ctx: RunContext): Promise<void>;
}

export function defineStage<K extends StageKind>(s: Stage<K>): Stage<K> {
  return s;
}
