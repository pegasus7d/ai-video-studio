import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { TimelineV1 } from "@core/timeline.ts";
import { checkTimeline } from "@shared/film-check/timeline.ts";
import { filmGoal, refold } from "@api/film-measure.ts";

/**
 * The measure loop v2 holds a turn to (plan 07 §4.5): P0 + P1 findings over the film
 * with the turn's staged ops folded in by the SAME fold compose uses — not an
 * approximation of it, or the measure would reward edits the render then undoes.
 */
const film = TimelineV1.parse(JSON.parse(readFileSync("evals/edit/fixtures/timeline.json", "utf8")));
const staged = (ops: unknown[]) => [{ tool: "propose_edit", caller: "t", ok: true, args: { ops }, durationMs: 0 }];

describe("refold", () => {
  test("no ops gives back the same shots, times and captions", () => {
    const out = refold(film, []);
    const seg = (t: TimelineV1) => t.segments[0]!;
    expect(seg(out).shots.map((s) => [s.id, s.startMs, s.durationMs]))
      .toEqual(seg(film).shots.map((s) => [s.id, s.startMs, s.durationMs]));
    expect(seg(out).captions).toEqual(seg(film).captions);
    expect(checkTimeline(out).length).toBe(checkTimeline(film).length);
  });

  test("a cut removes the shot and closes the gap; a retime moves every later shot", () => {
    const out = refold(film, [{ op: "cut", shot: "shot-0001" }, { op: "retime", shot: "shot-0000", seconds: 20 }]);
    const shots = out.segments[0]!.shots;
    expect(shots.map((s) => s.id)).not.toContain("shot-0001");
    expect(shots[1]).toMatchObject({ id: "shot-0002", startMs: 20000 });
  });
});

describe("filmGoal", () => {
  test("measures the film as staged, and says what it saw", async () => {
    const goal = filmGoal(film);
    const before = await goal.measure([]);
    const p01 = checkTimeline(film).filter((f) => f.level === "P0" || f.level === "P1").length;
    expect(before.value).toBe(p01);
    expect(before.blocking).toBe(checkTimeline(film).filter((f) => f.level === "P0").length);
    expect(before.seen).toContain(`${p01} P0/P1`);
  });

  test("only successful stagings count", async () => {
    const goal = filmGoal(film);
    const refused = [{ ...staged([{ op: "cut", shot: "shot-0000" }])[0]!, ok: false }];
    expect((await goal.measure(refused)).value).toBe((await goal.measure([])).value);
  });
});
