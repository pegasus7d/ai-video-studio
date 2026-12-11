import { Hono } from "hono";
import { createDb } from "@core/db/client.ts";
import { toolCallsFor } from "@core/tool-log.ts";
import { MANIFEST } from "@core/tool.ts";
import { get } from "@api/director-turns.ts";

/**
 * One director turn, for the browser.
 *
 * The staged card says WHAT was proposed; this says how it got there — what was
 * read, what was refused, how long each step took. Without it a person's only
 * options when an edit looks wrong are to accept it or to distrust the whole
 * feature, and distrusting the whole feature is what people actually do.
 */
export function turns(opts: { dbPath?: string } = {}): Hono {
  const app = new Hono();

  app.get("/:id", (c) => {
    const id = c.req.param("id");
    // A turn still running has no finished rows to read yet, so the live view comes
    // first: steps as they happen, then the reply.
    const live = get(id);
    if (live !== undefined) {
      return c.json({
        status: live.status,
        steps: live.steps,
        ...(live.reply === undefined ? {} : { reply: live.reply }),
        calls: toolCallsFor(createDb(opts.dbPath ?? MANIFEST), id),
      });
    }

    const calls = toolCallsFor(createDb(opts.dbPath ?? MANIFEST), id);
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

  return app;
}
