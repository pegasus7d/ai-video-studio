import { describe, expect, test } from "bun:test";
import { bedArgs } from "@shared/music-bed.ts";

/**
 * A bed under the narration, built from oscillators ffmpeg already ships.
 *
 * `sound.md`: "Sound is half of how a film feels, and the viewer notices a
 * silent one before any frame." Our own check agreed — `film_silent` fired on
 * six of eight real films, and it is the cheapest finding on the list.
 *
 * Synthesised rather than downloaded: a real track means a download, a licence
 * to honour, and a file in a repo whose charter is that nothing leaves the
 * laptop. Pure argv, so the shape of the music is testable without making any.
 */
const args = (over: Record<string, unknown> = {}): string[] => bedArgs({
  durationMs: 20_000, mood: "calm", gainDb: -17, fadeMs: 1500, outPath: "/tmp/bed.wav",
  ...over,
});

describe("bedArgs", () => {
  test("is as long as the narration it sits under", () => {
    expect(args().join(" ")).toContain("d=20");
  });

  test("sits at the gain the stage asked for", () => {
    // sound.md: music under a voice is about 0.14, which is -17 dB.
    expect(args().join(" ")).toContain("volume=-17dB");
  });

  test("fades out, because a bed that stops dead is a glitch", () => {
    const joined = args().join(" ");
    expect(joined).toContain("afade=t=out");
    expect(joined).toContain("d=1.5");
  });

  test("fades in too — a bed that starts at full is a jump cut for the ear", () => {
    expect(args().join(" ")).toContain("afade=t=in");
  });

  test("a different mood is a different bed, not the same one renamed", () => {
    expect(args({ mood: "calm" })).not.toEqual(args({ mood: "tense" }));
  });

  test("an unknown mood falls back rather than failing a render for a word", () => {
    expect(() => args({ mood: "sepulchral" })).not.toThrow();
  });

  test("the same input twice is the same argv, so the artifact caches", () => {
    expect(args()).toEqual(args());
  });

  test("writes where it was told", () => {
    expect(args({ outPath: "/tmp/x.wav" }).at(-1)).toBe("/tmp/x.wav");
  });

  test("mono at the narration's rate, so the mix needs no resampling", () => {
    const joined = args().join(" ");
    expect(joined).toContain("-ac");
    expect(joined).toContain("24000");
  });
});

describe("the level actually lands where the number says", () => {
  test("the oscillators are made up for ffmpeg's quiet sine", () => {
    // Measured: `sine` peaks at about -18.1 dBFS, not full scale. The first
    // bed built without this made -33.7 dB while the code said -17, and a bed
    // 17 dB under its own label is inaudible beneath a voice.
    const volumes = [...args().join(" ").matchAll(/volume=([\d.]+)\[/gu)].map((m) => Number(m[1]));
    expect(volumes.length).toBeGreaterThan(0);
    expect(Math.max(...volumes)).toBeGreaterThan(1);
  });
});
