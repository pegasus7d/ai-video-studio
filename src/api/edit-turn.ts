import type { ClipOpInput } from "@core/clip-ops.ts";
import { isFootage } from "@core/timeline-read.ts";
import type { TimelineV2 } from "@core/timeline.ts";
import { clipWords } from "@shared/clip-intent.ts";
import { liveSpan } from "@shared/dead-time.ts";
import type { ShotFacts } from "@shared/edit-parse.ts";
import type { Answered } from "@api/answered.ts";
import { doStage } from "@api/chat-actions.ts";
import { shouldDirect } from "@api/editor-door.ts";
import { filmAt } from "@api/film-of.ts";
import { directorOf, startDirector } from "@api/run-director.ts";
import * as live from "@api/live.ts";

/**
 * An instruction the router could not read, on the film a chat stands on.
 *
 * The one place a local model decides anything in this product. In the CONVERSATION,
 * never in the render path: it changes an input, and the pipeline cannot tell an agent's
 * edit from a person's. Clips are read without it where the words allow (`clip-intent.ts`).
 */
export interface EditTurn {
  readonly instruction: string;
  readonly runId: string | undefined;
  readonly head?: string | undefined;
  readonly shots: ReadonlyArray<ShotFacts>;
  readonly hasRun: boolean;
  readonly busy: boolean;
  readonly profile: string;
  readonly onReply?: (reply: Record<string, unknown>) => void;
}

export async function editTurn(t: EditTurn): Promise<Answered> {
  const film = t.runId === undefined ? undefined : filmAt(t.runId, t.head);
  if (film !== undefined && isFootage(film)) {
    const { ops, rest, nothing } = readClips(film, t.instruction);
    if (rest === "" && ops.length > 0) return stageAll(t, film, ops);
    if (rest === "" && nothing !== undefined) return { status: 200, body: { kind: "refused", reason: nothing } };
  }
  const named = await directorOf(t.profile);
  const door = shouldDirect({ hasRun: t.hasRun, busy: t.busy, ...(named === undefined ? {} : { director: named.pack }) });
  if (!door.run) return { status: 200, body: { kind: "refused", reason: door.why } };
  // Answered at once with an id; the work goes on behind it and the browser
  // watches. Eight seconds of a blank screen is the whole complaint.
  const turnId = startDirector({
    director: door.director as string,
    ...(named?.model === undefined ? {} : { model: named.model }),
    request: t.instruction, runId: t.runId as string, shots: t.shots,
    ...(film === undefined ? {} : { film }),
    ...(t.head === undefined ? {} : { head: t.head }),
    ...(t.onReply === undefined ? {} : { onReply: t.onReply }),
  });
  return { status: 202, body: { kind: "thinking", turnId } };
}

/** The words read against the film as it stands: each clip's place in its source, and which part of it is alive. */
export function readClips(film: TimelineV2, said: string) {
  const clips = film.segments[0]?.shots ?? [];
  const names = clips.map((s) => film.sources?.[s.id.split(".")[0]!]?.name ?? s.id);
  const spans = clips.map((s, i) => {
    const v = s.elements[0];
    const before = clips[i - 1];
    const overMs = before === undefined ? 0 : before.startMs + before.durationMs - s.startMs;
    if (v?.kind !== "video") return { inMs: 0, rate: 1, durationMs: s.durationMs, overMs };
    return { overMs, inMs: v.inMs, rate: v.rate, durationMs: s.durationMs, live: liveSpan(film.sources?.[v.assetId], v.inMs, v.inMs + Math.round(s.durationMs * v.rate)) };
  });
  return clipWords(said, clips.map((s) => s.id), names, spans);
}

/** `propose_edit` takes three at a time; a transition at every join of five clips is four. */
async function stageAll(t: EditTurn, film: TimelineV2, ops: ReadonlyArray<ClipOpInput>): Promise<Answered> {
  let head = t.head;
  const nodes: unknown[] = [], described: string[] = [];
  for (let i = 0; i < ops.length; i += 3) {
    const out = await doStage({ runId: t.runId, shots: [], film, ops: ops.slice(i, i + 3), instruction: t.instruction, head });
    if (out.body["kind"] !== "staged") return out;
    head = out.body["head"] as string;
    nodes.push(...out.body["nodes"] as unknown[]);
    described.push(...out.body["described"] as string[]);
  }
  return { status: 201, body: { kind: "staged", nodes, head, described } };
}

/** How a run ended, once it has. */
const ended = (runId: string): Promise<"done" | "failed"> => new Promise((done) => {
  const now = live.get(runId)?.status ?? "failed";
  if (now !== "running") { done(now); return; }
  const stop = live.subscribe(runId, (e) => { if (e.kind === "end") { stop(); done(e.status); } });
});

/**
 * What a "join these" message asked for beyond the join, given to the cutter once the film
 * exists: it can only cut a film it can see.
 * ponytail: waits in memory, so a server restart mid-render forgets it; the run card still shows the words.
 */
export async function editWhenMade(runId: string, instruction: string, profile: string, say: (payload: Record<string, unknown>) => void): Promise<void> {
  if (await ended(runId) === "failed") {
    say({ kind: "refused", reason: `The film was not made, so I did not do this either: “${instruction}”.` });
    return;
  }
  const busy = live.list().some((r) => r.status === "running");
  say((await editTurn({ instruction, runId, shots: [], hasRun: true, busy, profile })).body);
}
