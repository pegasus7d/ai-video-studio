import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import provider from "@providers/beats/ollama-h3-shots.ts";

/** ollama/h3-shots (ADR 0043): one planned H3 shot a sentence, by a stand-in Ollama that answers what it is told to. */
const dir = mkdtempSync(join(tmpdir(), "h3-shots-"));
const shot = (line: number, over: object = {}) => ({
  line, cast: ["Juno"], place: "play-park", opens: "Juno stands on the platform", action: "Juno looks down", ends: "Juno stands at the edge",
  camera: "wide shot", sounds: "quiet room", once: "", ...over,
});
let answers: object[] = [];
let installed: string[] = [];
const asked: Array<{ system: string; prompt: string }> = [];
const fake = Bun.serve({ port: 0, fetch: async (req) => {
  if (new URL(req.url).pathname === "/api/tags") return Response.json({ models: installed.map((name) => ({ name })) });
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
const run = async (body = "Juno looked down. Then she jumped.") => {
  const ctx = { report: () => {}, recordLlm: () => {}, artifactsDir: dir, signal: new AbortController().signal, request: { topic: "the jump", language: "en" } } as never;
  for await (const r of provider.run([{ unitId: "beats-0000", inputHash: "h", seed: 1, input: { body } }] as never, provider.params.parse({ series: "juno-and-pim" }), ctx)) return r;
  throw new Error("nothing came back");
};

describe("ollama/h3-shots", () => {
  test("a sentence is a shot: its H3 prompt, its pictures by content, and the next opens where it ended", async () => {
    answers = [{ shots: [shot(1), shot(2, { opens: "Juno sits", action: "Juno jumps", ends: "Juno lands", once: "Juno's jump" })] }];
    const r = await run();
    if (!r.ok) throw new Error(r.error);
    const [a, b] = r.out.beats;
    expect(a!.text).toBe("Juno looked down.");
    expect(a!.shot!.prompt).toStartWith("subject_definitions:");
    expect(b!.shot!.prompt).toContain("It continues the shot before and opens with this: <Subject 1> stands at the edge.");
    expect(b!.shot!.about).toBe("The girl jumps in an indoor soft-play hall");
    for (const ref of a!.shot!.refs) expect(ref.startsWith(dir) && existsSync(ref)).toBe(true); // in the store: a run outlives an edit to the bible
    expect(readFileSync(a!.shot!.refs[0]!).equals(readFileSync("series/juno-and-pim/juno.jpg"))).toBe(true);
  });
  test("it is told who and where there is, and about how long each line lasts", async () => {
    answers = [{ shots: [shot(1), shot(2)] }];
    await run();
    expect(asked[0]!.system).toContain("Pim: the careful one");
    expect(asked[0]!.system).toContain("play-park: an indoor soft-play hall");
    expect(asked[0]!.prompt).toMatch(/1\. \(about \d+ seconds\) Juno looked down\./u);
  });
  test("a shot that is wrong or missing is asked for again, once, with the reason", async () => {
    answers = [{ shots: [shot(1, { ends: "" })] }, shot(1), shot(2)];
    expect((await run()).ok).toBe(true);
    expect(asked).toHaveLength(3);
    expect(asked[1]!.prompt).toContain('"ends" is empty');
    answers = [{ shots: [shot(1), shot(2, { place: "moon" })] }, shot(2, { place: "moon" })];
    const r = await run();
    expect(r).toMatchObject({ ok: false });
    expect(JSON.stringify(r)).toContain("line 2");
  });
  test("the brain is there under the name Ollama lists it by, with its :latest", async () => {
    installed = ["qwen3.5-35b-a3b:latest"];
    expect(await provider.isAvailable()).toEqual({ ok: true });
    installed = ["qwen3.5-35b-a3b:q8"];
    expect((await provider.isAvailable()).ok).toBe(false);
  });
  test("editing the bible makes new shots", () => {
    expect(provider.identity!(provider.params.parse({ series: "juno-and-pim" }))).toMatchObject({ series: expect.any(String), pack: expect.any(String) });
  });
});
