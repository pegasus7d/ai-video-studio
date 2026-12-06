import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { silentWav } from "@shared/wav.ts";
import { solidPng } from "@shared/png.ts";

const dir = mkdtempSync(join(tmpdir(), "avs-media-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Validate with ffprobe rather than re-reading our own header arithmetic back. */
function probe(file: string, entries: string): string {
  const p = Bun.spawnSync([
    "ffprobe", "-v", "error", "-show_entries", entries,
    "-of", "default=noprint_wrappers=1:nokey=1", file,
  ]);
  if (p.exitCode !== 0) throw new Error(`ffprobe failed: ${p.stderr.toString()}`);
  return p.stdout.toString().trim();
}

const write = (name: string, bytes: Uint8Array) => {
  const path = join(dir, name);
  writeFileSync(path, bytes);
  return path;
};

describe("silentWav", () => {
  test("ffprobe reads it as pcm_s16le with the requested rate and channels", () => {
    const path = write("a.wav", silentWav({ durationMs: 1500, sampleRate: 24_000, channels: 1 }));
    expect(probe(path, "stream=codec_name,sample_rate,channels")).toBe("pcm_s16le\n24000\n1");
  });

  test("duration matches what was asked for", () => {
    const path = write("b.wav", silentWav({ durationMs: 2000, sampleRate: 16_000, channels: 1 }));
    expect(Number(probe(path, "format=duration"))).toBeCloseTo(2.0, 2);
  });

  test("a stereo file is twice the data size of mono at the same rate", () => {
    const mono = silentWav({ durationMs: 1000, sampleRate: 8000, channels: 1 });
    const stereo = silentWav({ durationMs: 1000, sampleRate: 8000, channels: 2 });
    expect(stereo.length - 44).toBe((mono.length - 44) * 2);
  });
});

describe("solidPng", () => {
  test("ffprobe reads it as a png of the requested size", () => {
    const path = write("c.png", solidPng(1920, 1080, { r: 10, g: 20, b: 30 }));
    expect(probe(path, "stream=codec_name,width,height")).toBe("png\n1920\n1080");
  });

  test("ffmpeg decodes the pixels we asked for", () => {
    const path = write("d.png", solidPng(2, 2, { r: 255, g: 0, b: 128 }));
    const p = Bun.spawnSync(["ffmpeg", "-v", "error", "-i", path, "-f", "rawvideo",
      "-pix_fmt", "rgb24", "-"]);
    expect(p.exitCode).toBe(0);
    expect([...p.stdout.slice(0, 3)]).toEqual([255, 0, 128]);
  });

  test("is deterministic — the same request yields identical bytes", () => {
    expect(solidPng(64, 64, { r: 1, g: 2, b: 3 })).toEqual(solidPng(64, 64, { r: 1, g: 2, b: 3 }));
  });

  test("rejects non-integer or non-positive dimensions", () => {
    expect(() => solidPng(0, 10, { r: 0, g: 0, b: 0 })).toThrow(RangeError);
    expect(() => solidPng(10.5, 10, { r: 0, g: 0, b: 0 })).toThrow(RangeError);
  });
});
