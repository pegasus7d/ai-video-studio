import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { get } from "@api/director-turns.ts";
import { startDirector } from "@api/run-director.ts";

/** A turn always ends: a model that never answers, and one that is not there, each say so in one line. */
const home = process.cwd(), dir = mkdtempSync(join(tmpdir(), "avs-turn-"));
const env = process.env["OLLAMA_HOST"];
const silent = Bun.serve({ port: 0, idleTimeout: 0, fetch: () => new Promise<Response>(() => undefined) });
beforeAll(() => { mkdirSync(join(dir, "artifacts")); symlinkSync(join(home, "agents"), join(dir, "agents")); process.chdir(dir); });
afterAll(() => { if (env === undefined) delete process.env["OLLAMA_HOST"]; else process.env["OLLAMA_HOST"] = env; void silent.stop(true); process.chdir(home); rmSync(dir, { recursive: true, force: true }); });

const turn = (host: string, quietMs: number) => new Promise<{ reply: Record<string, unknown>; id: string }>((done) => {
  process.env["OLLAMA_HOST"] = host;
  const id: string = startDirector({ director: "editor", model: "none", request: "make it punchier", runId: "run_x", shots: [], quietMs, onReply: (reply) => setTimeout(() => done({ reply, id }), 0) });
});

test("a model that never answers", async () => {
  const { reply, id } = await turn(`http://127.0.0.1:${silent.port}`, 200);
  expect(reply).toMatchObject({ kind: "refused", reason: expect.stringContaining("did not answer") });
  expect(get(id)?.events.at(-1)?.type).toBe("RUN_FINISHED");
});

test("a model that cannot be reached", async () => {
  const { reply } = await turn("http://127.0.0.1:9", 5000);
  expect(reply).toMatchObject({ kind: "refused", reason: expect.stringContaining("could not be used") });
});
