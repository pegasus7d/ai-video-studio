import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { defaultFormat, formatForClip } from "@shared/footage-format.ts";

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
