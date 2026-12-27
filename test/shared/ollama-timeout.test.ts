import { afterEach, expect, spyOn, test } from "bun:test";
import { chat } from "@shared/ollama.ts";

/** Bun's fetch gives up after 5 minutes. A long answer on a busy Mac took 5 min 7 s, and a film lost the parts before it (run_my5rf9y5). */
const saved = process.env["AVS_BRAIN_URL"];
afterEach(() => { if (saved === undefined) delete process.env["AVS_BRAIN_URL"]; else process.env["AVS_BRAIN_URL"] = saved; });

test("a long answer is waited for past fetch's own 5 minutes, and a caller can still stop it", async () => {
  process.env["AVS_BRAIN_URL"] = "";
  const sent: Array<RequestInit & { timeout?: unknown }> = [];
  const spy = spyOn(globalThis, "fetch").mockImplementation((async (_url: string, init: RequestInit) => {
    sent.push(init);
    return Response.json({ message: { content: "yes" } });
  }) as never);
  const stop = new AbortController();
  try { await chat({ model: "m", prompt: "p", signal: stop.signal }); } finally { spy.mockRestore(); }
  expect(sent[0]!.timeout).toBe(false);
  expect(sent[0]!.signal!.aborted).toBe(false);
  stop.abort();
  expect(sent[0]!.signal!.aborted).toBe(true);
});
