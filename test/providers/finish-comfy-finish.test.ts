import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCommand } from "@core/sidecar.ts";
import provider from "@providers/finish/comfy-finish.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/** comfy/finish (ADR 0042) against a fake ComfyUI that answers an upscale with a larger clip and the look with the clip it was sent. */
const dir = mkdtempSync(join(tmpdir(), "avs-finish-"));
const { path: ffmpeg } = await resolveFfmpeg();
const make = (name: string, size: string, frames = 22) =>
  runCommand(ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", `testsrc=size=${size}:rate=24`, "-frames:v", String(frames), join(dir, name)]);
type Graph = Record<string, { class_type: string; inputs: Record<string, unknown> }>;
let posted: Graph[] = [];
let upscaled = "large.mp4";
let refuse = "";
const server = Bun.serve({ port: 0, async fetch(req) {
  const path = new URL(req.url).pathname.replace("/api", "");
  if (path === "/upload/image") return Response.json({ name: ((await req.formData()).get("image") as File).name });
  if (path === "/prompt") {
    const { prompt } = (await req.json()) as { prompt: Graph };
    const kind = "redraw" in prompt ? "upscale" : "look";
    if (kind === refuse) return Response.json({ error: { message: "out of memory" } }, { status: 400 });
    posted.push(prompt);
    return Response.json({ prompt_id: kind });
  }
  const id = path.split("/history/")[1];
  if (id !== undefined) return Response.json({ [id]: { status: { status_str: "success", messages: [] }, outputs: { save: { images: [{ filename: `${id}.mp4`, subfolder: "", type: "output" }] } } } });
  if (path === "/view") return new Response(Bun.file(join(dir, new URL(req.url).searchParams.get("filename") === "upscale.mp4" ? upscaled : "large.mp4")));
  return Response.json({});
} });
const saved = process.env["AVS_COMFY_URL"];
beforeAll(async () => {
  process.env["AVS_COMFY_URL"] = `http://127.0.0.1:${server.port}`;
  await Promise.all([make("take.mp4", "352x608"), make("large.mp4", "704x1216"), make("short.mp4", "704x1216", 5), make("still.png", "64x64", 1)]);
});
afterEach(() => { posted = []; upscaled = "large.mp4"; refuse = ""; });
afterAll(async () => {
  if (saved === undefined) delete process.env["AVS_COMFY_URL"]; else process.env["AVS_COMFY_URL"] = saved;
  await server.stop(true);
  rmSync(dir, { recursive: true, force: true });
});
const notes: string[] = [];
const ctx = { artifactPath: (_s: string, u: string, _h: string, ext: string) => join(dir, `${u}.${ext}`), report: (_s: string, m: string) => notes.push(m), signal: new AbortController().signal };
const run = async (params = {}, references = [join(dir, "still.png")]) => {
  const units = [{ unitId: "finish-0000", inputHash: "h", seed: 7, input: { clipPath: join(dir, "take.mp4"), prompt: "a harbour", references } }];
  for await (const r of provider.run(units as never, provider.params.parse(params), ctx as never)) return r;
  throw new Error("nothing came back");
};

describe("comfy/finish", () => {
  test("the look can be a workflow dropped in as it is: H3R-POST takes the clip in its own slot (ADR 0045)", async () => {
    const r = await run({ upscale: false, look: "test/fixtures/comfy/post_api.json", slots: {} });
    expect(posted).toHaveLength(1);
    expect(posted[0]!["1"]!).toMatchObject({ class_type: "LoadVideo" });
    expect(String(posted[0]!["1"]!.inputs["file"])).toContain("take");
    expect(posted[0]!["7"]!.inputs["amount"]).toBe(0.015);
    expect(r).toMatchObject({ ok: true, out: { done: ["look"] } });
  });
  test("a look that does not take a clip and give one back is refused as a setting", () => {
    const bad = provider.params.safeParse({ look: "test/fixtures/comfy/flat-ui.json" });
    expect(!bad.success && bad.error.issues[0]).toMatchObject({ path: ["look"] });
  });
  test("draws the take again near the size asked for, in its own shape, then gives that the film look", async () => {
    const r = await run();
    expect(posted.map((g) => ("redraw" in g ? "upscale" : "look"))).toEqual(["upscale", "look"]);
    expect(posted[0]!["reference"]!.inputs).toMatchObject({ width: 672, height: 1184, length: 22, prompt: "a harbour" });
    expect(posted[1]!["take"]!.inputs["file"]).toContain("upscale");
    expect(r).toMatchObject({ ok: true, out: { clipPath: join(dir, "finish-0000.mp4"), width: 704, height: 1216, done: ["upscale", "look"] } });
  });
  test("asks only for the pictures there are, and leaves no link to one there is not", async () => {
    await run();
    expect(posted[0]!["reference"]!.inputs["ref_images.ref_image_0"]).toEqual(["picture1", 0]);
    expect(JSON.stringify(posted[0])).not.toMatch(/picture[23]|image[23]/u);
  });
  test("an upscale that fails or loses frames costs only the upscale: the take still gets the look", async () => {
    refuse = "upscale";
    expect(await run()).toMatchObject({ ok: true, out: { done: ["look"] } });
    expect(posted[0]!["take"]!.inputs["file"]).toContain("take");
    refuse = "";
    upscaled = "short.mp4";
    expect(await run()).toMatchObject({ ok: true, out: { done: ["look"] } });
    expect(notes.join()).toContain("5 frames, not 22");
  });
  test("with nothing done the unit fails, so the film keeps its clip", async () => {
    refuse = "look";
    expect(await run({ upscale: false })).toMatchObject({ ok: false });
  });
  test("another look is another identity", () => {
    const of = (p: object) => JSON.stringify(provider.identity?.(provider.params.parse(p)));
    expect(of({ look: "workflows/comfy/h3-depth.json" })).not.toBe(of({}));
  });
});

test("the re-draw names every setting its pieces node requires: the API fills in no defaults", async () => {
  const graph = await Bun.file("workflows/comfy/h3-upscale.json").json() as Record<string, { inputs: Record<string, unknown> }>;
  // MMH3TemporalSplitParams at the commit install.sh pins.
  expect(Object.keys(graph["pieces"]!.inputs).sort()).toEqual(["anchor_strength", "auto_split", "chunk_length", "cut_min_shot_frames",
    "cut_threshold", "temporal_overlap", "temporal_tile_mode", "tiled_boundary_shift", "tiled_overlap_mode"]);
});
