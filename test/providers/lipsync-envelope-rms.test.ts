import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import provider from "@providers/lipsync/envelope-rms.ts";
import { pcmWav } from "@shared/wav.ts";

describe("envelope/rms", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("lipsync");
    expect(provider.meta.id).toBe("envelope/rms");
  });

  test("reports whether it can run", async () => {
    expect(typeof (await provider.isAvailable()).ok).toBe("boolean");
  });

  test("reads the narration file and returns its mouth track, closed outside the word", async () => {
    if (!(await provider.isAvailable()).ok) return;
    const rate = 24_000;
    const pcm = new Float32Array(rate);
    for (let i = rate * 0.4; i < rate * 0.6; i++) pcm[i] = 0.5 * Math.sin((2 * Math.PI * 140 * i) / rate);
    const audioPath = join(mkdtempSync(join(tmpdir(), "lipsync-")), "n.wav");
    writeFileSync(audioPath, pcmWav(pcm, rate));

    const units = [{ unitId: "lipsync-0000", inputHash: "h", seed: 0, input: { audioPath, fps: 30, words: [{ startMs: 400, endMs: 600 }] } }];
    const out = [];
    for await (const r of provider.run(units as never, provider.params.parse({}), { signal: undefined } as never)) out.push(r);
    expect(out).toHaveLength(1);
    const r = out[0]!;
    if (!r.ok) throw new Error(r.error);
    expect(r.out.characterId).toBe("pip");
    const opened = r.out.mouth.find(([, l]) => l > 0)!;
    expect(Math.abs(opened[0] - 400)).toBeLessThanOrEqual(34);
    expect(r.out.mouth[0]).toEqual([0, 0]);
    expect(r.out.mouth.at(-1)![1]).toBe(0);
  });
});
