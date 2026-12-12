import { describe, expect, test } from "bun:test";
import { EditOp, foldLog } from "@core/edits.ts";
import { Profile } from "@core/config/profile.schema.ts";
import { animateCount, animatedBeats, animateSaid, CLIP_FRAMES, clipOwners, clipSeconds, MINUTES_PER_SHOT, motionPrompt, SLOW_AFTER_MS } from "@shared/animate.ts";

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

describe("one clip per picture (i2v #8)", () => {
  const pics = (keys: string[]) => keys.map((key, index) => ({ index, key }));
  test("shots reusing a picture reuse its clip: each animated beat maps to the first beat with its picture", () => {
    expect([...clipOwners(pics(["a", "b", "a", "c"]), [0, 1, 2, 3])]).toEqual([[0, 0], [1, 1], [2, 0], [3, 3]]);
  });
  test("a chosen beat brings the beats after it that hold the same picture, so they merge into one shot", () => {
    expect([...clipOwners(pics(["a", "a", "a", "b"]), [0])]).toEqual([[0, 0], [1, 0], [2, 0]]);
  });
  test("a beat not chosen stays still, even when its picture has a clip elsewhere", () => {
    expect([...clipOwners(pics(["a", "b", "a"]), [0])]).toEqual([[0, 0]]);
  });
  test("a shot longer than ~3 s gets the slow loop", () => {
    expect(SLOW_AFTER_MS).toBe(3000);
  });
});

describe("the motion prompt", () => {
  test("describes the picture, then asks for a locked camera and nothing new", () => {
    const p = motionPrompt("a lighthouse on a cliff at dusk.");
    expect(p).toBe("a lighthouse on a cliff at dusk. The main subject stays in place. " +
      "Static camera, locked-off tripod shot. Same scene throughout, no new objects.");
  });
  test("locks the camera: no push-in, no pan (the shot's own move is drawn on the clip, i2v #8)", () => {
    expect(motionPrompt("x")).not.toMatch(/push-in|pan|zoom/u);
  });
  test("the image prompt's event never reaches the clip: an 'as it ...' clause and event verbs are cut (run b-loop real run)", () => {
    const style = "cinematic still, muted colour grade, shallow depth of field, natural light";
    const p = motionPrompt(`A close-up of a rocket on a launchpad with flames and smoke erupting from the base as it lifts off violently.. ${style}`, style);
    expect(p).toBe("A close-up of a rocket on a launchpad with flames and smoke erupting from the base. The main subject stays in place. " +
      "Static camera, locked-off tripod shot. Same scene throughout, no new objects.");
  });
  test("event verbs are cut where they start, leaving the subject and its ambient motion", () => {
    const cases: Array<[string, string]> = [
      ["A rocket launches into the sky, trailing smoke", "A rocket"],
      ["A knight on a horse, banners waving, while they ride into battle", "A knight on a horse, banners waving"],
      ["Waves crash on a cliff; a gull takes off from the rocks", "Waves crash on a cliff"],
      ["A tower collapses in a cloud of dust", "A tower"],
      ["A man walks away from a burning car", "A man"],
      ["Steam rises from a cup of tea", "Steam rises from a cup of tea"],
    ];
    for (const [image, kept] of cases) expect(motionPrompt(image)).toStartWith(`${kept}. The main subject`);
  });
  test("the image look is stripped by its source (the beat's recorded style), and never a double full stop", () => {
    expect(motionPrompt("a harbour at dawn. moody film look", "moody film look")).toStartWith("a harbour at dawn. The main");
    expect(motionPrompt("a harbour at dawn...")).not.toContain("..");
    // A style the beat did not record is not guessed at.
    expect(motionPrompt("a harbour at dawn. moody film look")).toStartWith("a harbour at dawn. moody film look. The main");
  });
  test("is the same for every picture apart from the description: no events, no topic words", () => {
    const tail = (s: string) => motionPrompt(s).slice(s.length);
    expect(tail("a rocket on its pad")).toBe(tail("a bowl of soup"));
  });
});

describe("saying what was chosen", () => {
  test("never promises animation the machine cannot make: a missing sd-cli or model says so instead", () => {
    const said = animateSaid("all", 6, "no sd-cli at /x/sd-cli");
    expect(said).not.toContain("animating");
    expect(said).toBe("animation unavailable (no sd-cli at /x/sd-cli; see avs doctor) — stills with camera motion");
    expect(animateSaid("off", undefined, "no sd-cli")).toBe("animation off — stills with camera motion");
  });

  test("names the level and an estimated extra time", () => {
    expect(animateSaid("off")).toBe("animation off — stills with camera motion");
    expect(animateSaid("hero")).toMatch(/^animating the opening shot — about \+\d+ min \(estimate\)$/u);
    // Measured: 442 s for a 49-frame (2.04 s) 480p clip.
    expect(MINUTES_PER_SHOT).toBe(8);
    expect(animateSaid("hero")).toContain("+8 min");
    expect(animateSaid("all", 6)).toContain("+48 min");
    // One clip per picture, and only a picture with something that moves on its own (ADR 0030).
    expect(animateSaid("all", 6)).toBe("animating up to 6 pictures (only those with something that moves on its own) — about +48 min at most (estimate)");
    expect(animateSaid("all")).toMatch(/^animating every picture with something that moves on its own — about \+\d+ min a picture \(estimate\)$/u);
  });
  test("once the pictures are checked, the estimate counts only those that will animate", () => {
    expect(animateCount(3, 4)).toBe("animating 3 of 4 pictures — about +24 min (estimate)");
    expect(animateCount(0, 2)).toBe("animating 0 of 2 pictures — stills with camera motion");
  });
});

describe("what a clip costs (ADR 0029: measured 49 frames 442 s, 97 frames 1212 s)", () => {
  test("is the measured time at the measured lengths, not linear in length", () => {
    expect(clipSeconds(49)).toBe(442);
    expect(clipSeconds(97)).toBe(1212);
    expect(clipSeconds(97)).toBeGreaterThan(2 * clipSeconds(49));
  });
  test("interpolates between them, and never goes below the shortest measured clip", () => {
    expect(clipSeconds(73)).toBe(827);
    expect(clipSeconds(25)).toBe(442);
  });
  test("the default clip is 2 s: the estimate a shot is that clip's time, rounded up", () => {
    expect(CLIP_FRAMES).toBe(49);
    expect(MINUTES_PER_SHOT).toBe(Math.ceil(clipSeconds(CLIP_FRAMES) / 60));
  });
});
