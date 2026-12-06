import { appendFile } from "node:fs/promises";
import { join } from "node:path";
import type { RunEvent } from "@pipeline/run.ts";

/**
 * The run log: a render's only contract with anything watching it.
 *
 * `avs run` wrote one and `avs redo` did not, so a re-render started from the UI
 * appeared as a run that never began and was marked interrupted after two minutes.
 * Both commands share this now, which is the only way they stay in step — and the
 * supervisor's `parseLogLine` is the test's reader, so the two cannot drift.
 *
 * Writes are fire-and-forget and serialised behind one promise: a render that dies at
 * minute 39 should leave 39 minutes of log, and awaiting each append inside the event
 * callback would put disk latency on the pipeline's critical path.
 */
export interface RunLog {
  event(e: RunEvent): void;
  /** The terminal record. Without it a reader cannot tell "finished" from "killed". */
  end(status: "done" | "failed", outputs: ReadonlyArray<string>): void;
  /** Settle outstanding writes. For tests and for a clean exit. */
  flush(): Promise<void>;
}

export function makeRunLog(workDir: string): RunLog {
  const path = join(workDir, "run.log");
  let tail: Promise<void> = Promise.resolve();

  const write = (payload: unknown): void => {
    const line = `${new Date().toISOString()} ${JSON.stringify(payload)}\n`;
    // Chained, not parallel: two appends in flight can interleave and produce a line
    // that parses as neither event.
    tail = tail.then(() => appendFile(path, line)).catch(() => undefined);
  };

  return {
    event: (e) => { write(e); },
    end: (status, outputs) => { write({ kind: "run:end", status, outputs: [...outputs] }); },
    flush: async () => { await tail; },
  };
}
