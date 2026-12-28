import { afterAll, describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { castOf, castProblem, setCast } from "@shared/cast.ts";
import { castSaid } from "@shared/cast-intent.ts";
import { loadSeries, narratorOf } from "@shared/series.ts";
import { restyle, styled, styleWords } from "@shared/voice-style.ts";
import { silentWav } from "@shared/wav.ts";

/** The cast: a voice per character, set once in the series bible and used by every film. */
const root = mkdtempSync(join(tmpdir(), "cast-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const id = "juno-and-pim";
const yaml = join(root, id, "series.yaml");
const fresh = () => { cpSync(`series/${id}`, join(root, id), { recursive: true }); return readFileSync(yaml, "utf8"); };
const row = (who: string) => castOf(loadSeries(id, root)).find((r) => r.who === who);

describe("setCast", () => {
  test("a Hindi voice is saved beside the English one, and every comment stays", () => {
    const before = fresh();
    expect(setCast(id, { who: "Pim", voice: "Vasant" }, root)).toEqual({ ok: true, says: "Pim now speaks as Vasant." });
    expect(row("Pim")?.voices).toEqual({ en: "af_sky", hi: "Vasant" });
    const after = readFileSync(yaml, "utf8");
    expect(after.split("\n").filter((l) => l.startsWith("#"))).toEqual(before.split("\n").filter((l) => l.startsWith("#")));
    expect(row("Juno")?.voices).toEqual({ en: "af_bella", hi: "Ishwari" });
  });
  test("a style is saved; an empty one takes it away", () => {
    fresh();
    expect(setCast(id, { who: "Pim", style: "eerie" }, root)).toMatchObject({ ok: true, says: "Pim's voice is now eerie." });
    expect(row("Pim")?.style).toBe("eerie");
    expect(setCast(id, { who: "Pim", style: "" }, root)).toMatchObject({ ok: true });
    expect(row("Pim")?.style).toBe("");
  });
  test("a character can have a voice of any tool that shows feeling, by its name", () => {
    fresh();
    for (const voice of ["Bob", "Arjun", "Asha"]) {
      expect(setCast(id, { who: "Pim", voice }, root)).toEqual({ ok: true, says: `Pim now speaks as ${voice}.` });
      expect(row("Pim")?.voices.hi).toBe(voice);
    }
  });
  test("everybody of Episodes 1 and 2 has the voice that was picked for them, and no two share one", () => {
    const series = loadSeries("vikram-betaal");
    expect(castOf(series).map((r) => [r.who, r.voices.hi])).toEqual([
      ["Vikram", "Arjun"], ["Betaal", "Bob"], ["Yogi", "Vasant"], ["Madansena", "Asha"], ["Samudradatta", "Jon"], ["Somdatt", "Sam"], ["Thief", "Omar"],
      ["Dhavala", "Jon"], ["Madhav", "Sam"], ["Sundari", "Ananya"], ["Devi", "Vaidehi"], ["Maa", "Malini"], ["Baba", "Anirban"], ["Narrator", undefined],
    ]);
    expect(castProblem(series, ["Vikram", "Betaal", "Yogi", "Madansena", "Samudradatta", "Somdatt", "Thief"], "hi")).toBeUndefined();
    expect(castProblem(series, ["Vikram", "Betaal", "Dhavala", "Madhav", "Sundari", "Devi", "Maa", "Baba"], "hi")).toBeUndefined();
  });
  test("a character's other pictures are found, change the bible's hash, and must be there", () => {
    const { characters } = loadSeries("vikram-betaal");
    expect(Object.fromEntries(Object.entries(characters).map(([who, c]) => [who, Object.keys(c.pictures ?? {})]))).toEqual({
      Vikram: [], Betaal: ["face", "hanging"], Yogi: [], Madansena: ["face", "garden"], Samudradatta: ["face"], Somdatt: ["face"], Thief: ["face"],
      Dhavala: [], Madhav: [], Sundari: [], Devi: [], Maa: [], Baba: [],
    });
    const before = fresh();
    const plain = loadSeries(id, root).hash;
    writeFileSync(yaml, before.replace("    picture: pim.jpg", "    picture: pim.jpg\n    pictures: { face: pim-face.jpg }"));
    expect(() => loadSeries(id, root)).toThrow("names a picture that is not there: pim-face.jpg");
    writeFileSync(join(root, id, "pim-face.jpg"), "one");
    const one = loadSeries(id, root);
    expect(one.characters["Pim"]?.pictures).toEqual({ face: join(root, id, "pim-face.jpg") });
    writeFileSync(join(root, id, "pim-face.jpg"), "two");
    expect(new Set([plain, one.hash, loadSeries(id, root).hash]).size).toBe(3);
  });
  test("the narrator has a row, and a voice of their own", () => {
    fresh();
    expect(row("Narrator")?.voices).toEqual({});
    expect(setCast(id, { who: "narrator", voice: "Anirban", style: "slow" }, root)).toMatchObject({ ok: true });
    expect(narratorOf(loadSeries(id, root), "hi")).toEqual({ voice: "Anirban", style: "slow" });
    expect(narratorOf(loadSeries(id, root), "en")).toEqual({ style: "slow" });
  });
  test("an unknown voice, character or series is refused in words, and nothing is written", () => {
    const before = fresh();
    expect(setCast(id, { who: "Pim", voice: "Kayal" }, root)).toEqual({ ok: false, says: "There is no voice called Kayal." });
    expect(setCast(id, { who: "Pim", voice: "af_nobody" }, root)).toEqual({ ok: false, says: "There is no voice called af_nobody." });
    expect(setCast(id, { who: "Betaal", voice: "Vasant" }, root)).toEqual({ ok: false, says: "There is nobody called Betaal in the cast. It has Juno, Pim and the narrator." });
    expect(setCast("../x", { who: "Pim", voice: "Vasant" }, root)).toMatchObject({ ok: false });
    expect(readFileSync(yaml, "utf8")).toBe(before);
  });
});

describe("castProblem", () => {
  const with_ = (edit: (s: string) => string) => { fresh(); writeFileSync(yaml, edit(readFileSync(yaml, "utf8"))); return loadSeries(id, root); };
  test("two voices, two characters: nothing wrong", () => {
    expect(castProblem(with_((s) => s), ["Juno", "Pim"], "hi")).toBeUndefined();
  });
  test("two characters with one voice are named, in one line", () => {
    expect(castProblem(with_((s) => s.replace("hi: Nakul", "hi: Ishwari")), ["Juno", "Pim"], "hi")).toBe("Juno and Pim have the same voice (Ishwari). Give one of them another in Cast.");
  });
  test("a character without a voice in this language is named; one who does not speak is not", () => {
    const s = with_((y) => y.replace("{ en: af_sky, hi: Nakul }", "af_sky"));
    expect(castProblem(s, ["Juno", "Pim"], "hi")).toBe("Pim has no Hindi voice. Choose one in Cast.");
    expect(castProblem(s, ["Juno"], "hi")).toBeUndefined();
  });
});

describe("a style is something you can hear", () => {
  test("the words that change a voice, plainly; other words are a note and change no sound", () => {
    expect(styleWords("very Eerie, a bit deeper please")).toBe("deep, very eerie");
    expect(styleWords("like an old friend")).toBe("");
  });
  test("restyle: more, less, and the opposite", () => {
    expect(restyle("", "eerie", "more")).toBe("eerie");
    expect(restyle("eerie", "eerie", "more")).toBe("very eerie");
    expect(restyle("deep, eerie", "high", "more")).toBe("eerie, high");
    expect(restyle("deep, eerie", "eerie", "less")).toBe("deep");
  });
  test("deep is lower at the same length; slow is longer", async () => {
    const rate = 24_000;
    const tone = Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * 200 * i) / rate) * 0.5);
    const crossings = (x: Float32Array) => x.reduce((n, v, i) => n + (i > 0 && x[i - 1]! < 0 && v >= 0 ? 1 : 0), 0);
    const deep = await styled(tone, rate, "deep");
    expect(Math.abs(deep.length / rate - 1)).toBeLessThan(0.06);
    expect(crossings(deep) / (deep.length / rate)).toBeLessThan(185);
    expect((await styled(tone, rate, "slow")).length).toBeGreaterThan(rate * 1.08);
    expect(await styled(tone, rate, "")).toBe(tone);
    expect(silentWav({ durationMs: 1, sampleRate: rate, channels: 1 }).length).toBeGreaterThan(44);
  });
});

describe("castSaid", () => {
  const names = ["Betaal", "Vikram", "Yogi"];
  const said = (t: string) => castSaid(t, names);
  test("the owner's own sentences", () => {
    expect(said("make Betaal's voice more eerie")).toEqual({ kind: "style", who: "Betaal", word: "eerie", how: "more" });
    expect(said("give the Yogi a deeper voice")).toEqual({ kind: "style", who: "Yogi", word: "deep", how: "more" });
    expect(said("Vikram uses Vasant")).toEqual({ kind: "voice", who: "Vikram", voice: "Vasant" });
  });
  test("other ways to say them", () => {
    expect(said("use Anirban for the narrator")).toEqual({ kind: "voice", who: "Narrator", voice: "Anirban" });
    expect(said("change vikram's voice to vasant.")).toEqual({ kind: "voice", who: "Vikram", voice: "Vasant" });
    expect(said("make Betaal sound less eerie")).toEqual({ kind: "style", who: "Betaal", word: "eerie", how: "less" });
    expect(said("make Betaal's voice slower")).toMatchObject({ word: "slow" });
  });
  test("a wish it cannot do, or a person who is not there, is answered and not guessed", () => {
    expect(said("make Betaal's voice angrier")).toMatchObject({ kind: "refused", says: expect.stringContaining("deep, high, eerie, slow or fast") });
    expect(said("change Vikram's voice to Batman")).toMatchObject({ kind: "refused", says: expect.stringContaining("no voice called Batman") });
    expect(said("make Rani's voice deeper")).toMatchObject({ kind: "refused", says: expect.stringContaining("nobody called Rani") });
  });
  test("everything else is left to the rest of the chat", () => {
    for (const t of ["make a film about Vikram", "use kokoro for the voice", "use 1 take", "make shot 2 slower", "Vikram uses the ladder", "give the film a calm voice", "make it's voice louder"]) expect(said(t)).toBeUndefined();
  });
});
