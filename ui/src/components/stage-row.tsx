import { useState } from "react";
import { ChevronRight, Circle, CircleCheck, CircleX, Loader2, MinusCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import type { StageView } from "@/lib/types";

const ICON = {
  pending: <Circle className="h-3.5 w-3.5 text-muted-foreground/40" />,
  running: <Loader2 className="h-3.5 w-3.5 animate-spin text-primary-ink" />,
  done: <CircleCheck className="h-3.5 w-3.5 text-success" />,
  failed: <CircleX className="h-3.5 w-3.5 text-destructive" />,
  skipped: <MinusCircle className="h-3.5 w-3.5 text-muted-foreground/40" />,
} as const;

const isP0 = (note: string): boolean => note.startsWith("P0 ");


function seconds(ms: number): string {
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

function elapsed(stage: StageView): string {
  if (stage.startedAt === undefined) return "";
  return seconds((stage.endedAt ?? Date.now()) - stage.startedAt);
}

/**
 * One step of the run, opening and closing itself the way a reasoning panel does.
 *
 * Opening the page mid-run showed `script` spinning with a note already written and
 * that note invisible, while `image` — not started — sat expanded on "no output yet".
 * So: the working stage is open, a finished one folds away behind what it did, and a
 * collapsed working stage still shows its newest line in the header. A click overrides
 * all of it and that choice sticks, because the moment you want to read a finished
 * stage is exactly when it would otherwise close itself.
 */
export function StageRow({ stage }: { stage: StageView }) {
  const [override, setOverride] = useState<boolean>();
  const auto = stage.status === "running" || stage.status === "failed";
  const open = override ?? auto;

  const pct = stage.units === 0
    ? (stage.status === "done" ? 100 : 0)
    : Math.round((stage.completed / stage.units) * 100);

  const latest = stage.notes.at(-1);
  // A P0 film finding is a fault in what shipped; a grey note among eight hid one.
  const p0 = stage.notes.find(isP0);
  const counter = stage.units === 0
    ? `all ${stage.reused} reused`
    : `${stage.completed}/${stage.units}` + (stage.reused > 0 ? ` · ${stage.reused} reused` : "");

  // What the header says depends on what you can already see. Open, the notes are
  // right there, so the header counts units. Closed, it carries the newest line —
  // which is the whole reason to look at the page while something is running.
  const headline =
    stage.status === "pending" ? "waiting"
    : stage.status === "skipped" ? (stage.skipReason ?? "skipped")
    : stage.status === "done" && p0 !== undefined ? p0
    : stage.status === "done" && stage.notes.length > 0 && stage.startedAt !== undefined
      ? `thought for ${seconds((stage.endedAt ?? Date.now()) - stage.startedAt)}`
    : !open && stage.status === "running" && latest !== undefined ? latest
    : counter;

  const lines = [
    ...stage.notes.map((text) => ({ text, bad: isP0(text) })),
    ...stage.errors.map((text) => ({ text, bad: true })),
  ];

  return (
    <Card className={cn(
      "overflow-hidden transition-colors",
      stage.status === "running" && "border-primary/35",
      stage.status === "pending" && "opacity-55",
    )}>
      <Collapsible open={open} onOpenChange={setOverride}>
        <CollapsibleTrigger className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left hover:bg-muted/40">
          {ICON[stage.status]}
          <span className={cn("w-[66px] shrink-0 font-semibold",
            stage.status === "pending" && "text-muted-foreground")}>
            {stage.stage}
          </span>
          <span className={cn("flex-1 truncate",
            headline === p0 ? "text-destructive"
              : !open && stage.status === "running" ? "text-foreground" : "text-muted-foreground")}>
            {headline}
          </span>
          {stage.providerId !== "" && (
            <Badge variant={stage.status === "pending" ? "default" : stage.status}>
              {stage.providerId}
            </Badge>
          )}
          <span className="w-14 shrink-0 text-right tabular-nums text-muted-foreground">
            {elapsed(stage)}
          </span>
          <ChevronRight className={cn(
            "h-3 w-3 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
        </CollapsibleTrigger>

        {stage.status === "running" && stage.units > 0 && <Progress value={pct} />}

        <CollapsibleContent>
          <div className="border-t border-border px-3 py-2 pl-[38px]">
            {lines.length === 0 ? (
              <p className="text-muted-foreground/60">no output yet</p>
            ) : (
              lines.map((line, i) => (
                <p
                  key={`${i}-${line.text}`}
                  className={cn(
                    "animate-line whitespace-pre-wrap break-words py-[1px]",
                    line.bad ? "text-destructive"
                      : i === lines.length - 1 ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {line.text}
                </p>
              ))
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}
