import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { audioFilter, mixGain } from "@shared/audio-graph.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { runCommand } from "@core/sidecar.ts";

/**
 * The narration lands WHERE the timeline says, proven by listening to the result.
 *
 * `audioFilter`'s unit tests assert the filter string; this asserts what ffmpeg
 * does with it, because a graph can be perfectly well-formed and still stack
 * every clip at zero — which is exactly what the first browser render did. Eight
 * narration clips played simultaneously under a thirty-seven second film, and the
 * video ended after seven seconds.
 *
 * Two tones, one at 0 and one at 2s, mixed through the real filter. `silencedetect`
 * then says where the sound actually is.
 */
const bin = await resolveFfmpeg().catch(() => undefined);
const withFfmpeg = bin === undefined ? test.skip : test;

const tone = async (path: string, seconds: number): Promise<void> => {
  await runCommand(bin?.path ?? "ffmpeg", [
    "-y", "-hide_banner", "-f", "lavfi",
    "-i", `sine=frequency=440:duration=${seconds}`, "-ar", "24000", "-ac", "1", path,
  ], {});
};

describe("a clip delayed to its place", () => {
  withFfmpeg("is silent before it starts and audible after", async () => {
    const dir = mkdtempSync(join(tmpdir(), "avs-audio-"));
    const first = join(dir, "a.wav");
    const second = join(dir, "b.wav");
    await tone(first, 1);
    await tone(second, 1);

    const filter = audioFilter([
      { id: "n0", assetId: "a", role: "narration", startMs: 0, gainDb: 0 },
      { id: "n1", assetId: "b", role: "narration", startMs: 2000, gainDb: 0 },
    ]);
    expect(filter).toBeDefined();

    // Input 0 is the video pipe in production; here a silent stand-in keeps the
    // indices the filter expects.
    const out = join(dir, "mix.wav");
    const res = await runCommand(bin?.path ?? "ffmpeg", [
      "-y", "-hide_banner",
      "-f", "lavfi", "-i", "color=c=black:s=16x16:d=4",
      "-i", first, "-i", second,
      "-filter_complex", filter ?? "",
      "-map", "[a]", out,
    ], {});
    expect(res.code).toBe(0);

    const detect = await runCommand(bin?.path ?? "ffmpeg", [
      "-hide_banner", "-i", out, "-af", "silencedetect=n=-50dB:d=0.3", "-f", "null", "-",
    ], {});
    const log = `${detect.stdout}${detect.stderr}`;

    // Sound at 0-1, silence 1-2, sound 2-3. If both clips were stacked at zero
    // there would be one burst and then nothing.
    const starts = [...log.matchAll(/silence_start:\s*([\d.]+)/gu)].map((m) => Number(m[1]));
    const ends = [...log.matchAll(/silence_end:\s*([\d.]+)/gu)].map((m) => Number(m[1]));
    expect(starts[0]).toBeGreaterThan(0.8);
    expect(starts[0]).toBeLessThan(1.3);
    expect(ends[0]).toBeGreaterThan(1.8);
    expect(ends[0]).toBeLessThan(2.3);
  }, 60_000);

  withFfmpeg("two clips at once do not halve each other", async () => {
    // amix normalises by default: every input divided by the number of inputs.
    // With eight narration clips that never overlap, each would play at an eighth
    // of its volume for the whole video — which sounds like a broken microphone
    // rather than a mixing choice. So the comparison, not an absolute level: ours
    // against the same graph with normalisation left on.
    const dir = mkdtempSync(join(tmpdir(), "avs-audio2-"));
    const a = join(dir, "a.wav");
    const b = join(dir, "b.wav");
    await tone(a, 1);
    await tone(b, 1);

    const measure = async (filter: string, label: string): Promise<number> => {
      const mixed = join(dir, `${label}.wav`);
      await runCommand(bin?.path ?? "ffmpeg", [
        "-y", "-hide_banner",
        "-f", "lavfi", "-i", "color=c=black:s=16x16:d=2",
        "-i", a, "-i", b,
        "-filter_complex", filter, "-map", "[a]", mixed,
      ], {});
      // Measured from the FILE. `-af volumedetect` alongside `-filter_complex` on
      // one stream is refused by ffmpeg — the exact mistake the provider made,
      // repeated here within the hour, which is its own argument for this test.
      const res = await runCommand(bin?.path ?? "ffmpeg", [
        "-hide_banner", "-i", mixed, "-af", "volumedetect", "-f", "null", "-",
      ], {});
      const m = /max_volume:\s*(-?[\d.]+) dB/u.exec(`${res.stdout}${res.stderr}`);
      return Number(m?.[1] ?? -99);
    };

    const both = [
      { id: "n0", assetId: "a", role: "narration" as const, startMs: 0, gainDb: 0 },
      { id: "n1", assetId: "b", role: "narration" as const, startMs: 0, gainDb: 0 },
    ];
    const ours = await measure(audioFilter(both) ?? "", "ours");
    const normalised = await measure(
      "[1:a]adelay=0|0[d0];[2:a]adelay=0|0[d1];[d0][d1]amix=inputs=2,aformat=channel_layouts=stereo[a]", "norm");

    expect(ours).toBeGreaterThan(-90);
    // Six decibels is the halving amix would have done unasked.
    expect(ours - normalised).toBeGreaterThan(4);
  }, 60_000);
});

describe("the finished mix", () => {
  withFfmpeg("lands on -14 LUFS under -1.5 dBTP, whatever level the clips came in at", async () => {
    const dir = mkdtempSync(join(tmpdir(), "avs-loud-"));
    const quiet = join(dir, "quiet.wav");
    await runCommand(bin?.path ?? "ffmpeg", ["-y", "-f", "lavfi", "-i", "anoisesrc=d=6:c=pink:a=0.05:seed=1", "-ar", "24000", "-ac", "1", quiet], {});
    const tracks = [{ id: "n0", assetId: "a", role: "narration" as const, startMs: 500, gainDb: 0 }];
    const gainDb = await mixGain(bin?.path ?? "ffmpeg", tracks, [quiet]);
    const out = join(dir, "out.wav");
    await runCommand(bin?.path ?? "ffmpeg", ["-y", "-i", quiet, "-filter_complex", audioFilter(tracks, { firstInput: 0, gainDb }) ?? "", "-map", "[a]", out], {});
    const log = (await runCommand(bin?.path ?? "ffmpeg", ["-hide_banner", "-nostats", "-i", out, "-af", "ebur128=peak=true:framelog=quiet", "-f", "null", "-"], {})).stderr;
    expect(Math.abs(Number(/I:\s+(-?[\d.]+) LUFS/u.exec(log)?.[1]) + 14)).toBeLessThan(0.5);
    expect(Number(/Peak:\s+(-?[\d.]+) dBFS/u.exec(log)?.[1])).toBeLessThanOrEqual(-1.3);
  }, 60_000);
});
