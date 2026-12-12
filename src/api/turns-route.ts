import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { createDb } from "@core/db/client.ts";
import { toolCallsFor } from "@core/tool-log.ts";
import { MANIFEST } from "@core/tool.ts";
import { get, subscribe, type TurnEvent } from "@api/director-turns.ts";
import { replay } from "@api/turn-events.ts";

/**
 * One director turn, for the browser.
 *
 * The staged card says WHAT was proposed; this says how it got there — what was
 * read, what was refused, how long each step took. Without it a person's only
 * options when an edit looks wrong are to accept it or to distrust the whole
 * feature, and distrusting the whole feature is what people actually do.
 *
 * `/:id` is the rows; `/:id/events` is the same turn as a stream (plan 07 §4.6):
 * live while it runs, replayed from the rows once it is gone from memory.
 */
export function turns(opts: { dbPath?: string } = {}): Hono {
  const app = new Hono();
  const db = () => createDb(opts.dbPath ?? MANIFEST);

  app.get("/:id", (c) => {
    const calls = toolCallsFor(db(), c.req.param("id"));
    // 404, not an empty list: an empty list reads as "the director did nothing",
    // which is a different and more alarming claim than "that turn is not here".
    if (calls.length === 0) return c.json({ error: `no turn ${c.req.param("id")}` }, 404);

    return c.json({
      calls,
      summary: {
        calls: calls.length,
        refused: calls.filter((x) => !x.ok).length,
        durationMs: calls.reduce((n, x) => n + x.durationMs, 0),
        caller: calls[0]?.caller ?? "?",
      },
    });
  });

  app.get("/:id/events", (c) => {
    const id = c.req.param("id");
    const live = get(id);
    const rows = live === undefined ? toolCallsFor(db(), id) : [];
    if (live === undefined && rows.length === 0) return c.json({ error: `no turn ${id}` }, 404);

    return streamSSE(c, async (stream) => {
      const send = (e: TurnEvent) => stream.writeSSE({ data: JSON.stringify(e) });
      if (live === undefined) {
        for (const e of replay(id, rows)) await send(e);
        return;
      }
      // What happened so far, then what happens next — copied and subscribed in the
      // same tick, so no event falls between the two.
      const queue: TurnEvent[] = [...live.events];
      let wake: (() => void) | undefined;
      const unsubscribe = subscribe(id, (e) => { queue.push(e); wake?.(); });
      try {
        for (;;) {
          for (let e = queue.shift(); e !== undefined; e = queue.shift()) {
            await send(e);
            if (e.type === "RUN_FINISHED") return;
          }
          // A heartbeat, so a proxy does not drop a turn that is waiting on a render.
          const beat = await new Promise<boolean>((done) => {
            wake = () => done(false);
            setTimeout(() => done(true), 15_000);
          });
          if (beat) await stream.writeSSE({ event: "ping", data: "" });
        }
      } finally {
        unsubscribe();
      }
    });
  });

  return app;
}
