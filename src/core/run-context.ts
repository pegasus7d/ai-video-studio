import type { StageKind } from "@core/stage-kinds.ts";
import type { Provider } from "@core/provider.ts";

/** Passed to every provider and stage. The only way to reach a sibling provider. */
export interface RunContext {
  readonly runId: string;
  readonly projectId: string;
  readonly formatId: string;
  /** Absolute path to this run's workspace. Providers write artifacts beneath it. */
  readonly workDir: string;
  /** Deterministic base seed; a unit derives its own seed from this plus its unitId. */
  readonly seed: number;
  readonly signal: AbortSignal;

  /**
   * Resolve sibling providers for a stage BY ID. A provider importing another provider
   * is a boundary violation (.dependency-cruiser.cjs); policy providers such as `hybrid`
   * dispatch through here instead. See ADR 0005.
   */
  providersFor<K extends StageKind>(stage: K): ReadonlyArray<Provider<K, unknown>>;

  /** Structured progress for one unit. Not a log: anything durable belongs in a column (ADR 0010). */
  report(unitId: string, message: string): void;
}
