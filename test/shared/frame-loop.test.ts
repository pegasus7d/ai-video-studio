import { describe, expect, test } from "bun:test";
import { renderFrames, type FrameSink, type FrameSource } from "@shared/frame-loop.ts";

/**
 * Seek, screenshot, repeat — the whole of a browser render, with the browser
 * behind an interface so it can be tested without one.
 *
 * The loop is where determinism is won or lost. A video is a function of the
 * timeline's time, so frame n is the page at exactly n/fps seconds; anything that
 * depends on when the screenshot happened, or on the order frames were asked for,
 * makes the same render come out differently twice.
 */
const fake = (): FrameSource & { seeks: number[]; shots: number } => {
  const seeks: number[] = [];
  return {
    seeks, shots: 0,
    async seek(seconds: number) { seeks.push(seconds); },
    async shot() { this.shots += 1; return new Uint8Array([this.shots]); },
  };
};

const sink = (): FrameSink & { frames: Uint8Array[]; ended: boolean } => ({
  frames: [], ended: false,
  async write(bytes: Uint8Array) { this.frames.push(bytes); },
  async end() { this.ended = true; },
});

describe("renderFrames", () => {
  test("renders exactly as many frames as the duration and rate call for", async () => {
    const src = fake();
    const out = sink();
    await renderFrames({ source: src, sink: out, durationMs: 1000, fps: 30 });
    expect(out.frames).toHaveLength(30);
  });

  test("the first frame is time zero and the last is before the end, not past it", async () => {
    // Frame n shows [n/fps, (n+1)/fps). Seeking to the duration itself would render
    // one frame of whatever comes after the video.
    const src = fake();
    await renderFrames({ source: src, sink: sink(), durationMs: 1000, fps: 10 });
    expect(src.seeks[0]).toBe(0);
    expect(src.seeks.at(-1)).toBeCloseTo(0.9, 6);
  });

  test("seeks in order, so a page that caches the previous frame is not fighting it", async () => {
    const src = fake();
    await renderFrames({ source: src, sink: sink(), durationMs: 500, fps: 10 });
    expect(src.seeks).toEqual([...src.seeks].sort((a, b) => a - b));
  });

  test("a fractional duration still yields whole frames", async () => {
    const src = fake();
    const out = sink();
    await renderFrames({ source: src, sink: out, durationMs: 1050, fps: 30 });
    expect(out.frames).toHaveLength(32);
  });

  test("closes the sink, because ffmpeg writes nothing until its input ends", async () => {
    const out = sink();
    await renderFrames({ source: fake(), sink: out, durationMs: 100, fps: 10 });
    expect(out.ended).toBe(true);
  });

  test("reports progress by frame, since a render is minutes and silence reads as a hang", async () => {
    const seen: Array<{ frame: number; total: number }> = [];
    await renderFrames({
      source: fake(), sink: sink(), durationMs: 1000, fps: 10,
      onProgress: (frame, total) => seen.push({ frame, total }),
    });
    expect(seen.at(-1)).toEqual({ frame: 10, total: 10 });
  });

  test("a zero-length timeline renders nothing rather than one stray frame", async () => {
    const out = sink();
    await renderFrames({ source: fake(), sink: out, durationMs: 0, fps: 30 });
    expect(out.frames).toHaveLength(0);
    expect(out.ended).toBe(true);
  });

  test("stops when asked, so a cancelled run does not keep screenshotting", async () => {
    const stop = new AbortController();
    const out = sink();
    const src = fake();
    const slow: FrameSource = {
      seek: src.seek.bind(src),
      shot: async () => { if (src.shots === 3) stop.abort(); return src.shot(); },
    };
    await renderFrames({
      source: slow, sink: out, durationMs: 10_000, fps: 30, signal: stop.signal,
    });
    expect(out.frames.length).toBeLessThan(10);
  });
});
