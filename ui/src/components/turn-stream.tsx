import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertCircle, ChevronRight, Clapperboard, Lightbulb, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";

/**
 * A director turn, watched as it happens (plan 07 §4.6).
 *
 * It replaces a card that polled every 400 ms, whose premise — a turn is seconds
 * long with four updates — went with loop v2: a turn can now hold a render. The
 * server streams the turn's events (AG-UI names) live, and replays the same events
 * from `tool_calls` after a reload, so this one fold is both the live view and the
 * history. Each call is a row: what it was for in the person's words, the model's
 * one-sentence reason, and — open the row — its arguments and its result. A refusal
 * stays on screen with its code, and the next attempt sits beneath it.
 *
 * assistant-ui was trialled for these rows and dropped: it wants the turn converted
 * into its own thread model inside its own runtime, 0.37 MB minified, and the rows
 * would still be ours (docs/experiments.md, `stream`).
 */
type Event = { type: string } & Record<string, unknown>;
export interface TurnReply { kind: string; head?: string; described?: string[]; question?: string; reason?: string }
interface Call {
  id: string; name: string; why?: string; args?: string;
  result?: { ok: boolean; code?: string; content: string; durationMs: number };
  runs: string[];
}

/** What a call is for, said the way a person waiting would say it. */
const SAID: Record<string, string> = {
  read_timeline: "reading the film", check_film: "checking what is weak",
  probe_video: "looking at the rendered file", propose_edit: "staging the changes",
  render: "starting the render", look: "measuring the result", plan: "planning the steps",
};

function fold(events: ReadonlyArray<Event>): { calls: Call[]; reply?: TurnReply } {
  const calls: Call[] = [];
  const byId = new Map<string, Call>();
  let why: string | undefined;
  let reply: TurnReply | undefined;
  for (const e of events) {
    const id = String(e["toolCallId"] ?? "");
    if (e.type === "REASONING_MESSAGE_CONTENT") why = String(e["delta"]);
    else if (e.type === "TOOL_CALL_START") {
      const c: Call = { id, name: String(e["toolCallName"]), runs: [], ...(why === undefined ? {} : { why }) };
      why = undefined;
      byId.set(id, c);
      calls.push(c);
    } else if (e.type === "TOOL_CALL_ARGS") {
      const c = byId.get(id);
      if (c !== undefined) c.args = String(e["delta"]);
    } else if (e.type === "TOOL_CALL_RESULT") {
      const c = byId.get(id);
      if (c !== undefined) {
        c.result = { ok: e["ok"] === true, content: String(e["content"] ?? ""), durationMs: Number(e["durationMs"] ?? 0),
          ...(typeof e["code"] === "string" ? { code: e["code"] } : {}) };
      }
    } else if (e.type === "CUSTOM" && e["name"] === "run") {
      const runId = (e["value"] as { runId?: unknown } | undefined)?.runId;
      if (typeof runId === "string") calls.at(-1)?.runs.push(runId);
    } else if (e.type === "RUN_FINISHED") reply = (e["result"] ?? { kind: "refused" }) as TurnReply;
  }
  return { calls, ...(reply === undefined ? {} : { reply }) };
}

/** JSON indented for reading; anything else as it came. */
const pretty = (text: string): string => {
  try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
};

export function TurnStream({ turnId, runCard, onReply }: {
  turnId: string;
  /** The existing run card, for a call that started a run — embedded, not re-made. */
  runCard?: (runId: string) => ReactNode;
  /** How the turn ended: a staged edit moves where the chat stands. */
  onReply?: ((reply: TurnReply) => void) | undefined;
}) {
  const heard = useRef(onReply);
  heard.current = onReply;
  const [events, setEvents] = useState<Event[]>([]);
  const [lost, setLost] = useState(false);

  useEffect(() => {
    const source = new EventSource(`/api/turns/${turnId}/events`);
    let finished = false;
    source.onmessage = (m: MessageEvent<string>) => {
      const e = JSON.parse(m.data) as Event;
      // Every stream, first or after a reconnect, starts from RUN_STARTED: begin again
      // rather than append, or a reconnect doubles every row.
      setEvents((prev) => (e.type === "RUN_STARTED" ? [e] : [...prev, e]));
      if (e.type === "RUN_FINISHED") { finished = true; source.close(); heard.current?.((e["result"] ?? { kind: "refused" }) as TurnReply); }
    };
    // ponytail: no retry; a dropped stream is said, and saying it again starts afresh.
    source.onerror = () => { if (!finished) { source.close(); setLost(true); } };
    return () => source.close();
  }, [turnId]);

  if (lost) {
    return (
      <Card className="flex items-start gap-2 border-destructive/40 px-3.5 py-3 text-sm">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
        <span>I lost track of that one. Say it again and I will try afresh.</span>
      </Card>
    );
  }

  const { calls, reply } = fold(events);
  return (
    <Card className="px-3.5 py-3">
      {reply === undefined && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" /> thinking
        </p>
      )}
      {calls.length > 0 && (
        <ul className="mt-1.5 space-y-1">
          {calls.map((c) => <CallRow key={c.id} call={c} runCard={runCard} />)}
        </ul>
      )}
      {reply !== undefined && <ReplyView reply={reply} />}
    </Card>
  );
}

function CallRow({ call: c, runCard }: { call: Call; runCard?: ((runId: string) => ReactNode) | undefined }) {
  const r = c.result;
  return (
    <li data-tool-call={c.name} className="text-[13px]">
      <details className="group">
        <summary className="cursor-pointer list-none text-muted-foreground">
          <span className="flex items-center gap-1.5">
          <ChevronRight className="h-3 w-3 shrink-0 transition-transform group-open:rotate-90" />
          <span>{SAID[c.name] ?? c.name}</span>
          <span className="font-mono text-[11px] text-muted-foreground/60">{c.name}</span>
          {r === undefined && <Loader2 className="h-3 w-3 animate-spin" />}
          {r !== undefined && <span className="tabular-nums text-[11px] text-muted-foreground/60">{r.durationMs} ms</span>}
          {r !== undefined && !r.ok && <span className="text-[11px] text-destructive">{r.code ?? "refused"}</span>}
          </span>
          {/* In the summary, so an opened row keeps its reason next to its name. */}
          {c.why !== undefined && <span className="block pl-4 text-[12px] italic text-muted-foreground/80">{c.why}</span>}
        </summary>
        <div className="mt-1 space-y-1 pl-4">
          {c.args !== undefined && <pre className="overflow-x-auto text-[11px] text-muted-foreground/80">{pretty(c.args)}</pre>}
          {r?.ok === true && <pre className="overflow-x-auto text-[11px] text-muted-foreground/80">{pretty(r.content)}</pre>}
        </div>
      </details>
      {/* The refusal's reason is the whole point of keeping it: on the row, not behind a click. */}
      {r !== undefined && !r.ok && <p className="pl-4 text-[11px] text-muted-foreground/70">{r.content}</p>}
      {runCard !== undefined && c.runs.map((id) => <div key={id} className="mt-1.5">{runCard(id)}</div>)}
    </li>
  );
}

function ReplyView({ reply: r }: { reply: TurnReply }) {
  if (r.kind === "staged") {
    return (
      <div className="mt-2 border-t border-border/60 pt-2">
        <p className="mb-1.5 flex items-center gap-2 text-xs text-muted-foreground">
          <Clapperboard className="h-3 w-3" /> staged — say "render" when ready
        </p>
        {(r.described ?? []).map((d) => <p key={d} className="text-sm">{d}</p>)}
      </div>
    );
  }
  if (r.kind === "ask") {
    return (
      <p className="mt-2 flex items-center gap-2 border-t border-border/60 pt-2 text-sm">
        <Lightbulb className="h-3.5 w-3.5 text-accent" /> {r.question}
      </p>
    );
  }
  return (
    <p className="mt-2 flex items-start gap-2 border-t border-border/60 pt-2 text-sm">
      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
      <span>{r.reason ?? "I could not do that one."}</span>
    </p>
  );
}
