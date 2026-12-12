/**
 * The `stream` corpus (plan 07 §3.2, S10): does the chat's live view of a director
 * turn say exactly what its rows say?
 *
 * Six `edit` turns run through the shipping loop with the chat's recorder, and each
 * is watched over the real `/api/turns/:id/events` route from before its first call.
 * Then the server forgets them (64 newer turns, as a long session would) and each is
 * read again — now replayed from `tool_calls`. A turn passes when every row reached
 * the live stream, the replay equals what streamed, and every call's first event
 * arrived within 500 ms of the call starting.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { toolCallsFor } from "@core/tool-log.ts";
import { begin } from "@api/director-turns.ts";
import { recorder, REPLY } from "@api/turn-events.ts";
import { turns } from "@api/turns-route.ts";
import { runEdit } from "@scripts/eval-editor.ts";
import type { EvalScore } from "@scripts/eval-record.ts";

/** Vague, specific and one that should be a question: the three shapes a turn takes. */
export const STREAM_CASES = [
  "make it punchier", "the middle drags", "slow everything down",
  "give the first shot more room", "turn the narration down a bit", "let the rain shot breathe",
];
const GATE_MS = 500;

type Stamped = { readonly at: number; readonly e: Record<string, unknown> };

/** An SSE body read as it arrives, each event stamped with when it got here. */
async function read(res: Response): Promise<Stamped[]> {
  const out: Stamped[] = [];
  const reader = res.body?.getReader();
  const text = new TextDecoder();
  let buf = "";
  for (let r = await reader?.read(); r !== undefined && !r.done; r = await reader?.read()) {
    buf += text.decode(r.value, { stream: true });
    for (let i = buf.indexOf("\n\n"); i >= 0; i = buf.indexOf("\n\n")) {
      const data = buf.slice(0, i).split("\n").find((l) => l.startsWith("data: ") && l.length > 6);
      buf = buf.slice(i + 2);
      if (data !== undefined) out.push({ at: Date.now(), e: JSON.parse(data.slice(6)) as Record<string, unknown> });
    }
  }
  return out;
}

export interface StreamScore extends EvalScore {
  readonly rows: { readonly total: number; readonly streamed: number; readonly withWhy: number; readonly tools: number };
  readonly latencyMs: { readonly median: number; readonly max: number };
}

export async function runStream(opts: {
  readonly caller: "model" | "oracle"; readonly model?: string; readonly log?: (line: string) => void;
}): Promise<StreamScore> {
  const dbPath = join(mkdtempSync(join(tmpdir(), "eval-stream-")), "m.db");
  const db = createDb(dbPath);
  const app = turns({ dbPath });
  const watched: Array<{ turnId: string; live: Promise<Stamped[]> }> = [];

  await runEdit({
    caller: opts.caller, only: STREAM_CASES,
    // The oracle's answers carry no reason; the model is asked for one, as the chat would.
    ...(opts.caller === "model" ? { with: ["why"] } : {}),
    ...(opts.model === undefined ? {} : { model: opts.model }),
    ...(opts.log === undefined ? {} : { log: opts.log }),
    watch: (turnId) => {
      begin(turnId, "editor");
      watched.push({ turnId, live: Promise.resolve(app.request(`/${turnId}/events`)).then(read) });
      return recorder(db, turnId, "editor");
    },
  });

  for (let k = 0; k < 64; k++) begin(`stream_filler_${k}`, "editor");
  const failures: Array<EvalScore["failures"][number]> = [];
  const lat: number[] = [];
  let total = 0, streamed = 0, withWhy = 0, tools = 0;
  for (const { turnId, live } of watched) {
    const got = await live;
    const replayed = (await read(await app.request(`/${turnId}/events`))).map((x) => x.e);
    const rows = toolCallsFor(db, turnId);
    const arrived = (type: string, id?: string) => got.find((x) => x.e["type"] === type && (id === undefined || x.e["toolCallId"] === id));
    const seen = rows.filter((r) => r.tool === REPLY ? arrived("RUN_FINISHED") : arrived("TOOL_CALL_RESULT", `${turnId}#${r.seq}`));
    const late = rows.filter((r) => r.tool !== REPLY).map((r) => {
      const ms = (arrived("TOOL_CALL_START", `${turnId}#${r.seq}`)?.at ?? Infinity) - (r.createdAt.getTime() - r.durationMs);
      lat.push(ms);
      return ms;
    });
    const calls = rows.filter((r) => r.tool !== REPLY);
    total += rows.length; streamed += seen.length; tools += calls.length;
    withWhy += calls.filter((r) => r.why !== undefined).length;

    const why = seen.length < rows.length ? `${rows.length - seen.length} of ${rows.length} rows never streamed`
      : !Bun.deepEquals(got.map((x) => x.e), replayed) ? "the replay differs from what streamed"
      : late.some((ms) => ms > GATE_MS) ? `first event ${Math.max(...late)} ms after the call started` : undefined;
    if (why !== undefined) failures.push({ case: turnId, kind: "stream", detail: why });
    opts.log?.(`${why === undefined ? "ok  " : "FAIL"} ${turnId}  ${rows.length} rows  ${why ?? ""}`);
  }

  lat.sort((a, b) => a - b);
  const latencyMs = { median: lat[Math.floor(lat.length / 2)] ?? 0, max: lat.at(-1) ?? 0 };
  opts.log?.(`rows ${streamed}/${total} streamed · why on ${withWhy}/${tools} calls · first event median ${latencyMs.median} ms, max ${latencyMs.max} ms`);
  return { passed: watched.length - failures.length, total: watched.length, failures, rows: { total, streamed, withWhy, tools }, latencyMs };
}
