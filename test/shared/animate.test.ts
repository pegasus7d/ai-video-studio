import { describe, expect, test } from "bun:test";
import { EditOp, foldLog } from "@core/edits.ts";
import { Profile } from "@core/config/profile.schema.ts";
import { animatedBeats, animateSaid, clipFit, fillArgs, MINUTES_PER_SHOT, motionPrompt } from "@shared/animate.ts";

/**
 * Image-to-video is controllable (owner decision): `off | hero | all`, hero the default —
 * the opening shot of each film plus any shot the person marks.
 */
describe("the animate level", () => {
  test("a profile that says nothing animates the hero", () => {
    expect(Profile.parse({ id: "x", route: { image: ["mock/image"] } }).animate).toBe("hero");
  });

  test("a profile may say off, hero or all, and nothing else", () => {
    expect(Profile.parse({ id: "x", route: {}, animate: "all" }).animate).toBe("all");
    expect(() => Profile.parse({ id: "x", route: {}, animate: "some" })).toThrow();
  });
});

describe("the animate op", () => {
  test("marks one shot, and unmarks it", () => {
    expect(EditOp.parse({ op: "animate", shot: "shot-0002" })).toEqual({ op: "animate", shot: "shot-0002", on: true });
    expect(foldLog([{ op: "animate", shot: "shot-0002", on: true }]).shots["shot-0002"]).toEqual({ animate: true });
    expect(foldLog([{ op: "animate", shot: "shot-0000", on: false }]).shots["shot-0000"]).toEqual({ animate: false });
  });

  test("a cut shot is not animated by a later mark", () => {
    const e = foldLog([{ op: "cut", shot: "shot-0001" }, { op: "animate", shot: "shot-0001", on: true }]);
    expect(e.shots["shot-0001"]).toEqual({ cut: true });
  });
});

describe("which beats move", () => {
  const beats = [0, 1, 2, 3];
  const cases: Array<[string, "off" | "hero" | "all", Record<string, { animate?: boolean; cut?: true }>, number[]]> = [
    ["off: none", "off", {}, []],
    ["hero: the opening", "hero", {}, [0]],
    ["all: every one", "all", {}, [0, 1, 2, 3]],
    ["hero plus a marked shot", "hero", { "shot-0002": { animate: true } }, [0, 2]],
    ["a mark wins over off", "off", { "shot-0003": { animate: true } }, [3]],
    ["an unmarked hero stays still", "hero", { "shot-0000": { animate: false } }, []],
    ["all minus an unmarked shot", "all", { "shot-0001": { animate: false } }, [0, 2, 3]],
    ["the opening is the first shot not cut", "hero", { "shot-0000": { cut: true } }, [1]],
    ["a cut shot never moves", "all", { "shot-0002": { cut: true } }, [0, 1, 3]],
  ];
  for (const [name, level, shots, want] of cases) {
    test(name, () => expect(animatedBeats(beats, level, shots)).toEqual(want));
  }
});

describe("fitting the clip to its shot", () => {
  test("a clip at least as long as the shot plays at speed, trimmed", () => {
    expect(clipFit(6000, 5000)).toEqual({ rate: 1, durationMs: 5000 });
  });
  test("a shorter clip is slowed to fill, no slower than a quarter", () => {
    expect(clipFit(5000, 10_000)).toEqual({ rate: 0.5, durationMs: 10_000 });
    expect(clipFit(2000, 20_000)).toEqual({ rate: 0.25, durationMs: 8000 });
  });

  test("ffmpeg trims a clip longer than the target", () => {
    const a = fillArgs({ src: "in.mp4", out: "o.mp4", clipMs: 5000, targetMs: 4000 });
    expect(a.join(" ")).toContain("-t 4.000");
    expect(a.join(" ")).not.toContain("reverse");
  });
  test("ffmpeg loops forward and back, ending on the still, when the target is up to twice the clip", () => {
    const a = fillArgs({ src: "in.mp4", out: "o.mp4", clipMs: 5000, targetMs: 9000 }).join(" ");
    expect(a).toContain("reverse");
    expect(a).not.toContain("tpad");
  });
  test("ffmpeg loops once then holds the still for a longer target", () => {
    const a = fillArgs({ src: "in.mp4", out: "o.mp4", clipMs: 5000, targetMs: 14_000 }).join(" ");
    expect(a).toContain("reverse");
    expect(a).toContain("tpad=stop_mode=clone:stop_duration=4.000");
    expect(a).toContain("-t 14.000");
  });
});

describe("the motion prompt", () => {
  test("describes the picture, then asks only for gentle motion that keeps it", () => {
    const p = motionPrompt("a lighthouse on a cliff at dusk.");
    expect(p).toBe("a lighthouse on a cliff at dusk. Everything in the picture stays in place. " +
      "Slow, steady camera push-in. Same scene throughout, no new objects.");
  });
  test("is the same for every picture apart from the description: no events, no topic words", () => {
    const tail = (s: string) => motionPrompt(s).slice(s.length);
    expect(tail("a rocket on its pad")).toBe(tail("a bowl of soup"));
  });
});

describe("saying what was chosen", () => {
  test("names the level and an estimated extra time", () => {
    expect(animateSaid("off")).toBe("animation off — stills with camera motion");
    expect(animateSaid("hero")).toMatch(/^animating the opening shot — about \+\d+ min \(estimate\)$/u);
    // Measured: 442 s for a 49-frame (2.04 s) 480p clip, ~3.7 min a clip-second with load.
    expect(MINUTES_PER_SHOT).toBe(8);
    expect(animateSaid("hero")).toContain("+8 min");
    expect(animateSaid("all", 6)).toContain("+48 min");
    expect(animateSaid("all", 6)).toMatch(/^animating all 6 shots — about \+\d+ min \(estimate\)$/u);
    expect(animateSaid("all")).toMatch(/^animating every shot — about \+\d+ min a shot \(estimate\)$/u);
  });
});
