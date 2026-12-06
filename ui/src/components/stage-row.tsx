import { useState } from "react";
import { ChevronRight, Circle, CircleCheck, CircleX, Loader2, MinusCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import type { StageView } from "@/lib/types";

const ICON = {
  pending: <Circle className="h-3.5 w-3.5 text-muted-foreground/50" />,
  running: <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />,
  done: <CircleCheck className="h-3.5 w-3.5 text-success" />,
  failed: <CircleX className="h-3.5 w-3.5 text-destructive" />,
  skipped: <MinusCircle className="h-3.5 w-3.5 text-muted-foreground/50" />,
} as const;

function elapsed(stage: StageView): string {
  if (stage.startedAt === undefined) return "";
  const ms = (stage.endedAt ?? Date.now()) - stage.startedAt;
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

export function StageRow({ stage, defaultOpen }: { stage: StageView; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const pct = stage.units === 0
    ? (stage.status === "done" ? 100 : 0)
    : Math.round((stage.completed / stage.units) * 100);

  // "0 to run, 14 reused" is the cache working, not a stage that did nothing. Saying
  // which is which is most of the value of showing this at all.
  const summary = stage.status === "pending" ? "waiting"
    : stage.status === "skipped" ? (stage.skipReason ?? "skipped")
    : stage.units === 0 ? `all ${stage.reused} reused`
    : `${stage.completed}/${stage.units}` + (stage.reused > 0 ? ` · ${stage.reused} reused` : "");

  const lines = [
    ...stage.notes.map((text) => ({ text, bad: false })),
    ...stage.errors.map((text) => ({ text, bad: true })),
  ];

  return (
    <Card className="overflow-hidden">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left hover:bg-muted/40">
          {ICON[stage.status]}
          <span className={cn("w-[66px] font-semibold", stage.status === "pending" && "text-muted-foreground")}>
            {stage.stage}
          </span>
          <span className="flex-1 truncate text-muted-foreground">{summary}</span>
          {stage.providerId !== "" && (
            <Badge variant={stage.status === "pending" ? "default" : stage.status}>
              {stage.providerId}
            </Badge>
          )}
          <span className="w-14 text-right tabular-nums text-muted-foreground">{elapsed(stage)}</span>
          <ChevronRight className={cn("h-3 w-3 text-muted-foreground transition-transform", open && "rotate-90")} />
        </CollapsibleTrigger>

        {stage.status === "running" && stage.units > 0 && <Progress value={pct} />}

        <CollapsibleContent>
          <div className="border-t border-border px-3 py-2 pl-[38px]">
            {lines.length === 0
              ? <p className="text-muted-foreground/70">no output yet</p>
              : lines.map((line, i) => (
                  <p
                    key={i}
                    className={cn(
                      "whitespace-pre-wrap break-words py-[1px]",
                      line.bad ? "text-destructive"
                        : i === lines.length - 1 ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {line.text}
                  </p>
                ))}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}
