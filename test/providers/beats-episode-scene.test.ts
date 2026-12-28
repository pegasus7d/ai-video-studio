import { afterAll, describe, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import provider from "@providers/beats/episode-scene.ts";
import { sceneBrief } from "@shared/episode-scene.ts";
import { episodeFromTables } from "@shared/episode-tables.ts";
import { BeatsOut } from "@stages/beats/schema.ts";

const dir = mkdtempSync(join(tmpdir(), "scene-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const pictures = Object.fromEntries(["chamber-corner", "samudradatta-face", "madansena-face"].map((n) => { const p = join(dir, `${n}.png`); writeFileSync(p, n); return [n, p]; }));
const { episode } = episodeFromTables("ep-1", "vikram-betaal", "test/fixtures/episode");
const ctx = { artifactsDir: join(dir, "art"), request: { language: "hi" }, report: () => {} } as never;
const run = async (body: string) => {
  for await (const r of provider.run([{ unitId: "beats-0000", input: { body }, inputHash: "h", seed: 0 }], {}, ctx)) return r;
  throw new Error("nothing came");
};

describe("episode/scene: a shot table becomes the film's shots, with no model", () => {
  test("a still, two talking shots with their feeling and key words, and an act", async () => {
    const r = await run(sceneBrief(episode, 7, pictures));
    if (!r.ok) throw new Error(r.error);
    const { beats } = BeatsOut.parse(r.out);
    expect(beats.map((b) => b.index)).toEqual([10, 20, 30, 40]);
    expect(beats[0]!.shot).toMatchObject({ still: true, seconds: 3, talk: {} });
    expect(beats[1]).toMatchObject({ text: "डरो मत, मदनसेना।", shot: { talk: { who: "Samudradatta", voice: "Jon", emotion: "happy", intensity: 1 } } });
    expect(beats[2]!.shot!.talk).toMatchObject({ who: "Madansena", voice: "Asha", keys: ["वचन"] });
    expect(beats[3]!.shot).toMatchObject({ seconds: 4, talk: {} });
    // H3 opens on the picture itself.
    expect(beats[1]!.shot!.start).toBe(beats[1]!.shot!.refs[0]!);
    expect(beats[1]!.shot!.prompt).toContain("exactly as in <Picture 1>");
    expect(beats[1]!.shot!.prompt).toContain("[Hindi] डरो मत, मदनसेना।");
    expect(beats[1]!.shot!.prompt).toContain("happy");
    expect(beats[3]!.shot!.prompt).toContain("No dialogue.");
  });
  test("a talking shot is painted with the speaker's approved close-up beside it, unless it is that close-up", async () => {
    const face = resolve("series/vikram-betaal/samudradatta-face.png"), mine = join(dir, "copy.png");
    copyFileSync(face, mine);
    const refs = async (picture: string) => { const r = await run(sceneBrief(episode, 7, { ...pictures, "samudradatta-face": picture })); if (!r.ok) throw new Error(r.error); return BeatsOut.parse(r.out).beats.map((b) => b.shot!.refs.length); };
    expect(await refs(pictures["samudradatta-face"]!)).toEqual([1, 2, 2, 1]);
    expect(await refs(mine)).toEqual([1, 1, 2, 1]);
  });
  test("the brief changes with a picture's bytes, and not with where the picture is kept", () => {
    const one = sceneBrief(episode, 7, pictures);
    writeFileSync(join(dir, "other.png"), "samudradatta-face");
    expect(sceneBrief(episode, 7, { ...pictures, "samudradatta-face": join(dir, "other.png") }, { paths: false })).toBe(sceneBrief(episode, 7, pictures, { paths: false }));
    writeFileSync(join(dir, "new.png"), "another face");
    expect(sceneBrief(episode, 7, { ...pictures, "samudradatta-face": join(dir, "new.png") })).not.toBe(one);
  });
  test("a story that is not a scene is refused in words", async () => {
    expect(await run("Once upon a time")).toMatchObject({ ok: false, error: expect.stringContaining("avs episode") });
  });
});
