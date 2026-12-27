import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import provider from "@providers/video/comfy-workflow.ts";
import { runCommand } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { fillWorkflow } from "@shared/comfy.ts";

/** comfy/workflow (ADR 0041) against a fake ComfyUI that hands back a real 49-frame clip; the HTTP itself is tested in shared/comfy. */
const dir = mkdtempSync(join(tmpdir(), "avs-comfy-provider-"));
const { path: ffmpeg } = await resolveFfmpeg();
const still = join(dir, "still.png");
const clip = join(dir, "clip.mp4");
const posted: Record<string, { inputs: Record<string, unknown> }>[] = [];
const server = Bun.serve({ port: 0, async fetch(req) {
  const path = new URL(req.url).pathname.replace("/api", "");
  if (path === "/upload/image") return Response.json({ name: "sent.png" });
  if (path === "/prompt") {
    const { prompt } = (await req.json()) as { prompt: (typeof posted)[number] };
    if (JSON.stringify(prompt).includes("fail-me")) return Response.json({ error: { message: "no such model" } }, { status: 400 });
    posted.push(prompt);
    return Response.json({ prompt_id: "p" });
  }
  if (path === "/history/p") return Response.json({ p: { status: { status_str: "success", messages: [] }, outputs: { save: { images: [{ filename: "c.mp4", subfolder: "", type: "output" }] } } } });
  if (path === "/view") return new Response(Bun.file(clip));
  return Response.json({});
} });
const saved = process.env["AVS_COMFY_URL"];
beforeAll(async () => {
  process.env["AVS_COMFY_URL"] = `http://127.0.0.1:${server.port}`;
  await runCommand(ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=64x36:rate=24", "-vf", "hue=s=0", "-frames:v", "49", clip]);
  await runCommand(ffmpeg, ["-v", "error", "-y", "-i", clip, "-frames:v", "1", still]);
});
afterAll(async () => {
  if (saved === undefined) delete process.env["AVS_COMFY_URL"]; else process.env["AVS_COMFY_URL"] = saved;
  await server.stop(true);
  rmSync(dir, { recursive: true, force: true });
});
const ctx = { artifactPath: (_s: string, u: string, _h: string, ext: string) => join(dir, `${u}.${ext}`), report: () => {}, signal: new AbortController().signal };
const unit = (unitId: string, over = {}) => ({ unitId, inputHash: "h", seed: 11, input: { imagePath: still, prompt: "a harbour", durationMs: 2000, width: 1080, height: 1920, ...over } });
/** A workflow with {{slots}} that animates a still. */
const STILL = { workflow: "test/fixtures/comfy/still-to-clip.json" };
const run = async (units: unknown[], params: object = STILL) => {
  const out = [];
  for await (const r of provider.run(units as never, provider.params.parse(params), ctx as never)) out.push(r);
  return out;
};

describe("comfy/workflow", () => {
  test("a workflow dropped in as it is: the shot goes into its own slots, then the node's settings (ADR 0045)", async () => {
    const [r] = await run([unit("video-0009")], { workflow: "test/fixtures/comfy/video_1char_api.json", slots: { style: "noir" } });
    const sent = posted.at(-1)!;
    expect(sent["45"]!.inputs["value"]).toBe("a harbour");
    expect(sent["38"]!.inputs["value"]).toBe(11);
    expect(sent["41"]!.inputs["value"]).toBe("noir");
    expect(sent["48"]!.inputs["image"]).toBe("sent.png"); // the name the server gave the uploaded still
    expect(r).toMatchObject({ unitId: "video-0009", ok: true });
  });
  test("a workflow that makes no clip is refused as a setting, in words", () => {
    const bad = provider.params.safeParse({ workflow: "test/fixtures/comfy/flat-ui.json" });
    expect(!bad.success && bad.error.issues[0]).toMatchObject({ path: ["workflow"], message: "this workflow makes a picture, and this step needs one that makes a clip" });
    const wrong = provider.params.safeParse({ workflow: "test/fixtures/comfy/video_1char_api.json", slots: { speed: 2 } });
    expect(!wrong.success && wrong.error.issues[0]?.path).toEqual(["slots"]);
  });
  test("is a heavy video provider, available where its server answers", async () => {
    expect(provider.meta).toMatchObject({ stage: "video", id: "comfy/workflow", backend: "comfy", heavy: true });
    expect(await provider.isAvailable()).toEqual({ ok: true });
  });
  test("fills the workflow from the shot, in the canvas's orientation, and hands back a clip that exists", async () => {
    const [r] = await run([unit("video-0000")]);
    expect(posted.at(-1)!["latent"]!.inputs).toMatchObject({ width: 480, height: 832, length: 49 });
    expect(posted.at(-1)!["sample"]!.inputs["seed"]).toBe(11);
    expect(posted.at(-1)!["positive"]!.inputs["text"]).toBe("a harbour");
    expect(r).toMatchObject({ unitId: "video-0000", ok: true, out: { clipPath: join(dir, "video-0000.mp4") } });
    expect(readFileSync(join(dir, "video-0000.mp4")).length).toBeGreaterThan(1000);
  });
  test("a shot ComfyUI refuses fails alone: the next one is still made", async () => {
    const out = await run([unit("video-0001", { prompt: "fail-me" }), unit("video-0002")]);
    expect(out.map((r) => r.ok)).toEqual([false, true]);
    expect(JSON.stringify(out[0])).toContain("no such model");
  });
  test("a shot H3 paints from its references is passed on, not animated by a workflow", async () => {
    const [r] = await run([unit("video-0003", { refs: ["/tmp/juno.jpg"] })]);
    expect(r).toMatchObject({ ok: false, declined: true });
  });
  test("another workflow file is another identity, so its clips are never taken for these", () => {
    const file = join(dir, "w.json");
    writeFileSync(file, "{}");
    const of = (workflow?: string) => JSON.stringify(provider.identity?.(provider.params.parse(workflow === undefined ? {} : { workflow })));
    expect(of(file)).not.toBe(of());
    const before = of(file);
    writeFileSync(file, `{"a":1}`);
    expect(of(file)).not.toBe(before);
  });
  test("every workflow in the repo is in the API format and asks only for what somebody fills", () => {
    const all = { image: "i", image2: "i", image3: "i", control: "c", clip: "c", prompt: "p", width: 1, height: 1, full_width: 1, full_height: 1, frames: 1, fps: 1, seed: 1, seconds: 1, shape: "s", color_match: "none" };
    const files = readdirSync("workflows/comfy").filter((f) => f.endsWith(".json"));
    expect(files.length).toBeGreaterThan(1);
    for (const f of files) expect(JSON.stringify(fillWorkflow(JSON.parse(readFileSync(join("workflows/comfy", f), "utf8")), all))).not.toContain("{{");
  });
});
