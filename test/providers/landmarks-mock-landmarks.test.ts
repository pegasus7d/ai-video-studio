import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import provider from "@providers/landmarks/mock-landmarks.ts";
import { handSummary } from "@shared/tracks-summary.ts";
import { LandmarkTracks } from "@shared/tracks.ts";

/** A hand that reaches out, made up: what `--profile mock-track` reacts to in seconds. */
describe("mock/landmarks", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("landmarks");
    expect(provider.meta.id).toBe("mock/landmarks");
  });

  test("one track per clip, every frame measured, and one reach that read_tracks finds", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mock-landmarks-"));
    const ctx = { artifactPath: (_s: string, u: string, _h: string, ext: string) => join(dir, `${u}.${ext}`) } as never;
    const units = [{ unitId: "landmarks-0000", inputHash: "h", seed: 0, input: { clipPath: "x.mp4", durationMs: 4000 } }];
    const results = [];
    for await (const r of provider.run(units, provider.params.parse({}), ctx)) results.push(r);
    const r = results[0]!;
    if (!r.ok) throw new Error(r.error);
    expect([r.out.frames, r.out.measured]).toEqual([40, 40]);
    const tracks = LandmarkTracks.parse(JSON.parse(readFileSync(r.out.tracksPath, "utf8")));
    expect(handSummary(tracks.frames, tracks.fps).reaches).toHaveLength(1);
  });
});
