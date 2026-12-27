import { describe, expect, test } from "bun:test";
import { failedStep, statusLine, stepsOf } from "@/lib/steps";
import { plainOps, plainReason, plainSummary } from "@/lib/plain-words";
import type { RecipeGraph, RecipeNode } from "@/lib/recipe-types";
import type { RunView, StageView } from "@/lib/types";

/** Owner, 2026-12-27: "make it simple". The steps a person sees: only what this recipe uses, in their words, helpers folded in. */
const node = (id: string, on = true, over: Partial<RecipeNode> = {}): RecipeNode =>
  ({ id, on, pure: id === "compose", tools: on && id !== "compose" ? [`mock/${id}`] : [], offered: [], settings: [], takes: [], ...over });
const graph = (on: string[]): RecipeGraph => ({
  id: "g", wires: [],
  nodes: ["script", "beats", "ingest", "camera", "tts", "stt", "image", "music", "transcribe", "lipsync", "landmarks", "matte", "motion", "video", "finish", "compose", "judge", "render", "shots", "upscale"]
    .map((id) => node(id, on.includes(id) || id === "compose")),
});
const painted = graph(["script", "beats", "tts", "stt", "image", "video", "music", "render"]);
const stage = (name: string, over: Partial<StageView> = {}): StageView =>
  ({ stage: name, status: "done", providerId: "", units: 1, reused: 0, completed: 1, notes: [], errors: [], startedAt: 0, endedAt: 12_000, ...over });
const run = (stages: StageView[], status: RunView["status"] = "running"): RunView => ({ runId: "r", startedAt: 0, status, stages, outputs: [] });

describe("stepsOf", () => {
  test("only the steps this recipe uses, in a person's words, in order", () => {
    expect(stepsOf(painted, undefined).map((s) => s.name)).toEqual(["Story", "Shots", "Voices", "Pictures", "Video", "Music", "Edit", "Final film"]);
  });
  test("helpers are never steps: captions belong to Voices, footage reading to Edit", () => {
    const names = stepsOf(graph(["ingest", "shots", "transcribe", "landmarks", "matte", "camera", "render"]), undefined).map((s) => s.name);
    expect(names).toEqual(["Edit", "Final film"]);
  });
  test("show all brings back the steps that are off, marked off", () => {
    const all = stepsOf(painted, undefined, true);
    expect(all.find((s) => s.name === "Finish")).toMatchObject({ status: "off", line: "off" });
  });
  test("waiting before a run, and before its turn", () => {
    expect(stepsOf(painted, undefined)[0]).toMatchObject({ status: "waiting", line: "waiting" });
    expect(stepsOf(painted, run([stage("script")])).find((s) => s.name === "Video")).toMatchObject({ status: "waiting" });
  });
  test("done says how long it took, its helper's time with it", () => {
    const steps = stepsOf(painted, run([stage("script"), stage("tts", { endedAt: 9000 }), stage("stt", { startedAt: 9000, endedAt: 12_000 })]));
    expect(steps[0]).toMatchObject({ status: "done", line: "done · 12 s" });
    expect(steps.find((s) => s.name === "Voices")).toMatchObject({ status: "done", line: "done · 12 s" });
  });
  test("a step whose helper is still going is still going", () => {
    const steps = stepsOf(painted, run([stage("tts"), stage("stt", { status: "running", units: 4, completed: 1 })]));
    expect(steps.find((s) => s.name === "Voices")?.status).toBe("running");
  });
  test("running says what it is doing, in its own verb", () => {
    const steps = stepsOf(painted, run([stage("video", { status: "running", units: 4, completed: 1 })]));
    expect(steps.find((s) => s.name === "Video")).toMatchObject({ status: "running", line: "painting shot 2 of 4" });
    expect(stepsOf(painted, run([stage("script", { status: "running" })]))[0]!.line).toBe("writing the story");
  });
  test("failed is failed, and carries the chat's reason when there is one", () => {
    const failed = run([stage("script", { status: "failed", errors: ["x"] })], "failed");
    expect(stepsOf(painted, failed)[0]).toMatchObject({ status: "failed", line: "failed" });
    expect(stepsOf(painted, failed, false, { node: "script", says: "The story could not be written." })[0]!.line).toBe("The story could not be written.");
  });
});

describe("plainSummary", () => {
  test("the tool and its settings in plain words", () => {
    const video = node("video", true, {
      tools: ["sdcpp/minimax-h3"],
      settings: [{ provider: "sdcpp/minimax-h3", values: { model: "turbo", quality: "preview", takes: 1 }, schema: {} }],
    });
    expect(plainSummary("Video", video)).toBe("Video: MiniMax H3 · 1 take · preview size");
    video.settings[0]!.values = { quality: "final", takes: 2 };
    expect(plainSummary("Video", video)).toBe("Video: MiniMax H3 · 2 takes · full size");
  });
  test("a tool by its plain name; the studio's own step says so", () => {
    expect(plainSummary("Voices", node("tts", true, { tools: ["mlx/kokoro"] }))).toBe("Voices: Kokoro");
    expect(plainSummary("Edit", node("compose"))).toBe("Edit: done by the studio itself");
  });
});

/** Owner, 2026-12-27: under the film, one plain line. The words are the Workflow panel's own. */
describe("statusLine", () => {
  const off = (name: string): StageView => {
    const { startedAt: _, ...rest } = stage(name, { status: "skipped", skipReason: "routed to none or unrouted", units: 0, completed: 0 });
    return rest;
  };
  const MIN = 60_000;
  test("running: the current card's words, and the time left once a shot has been timed", () => {
    const video = (over: Partial<StageView>) => run([stage("script"), stage("video", { status: "running", units: 4, startedAt: 0, ...over })]);
    expect(statusLine(video({ completed: 0 }), 3 * MIN)).toBe("Painting shot 1 of 4");
    // One shot took 4 min, so four take 16; 4 have gone.
    expect(statusLine(video({ completed: 1, lastUnitAt: 4 * MIN }), 4 * MIN)).toBe("Painting shot 2 of 4 · about 12 min left");
    // It counts down inside a shot, and says nothing once the guess has run out.
    expect(statusLine(video({ completed: 1, lastUnitAt: 4 * MIN }), 6 * MIN)).toBe("Painting shot 2 of 4 · about 10 min left");
    expect(statusLine(video({ completed: 3, lastUnitAt: 12 * MIN }), 20 * MIN)).toBe("Painting shot 4 of 4");
  });
  test("a helper at work is its step; between two steps the film is still being made", () => {
    expect(statusLine(run([stage("transcribe", { status: "running" }), stage("compose", { status: "pending" })]), 0)).toBe("Editing the film");
    expect(statusLine(run([stage("script"), stage("beats", { status: "pending" })]), 0)).toBe("Making the film");
  });
  test("done: how long the steps took, whenever the server first saw the run, and the units", () => {
    // After a server restart `startedAt` is later than `endedAt`; the steps' own times are right.
    const done = (units?: number): RunView => ({ ...run([off("script"), stage("compose", { startedAt: 1000, endedAt: 2000 }), stage("render", { startedAt: 2000, endedAt: 76_000 })], "done"),
      startedAt: 900_000, endedAt: 76_000, ...(units === undefined ? {} : { units }) });
    expect(statusLine(done(0))).toBe("Done in 1 min 15 s · no Colab units");
    expect(statusLine(done(0.7))).toBe("Done in 1 min 15 s · about 0.7 units");
    expect(statusLine(done(0.01))).toBe("Done in 1 min 15 s · under 0.1 units");
    expect(statusLine(done())).toBe("Done in 1 min 15 s");
  });
  test("a serious fault the film check found is not shipped silently", () => {
    const r = { ...run([stage("compose", { notes: ["P0 blank_span · t=2s", "P1 dead_stretch"] })], "done"), endedAt: 12_000, units: 0 };
    expect(statusLine(r)).toBe("Done in 12 s · no Colab units · 1 serious problem: say “check the film”");
  });
  test("failed: the card it stopped at, a helper's card when it was a helper", () => {
    expect(failedStep(run([off("script"), stage("transcribe", { status: "failed" }), stage("compose", { status: "pending" })], "failed"))).toBe("compose");
    expect(failedStep(run([stage("script")], "failed"))).toBeUndefined();
  });
});

describe("plainReason", () => {
  test("a step by its card's name and a tool by its plain one; a path stays a path", () => {
    expect(plainReason("The transcribe node's tool, mlx/whisper-asr, is not set up on this machine.")).toBe("The Edit step's tool, whisper-asr, is not set up on this machine.");
    expect(plainReason("Let ollama/qwen write the script")).toBe("Let Qwen write the script");
    expect(plainReason("The render node failed: no file at /a/b/c.mp4")).toBe("The Final film step failed: no file at /a/b/c.mp4");
  });
});

/** Owner, 2026-12-27: a change said as the cards say it, not "sdcpp/minimax-h3: takes = 1". */
describe("plainOps", () => {
  const takes = { op: "set", provider: "sdcpp/minimax-h3", key: "takes", value: 1 } as const;
  test("a setting: its card, the new value, the old one, and what the next film costs", () => {
    expect(plainOps([takes], [{ node: "video", was: 2 }], 4.7)).toEqual(["Video: 1 take (was 2) · next film about 4.7 units a minute"]);
    expect(plainOps([{ ...takes, key: "quality", value: "preview" }], [{ node: "video", was: "final" }], 0)).toEqual(["Video: preview size (was full size) · next film no Colab units"]);
    expect(plainOps([{ op: "set", provider: "browser/hyperframes", key: "crf", value: 18 }], [{ node: "render", was: 20 }], undefined)).toEqual(["Final film: crf 18 (was 20)"]);
  });
  test("off, on, a tool and a wire; the cost once, on the last line", () => {
    expect(plainOps([{ op: "off", node: "music" }, { op: "on", node: "music" }, { op: "tool", node: "tts", tools: ["mlx/kokoro", "none"] }], undefined, 0))
      .toEqual(["Music off", "Music on", "Voices: Kokoro · next film no Colab units"]);
    expect(plainOps([{ op: "wire", from: "music", to: "compose" }, { op: "unwire", from: "music", to: "compose" }], undefined, undefined))
      .toEqual(["Music goes into Edit", "Music no longer goes into Edit"]);
  });
  test("a helper keeps its own name: turning captions off does not turn the voices off", () => {
    expect(plainOps([{ op: "off", node: "stt" }], undefined, undefined)).toEqual(["Captions off"]);
  });
  test("a change kept before nodes were: the tool's plain name", () => {
    expect(plainOps([takes], undefined, undefined)).toEqual(["MiniMax H3: 1 take"]);
  });
});

describe("nodes a recipe adds (ADR 0049)", () => {
  const added = (id: string, kind: string, name?: string): RecipeNode => node(id, true, { kind, added: true, ...(name === undefined ? {} : { name }) });
  const two: RecipeGraph = { ...painted, nodes: [...graph(["script", "beats", "tts", "image", "video", "finish", "render"]).nodes, added("finish-2", "finish"), added("video-2", "video", "Upscale pass")] };
  test("each is a card of its own, after the step of its kind, numbered or by the name it was given", () => {
    expect(stepsOf(two, undefined).map((s) => s.name)).toEqual(["Story", "Shots", "Voices", "Pictures", "Video", "Upscale pass", "Finish", "Finish 2", "Edit", "Final film"]);
    expect(stepsOf(two, undefined).find((s) => s.id === "finish-2")).toMatchObject({ kind: "finish", status: "waiting" });
  });
  test("its status is its own, not its kind's", () => {
    const steps = stepsOf(two, run([stage("finish"), stage("finish-2", { status: "running", units: 4, completed: 1 })]));
    expect(steps.find((s) => s.id === "finish")).toMatchObject({ status: "done" });
    expect(steps.find((s) => s.id === "finish-2")).toMatchObject({ status: "running", line: "finishing shot 2 of 4" });
  });
  test("a failed film names the added card it stopped at", () => {
    expect(failedStep(run([stage("finish"), stage("finish-2", { status: "failed" })], "failed"))).toBe("finish-2");
  });
  test("adding, removing and naming are said in words", () => {
    expect(plainOps([{ op: "add-node", like: "finish" }, { op: "remove-node", node: "finish-2" }, { op: "rename", node: "video-2", to: "Upscale pass" }], undefined, undefined))
      .toEqual(["Added another Finish step", "Removed Finish 2", "Video 2 is now called Upscale pass"]);
    expect(plainOps([{ op: "set", provider: "mock/finish", key: "scale", value: 4, node: "finish-2" }], [{ node: "finish-2", was: 2 }], undefined)).toEqual(["Finish 2: scale 4 (was 2)"]);
  });
  test("the chat's reason names an added step as its card does", () => {
    expect(plainReason("The finish-2 node's tool, comfy/finish, is not set up on this machine.")).toBe("The Finish 2 step's tool, ComfyUI finish, is not set up on this machine.");
  });
});

describe("a dropped-in workflow as a step (ADR 0049)", () => {
  const flow = (id: string, name?: string): RecipeNode => node(id, true, { kind: "workflow", added: true, ...(name === undefined ? {} : { name }) });
  const g: RecipeGraph = {
    ...painted,
    nodes: [...graph(["script", "beats", "tts", "image", "video", "finish", "render"]).nodes, flow("workflow-1", "post api"), flow("workflow-2")],
    wires: [{ from: "video", to: "workflow-1", optional: false }, { from: "workflow-1", to: "workflow-2", optional: false }, { from: "workflow-2", to: "finish", optional: false }],
  };
  test("its card sits after the step it works on, by the name of its file; one after it follows it", () => {
    expect(stepsOf(g, undefined).map((s) => s.name)).toEqual(["Story", "Shots", "Voices", "Pictures", "Video", "post api", "Workflow 2", "Finish", "Edit", "Final film"]);
  });
  test("running, it says so in plain words", () => {
    const steps = stepsOf(g, run([stage("video"), stage("workflow-1", { status: "running", units: 3, completed: 0 })]));
    expect(steps.find((s) => s.id === "workflow-1")).toMatchObject({ kind: "workflow", status: "running", line: "working on shot 1 of 3" });
  });
  test("adding one is said by its name", () => {
    expect(plainOps([{ op: "add-node", kind: "workflow", after: "video", tools: ["comfy/pass"], name: "post api" }], undefined, undefined)).toEqual(["Added a step: post api"]);
  });
  test("one that reads nothing yet is still shown, at the end", () => {
    expect(stepsOf({ ...g, wires: [] }, undefined).map((s) => s.name).slice(-2)).toEqual(["post api", "Workflow 2"]);
  });
});
