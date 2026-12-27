import { useEffect, useState } from "react";
import { Coins, Workflow, Wrench } from "lucide-react";
import { Card } from "@/components/ui/card";

/** A recipe change, said in the thread whoever made it (ADR 0045): the graph beside it is drawn from the same message. */
export function RecipeTurn({ described, by, next }: { described: string[]; by: string; next?: string | undefined }) {
  return (
    <Card className="px-3.5 py-3">
      <p className="mb-1.5 flex items-center gap-2 text-xs text-muted-foreground">
        <Workflow className="h-3 w-3" /> {by === "hand" ? "You changed the recipe" : "Recipe changed"} — the next film uses it
      </p>
      {described.map((d) => <p key={d} className="mono text-xs">{d}</p>)}
      {next !== undefined && <p className="mt-1.5 text-sm">{next}</p>}
    </Card>
  );
}

/** Above three Colab units the run waits for a yes (decision 8). */
export function EstimateTurn({ says, onConfirm }: { says: string; onConfirm?: (() => void) | undefined }) {
  return (
    <Card className="flex items-center justify-between gap-3 px-3.5 py-3 text-sm">
      <span className="flex items-center gap-2"><Coins className="h-3.5 w-3.5 text-accent" /> This would cost {says}.</span>
      {onConfirm !== undefined && (
        <button type="button" onClick={onConfirm} className="shrink-0 rounded-md bg-primary px-3 py-1 text-xs text-primary-foreground">Run it</button>
      )}
    </Card>
  );
}

/**
 * A film that failed, said by the chat (owner, 2026-12-27): it reads the node's log itself, says in
 * one plain line what went wrong, and offers the fix when the recipe has one. Nobody is shown a log.
 */
export function FailedTurn({ runId, onFix }: { runId: string; onFix?: (() => void) | undefined }) {
  const [found, setFound] = useState<{ says: string; fix?: { says: string } }>();
  useEffect(() => {
    let live = true;
    void fetch(`/api/runs/${runId}/diagnosis`)
      .then((r) => (r.ok ? r.json() as Promise<{ says: string; fix?: { says: string } }> : undefined))
      .then((d) => { if (live) setFound(d); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [runId]);
  if (found === undefined) return null;
  return (
    <Card className="flex items-center justify-between gap-3 border-destructive/40 px-3.5 py-3 text-sm">
      <span className="flex items-start gap-2"><Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" /> {found.says}</span>
      {found.fix !== undefined && onFix !== undefined && (
        <button type="button" onClick={onFix} className="shrink-0 rounded-md bg-primary px-3 py-1 text-xs text-primary-foreground">{found.fix.says}</button>
      )}
    </Card>
  );
}
