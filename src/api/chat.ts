import { Hono } from "hono";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { timelineFromArtifact } from "@core/timeline-read.ts";
import { artifactsUsedBy } from "@core/manifest.ts";
import { shotFacts, type TimelineLike } from "@api/edit-graph.ts";
import { checkTimeline } from "@shared/film-check/timeline.ts";
import { parseTimeline } from "@core/timeline.ts";
import { replyTo, type ChatContext } from "@api/chat-reply.ts";
import { splitNotes } from "@shared/split-notes.ts";
import { spawnRun } from "@api/spawn-run.ts";
import { submitEdit } from "@api/submit-edit.ts";
import { editNodesFor, putEditNode } from "@core/edit-store.ts";
import { consumeUploads } from "@api/upload-store.ts";
import { appendMessage, listThreads, renameThread } from "@core/thread-store.ts";
import { threads } from "@api/threads.ts";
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
  return timelineFromArtifact(compose?.out as never) as TimelineLike | undefined;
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
  app.route("/", threads());


  /**
   * What is weak about this film, as numbers.
   *
   * Recomputed from the compose artifact on every request rather than stored:
   * a finding is a function of the timeline, the timeline is content-addressed,
   * and a stored report could disagree with the film it describes.
   */
  app.get("/runs/:id/film-check", (c) => {
    const timeline = timelineOf(c.req.param("id"));
    if (timeline === undefined) return c.json({ error: "no timeline for that run" }, 404);
    return c.json({ findings: checkTimeline(parseTimeline(timeline)) });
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
        // The words choose the renderer. `fast-animated` differs from `hybrid-fast`
        // in one line of its route — the renderer seam doing what ADR 0005 said
        // it would — and costs about a second of wall clock per second of video
        // against ffmpeg's near-realtime.
        const asked = typeof body["profile"] === "string" ? body["profile"] : undefined;
        const profileId = asked ?? (reply.animated ? "fast-animated" : "hybrid-fast");
        spawnRun({
          runId: id, profileId,
          formatId: String(body["format"] ?? "long"),
          projectId: id, fixtureDir: "fixtures/demo",
          // The brief comes from the sentence: "a 10 second reel with three
          // images" is a whole specification, and it is also the smallest useful
          // test of a renderer change — three images is four minutes of GPU
          // where fourteen is nineteen.
          minutes: reply.minutes ?? Number(body["minutes"] ?? 4),
          ...(reply.images === undefined ? {} : { images: reply.images }),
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
