import type { Db } from "@core/db/client.ts";
import type { Artifact } from "@core/db/schema.ts";
import type { AnimateLevel, Format, Profile } from "@core/config/profile.schema.ts";
import type { Edits } from "@core/edits.ts";

/** What a run is asked for, what it says while it works, and what it hands back. */
export interface RunOptions {
  readonly db: Db;
  readonly profile: Profile;
  readonly format: Format;
  readonly projectId: string;
  readonly runId: string;
  readonly workDir: string;
  /** Shared across runs of this project; survives `rm -rf runs/`. */
  readonly artifactsDir: string;
  readonly seed: number;
  readonly topic: string;
  readonly targetMinutes: number;
  readonly sources?: string;
  /** Folded edits for this run; absent means a clean render. */
  readonly edits?: Edits;
  /** `--animate` over the profile's level (ADR 0027); recorded on the run so a re-render keeps it. */ readonly animate?: AnimateLevel;
  /** Where the fixtures came from, recorded so a redo reproduces the same params. */
  readonly fixtureDir?: string;
  /** A re-render's parent run and the edit node it rendered at (runs.from_run/from_node). */
  readonly fromRun?: string; readonly fromNode?: string;
  readonly signal?: AbortSignal;
  readonly onEvent?: (e: RunEvent) => void;
  /**
   * Stages to recompute even when the manifest says they are fresh. `avs redo` uses it
   * to re-run one stage against frozen upstream instead of paying for a whole render.
   */
  readonly force?: ReadonlyArray<string>;
  /** Providers a redo was given new settings for (`--set`): their stages are made again too, not taken from the parent run. */
  readonly set?: ReadonlyArray<string>;
  /** Recorded with the run so it can be replayed; defaults to the profile's own id. */
  readonly profileId?: string;
}

export type RunEvent =
  | { kind: "stage:start"; stage: string; units: number; reused: number; providerId: string }
  | { kind: "unit:done"; stage: string; unitId: string; reused: boolean }
  | { kind: "unit:error"; stage: string; unitId: string; error: string }
  | { kind: "stage:note"; stage: string; unitId: string; message: string }
  | { kind: "stage:skip"; stage: string; reason: string };

export interface RunFailure { readonly stage: string; readonly unitId: string; readonly error: string }

export interface RunResult {
  readonly artifacts: ReadonlyMap<string, ReadonlyArray<Artifact>>;
  readonly failed: ReadonlyArray<RunFailure>;
}
