import { useEffect, useState } from "react";
import { ArrowLeft, CircleCheck, CircleX, Loader2, Film } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { RunView } from "@/lib/types";

/**
 * Everything this machine has rendered.
 *
 * Reads from the server's run list rather than keeping its own: the manifest is the
 * record, and a second list would be a second truth (ADR 0010).
 */
const ICON = {
  running: <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />,
  done: <CircleCheck className="h-3.5 w-3.5 text-success" />,
  failed: <CircleX className="h-3.5 w-3.5 text-destructive" />,
} as const;

function took(run: RunView): string {
  const ms = (run.endedAt ?? Date.now()) - run.startedAt;
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

export function HistoryPage() {
  const [runs, setRuns] = useState<RunView[]>([]);

  useEffect(() => {
    const load = (): void => {
      void fetch("/api/runs")
        .then((r) => r.json() as Promise<{ runs: RunView[] }>)
        .then((b) => setRuns(b.runs))
        .catch(() => undefined);
    };
    load();
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, []);

  return (
    <main className="mx-auto max-w-3xl px-6 pb-20 pt-6">
      <header className="mb-6 flex items-center gap-3">
        <a
          href="#/"
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3 w-3" /> back
        </a>
        <h1 className="text-lg font-semibold tracking-tight">History</h1>
        <span className="mono text-xs text-muted-foreground">{runs.length} runs</span>
      </header>

      {runs.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 px-4 py-14 text-center">
          <Film className="h-5 w-5 text-muted-foreground/60" />
          <p className="text-sm text-muted-foreground">Nothing rendered yet.</p>
        </Card>
      ) : (
        <div className="flex flex-col gap-1.5">
          {runs.map((run) => {
            const done = run.stages.filter((s) => s.status === "done").length;
            const current = run.stages.find((s) => s.status === "running");
            return (
              <Card
                key={run.runId}
                className={cn(
                  "flex items-center gap-3 px-3.5 py-3 transition",
                  run.status === "running" && "border-primary/35",
                )}
              >
                {ICON[run.status]}
                <div className="min-w-0 flex-1">
                  <p className="mono truncate text-xs">{run.runId}</p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {current !== undefined
                      ? `${current.stage} — ${(current.notes.at(-1) ?? "working").slice(0, 70)}`
                      : `${done}/${run.stages.length} stages`}
                  </p>
                </div>
                <span className="mono shrink-0 text-xs text-muted-foreground">{took(run)}</span>
                {run.outputs.length > 0 && (
                  <a
                    href={`/api/file?path=${encodeURIComponent(run.outputs[0]!)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 text-xs text-primary hover:underline"
                  >
                    open
                  </a>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </main>
  );
}
