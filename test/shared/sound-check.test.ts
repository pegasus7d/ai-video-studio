import { describe, expect, test } from "bun:test";
import { CHECK_HZ, measure, soundProblem } from "@shared/sound-check.ts";

/** Bursts of a tone at the given seconds, over a quiet hiss. */
function clip(seconds: number, bursts: readonly number[], o: { hz?: number; level?: number; hiss?: number; burstS?: number } = {}): Float32Array {
  const { hz = 800, level = 0.5, hiss = 0.0005, burstS = 0.15 } = o;
  let noise = 7;
  return Float32Array.from({ length: seconds * CHECK_HZ }, (_, i) => {
    noise = (noise * 16_807) % 2_147_483_647;
    const t = i / CHECK_HZ;
    const tone = bursts.some((b) => t >= b && t < b + burstS) ? level * Math.sin(2 * Math.PI * hz * t) : 0;
    return Math.max(-1, Math.min(1, tone + hiss * (noise / 1_073_741_824 - 1)));
  });
}
const once = (pcm: Float32Array, hits?: number) => soundProblem(measure(pcm), { loops: false, hits });

describe("the checks every made sound goes through", () => {
  test("things heard are counted, each once", () => {
    expect(measure(clip(3, [1])).events).toBe(1);
    expect(measure(clip(6, [0.5, 2, 4])).events).toBe(3);
    expect(measure(clip(6, [0.5, 2, 4])).heardMs).toBeCloseTo(4150, -2);
  });

  test("an owl that hoots three times is not one that hoots twice", () => {
    expect(once(clip(6, [0.5, 2, 4]), 2)).toMatch(/3 times, not 2/u);
    expect(once(clip(6, [0.5, 2]), 2)).toBeUndefined();
    expect(once(clip(6, [0.5, 2, 4]))).toBeUndefined();
  });

  test("many quick ones run together, so their count is only about right", () => {
    const steps = clip(8, [0.2, 1.2, 2.2, 3.2, 4.2, 5.2, 6.2, 7.2]);
    expect(once(steps, 7)).toBeUndefined();
    expect(once(steps, 30)).toMatch(/not 30/u);
  });

  test("silence is empty, and so is a rumble nobody would call the sound", () => {
    expect(once(clip(3, [], { hiss: 0 }))).toMatch(/empty/u);
    expect(once(clip(3, [0], { hz: 30, level: 0.05, burstS: 3 }))).toMatch(/empty/u);
  });

  test("one steady noise is not something that happens; under a shot it is fine", () => {
    const hiss = clip(5, [], { hiss: 0.2 });
    expect(once(hiss)).toMatch(/nothing in it stands out/u);
    expect(soundProblem(measure(hiss), { loops: true })).toBeUndefined();
  });

  test("a wave cut flat is distorted", () => {
    expect(once(clip(3, [1], { level: 3 }))).toMatch(/distorted/u);
  });

  test("a loop that goes silent half way is not one", () => {
    expect(soundProblem(measure(clip(10, [0], { burstS: 4, hiss: 0 })), { loops: true })).toMatch(/stops after 4/u);
  });
});
