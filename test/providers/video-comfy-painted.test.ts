import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import provider from "@providers/video/comfy-workflow.ts";
import { runCommand } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { probeFile } from "@shared/video-probe.ts";

/** A painted shot (ADR 0043) made by Comfy-Org's own H3 template (ADR 0047), against a fake ComfyUI that hands back a clip with sound. */
const H3 = "workflows/comfy/h3-shot.json";
const dir = mkdtempSync(join(tmpdir(), "avs-comfy-painted-"));
const { path: ffmpeg } = await resolveFfmpeg();
const clip = join(dir, "clip.mp4");
type Graph = Record<string, { class_type: string; inputs: Record<string, unknown> }>;
let posted: Graph[] = [];
const server = Bun.serve({ port: 0, async fetch(req) {
  const path = new URL(req.url).pathname.replace("/api", "");
  if (path === "/upload/image") return Response.json({ name: ((await req.formData()).get("image") as File).name });
  if (path === "/prompt") { posted.push(((await req.json()) as { prompt: Graph }).prompt); return Response.json({ prompt_id: "p" }); }
  if (path === "/history/p") return Response.json({ p: { status: { status_str: "success", messages: [] }, outputs: { save: { images: [{ filename: "c.mp4", subfolder: "", type: "output" }] } } } });
  if (path === "/view") return new Response(Bun.file(clip));
  return Response.json({});
} });
const saved = process.env["AVS_COMFY_URL"];
const pictures = ["a.png", "b.png", "c.png"].map((f) => join(dir, f));
beforeAll(async () => {
  process.env["AVS_COMFY_URL"] = `http://127.0.0.1:${server.port}`;
  await runCommand(ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=36x64:rate=24", "-f", "lavfi", "-i", "sine", "-frames:v", "124", "-shortest", clip]);
  for (const p of pictures) await runCommand(ffmpeg, ["-v", "error", "-y", "-i", clip, "-frames:v", "1", p]);
});
beforeEach(() => { posted = []; });
afterAll(async () => {
  if (saved === undefined) delete process.env["AVS_COMFY_URL"]; else process.env["AVS_COMFY_URL"] = saved;
  await server.stop(true);
  rmSync(dir, { recursive: true, force: true });
});
const ctx = { artifactPath: (_s: string, u: string, _h: string, ext: string) => join(dir, `${u}.${ext}`), report: () => {}, signal: new AbortController().signal };
const run = async (over = {}, params = {}) => {
  const units = [{ unitId: "video-0000", inputHash: "h", seed: 11, input: { imagePath: pictures[0], prompt: "<Picture 1> lands", about: "he lands", durationMs: 5000, width: 1080, height: 1920, refs: pictures.slice(0, 2), ...over } }];
  for await (const r of provider.run(units as never, provider.params.parse({ workflow: H3, ...params }), ctx as never)) return r;
  throw new Error("nothing came back");
};
const h3 = (): Record<string, unknown> => Object.values(posted[0]!).find((n) => n.class_type === "MiniMaxH3ReferenceToVideo")!.inputs;

describe("a painted shot in ComfyUI", () => {
  test("gets its own prompt, pictures, length, shape and seed; its clip is kept as painted, with its sound", async () => {
    const r = await run();
    const [g] = posted;
    expect(g!["138"]!.inputs["value"]).toBe("<Picture 1> lands");
    expect([g!["137"], g!["139"]].map((n) => String(n!.inputs["image"]).includes(".png"))).toEqual([true, true]);
    // 5 s is 124 frames, the next length H3 paints: the author's node counts the same from these seconds.
    expect(Math.round(Number(g!["132"]!.inputs["value"]) * 24)).toBe(124);
    expect(g!["115"]!.inputs["aspect_ratio"]).toBe("9:16 (Portrait Widescreen)");
    expect(g!["129"]!.inputs["noise_seed"]).toBe(11);
    expect(JSON.stringify(g)).not.toContain("{{");
    expect(r).toMatchObject({ ok: true, out: { frames: 124, clipPath: join(dir, "video-0000.mp4") } });
    expect((await probeFile(join(dir, "video-0000.mp4"))).hasAudio).toBe(true);
  });
  test("its upscale is off, as its author ships it, and is turned on by the node's own setting", async () => {
    await run();
    expect(posted[0]!["162"]!.inputs["value"]).toBe(false);
    posted = [];
    await run({}, { slots: { boolean_162: true, float: 2 } });
    expect([posted[0]!["162"]!.inputs["value"], posted[0]!["153"]!.inputs["value"]]).toEqual([true, 2]);
    const wrong = provider.params.safeParse({ workflow: H3, slots: { upscale: true } });
    expect(!wrong.success && wrong.error.issues[0]?.path).toEqual(["slots"]);
    // The shot's own things are not settings.
    expect(provider.params.safeParse({ workflow: H3, slots: { input_text: "x" } }).success).toBe(false);
  });
  test("one picture: the second is left out, with its link", async () => {
    await run({ refs: pictures.slice(0, 1) });
    expect(posted[0]!["139"]).toBeUndefined();
    expect(Object.keys(h3()).filter((k) => k.startsWith("ref_images"))).toEqual(["ref_images.ref_image_0"]);
  });
  test("what it cannot do is passed to the next tool: a third picture, a recorded line, a still to animate", async () => {
    for (const over of [{ refs: pictures }, { voicePath: clip }, { refs: undefined }]) expect(await run(over)).toMatchObject({ ok: false, declined: true });
    expect(posted).toEqual([]);
  });
});
