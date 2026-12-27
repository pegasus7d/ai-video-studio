import { useEffect, useMemo, useRef, useState } from "react";
import { GraphFlow } from "@/components/graph-flow";
import { NodeInspector } from "@/components/node-inspector";
import { StepList } from "@/components/step-list";
import { plainReason, plainSummary } from "@/lib/plain-words";
import { plainNode, stepsOf } from "@/lib/steps";
import { cn } from "@/lib/utils";
import type { Asked } from "@/lib/workflow-open";
import type { RecipeOp, RecipeView } from "@/lib/recipe-types";
import type { RunView } from "@/lib/types";

/**
 * The workflow beside the chat (ADR 0045). First a short line of steps in plain words, lit by
 * the run (owner, 2026-12-27: "make it simple"); "show all steps" is the whole graph with its wires.
 * It keeps only which step is open. Everything drawn comes from the server's view, and every
 * change goes up as an op, so the chat and the hand cannot disagree.
 */
interface Props {
  view: RecipeView;
  recipes: string[];
  run?: RunView | undefined;
  /** The card to open on, when the panel was asked for by a film in the chat. */
  focus?: Asked | undefined;
  error?: string | undefined;
  onOps: (ops: RecipeOp[]) => void;
  /** A ComfyUI workflow file dropped on the + under a card (ADR 0049). */
  onWorkflow?: ((file: File, after: string) => void) | undefined;
  onPick: (id: string) => void;
  onSave: (id: string) => void;
}

export function GraphPanel({ view, recipes, run, focus, error, onOps, onWorkflow, onPick, onSave }: Props) {
  const [open, setOpen] = useState<string>();
  const [all, setAll] = useState(false);
  const [name, setName] = useState("");
  const { graph } = view;
  const stages = useMemo(() => new Map((run?.stages ?? []).map((s) => [s.stage, s])), [run]);
  // A failed film: the chat's one line about it goes on the step it stopped at.
  const [reason, setReason] = useState<{ node: string; says: string }>();
  const failed = run?.status === "failed" ? run.runId : undefined;
  useEffect(() => {
    setReason(undefined);
    if (failed === undefined) return;
    let live = true;
    void fetch(`/api/runs/${failed}/diagnosis`).then((r) => (r.ok ? r.json() as Promise<{ node: string; says: string }> : undefined))
      .then((d) => { if (live) setReason(d === undefined ? undefined : { ...d, says: plainReason(d.says) }); }).catch(() => undefined);
    return () => { live = false; };
  }, [failed]);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus?.step === undefined) return;
    setOpen(focus.step);
    list.current?.querySelector(`[data-step="${focus.step}"]`)?.scrollIntoView({ block: "nearest" });
  }, [focus]);
  const opened = graph.nodes.find((n) => n.id === open);
  const plain = open === undefined ? "" : plainNode(open, opened?.name);
  const field = "h-7 rounded-md border border-border bg-card px-2 text-xs";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-xs">
        <select aria-label="recipe" className={field} value={view.base} onChange={(e) => onPick(e.target.value)}>
          {[...new Set([view.base, ...recipes])].map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        {view.edited && <span className="text-muted-foreground">changed here</span>}
        <span className="text-muted-foreground">a minute of film: {view.estimate.says}</span>
        <label className="flex items-center gap-1 text-muted-foreground">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> show all steps
        </label>
        <form className="ml-auto flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); if (name.trim() !== "") onSave(name.trim()); }}>
          <input aria-label="save as" placeholder="save as…" className={cn(field, "w-28")} value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className={cn(field, "hover:border-primary/50")}>Save</button>
        </form>
      </header>
      {/* With a card open the refusal is beside the change; with none, here, or a refused + would say nothing. */}
      {error !== undefined && opened === undefined && <p role="alert" className="mx-3 mt-2 rounded-md border border-destructive/40 px-2 py-1.5 text-xs">{error}</p>}
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto">
        {all
          ? <GraphFlow graph={graph} stages={stages} open={open} onOpen={setOpen} onOps={onOps} />
          : <StepList steps={stepsOf(graph, run, false, reason)} runId={run?.runId} open={open} onOpen={(id) => setOpen(id === open ? undefined : id)} onOps={onOps} onWorkflow={onWorkflow} />}
      </div>
      {opened !== undefined && (
        <div className="max-h-[48%] overflow-y-auto border-t border-border">
          <NodeInspector node={opened} title={plain} summary={plainSummary(plain, opened)} stage={stages.get(opened.id)} runId={run?.runId} error={error} onOps={onOps} />
        </div>
      )}
    </div>
  );
}
