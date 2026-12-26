import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import provider from "@providers/judge/ollama-qwen3-vl.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/** A fake Ollama: what is tested is what is asked, what is kept, and that the call is recorded. */
let answer: Record<string, unknown> = {};
let done = "stop";
let models = ["qwen3-vl:8b"];
const seen: Array<{ raw: boolean; prompt: string; images: string[]; format: { properties: object }; options: { num_predict: number } }> = [];
const server = Bun.serve({ port: 0, fetch: async (req) => {
  const { pathname } = new URL(req.url);
  if (pathname === "/api/tags") return Response.json({ models: models.map((name) => ({ name })) });
  if (pathname !== "/api/generate") return Response.json({ version: "fake" });
  const body = await req.json() as (typeof seen)[number] & { keep_alive: unknown };
  if (body.keep_alive !== 0) seen.push(body);
  return Response.json({ response: JSON.stringify(answer), done_reason: done });
} });
const saved = process.env["OLLAMA_HOST"];
process.env["OLLAMA_HOST"] = `http://127.0.0.1:${server.port}`;
afterAll(() => {
  server.stop(true);
  if (saved === undefined) delete process.env["OLLAMA_HOST"];
  else process.env["OLLAMA_HOST"] = saved;
});

const dir = mkdtempSync(join(tmpdir(), "avs-judge-"));
const { path: ffmpeg } = await resolveFfmpeg();
const make = async (name: string, src: string, ...args: string[]) => {
  await runOrThrow(ffmpeg, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", src, ...args, join(dir, name)]);
  return join(dir, name);
};
const [a, b, clip] = await Promise.all([
  make("a.png", "testsrc=s=360x640", "-frames:v", "1"), make("b.png", "mandelbrot=s=360x640", "-frames:v", "1"),
  make("c.mp4", "testsrc=s=360x640:d=1:r=10"),
]);

const calls: Array<{ purpose: string; unitId: string }> = [];
const notes: string[] = [];
const ctx = { workDir: dir, report: (_u: string, m: string) => notes.push(m), recordLlm: (c: never) => calls.push(c), signal: new AbortController().signal } as never;
const ask = async (input: Record<string, unknown>) => {
  const unit = { unitId: "judge-0001", inputHash: "h", seed: 1, input: { at: "still", topic: "a young eagle", prompt: "it spreads its wings", noPeople: true, path: a, ...input } };
  const out = [];
  for await (const r of provider.run([unit] as never, provider.params.parse({}), ctx)) out.push(r);
  return out[0]!;
};
const good = { seen: "an eagle chick", asked: "an eagle chick", subject: true, people: false, text: false };

describe("ollama/qwen3-vl", () => {
  test("is a heavy judge that can be released", () => {
    expect(provider.meta).toMatchObject({ id: "ollama/qwen3-vl", stage: "judge", heavy: true });
    expect(typeof provider.unload).toBe("function");
  });

  test("a model that was never pulled makes it unavailable, with the command that fixes it", async () => {
    expect(await provider.isAvailable()).toEqual({ ok: true });
    models = ["qwen2.5:7b-instruct"];
    expect(await provider.isAvailable()).toMatchObject({ ok: false, reason: expect.stringContaining("ollama pull qwen3-vl:8b") });
    models = ["qwen3-vl:8b"];
  });

  test("a good picture: one image sent, the shot and the film named, nothing wrong, the call recorded", async () => {
    answer = good;
    expect(await ask({})).toMatchObject({ ok: true, out: { ...good, problems: [] } });
    const { images, prompt } = seen.at(-1)!;
    expect(images).toHaveLength(1);
    expect(prompt).toContain("it spreads its wings");
    expect(prompt).toContain("a young eagle");
    expect(calls.at(-1)).toMatchObject({ purpose: "judge", unitId: "judge-0001" });
  });

  test("the wrong animal and a person are problems, and the note says which", async () => {
    answer = { ...good, seen: "a man with wings", subject: false, people: true };
    expect(await ask({})).toMatchObject({ ok: true, out: { problems: ["subject", "people"] } });
    expect(notes.at(-1)).toContain("a man with wings");
  });

  test("a reference gets a look of its own: beside it, the judge described the reference instead", async () => {
    answer = { ...good, subject: false, sameSubject: false };
    seen.length = 0;
    expect(await ask({ reference: b })).toMatchObject({ out: { sameSubject: false, problems: ["subject", "sameSubject"] } });
    expect(seen.map((s) => s.images.length)).toEqual([1, 2]);
    expect(Object.keys(seen[0]!.format.properties)).not.toContain("sameSubject");
    expect(Object.keys(seen[1]!.format.properties)).toEqual(["first", "second", "sameSubject"]);
  });

  test("a plate that shows no subject is right: no problem", async () => {
    answer = { ...good, seen: "a rocky cliff face", asked: "a high cliff nest", subject: false };
    expect(await ask({ plate: true })).toMatchObject({ ok: true, out: { problems: [] } });
    expect(notes.at(-1)).toBe("shows a rocky cliff face: ok");
  });

  test("a repeat of the shot before is measured from the pixels, never asked", async () => {
    answer = good;
    expect(await ask({ previous: a })).toMatchObject({ out: { duplicate: true, problems: ["duplicate"] } });
    expect(await ask({ previous: b })).toMatchObject({ out: { duplicate: false, problems: [] } });
    expect(seen.at(-1)!.images).toHaveLength(1);
  });

  test("a clip's first and last frame are read out of it", async () => {
    answer = good;
    for (const at of ["first", "last"]) expect(await ask({ path: clip, at })).toMatchObject({ ok: true });
  });

  test("an answer that is not an answer fails the unit, not the film", async () => {
    answer = { seen: "?" };
    expect(await ask({})).toMatchObject({ ok: false });
  });

  test("it answers without thinking first, and cannot run on: the pulled build thinks for minutes and ignores `think: false`", async () => {
    answer = good;
    await ask({});
    expect(seen.at(-1)!.raw).toBe(true);
    expect(seen.at(-1)!.prompt).toEndWith("<|im_start|>assistant\n<think>\n\n</think>\n\n");
    expect(seen.at(-1)!.options.num_predict).toBeLessThanOrEqual(400);
    done = "length";
    expect(await ask({})).toMatchObject({ ok: false, error: expect.stringContaining("ran past") });
    done = "stop";
  });

  test("the instruction is generic and lives in agents/", () => {
    expect(seen.at(-1)!.prompt.split("<|im_end|>")[0]).not.toMatch(/eagle|dove|chick|volcano|rocket/iu);
  });
});
