import { afterAll, describe, expect, test } from "bun:test";
import provider from "@providers/beats/ollama-qwen-beats.ts";
import { splitIntoBeats } from "@stages/beats/split.ts";

describe("ollama/qwen-beats", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("beats");
    expect(provider.meta.id).toBe("ollama/qwen-beats");
  });

  test("is heavy, like every Ollama provider — the daemon holds one model", () => {
    expect(provider.meta.heavy).toBe(true);
    expect(typeof provider.unload).toBe("function");
  });

  test("a style is applied by default, so one run looks like one film", () => {
    expect(provider.params.parse({}).style.length).toBeGreaterThan(0);
  });

  test("params reject a typo rather than silently using the default", () => {
    expect(() => provider.params.parse({ stlye: "noir" })).toThrow();
  });

  test("declares no HF weights — Ollama pulls its own models", () => {
    expect(provider.weights).toBeUndefined();
  });
});

/**
 * Quality plan 2, section 0: the volcano run gave 6 lines and got 5 descriptions back
 * (lines 1 and 2 glued into their sentence). Paired by position, every shot after the
 * first showed the next line's picture and the last one got its own narration as the
 * prompt. The fake Ollama replays that reply, then answers each per-line repair.
 */
const BODY = "Magma forms beneath the Earth's surface when rocks melt due to heat and pressure from tectonic activities or mantle plumes. " +
  "This less dense magma rises towards the surface, setting the stage for potential eruptions. " +
  "When pressure builds up enough, a volcano erupts, spewing magma, ash, and gases from its vent or crater. " +
  "The eruption's style depends on the magma type; basaltic eruptions are fluid, while rhyolitic ones are thicker and stickier.";
const LINES = splitIntoBeats(BODY).map((b) => b.text);
const RECORDED = { beats: [
  { text: "Magma forms beneath the Earth's surface when rocks melt due to heat and pressure from tectonic activities or mantle plumes.", imagePrompt: "molten rock forming beneath the earth, with a cross-section view showing denser surrounding rock and less dense magma rising upward" },
  { text: LINES[2], imagePrompt: "magma chambers deep underground, viewed from below, with bubbles forming in the molten material as it begins to rise" },
  { text: LINES[3], imagePrompt: "volcano's crater with steam rising and small lava fountains erupting, showing the inside of the crater with molten lava and ash" },
  { text: LINES[4], imagePrompt: "two types of volcanic eruptions side by side: a fluid basaltic lava flow and a thicker rhyolitic lava flow" },
  { text: LINES[5], imagePrompt: "close-up of basaltic lava flowing smoothly over the ground and then a close-up of rhyolitic lava" },
] };

let perLine: (n: number, prompt: string) => string = (n) => `a lone photograph for line ${n}, wide, at dusk`;
const asked: string[] = [];
const fake = Bun.serve({ port: 0, fetch: async (req) => {
  if (req.method !== "POST") return Response.json({ version: "fake" });
  const prompt = ((await req.json()) as { messages: Array<{ role: string; content: string }> }).messages.at(-1)!.content;
  asked.push(prompt);
  const n = /Describe the picture for line (\d+)/u.exec(prompt);
  const content = n === null ? JSON.stringify(RECORDED) : perLine(Number(n[1]), prompt);
  return Response.json({ message: { content: content.startsWith("{") ? content : JSON.stringify({ imagePrompt: content }) } });
} });
const savedHost = process.env["OLLAMA_HOST"];
process.env["OLLAMA_HOST"] = `http://127.0.0.1:${fake.port}`;
afterAll(() => {
  fake.stop(true);
  if (savedHost === undefined) delete process.env["OLLAMA_HOST"];
  else process.env["OLLAMA_HOST"] = savedHost;
});

const runBeats = async () => {
  const notes: string[] = [];
  const llm: Array<{ purpose: string }> = [];
  const ctx = {
    report: (_u: string, m: string) => notes.push(m), recordLlm: (c: never) => llm.push(c),
    signal: new AbortController().signal, request: { topic: "how volcanoes erupt" },
  } as never;
  const unit = { unitId: "beats-0000", inputHash: "h", seed: 1, input: { body: BODY } };
  const out = [];
  for await (const r of provider.run([unit] as never, provider.params.parse({}), ctx)) out.push(r);
  const r = out[0] as { ok: boolean; out: { beats: Array<{ text: string; imagePrompt: string; fallback?: boolean }> } };
  return { r, notes, llm };
};

describe("ollama/qwen-beats: one description per line, never shifted, never the narration", () => {
  test("the recorded 5-for-6 reply is discarded and every line asked for its own picture", async () => {
    asked.length = 0;
    perLine = (n) => `a lone photograph for line ${n}, wide, at dusk`;
    const { r, notes, llm } = await runBeats();
    expect(r.ok).toBe(true);
    expect(LINES).toHaveLength(6);
    expect(r.out.beats.map((b) => b.text)).toEqual(LINES);
    r.out.beats.forEach((b, i) => {
      expect(b.imagePrompt.startsWith(`a lone photograph for line ${i + 1},`)).toBe(true);
      expect(b.imagePrompt.startsWith(b.text)).toBe(false);
    });
    expect(llm.filter((c) => c.purpose === "beats:repair")).toHaveLength(6);
    expect(notes.filter((n) => n.includes("asked again"))).toHaveLength(6);
    // The whole narration is the context of every per-line call.
    expect(asked.at(-1)).toContain(LINES[0]);
  });

  test("a line whose repair still fails gets the topic as one photograph, marked fallback", async () => {
    perLine = (n, prompt) => (n === 6 ? (prompt.includes("rejected") ? LINES[5]! : "a flow side by side with another flow") : `a lone photograph for line ${n}, wide, at dusk`);
    const { r } = await runBeats();
    const last = r.out.beats[5]!;
    expect(last.imagePrompt.startsWith("a single photograph of how volcanoes erupt")).toBe(true);
    expect(last.fallback).toBe(true);
    expect(r.out.beats[0]!.fallback).toBeUndefined();
    // The rejected description's reason went into the second ask.
    expect(asked.some((p) => p.includes("The last description was rejected: two pictures in one: side by side"))).toBe(true);
  });

  test("a repair reply that is not JSON costs that line its description, not the whole film", async () => {
    perLine = (n) => (n === 2 ? "{not json" : `a lone photograph for line ${n}, wide, at dusk`);
    const { r } = await runBeats();
    expect(r.ok).toBe(true);
    expect(r.out.beats[1]!.fallback).toBe(true);
    expect(r.out.beats[2]!.imagePrompt.startsWith("a lone photograph for line 3,")).toBe(true);
  });
});
