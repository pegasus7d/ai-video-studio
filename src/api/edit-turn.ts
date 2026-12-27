import type { ClipOpInput } from "@core/clip-ops.ts";
import { isFootage } from "@core/timeline-read.ts";
import type { TimelineV2 } from "@core/timeline.ts";
import { clipWords } from "@shared/clip-intent.ts";
import { liveSpan, pausesIn } from "@shared/dead-time.ts";
import { inNames } from "@shared/describe-op.ts";
import type { ShotFacts } from "@shared/edit-parse.ts";
import type { Answered } from "@api/answered.ts";
import { doRender, doStage } from "@api/chat-actions.ts";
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
    if (rest === "" && ops.length > 0) {
      const { refused, ...staged } = await stageEach({ runId: t.runId!, head: t.head, said: t.instruction }, ops, filmAt);
      if (refused.length > 0) return { status: 400, body: { kind: "refused", reason: refused.join(" ") } };
      return { status: 201, body: { kind: "staged", ...staged } };
    }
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
    const source = film.sources?.[v.assetId], outMs = v.inMs + Math.round(s.durationMs * v.rate);
    return { overMs, inMs: v.inMs, rate: v.rate, durationMs: s.durationMs, live: liveSpan(source, v.inMs, outMs), pauses: pausesIn(source, v.inMs, outMs) };
  });
  return clipWords(said, clips.map((s) => s.id), names, spans);
}

type FilmAt = typeof filmAt;
interface Staged { readonly head: string | undefined; readonly nodes: unknown[]; readonly described: string[]; readonly refused: string[] }

/** One at a time, each against the film as the ones before it left it: one that cannot be done does not take the others with it. */
async function stageEach(o: { runId: string; head?: string | undefined; said: string }, ops: ReadonlyArray<ClipOpInput>, at: FilmAt): Promise<Staged> {
  let head = o.head;
  const nodes: unknown[] = [], described: string[] = [], refused: string[] = [];
  for (const op of ops) {
    const film = at(o.runId, head);
    const out = await doStage({ runId: o.runId, shots: [], film, ops: [op], instruction: o.said, head });
    if (out.body["kind"] !== "staged") {
      // The code before the colon is for a model; the clip's id is nobody's name for it.
      refused.push(inNames(String(out.body["error"]).replace(/^[a-z-]+: /u, ""), (id) => (film?.version === 2 ? film.sources?.[id]?.name : undefined)));
      continue;
    }
    head = out.body["head"] as string;
    nodes.push(...out.body["nodes"] as unknown[]);
    // The other pieces of a clip follow its first one: that is one move to a person.
    if (op.op !== "move" || !op.after.startsWith(op.clip.split(".")[0]!)) described.push(...out.body["described"] as string[]);
  }
  return { head, nodes, described, refused: [...new Set(refused)] };
}

/** How a run ended, once it has. */
const ended = (runId: string): Promise<"done" | "failed"> => new Promise((done) => {
  const now = live.get(runId)?.status ?? "failed";
  if (now !== "running") { done(now); return; }
  const stop = live.subscribe(runId, (e) => { if (e.kind === "end") { stop(); done(e.status); } });
});

const DEPS = { filmAt, render: (runId: string, head: string): Promise<Answered> => doRender(runId, head), ask: editTurn };

/**
 * What a "join these" message asked for beyond the join, done once the film exists: dead air
 * and voices are only known when it was measured. What the words settle is rendered at once,
 * for it was asked for with the film; the rest goes to the cutter, alone, on the film that gives.
 * ponytail: waits in memory, so a server restart mid-render forgets it; the run card still shows the words.
 */
export async function editWhenMade(
  runId: string, instruction: string, profile: string, say: (payload: Record<string, unknown>) => void, deps: typeof DEPS = DEPS,
): Promise<void> {
  const lost = (what: string) => say({ kind: "refused", reason: `The film was not made, so I did not do this either: “${what}”.` });
  if (await ended(runId) === "failed") return lost(instruction);
  let on = runId;
  let left = instruction;
  const film = deps.filmAt(runId, undefined);
  if (film !== undefined && isFootage(film)) {
    const { ops, rest, nothing } = readClips(film, instruction);
    left = rest;
    const done = await stageEach({ runId, said: instruction }, ops, deps.filmAt);
    for (const reason of [...done.refused, ...(nothing === undefined ? [] : [nothing])]) say({ kind: "refused", reason });
    if (done.head !== undefined) {
      const out = await deps.render(runId, done.head);
      if (out.body["kind"] !== "run") {
        say({ kind: "staged", nodes: done.nodes, head: done.head, described: done.described });
        if (left !== "") say({ kind: "refused", reason: `Another render is going, so I have not done this yet: “${left}”.` });
        return;
      }
      say({ ...out.body, pictures: done.described.join(" · "), ...(left === "" ? {} : { then: left }) });
      on = String(out.body["runId"]);
    }
  }
  if (left === "") return;
  if (on !== runId && await ended(on) === "failed") return lost(left);
  const busy = live.list().some((r) => r.status === "running");
  say((await deps.ask({ instruction: left, runId: on, shots: [], hasRun: true, busy, profile })).body);
}
