import { expect, test } from "bun:test";
import { paintedSaid } from "@shared/painted-intent.ts";

/** What the chat says a painted film costs, from the T4's measured times: 175 frames in 771 s at 352x608 and 26 min at 480x832. */
test("one 7.3 s shot: 26 minutes of previews, 52 with its final", () => {
  const minutes = 175 / 24 / 60;
  expect(paintedSaid({ minutes, takes: 2, full: false })).toContain("about 26 min on a Colab T4 (estimate)");
  expect(paintedSaid({ minutes, takes: 2, full: true })).toContain("about 52 min on a Colab T4 (estimate)");
});
test("one take is painted once, and its final needs no preview", () => {
  const minutes = 175 / 24 / 60;
  expect(paintedSaid({ minutes, takes: 1, full: false })).toContain("about 13 min");
  expect(paintedSaid({ minutes, takes: 1, full: true })).toContain("about 26 min");
});
test("a half-minute reel is said in hours, and a preview says how to get the finals", () => {
  const said = paintedSaid({ minutes: 0.5, takes: 2, full: false });
  expect(said).toContain("about 1 h 46 min");
  expect(said).toContain("“full quality”");
  expect(paintedSaid({ minutes: 0.5, takes: 2, full: true })).not.toContain("“full quality”");
});
