import { afterAll, describe, expect, test } from "bun:test";
import provider, { shotDesignerSystem } from "@providers/beats/ollama-qwen-beats.ts";
import { animalStory, checkImagePrompt } from "@shared/image-prompt-check.ts";

/**
 * An animal story has no people in it (owner, ADR 0032 addendum). run_mxloujc0, about ants,
 * drew a man pushing the boulder ("several ants working together to push…") and a human face
 * ("an ant pushing hard … face partially hidden in shadow"). The fake Ollama replays both.
 */
const TOPIC = "tiny ants pushing a giant boulder up a sunny dirt path, mostly close-ups";

describe("what an animal story is", () => {
  test("a topic about animals and nobody else", () => {
    expect(animalStory(TOPIC)).toBe(true);
    expect(animalStory("how wolves hunt in winter")).toBe(true);
  });

  test("not a story with people in it, and not one with no animal", () => {
    expect(animalStory("a farmer and his dog")).toBe(false);
    expect(animalStory("the fall of Constantinople")).toBe(false);
  });
});

describe("a person in an animal story's picture is asked again", () => {
  test("a man, a hand, a face", () => {
    expect(checkImagePrompt("a man pushing a boulder beside the ants, wide", "line", { animals: true })).toMatch(/people/u);
    expect(checkImagePrompt("an ant pushing hard, face partially hidden in shadow", "line", { animals: true })).toMatch(/people/u);
  });

  test("only animals: fine; and without the flag nothing changes", () => {
    expect(checkImagePrompt("a tiny ant pushing a pebble up a dirt path, macro close-up", "line", { animals: true })).toBeUndefined();
    expect(checkImagePrompt("a man pushing a boulder up a dirt path, wide", "line")).toBeUndefined();
  });

  test("the instruction says so, in place of the no-faces rule", () => {
    const system = shotDesignerSystem(true, TOPIC, false, "", true);
    expect(system).toContain("no people");
    expect(system).not.toContain("Frame people from behind");
  });
});

const LINES = ["एक चींटी पहाड़ नहीं हिला सकती।", "लेकिन एक टीम हिला सकती है।", "तो मत कहो, मैं नहीं कर सकता।"];
const REPLY = { beats: [
  { text: LINES[0], imagePrompt: "A tiny ant struggling to move a large boulder on a dirt path, close-up" },
  { text: LINES[1], imagePrompt: "Several ants and a man working together to push the boulder up the path, wide shot" },
  { text: LINES[2], imagePrompt: "An ant pushing hard against the boulder, face partially hidden in shadow" },
] };
const asked: string[] = [];
const fake = Bun.serve({ port: 0, fetch: async (req) => {
  if (req.method !== "POST") return Response.json({ version: "fake" });
  const body = (await req.json()) as { messages: Array<{ role: string; content: string }> };
  const prompt = body.messages.at(-1)!.content;
  asked.push(`${body.messages[0]?.content ?? ""}\n${prompt}`);
  const n = /Describe the picture for line (\d+)/u.exec(prompt);
  const content = n === null ? REPLY : { imagePrompt: `a line of ants hauling a pebble for line ${n[1]}, macro close-up` };
  return Response.json({ message: { content: JSON.stringify(content) } });
} });
const savedHost = process.env["OLLAMA_HOST"];
process.env["OLLAMA_HOST"] = `http://127.0.0.1:${fake.port}`;
afterAll(() => {
  fake.stop(true);
  if (savedHost === undefined) delete process.env["OLLAMA_HOST"];
  else process.env["OLLAMA_HOST"] = savedHost;
});

describe("ollama/qwen-beats on an animal story", () => {
  test("people are kept out: the prompt says no people, and a person in a reply is asked again", async () => {
    const ctx = { report: () => {}, recordLlm: () => {}, signal: new AbortController().signal, request: { topic: TOPIC } } as never;
    const unit = { unitId: "beats-0000", inputHash: "h", seed: 1, input: { body: LINES.join(" ") } };
    const out = [];
    for await (const r of provider.run([unit] as never, provider.params.parse({}), ctx)) out.push(r);
    const beats = (out[0] as { out: { beats: Array<{ imagePrompt: string }> } }).out.beats;
    expect(asked[0]).toContain("no people");
    expect(beats[0]!.imagePrompt).toMatch(/^A tiny ant struggling .*wildlife documentary/u);
    expect(beats[1]!.imagePrompt.startsWith("a line of ants hauling a pebble for line 2")).toBe(true);
    expect(beats[2]!.imagePrompt.startsWith("a line of ants hauling a pebble for line 3")).toBe(true);
    for (const b of beats) {
      expect(b.imagePrompt).toContain("wildlife documentary");
      expect(b.imagePrompt).not.toMatch(/no people/u); // FLUX has no negative prompt: naming people draws them
    }
    expect(asked.some((p) => p.includes("The last description was rejected: a person in an animal story"))).toBe(true);
  });
});
