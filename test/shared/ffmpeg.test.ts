import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TimelineV1, type TimelineV1 as Timeline } from "@core/timeline.ts";
import { runCommand, runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { buildAss } from "@shared/ass.ts";
import { buildRenderArgs } from "@shared/ffmpeg.ts";
import { kenBurnsPair } from "@shared/kenburns.ts";
import { solidPng } from "@shared/png.ts";
import { silentWav } from "@shared/wav.ts";

const dir = mkdtempSync(join(tmpdir(), "avs-render-"));
const FFMPEG = await resolveFfmpeg();
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const W = 640, H = 360, FPS = 24, SHOT_MS = 1000;

function fixture(): { timeline: Timeline; assetPaths: Map<string, string>; assPath: string } {
  const assetPaths = new Map<string, string>();
  for (const [i, id] of ["img-1", "img-2"].entries()) {
    const p = join(dir, `${id}.png`);
    writeFileSync(p, solidPng(W, H, { r: 40 + i * 100, g: 60, b: 160 - i * 100 }));
    assetPaths.set(id, p);
  }
  const nar = join(dir, "nar.wav");
  writeFileSync(nar, silentWav({ durationMs: SHOT_MS * 2, sampleRate: 24_000, channels: 1 }));
  assetPaths.set("nar-1", nar);

  const cues = [
    { text: "First shot", startMs: 0, endMs: SHOT_MS },
    { text: "Second shot", startMs: SHOT_MS, endMs: SHOT_MS * 2 },
  ];
  const assPath = join(dir, "captions.ass");
  writeFileSync(assPath, buildAss(cues));

  const timeline = TimelineV1.parse({
    version: 1,
    canvas: { width: W, height: H, fps: FPS },
    assets: { "img-1": "img-1.png", "img-2": "img-2.png", "nar-1": "nar.wav" },
    segments: [{
      id: "seg-1", kind: "body", startMs: 0, durationMs: SHOT_MS * 2,
      shots: [0, 1].map((i) => ({
        id: `s${i}`, assetId: `img-${i + 1}`, startMs: i * SHOT_MS, durationMs: SHOT_MS,
        ...kenBurnsPair({ seed: i }),
      })),
      captions: cues,
    }],
    audio: [{ id: "a1", assetId: "nar-1", role: "narration", startMs: 0, gainDb: 0 }],
  });

  return { timeline, assetPaths, assPath };
}

const probe = (file: string, entries: string) => {
  const p = Bun.spawnSync(["ffprobe", "-v", "error", "-show_entries", entries,
    "-of", "default=noprint_wrappers=1:nokey=1", file]);
  return p.stdout.toString().trim();
};

describe("buildRenderArgs", () => {
  test("throws when a shot references an asset with no path", () => {
    const { timeline } = fixture();
    expect(() => buildRenderArgs({
      timeline, assetPaths: new Map(), assPath: undefined, outPath: "x.mp4",
    })).toThrow(/no path for asset/);
  });

  test("always emits yuv420p, which players outside ffmpeg require", () => {
    const { timeline, assetPaths } = fixture();
    const args = buildRenderArgs({ timeline, assetPaths, assPath: undefined, outPath: "x.mp4" });
    expect(args).toContain("yuv420p");
  });

  test("omits the subtitles filter when there is no ass file", () => {
    const { timeline, assetPaths } = fixture();
    const args = buildRenderArgs({ timeline, assetPaths, assPath: undefined, outPath: "x.mp4" });
    expect(args.join(" ")).not.toContain("subtitles=");
  });
});

describe("a bed under the narration", () => {
  test("is ducked by the voice in this renderer too", () => {
    const { timeline, assetPaths } = fixture();
    const withBed = { ...timeline, audio: [...timeline.audio, { id: "bed", assetId: "nar-1", role: "music" as const, startMs: 0, gainDb: -17 }] };
    expect(buildRenderArgs({ timeline: withBed, assetPaths, assPath: undefined, outPath: "x.mp4" }).join(" ")).toContain("sidechaincompress");
  });
});

describe("a real render", () => {
  test("ffmpeg accepts the filter graph and writes a playable mp4", async () => {
    const { timeline, assetPaths, assPath: ass } = fixture();
    const assPath = FFMPEG.hasLibass ? ass : undefined;
    const outPath = join(dir, "out.mp4");
    const args = buildRenderArgs({ timeline, assetPaths, assPath, outPath, crf: 28, preset: "ultrafast" });

    const res = await runCommand(FFMPEG.path, args, { timeoutMs: 120_000 });
    expect(res.code).toBe(0);
    expect(statSync(outPath).size).toBeGreaterThan(1000);
  }, 180_000);

  test("the output has the canvas dimensions, h264 video and aac audio", () => {
    const outPath = join(dir, "out.mp4");
    expect(probe(outPath, "stream=codec_name")).toBe("h264\naac");
    expect(probe(outPath, "stream=width,height").split("\n").slice(0, 2)).toEqual([String(W), String(H)]);
    expect(probe(outPath, "stream=pix_fmt").split("\n")[0]).toBe("yuv420p");
  });

  test("its duration is the sum of the shots", () => {
    const seconds = Number(probe(join(dir, "out.mp4"), "format=duration"));
    expect(seconds).toBeCloseTo((SHOT_MS * 2) / 1000, 1);
  });

  test.skipIf(!FFMPEG.hasLibass)("captions were burned in — frames differ from the same render without them", async () => {
    const { timeline, assetPaths } = fixture();
    const bare = join(dir, "bare.mp4");
    await runOrThrow(FFMPEG.path, buildRenderArgs({
      timeline, assetPaths, assPath: undefined, outPath: bare, crf: 28, preset: "ultrafast",
    }), { timeoutMs: 120_000 });
    expect(statSync(bare).size).not.toBe(statSync(join(dir, "out.mp4")).size);
  }, 180_000);
});
