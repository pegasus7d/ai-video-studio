import { Hono } from "hono";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { isFootage } from "@core/timeline-read.ts";
import { filmOf, timelineOf } from "@api/film-of.ts";
import { shotFacts } from "@api/edit-graph.ts";
import { downgrade } from "@core/timeline-upgrade.ts";
import { checkTimeline, TIMELINE_RULES } from "@shared/film-check/timeline.ts";
import { evidenceOf } from "@shared/film-check/rules.ts";
import { checkFootage, FOOTAGE_RULES } from "@shared/film-check/footage.ts";
import { TimelineV1 } from "@core/timeline.ts";
import { replyTo, type ChatContext } from "@api/chat-reply.ts";
import { splitNotes } from "@shared/split-notes.ts";
import { contextFor as toolContext } from "@api/tool-context.ts";
import { editTurn, editWhenMade } from "@api/edit-turn.ts";
import { footageAsk } from "@api/footage-ask.ts";
import { doFootage } from "@api/footage-run.ts";
import { decideFormat, doGenerate, doReshape, doStage, threw } from "@api/chat-actions.ts";
import { runTool } from "@core/tool-run.ts";
import renderTool from "@tools/render.ts";
import { editNodesFor } from "@core/edit-store.ts";
import { consumeUploads, releaseUploads } from "@api/upload-store.ts";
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

/** The thread stands on a run; everything else is read from it. */
function contextFor(runId: string | undefined, head: string | undefined): ChatContext {
  const timeline = runId === undefined ? undefined : timelineOf(runId);
  const busy = live.list().some((r) => r.status === "running");
  return {
    hasRun: timeline !== undefined || (runId !== undefined && filmOf(runId) !== undefined),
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
    const film = filmOf(c.req.param("id"));
    if (film === undefined) return c.json({ error: "no timeline for that run" }, 404);
    if (isFootage(film)) {
      const findings = checkFootage(film);
      return c.json({ findings, evidence: evidenceOf(FOOTAGE_RULES, findings) });
    }
    const findings = checkTimeline(TimelineV1.parse(downgrade(film)));
    return c.json({ findings, evidence: evidenceOf(TIMELINE_RULES, findings) });
  });

  app.post("/chat", async (c) => {
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const raw = typeof body["text"] === "string" ? body["text"] : "";
    // Notes pasted under the request ground the script; without them a local model invents history.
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
    const names = attachments.map((a) => a.name);
    const profile = String(body["profile"] ?? "hybrid-fast");
    const reply = replyTo(text, chatContext);
    // Clips decide what a message is before its verb does (ADR 0023).
    const clips = threadId === undefined ? undefined : footageAsk({ text, attachments: names, hasRun: chatContext.hasRun, busy: chatContext.busy });

    if (threadId !== undefined) {
      appendMessage(db(), {
        threadId, role: "you",
        payload: JSON.stringify(attachments.length === 0 ? { text: raw } : { text: raw, attachments }),
      });
      // Spent, until the answer turns out to be a refusal or a question (`giveBack`).
      // (The composer asks the server what is pending; clearing chips in the browser alone undid nothing.)
      consumeUploads(db(), threadId, names);
      // The first thing asked for is the best title anyone will write.
      const existing = listThreads(db()).find((t) => t.id === threadId);
      if (existing?.title === "") {
        renameThread(db(), threadId, reply.kind === "generate" ? reply.topic : text.slice(0, 60));
      }
    }
    /** A message that started nothing did not use its files: the retry still carries them. */
    const giveBack = (answer: { kind?: unknown }): void => {
      if (threadId !== undefined && (answer.kind === "refused" || answer.kind === "ask")) releaseUploads(db(), threadId, names);
    };
    const remember = (payload: { kind?: unknown }): void => {
      giveBack(payload);
      if (threadId === undefined) return;
      appendMessage(db(), { threadId, role: "studio", payload: JSON.stringify(payload) });
    };

    if (clips !== undefined && threadId !== undefined) {
      const out = clips.kind === "film" ? await doFootage(clips, { threadId }).catch(threw) : { status: 200 as const, body: { ...clips } };
      remember(out.body);
      if (typeof out.body["then"] === "string") void editWhenMade(String(out.body["runId"]), out.body["then"], profile, remember);
      return c.json(out.body, out.status);
    }

    switch (reply.kind) {
      case "generate": {
        const out = await doGenerate({
          topic: reply.topic,
          animated: reply.animated,
          ...(reply.images === undefined ? {} : { images: reply.images }),
          ...(reply.animate === undefined ? {} : { animate: reply.animate }),
          language: reply.language, narration: reply.narration,
          minutes: reply.minutes ?? Number(body["minutes"] ?? 4),
          formatId: await decideFormat(body["format"], reply.format, text, names),
          ...(typeof body["profile"] === "string" ? { profileId: body["profile"] } : {}),
          ...(sources === undefined ? {} : { sources }),
          ...(threadId === undefined ? {} : { threadId }),
          attachments: names, said: text,
        }).catch(threw);
        remember(out.body);
        return c.json(out.body, out.status);
      }

      case "reshape": { // "make it vertical": the same film, the other shape
        const out = await doReshape(db(), { runId: reply.runId, format: reply.format, threadId });
        remember(out.body); return c.json(out.body, out.status);
      }
      case "staged": {
        const out = await doStage({
          runId, shots: chatContext.shots, ops: reply.ops,
          instruction: text.trim(), ...(head === undefined ? {} : { head }),
        });
        remember(out.body);
        return c.json(out.body, out.status);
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

      case "needs-model": {
        const out = await editTurn({
          instruction: reply.instruction, runId, head, shots: chatContext.shots,
          hasRun: chatContext.hasRun, busy: chatContext.busy, profile, onReply: giveBack,
        });
        remember(out.body);
        return c.json(out.body, out.status);
      }

      default:
        remember(reply);
        return c.json(reply);
    }
  });

  return app;
}
