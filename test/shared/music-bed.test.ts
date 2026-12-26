import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { BED_LUFS, bedArgs, EVEN, fitArgs, loudnessOf } from "@shared/music-bed.ts";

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
  durationMs: 20_000, mood: "calm", fadeMs: 1500, outPath: "/tmp/bed.wav",
  ...over,
});

describe("bedArgs", () => {
  test("is as long as the narration it sits under", () => {
    expect(args().join(" ")).toContain("d=20");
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

/**
 * Every bed's file lands at one loudness, and the timeline's `gainDb` is the only thing that
 * turns it down. The bed used to be cut by -17 dB in its own file AND again on the timeline.
 */
describe("fitting a bed to the film", () => {
  const dir = mkdtempSync(join(tmpdir(), "avs-bed-"));
  const seconds = async (path: string): Promise<number> =>
    Number(Bun.spawnSync(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path]).stdout.toString());

  test("each synthesised mood is at the bed loudness, not 17 dB under it", async () => {
    const ffmpeg = (await resolveFfmpeg()).path;
    for (const mood of ["calm", "tense", "warm"]) {
      const out = join(dir, `${mood}.wav`);
      await runOrThrow(ffmpeg, args({ mood, outPath: out }));
      expect(Math.abs((await loudnessOf(ffmpeg, out)) - BED_LUFS)).toBeLessThan(3);
    }
  }, 60_000);

  test("a take shorter than the film is crossfaded into itself to the film's length, levelled, ending in silence", async () => {
    const ffmpeg = (await resolveFfmpeg()).path;
    const take = join(dir, "take.wav");
    const out = join(dir, "fit.wav");
    await runOrThrow(ffmpeg, ["-y", "-f", "lavfi", "-i", "sine=frequency=300:duration=10", "-ar", "48000", "-ac", "2", take]);
    await runOrThrow(ffmpeg, fitArgs({ takePath: take, takeMs: 10_000, takeLufs: await loudnessOf(ffmpeg, take, { through: EVEN }), durationMs: 25_300, fadeMs: 1500, outPath: out }));
    expect(await seconds(out)).toBeCloseTo(25.3, 1);
    expect(Math.abs((await loudnessOf(ffmpeg, out)) - BED_LUFS)).toBeLessThan(1);
    const last = Bun.spawnSync([ffmpeg, "-hide_banner", "-sseof", "-0.05", "-i", out, "-af", "volumedetect", "-f", "null", "-"]).stderr.toString();
    expect(Number(/max_volume: (\S+) dB/u.exec(last)?.[1])).toBeLessThan(-40);
  }, 60_000);

  test("a take that swings from second to second is evened out: the voice sits over a steady bed", async () => {
    const ffmpeg = (await resolveFfmpeg()).path;
    const [take, out] = [join(dir, "swing.wav"), join(dir, "even.wav")];
    // 3 s loud, 3 s 16 dB quieter: what a real take did.
    await runOrThrow(ffmpeg, ["-y", "-f", "lavfi", "-i", "sine=frequency=300:duration=24,volume='if(lt(mod(t,6),3),6,1)':eval=frame", "-ar", "48000", take]);
    await runOrThrow(ffmpeg, fitArgs({ takePath: take, takeMs: 24_000, takeLufs: await loudnessOf(ffmpeg, take, { through: EVEN }), durationMs: 24_000, fadeMs: 1500, outPath: out }));
    const rms = (at: number): number => Number(/mean_volume: (\S+) dB/u.exec(
      Bun.spawnSync([ffmpeg, "-hide_banner", "-ss", String(at), "-t", "1", "-i", out, "-af", "volumedetect", "-f", "null", "-"]).stderr.toString())?.[1]);
    expect(rms(7.5) - rms(10.5)).toBeLessThan(8);
    expect(Math.abs((await loudnessOf(ffmpeg, out)) - BED_LUFS)).toBeLessThan(1);
  }, 60_000);

  test("a take as long as the film is used once", () => {
    const argv = fitArgs({ takePath: "t.wav", takeMs: 36_000, takeLufs: -14, durationMs: 35_660, fadeMs: 1500, outPath: "o.wav" });
    expect(argv.filter((a) => a === "t.wav")).toHaveLength(1);
    expect(argv.join(" ")).not.toContain("acrossfade");
  });
});
