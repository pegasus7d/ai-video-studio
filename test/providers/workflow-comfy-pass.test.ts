import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import provider from "@providers/workflow/comfy-pass.ts";

/** comfy/pass (ADR 0049) against a fake ComfyUI: a dropped-in clip workflow, run as it came, on the clip it is given. */
const dir = mkdtempSync(join(tmpdir(), "avs-pass-"));
type Graph = Record<string, { class_type: string; inputs: Record<string, unknown> }>;
let posted: Graph[] = [];
let saves = "out.mp4";
const server = Bun.serve({ port: 0, async fetch(req) {
  const path = new URL(req.url).pathname.replace("/api", "");
  if (path === "/upload/image") return Response.json({ name: `sent-${((await req.formData()).get("image") as File).name.split("-").at(-1)}` });
  if (path === "/prompt") { posted.push(((await req.json()) as { prompt: Graph }).prompt); return Response.json({ prompt_id: "p1" }); }
  if (path.startsWith("/history/")) return Response.json({ p1: { status: { status_str: "success", messages: [] }, outputs: { a: { images: [{ filename: saves, subfolder: "", type: "output" }] } } } });
  if (path === "/view") return new Response("REPAINTED");
  return Response.json({});
} });
const saved = process.env["AVS_COMFY_URL"];
beforeAll(() => { process.env["AVS_COMFY_URL"] = `http://127.0.0.1:${server.port}`; writeFileSync(join(dir, "take.mp4"), "TAKE"); });
afterAll(async () => {
  if (saved === undefined) delete process.env["AVS_COMFY_URL"]; else process.env["AVS_COMFY_URL"] = saved;
  await server.stop(true);
  rmSync(dir, { recursive: true, force: true });
});
const ctx = { artifactPath: (_s: string, u: string, _h: string, ext: string) => join(dir, `${u}.${ext}`), report: () => {}, signal: new AbortController().signal };
const POST = { workflow: "test/fixtures/comfy/post_api.json" };
const run = async () => {
  const out = [];
  const unit = { unitId: "workflow-1-000", inputHash: "h", seed: 3, input: { file: join(dir, "take.mp4"), medium: "clip" as const } };
  for await (const r of provider.run([unit], provider.params.parse(POST), ctx as never)) out.push(r);
  return out[0]!;
};

describe("comfy/pass", () => {
  test("declares the stage its directory implies, and passes what its file passes", () => {
    expect([provider.meta.stage, provider.meta.id]).toEqual(["workflow", "comfy/pass"]);
    expect(provider.passes?.(provider.params.parse(POST))).toBe("clip");
    expect(provider.passes?.(provider.params.parse({ workflow: "test/fixtures/comfy/flat-ui.json" }))).toBe("picture");
  });
  test("the clip goes into the workflow's own clip slot, and what it saved comes back under clipPath", async () => {
    posted = [];
    const r = await run();
    if (!r.ok) throw new Error(r.error);
    const load = Object.values(posted[0]!).find((n) => n.class_type === "LoadVideo")!;
    expect(String(load.inputs["file"])).toBe("sent-take.mp4");
    expect(r.out).toEqual({ clipPath: join(dir, "workflow-1-000.mp4") });
    expect(readFileSync(r.out.clipPath!, "utf8")).toBe("REPAINTED");
  });
  test("with no file set it parses, passes nothing, and a unit given to it fails in words", async () => {
    const none = provider.params.parse({});
    expect(provider.passes?.(none)).toBeUndefined();
    expect(provider.identity?.(none)).toEqual({ workflow: "none" });
    const out = [];
    for await (const r of provider.run([{ unitId: "workflow-1-000", inputHash: "h", seed: 3, input: { file: join(dir, "take.mp4"), medium: "clip" } }], none, ctx as never)) out.push(r);
    expect(out).toEqual([{ unitId: "workflow-1-000", ok: false, error: "no workflow file is set on this step: drop one on it in the workflow panel" }]);
  });
  test("a workflow that saved no clip fails that unit in words", async () => {
    saves = "frame.png";
    const r = await run();
    saves = "out.mp4";
    expect(!r.ok && r.error).toContain("the workflow saved no clip");
  });
  test("a workflow that is not a pass, a missing file and a slot it does not have are refused as settings", () => {
    const not = provider.params.safeParse({ workflow: "test/fixtures/comfy/video_1char_api.json" });
    expect(!not.success && not.error.issues[0]?.message).toMatch(/does not give back the kind of thing it takes/u);
    const gone = provider.params.safeParse({ workflow: "test/fixtures/comfy/nope.json" });
    expect(!gone.success && gone.error.issues[0]?.message).toBe("test/fixtures/comfy/nope.json is not there");
    const slot = provider.params.safeParse({ ...POST, slots: { speed: 2 } });
    expect(!slot.success && slot.error.issues[0]?.path).toEqual(["slots"]);
  });
});
