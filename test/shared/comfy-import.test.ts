import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { bindShot, fillSlots, forShot, formatOf, slotsOf, workflowProblem } from "@shared/comfy-import.ts";
import { uiToApi } from "@shared/comfy-ui-to-api.ts";

/**
 * A ComfyUI workflow is a node (ADR 0045, milestone 2): dropped in as it is, its slots found and
 * typed by what goes in and out. Offline, against Mickmumpitz Studio's own files (MIT).
 */
const load = (name: string): unknown => JSON.parse(readFileSync(`test/fixtures/comfy/${name}`, "utf8"));
const post = load("post_api.json");
const video = load("video_1char_api.json");
const upscale = load("h3r-upscale-ui.json");
const names = (slots: ReadonlyArray<{ name: string }>) => slots.map((s) => s.name);

describe("formatOf", () => {
  test("API and UI formats are told apart, and anything else is refused", () => {
    expect([formatOf(post), formatOf(upscale)]).toEqual(["api", "ui"]);
    expect(() => formatOf({ hello: 1 })).toThrow(/not a ComfyUI workflow/u);
  });
});

describe("slotsOf, API format", () => {
  test("H3R-POST: a clip in, a clip out", () => {
    const s = slotsOf(post);
    expect(s.inputs).toEqual([{ name: "load_video", label: "LOAD VIDEO", type: "clip", node: "1", key: "file", default: "your_render.mp4" }]);
    expect(s.outputs).toEqual(["clip"]);
  });
  test("H3R-VIDEO: pictures in, the prompt parts, seed and name as settings, a clip out", () => {
    const s = slotsOf(video);
    expect(names(s.inputs)).toEqual(["ref_image_1", "ref_image_2"]);
    expect(s.inputs.every((i) => i.type === "picture")).toBe(true);
    expect(names(s.settings)).toEqual(expect.arrayContaining(["name", "seed", "style", "world", "this_shot"]));
    expect(s.settings.find((x) => x.name === "seed")).toMatchObject({ type: "number", default: 103 });
    expect(s.settings.find((x) => x.name === "this_shot")?.type).toBe("text");
    // The clip is what the node is for; the frame saved with it is not a second output type to wire.
    expect(s.outputs).toContain("clip");
  });
  test("slots inside a subgraph are not the node's settings", () => {
    expect(slotsOf(video).settings.some((x) => x.node.includes(":"))).toBe(false);
  });
});

describe("slotsOf, UI format", () => {
  test("H3R-UPSCALE as it is downloaded: the clip and reference pictures in, a clip out", () => {
    const s = slotsOf(upscale);
    expect(s.inputs.find((i) => i.type === "clip")).toMatchObject({ name: "your_clip", label: "YOUR CLIP (the approved shot)" });
    // REF IMAGE 3 and 4 are bypassed in the file: not slots.
    expect(names(s.inputs.filter((i) => i.type === "picture"))).toEqual(["ref_image_1", "ref_image_2"]);
    expect(names(s.settings)).toEqual(expect.arrayContaining(["turbo", "name", "seed", "style", "world", "this_shot"]));
    expect(s.settings.find((x) => x.name === "turbo")).toMatchObject({ type: "boolean", default: true });
    expect(s.outputs).toContain("clip");
  });
});

describe("fillSlots", () => {
  test("values go into the nodes by slot name, typed; the file itself is not changed", () => {
    const filled = fillSlots(post, { load_video: "shot-0001.mp4" });
    expect(filled["1"]!.inputs["file"]).toBe("shot-0001.mp4");
    expect((post as Record<string, { inputs: Record<string, unknown> }>)["1"]!.inputs["file"]).toBe("your_render.mp4");
    const v = fillSlots(video, { seed: 9, this_shot: "She waves once.", ref_image_1: "lena.png" });
    expect([v["38"]!.inputs["value"], v["45"]!.inputs["value"], v["48"]!.inputs["image"]]).toEqual([9, "She waves once.", "lena.png"]);
  });
  test("a name the workflow does not have is refused with the names it has", () => {
    expect(() => fillSlots(post, { speed: 2 })).toThrow(/no slot called speed.*load_video/u);
  });
  test("a number for a text slot is refused", () => {
    expect(() => fillSlots(video, { seed: "many" })).toThrow(/seed takes a number/u);
  });
});

describe("bindShot", () => {
  test("a shot's own things find their slots: the clip, the pictures in order, the prompt, the seed", () => {
    expect(bindShot(slotsOf(post), { clip: "a.mp4" })).toEqual({ files: { load_video: "a.mp4" }, values: {} });
    const b = bindShot(slotsOf(video), { pictures: ["one.png", "two.png", "three.png"], prompt: "She waves.", seed: 4 });
    expect(b.files).toEqual({ ref_image_1: "one.png", ref_image_2: "two.png" });
    expect(b.values).toEqual({ this_shot: "She waves.", seed: 4 });
  });
});

describe("uiToApi", () => {
  const info = load("flat-object-info.json") as Parameters<typeof uiToApi>[1];
  test("a flat UI workflow becomes the API graph: notes dropped, reroutes and bypassed nodes followed, widgets named", () => {
    const api = uiToApi(load("flat-ui.json"), info);
    expect(Object.keys(api).sort()).toEqual(["1", "4", "5", "6"]);
    expect(api["1"]).toMatchObject({ class_type: "LoadImage", inputs: { image: "example.png" }, _meta: { title: "YOUR PICTURE" } });
    // Through the reroute (2) and the bypassed invert (3), back to the picture.
    expect(api["5"]!.inputs).toEqual({ image: ["1", 0], upscale_method: "lanczos", scale_by: 2, seed: ["4", 0] });
    expect(api["4"]!.inputs).toEqual({ value: 7 });
    expect(api["6"]!.inputs).toEqual({ images: ["5", 0], filename_prefix: "avs/out" });
    // And what comes out has the same slots the UI file had.
    expect(names(slotsOf(api).inputs)).toEqual(names(slotsOf(load("flat-ui.json")).inputs));
  });
  test("a node the server does not have is named", () => {
    expect(() => uiToApi(load("flat-ui.json"), { LoadImage: info["LoadImage"]! })).toThrow(/does not have.*ImageScaleBy/u);
  });
  test("subgraphs are not flattened yet: H3R-UPSCALE says so, with the way round", () => {
    expect(() => uiToApi(upscale, info)).toThrow(/subgraphs.*Export \(API\)/u);
  });
});

describe("typed by what goes in and out", () => {
  const post = "test/fixtures/comfy/post_api.json";
  test("a workflow that makes a clip from a clip fits a step that wants exactly that", () => {
    expect(workflowProblem(post, { takes: "clip", makes: "clip" })).toBeUndefined();
  });
  test("a step that needs a clip refuses a workflow that only makes pictures, in words", () => {
    expect(workflowProblem("test/fixtures/comfy/flat-ui.json", { makes: "clip" })).toBe("this workflow makes a picture, and this step needs one that makes a clip");
    expect(workflowProblem("test/fixtures/comfy/flat-ui.json", { takes: "clip", makes: "picture" })).toBe("this workflow takes a picture, and this step gives it a clip");
  });
  test("its settings are checked by name and type", () => {
    expect(workflowProblem("test/fixtures/comfy/video_1char_api.json", { makes: "clip" }, { seed: 4, style: "noir" })).toBeUndefined();
    expect(workflowProblem("test/fixtures/comfy/video_1char_api.json", { makes: "clip" }, { seed: "four" })).toMatch(/seed takes a number/u);
    expect(workflowProblem("test/fixtures/comfy/video_1char_api.json", { makes: "clip" }, { speed: 2 })).toMatch(/no slot called speed/u);
  });
  test("a file that is not a workflow says so; one written for the studio, with {{slots}}, is left to its provider", () => {
    expect(workflowProblem("package.json", { makes: "clip" })).toMatch(/not a ComfyUI workflow/u);
    expect(workflowProblem("test/fixtures/comfy/still-to-clip.json", { makes: "picture" })).toBeUndefined();
    expect(workflowProblem("workflows/comfy/nope.json", { makes: "clip" })).toMatch(/is not there/u);
  });
});

describe("forShot", () => {
  const named = { files: { image: "a.png" }, values: { prompt: "p", seed: 1 } };
  test("a studio workflow keeps its {{names}}; one dropped in gets the shot by its own slots, then the node's settings", () => {
    expect(forShot({ a: { class_type: "X", inputs: { t: "{{prompt}}" } } }, { prompt: "p" }, named)).toEqual(named);
    const given = forShot(video, { pictures: ["a.png"], prompt: "She waves.", seed: 1 }, named, { style: "noir", seed: 9 });
    expect(given).toEqual({ files: { ref_image_1: "a.png" }, values: { this_shot: "She waves.", seed: 9, style: "noir" } });
  });
});
