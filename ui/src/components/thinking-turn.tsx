import { useEffect, useState } from "react";
import { Clapperboard, Lightbulb, AlertCircle, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { TurnTrace } from "@/components/turn-trace";

/**
 * What a person sees during the eight seconds a director takes.
 *
 * Before this they saw nothing at all and then a finished card. The steps are the
 * reassuring part — that it read the film before it changed it — and they were the
 * part nobody ever saw.
 *
 * Polled rather than streamed over SSE. A turn is seconds long and makes four
 * updates at most; a second event-stream alongside the run's would be more moving
 * parts than the problem has.
 */
interface Live {
  readonly status: "thinking" | "done";
  readonly steps: ReadonlyArray<string>;
  readonly reply?: {
    kind: string; described?: string[]; question?: string; reason?: string; turnId?: string;
  };
}

export function ThinkingTurn({ turnId }: { turnId: string }) {
  const [live, setLive] = useState<Live>({ status: "thinking", steps: [] });
  const [lost, setLost] = useState(false);

  useEffect(() => {
    if (live.status === "done" || lost) return;
    let stop = false;
    const tick = async (): Promise<void> => {
      try {
        const res = await fetch(`/api/turns/${turnId}`);
        if (!res.ok) throw new Error(String(res.status));
        if (!stop) setLive(await res.json() as Live);
      } catch {
        if (!stop) setLost(true);
      }
    };
    void tick();
    const id = setInterval(() => void tick(), 400);
    return () => { stop = true; clearInterval(id); };
  }, [turnId, live.status, lost]);

  if (lost) {
    return (
      <Card className="flex items-start gap-2 border-destructive/40 px-3.5 py-3 text-sm">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
        <span>I lost track of that one. Say it again and I will try afresh.</span>
      </Card>
    );
  }

  const r = live.reply;
  if (live.status === "done" && r !== undefined) {
    if (r.kind === "staged") {
      return (
        <Card className="px-3.5 py-3">
          <p className="mb-1.5 flex items-center gap-2 text-xs text-muted-foreground">
            <Clapperboard className="h-3 w-3" /> staged — say "render" when ready
          </p>
          {(r.described ?? []).map((d) => <p key={d} className="text-sm">{d}</p>)}
          <TurnTrace turnId={turnId} />
        </Card>
      );
    }
    if (r.kind === "ask") {
      return (
        <Card className="px-3.5 py-3">
          <p className="mb-1 flex items-center gap-2 text-sm">
            <Lightbulb className="h-3.5 w-3.5 text-accent" /> {r.question}
          </p>
          <TurnTrace turnId={turnId} />
        </Card>
      );
    }
    return (
      <Card className="flex items-start gap-2 border-destructive/40 px-3.5 py-3 text-sm">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
        <span>{r.reason ?? "I could not do that one."}</span>
      </Card>
    );
  }

  return (
    <Card className="px-3.5 py-3">
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" /> thinking
      </p>
      {/* Each step stays once it has happened, rather than replacing the last. A
          line that overwrites itself is a spinner with extra steps; a list is a
          record of what it did, which is what makes the wait tolerable. */}
      {live.steps.length > 0 && (
        <ul className="mt-1.5 space-y-0.5">
          {live.steps.map((s, i) => (
            <li key={`${i}-${s}`} className="text-[13px] text-muted-foreground">{s}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}
