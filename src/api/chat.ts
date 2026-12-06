import { Hono } from "hono";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy, runById } from "@core/manifest.ts";
import { shotFacts, type TimelineLike } from "@api/edit-graph.ts";
import { replyTo, type ChatContext } from "@api/chat-reply.ts";
import { splitNotes } from "@shared/split-notes.ts";
import { spawnRun } from "@api/supervise.ts";
import { submitEdit } from "@api/submit-edit.ts";
import { editNodesFor, putEditNode } from "@core/edit-store.ts";
import { consumeUploads } from "@api/upload-store.ts";
import {
  adoptRun, appendMessage, createThread, deleteThread, listThreads, messagesFor,
  renameThread,
} from "@core/thread-store.ts";
import { hashJson } from "@core/hash.ts";
import { allStages } from "@core/registry.ts";
import { topoSort } from "@pipeline/topo.ts";
import * as live from "@api/live.ts";

/**
 * One endpoint for the whole product: you type, something happens.
 *
 * Thin on purpose. `chat-reply.ts` decides, this acts — so the decision is testable
 * without spawning a render and this file stays readable.
 */
const db = (): ReturnType<typeof createDb> => createDb(join("artifacts", "manifest.db"));

function timelineOf(runId: string): TimelineLike | undefined {
  const compose = artifactsUsedBy(db(), runId).find((a) => a.stage === "compose");
  return (compose?.out as { timeline?: TimelineLike } | null)?.timeline;
}

/** The thread stands on a run; everything else is read from it. */
function contextFor(runId: string | undefined, head: string | undefined): ChatContext {
  const timeline = runId === undefined ? undefined : timelineOf(runId);
  const busy = live.list().some((r) => r.status === "running");
  return {
    hasRun: timeline !== undefined,
    ...(runId === undefined ? {} : { runId }),
    shots: timeline === undefined ? [] : shotFacts(timeline),
    ...(head === undefined ? {} : { head }),
    busy,
  };
}

export function chat(): Hono {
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
    const rows = messagesFor(db(), c.req.param("id"));
    return c.json({
      messages: rows.map((m) => ({ role: m.role, seq: m.seq, payload: JSON.parse(m.payload) as unknown })),
    });
  });

  app.post("/chat", async (c) => {
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const raw = typeof body["text"] === "string" ? body["text"] : "";
    // Notes pasted under the request ground the script. Without them a local model
    // writes history from memory, confidently and wrongly.
    const { text, sources } = splitNotes(raw);
    const runId = typeof body["runId"] === "string" ? body["runId"] : undefined;
    const head = typeof body["head"] === "string" ? body["head"] : undefined;

    const threadId = typeof body["threadId"] === "string" ? body["threadId"] : undefined;
    // The files this message carried, as the UI knows them — name, kind and size.
    // Stored whole on the message rather than as bare names, because replaying the
    // conversation has to show the same chips without a second lookup, and the
    // message is the only honest record of what a run was made from.
    const attachments = Array.isArray(body["attachments"])
      ? body["attachments"].filter(
          (a): a is { name: string } => typeof (a as { name?: unknown })?.name === "string",
        )
      : [];
    const reply = replyTo(text, contextFor(runId, head));

    if (threadId !== undefined) {
      appendMessage(db(), {
        threadId, role: "you",
        payload: JSON.stringify(attachments.length === 0 ? { text: raw } : { text: raw, attachments }),
      });
      // Spent. The composer asks the server what is pending, so clearing the chips
      // in the browser alone put them back on the next reload.
      consumeUploads(db(), threadId, attachments.map((a) => a.name));
      // The first thing asked for is the best title anyone will write.
      const existing = listThreads(db()).find((t) => t.id === threadId);
      if (existing?.title === "") {
        renameThread(db(), threadId, reply.kind === "generate" ? reply.topic : text.slice(0, 60));
      }
    }
    const remember = (payload: unknown): void => {
      if (threadId === undefined) return;
      appendMessage(db(), { threadId, role: "studio", payload: JSON.stringify(payload) });
    };

    switch (reply.kind) {
      case "generate": {
        const id = `run_${Date.now().toString(36)}`;
        spawnRun({
          runId: id, profileId: String(body["profile"] ?? "hybrid-fast"),
          formatId: String(body["format"] ?? "long"),
          projectId: id, fixtureDir: "fixtures/demo",
          minutes: Number(body["minutes"] ?? 4),
          stages: topoSort(allStages()).map((s) => s.kind),
          topic: reply.topic,
          ...(sources === undefined ? {} : { sources }),
          ...(threadId === undefined
            ? {}
            : { threadId, attachments: attachments.map((a) => a.name) }),
        });
        const out = { kind: "run", runId: id, topic: reply.topic };
        remember(out);
        return c.json(out, 202);
      }

      case "staged": {
        // Committed as a chain so undo steps back through one op at a time.
        let parent = head;
        const nodes = [];
        for (const op of reply.ops) {
          const id = hashJson(parent === undefined ? { op } : { parent, op });
          putEditNode(db(), {
            id, rootRunId: runId ?? "", ...(parent === undefined ? {} : { parentId: parent }),
            op: JSON.stringify(op), instruction: text.trim(),
            evidence: "deterministic", createdAt: new Date(),
          });
          nodes.push({ id, op });
          parent = id;
        }
        const out = { kind: "staged", nodes, head: parent, described: reply.described };
        remember(out);
        return c.json(out, 201);
      }

      case "render": {
        const { status, body: out } = await submitEdit(reply.fromRun, {}, reply.atNode);
        const msg = { kind: status === 202 ? "run" : "refused", ...out };
        remember(msg);
        return c.json(msg, status as 200);
      }

      case "undo": {
        const rows = editNodesFor(db(), runId ?? "");
        const current = rows.find((r) => r.id === head);
        const out = { kind: "head", head: current?.parentId ?? null };
        remember(out);
        return c.json(out);
      }

      default:
        remember(reply);
        return c.json(reply);
    }
  });

  return app;
}
