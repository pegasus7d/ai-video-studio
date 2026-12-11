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
import { contextFor as toolContext } from "@api/tool-context.ts";
import { runTool } from "@core/tool-run.ts";
import generateTool from "@tools/generate.ts";
import proposeEditTool from "@tools/propose_edit.ts";
import renderTool from "@tools/render.ts";
import { editNodesFor } from "@core/edit-store.ts";
import { consumeUploads } from "@api/upload-store.ts";
import { appendMessage, listThreads, renameThread } from "@core/thread-store.ts";
import { threads } from "@api/threads.ts";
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
    const chatContext = contextFor(runId, head);
    const reply = replyTo(text, chatContext);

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
        // Through the tool, so the chat box, the CLI and a director all start a film
        // the same way — and every one of them meets the same gates.
        const ctx = toolContext({
          caller: "chat",
          ...(threadId === undefined
            ? {} : { threadId, attachments: attachments.map((a) => a.name) }),
          ...(typeof body["profile"] === "string" ? { profileId: body["profile"] } : {}),
          formatId: String(body["format"] ?? "long"),
          minutes: reply.minutes ?? Number(body["minutes"] ?? 4),
          ...(sources === undefined ? {} : { sources }),
        });
        const res = await runTool(generateTool as never, {
          topic: reply.topic,
          animated: reply.animated,
          ...(reply.images === undefined ? {} : { images: reply.images }),
        } as never, ctx);
        if (!res.ok) {
          const refused = { kind: "refused", error: res.detail, code: res.code };
          remember(refused);
          return c.json(refused, res.code === "busy" ? 409 : 400);
        }
        const out = {
          kind: "run", runId: (res.value as { runId: string }).runId, topic: reply.topic,
        };
        remember(out);
        return c.json(out, 202);
      }

      case "staged": {
        // Through the tool, which re-checks every op against the timeline before a
        // row exists. The chat already parsed them, so this is belt and braces —
        // and it is the ONLY check a director gets, so it has to live here.
        const ctx = toolContext({ caller: "chat" });
        const res = await runTool(proposeEditTool as never, {
          run: runId ?? "",
          facts: chatContext.shots,
          ops: reply.ops,
          instruction: text.trim(),
          ...(head === undefined ? {} : { head }),
        } as never, ctx);
        if (!res.ok) {
          const refused = { kind: "refused", error: res.detail, code: res.code };
          remember(refused);
          return c.json(refused, 400);
        }
        const v = res.value as { nodes: unknown[]; head: string; described: string[] };
        const out = { kind: "staged", nodes: v.nodes, head: v.head, described: v.described };
        remember(out);
        return c.json(out, 201);
      }

      case "render": {
        const ctx = toolContext({ caller: "chat" });
        const res = await runTool(renderTool as never, {
          run: reply.fromRun,
          ...(reply.atNode === undefined ? {} : { head: reply.atNode }),
        } as never, ctx);
        const msg = res.ok
          ? { kind: "run", ...(res.value as Record<string, unknown>) }
          : { kind: "refused", error: res.detail, code: res.code };
        remember(msg);
        return c.json(msg, (res.ok ? 202 : res.code === "busy" ? 409 : 400) as 200);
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
