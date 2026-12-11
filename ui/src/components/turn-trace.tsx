import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * "Show the reasoning", under a card a director produced.
 *
 * Closed by default: a person reading their film does not want a debugger, and a
 * trace that is always open makes every staged edit look like an incident. Open, it
 * answers the only question that matters when an edit looks wrong — what did it
 * actually read, and what did it try that failed.
 *
 * Fetched when opened rather than with the card, because most cards are never
 * opened and a trace is the larger half of the payload.
 */
interface Call {
  readonly seq: number;
  readonly tool: string;
  readonly ok: boolean;
  readonly code?: string;
  readonly detail?: string;
  readonly durationMs: number;
}

interface Summary {
  readonly calls: number;
  readonly refused: number;
  readonly durationMs: number;
  readonly caller: string;
}

export function TurnTrace({ turnId, defaultOpen = false }: {
  turnId: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [data, setData] = useState<{ calls: Call[]; summary: Summary } | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!open || data !== null || missing) return;
    void (async () => {
      try {
        const res = await fetch(`/api/turns/${turnId}`);
        if (!res.ok) { setMissing(true); return; }
        setData(await res.json() as { calls: Call[]; summary: Summary });
      } catch {
        setMissing(true);
      }
    })();
  }, [open, turnId, data, missing]);

  return (
    <div className="mt-2 border-t border-border/60 pt-2">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1 text-[11px] text-muted-foreground
                   transition hover:text-foreground"
      >
        <ChevronRight className={cn("h-3 w-3 transition-transform", open && "rotate-90")} />
        Show the reasoning
      </button>

      {open && missing && (
        <p className="mt-1 px-4 text-[11px] text-muted-foreground/70">
          Nothing recorded for this turn.
        </p>
      )}

      {open && data !== null && (
        <div className="mt-1 px-4">
          <p className="text-[11px] text-muted-foreground/70">
            {data.summary.calls} calls, {data.summary.refused} refused ·{" "}
            {data.summary.durationMs} ms · {data.summary.caller}
          </p>
          <ul className="mt-1 space-y-0.5">
            {data.calls.map((c) => (
              <li key={c.seq} data-tool-call={c.tool} className="text-[11px]">
                <span className="font-mono text-muted-foreground">
                  {c.tool}
                </span>{" "}
                <span className="tabular-nums text-muted-foreground/60">
                  {c.durationMs} ms
                </span>{" "}
                {c.ok
                  ? <span className="text-muted-foreground/60">ok</span>
                  : <span className="text-destructive">{c.code}</span>}
                {/* The detail is the whole reason to keep a refusal, so it gets its
                    own line rather than being truncated into the one above. */}
                {!c.ok && c.detail !== undefined && (
                  <span className="block pl-2 text-muted-foreground/70">{c.detail}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
