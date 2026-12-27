import { z } from "zod";
import type { Medium } from "@core/medium.ts";
import type { StageIn, StageKind, StageOut } from "@core/stage-kinds.ts";
import type { RunContext } from "@core/run-context.ts";

// `python`: a sidecar on CPU or torch (OpenCV, PySceneDetect), not MLX.
export const Backend = z.enum(["mlx", "ollama", "ffmpeg", "browser", "python", "sdcpp", "comfy", "fixture", "mock", "none"]);
export type Backend = z.infer<typeof Backend>;

export const ProviderMeta = z.object({
  /** `<backend>/<model>`, e.g. `mlx/flux2-klein`. Unique across the registry. */
  id: z.string().regex(/^[a-z0-9]+(?:\/[a-z0-9][a-z0-9.-]*)?$/),
  stage: z.string(),
  backend: Backend,
  /** Peak resident memory. The Governor's only input — an honest number or it overcommits. */
  ramGB: z.number().nonnegative(),
  /** Heavy == at most one resident at a time on a 16 GB machine. */
  heavy: z.boolean(),
  /** 0 for local. Non-zero flows to `artifacts.costUsd` (ADR 0010). */
  costPerUnit: z.number().nonnegative().default(0),
  quality: z.number().min(0).max(1),
  /** Bump when output changes for identical input; participates in freshness. */
  version: z.string(),
});
export type ProviderMeta = z.infer<typeof ProviderMeta>;

export const Availability = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), reason: z.string() }),
]);
export type Availability = z.infer<typeof Availability>;

export interface WorkUnit<T> {
  readonly unitId: string;
  readonly input: T;
  readonly inputHash: string;
  readonly seed: number;
}

export type UnitResult<T> =
  | { readonly unitId: string; readonly ok: true; readonly out: T; readonly paths: ReadonlyArray<string> }
  /** `declined`: the provider cannot do this unit and the next in the chain should — a note, not an error (ADR 0017). */
  | { readonly unitId: string; readonly ok: false; readonly error: string; readonly declined?: true };

export interface Provider<K extends StageKind, P> {
  readonly meta: ProviderMeta & { stage: K };
  /** Validates this provider's block under `providers:` in the profile. */
  readonly params: z.ZodType<P>;
  isAvailable(): Promise<Availability>;

  /**
   * HUGGING FACE repo ids this provider loads, given its params. `doctor --fetch`
   * pre-pulls them so a first run is not silently a download. Three providers need this
   * (kokoro, whisper, flux), which is what earns it a place in the contract (ADR 0011).
   *
   * Not a general "things I need": an Ollama model is pulled by Ollama, not by `hf`, so
   * an Ollama provider returns nothing here and `doctor` checks the daemon instead.
   */
  weights?(params: P): ReadonlyArray<string>;

  /**
   * Anything OUTSIDE the params block that decides this provider's output, folded
   * into `paramsHash`.
   *
   * A provider whose behaviour is entirely code needs none of this: a code change
   * bumps `meta.version`, which `artifactId` already hashes. It exists for
   * behaviour that lives in a file — an agent pack's instruction, today — where a
   * meaningful edit touches neither the params nor the version, and a run
   * afterwards would otherwise reuse work produced by the old wording.
   *
   * This repo shipped that bug once: `hybrid/photo-or-generate` changed which
   * image a beat received, its version stayed at 1.0.0, and the duplicate face
   * survived the fix that removed it.
   */
  identity?(params: P): unknown;
  /** With these settings it runs on a GPU paid by the hour. A redo never runs it unless its own stage is the one named. */
  paid?(params: P): boolean;
  /** For a tool of a free node (ADR 0049): the medium it takes and gives back with these settings, read from the workflow it names. */
  passes?(params: P): Medium | undefined;
  load?(ctx: RunContext): Promise<void>;
  unload?(): Promise<void>;
  /**
   * The model a daemon keeps loaded for this provider, by name. The Governor leaves it loaded when
   * the next lease holds the same one, and calls `unload()` before any other lease begins.
   */
  holds?(params: P): string;
  /**
   * Takes the WHOLE batch, yields PER UNIT. Load-bearing, not stylistic: it makes
   * batch-by-model a kernel property rather than each provider's problem, and gives
   * crash-safe incremental persistence for free — a kill -9 at image 117 of 180 loses
   * image 117 and nothing else. See ADR 0004.
   */
  run(
    units: ReadonlyArray<WorkUnit<StageIn<K>>>,
    params: P,
    ctx: RunContext,
  ): AsyncIterable<UnitResult<StageOut<K>>>;
}

/** Providers are object literals. No BaseProvider, no classes — docs/01-architecture.md. */
export function defineProvider<K extends StageKind, P>(p: Provider<K, P>): Provider<K, P> {
  return p;
}
