import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attachedSeries, nameOf } from "@api/attached-series.ts";
import { writeFixtureSync } from "@api/fixture-dir.ts";
import { applyBrief } from "@cli/apply-brief.ts";
import { withFixtureImages } from "@cli/fixture-assets.ts";
import { loadProfile } from "@core/config/load.ts";
import { loadSeries } from "@shared/series.ts";

/** Pictures sent with a message become the bible of that one film. The picture model is a stand-in that answers as told. */
const dir = mkdtempSync(join(tmpdir(), "attached-series-"));
const from = (f: string) => join("series/juno-and-pim", f);
const girl = { what: "character", kind: "girl", look: "a girl with two orange buns", layout: "" };
const boy = { what: "character", kind: "boy", look: "a boy in a yellow hoodie", layout: "" };
const hall = { what: "place", kind: "soft-play hall", look: "a hall with a pit of foam cubes", layout: "the platform is on the left, the pit is on the right" };
let answers: object[] = [];
let names: string[] = [];
let asked: Array<{ prompt?: string; images?: string[] }> = [];
const fake = Bun.serve({ port: 0, fetch: async (req) => {
  const path = new URL(req.url).pathname;
  if (path === "/api/tags") return Response.json({ models: [{ name: "qwen3-vl:8b" }] });
  if (req.method !== "POST") return Response.json({ version: "fake" });
  const body = await req.json() as { prompt?: string; images?: string[] };
  if (body.images === undefined) return Response.json({});
  if (body.images.length === 0) return Response.json({ response: JSON.stringify({ named: names.shift() }) });
  asked.push(body);
  return Response.json({ response: JSON.stringify(answers.shift()) });
} });
const was = process.env["OLLAMA_HOST"];
beforeEach(() => { process.env["OLLAMA_HOST"] = `http://127.0.0.1:${fake.port}`; asked = []; });
afterAll(() => { fake.stop(true); rmSync(dir, { recursive: true, force: true }); if (was === undefined) delete process.env["OLLAMA_HOST"]; else process.env["OLLAMA_HOST"] = was; });
const STORY = "Juno jumps into the foam pit and Pim cheers";

describe("attachedSeries", () => {
  test("two characters and a place: a bible the shot planner can load, beside the pictures", async () => {
    names = ["someone", "someone", "somewhere"]; answers = [girl, boy, hall];
    const r = await attachedSeries([from("juno.jpg"), from("pim.jpg"), from("play-park.jpg")], STORY);
    if (!r.ok) throw new Error(r.reason);
    expect(r.said).toBe("Juno and Pim in play park");
    expect(asked).toHaveLength(3);
    expect(asked[2]!.prompt).toContain("Leave out every person");
    const fixture = join(dir, "run");
    writeFixtureSync(fixture, { topic: STORY, series: r.bible });
    mkdirSync(join(fixture, "images"));
    for (const f of ["juno.jpg", "pim.jpg", "play-park.jpg"]) copyFileSync(from(f), join(fixture, "images", f));
    const s = loadSeries(fixture);
    expect(Object.keys(s.characters)).toEqual(["Juno", "Pim"]);
    expect(s.characters["Juno"]).toMatchObject({ kind: "girl", look: girl.look, picture: join(fixture, "images/juno.jpg") });
    expect(s.places["play-park"]).toMatchObject({ what: "soft-play hall", layout: hall.layout });
  });
  test("no place, or nobody: refused, saying what to attach", async () => {
    names = ["someone"]; answers = [girl];
    expect(await attachedSeries([from("juno.jpg")], STORY)).toEqual({ ok: false, reason: expect.stringContaining("picture of the place") });
    names = ["somewhere"]; answers = [hall];
    expect(await attachedSeries([from("play-park.jpg")], STORY)).toEqual({ ok: false, reason: expect.stringContaining("picture of a character") });
  });
  test("the file's name settles it: a place with children in it is a place, a hero in a street is a character", async () => {
    names = ["someone", "somewhere"]; answers = [{ ...hall, kind: "girl" }, { ...girl, kind: "a soft-play hall" }];
    const r = await attachedSeries([from("juno.jpg"), from("play-park.jpg")], STORY);
    expect(r).toMatchObject({ ok: true, said: "Juno in play park" });
  });
  test("a name that says nothing leaves it to the picture", async () => {
    const [a, b] = [join(dir, "img-1.jpg"), join(dir, "img-2.jpg")];
    copyFileSync(from("juno.jpg"), a); copyFileSync(from("play-park.jpg"), b);
    names = ["unclear", "unclear"]; answers = [girl, hall];
    expect(await attachedSeries([a, b], STORY)).toMatchObject({ ok: true, said: "Img 1 in img 2" });
  });
  test("two pictures of one name are refused before either is looked at", async () => {
    const png = join(dir, "juno.png");
    copyFileSync(from("juno.jpg"), png);
    expect(await attachedSeries([from("juno.jpg"), png], STORY)).toMatchObject({ ok: false, reason: expect.stringContaining("Juno") });
    expect(asked).toHaveLength(0);
  });
  test("a character is called what the story calls it", () => {
    expect(nameOf("juno", STORY)).toBe("Juno");
    expect(nameOf("captain-pim", "one day CAPTAIN-Pim ran")).toBe("CAPTAIN-Pim");
    expect(nameOf("captain-pim", "a story")).toBe("Captain Pim");
  });
});

describe("a run that brought its own series", () => {
  const fixture = (n: string, extra: object) => { const d = join(dir, n); writeFixtureSync(d, { topic: "t", ...extra }); return d; };
  test("its shots are planned from it, at the quality asked for, on a first run and on a redo", async () => {
    const d = fixture("own", { series: "id: x\n", quality: "preview" });
    for (const apply of [applyBrief.bind(undefined), undefined]) {
      const p = await loadProfile("profiles/animated-3d.yaml");
      if (apply === undefined) withFixtureImages(p.providers, d); else expect(apply(p, { images: 0, fixtureDir: d }).join()).toContain("attached to this run");
      expect(p.providers["ollama/h3-shots"]).toMatchObject({ series: d });
      expect(p.providers["sdcpp/minimax-h3"]).toMatchObject({ quality: "preview" });
    }
  });
  test("a run with none keeps the profile's, and other profiles are untouched", async () => {
    const p = await loadProfile("profiles/animated-3d.yaml");
    applyBrief(p, { images: 0, fixtureDir: fixture("none", {}) });
    expect(p.providers["ollama/h3-shots"]).toEqual({ series: "juno-and-pim" });
    expect(p.providers["sdcpp/minimax-h3"]).toMatchObject({ quality: "final" });
    const other = await loadProfile("profiles/hybrid-fast.yaml");
    applyBrief(other, { images: 0, fixtureDir: fixture("other", { series: "id: x\n", quality: "preview" }) });
    expect(other).toEqual(await loadProfile("profiles/hybrid-fast.yaml"));
  });
  test("an unknown quality is refused, not painted", async () => {
    const d = fixture("bad", {}); writeFileSync(join(d, "quality.txt"), "huge");
    const p = await loadProfile("profiles/animated-3d.yaml");
    expect(() => applyBrief(p, { images: 0, fixtureDir: d })).toThrow("quality.txt");
  });
});
