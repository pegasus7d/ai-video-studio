import { Hono } from "hono";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { captionsOf, filmAt, filmOf, timelineOf } from "@api/film-of.ts";
import { shotFacts } from "@api/edit-graph.ts";
import { replyTo, type ChatContext } from "@api/chat-reply.ts";
import { uncaptioned } from "@shared/caption-intent.ts";
import { whyUncaptioned } from "@shared/clip-said.ts";
import { splitNotes } from "@shared/split-notes.ts";
import { editTurn, editWhenMade } from "@api/edit-turn.ts";
import { footageAsk } from "@api/footage-ask.ts";
import { doFootage } from "@api/footage-run.ts";
import { decideFormat, doCaptions, doGenerate, doRender, doReshape, doStage, threw } from "@api/chat-actions.ts";
import { editNodesFor } from "@core/edit-store.ts";
import { consumeUploads, releaseUploads } from "@api/upload-store.ts";
import { appendMessage, listThreads, renameThread } from "@core/thread-store.ts";
import { standingOn } from "@api/standing.ts";
import { threads } from "@api/threads.ts";
import { castReply } from "@api/chat-cast.ts";
import { episodeReply } from "@api/chat-episode.ts";
import { recipeReply } from "@api/chat-recipe.ts";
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
  const clips = timeline !== undefined || runId === undefined ? undefined : filmAt(runId, head);
  const footage = clips !== undefined;
  return {
    hasRun: timeline !== undefined || footage,
    ...(runId === undefined ? {} : { runId, footage, captions: captionsOf(runId), ...(clips?.version === 2 ? { uncaptioned: whyUncaptioned(clips) } : {}) }),
    shots: timeline === undefined ? [] : shotFacts(timeline),
    ...(head === undefined ? {} : { head }),
    busy,
  };
}

export function chat(): Hono {
  const app = new Hono();
  app.route("/", threads());

  app.post("/chat", async (c) => {
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const raw = typeof body["text"] === "string" ? body["text"] : "";
    // Notes pasted under the request ground the script; without them a local model invents history.
    const { text, sources } = splitNotes(raw);
    const threadId = typeof body["threadId"] === "string" ? body["threadId"] : undefined;
    const shown = typeof body["runId"] === "string" ? body["runId"] : undefined;
    const hasFilm = (id: string): boolean => filmOf(id) !== undefined;
    const { runId, head } = standingOn(db(), threadId, {
      ...(shown === undefined ? {} : { runId: shown }), ...(typeof body["head"] === "string" ? { head: body["head"] } : {}),
    }, hasFilm);
    const making = shown !== undefined && live.get(shown)?.status === "running" && !hasFilm(shown);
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
    // An episode, the cast and the recipe first (ADR 0056, 0051, 0045): they answer only words that name a scene, a character, or something in this thread's graph.
    const recipe = threadId === undefined ? undefined : await episodeReply(db(), threadId, raw, { confirmed: body["confirmed"] === true }).catch(() => undefined) ?? castReply(db(), threadId, text) ?? await recipeReply(db(), threadId, text).catch(() => undefined);
    if (recipe !== undefined) return c.json(recipe.body, recipe.status);
    /** A message that started nothing did not use its files: the retry still carries them. */
    const giveBack = (answer: { kind?: unknown }): void => {
      if (threadId !== undefined && (answer.kind === "refused" || answer.kind === "ask")) releaseUploads(db(), threadId, names);
    };
    const keep = (payload: { kind?: unknown }): void => {
      if (threadId === undefined) return;
      appendMessage(db(), { threadId, role: "studio", payload: JSON.stringify(payload) });
    };
    const remember = (payload: { kind?: unknown }): void => { giveBack(payload); keep(payload); };

    if (clips !== undefined && threadId !== undefined) {
      const out = clips.kind === "film" ? await doFootage(clips, { threadId }).catch(threw) : { status: 200 as const, body: { ...clips } };
      remember(out.body);
      if (typeof out.body["then"] === "string") {
        // An edit refused later has not left the clips unused: the film is made of them.
        const made = String(out.body["runId"]);
        void editWhenMade(made, out.body["then"], profile, (p) => (live.get(made)?.status === "failed" ? remember : keep)(p))
          .catch((err: unknown) => keep({ kind: "refused", reason: `I could not finish that: ${err instanceof Error ? err.message : String(err)}` } as { kind: unknown }));
      }
      return c.json(out.body, out.status);
    }

    if (making && (reply.kind === "staged" || reply.kind === "needs-model")) {
      const wait = { kind: "refused", reason: "The film is still being made. Say that again once it is done." };
      remember(wait);
      return c.json(wait);
    }

    switch (reply.kind) {
      case "generate": {
        const out = await doGenerate({
          topic: reply.topic,
          animated: reply.animated,
          ...(reply.images === undefined ? {} : { images: reply.images }),
          ...(reply.animate === undefined ? {} : { animate: reply.animate }),
          language: reply.language, narration: reply.narration, captions: reply.captions,
          minutes: reply.minutes ?? Number(body["minutes"] ?? 4),
          formatId: await decideFormat(body["format"], reply.format, text, names),
          ...(typeof body["profile"] === "string" ? { profileId: body["profile"] } : {}),
          ...(sources === undefined ? {} : { sources }),
          ...(threadId === undefined ? {} : { threadId }),
          attachments: names, said: uncaptioned(text), confirmed: body["confirmed"] === true,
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

      case "render":
      case "captions": {
        const out = reply.kind === "render" ? await doRender(reply.fromRun, reply.atNode)
          : await doCaptions({ runId: reply.runId, show: reply.show, said: text.trim(), head });
        remember(out.body);
        return c.json(out.body, out.status);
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
      { // Frames, or why it failed: of the run on screen, film or not.
        const about = "runId" in reply && shown !== undefined ? { ...reply, runId: shown } : reply;
        remember(about);
        return c.json(about);
      }
    }
  });

  return app;
}
