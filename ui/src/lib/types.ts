/**
 * Mirrors src/api/live.ts. Duplicated deliberately: the UI is a separate package with
 * its own tsconfig, and reaching into the pipeline's source would couple a browser
 * bundle to a Bun server's module graph. The shape is small and the API is ours, so a
 * drift here surfaces immediately as a type error in the one file that reads it.
 */
export type StageStatus = "pending" | "running" | "done" | "failed" | "skipped";

export interface StageView {
  stage: string;
  status: StageStatus;
  providerId: string;
  units: number;
  reused: number;
  completed: number;
  /** The pipeline's own account of what it is doing. This is the "thinking". */
  notes: string[];
  errors: string[];
  startedAt?: number;
  /** When its newest unit landed. */
  lastUnitAt?: number;
  endedAt?: number;
  skipReason?: string;
}

export interface RunView {
  runId: string;
  startedAt: number;
  endedAt?: number;
  status: "running" | "done" | "failed";
  /** What the run is about, from the manifest. An id tells a person nothing. */
  topic?: string;
  stages: StageView[];
  outputs: string[];
  /** Why it ended without a film, where no step was there to say it. */
  reason?: string;
  /** Colab units it spent, once it is over; absent when that is not known. */
  units?: number;
}
