import { describe, expect, test } from "bun:test";
import camera from "@stages/camera/stage.ts";
import depth from "@stages/depth/stage.ts";
import landmarks from "@stages/landmarks/stage.ts";
import matte from "@stages/matte/stage.ts";
import shots from "@stages/shots/stage.ts";

const clip = (i: number, name: string) => ({
  stage: "ingest", unitId: `ingest-000${i}`,
  out: { name: `${name}.mov`, clipPath: `/store/ingest/${name}.mov`, durationMs: 5000, fps: 30, vfr: false,
    width: 1080, height: 1920, rotation: 0, hasAudio: true },
});
const upstream = [clip(1, "b"), clip(0, "a"), { stage: "compose", unitId: "compose-0000", out: {} }] as never;
const ctx = (seed: number, fps: number) => ({ seed, request: { canvas: { width: 1920, height: 1080, fps } } }) as never;

/** Analysis is the expensive half of (g): it must be paid once per clip, not per look. */
describe("analysis stages", () => {
  for (const stage of [landmarks, shots, matte, camera, depth]) {
    test(`${stage.kind}: one unit per clip, in clip order`, async () => {
      // depth also reads `image`: it layers supplied stills for parallax (depth-still.test.ts).
      expect(stage.upstream).toEqual(stage.kind === "depth" ? ["ingest", "image"] : ["ingest"]);
      const units = await stage.plan(upstream, ctx(1, 30));
      expect(units.map((u) => u.unitId)).toEqual([`${stage.kind}-0000`, `${stage.kind}-0001`]);
      expect(units[0]!.input.clipPath).toBe("/store/ingest/a.mov");
    });

    test(`${stage.kind}: reused when only the film around it changes`, async () => {
      // A re-style changes the seed, the canvas, a block's params — none of it is input here.
      const [a, b] = [await stage.plan(upstream, ctx(1, 30)), await stage.plan(upstream, ctx(99, 60))];
      expect(b.map((u) => [u.inputHash, u.seed])).toEqual(a.map((u) => [u.inputHash, u.seed]));
    });
  }
});
