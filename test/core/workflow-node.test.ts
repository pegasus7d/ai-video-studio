import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadProfile } from "@core/config/load.ts";
import type { Profile } from "@core/config/profile.schema.ts";
import { applyOps, type RecipeOp } from "@core/recipe.ts";
import { checkRecipe } from "@core/recipe-check.ts";
import { inputsOfNode, nodeOf } from "@core/recipe-nodes.ts";
import { findWorkflow, opForWorkflow } from "@shared/workflow-node.ts";
import { passOfFile } from "@shared/workflow-pass.ts";

/** ADR 0049: a dropped-in workflow is a node anywhere its medium flows, and refused in words where it is not. */
const START: RecipeOp[] = [{ op: "tool", node: "video", tools: ["mock/video"] }, { op: "tool", node: "finish", tools: ["mock/finish"] }];
const pass = (after: string, medium = "clip"): RecipeOp => ({ op: "add-node", kind: "workflow", after, tools: ["mock/pass"], settings: { medium } });
const fold = async (ops: RecipeOp[]) => applyOps(await loadProfile("profiles/mock.yaml"), [...START, ...ops]);
const kept = async (ops: RecipeOp[]): Promise<Profile> => { const r = await fold(ops); if (!r.ok) throw new Error(r.message); return r.recipe; };
const refusal = async (ops: RecipeOp[]): Promise<string> => { const r = await fold(ops); if (r.ok) throw new Error("expected a refusal"); return r.message; };
const reads = (r: Profile, id: string): string[] => inputsOfNode(r, nodeOf(r, id)!).map((i) => `${i.from.id} as ${i.as}`);
const FIX = "test/fixtures/comfy";

describe("a workflow node in the graph", () => {
  test("after Video it takes the clips, and everyone who read Video reads it", async () => {
    const r = await kept([pass("video")]);
    expect(reads(r, "workflow-1")).toEqual(["video as video"]);
    expect(reads(r, "finish")).toContain("workflow-1 as video");
    expect(reads(r, "compose")).toContain("workflow-1 as video");
  });
  test("after Finish it stands where Finish stood; a second one chains on the first", async () => {
    const r = await kept([pass("finish"), pass("workflow-1")]);
    expect(reads(r, "workflow-1")).toEqual(["finish as finish"]);
    expect(reads(r, "workflow-2")).toEqual(["workflow-1 as finish"]);
    expect(reads(r, "compose")).toContain("workflow-2 as finish");
  });
  test("a picture pass goes after Pictures", async () => {
    const r = await kept([pass("image", "picture")]);
    expect(reads(r, "video")).toContain("workflow-1 as image");
  });
  test("where the wires do not fit, it is refused in words", async () => {
    expect(await refusal([pass("video", "picture")])).toBe("this workflow needs a picture, and video gives a clip");
    expect(await refusal([pass("script")])).toBe("this workflow needs a clip, and script gives no picture, clip or sound");
    expect(await refusal([pass("video"), pass("workflow-1", "sound")])).toBe("this workflow needs a sound, and workflow-1 gives a clip");
  });
  test("removed, its readers go back to what it worked on", async () => {
    const r = await kept([pass("video"), { op: "remove-node", node: "workflow-1" }]);
    expect(reads(r, "finish")).toContain("video as video");
  });
  test("after a step that is off, it is refused: there would be nothing to work on", async () => {
    const r = applyOps(await loadProfile("profiles/mock.yaml"), [pass("video")]);
    expect(!r.ok && r.message).toBe("workflow-1 needs video, which is off");
  });
  test("one with nothing wired into it cannot run", async () => {
    const r = await kept([pass("video")]);
    r.wires = { ...r.wires, "workflow-1": [] };
    expect(checkRecipe(r)).toBe("workflow-1 has nothing to work on: it takes a clip");
  });
});

describe("what a dropped file becomes", () => {
  test("clip to clip, and picture to picture: a workflow node, named for its file", () => {
    expect(passOfFile(`${FIX}/post_api.json`)).toBe("clip");
    expect(opForWorkflow(`${FIX}/post_api.json`, "video")).toEqual({ op: "add-node", kind: "workflow", after: "video", tools: ["comfy/pass"], settings: { workflow: `${FIX}/post_api.json` }, name: "post api" });
    expect(passOfFile(`${FIX}/flat-ui.json`)).toBe("picture");
    expect(passOfFile(`${FIX}/h3r-upscale-ui.json`)).toBe("clip");
  });
  test("pictures to clip: another Video node, and so is the studio's own still-to-clip file", () => {
    expect(opForWorkflow(`${FIX}/still-to-clip.json`, "image")).toMatchObject({ kind: "video", tools: ["comfy/workflow"] });
    expect(opForWorkflow(`${FIX}/video_1char_api.json`, "image")).toMatchObject({ op: "add-node", kind: "video", after: "image", tools: ["comfy/workflow"] });
  });
  test("one that takes nothing from the film, and a file that is not there, are refused in words", () => {
    const dir = mkdtempSync(join(tmpdir(), "flow-"));
    writeFileSync(join(dir, "alone.json"), JSON.stringify({ 1: { class_type: "SaveVideo", inputs: {} } }));
    writeFileSync(join(dir, "talk.json"), JSON.stringify({ 1: { class_type: "LoadVideo", inputs: { file: "a.mp4" } }, 2: { class_type: "SaveAudio", inputs: {} } }));
    expect(opForWorkflow(join(dir, "alone.json"), "video")).toBe("this workflow takes nothing from the film and makes a clip, so it cannot be a step");
    expect(opForWorkflow(join(dir, "talk.json"), "video")).toBe("this workflow turns a clip into a sound, and no step reads that yet");
    rmSync(dir, { recursive: true, force: true });
    expect(opForWorkflow(`${FIX}/nope.json`, "video")).toBe(`${FIX}/nope.json is not there`);
  });
  test("the real file folds into a recipe, and the wrong place is refused by the same words", async () => {
    const r = await kept([opForWorkflow(`${FIX}/post_api.json`, "video") as RecipeOp]);
    expect(r.nodes?.["workflow-1"]).toMatchObject({ kind: "workflow", tools: ["comfy/pass"], name: "post api" });
    expect(await refusal([opForWorkflow(`${FIX}/post_api.json`, "image") as RecipeOp])).toBe("this workflow needs a clip, and image gives a picture");
    expect(await refusal([opForWorkflow(`${FIX}/flat-ui.json`, "video") as RecipeOp])).toBe("this workflow needs a picture, and video gives a clip");
  });
});

describe("the studio's own workflow files, which hold {{clip}} where the shot goes", () => {
  test("one that works on a clip is another Finish node, running that file alone", () => {
    expect(opForWorkflow("workflows/comfy/relayvsr-x2.json", "video")).toEqual({
      op: "add-node", kind: "finish", after: "video", tools: ["comfy/finish"], settings: { upscale: "workflows/comfy/relayvsr-x2.json", look: false }, name: "relayvsr x2",
    });
  });
  test("found by the words in its name; the ones dropped in first", () => {
    expect(findWorkflow("upscale")).toBe("workflows/comfy/h3r-upscale.json");
    expect(findWorkflow("relayvsr")).toBe("workflows/comfy/relayvsr-x2.json");
    expect(findWorkflow("post api", ["test/fixtures/comfy", "workflows/comfy"])).toBe("test/fixtures/comfy/post_api.json");
    expect(findWorkflow("banana")).toBeUndefined();
  });
});
