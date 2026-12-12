import { describe, expect, test } from "bun:test";
import { animateIn } from "@shared/animate-intent.ts";
import { routeIntent, type IntentContext } from "@shared/intent.ts";
import { replyTo } from "@api/chat-reply.ts";
import type { ShotFacts } from "@shared/edit-parse.ts";

/**
 * The animate level in words (ADR 0027). Table-driven: each row is a sentence and
 * what it must mean. A sentence that is not about the animate level must mean nothing
 * here — "the history of animation" is a topic, "hold shot 3 still" is a camera move.
 */
const ROWS: ReadonlyArray<readonly [string, ReturnType<typeof animateIn>]> = [
  ["animate everything", { kind: "level", level: "all" }],
  ["Animate it all", { kind: "level", level: "all" }],
  ["animate all the shots", { kind: "level", level: "all" }],
  ["animate every shot", { kind: "level", level: "all" }],
  ["fully animated", { kind: "level", level: "all" }],
  ["make it fully animated please", { kind: "level", level: "all" }],
  ["no animation", { kind: "level", level: "off" }],
  ["without animation", { kind: "level", level: "off" }],
  ["don't animate anything", { kind: "level", level: "off" }],
  ["turn animation off", { kind: "level", level: "off" }],
  ["stills only", { kind: "level", level: "off" }],
  ["animate the opening", { kind: "opening", on: true }],
  ["animate the opening shot", { kind: "opening", on: true }],
  ["animate the first shot", { kind: "opening", on: true }],
  ["only animate the opening", { kind: "opening", on: true }],
  ["animate shot 3", { kind: "shot", shot: 3, on: true }],
  ["please animate shot 12", { kind: "shot", shot: 12, on: true }],
  ["make shot 2 move", { kind: "shot", shot: 2, on: true }],
  ["don't animate shot 3", { kind: "shot", shot: 3, on: false }],
  ["stop animating shot 1", { kind: "shot", shot: 1, on: false }],
  // Not about the level at all.
  ["make a video about the history of animation", undefined],
  ["an animated video about Rome", undefined],
  ["hold shot 3 still", undefined],
  ["zoom in on shot 2", undefined],
  ["cut shot 2", undefined],
  ["", undefined],
];

describe("animateIn", () => {
  for (const [said, want] of ROWS) {
    test(JSON.stringify(said), () => expect(animateIn(said)).toEqual(want));
  }
});

const shots: ShotFacts[] = [0, 1, 2].map((i) => ({ id: `shot-000${i}`, startMs: i * 5000, durationMs: 5000, cues: ["a"] }));
const withRun: IntentContext = { shots, hasRun: true };
const noRun: IntentContext = { shots: [], hasRun: false };
const chat = { hasRun: true, runId: "run_a", shots, busy: false };

describe("a new film: the words set its level, and the topic keeps none of them", () => {
  const cases: ReadonlyArray<readonly [string, string, string | undefined]> = [
    ["make a fully animated video about Rome", "Rome", "all"],
    ["make a video about Rome, animate everything", "Rome", "all"],
    ["make a video about the Nile with no animation", "the Nile", "off"],
    ["make a video about Petra and animate the opening", "Petra", "hero"],
    ["make a video about the history of animation", "the history of animation", undefined],
    // A second sentence is a clause too — the API demo sent exactly this and got "hero".
    ["make a video about how volcanoes erupt. Animate every shot.", "how volcanoes erupt", "all"],
    ["make a video about Rome. No animation!", "Rome", "off"],
    ["make a video about Node.js internals", "Node.js internals", undefined],
  ];
  for (const [said, topic, level] of cases) {
    test(said, () => {
      const i = routeIntent(said, noRun);
      if (i.kind !== "generate") throw new Error(i.kind);
      expect(i.topic).toBe(topic);
      expect(i.animate).toBe(level as never);
    });
  }
});

describe("a finished film: the words become animate ops, staged like any edit", () => {
  test("animate shot 3 marks the third shot and says what it costs", () => {
    const r = replyTo("animate shot 3", chat);
    expect(r).toEqual({ kind: "staged", ops: [{ op: "animate", shot: "shot-0002", on: true }], described: [expect.stringMatching(/^Animate shot 3 — about \+\d+ min \(estimate\)$/u)] });
  });
  test("animate the opening marks the first", () => {
    const i = routeIntent("animate the opening", withRun);
    expect(i).toEqual({ kind: "edits", ops: [{ op: "animate", shot: "shot-0000", on: true }] });
  });
  test("animate everything marks every shot; no animation unmarks every shot", () => {
    const all = routeIntent("animate everything", withRun);
    expect(all.kind === "edits" ? all.ops.map((o) => o.op === "animate" && o.on) : []).toEqual([true, true, true]);
    const none = routeIntent("no animation", withRun);
    expect(none.kind === "edits" ? none.ops.map((o) => o.op === "animate" && o.on) : []).toEqual([false, false, false]);
  });
  test("a shot that is not there is not guessed", () => {
    expect(routeIntent("animate shot 9", withRun).kind).toBe("unknown");
  });
});
