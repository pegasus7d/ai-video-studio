import { useEffect, useState, type ComponentType } from "react";
import { Plus, Workflow, AudioLines, BookOpen, Clapperboard, Film, Image as ImageIcon, Mic, MonitorPlay, Music, Scissors, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Step, StepStatus } from "@/lib/steps";
import type { NodeTrace, RecipeOp } from "@/lib/recipe-types";

/**
 * The film's steps as one straight line of big cards (owner, 2026-12-27): an icon, a plain
 * name, one line of status, and a small look at what the step made. Colour is the status:
 * grey waiting, blue running, green done, red failed. Tool and settings only on a click.
 */
const ICON: Record<string, ComponentType<{ className?: string }>> = {
  workflow: Workflow, script: BookOpen, beats: Clapperboard, tts: Mic, image: ImageIcon, video: Film, music: Music, finish: Sparkles, compose: Scissors, render: MonitorPlay,
};
const COLOUR: Record<StepStatus, { card: string; ink: string }> = {
  off: { card: "border-dashed border-border opacity-50", ink: "text-muted-foreground" },
  waiting: { card: "border-border", ink: "text-muted-foreground" },
  running: { card: "border-running bg-running/10", ink: "text-running" },
  done: { card: "border-success/60 bg-success/5", ink: "text-success" },
  failed: { card: "border-destructive bg-destructive/10", ink: "text-destructive" },
};
const fileUrl = (path: string): string => `/api/file?path=${encodeURIComponent(path)}`;

/** The first thing the step made, small: a picture, a clip's first frame, or a mark for sound. */
function Thumb({ runId, step }: { runId: string; step: string }) {
  const [path, setPath] = useState<string>();
  useEffect(() => {
    let live = true;
    void fetch(`/api/runs/${runId}/trace?stage=${step}`)
      .then((r) => r.json() as Promise<NodeTrace>)
      .then((t) => { if (live) setPath(t.units.flatMap((u) => u.paths).find((p) => /\.(png|jpe?g|webp|mp4|webm|mov|wav|m4a|mp3)$/u.test(p))); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [runId, step]);
  if (path === undefined) return null;
  const box = "h-12 w-12 shrink-0 rounded-md object-cover";
  if (/\.(png|jpe?g|webp)$/u.test(path)) return <img src={fileUrl(path)} alt="" loading="lazy" className={box} />;
  if (/\.(mp4|webm|mov)$/u.test(path)) return <video src={fileUrl(path)} muted preload="metadata" className={box} />;
  return <span className={cn(box, "flex items-center justify-center bg-muted")}><AudioLines className="h-5 w-5 text-muted-foreground" /></span>;
}

/** The small + under a card (ADR 0049): what can go after this step. Closed until it is pressed. */
function AddAfter({ step, onOps, onWorkflow }: { step: Step; onOps: (ops: RecipeOp[]) => void; onWorkflow?: ((file: File, after: string) => void) | undefined }) {
  const [open, setOpen] = useState(false);
  const pick = (op: RecipeOp): void => { setOpen(false); onOps([op]); };
  return (
    <span className="mx-auto flex flex-col items-center gap-1 py-0.5">
      <button type="button" aria-label={`Add a step after ${step.name}`} aria-expanded={open} onClick={() => setOpen(!open)}
              className="flex h-4 w-4 items-center justify-center rounded-full border border-border text-muted-foreground opacity-60 hover:border-primary/60 hover:opacity-100">
        <Plus className="h-3 w-3" />
      </button>
      {open && step.kind !== "workflow" && (
        <button type="button" onClick={() => pick({ op: "add-node", like: step.id, after: step.id })}
                className="rounded-md border border-border px-2 py-1 text-xs hover:border-primary/50">
          Another {step.name.replace(/ \d+$/u, "")} step
        </button>
      )}
      {open && onWorkflow !== undefined && (
        <label className="cursor-pointer rounded-md border border-border px-2 py-1 text-xs hover:border-primary/50">
          A ComfyUI workflow…
          <input type="file" accept=".json,application/json" aria-label="A ComfyUI workflow file" className="sr-only"
                 onChange={(e) => { const file = e.target.files?.[0]; setOpen(false); if (file !== undefined) onWorkflow(file, step.id); }} />
        </label>
      )}
    </span>
  );
}

export function StepList({ steps, runId, open, onOpen, onOps, onWorkflow }: {
  steps: Step[]; runId?: string | undefined; open?: string | undefined; onOpen: (id: string) => void;
  /** Given, a + sits under each card that can have a step added after it. */
  onOps?: ((ops: RecipeOp[]) => void) | undefined;
  /** A workflow file picked under a card: it becomes a step after that card, if it fits there. */
  onWorkflow?: ((file: File, after: string) => void) | undefined;
}) {
  return (
    <ol aria-label="steps" className="mx-auto flex max-w-md flex-col items-stretch px-4 py-4">
      {steps.map((s, i) => {
        const Icon = ICON[s.kind] ?? Film;
        return (
          <li key={s.id} className="flex flex-col items-stretch">
            {i > 0 && <span aria-hidden className="mx-auto h-4 w-px bg-border" />}
            <button type="button" data-step={s.id} data-status={s.status} onClick={() => onOpen(s.id)} aria-pressed={open === s.id}
                    className={cn("flex items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition hover:brightness-125", COLOUR[s.status].card, open === s.id && "ring-1 ring-primary")}>
              <Icon className={cn("h-5 w-5 shrink-0", COLOUR[s.status].ink)} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{s.name}</span>
                <span className={cn("block text-xs", s.status === "failed" ? "text-destructive" : "text-muted-foreground")}>{s.line}</span>
              </span>
              {runId !== undefined && s.status === "done" && <Thumb runId={runId} step={s.id} />}
            </button>
            {onOps !== undefined && !s.node.pure && <AddAfter step={s} onOps={onOps} onWorkflow={onWorkflow} />}
          </li>
        );
      })}
    </ol>
  );
}
