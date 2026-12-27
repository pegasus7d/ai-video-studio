import { describe, expect, test } from "bun:test";
import { loadFormat } from "@core/config/load.ts";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { atClipRate, defaultFormat, formatForClip } from "@shared/footage-format.ts";

/**
 * V4 (owner, S14): a footage film's format follows its clips — a 16:9 clip makes a
 * `long` film, a phone held upright a `short` — unless the person asked for one.
 */
describe("the format a footage film gets", () => {
  test("by the first clip's shape as seen: landscape and square are long, portrait is short", () => {
    expect(formatForClip({ width: 1920, height: 1080 })).toBe("long");
    expect(formatForClip({ width: 1080, height: 1080 })).toBe("long");
    expect(formatForClip({ width: 1080, height: 1920 })).toBe("short");
  });

  test("an asked-for format wins; `auto` and nothing follow the clips; no clips keeps the old default", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fmt-"));
    mkdirSync(join(dir, "video"));
    const { path: ffmpeg } = await resolveFfmpeg();
    await runOrThrow(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "color=black:s=320x180:r=10:d=0.3", "-pix_fmt", "yuv420p", join(dir, "video", "a.mp4")]);
    expect(await defaultFormat(dir, "short", "demo")).toBe("short");
    expect(await defaultFormat(dir, "auto", "long")).toBe("long");
    expect(await defaultFormat(dir, undefined, "demo")).toBe("long");
    const empty = mkdtempSync(join(tmpdir(), "fmt-"));
    expect(await defaultFormat(empty, undefined, "demo")).toBe("demo");
    expect(await defaultFormat(empty, "auto", "long")).toBe("long");
  });

  test("an upright phone clip makes a short", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fmt-"));
    mkdirSync(join(dir, "video"));
    const { path: ffmpeg } = await resolveFfmpeg();
    await runOrThrow(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "color=black:s=180x320:r=10:d=0.3", "-pix_fmt", "yuv420p", join(dir, "video", "a.mp4")]);
    expect(await defaultFormat(dir, undefined, "demo")).toBe("short");
  });
});

describe("the frame rate a footage film gets", () => {
  const rateOf = async (...rates: string[]) => {
    const dir = mkdtempSync(join(tmpdir(), "fmt-"));
    mkdirSync(join(dir, "video"));
    const { path: ffmpeg } = await resolveFfmpeg();
    await Promise.all(rates.map((r, i) => runOrThrow(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", `color=black:s=64x64:r=${r}:d=1`, "-pix_fmt", "yuv420p", join(dir, "video", `${i}.mp4`)])));
    return (await atClipRate(await loadFormat("formats/short.yaml"), dir)).canvas.fps;
  };

  // Two 24 fps clips on the 30 fps canvas took 5.5 min of a 7 min render to invent the frames between.
  test("is its clips' own, when they agree on one; every frame is then a real one", async () => {
    expect(await rateOf("24", "24")).toBe(24);
    expect(await rateOf("30000/1001")).toBe(30);
  });

  test("is the format's when they disagree, run faster than it, or there are none", async () => {
    expect(await rateOf("24", "30")).toBe(30);
    expect(await rateOf("60")).toBe(30);
    expect(await rateOf("10")).toBe(30);
    expect(await rateOf()).toBe(30);
  });
});
