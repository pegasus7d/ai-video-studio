import { Hono } from "hono";
import { z } from "zod";
import { createDb } from "@core/db/client.ts";
import { allTools, toolNamed } from "@core/tool-registry.ts";
import { nextSeq, putToolCall } from "@core/tool-log.ts";
import { MANIFEST } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";
import { contextFor } from "@api/tool-context.ts";

/**
 * The tool surface over HTTP.
 *
 * One surface, two transports: `avs tool` for a host agent on this machine, this for
 * anything else — a browser, another service, a director that is not local. Both end
 * in the same `runTool`, so a tool cannot behave differently depending on who called
 * it, and both write the same `tool_calls` rows, so "check the logs" is one place.
 *
 * The CLI deliberately does NOT go through here. A command that needs a server
 * running is a worse debugging tool than one that does not, and the pipeline already
 * runs as a detached child that outlives the server.
 */
export function tools(opts: { dbPath?: string } = {}): Hono {
  const app = new Hono();
  const dbPath = opts.dbPath ?? MANIFEST;

  app.get("/", (c) =>
    c.json({
      tools: allTools().map((t) => ({
        name: t.meta.name,
        summary: t.meta.summary,
        mutates: t.meta.mutates,
        costs: t.meta.costs,
        local: t.meta.local,
        input: z.toJSONSchema(t.input),
      })),
    }));

  app.post("/:name", async (c) => {
    const name = c.req.param("name");
    const tool = toolNamed(name);
    if (tool === undefined) {
      return c.json({ error: `no tool named ${name}` }, 404);
    }

    let args: unknown;
    try {
      args = await c.req.json();
    } catch {
      return c.json({ code: "bad-input", detail: "body was not JSON" }, 400);
    }

    // A turn id groups the calls of one decision. Supplied by the caller because only
    // the caller knows where its turn starts; minted here when it does not, so a
    // one-off call is still recorded rather than dropped for want of a header.
    const turnId = c.req.header("x-avs-turn") ?? `turn_${Date.now().toString(36)}`;
    const caller = c.req.header("x-avs-caller") ?? "http";
    const db = createDb(dbPath);
    // Read from the table, not from a local counter: a turn spans several requests.
    let seq = nextSeq(db, turnId);

    const ctx = {
      ...contextFor({ caller, budget: Number(c.req.header("x-avs-budget") ?? 1) }),
      dbPath,
      turnId,
      onCall: (call: Parameters<NonNullable<Parameters<typeof runTool>[2]["onCall"]>>[0]) => {
        putToolCall(db, { ...call, turnId, seq });
        seq += 1;
      },
    };

    const res = await runTool(tool, args, ctx);
    if (res.ok) return c.json({ ok: true, value: res.value, turnId });
    const status = res.code === "busy" ? 409 : res.code === "failed" ? 422 : 400;
    return c.json({ ok: false, code: res.code, detail: res.detail, turnId }, status);
  });

  return app;
}
