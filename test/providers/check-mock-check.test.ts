import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import provider from "@providers/check/mock-check.ts";
import { probeFile } from "@shared/video-probe.ts";

test("mock/check leaves a real film as long as the shots, so that mock scenes can be joined", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mock-check-"));
  try {
    const ctx = { artifactPath: () => join(dir, "a.mp4") } as never;
    const input = { videoPath: "/nothing.json", shots: [{ index: 10, startMs: 0, durationMs: 1500 }, { index: 20, startMs: 1500, durationMs: 1500 }] };
    for await (const r of provider.run([{ unitId: "check-0000", input, inputHash: "abcd", seed: 0 }], {}, ctx)) {
      if (!r.ok) throw new Error(r.error);
      expect(r.out.shots.map((s) => s.startMs)).toEqual([0, 1500]);
      const film = await probeFile(r.out.videoPath);
      expect(Math.abs(film.durationMs - 3000)).toBeLessThan(100);
      expect(film.hasAudio).toBe(true);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 20_000);
