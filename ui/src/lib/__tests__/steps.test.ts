import { describe, expect, test } from "bun:test";
import { plainSummary, stepsOf } from "@/lib/steps";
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
  test("a tool nobody named plainly is its own short name; the studio's own step says so", () => {
    expect(plainSummary("Voices", node("tts", true, { tools: ["mlx/kokoro"] }))).toBe("Voices: kokoro");
    expect(plainSummary("Edit", node("compose"))).toBe("Edit: done by the studio itself");
  });
});
