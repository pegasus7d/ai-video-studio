import { expect, test } from "bun:test";
import { loadProfile } from "@core/config/load.ts";
import { applyOps } from "@core/recipe.ts";
import { ASK_ABOVE_UNITS, estimateOf } from "@shared/estimate.ts";

/** Decision 8: before a run, the Colab units and the time; above three units the person is asked. */
const painted = () => loadProfile("profiles/animated-3d.yaml");

test("a recipe that paints nothing on Colab costs no units", async () => {
  expect(estimateOf(await loadProfile("profiles/mock.yaml"), 1)).toMatchObject({ units: 0, minutes: 0, ask: false });
});

test("a painted film: two previews and a final for each 7.3 s, at 1.32 units an hour", async () => {
  const e = estimateOf(await painted(), 0.5);
  // 30 s is 4.11 clips; each is 2 x 771 s of previews and 26 min of final.
  expect(e.minutes).toBeCloseTo((30 / (175 / 24)) * (2 * 771 + 1560) / 60, 1);
  expect(e.units).toBeCloseTo(e.minutes / 60 * 1.32, 2);
  expect(e.units).toBeGreaterThan(ASK_ABOVE_UNITS);
  expect(e.ask).toBe(true);
  expect(e.says).toMatch(/about 4\.\d units.*3 h/u);
});

test("one take, previews only: under three units, nobody is asked", async () => {
  const r = applyOps(await painted(), [
    { op: "set", provider: "sdcpp/minimax-h3", key: "takes", value: 1 },
    { op: "set", provider: "sdcpp/minimax-h3", key: "quality", value: "preview" },
  ]);
  if (!r.ok) throw new Error(r.message);
  const e = estimateOf(r.recipe, 0.5);
  expect(e.ask).toBe(false);
  expect(e.units).toBeGreaterThan(0);
});

test("the video node off: nothing is painted", async () => {
  const r = applyOps(await loadProfile("profiles/hybrid.yaml"), []);
  expect(r.ok && estimateOf(r.recipe, 4).units).toBe(0);
});
