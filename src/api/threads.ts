import { join } from "node:path";
import { Hono } from "hono";
import { createDb } from "@core/db/client.ts";
import { runById } from "@core/manifest.ts";
import {
  adoptRun, createThread, deleteThread, listThreads, messagesFor, renameThread,
} from "@core/thread-store.ts";
import { headOfTurn } from "@api/turn-events.ts";
import * as live from "@api/live.ts";
import { gatherChat } from "@api/chat-debug.ts";
import { renderChat } from "@cli/chat-report.ts";
import { allStages } from "@core/registry.ts";
import { topoSort } from "@pipeline/topo.ts";

/**
 * The conversations themselves: listing, naming, deleting, replaying.
 *
 * Split from `chat.ts` at the 200-line budget, on the seam that was already
 * there. One file answers "what was said and when"; the other decides what to DO
 * about a new sentence. They share nothing but the store.
 */
const db = (): ReturnType<typeof createDb> => createDb(join("artifacts", "manifest.db"));

export function threads(): Hono {
  const app = new Hono();

  /**
   * The rail. Conversations, newest first — not runs; one thread spans many.
   *
   * A run with no conversation is adopted into one first, so a render started from
   * the CLI, or before threads existed, is still reachable. Otherwise the machine
   * has made something the product cannot show.
   */
  app.get("/threads", (c) => {
    const d = db();
    for (const run of live.list()) {
      adoptRun(d, run.runId, runById(d, run.runId)?.topic ?? "");
    }
    return c.json({ threads: listThreads(d) });
  });

  app.post("/threads", (c) => c.json({ id: createThread(db(), "") }, 201));

  /** Rename. The machine's guess at a title is only a guess. */
  app.patch("/threads/:id", async (c) => {
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const title = typeof body["title"] === "string" ? body["title"].trim() : "";
    if (title === "") return c.json({ error: "a title is required" }, 400);
    renameThread(db(), c.req.param("id"), title);
    return c.json({ id: c.req.param("id"), title });
  });

  /**
   * Delete. The conversation leaves the rail; the video it made does not leave
   * the disk — `runs/` and the manifest are the record of what this machine did,
   * and a chat app's delete button has never meant "destroy the output".
   */
  app.delete("/threads/:id", (c) => {
    deleteThread(db(), c.req.param("id"));
    return c.json({ deleted: c.req.param("id") });
  });

  /**
   * Replay. Messages hold references, so what comes back is what was SAID; the
   * cards rebuild the current state of whatever they point at.
   */
  app.get("/threads/:id/messages", (c) => {
    const d = db();
    const rows = messagesFor(d, c.req.param("id"));
    // A director's turn is stored as its id; where it left the film is read from its answer.
    const payloadOf = (raw: string): unknown => {
      const p = JSON.parse(raw) as { kind?: string; turnId?: string };
      const head = p.kind === "thinking" && p.turnId !== undefined ? headOfTurn(d, p.turnId) : undefined;
      return head === undefined ? p : { ...p, head };
    };
    return c.json({
      messages: rows.map((m) => ({ role: m.role, seq: m.seq, payload: payloadOf(m.payload), at: m.createdAt.getTime() })),
    });
  });

  /** Everything this chat did and what is wrong with it — `avs chat --json`, served. */
  app.get("/threads/:id/debug", async (c) => {
    const facts = await gatherChat(db(), c.req.param("id"), {
      runsRoot: "runs", stages: topoSort(allStages()).map((s) => s.kind),
    });
    if (facts === undefined) return c.json({ error: "no such thread" }, 404);
    // ?format=text: the report `avs chat` prints, so "Debug this chat" opens readable in a tab.
    return c.req.query("format") === "text" ? c.body(renderChat(facts), 200, { "content-type": "text/plain; charset=utf-8" }) : c.json(facts);
  });

  return app;
}
