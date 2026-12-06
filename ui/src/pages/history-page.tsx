import { useEffect, useState } from "react";
import { Clapperboard, Loader2, Search } from "lucide-react";
import { Sidebar } from "@/components/sidebar";
import { useThread } from "@/lib/use-thread";
import { cn } from "@/lib/utils";
import type { RunView } from "@/lib/types";

/**
 * Everything this machine has made, read the way a person remembers it: by when,
 * and by what it was about.
 *
 * Grouped by day and titled with the topic rather than the run id, because
 * `run_mxc57ki5` tells nobody anything. The ids stay visible but secondary — they
 * are what you need when something has gone wrong, not when you are looking for a
 * video.
 *
 * Reads the server's list rather than keeping its own: the manifest is the record,
 * and a second list would be a second truth (ADR 0010).
 */
function bucketOf(ms: number): string {
  const day = 86_400_000;
  const midnight = new Date().setHours(0, 0, 0, 0);
  if (ms >= midnight) return "Today";
  if (ms >= midnight - day) return "Yesterday";
  if (ms >= midnight - day * 7) return "Previous 7 days";
  if (ms >= midnight - day * 30) return "Previous 30 days";
  return "Older";
}

const ORDER = ["Today", "Yesterday", "Previous 7 days", "Previous 30 days", "Older"];

function when(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function took(run: RunView): string {
  const s = Math.round(((run.endedAt ?? Date.now()) - run.startedAt) / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m`;
}

export function HistoryPage() {
  const thread = useThread();
  const [runs, setRuns] = useState<RunView[]>([]);
  const [query, setQuery] = useState("");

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

  const q = query.trim().toLowerCase();
  const shown = q === ""
    ? runs
    : runs.filter((r) => `${r.topic ?? ""} ${r.runId}`.toLowerCase().includes(q));

  const groups = new Map<string, RunView[]>();
  for (const run of shown) {
    const key = bucketOf(run.startedAt);
    groups.set(key, [...(groups.get(key) ?? []), run]);
  }

  /** The rail hands a run to the chat the same way a row does: one key, one route. */
  const open = (runId: string): void => {
    localStorage.setItem("avs.resume", runId);
    window.location.hash = "";
  };

  return (
    <div className="flex h-screen">
      <Sidebar
        threads={thread.threads}
        onNew={() => { void thread.start().then(() => { window.location.hash = ""; }); }}
        onPick={(id) => { thread.open(id); window.location.hash = ""; }}
      />
      <main className="min-h-0 flex-1 overflow-y-auto px-6 pb-24 pt-6">
      <div className="mx-auto max-w-2xl">
      <header className="mb-5">
        <h1 className="text-xl font-semibold tracking-tight">History</h1>
      </header>

      <div className="relative mb-7">
        <Search className="absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search your videos…"
          className={cn(
            "w-full rounded-xl border border-border bg-card/60 py-2.5 pl-10 pr-3 text-sm",
            "placeholder:text-muted-foreground/70 focus:border-primary/50 focus:outline-none",
          )}
        />
      </div>

      {shown.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">
          {runs.length === 0 ? "Nothing made yet." : `Nothing matching “${query}”.`}
        </p>
      ) : (
        ORDER.filter((g) => groups.has(g)).map((group) => (
          <section key={group} className="mb-7">
            <h2 className="mb-1.5 px-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              {group}
            </h2>
            <div className="flex flex-col">
              {(groups.get(group) ?? []).map((run) => (
                <button
                  key={run.runId}
                  onClick={() => open(run.runId)}
                  className={cn(
                    "group flex items-center gap-3 rounded-lg px-3 py-2.5 transition",
                    "hover:bg-muted/60",
                  )}
                >
                  {run.status === "running"
                    ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
                    : <Clapperboard className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}

                  <span className="min-w-0 flex-1 truncate text-sm">
                    {run.topic ?? <span className="mono text-muted-foreground">{run.runId}</span>}
                  </span>

                  <span className="mono shrink-0 text-[11px] text-muted-foreground">
                    {run.status === "running" ? "rendering" : `${when(run.startedAt)} · ${took(run)}`}
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))
      )}
      </div>
      </main>
    </div>
  );
}
