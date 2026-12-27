import { expect, test } from "bun:test";
import { loadProfile } from "@core/config/load.ts";
import { applyOps } from "@core/recipe.ts";
import { ASK_ABOVE_UNITS, estimateOf, unitsSpent } from "@shared/estimate.ts";

/** Decision 8: before a run, the Colab units and the time; above three units the person is asked. */
const painted = () => loadProfile("profiles/animated-3d.yaml");

test("a recipe that paints nothing on Colab costs no units", async () => {
  expect(estimateOf(await loadProfile("profiles/mock.yaml"), 1)).toMatchObject({ units: 0, minutes: 0, ask: false });
});

test("a painted film: two previews and a final for each 7.3 s, at 2.17 units an hour: a T4 with high memory, which is what the painter asks for", async () => {
  const e = estimateOf(await painted(), 0.5);
  // 30 s is 4.11 clips; each is 2 x 771 s of previews and 26 min of final.
  expect(e.minutes).toBeCloseTo((30 / (175 / 24)) * (2 * 771 + 1560) / 60, 1);
  expect(e.units).toBeCloseTo(e.minutes / 60 * 2.17, 2);
  expect(e.units).toBeGreaterThan(ASK_ABOVE_UNITS);
  expect(e.ask).toBe(true);
  expect(e.says).toMatch(/about 7\.\d units.*3 h/u);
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

test("what a film spent: the time its painting took; nothing when it all ran here; not known through a ComfyUI server", () => {
  const stage = (providerId: string, over = {}) => ({ providerId, units: 3, startedAt: 0, endedAt: 1_800_000, ...over });
  expect(unitsSpent([stage("mlx/kokoro"), stage("sdcpp/minimax-h3")])).toBeCloseTo(1.085, 2);
  expect(unitsSpent([stage("mlx/kokoro"), stage("browser/hyperframes")])).toBe(0);
  // Every shot was there already: nothing was painted.
  expect(unitsSpent([stage("sdcpp/minimax-h3", { units: 0 })])).toBe(0);
  expect(unitsSpent([stage("comfy/finish")])).toBeUndefined();
});

/** ADR 0047: what runs on a ComfyUI server is not free because it is not the painter's. */
test("shots painted by the H3 template are asked about too, its upscale dearer; a still animated on the Mac is not", async () => {
  const via = async (settings: Record<string, unknown>) => {
    const r = await painted();
    return estimateOf({ ...r, route: { ...r.route, video: ["comfy/workflow"] }, providers: { ...r.providers, "comfy/workflow": settings } }, 0.5);
  };
  const plain = await via({ workflow: "workflows/comfy/h3-shot.json" });
  expect(plain).toMatchObject({ ask: true });
  expect(plain.says).toContain("not measured");
  // Half its 20 steps again, at 1.5 times each side.
  expect((await via({ workflow: "workflows/comfy/h3-shot.json", slots: { boolean_162: true } })).units / plain.units).toBeCloseTo(2.125, 2);
  expect((await via({ workflow: "test/fixtures/comfy/still-to-clip.json" })).units).toBe(0);
});

test("an upscale's cost is said to be unknown, not nothing", async () => {
  const r = await loadProfile("profiles/mock.yaml");
  expect(estimateOf({ ...r, route: { ...r.route, finish: ["comfy/finish", "none"] } }, 1).says).toBe("the upscale's Colab units, which are not known");
});
