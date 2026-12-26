import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import provider from "@providers/beats/ollama-qwen-beats.ts";

/** `subjects: true` (ADR 0033): qwen picks a 3D subject per shot, and that shot's picture asks for the place only. */
const dir = mkdtempSync(join(tmpdir(), "avs-cast-"));
const bin = join(dir, "blender");
writeFileSync(bin, "#!/bin/sh\n"); chmodSync(bin, 0o755);
writeFileSync(join(dir, "assets.yaml"), JSON.stringify({ assets: [{ id: "wolf", file: "wolf.glb", licence: "CC0-1.0", source: "https://x.org", tags: ["wolf"],
  clips: { run: { action: "Run", frames: 24, loopable: true } } }] }));
writeFileSync(join(dir, "wolf.glb"), "x");

const asked: Array<{ system: string; prompt: string; format: string; cap: number }> = [];
const row = (line: number, asset: string, setting: string) => ({ line, asset, action: "run", camera: "side", placement: "left", scale: 0.4, travel: "left-to-right", setting });
const fake = Bun.serve({ port: 0, fetch: async (req) => {
  if (req.method !== "POST") return Response.json({ version: "fake" });
  const body = await req.json() as { messages: Array<{ content: string }>; format: unknown; options: { num_predict: number } };
  const format = JSON.stringify(body.format);
  asked.push({ system: body.messages[0]!.content, prompt: body.messages.at(-1)!.content, format, cap: body.options.num_predict });
  const content = format.includes('"setting"')
    ? { shots: [row(1, "wolf", "a snowy pine forest at dawn, wide shot"), row(2, "none", "an empty frozen lake at dusk, low angle")] }
    : { beats: [{ text: "", imagePrompt: "a lone wolf running through deep snow at dawn" }, { text: "", imagePrompt: "a lone tree beside a frozen lake at dusk" }] };
  return Response.json({ message: { content: JSON.stringify(content) } });
} });
const KEYS = ["OLLAMA_HOST", "AVS_BLENDER_BIN", "AVS_BLENDER_DIR", "AVS_BLENDER_ASSETS"] as const;
const saved = KEYS.map((k) => process.env[k]);
beforeEach(() => {
  process.env["OLLAMA_HOST"] = `http://127.0.0.1:${fake.port}`; process.env["AVS_BLENDER_BIN"] = bin; process.env["AVS_BLENDER_DIR"] = dir;
  delete process.env["AVS_BLENDER_ASSETS"];
  asked.length = 0; notes.length = 0;
});
afterAll(() => {
  fake.stop(true); rmSync(dir, { recursive: true, force: true });
  KEYS.forEach((k, i) => { if (saved[i] === undefined) delete process.env[k]; else process.env[k] = saved[i]; });
});
const notes: string[] = [];
const run = async (params: object, body = "The wolf ran through the snow. Night came to the lake.") => {
  const ctx = { report: (_u: string, m: string) => notes.push(m), recordLlm: () => {}, signal: new AbortController().signal, request: { topic: "a wolf in winter", language: "en" } } as never;
  const out = [];
  for await (const r of provider.run([{ unitId: "beats-0000", inputHash: "h", seed: 1, input: { body } }] as never, provider.params.parse(params), ctx)) out.push(r);
  const r = out[0]!;
  if (!r.ok) throw new Error(r.error);
  return r.out.beats;
};

describe("ollama/qwen-beats with subjects", () => {
  test("a cast shot carries its pick, and its picture is the place without the animal", async () => {
    const [a, b] = await run({ subjects: true, style: "film look" });
    expect(a!.subject).toEqual({ asset: "wolf", action: "run", camera: "side", placement: "left", scale: 0.4, travel: "left-to-right" });
    expect(a!.imagePrompt).toBe("a snowy pine forest at dawn, wide shot, empty scene, no animals, no people. film look");
    expect(b!.subject).toBeUndefined();
    expect(b!.imagePrompt).toContain("an empty frozen lake");
  });
  test("the model may only name what the library has", async () => {
    await run({ subjects: true });
    expect(asked[1]!.format).toContain('"enum":["wolf","none"]');
    expect(asked[1]!.format).toContain('"enum":["run"]');
  });
  test("a long film's cast is not cut off: the answer may grow with the shots", async () => {
    await run({ subjects: true }, Array.from({ length: 40 }, (_, i) => `The wolf ran through the deep snow of valley ${i + 1}.`).join(" "));
    const cast = asked.find((a) => a.format.includes('"setting"') && a.prompt.includes("40."))!;
    expect(cast.cap).toBeGreaterThanOrEqual(40 * 200);
  });
  test("only a picture that shows the animal is framed like a wildlife documentary: an empty place would grow one", async () => {
    const [plate] = await run({ subjects: true });
    const [picture] = await run({});
    expect(plate!.imagePrompt).not.toContain("wildlife");
    expect(picture!.imagePrompt).toContain("wildlife documentary");
  });
  test("repaint: a cast line a kit shot is about gets that shot's whole picture and no low-poly animal; off, or without the scans, nothing changes", async () => {
    const mine = join(dir, "kit"); mkdirSync(mine, { recursive: true });
    const scan = { file: "s.glb", licence: "CC0-1.0", source: "https://x.org" };
    writeFileSync(join(mine, "assets.yaml"), JSON.stringify({ assets: [{ id: "wolf", file: "wolf.glb", licence: "CC0-1.0", source: "https://x.org", tags: ["wolf"],
      clips: { run: { action: "Run", frames: 24, loopable: true } } }], scans: { s: scan, sky: { ...scan, file: "sky.hdr" } } }));
    writeFileSync(join(mine, "world.yaml"), JSON.stringify({ subjects: { w: { scan: "s" } }, moods: { m: { sky: "sky" } }, settings: { p: { pieces: [{ scan: "s" }] } },
      shots: { dash: { act: "perched", subject: "w", setting: "p", mood: "m", seconds: 2, repaint: { asset: "wolf", words: ["ran"], picture: "A wolf in snow", motion: "A wolf runs" } } } }));
    writeFileSync(join(mine, "wolf.glb"), "x");
    process.env["AVS_BLENDER_DIR"] = mine;
    expect((await run({ subjects: true, repaint: 1 }))[0]!.subject?.asset).toBe("wolf");
    expect(notes.join(" ")).toContain("s.glb");
    for (const f of ["s.glb", "sky.hdr"]) writeFileSync(join(mine, f), "x");
    expect((await run({ subjects: true }))[0]).not.toHaveProperty("world");
    const [a] = await run({ subjects: true, repaint: 1, style: "film look" });
    expect(a).toMatchObject({ world: { shot: "dash", motion: "A wolf runs" }, imagePrompt: expect.stringMatching(/^A wolf in snow, framed like a wildlife documentary\. film look$/u) });
    expect(a).not.toHaveProperty("subject");
    expect(provider.params.safeParse({ repaint: 3 }).success).toBe(false);
  });
  test("without the param nothing is asked and nothing changes", async () => {
    const [a] = await run({});
    expect(asked.length).toBe(1);
    expect(a!.imagePrompt).toContain("a lone wolf");
    expect(provider.params.parse({})).not.toHaveProperty("subjects");
  });
  test("no Blender: the film keeps its animals in the pictures, and the log says why", async () => {
    process.env["AVS_BLENDER_BIN"] = join(dir, "gone");
    const [a] = await run({ subjects: true });
    expect(a!.imagePrompt).toContain("a lone wolf");
    expect(notes.join(" ")).toContain("gone");
  });
  test("installing Blender or changing the library asks again; a plain run's identity is untouched", () => {
    const on = provider.params.parse({ subjects: true });
    const before = provider.identity!(on);
    process.env["AVS_BLENDER_BIN"] = join(dir, "gone");
    expect(provider.identity!(on)).not.toEqual(before as never);
    expect(Object.keys(provider.identity!(provider.params.parse({})) as object)).toEqual(["pack"]);
  });
});
