import { describe, expect, test } from "bun:test";
import stage from "@stages/image/stage.ts";

/** A cast shot's still is the empty place behind its 3D subject (ADR 0033): the unit says so, for the judge. */
describe("image stage", () => {
  const subject = { asset: "bird", action: "fly", camera: "side", placement: "center", scale: 0.5, travel: "none" };
  const upstream = [{ stage: "beats", unitId: "beats-0000", out: { beats: [
    { index: 0, text: "a", imagePrompt: "a cliff", subject }, { index: 1, text: "b", imagePrompt: "a bird" }] } }] as never;
  test("only a cast shot is a plate; the others' input is what it was, so their stills are reused", async () => {
    const units = await stage.plan(upstream, { seed: 1, request: { canvas: { width: 8, height: 16 } } } as never);
    expect(units.map((u) => u.input)).toEqual([
      { prompt: "a cliff", width: 8, height: 16, plate: true }, { prompt: "a bird", width: 8, height: 16 }]);
  });
});
