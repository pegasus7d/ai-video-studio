import type { StageKind } from "@core/stage-kinds.ts";
import type { Provider } from "@core/provider.ts";
import type { Edits } from "@core/edits.ts";
import type { AnimateLevel, Captions } from "@core/config/profile.schema.ts";

export interface LlmCallRecord {
  readonly unitId: string;
  /** Which step of the provider's loop: outline, section, critique, revise, ground. */
  readonly purpose: string;
  readonly model: string;
  readonly system?: string;
  readonly prompt: string;
  readonly response: string;
  readonly durationMs: number;
}

/** Passed to every provider and stage. The only way to reach a sibling provider. */
export interface RunContext {
  readonly runId: string;
  readonly projectId: string;
  readonly formatId: string;
  /** Absolute path to this run's scratch space. Nothing durable lives here. */
  readonly workDir: string;

  /**
   * Shared, content-addressed artifact store for the project — NOT per run. A unit reused
   * from an earlier run must not reference that run's directory: `runs/` is disposable,
   * so the first cleanup would break every later run that reused it.
   */
  readonly artifactsDir: string;

  /**
   * Content-addressed output path for a unit.
   *
   * Keyed on the PROVIDER as well as the input: two providers given identical input
   * produce different bytes, and the manifest already distinguishes them because
   * providerId is part of the artifact id. Leaving the provider out of the path let
   * `mlx/flux2-klein` overwrite `mock/image`'s file, after which a mock run happily
   * reused its own "fresh" artifact and got a FLUX image back.
   */
  artifactPath(stage: string, unitId: string, inputHash: string, ext: string): string;
  /** Deterministic base seed; a unit derives its own seed from this plus its unitId. */
  readonly seed: number;
  readonly signal: AbortSignal;

  /** What this run was asked for. Not an artifact, so it cannot arrive via upstream. */
  readonly request: {
    readonly topic: string;
    readonly targetMinutes: number;
    /** Reference material for the script stage; empty when none was supplied. */
    readonly sources: string;
    /** ISO 639-1, from the profile. What the script, the voice and the captions share. */
    readonly language: string;
    /**
     * Changes a person asked for, folded. Empty on a fresh run.
     *
     * Arrives through the run rather than through params because a pure stage has
     * none (`pipeline/resolve.ts`), and compose must see it before it hashes its
     * input — otherwise an edit would not invalidate the cached Timeline.
     */
    readonly edits: Edits;
    /** How much of the film is image-to-video (ADR 0027): `--animate`, else the profile's. */
    readonly animate: AnimateLevel;
    /** Whether the film draws its captions: what the person said, else the profile's. `makeContext` always sets it. */
    readonly captions?: Captions;
    readonly canvas: { readonly width: number; readonly height: number; readonly fps: number };
    /** The folder the run was started from; its `video/` is what `ingest` reads. Empty when none. */
    readonly fixtureDir: string;
  };

  /**
   * Resolve sibling providers for a stage BY ID. A provider importing another provider
   * is a boundary violation (.dependency-cruiser.cjs); policy providers such as `hybrid`
   * dispatch through here instead. See ADR 0005.
   */
  providersFor<K extends StageKind>(stage: K): ReadonlyArray<Provider<K, unknown>>;

  /**
   * The profile's params block for a provider id, unparsed.
   *
   * A policy provider that dispatches through `providersFor` must also hand the delegate
   * the settings the profile wrote for it. Without this the hybrid router called
   * `params.parse({})` and every `mlx/flux2-klein` key in the profile — steps, genScale,
   * referenceDir — was silently replaced by the schema default. The run looked correct
   * because `steps: 4` happens to equal the default.
   *
   * Returns `{}` for a provider the profile does not configure.
   */
  paramsFor(providerId: string): Record<string, unknown>;

  /** Structured progress for one unit. Not a log: anything durable belongs in a column (ADR 0010). */
  report(unitId: string, message: string): void;

  /**
   * Record an LLM exchange. A provider does not touch the database — the pipeline
   * supplies this and fills in runId, stage and ordering. Without it, "why did it name
   * the wrong director" can only be answered by re-running and hoping.
   */
  recordLlm(call: LlmCallRecord): void;
}
