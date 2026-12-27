import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runWorkflow } from "@shared/comfy.ts";

/** A workflow dropped in as it is (ADR 0045, milestone 2), run against a fake server that speaks ComfyUI's HTTP API. No GPU, no Colab. */
const dir = mkdtempSync(join(tmpdir(), "avs-comfy-asis-"));
const image = join(dir, "still.png");
writeFileSync(image, "PIXELS");
let posted: Record<string, { inputs: Record<string, unknown> }> = {};
const uploads: string[] = [];
const server = Bun.serve({ port: 0, async fetch(req) {
  const { pathname } = new URL(req.url);
  if (pathname === "/api/object_info") return new Response(readFileSync("test/fixtures/comfy/flat-object-info.json"));
  if (pathname === "/api/upload/image") {
    const f = (await req.formData()).get("image") as File;
    uploads.push(f.name);
    return Response.json({ name: f.name });
  }
  if (pathname === "/api/prompt") { posted = ((await req.json()) as { prompt: typeof posted }).prompt; return Response.json({ prompt_id: "p1" }); }
  if (pathname === "/api/history/p1") return Response.json({ p1: { status: { status_str: "success", messages: [] }, outputs: { save: { images: [{ filename: "out.mp4", subfolder: "", type: "output" }] } } } });
  if (pathname === "/api/view") return new Response("made");
  return new Response("no", { status: 404 });
} });
afterAll(async () => { await server.stop(true); rmSync(dir, { recursive: true, force: true }); });
const as = (file: string, files: Record<string, string>, values = {}) => runWorkflow({
  base: `http://127.0.0.1:${server.port}`, graph: JSON.parse(readFileSync(`test/fixtures/comfy/${file}`, "utf8")) as unknown,
  files, values, outDir: join(dir, "out"), signal: new AbortController().signal, pollMs: 5,
});

describe("runWorkflow, as it is", () => {
  test("an API-format workflow with no {{slots}}: files and values go in by its own slot names", async () => {
    const paths = await as("post_api.json", { load_video: image });
    expect(readFileSync(paths[0]!, "utf8")).toBe("made");
    expect(posted["1"]!.inputs["file"]).toBe(uploads.at(-1)!);
    expect(posted["9"]!.inputs["format"]).toBe("mp4");
  });
  test("a saved (UI-format) workflow is turned into the API format with the server's own node list, then filled", async () => {
    await as("flat-ui.json", { your_picture: image }, { seed: 3 });
    expect(posted["1"]!.inputs["image"]).toBe(uploads.at(-1)!);
    expect(posted["4"]!.inputs["value"]).toBe(3);
    expect(posted["5"]!.inputs["image"]).toEqual(["1", 0]);
  });
  test("a value for a slot the workflow does not have is refused before anything is posted", async () => {
    posted = {};
    expect(as("post_api.json", { load_video: image }, { speed: 2 })).rejects.toThrow(/no slot called speed/u);
    expect(posted).toEqual({});
  });
});
