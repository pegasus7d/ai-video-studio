import { describe, expect, test } from "bun:test";
import provider from "@providers/transcribe/mock-transcribe.ts";

describe("mock/transcribe", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("transcribe");
    expect(provider.meta.id).toBe("mock/transcribe");
  });

  test("reports whether it can run", async () => {
    expect(typeof (await provider.isAvailable()).ok).toBe("boolean");
  });

  test("one result per unit: a filler-bearing script spread over the clip, inside it", async () => {
    const units = [{ unitId: "transcribe-0000", inputHash: "h", seed: 0, input: { clipPath: "/x.mp4", durationMs: 3000 } }];
    const out = [];
    for await (const r of provider.run(units as never, {}, {} as never)) out.push(r);
    expect(out).toHaveLength(1);
    const words = (out[0] as { out: { words: Array<{ word: string; startMs: number; endMs: number }> } }).out.words;
    expect(words.some((w) => w.word.startsWith("um"))).toBe(true);
    expect(words.at(-1)!.endMs).toBeLessThanOrEqual(3000);
    expect(words.every((w, i) => w.endMs > w.startMs && (i === 0 || w.startMs >= words[i - 1]!.endMs))).toBe(true);
  });
});
