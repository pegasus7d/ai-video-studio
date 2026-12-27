import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workflows } from "@api/workflows.ts";

/** Dropping a ComfyUI workflow in (ADR 0045, milestone 2): kept as it is, its slots found, typed by what goes in and out. */
const dir = mkdtempSync(join(tmpdir(), "workflows-route-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const app = workflows({ dir });
const fixture = (name: string) => readFileSync(`test/fixtures/comfy/${name}`, "utf8");
const drop = (name: string, body: string) => app.request("/workflows", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, workflow: JSON.parse(body) as unknown }) });
type Dropped = { path: string; format: string; inputs: Array<{ name: string; type: string }>; settings: Array<{ name: string }>; outputs: string[] };

describe("POST /workflows", () => {
  test("an API-format workflow is saved unchanged and answered with its slots", async () => {
    const res = await drop("H3R Post", fixture("post_api.json"));
    expect(res.status).toBe(201);
    const d = await res.json() as Dropped;
    expect(d).toMatchObject({ path: join(dir, "h3r-post.json"), format: "api", outputs: ["clip"] });
    expect(d.inputs).toEqual([expect.objectContaining({ name: "load_video", type: "clip" })]);
    expect(JSON.parse(readFileSync(d.path, "utf8"))).toEqual(JSON.parse(fixture("post_api.json")));
  });
  test("the saved (UI) format is taken too: H3R-UPSCALE as downloaded", async () => {
    const d = await (await drop("h3r-upscale", fixture("h3r-upscale-ui.json"))).json() as Dropped;
    expect(d.format).toBe("ui");
    expect(d.inputs.map((i) => i.name)).toContain("your_clip");
    expect(d.settings.map((s) => s.name)).toContain("this_shot");
  });
  test("something that is not a workflow is refused and nothing is written", async () => {
    const res = await drop("nope", JSON.stringify({ hello: 1 }));
    expect(res.status).toBe(400);
    expect((await res.json() as { error: string }).error).toMatch(/not a ComfyUI workflow/u);
    expect(existsSync(join(dir, "nope.json"))).toBe(false);
  });
  test("a name cannot leave the folder", async () => {
    const d = await (await drop("../../evil", fixture("post_api.json"))).json() as Dropped;
    expect(d.path).toBe(join(dir, "evil.json"));
  });
});

describe("GET /workflows/slots", () => {
  test("the slots of a workflow the recipe names", async () => {
    const d = await (await app.request("/workflows/slots?path=test/fixtures/comfy/video_1char_api.json")).json() as Dropped;
    expect(d.settings.map((s) => s.name)).toEqual(expect.arrayContaining(["seed", "style", "world", "this_shot"]));
  });
  test("one written for the studio, with {{slots}}, has none to show; a path outside the repo is refused", async () => {
    expect(await (await app.request("/workflows/slots?path=test/fixtures/comfy/still-to-clip.json")).json()).toMatchObject({ inputs: [], settings: [] });
    expect((await app.request("/workflows/slots?path=/etc/passwd")).status).toBe(400);
    expect((await app.request("/workflows/slots?path=../x.json")).status).toBe(400);
  });
});
