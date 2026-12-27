import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadSeries, voiceOf } from "@shared/series.ts";
import provider from "@providers/beats/ollama-h3-dialogue.ts";

/** ollama/h3-dialogue (ADR 0044): a scene of shots, one speaker each, by a stand-in Ollama that answers what it is told to. */
const dir = mkdtempSync(join(tmpdir(), "h3-dialogue-"));
const shot = (who: string, line: string, over: object = {}) => ({
  who, line, opens: `${who} stands on the platform`, action: `${who} grins`, ends: `${who} stands still`, camera: "medium close-up", sounds: "quiet room", ...over,
});
const scene = (...shots: object[]) => ({ scenes: [{ place: "play-park", shots }] });
let answers: object[] = [];
const asked: Array<{ system: string; prompt: string }> = [];
const fake = Bun.serve({ port: 0, fetch: async (req) => {
  if (req.method !== "POST") return Response.json({ version: "fake" });
  const body = await req.json() as { messages: Array<{ content: string }> };
  asked.push({ system: body.messages[0]!.content, prompt: body.messages.at(-1)!.content });
  return Response.json({ message: { content: JSON.stringify(answers.shift()) } });
} });
const saved = [process.env["OLLAMA_HOST"], process.env["AVS_BRAIN_URL"]] as const;
beforeEach(() => { process.env["OLLAMA_HOST"] = `http://127.0.0.1:${fake.port}`; process.env["AVS_BRAIN_URL"] = ""; asked.length = 0; });
afterAll(() => {
  fake.stop(true); rmSync(dir, { recursive: true, force: true });
  for (const [i, k] of ["OLLAMA_HOST", "AVS_BRAIN_URL"].entries()) { if (saved[i] === undefined) delete process.env[k]; else process.env[k] = saved[i]; }
});
const run = async (language = "en", maxShots = 3, body = "Juno wants to jump. Pim is afraid.") => {
  const ctx = { report: () => {}, recordLlm: () => {}, artifactsDir: dir, signal: new AbortController().signal, request: { topic: "the jump", language } } as never;
  const params = provider.params.parse({ series: "juno-and-pim", maxShots });
  for await (const r of provider.run([{ unitId: "beats-0000", inputHash: "h", seed: 1, input: { body } }] as never, params, ctx)) return r;
  throw new Error("nothing came back");
};

describe("ollama/h3-dialogue", () => {
  test("a line is a beat: its words, its speaker's voice, and the speaker's picture with the place's", async () => {
    answers = [scene(shot("Juno", "Pim, watch this!"), shot("Pim", "Please be careful."), shot("Juno", ""))];
    const r = await run();
    if (!r.ok) throw new Error(r.error);
    const { beats } = r.out;
    expect(beats.map((b) => [b.index, b.text, b.shot!.talk])).toEqual([
      [0, "Pim, watch this!", { who: "Juno", voice: "af_bella" }], [1, "Please be careful.", { who: "Pim", voice: "af_sky" }], [2, "The girl grins in an indoor soft-play hall", {}],
    ]);
    expect(beats.every((b) => b.shot!.refs.length === 2 && b.shot!.refs[1] === beats[0]!.shot!.refs[1])).toBe(true);
    expect(beats[0]!.shot!.refs[0]).toBe(beats[2]!.shot!.refs[0]!);
    expect(beats[0]!.shot!.refs[0]!.startsWith(dir)).toBe(true); // in the store: a run outlives an edit to the bible
  });
  test("it is told who there is, the story, and how many shots it may have", async () => {
    answers = [scene(shot("Juno", "Hi."))];
    await run();
    expect(asked[0]!.system).toContain("Pim: the careful one");
    expect(asked[0]!.prompt).toContain("Pim is afraid.");
    expect(asked[0]!.prompt).toContain("At most 3 shots");
  });
  test("a script that is wrong is asked for again, once, with the reason", async () => {
    answers = [scene(shot("Juno", "Hi. Pim: Hello.")), scene(shot("Juno", "Hi."), shot("Pim", "Hello."))];
    expect((await run()).ok).toBe(true);
    expect(asked[1]!.prompt).toContain("two speakers");
    answers = [scene(), scene()];
    expect(JSON.stringify(await run())).toContain("no shots");
  });
  test("another language than the voices speak is refused before the brain is asked", async () => {
    expect(JSON.stringify(await run("fr"))).toContain("in English or Hindi");
    expect(asked).toHaveLength(0);
  });
  test("a Hindi film speaks in a Hindi voice, and H3 is told the line is Hindi", async () => {
    answers = [scene(shot("Juno", "चिंता मत करो, सब ठीक हो जाएगा।"))];
    const r = await run("hi");
    if (!r.ok) throw new Error(r.error);
    const [beat] = r.out.beats;
    expect(beat).toMatchObject({ text: "चिंता मत करो, सब ठीक हो जाएगा।", shot: { talk: { voice: voiceOf(loadSeries("juno-and-pim"), "Juno", "hi") } } });
    expect(beat!.shot!.prompt).toContain("one short Hindi line.");
    expect(beat!.shot!.prompt).toContain("<d>[Hindi] चिंता मत करो, सब ठीक हो जाएगा।</d>");
    expect(beat!.shot!.prompt).not.toContain("English");
  });
  test("a long film is written a part at a time, each told what was just said, and comes back as one list", async () => {
    const talk = (word: string, n: number) => scene(...Array.from({ length: n }, (_, i) => shot(i % 2 === 0 ? "Juno" : "Pim", `${word} ${i}`)));
    answers = [talk("Up", 12), talk("Down", 12)];
    const r = await run("en", 24, "They climb up.\n\nThey come down.");
    if (!r.ok) throw new Error(r.error);
    expect(r.out.beats.map((b) => b.index)).toEqual(Array.from({ length: 24 }, (_, i) => i));
    expect(r.out.beats[12]!.text).toBe("Down 0");
    expect(asked).toHaveLength(2);
    expect(asked[0]!.prompt).toContain("At most 12 shots");
    expect(asked[1]!.prompt).toContain("Pim: Up 11");
    // Shown what comes later, the brain told it at once: part 2 of 18 had the events of parts 3 to 5.
    expect(asked[0]!.prompt).not.toContain("They come down.");
    expect(asked[1]!.prompt).toContain("They climb up.");
  });
  test("a part has to be about as long as its share, by the grammar of its answer; a short film has no least length", async () => {
    const two = scene(shot("Juno", "Hi."), shot("Pim", "Hello."));
    answers = [two, two, two];
    expect((await run("en", 24, "They climb up.\n\nThey come down.")).ok).toBe(true);
    expect(asked[0]!.prompt).toContain('"minItems":10,"maxItems":12');
    await run();
    expect(asked[2]!.prompt).not.toContain("minItems");
  });
  test("in a part of a long film every shot has a line: held to a length, the brain filled 12 of 18 with silence", async () => {
    const two = scene(shot("Juno", "Hi."), shot("Pim", "Hello."));
    answers = [two, two, two];
    await run("en", 24, "They climb up.\n\nThey come down.");
    expect(asked[0]!.prompt).toContain('"line":{"type":"string","minLength":2}');
    await run();
    expect(asked[2]!.prompt).toContain('"line":{"type":"string"}'); // a short one may have a reaction
  });
});
