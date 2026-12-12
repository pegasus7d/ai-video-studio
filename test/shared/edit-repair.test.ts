import { describe, expect, test } from "bun:test";
import { askNamesOne, repairEdit } from "@shared/edit-repair.ts";
import type { ShotFacts } from "@shared/edit-parse.ts";

/**
 * Repair before refuse (plan 07 §4.5). Small slips a person would read past — a shot
 * number for its id, seconds a hair under the floor, `zoom_in` for `zoomIn` — are
 * fixed by code and NAMED, before `checkOp` judges. Anything bigger is still refused:
 * a repair that guesses is worse than a refusal the model can read.
 */
const facts: ShotFacts[] = [0, 1, 2].map((i) => ({
  id: `shot-000${i}`, startMs: i * 5000, durationMs: 5000, cues: [],
}));
const fix = (ops: unknown[]) => repairEdit("propose_edit", { ops }, facts);

describe("repairEdit", () => {
  test("an index where an id was wanted becomes the id, and says so", () => {
    const out = fix([{ op: "cut", shot: 2 }, { op: "cut", shot: "3" }, { op: "cut", shot: "shot-1" }]);
    // "3" names no shot here (ids run 0000–0002), so it is left for checkOp to refuse.
    expect(out.args["ops"]).toEqual([
      { op: "cut", shot: "shot-0002" }, { op: "cut", shot: "3" }, { op: "cut", shot: "shot-0001" },
    ]);
    expect(out.repairs).toEqual(['shot 2 read as shot-0002', 'shot "shot-1" read as shot-0001']);
  });

  test("seconds a hair under the floor are raised to it; far under is left for checkOp to refuse", () => {
    const out = fix([{ op: "retime", shot: "shot-0000", seconds: 4.8 }, { op: "retime", shot: "shot-0001", seconds: 3 }]);
    expect(out.args["ops"]).toEqual([
      { op: "retime", shot: "shot-0000", seconds: 5 }, { op: "retime", shot: "shot-0001", seconds: 3 },
    ]);
    expect(out.repairs).toEqual(["shot-0000 4.8s is under its 5s floor: raised to 5s"]);
  });

  test("a near-miss preset or op name is the real one", () => {
    const out = fix([{ op: "Motion", shot: "shot-0000", preset: "zoom_in" }]);
    expect(out.args["ops"]).toEqual([{ op: "motion", shot: "shot-0000", preset: "zoomIn" }]);
    expect(out.repairs).toEqual(['op "Motion" read as motion', 'preset "zoom_in" read as zoomIn']);
  });

  test("other tools and clean args pass through untouched", () => {
    expect(repairEdit("check_film", { run: "x" }, facts)).toEqual({ args: { run: "x" }, repairs: [] });
    const clean = [{ op: "cut", shot: "shot-0000" }];
    expect(fix(clean)).toEqual({ args: { ops: clean }, repairs: [] });
  });
});

describe("askNamesOne", () => {
  /** S1: "Should we extend 'shot-0013'…?" for "the last shot is too short". */
  test("a question naming exactly one shot is sent back with that shot in the reason", () => {
    expect(askNamesOne("Should we extend 'shot-0002' by a few seconds?", facts)).toContain("shot-0002");
  });
  test("a question naming a choice of two shots, or none, stands", () => {
    expect(askNamesOne("Cut shot-0001 or shot-0002?", facts)).toBeUndefined();
    expect(askNamesOne("Which part feels slow to you?", facts)).toBeUndefined();
    expect(askNamesOne("Should I extend shot-0009?", facts)).toBeUndefined();
  });
});
