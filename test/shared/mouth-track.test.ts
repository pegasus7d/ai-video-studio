import { describe, expect, test } from "bun:test";
import { mouthAt, mouthTrack } from "@shared/mouth-track.ts";

/**
 * The lip-sync baseline (plan 07 §4.3): mouth openness in four levels from the
 * narration's loudness, one value a frame, closed wherever the `stt` timings say no
 * word is being spoken. Pure, so it is measured without a browser or a model.
 */
const RATE = 24_000;
const FPS = 30;
const frameMs = 1000 / FPS;

/** A voiced-ish sound: a 140 Hz buzz with three harmonics, at `amp`, between two times. */
function voice(totalMs: number, spans: ReadonlyArray<[number, number, number?]>): Float32Array {
  const pcm = new Float32Array(Math.round((totalMs / 1000) * RATE));
  for (const [from, to, amp = 0.5] of spans) {
    for (let i = Math.round((from / 1000) * RATE); i < Math.round((to / 1000) * RATE); i++) {
      const t = i / RATE;
      pcm[i] = amp * (0.6 * Math.sin(2 * Math.PI * 140 * t) + 0.3 * Math.sin(2 * Math.PI * 280 * t) + 0.1 * Math.sin(2 * Math.PI * 420 * t));
    }
  }
  return pcm;
}

describe("mouthTrack", () => {
  test("silence is closed", () => {
    const track = mouthTrack({ pcm: new Float32Array(RATE), sampleRate: RATE, fps: FPS });
    expect(track).toEqual([[0, 0]]);
  });

  test("a 200 ms word opens within one frame of its start, and closes after it", () => {
    const pcm = voice(1000, [[400, 600]]);
    const track = mouthTrack({ pcm, sampleRate: RATE, fps: FPS, words: [{ startMs: 400, endMs: 600 }] });
    const opened = track.find(([, level]) => level > 0);
    expect(opened).toBeDefined();
    expect(Math.abs(opened![0] - 400)).toBeLessThanOrEqual(frameMs);
    expect(mouthAt(track, 300)).toBe(0);
    expect(mouthAt(track, 500)).toBeGreaterThan(0);
    expect(mouthAt(track, 600 + 2 * frameMs)).toBe(0);
  });

  test("loud audio between words is closed: the timings say nobody is speaking", () => {
    const pcm = voice(1000, [[0, 1000]]);
    const track = mouthTrack({ pcm, sampleRate: RATE, fps: FPS, words: [{ startMs: 100, endMs: 300 }, { startMs: 700, endMs: 900 }] });
    expect(mouthAt(track, 500)).toBe(0);
    expect(mouthAt(track, 200)).toBeGreaterThan(0);
    expect(mouthAt(track, 800)).toBeGreaterThan(0);
  });

  test("louder is wider: four levels, ordered by loudness", () => {
    const pcm = voice(1200, [[0, 300, 0.05], [300, 600, 0.2], [600, 900, 0.6]]);
    const track = mouthTrack({ pcm, sampleRate: RATE, fps: FPS });
    const [quiet, mid, loud] = [150, 450, 750].map((t) => mouthAt(track, t));
    expect(quiet).toBeGreaterThan(0);
    expect(mid!).toBeGreaterThan(quiet!);
    expect(loud).toBe(3);
    expect(mouthAt(track, 1100)).toBe(0);
  });

  test("a track is change points: no two neighbours hold the same level", () => {
    const pcm = voice(2000, [[200, 800], [1100, 1600]]);
    const track = mouthTrack({ pcm, sampleRate: RATE, fps: FPS });
    for (let i = 1; i < track.length; i++) expect(track[i]![1]).not.toBe(track[i - 1]![1]);
    expect(track[0]![0]).toBe(0);
  });
});
