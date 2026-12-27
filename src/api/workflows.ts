import { Hono } from "hono";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, normalize } from "node:path";
import { formatOf, slotsOf } from "@shared/comfy-import.ts";

/**
 * Dropping a ComfyUI workflow in (ADR 0045, milestone 2). The file is kept exactly as it came,
 * in `workflows/comfy/imported/`, and answered with the slots found in it. A step then names it
 * in its `workflow` setting, which is where its type is checked against the step.
 */
export function workflows(opts: { dir?: string } = {}): Hono {
  const app = new Hono();
  const dir = opts.dir ?? "workflows/comfy/imported";
  const told = (path: string, workflow: unknown) => ({ path, format: formatOf(workflow), ...slotsOf(workflow) });

  app.post("/workflows", async (c) => {
    const body = await c.req.json().catch(() => ({})) as { name?: unknown; workflow?: unknown };
    // Letters, digits and dashes only: the name becomes a file, and must not become a path.
    const name = String(body.name ?? "").replace(/\.json$/iu, "").split(/[\\/]/u).at(-1)!.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "");
    if (name === "") return c.json({ error: "a workflow needs a name" }, 400);
    try {
      const path = join(dir, `${name}.json`);
      const answer = told(path, body.workflow);
      mkdirSync(dir, { recursive: true });
      writeFileSync(path, `${JSON.stringify(body.workflow, null, 2)}\n`);
      return c.json(answer, 201);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  app.get("/workflows/slots", (c) => {
    const path = normalize(c.req.query("path") ?? "");
    if (path === "" || isAbsolute(path) || path.startsWith("..") || !path.endsWith(".json") || !existsSync(path)) return c.json({ error: "not a workflow file in this repo" }, 400);
    const text = readFileSync(path, "utf8");
    // One written for the studio is filled by its provider: it has no settings of its own to show.
    if (text.includes("{{")) return c.json({ path, format: "api", inputs: [], settings: [], outputs: [] });
    try {
      return c.json(told(path, JSON.parse(text) as unknown));
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  return app;
}
