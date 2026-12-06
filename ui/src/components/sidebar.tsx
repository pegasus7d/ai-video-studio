import { useEffect, useState } from "react";
import { Clapperboard, Clock, Loader2, PanelLeft, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import type { RunView } from "@/lib/types";

/**
 * The left rail, in the shape people already know: new chat at the top, what you
 * have made below it, most recent first.
 *
 * It lists RUNS rather than conversations, because a run is what this product
 * actually persists — the manifest is the record (ADR 0010), and a conversation is
 * a view of one. When threads become a table the rail lists those instead and
 * nothing else here changes.
 */
export function Sidebar({
  currentRunId, onNew, onPick,
}: {
  currentRunId?: string | undefined;
  onNew: () => void;
  onPick: (run: RunView) => void;
}) {
  const [runs, setRuns] = useState<RunView[]>([]);
  const [open, setOpen] = useState(true);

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

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        aria-label="Show sidebar"
        className="fixed left-3 top-3.5 z-20 grid h-8 w-8 place-items-center rounded-lg
                   text-muted-foreground transition hover:bg-muted hover:text-foreground"
      >
        <PanelLeft className="h-4 w-4" />
      </button>
    );
  }

  return (
    <aside className="flex w-[260px] shrink-0 flex-col border-r border-border bg-card/30">
      <div className="flex items-center justify-between px-3 py-3">
        <span className="text-sm font-semibold tracking-tight">ai video studio</span>
        <button
          onClick={() => setOpen(false)}
          aria-label="Hide sidebar"
          className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground
                     transition hover:bg-muted hover:text-foreground"
        >
          <PanelLeft className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="px-3 pb-2">
        <button
          onClick={onNew}
          className={cn(
            "flex w-full items-center gap-2 rounded-xl border border-border bg-card px-3 py-2",
            "text-sm transition hover:border-primary/40",
          )}
        >
          <Plus className="h-3.5 w-3.5" /> New video
        </button>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <p className="px-2 py-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          Recent
        </p>
        {runs.length === 0 ? (
          <p className="px-2 text-xs text-muted-foreground/70">Nothing yet.</p>
        ) : (
          runs.map((run) => (
            <button
              key={run.runId}
              onClick={() => onPick(run)}
              title={run.topic ?? run.runId}
              className={cn(
                "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition",
                run.runId === currentRunId ? "bg-muted" : "hover:bg-muted/60",
              )}
            >
              {run.status === "running"
                ? <Loader2 className="h-3 w-3 shrink-0 animate-spin text-primary" />
                : <Clapperboard className="h-3 w-3 shrink-0 text-muted-foreground" />}
              <span className="min-w-0 flex-1 truncate text-[13px]">
                {run.topic ?? <span className="mono text-muted-foreground">{run.runId}</span>}
              </span>
            </button>
          ))
        )}
      </nav>

      <a
        href="#/history"
        className="flex items-center gap-2 border-t border-border px-4 py-3 text-xs
                   text-muted-foreground transition hover:text-foreground"
      >
        <Clock className="h-3.5 w-3.5" /> All history
      </a>
    </aside>
  );
}
