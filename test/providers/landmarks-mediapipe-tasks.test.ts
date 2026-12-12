import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import provider from "@providers/landmarks/mediapipe-tasks.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { LandmarkTracks, TrackFrame } from "@shared/tracks.ts";

describe("mediapipe/tasks", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("landmarks");
    expect(provider.meta.id).toBe("mediapipe/tasks");
  });

  test("a hand on an unresolved frame does not parse: a guess cannot be stored", () => {
    const hand = { side: "R", sideFrom: "pose", score: 0.9, points: Array.from({ length: 21 }, () => [0.5, 0.5]) };
    expect(TrackFrame.safeParse({ tMs: 0, status: "unresolved", reason: "no hand found", hands: [hand] }).success).toBe(false);
    expect(TrackFrame.safeParse({ tMs: 0, status: "measured", hands: [] }).success).toBe(false);
    expect(TrackFrame.safeParse({ tMs: 0, status: "unresolved", hands: [] }).success).toBe(false);
  });

  // The real model on CPU, ~2 s; skipped where the sidecar env lacks MediaPipe.
  test("a frame with no hand is `unresolved`, not a guessed point", async () => {
    if (!(await provider.isAvailable()).ok) return;
    const dir = mkdtempSync(join(tmpdir(), "landmarks-"));
    const clipPath = join(dir, "nohand.mp4");
    const { path: ffmpeg } = await resolveFfmpeg();
    await runOrThrow(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=10:duration=1",
      "-pix_fmt", "yuv420p", clipPath]);
    const ctx = { signal: undefined, report: () => undefined,
      artifactPath: (_s: string, u: string, _h: string, ext: string) => join(dir, `${u}.${ext}`) } as never;
    const units = [{ unitId: "landmarks-0000", inputHash: "h", seed: 0, input: { clipPath, durationMs: 1000 } }];
    const results = [];
    for await (const r of provider.run(units, provider.params.parse({ fps: 5 }), ctx)) results.push(r);
    const r = results[0]!;
    if (!r.ok) throw new Error(r.error);
    expect(r.out.frames).toBe(5);
    expect(r.out.measured).toBe(0);
    const tracks = LandmarkTracks.parse(JSON.parse(readFileSync(r.out.tracksPath, "utf8")));
    expect(tracks.frames.every((f) => f.status === "unresolved" && f.hands.length === 0 && f.reason !== undefined)).toBe(true);
  }, 30_000);
});
