import { useEffect, useState } from "react";
import type { RunView } from "@/lib/types";

/**
 * Subscribe to one run.
 *
 * The server owns the fold from RunEvent to RunView, so on every event this refetches
 * the whole view rather than reducing events locally. That is one extra request per
 * event and it buys the thing that matters: there is exactly one implementation of
 * "what does this run look like", so the page cannot drift from the server's answer.
 * Runs emit tens of events, not thousands — the folding is not the cost.
 */
export function useRun(runId: string | undefined): RunView | undefined {
  const [run, setRun] = useState<RunView>();

  useEffect(() => {
    if (runId === undefined) {
      setRun(undefined);
      return;
    }
    let live = true;
    const source = new EventSource(`/api/runs/${runId}/events`);

    source.onmessage = (message: MessageEvent<string>) => {
      const payload: unknown = JSON.parse(message.data);
      if (!isRecord(payload)) return;

      if (payload["kind"] === "snapshot") {
        setRun(payload["run"] as RunView);
        return;
      }
      void fetch(`/api/runs/${runId}`)
        .then((r) => r.json() as Promise<RunView>)
        .then((v) => { if (live) setRun(v); })
        .catch(() => undefined);
      if (payload["kind"] === "end") source.close();
    };

    return () => { live = false; source.close(); };
  }, [runId]);

  // A stage's elapsed time must tick while nothing is happening: a FLUX image emits no
  // event for 65 seconds, and a frozen clock reads as a hung render.
  const [, force] = useState(0);
  useEffect(() => {
    if (run?.status !== "running") return;
    const id = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [run?.status]);

  return run;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}
