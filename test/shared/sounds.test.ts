import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { listen, soundProblem } from "@shared/sound-check.ts";
import { cuesOf, loadLibrary } from "@shared/sounds.ts";

const dir = mkdtempSync(join(tmpdir(), "avs-sounds-"));
afterAll(() => { rmSync(dir, { recursive: true }); });
const cues = (yaml: string) => { writeFileSync(join(dir, "sounds.yaml"), yaml); return cuesOf(dir); };

describe("the library", () => {
  const library = loadLibrary();

  test("has the six picked sounds, each with whose it is", () => {
    expect(Object.keys(library)).toEqual(expect.arrayContaining(["footsteps-dry-leaves", "night-forest", "night-wind-trees", "owl-hoot", "sword-draw", "torch-fire"]));
    for (const s of Object.values(library)) expect(s.source).toMatch(/^https:\/\//u);
  });

  test("every file in it passes the checks a made sound has to", async () => {
    const { path } = await resolveFfmpeg();
    for (const [name, s] of Object.entries(library)) expect([name, soundProblem(await listen(path, s.path), s)]).toEqual([name, undefined]);
  }, 30_000);

  test("a licence other than CC0 does not get in", () => {
    writeFileSync(join(dir, "library.yaml"), "x: { file: x.flac, what: w, title: t, by: b, source: 'https://a.b/c', licence: CC-BY-4.0 }");
    expect(() => loadLibrary(dir)).toThrow(/CC0-1\.0/u);
  });
});

describe("sounds.yaml", () => {
  test("no file, no sounds", () => {
    expect(cuesOf(tmpdir())).toEqual([]);
    expect(cuesOf("")).toEqual([]);
  });

  test("shots are counted from 1, and a range is one sound", () => {
    expect(cues("- { shot: 2, sound: owl-hoot, at: 1.5, gainDb: -3 }\n- { shot: 1-4, sound: night-forest }")).toMatchObject([
      { key: "sfx-owl-hoot", first: 1, last: 1, atMs: 1500, gainDb: -3 }, { key: "sfx-night-forest", first: 0, last: 3, atMs: 0, ask: { loops: true } }]);
  });

  test("a made sound has one key wherever it is used, and another for another take", () => {
    const [a, b, c] = cues("- { shot: 1, make: a thick rope snapping, hits: 1 }\n- { shot: 9, at: 2, gainDb: 3, make: a thick rope snapping, hits: 1 }\n- { shot: 1, make: a thick rope snapping, hits: 1, take: 2 }");
    expect(a!.key).toMatch(/^sfx-a-thick-rope-snapping-[0-9a-f]{8}$/u);
    expect(b!.key).toBe(a!.key);
    expect(c!.key).not.toBe(a!.key);
  });

  test("what is wrong is said, with the line it is on and what to write", () => {
    expect(() => cues("- { shot: 1, sound: owl-hoot }\n- { shot: 1, sound: owl-hot }")).toThrow(/sound 2: "owl-hot" is not in the library \(it has .*owl-hoot.*make:/u);
    expect(() => cues("- { shot: 1, sound: constructor }")).toThrow(/not in the library/u);
    expect(() => cues("- { shot: 0, sound: owl-hoot }")).toThrow(/sound 1: shot/u);
    expect(() => cues("- { shot: 1 }")).toThrow(/either "sound"/u);
    expect(() => cues("- { shot: 1, sound: owl-hoot, hits: 2 }")).toThrow(/go with "make"/u);
    expect(() => cues("- { shot: 1-3, sound: owl-hoot }")).toThrow(/has one shot/u);
    expect(() => cues("- { shot: 3-1, sound: night-forest }")).toThrow(/backwards/u);
    expect(() => cues("shot: 1")).toThrow(/a list/u);
  });
});
