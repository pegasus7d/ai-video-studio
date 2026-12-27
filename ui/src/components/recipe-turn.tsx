import { useEffect, useState } from "react";
import { Coins, Workflow, Wrench } from "lucide-react";
import { Card } from "@/components/ui/card";
import { plainOps, plainReason } from "@/lib/plain-words";
import type { OpAbout, RecipeOp } from "@/lib/recipe-types";

/** A recipe change, said in the thread whoever made it (ADR 0045): the graph beside it is drawn from the same message. */
export function RecipeTurn({ described, ops = [], about, units, by, next }: {
  described: string[]; ops?: RecipeOp[] | undefined; about?: OpAbout[] | undefined; units?: number | undefined; by: string; next?: string | undefined;
}) {
  // A recipe picked or saved has no ops: the server's own words say it.
  const lines = ops.length === 0 ? described : plainOps(ops, about, units);
  return (
    <Card className="px-3.5 py-3">
      <p className="mb-1.5 flex items-center gap-2 text-xs text-muted-foreground">
        <Workflow className="h-3 w-3" /> {by === "hand" ? "You changed the recipe" : "Recipe changed"} — the next film uses it
      </p>
      {lines.map((d) => <p key={d} className="text-sm">{d}</p>)}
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
export function FailedTurn({ runId, reason, onFix, onSteps }: { runId: string; reason?: string | undefined; onFix?: (() => void) | undefined; onSteps?: (() => void) | undefined }) {
  const [found, setFound] = useState<{ says: string; fix?: { says: string } }>();
  useEffect(() => {
    let live = true;
    void fetch(`/api/runs/${runId}/diagnosis`)
      .then((r) => (r.ok ? r.json() as Promise<{ says: string; fix?: { says: string } }> : undefined))
      .then((d) => { if (live) setFound(d); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [runId]);
  return (
    <Card className="flex items-center justify-between gap-3 border-destructive/40 px-3.5 py-3 text-sm">
      <span className="flex items-start gap-2"><Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" /> <span>{found === undefined ? `This film did not finish.${reason === undefined ? "" : ` ${reason}`}` : plainReason(found.says)}</span></span>
      <span className="flex shrink-0 items-center gap-2">
        {onSteps !== undefined && (
          <button type="button" onClick={onSteps} className="rounded-md border border-border px-3 py-1 text-xs hover:border-primary/50">Show steps</button>
        )}
        {found?.fix !== undefined && onFix !== undefined && (
          <button type="button" onClick={onFix} className="rounded-md bg-primary px-3 py-1 text-xs text-primary-foreground">{plainReason(found.fix.says)}</button>
        )}
      </span>
    </Card>
  );
}
