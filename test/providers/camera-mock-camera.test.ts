import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import provider from "@providers/camera/mock-camera.ts";
import { apply } from "@shared/camera-path.ts";
import { CameraPath } from "@shared/tracks.ts";

describe("mock/camera", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("camera");
    expect(provider.meta.id).toBe("mock/camera");
  });

  test("a slow pan the whole clip long: the scene slides left 5 % of the width a second", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mock-camera-"));
    const ctx = { artifactPath: (_s: string, u: string, _h: string, ext: string) => join(dir, `${u}.${ext}`) } as never;
    const units = [{ unitId: "camera-0000", inputHash: "h", seed: 0, input: { clipPath: "x.mov", durationMs: 2000 } }];
    const results = [];
    for await (const r of provider.run(units, provider.params.parse({}), ctx)) results.push(r);
    const r = results[0]!;
    if (!r.ok) throw new Error(r.error);
    expect([r.out.frames, r.out.measured]).toEqual([20, 20]);
    const path = CameraPath.parse(JSON.parse(readFileSync(r.out.cameraPath, "utf8")));
    const last = path.frames.at(-1)!;
    expect(apply(last.anchorToFrame!, [0.5, 0.5])[0]).toBeCloseTo(0.5 - 0.05 * (last.tMs / 1000), 6);
  });
});
