import { describe, expect, test } from "bun:test";
import { compareFilms } from "@cli/compare.ts";

/**
 * Did the change help?
 *
 * Asked by hand three times in one evening — once about the review loop, where the
 * honest answer turned out to be "no, the fold did all of it, and the review's three
 * ops changed nothing". That answer was only available because a control was run.
 * A question asked that often with an answer that surprising is a command.
 */
const f = (rule: string, level = "P1") =>
  ({ rule, level, atMs: 0, measured: {}, floor: {}, message: `${rule} here` } as never);

describe("what changed", () => {
  test("a rule that went away is named as gone", () => {
    const out = compareFilms(
      { runId: "a", findings: [f("last_line_short"), f("film_silent", "P2")] },
      { runId: "b", findings: [f("film_silent", "P2")] },
    );
    expect(out.text).toContain("last_line_short");
    expect(out.text).toMatch(/1\s*→\s*0/u);
  });

  test("a rule that appeared is named as new, because a fix can break something", () => {
    const out = compareFilms(
      { runId: "a", findings: [] },
      { runId: "b", findings: [f("move_lurch")] },
    );
    expect(out.text).toContain("move_lurch");
    expect(out.better).toBe(false);
  });

  test("a rule unchanged is still listed, so the report is the whole picture", () => {
    const out = compareFilms(
      { runId: "a", findings: [f("film_silent", "P2")] },
      { runId: "b", findings: [f("film_silent", "P2")] },
    );
    expect(out.text).toContain("film_silent");
  });
});

describe("the verdict", () => {
  test("fewer serious faults is better, even if small ones appeared", () => {
    // Weighted like the review loop: P0 100, P1 10, P2 1. Counting findings would
    // call it a regression to trade one P1 for two P2s, which is backwards.
    const out = compareFilms(
      { runId: "a", findings: [f("shot_overlong")] },
      { runId: "b", findings: [f("caption_flash", "P2"), f("caption_at_zero", "P2")] },
    );
    expect(out.better).toBe(true);
  });

  test("trading small faults for a serious one is NOT better", () => {
    const out = compareFilms(
      { runId: "a", findings: [f("caption_flash", "P2"), f("caption_at_zero", "P2")] },
      { runId: "b", findings: [f("shot_overlong")] },
    );
    expect(out.better).toBe(false);
  });

  test("identical films say so plainly, rather than claiming an improvement", () => {
    const same = [f("film_silent", "P2")];
    const out = compareFilms({ runId: "a", findings: same }, { runId: "b", findings: same });
    expect(out.better).toBe(false);
    expect(out.text.toLowerCase()).toContain("no change");
  });

  test("a film with nothing wrong against one with faults is better", () => {
    const out = compareFilms(
      { runId: "a", findings: [f("shot_overlong"), f("move_lurch")] },
      { runId: "b", findings: [] },
    );
    expect(out.better).toBe(true);
  });
});
