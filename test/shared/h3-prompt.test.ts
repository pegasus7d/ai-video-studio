import { describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { h3Frames, h3Prompt, type PlannedShot, shotProblem } from "@shared/h3-prompt.ts";
import { loadSeries } from "@shared/series.ts";

/** The brain's fields as an H3 prompt (ADR 0043): Fain's six sections, and what the prompt-v2 test taught. */
const series = loadSeries("juno-and-pim");
const jump: PlannedShot = {
  cast: ["Juno"], place: "play-park", opens: "Juno stands at the edge of the platform", action: "Juno bends her knees and jumps",
  ends: "Juno is in the air above the cubes", camera: "side view, the camera tilts up slowly", sounds: "a short whoosh", once: "Juno's jump",
};
const run: PlannedShot = { ...jump, cast: ["Juno", "Pim"], action: "Juno runs past Pim", ends: "Juno stands at the edge, Pim behind her", once: "" };

describe("an H3 prompt", () => {
  const { prompt, refs } = h3Prompt(series, jump);
  test("has the six sections, in order", () => {
    const heads = ["subject_definitions:", "summary:", "retention_analysis:", "detailed_description:", "overall_soundscape:", "non_diegetic_music:"];
    const at = heads.map((h) => prompt.indexOf(h));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
  test("numbers its pictures as it is given them: the cast, then the place", () => {
    expect(refs.map((r) => r.split("/").at(-1))).toEqual(["juno.jpg", "play-park.jpg"]);
    expect(prompt).toContain("<Subject 1> Juno, based on <Picture 1>: one small girl");
    expect(prompt).toContain("<Subject 2> The place, based on <Picture 2>: an indoor soft-play hall");
    expect(prompt).toContain("Ignore the two children in the picture");
  });
  test("says a character by its subject, every time", () => {
    const detail = prompt.slice(prompt.indexOf("detailed_description:"));
    expect(detail).toContain("<Subject 1> bends her knees and jumps");
    expect(detail).not.toMatch(/\bJuno\b/u);
  });
  test("ends the shot in words, and says the one big action happens once", () => {
    expect(prompt).toContain("The shot ends with this: <Subject 1> is in the air above the cubes.");
    expect(prompt).toContain("<Subject 1>'s jump happens exactly once in the whole video.");
    expect(h3Prompt(series, run).prompt).not.toContain("exactly once");
  });
  test("opens where the shot before ended, whatever the brain wrote, when they share the place and somebody", () => {
    const on = h3Prompt(series, jump, run);
    expect(on.prompt).toContain("It continues the shot before and opens with this: <Subject 1> stands at the edge, <Subject 2> behind her.");
    expect(on.refs).toHaveLength(3); // Pim is in that ending, so he is in this shot
    expect(h3Prompt(series, jump, { ...run, place: "elsewhere" }).prompt).toContain("The shot opens with this: <Subject 1> stands at the edge of the platform.");
    expect(h3Prompt(series, jump, { ...run, cast: ["Pim"], opens: "Pim waits", action: "Pim walks", ends: "Pim sits down" }).prompt).toContain("The shot opens with this:");
  });
  test("whoever a shot names is in it: H3 does not know a name it was given no picture for", () => {
    expect(h3Prompt(series, { ...jump, action: "Juno waves to Pim" }).refs).toHaveLength(3);
  });
  test("asks for no speech, no lettering and no music: the narrator, the captions and the bed are the studio's", () => {
    expect(prompt).toContain("No dialogue. No narration. No subtitles. No visible text.");
    expect(prompt.trimEnd()).toEndWith("non_diegetic_music:\nN/A");
    expect(prompt).toContain("There is only one girl in the scene.");
  });
});

describe("a shot the brain got wrong", () => {
  test("is named, so that it can be asked again", () => {
    expect(shotProblem(series, jump)).toBeUndefined();
    expect(shotProblem(series, { ...jump, cast: ["Ana"] })).toContain("Ana");
    expect(shotProblem(series, { ...jump, place: "moon" })).toContain("moon");
    expect(shotProblem(series, { ...jump, ends: " " })).toContain("ends");
    expect(shotProblem(series, { ...jump, action: 'Juno says "come on"' })).toContain("speech");
  });
});

describe("frames", () => {
  test("17k + 5 at 24 a second, never shorter than the shot nor than H3 can paint", () => {
    expect(h3Frames(7000)).toBe(175); // 168 wanted
    expect(h3Frames(7291)).toBe(175);
    expect(h3Frames(7300)).toBe(192);
    expect(h3Frames(500)).toBe(107);
    expect(() => h3Frames(16_000)).toThrow("15");
  });
});

describe("the series bible", () => {
  test("a picture that is not there, or an unknown series, is said by name", () => {
    expect(() => loadSeries("nobody")).toThrow("series/nobody");
    const dir = mkdtempSync(join(tmpdir(), "series-"));
    cpSync("series/juno-and-pim/series.yaml", join(dir, "juno-and-pim/series.yaml"));
    expect(() => loadSeries("juno-and-pim", dir)).toThrow("juno.jpg");
  });
  test("changing a picture changes the bible, so its shots are painted again", () => {
    const dir = mkdtempSync(join(tmpdir(), "series-"));
    cpSync("series/juno-and-pim", join(dir, "juno-and-pim"), { recursive: true });
    expect(loadSeries("juno-and-pim", dir).hash).toBe(series.hash);
    writeFileSync(join(dir, "juno-and-pim/juno.jpg"), "another face");
    expect(loadSeries("juno-and-pim", dir).hash).not.toBe(series.hash);
  });
});
