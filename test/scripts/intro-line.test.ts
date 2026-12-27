import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cardTiming, lufsOf, pausesOf, soundGraph } from "@scripts/intro/line.ts";

// A stand-in for Betaal's line, made here because no recording is kept in git: 0.9 s of "आज की कहानी", a 0.45 s pause,
// 1.3 s of the name, a short gap and a 0.4 s "laugh".
const dir = mkdtempSync(join(tmpdir(), "intro-line-"));
const run = (args: string[]) => Bun.spawnSync(["ffmpeg", "-v", "error", "-y", ...args]);
const tone = (hz: number, s: number) => ["-f", "lavfi", "-i", `sine=frequency=${hz}:duration=${s}`];
const hush = (s: number) => ["-f", "lavfi", "-i", `anullsrc=r=44100:cl=mono:d=${s}`];
const line = join(dir, "line.wav"), theme = join(dir, "theme.wav");
run([...tone(220, 0.9), ...hush(0.45), ...tone(180, 1.3), ...hush(0.2), ...tone(300, 0.4), "-filter_complex", "[0][1][2][3][4]concat=n=5:v=0:a=1,volume=0.3", line]);
run([...tone(110, 12), "-ac", "2", "-ar", "48000", theme]);

describe("a title card that is spoken (ADR 0052)", () => {
  test("the card lasts as long as the line and half a second more, in whole frames", () => {
    expect(cardTiming(3.5, []).seconds).toBe(4);
    expect(cardTiming(3.25, []).seconds).toBeCloseTo(113 / 30, 6);   // 3.75 s is 112.5 frames: the next whole one
  });

  test("the name appears after the longest pause inside the line, not at a breath, the start or the laugh", () => {
    const pauses = [{ start: 0, end: 0.3 }, { start: 0.9, end: 1.35 }, { start: 1.8, end: 1.97 }, { start: 2.65, end: 2.85 }];
    expect(cardTiming(3.25, pauses).titleAt).toBe(1.35);
    expect(cardTiming(3.25, [{ start: 2.7, end: 3.25 }]).titleAt).toBe(1.14);   // no pause inside: about a third in
  });

  test("--name-at wins, and one outside the line is refused in words", () => {
    expect(cardTiming(3.25, [{ start: 0.9, end: 1.35 }], 2).titleAt).toBe(2);
    expect(() => cardTiming(3.25, [], 9)).toThrow("--name-at 9: the line is 3.25 s long");
  });

  test("a real file: its pause is found, and the name is timed to the word after it", () => {
    const { seconds, pauses } = pausesOf("ffmpeg", line);
    expect(seconds).toBeCloseTo(3.25, 1);
    const timing = cardTiming(seconds, pauses);
    expect(timing.titleAt).toBeGreaterThan(1.3);
    expect(timing.titleAt).toBeLessThan(1.42);
    expect(() => pausesOf("ffmpeg", join(dir, "none.wav"))).toThrow("not a sound ffmpeg can read");
  });

  test("the sound is as long as the card, at about -16 LUFS, never clipped, with the theme under the line and gone by the end", () => {
    const seconds = 4, mixed = join(dir, "mixed.wav"), alone = join(dir, "alone.wav");
    const graph = (music: boolean) => soundGraph({ line: 0, ...(music ? { music: 1, musicFrom: 2 } : {}), lineLufs: lufsOf("ffmpeg", line), seconds });
    expect(run(["-i", line, "-i", theme, "-filter_complex", graph(true), "-map", "[a]", mixed]).exitCode).toBe(0);
    expect(run(["-i", line, "-filter_complex", graph(false), "-map", "[a]", alone]).exitCode).toBe(0);

    const stats = (path: string, from = 0, to = seconds) => {
      const log = Bun.spawnSync(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", `atrim=${from}:${to},volumedetect`, "-f", "null", "-"]).stderr.toString();
      return { mean: Number(/mean_volume: (-?[\d.]+)/u.exec(log)?.[1]), max: Number(/max_volume: (-?[\d.]+)/u.exec(log)?.[1]), seconds: pausesOf("ffmpeg", path).seconds };
    };
    expect(stats(mixed).seconds).toBeCloseTo(seconds, 1);
    expect(stats(alone).seconds).toBeCloseTo(seconds, 1);
    expect(Math.abs(lufsOf("ffmpeg", alone) - -16)).toBeLessThan(2.5);   // the half second of silence after it pulls it down a little
    expect(stats(mixed).max).toBeLessThanOrEqual(-1.5);
    // In the line's own pause only the theme is heard: there with it, silent without it.
    expect(stats(mixed, 1.0, 1.3).mean).toBeGreaterThan(-45);
    expect(stats(alone, 1.0, 1.3).mean).toBeLessThan(-70);
    // And the theme has gone out with the picture.
    expect(stats(mixed, seconds - 0.04, seconds).mean).toBeLessThan(-50);
  });
});
