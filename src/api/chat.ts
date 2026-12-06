import { Hono } from "hono";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy } from "@core/manifest.ts";
import { shotFacts, type TimelineLike } from "@api/edit-graph.ts";
import { replyTo, type ChatContext } from "@api/chat-reply.ts";
import { spawnRun } from "@api/supervise.ts";
import { submitEdit } from "@api/submit-edit.ts";
import { editNodesFor, putEditNode } from "@core/edit-store.ts";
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

  app.post("/chat", async (c) => {
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const text = typeof body["text"] === "string" ? body["text"] : "";
    const runId = typeof body["runId"] === "string" ? body["runId"] : undefined;
    const head = typeof body["head"] === "string" ? body["head"] : undefined;

    const reply = replyTo(text, contextFor(runId, head));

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
        });
        return c.json({ kind: "run", runId: id, topic: reply.topic }, 202);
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
        return c.json({ kind: "staged", nodes, head: parent, described: reply.described }, 201);
      }

      case "render": {
        const { status, body: out } = await submitEdit(reply.fromRun, {}, reply.atNode);
        return c.json({ kind: status === 202 ? "run" : "refused", ...out }, status as 200);
      }

      case "undo": {
        const rows = editNodesFor(db(), runId ?? "");
        const current = rows.find((r) => r.id === head);
        return c.json({ kind: "head", head: current?.parentId ?? null });
      }

      default:
        return c.json(reply);
    }
  });

  return app;
}
