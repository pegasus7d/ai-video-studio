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
/** Which step a graph is, by the node that does its work: the files are other people's, so their node names are not ours to choose. */
const UPSCALERS = ["SeedVR2Conditioning", "RelayVSRConditioning", "MMH3UltimateUpscale"];
const nodeOf = (g: Graph, type: string) => Object.entries(g).find(([, n]) => n.class_type === type);
const kindOf = (g: Graph) => (UPSCALERS.some((t) => nodeOf(g, t) !== undefined) ? "upscale" : "look");
const clipOf = (g: Graph) => nodeOf(g, "LoadVideo")![1].inputs["file"];
const H3R = "workflows/comfy/h3r-upscale.json";
type Graph = Record<string, { class_type: string; inputs: Record<string, unknown> }>;
let posted: Graph[] = [];
let sent: string[] = [];
let upscaled = "large.mp4";
let refuse = "";
const server = Bun.serve({ port: 0, async fetch(req) {
  const path = new URL(req.url).pathname.replace("/api", "");
  if (path === "/upload/image") {
    const { name } = (await req.formData()).get("image") as File;
    sent.push(name);
    return Response.json({ name });
  }
  if (path === "/prompt") {
    const { prompt } = (await req.json()) as { prompt: Graph };
    const kind = kindOf(prompt);
    if (kind === refuse) return Response.json({ error: { message: "out of memory" } }, { status: 400 });
    posted.push(prompt);
    return Response.json({ prompt_id: kind });
  }
  const id = path.split("/history/")[1];
  if (id !== undefined) return Response.json({ [id]: { status: { status_str: "success", messages: [] }, outputs: { a: { images: [{ filename: "first-frame.png", subfolder: "", type: "output" }] }, b: { images: [{ filename: `${id}.mp4`, subfolder: "", type: "output" }] } } } });
  if (path === "/view") return new Response(Bun.file(join(dir, new URL(req.url).searchParams.get("filename") === "upscale.mp4" ? upscaled : "large.mp4")));
  return Response.json({});
} });
const saved = process.env["AVS_COMFY_URL"];
beforeAll(async () => {
  process.env["AVS_COMFY_URL"] = `http://127.0.0.1:${server.port}`;
  await Promise.all([make("take.mp4", "352x608"), make("large.mp4", "704x1216"), make("short.mp4", "704x1216", 5), make("still.png", "64x64", 1)]);
});
afterEach(() => { posted = []; sent = []; upscaled = "large.mp4"; refuse = ""; });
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
  test("SeedVR2, when asked for, doubles the take, its colours left as its author leaves them; matching them to the take is a setting", async () => {
    const seed = { upscale: "workflows/comfy/seedvr2-x2.json" };
    const r = await run(seed);
    expect(posted.map(kindOf)).toEqual(["upscale", "look"]);
    const colours = () => nodeOf(posted[0]!, "SeedVR2PostProcessing")![1].inputs["color_correction_method"];
    expect(nodeOf(posted[0]!, "KSampler")![1].inputs["seed"]).toBe(7);
    expect(colours()).toBe("none");
    expect(JSON.stringify(posted[0])).not.toContain("{{");
    expect(sent.filter((n) => n.includes("still"))).toEqual([]);
    expect(r).toMatchObject({ ok: true, out: { done: ["upscale", "look"] } });
    posted = [];
    await run({ ...seed, colorMatch: "lab" });
    expect(colours()).toBe("lab");
    expect(provider.params.safeParse({ colorMatch: "sepia" }).success).toBe(false);
  });
  test("RelayVSR doubles the take by default, from the clip alone, then it gets the film look", async () => {
    const r = await run();
    expect(posted.map(kindOf)).toEqual(["upscale", "look"]);
    expect(nodeOf(posted[0]!, "RelayVSRConditioning")).toBeDefined();
    expect(sent.filter((n) => n.includes("still"))).toEqual([]);
    expect(clipOf(posted[1]!)).toContain("upscale");
    expect(r).toMatchObject({ ok: true, out: { clipPath: join(dir, "finish-0000.mp4"), width: 704, height: 1216, done: ["upscale", "look"] } });
  });
  test("H3R-UPSCALE, when asked for, gets the shot's own prompt and the clip's size, and only the pictures there are", async () => {
    await run({ upscale: H3R });
    const [g] = posted;
    const h3 = nodeOf(g!, "MiniMaxH3ReferenceToVideo")![1].inputs;
    expect(Object.values(g!).some((n) => n.inputs["value"] === "a harbour")).toBe(true);
    expect(Object.keys(h3).filter((k) => k.startsWith("ref_images"))).toEqual(["ref_images.ref_image_0"]);
    expect(g![(h3["width"] as [string, number])[0]]!.class_type).toBe("GetImageSize");
    const ids = new Set(Object.keys(g!));
    expect(Object.values(g!).flatMap((n) => Object.values(n.inputs)).filter((v): v is [string, number] => Array.isArray(v)).filter(([id]) => !ids.has(id))).toEqual([]);
    expect(JSON.stringify(g)).not.toContain("{{");
    posted = [];
    await run({ upscale: H3R }, ["still.png", "still.png", "still.png"].map((f) => join(dir, f)));
    expect(Object.keys(nodeOf(posted[0]!, "MiniMaxH3ReferenceToVideo")![1].inputs).filter((k) => k.startsWith("ref_images"))).toHaveLength(3);
  });
  test("an upscale that fails or loses frames costs only the upscale: the take still gets the look", async () => {
    refuse = "upscale";
    expect(await run()).toMatchObject({ ok: true, out: { done: ["look"] } });
    expect(clipOf(posted[0]!)).toContain("take");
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
