import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadEpisode, saveEpisode, shotIndex } from "@shared/episode.ts";
import { episodeFromTables } from "@shared/episode-tables.ts";
import { applyEpisodeOps, changeEpisode } from "@shared/episode-ops.ts";
import { planProblems } from "@shared/episode-check.ts";

const dir = mkdtempSync(join(tmpdir(), "episode-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const read = () => episodeFromTables("ep-1", "vikram-betaal", "test/fixtures/episode");

describe("the plan's own tables become an episode (ADR 0056)", () => {
  const { episode } = read();
  const scene = (n: number) => episode.scenes.find((s) => s.n === n)!;

  test("scenes in order, with their part of the film; the hook and the intro are not scenes", () => {
    expect(episode.title).toBe("आधी रात का वचन");
    expect(episode.scenes.map((s) => [s.n, s.part])).toEqual([[7, "story"], [12, "riddle"], [13, "answer"]]);
    expect(scene(7)).toMatchObject({ name: "The truth", place: "wedding chamber, night", mood: "quiet, slow", who: ["Madansena", "husband"], bed: ["night-forest", "low string note"] });
    expect(episode.hook).toEqual({ scene: 7, shots: ["02", "03"] });
  });
  test("a shot: its kind, picture, move, voice, feeling, line, seconds and sounds", () => {
    expect(scene(7).shots[0]).toEqual({ id: "01", kind: "STILL", picture: "chamber-corner", moves: "slow push, she sits in the corner", seconds: 3, sounds: ["owl-hoot", "anklet"], keys: [] });
    expect(scene(7).shots[1]).toMatchObject({ kind: "TALK", voice: "Jon", emotion: "happy", intensity: 1, line: "डरो मत, मदनसेना।" });
  });
  test("a word in bold is a key word, and is not said with its stars", () => {
    expect(scene(7).shots[2]).toMatchObject({ line: "मैंने एक वचन दिया है।", keys: ["वचन"] });
  });
  test("who speaks in which voice is read from the scene's heading", () => {
    expect(episode.people).toMatchObject({ Madansena: { voice: "Asha" }, Samudradatta: { voice: "Jon" }, Betaal: { voice: "Bob" } });
  });
  test("the older table, with a name and a feeling in one cell, is read too", () => {
    expect(scene(12).shots[0]).toMatchObject({ id: "01", kind: "TALK", picture: "betaal-face", voice: "Bob", emotion: "happy", intensity: 2, line: "बता राजा, सबसे बड़ा कौन?" });
  });
  test("a feeling that is not one of the seven is said, not guessed", () => {
    const at = join(dir, "bad"); mkdirSync(at);
    writeFileSync(join(at, "SCENE-2.md"), "# x\n\nBetaal (Bob).\n\n| # | Kind | Picture → what moves | Voice | Line | Secs | Sound effects |\n|---|---|---|---|---|---|---|\n| 01 | TALK | betaal-face → grins | Bob teasing 2 | अरे! |  |  |\n");
    const { episode: e, problems } = episodeFromTables("x", "vikram-betaal", at);
    expect(problems.join()).toMatch(/scene 2, shot 01.*teasing.*laughing, angry, whispering/u);
    expect(e.scenes[0]!.shots[0]!.emotion).toBeUndefined();
  });
  test("kept as a file and read back the same", () => {
    saveEpisode(episode, dir);
    expect(loadEpisode("ep-1", dir)).toEqual(episode);
  });
});

test("a shot's number does not move when one is put in before it, or its picture would be painted again", () => {
  expect([shotIndex("04"), shotIndex("04a"), shotIndex("05")]).toEqual([40, 41, 50]);
});

describe("one vocabulary for the chat, the hand and the command line", () => {
  const { episode } = read();
  const after = (...ops: Parameters<typeof applyEpisodeOps>[1]) => { const r = applyEpisodeOps(episode, ops); if (!r.ok) throw new Error(r.message); return r.episode; };

  test("a line, a feeling and a sound are changed on one shot only", () => {
    const e = after({ op: "shot", scene: 7, shot: "02", set: { line: "मत डरो।", emotion: "sad", sounds: ["owl-hoot"] } });
    expect(e.scenes[0]!.shots[1]).toMatchObject({ line: "मत डरो।", emotion: "sad", sounds: ["owl-hoot"], voice: "Jon" });
    expect(e.scenes[0]!.shots[0]).toEqual(episode.scenes[0]!.shots[0]!);
  });
  test("null takes a thing away", () => {
    expect(after({ op: "shot", scene: 7, shot: "02", set: { emotion: null } }).scenes[0]!.shots[1]!.emotion).toBeUndefined();
  });
  test("a shot is put after another, and the others keep their ids", () => {
    const e = after({ op: "add-shot", scene: 7, after: "02", shot: { kind: "STILL", picture: "chamber-corner", moves: "slow pan", seconds: 2 } });
    expect(e.scenes[0]!.shots.map((s) => s.id)).toEqual(["01", "02", "02a", "03", "04"]);
  });
  test("scenes are added, changed and removed", () => {
    expect(after({ op: "add-scene", n: 8, name: "The thief", place: "a road" }).scenes.map((s) => s.n)).toEqual([7, 8, 12, 13]);
    expect(after({ op: "scene", scene: 7, set: { mood: "warm" } }).scenes[0]!.mood).toBe("warm");
    expect(after({ op: "remove-scene", scene: 12 }).scenes.map((s) => s.n)).toEqual([7, 13]);
  });
  test("a wrong change is refused with a reason, and keeps nothing", () => {
    expect(applyEpisodeOps(episode, [{ op: "shot", scene: 9, shot: "01", set: { line: "x" } }])).toEqual({ ok: false, message: "there is no scene 9; the scenes are 7, 12, 13" });
    expect(applyEpisodeOps(episode, [{ op: "remove-shot", scene: 7, shot: "77" }])).toMatchObject({ ok: false });
    expect(applyEpisodeOps(episode, [{ op: "shot", scene: 7, shot: "02", set: { voice: "Nobody" } }])).toMatchObject({ ok: false, message: expect.stringContaining("Nobody is not a voice") });
    expect(applyEpisodeOps(episode, [{ op: "remove-scene", scene: 7 }])).toMatchObject({ ok: false, message: expect.stringContaining("hook") });
  });
  test("changeEpisode writes the file, or leaves it as it was", () => {
    const root = join(dir, "w"); saveEpisode(episode, root);
    expect(changeEpisode("ep-1", [{ op: "shot", scene: 7, shot: "02", set: { line: "अब।" } }], root)).toMatchObject({ ok: true, described: ["scene 7, shot 02: line = अब।"] });
    expect(loadEpisode("ep-1", root).scenes[0]!.shots[1]!.line).toBe("अब।");
    expect(changeEpisode("ep-1", [{ op: "remove-shot", scene: 7, shot: "77" }], root).ok).toBe(false);
    expect(changeEpisode("ep-1", [{ op: "nonsense" }], root).ok).toBe(false);
    expect(changeEpisode("../x", [], root).ok).toBe(false);
  });
});

describe("what is wrong with a scene before anything is recorded or painted", () => {
  const { episode } = read();
  const pictures = { "chamber-corner": "a", "samudradatta-face": "b", "madansena-face": "c", "betaal-face": "d" };
  const said = (e = episode, p: Record<string, string> = pictures) => planProblems(e, e.scenes[0]!, p);
  const change = (set: Record<string, unknown>, shot = "03") => { const r = applyEpisodeOps(episode, [{ op: "shot", scene: 7, shot, set }]); if (!r.ok) throw new Error(r.message); return r.episode; };

  test("a picture nobody has looked at is held back, until it is approved", () => {
    expect(said().filter((p) => p.level === "stop").map((p) => p.what).join("\n")).toMatch(/madansena-face.*not been looked at/u);
    const ok = applyEpisodeOps(episode, Object.entries(pictures).map(([picture, hash]) => ({ op: "approve" as const, picture, hash })));
    expect(ok.ok && said(ok.episode).filter((p) => p.level === "stop")).toEqual([]);
    // The same name with other bytes is a new picture.
    expect(ok.ok && said(ok.episode, { ...pictures, "madansena-face": "z" }).filter((p) => p.level === "stop").length).toBe(1);
  });
  test("a picture that is not there", () => { expect(said(episode, {}).map((p) => p.what).join("\n")).toMatch(/shot 01.*no picture called chamber-corner/u); });
  test("a line that will run over 4 s, by its words", () => {
    expect(said(change({ line: "मैंने उसको बहुत साल पहले एक दिन शाम को बाग में यह वचन दिया था कि मैं ज़रूर आऊँगी।" })).map((p) => p.what).join("\n")).toMatch(/shot 03.*about \d\.\d s/u);
  });
  test("a key word first in its line, a full stop inside a line, and a key word that is not in it", () => {
    expect(said(change({ line: "वचन दिया है मैंने।" })).map((p) => p.what).join("\n")).toMatch(/वचन.*later in the line/u);
    expect(said(change({ line: "चुप रह। वचन है।" })).map((p) => p.what).join("\n")).toMatch(/full stop inside/u);
    expect(said(change({ line: "हाँ, दिया है।" })).map((p) => p.what).join("\n")).toMatch(/वचन is not in the line/u);
  });
});
