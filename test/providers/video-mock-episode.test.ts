import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import provider from "@providers/video/mock-video.ts";

test("mock/video: a painted shot has its frames, so that a mock scene is as long as its plan; another clip has none", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mock-video-"));
  try {
    const input = { imagePath: "/a.png", prompt: "p", durationMs: 4000, width: 1920, height: 1080 };
    const units = [{ unitId: "a", input: { ...input, refs: ["/a.png"] }, inputHash: "a", seed: 0 }, { unitId: "b", input, inputHash: "b", seed: 0 }];
    const frames = [];
    for await (const r of provider.run(units as never, {}, { artifactPath: (_s: string, u: string) => join(dir, u) } as never)) frames.push(r.ok ? r.out.frames : r.error);
    expect(frames).toEqual([96, undefined]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
