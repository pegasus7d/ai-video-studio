import { useEffect, useRef, useState } from "react";
import { uploadUrl } from "@/components/composer";
import {
  AlertCircle, Clapperboard, Film, Image as ImageIcon, Lightbulb, ListVideo, Music, Undo2,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { TurnTrace } from "@/components/turn-trace";
import { TurnStream, type TurnReply } from "@/components/turn-stream";
import { FilmCheck, type EvidenceState, type Finding } from "@/components/film-check";
import { FrameGrid } from "@/components/frame-grid";
import { Hero } from "@/components/hero";
import { StageRow } from "@/components/stage-row";
import { EstimateTurn, FailedTurn, RecipeTurn } from "@/components/recipe-turn";
import { useFrames } from "@/lib/use-frames";
import { useRun } from "@/lib/use-run";
import type { Turn } from "@/lib/chat-types";

/**
 * One turn, rendered for what it is.
 *
 * A `run` turn holds only a runId and subscribes — so it is a LIVE view of that run,
 * not a frozen log line. That is what makes a stream work for something that takes
 * fifteen minutes: the message you posted keeps telling you the truth.
 */
export function ChatTurn({ turn, threadId, onReply, onMade, onSay }: {
  turn: Turn; threadId?: string | undefined;
  /** A director's turn ended. */
  onReply?: ((reply: TurnReply) => void) | undefined;
  /** A run that had more asked of it is over: the server is about to say what came of the rest. */
  onMade?: (() => void) | undefined;
  /** Say something for the person: a yes to an estimate, or "fix it". */
  onSay?: ((text: string, confirmed?: boolean) => void) | undefined;
}) {
  if (turn.role === "you") {
    const files = turn.attachments ?? [];
    return (
      <div className="flex flex-col items-end gap-1.5">
        <div className="max-w-[75%] rounded-[1.25rem] rounded-br-md bg-muted px-4 py-2.5
                        text-[15px] leading-relaxed">
          {turn.text}
        </div>
        {files.length > 0 && (
          <div data-message-files="" className="flex max-w-[75%] flex-wrap justify-end gap-1.5">
            {files.map((f) => {
              if (f.kind === "image" && threadId !== undefined) {
                return (
                  <img key={f.name} src={uploadUrl(threadId, f.name)} alt={f.name} title={f.name} loading="lazy"
                       className="h-24 w-24 rounded-lg border border-border object-cover" />
                );
              }
              const Icon = f.kind === "audio" ? Music : f.kind === "video" ? Film : ImageIcon;
              return (
                <span
                  key={f.name}
                  className="flex items-center gap-1.5 rounded-lg border border-border
                             bg-card/60 px-2 py-1 text-xs text-muted-foreground"
                >
                  <Icon className="h-3 w-3 shrink-0" /> {f.name}
                </span>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const r = turn.reply;
  switch (r.kind) {
    case "run": return <RunTurn runId={r.runId} topic={r.topic} shape={r.shape} pictures={r.pictures} animate={r.animate} then={r.then} onMade={onMade} onFix={onSay === undefined ? undefined : () => onSay("fix it")} />;
    // A director turn: streamed while it runs, replayed from its rows after a reload,
    // ending in its own answer, so the chat never re-fetches the thread to learn it.
    case "thinking": return <TurnStream turnId={r.turnId} runCard={(id) => <RunTurn runId={id} />} onReply={onReply} />;
    case "staged": return (
      <Card className="px-3.5 py-3">
        <p className="mb-1.5 flex items-center gap-2 text-xs text-muted-foreground">
          <Clapperboard className="h-3 w-3" /> staged — say "render" when ready
        </p>
        {r.described.map((d) => <p key={d} className="text-sm">{d}</p>)}
        {/* Only when a director made it. A person's own "make shot 2 seven seconds"
            needs no explanation; an agent's choice does. */}
        {r.turnId !== undefined && <TurnTrace turnId={r.turnId} />}
      </Card>
    );
    case "ask": return (
      <Card className="px-3.5 py-3">
        <p className="mb-1 flex items-center gap-2 text-sm">
          <Lightbulb className="h-3.5 w-3.5 text-accent" /> {r.question}
        </p>
        {r.turnId !== undefined && <TurnTrace turnId={r.turnId} />}
      </Card>
    );
    case "recipe": return <RecipeTurn described={r.described} by={r.by} next={r.next} />;
    case "estimate": return <EstimateTurn says={r.says} onConfirm={onSay === undefined ? undefined : () => onSay(r.text, true)} />;
    case "frames": return <FramesTurn runId={r.runId} />;
    case "check": return <CheckTurn runId={r.runId} />;
    case "shots": return (
      <Card className="flex items-center gap-2 px-3.5 py-2 text-sm text-muted-foreground">
        <ListVideo className="h-3.5 w-3.5" /> shots for {r.runId}
      </Card>
    );
    case "head": return (
      <Card className="flex items-center gap-2 px-3.5 py-2 text-sm text-muted-foreground">
        <Undo2 className="h-3.5 w-3.5" /> {r.head === null ? "back to the original" : "stepped back one edit"}
      </Card>
    );
    case "needs-model": return (
      <Card className="px-3.5 py-3">
        <p className="mb-1 flex items-center gap-2 text-sm">
          <Lightbulb className="h-3.5 w-3.5 text-accent" /> I can't do that one yet.
        </p>
        <p className="text-xs text-muted-foreground">{r.hint}</p>
      </Card>
    );
    case "refused": return (
      <Card className="flex items-start gap-2 border-destructive/40 px-3.5 py-3 text-sm">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
        <span>{r.reason ?? r.error}</span>
      </Card>
    );
    default: return null;
  }
}

/**
 * The stages worth a row. A stage this profile never routes (ingest on a narrated
 * film, matte without footage) is skipped by design; six rows of "routed to none"
 * buried the stages that ran.
 */
export function shownStages<T extends { status: string; skipReason?: string | undefined }>(stages: readonly T[]): T[] {
  return stages.filter((s) => !(s.status === "skipped" && s.skipReason === "routed to none or unrouted"));
}

/** Live: subscribes to the run rather than snapshotting it. */
function RunTurn({ runId, topic, shape, pictures, animate, then, onMade, onFix }: { then?: string | undefined; onMade?: (() => void) | undefined; runId: string; topic?: string | undefined; shape?: string | undefined; pictures?: string | undefined; animate?: string | undefined; onFix?: (() => void) | undefined }) {
  const run = useRun(runId);
  const frames = useFrames(runId, run?.status === "running");
  const image = run?.stages.find((s) => s.stage === "image");
  const status = run?.status;
  const was = useRef(status);
  useEffect(() => {
    if (then !== undefined && was.current === "running" && status !== "running") onMade?.();
    was.current = status;
  }, [status, then, onMade]);
  const expected = (image?.units ?? 0) + (image?.reused ?? 0);

  return (
    <div className="flex flex-col gap-2">
      {topic !== undefined && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <Film className="h-3 w-3" /> making “{topic}”
          {shape !== undefined && <span>· {shape} — say “make it {shape.startsWith("9:16") ? "landscape" : "vertical"}” to change</span>}
          {pictures !== undefined && <span>· {pictures}</span>}
          {animate !== undefined && <span>· {animate} — say “animate everything”, “no animation” or “animate shot 3” to change</span>}
          {then !== undefined && <span>· next: “{then}”</span>}
        </p>
      )}
      {run !== undefined && (
        <>
          <Hero run={run} {...(frames.at(-1) !== undefined ? { poster: frames.at(-1)!.path } : {})} />
          {run.status === "failed" && <FailedTurn runId={runId} onFix={onFix} />}
          <FrameGrid frames={frames} expected={expected} />
          <div className="flex flex-col gap-1">
            {shownStages(run.stages).map((s) => <StageRow key={s.stage} stage={s} />)}
          </div>
        </>
      )}
    </div>
  );
}

function FramesTurn({ runId }: { runId: string }) {
  const frames = useFrames(runId, false);
  return <FrameGrid frames={frames} expected={frames.length} />;
}

/**
 * The film check, asked for when the card renders rather than stored on the
 * message.
 *
 * Same rule as every other card here: a message carries a REFERENCE. Reading
 * the conversation back tomorrow should show what is weak about the film as it
 * stands then, not as it stood when the words were typed — an edit since will
 * have changed the answer.
 */
function CheckTurn({ runId }: { runId: string }) {
  const [findings, setFindings] = useState<Finding[] | undefined>(undefined);
  const [evidence, setEvidence] = useState<Record<string, EvidenceState> | undefined>(undefined);

  useEffect(() => {
    void fetch(`/api/runs/${runId}/film-check`)
      .then((r) => r.json() as Promise<{ findings?: Finding[]; evidence?: Record<string, EvidenceState> }>)
      .then((b) => { setFindings(b.findings ?? []); setEvidence(b.evidence); })
      .catch(() => setFindings([]));
  }, [runId]);

  return <FilmCheck findings={findings} evidence={evidence} />;
}
