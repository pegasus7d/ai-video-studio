import { describe, expect, test } from "bun:test";
import { checkOp, type OpRefusal } from "@shared/edit-check.ts";
import type { ShotFacts } from "@shared/edit-parse.ts";
import type { NarratedOp as EditOp } from "@core/edits.ts";

/**
 * Can this edit be applied? Answered BEFORE it is staged, not when compose runs.
 *
 * The retime-shorter-than-narration rule lived only in the fold
 * (`stages/compose/build.ts`), so a bad edit was accepted by the parser, shown as a
 * staged card, submitted, spawned as a child process, and only then threw — by which
 * time the person had been told it worked. HyperFrames answers this with a `can()`
 * dry run returning stable codes, and that is the right shape: a refusal is a value,
 * not an exception thrown three layers later.
 *
 * Codes are stable strings because a UI branches on them and a message does not.
 */
const shots: ShotFacts[] = [
  { id: "shot-0000", startMs: 0, durationMs: 4000, cues: ["a", "b"] },
  { id: "shot-0001", startMs: 4000, durationMs: 6000, cues: ["c"] },
];
const check = (op: EditOp): OpRefusal | undefined => checkOp(op, shots);

describe("retime", () => {
  test("longer than the narration is fine", () => {
    expect(check({ op: "retime", shot: "shot-0001", seconds: 9 })).toBeUndefined();
  });

  test("exactly the narration length is fine — the boundary is inclusive", () => {
    expect(check({ op: "retime", shot: "shot-0001", seconds: 6 })).toBeUndefined();
  });

  test("shorter than the narration is refused, with a code a UI can branch on", () => {
    const refusal = check({ op: "retime", shot: "shot-0001", seconds: 3 });
    expect(refusal?.code).toBe("shorter-than-narration");
  });

  test("the message says the numbers, because the person has to decide what to do", () => {
    const refusal = check({ op: "retime", shot: "shot-0001", seconds: 3 });
    expect(refusal?.message).toContain("6");
    expect(refusal?.message).toContain("speech cannot be trimmed");
  });
});

describe("a shot that is not there", () => {
  test("is refused rather than silently ignored at compose time", () => {
    // The fold drops these quietly, which is right for a STALE edit replayed later
    // but wrong for one being staged now against a timeline we can see.
    expect(check({ op: "cut", shot: "shot-0099" })?.code).toBe("no-such-shot");
  });

  test("names the shot the person typed, in their numbering", () => {
    expect(check({ op: "cut", shot: "shot-0099" })?.message).toContain("100");
  });
});

describe("cutting everything", () => {
  test("the last remaining shot cannot be cut", () => {
    const one: ShotFacts[] = [shots[0]!];
    expect(checkOp({ op: "cut", shot: "shot-0000" }, one)?.code).toBe("would-empty-video");
  });

  test("but cutting one of two is fine", () => {
    expect(check({ op: "cut", shot: "shot-0000" })).toBeUndefined();
  });
});

describe("ops with nothing to refuse", () => {
  test.each([
    { op: "motion", shot: "shot-0000", preset: "zoomIn" },
    { op: "level", shot: "shot-0000", gainDb: -3 },
    { op: "caption", shot: "shot-0000", ordinal: 0, was: "a", text: "A" },
  ] as EditOp[])("%p passes", (op) => {
    expect(check(op)).toBeUndefined();
  });
});

describe("every refusal is actionable", () => {
  test("codes are kebab-case and stable, never a sentence", () => {
    const refusals = [
      check({ op: "retime", shot: "shot-0001", seconds: 1 }),
      check({ op: "cut", shot: "shot-0099" }),
    ];
    for (const r of refusals) expect(r?.code).toMatch(/^[a-z]+(-[a-z]+)*$/u);
  });
});
