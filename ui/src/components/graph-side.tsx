import { useState } from "react";
import { Workflow, X } from "lucide-react";
import { EpisodePanel } from "@/components/episode-panel";
import { GraphPanel } from "@/components/graph-panel";
import { useRecipe } from "@/lib/use-recipe";
import { useRun } from "@/lib/use-run";
import { openWorkflow, useAsked, useWorkflowOpen } from "@/lib/workflow-open";
import { cn } from "@/lib/utils";

/**
 * The workflow panel (ADR 0045, decision 4), closed until asked for. A wide window splits:
 * chat left, workflow right. A narrow one shows it over the chat, as a tab would.
 */
export function GraphSide({ threadId, runId, version, ensureThread, onChanged }: {
  threadId: string | undefined; runId: string | undefined;
  /** Grows with the conversation; each step asks for the recipe again. */
  version: number;
  ensureThread: () => Promise<string>; onChanged: () => void;
}) {
  const asked = useAsked(runId);
  const run = useRun(asked?.runId ?? runId);
  const [tab, setTab] = useState<"film" | "episode">("film");
  const { open, set } = useWorkflowOpen(run, threadId === undefined);
  // Asked again as the film moves: which recipe a run took is only on record once it has started.
  const moved = run === undefined ? 0 : 1 + run.stages.filter((s) => s.status !== "pending").length;
  const recipe = useRecipe(threadId, version + moved, { ensureThread, onChanged });

  if (!open || recipe.view === undefined) {
    return (
      <button type="button" onClick={() => set(true)}
              className="absolute right-4 top-3 z-10 flex items-center gap-1.5 rounded-md border border-border bg-card/80 px-2.5 py-1.5 text-xs text-muted-foreground hover:text-foreground">
        <Workflow className="h-3.5 w-3.5" /> Workflow
      </button>
    );
  }
  return (
    <aside aria-label="workflow" className="fixed inset-0 z-20 flex flex-col bg-background lg:static lg:z-auto lg:h-screen lg:w-[40%] lg:min-w-[24rem] lg:border-l lg:border-border">
      <div className="flex items-center justify-between px-3 pt-2 text-xs font-medium">
        <span className="flex items-center gap-1.5"><Workflow className="h-3.5 w-3.5" /> Workflow
          {(["film", "episode"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={t === tab} onClick={() => setTab(t)} className={cn("ml-1 rounded-md px-2 py-0.5 font-normal", t === tab ? "bg-muted text-foreground" : "text-muted-foreground")}>
              {t === "film" ? "This film" : "Episode"}
            </button>
          ))}
        </span>
        <button type="button" onClick={() => openWorkflow(false)} aria-label="Close the workflow" title="Close" className="rounded-md p-1 text-muted-foreground hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1">
        {tab === "episode" ? <EpisodePanel version={version} /> : <GraphPanel view={recipe.view} recipes={recipe.recipes} run={run} focus={asked} error={recipe.error}
                    onOps={recipe.apply} onWorkflow={recipe.addWorkflow} onPick={recipe.pick} onSave={recipe.save} />}
      </div>
    </aside>
  );
}
