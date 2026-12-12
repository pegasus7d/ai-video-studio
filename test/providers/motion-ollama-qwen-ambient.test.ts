import { afterAll, describe, expect, test } from "bun:test";
import provider from "@providers/motion/ollama-qwen-ambient.ts";

/**
 * ollama/qwen-ambient (ADR 0030 addendum): asks qwen whether a picture holds something
 * that moves on its own without the scene changing. A fake Ollama answers, so what is
 * tested is what is asked, what is kept, the note, and that the call is recorded.
 */
let answer = { moves: true, what: "smoke" };
const seen: Array<{ messages: Array<{ role: string; content: string }>; format?: unknown }> = [];
const server = Bun.serve({ port: 0, fetch: async (req) => {
  if (req.method !== "POST") return Response.json({ version: "fake" });
  seen.push(await req.json() as never);
  return Response.json({ message: { content: JSON.stringify(answer) } });
} });
const saved = process.env["OLLAMA_HOST"];
process.env["OLLAMA_HOST"] = `http://127.0.0.1:${server.port}`;
afterAll(() => {
  server.stop(true);
  if (saved === undefined) delete process.env["OLLAMA_HOST"];
  else process.env["OLLAMA_HOST"] = saved;
});

const notes: string[] = [];
const calls: Array<{ purpose: string; unitId: string }> = [];
const ctx = { report: (_u: string, m: string) => notes.push(m), recordLlm: (c: never) => calls.push(c), signal: new AbortController().signal } as never;
const run = async (description: string, picture = 3) => {
  const out = [];
  const unit = { unitId: `motion-000${picture}`, inputHash: "h", seed: 1, input: { picture, description } };
  for await (const r of provider.run([unit] as never, provider.params.parse({}), ctx)) out.push(r);
  return out[0]!;
};

describe("ollama/qwen-ambient", () => {
  test("declares the stage its directory implies, and is qwen's weight on the Governor", () => {
    expect(provider.meta.stage).toBe("motion");
    expect(provider.meta.id).toBe("ollama/qwen-ambient");
    expect(provider.meta.heavy).toBe(true);
    expect(provider.meta.ramGB).toBeCloseTo(4.8, 1);
    expect(typeof provider.unload).toBe("function");
  });

  test("runs when ollama answers", async () => {
    expect(await provider.isAvailable()).toEqual({ ok: true });
  });

  test("a picture with ambient motion: kept as moving, with what moves, and the call recorded", async () => {
    answer = { moves: true, what: "smoke" };
    const r = await run("a rocket on its pad, smoke at the base", 1);
    expect(r).toMatchObject({ ok: true, out: { moves: true, what: "smoke" } });
    expect(notes.at(-1)).toBe("picture 1: smoke moves on its own — animating");
    expect(calls.at(-1)).toMatchObject({ purpose: "ambient", unitId: "motion-0001" });
    const last = seen.at(-1)!;
    expect(last.messages.find((m) => m.role === "user")?.content).toContain("a rocket on its pad, smoke at the base");
    expect(last.format).toBeDefined();
  });

  test("nothing moves on its own: kept as still, and the note says what happens instead", async () => {
    answer = { moves: false, what: "" };
    const r = await run("a rocket silhouette against the Earth from orbit");
    expect(r).toMatchObject({ ok: true, out: { moves: false } });
    expect(notes.at(-1)).toBe("picture 3: nothing moves on its own — still + camera move");
  });

  test("the instruction is generic: the ambient things listed, no topic words, and it lives in agents/", () => {
    const system = seen.at(-1)!.messages.find((m) => m.role === "system")!.content;
    for (const w of ["smoke", "water", "clouds", "foliage", "flags", "steam", "flicker"]) expect(system).toContain(w);
    expect(system).not.toMatch(/rocket|orbit/iu);
  });
});
