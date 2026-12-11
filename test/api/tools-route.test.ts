import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { toolCallsFor } from "@core/tool-log.ts";
import { tools } from "@api/tools-route.ts";

/**
 * The same tools over HTTP.
 *
 * One surface, two transports. A host agent on this machine uses the CLI; anything
 * else — a browser, another service, a remote director — needs a route. If the two
 * were separate implementations they would drift, and the first symptom would be a
 * tool that behaves differently depending on who called it.
 */
const dbPath = join(mkdtempSync(join(tmpdir(), "tools-route-")), "m.db");
createDb(dbPath);
const app = tools({ dbPath });

describe("GET /api/tools", () => {
  test("lists every tool with the schema a caller must fill in", async () => {
    const res = await app.request("/");
    expect(res.status).toBe(200);
    const body = await res.json() as { tools: Array<{ name: string; input: unknown }> };
    const names = body.tools.map((t) => t.name);
    expect(names).toContain("check_film");
    expect(names).toContain("read_timeline");
    expect(body.tools.find((t) => t.name === "check_film")?.input).toBeDefined();
  });

  test("says what each costs, so a caller knows which ones are minutes", async () => {
    const body = await (await app.request("/")).json() as
      { tools: Array<{ name: string; costs: string }> };
    expect(body.tools.find((t) => t.name === "render")?.costs).toBe("minutes");
  });
});

describe("POST /api/tools/:name", () => {
  test("a tool nobody registered is 404, naming what was asked for", async () => {
    const res = await app.request("/no_such_tool", { method: "POST", body: "{}" });
    expect(res.status).toBe(404);
    expect(JSON.stringify(await res.json())).toContain("no_such_tool");
  });

  test("a bad argument is 400 with the refusal code, not a 500", async () => {
    const res = await app.request("/check_film", {
      method: "POST", body: JSON.stringify({ runn: "x" }),
    });
    expect(res.status).toBe(400);
    const body = await res.json() as { code: string; detail: string };
    expect(body.code).toBe("bad-input");
    expect(body.detail).toContain("runn");
  });

  test("body that is not JSON is 400, not a crash", async () => {
    const res = await app.request("/check_film", { method: "POST", body: "{not json" });
    expect(res.status).toBe(400);
  });
});

describe("what the route leaves in the log", () => {
  test("a refused call is still recorded, under the turn it belonged to", async () => {
    await app.request("/check_film", {
      method: "POST",
      headers: { "x-avs-turn": "turn_http_1" },
      body: JSON.stringify({ runn: "x" }),
    });
    const rows = toolCallsFor(createDb(dbPath), "turn_http_1");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tool).toBe("check_film");
    expect(rows[0]?.ok).toBe(false);
    expect(rows[0]?.code).toBe("bad-input");
  });

  test("the caller is recorded, so the log says WHO asked", async () => {
    await app.request("/check_film", {
      method: "POST",
      headers: { "x-avs-turn": "turn_http_2", "x-avs-caller": "editor-agent" },
      body: JSON.stringify({ runn: "x" }),
    });
    expect(toolCallsFor(createDb(dbPath), "turn_http_2")[0]?.caller).toBe("editor-agent");
  });

  test("calls of one turn read back in the order they were made", async () => {
    for (const n of ["check_film", "read_timeline", "check_film"]) {
      await app.request(`/${n}`, {
        method: "POST", headers: { "x-avs-turn": "turn_http_3" }, body: JSON.stringify({ runn: 1 }),
      });
    }
    expect(toolCallsFor(createDb(dbPath), "turn_http_3").map((r) => r.tool))
      .toEqual(["check_film", "read_timeline", "check_film"]);
  });
});
