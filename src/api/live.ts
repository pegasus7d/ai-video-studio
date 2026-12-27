import type { RunEvent } from "@pipeline/run.ts";
import { unitsSpent } from "@shared/estimate.ts";

/**
 * The live view of a run, as the browser needs it.
 *
 * The pipeline already emits everything a status UI wants — `RunEvent` carries stage
 * starts with unit counts, per-unit completion, and the `stage:note` messages that are
 * the pipeline's own account of what it is doing ("section 2/3", "photo
 * peter-parker.jpg (0.64)", "generating at 1280x720"). Until now the CLI was the only
 * subscriber and those notes were readable only by grepping a log.
 *
 * This module keeps no history of its own: it is a fan-out, plus the small amount of
 * per-run state a page needs to render a run it joined late. Anything durable is already
 * in the manifest (ADR 0010), and a second store would be a second truth.
 */
export type StageStatus = "pending" | "running" | "done" | "failed" | "skipped";

export interface StageView {
  readonly stage: string;
  status: StageStatus;
  providerId: string;
  /** Units this stage must compute; reused ones are already done. */
  units: number;
  reused: number;
  completed: number;
  /** The pipeline's own commentary, in order. This is the "thinking". */
  notes: string[];
  errors: string[];
  startedAt?: number;
  /** When its newest unit landed: what the time left is reckoned from. */
  lastUnitAt?: number;
  endedAt?: number;
  skipReason?: string;
}

export interface RunView {
  readonly runId: string;
  readonly startedAt: number;
  endedAt?: number;
  status: "running" | "done" | "failed";
  readonly stages: StageView[];
  /** Why it ended without a film, where no stage was there to say it. */
  reason?: string;
  /** Served file paths produced by the run, newest last. */
  readonly outputs: string[];
  /** Colab units it spent, once it is over; absent when that is not known. */
  units?: number;
}

type Listener = (event: LiveEvent) => void;

/** What a browser receives: the raw pipeline event, or a terminal marker. */
export type LiveEvent =
  | { kind: "snapshot"; run: RunView }
  | ({ kind: "event" } & { event: RunEvent })
  | { kind: "end"; status: "done" | "failed"; outputs: string[] };

const runs = new Map<string, RunView>();
const listeners = new Map<string, Set<Listener>>();

/** The stages a run will pass through, so the page can show them greyed out up front. */
export function begin(runId: string, stages: ReadonlyArray<string>): RunView {
  const run: RunView = {
    runId,
    startedAt: Date.now(),
    status: "running",
    stages: stages.map((stage) => ({
      stage, status: "pending", providerId: "", units: 0, reused: 0,
      completed: 0, notes: [], errors: [],
    })),
    outputs: [],
  };
  runs.set(runId, run);
  return run;
}

export function get(runId: string): RunView | undefined {
  return runs.get(runId);
}

/** Drop a view built only to be read (the chat debugger's replay of an old log). */
export function forget(runId: string): void {
  runs.delete(runId);
}

export function list(): RunView[] {
  return [...runs.values()].sort((a, b) => b.startedAt - a.startedAt);
}

/** Fold one pipeline event into the run's view, then fan it out to open pages. */
/** `at`: when it happened — the log line's own time when rebuilding, so a restart keeps durations. */
export function apply(runId: string, event: RunEvent, at = Date.now()): void {
  const run = runs.get(runId);
  if (run === undefined) return;
  let stage = run.stages.find((s) => s.stage === event.stage);
  // A node the recipe added (ADR 0049) is not among the kinds a run begins with: it joins when it first speaks.
  if (stage === undefined) {
    stage = { stage: event.stage, status: "pending", providerId: "", units: 0, reused: 0, completed: 0, notes: [], errors: [] };
    run.stages.push(stage);
  }

  if (stage !== undefined) {
    switch (event.kind) {
      case "stage:start": {
        stage.status = "running";
        stage.providerId = event.providerId;
        stage.units = event.units;
        stage.reused = event.reused;
        stage.startedAt = at;
        // A stage with nothing to compute is finished the moment it starts. Without
        // this it would sit on "running" forever and the page would look stuck.
        if (event.units === 0) {
          stage.status = "done";
          stage.endedAt = at;
        }
        break;
      }
      case "unit:done": {
        stage.completed += 1;
        stage.lastUnitAt = at;
        if (stage.completed >= stage.units && stage.status === "running") {
          stage.status = "done";
          stage.endedAt = at;
        }
        break;
      }
      case "unit:error": {
        stage.errors.push(`${event.unitId}: ${event.error}`);
        stage.status = "failed";
        stage.endedAt = at;
        break;
      }
      case "stage:note": {
        stage.notes.push(event.message);
        break;
      }
      case "stage:skip": {
        stage.status = "skipped";
        stage.skipReason = event.reason;
        stage.endedAt = at;
        break;
      }
    }
  }

  emit(runId, { kind: "event", event });
}

export function finish(runId: string, status: "done" | "failed", outputs: ReadonlyArray<string>, at = Date.now(), reason?: string): void {
  const run = runs.get(runId);
  if (run === undefined) return;
  run.status = status;
  run.endedAt = at;
  if (reason !== undefined) run.reason = reason;
  run.outputs.push(...outputs);
  // A stage still marked running when the pipeline stopped did not finish; saying so is
  // better than a spinner that never resolves.
  for (const stage of run.stages) {
    if (stage.status === "running") {
      stage.status = status === "done" ? "done" : "failed";
      stage.endedAt = at;
    }
  }
  const units = unitsSpent(run.stages);
  if (units !== undefined) run.units = units;
  emit(runId, { kind: "end", status, outputs: [...outputs] });
}

export function subscribe(runId: string, listener: Listener): () => void {
  let set = listeners.get(runId);
  if (set === undefined) {
    set = new Set();
    listeners.set(runId, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(runId);
  };
}

function emit(runId: string, event: LiveEvent): void {
  for (const listener of listeners.get(runId) ?? []) {
    // One page that has gone away must not stop the others from being updated.
    try {
      listener(event);
    } catch {
      /* a dead subscriber is dropped by its own unsubscribe */
    }
  }
}
