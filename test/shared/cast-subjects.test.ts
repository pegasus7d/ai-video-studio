import { describe, expect, test } from "bun:test";
import { castSubjects, checkSetting, plateOf, type CastItem } from "@shared/cast-subjects.ts";
import { SubjectLibrary } from "@shared/subject-library.ts";

/**
 * Which shots get a 3D subject, and the picture behind it (ADR 0033). The image model must
 * not draw the animal a second time, and in a film with a cast animal no shot may be left
 * for it to draw a different one.
 */
const clips = { move: { action: "Move", frames: 24, loopable: true } };
const { assets } = SubjectLibrary.parse({ assets: [
  { id: "wolf", file: "wolf.glb", licence: "CC0-1.0", source: "https://x.org", tags: ["wolf", "wolves"], clips },
  { id: "husky", file: "husky.glb", licence: "CC0-1.0", source: "https://x.org", tags: ["dog", "wolf"], clips },
] });
const item = (line: number, asset: string, setting = line === 1 ? "a snowy pine forest at dusk, wide shot" : `a snowy pine forest at dusk, view ${line}`): CastItem =>
  ({ line, asset, action: "move", camera: "side", placement: "center", scale: 0.5, travel: "none", setting });
const never = async (): Promise<undefined> => { throw new Error("asked again"); };

describe("the setting is the place without the animal", () => {
  test("a place passes; an animal, a tag, a body part or a person does not", () => {
    for (const ok of ["a snowy pine forest at dusk, wide shot", "a sheer cliff face at dawn, low angle"]) expect(checkSetting(ok, "line", assets)).toBeUndefined();
    for (const bad of ["a wolf in a snowy forest at dusk", "an owl on a branch at dusk, close-up", "wide wings over a snowy forest at dusk", "a man in a snowy pine forest"]) {
      expect(checkSetting(bad, "line", assets)).toContain("only the place");
    }
  });
  test("it is still one photograph", () => {
    expect(checkSetting("a forest and then a frozen lake at dusk", "line", assets)).toContain("two pictures");
  });
  test("the plate asks for the place and no animals", () => {
    expect(plateOf("a frozen lake at dusk.")).toBe("a frozen lake at dusk, empty scene, no animals");
  });
});

describe("castSubjects", () => {
  const pictures = ["a wolf running in snow", "a wolf by a lake", "a flying crow above a field"];
  const lines = ["The wolf ran.", "It rested.", "A crow watched."];

  test("rows are matched by line number, never by position", async () => {
    const out = await castSubjects({ lines, pictures, assets, animals: true }, [item(2, "wolf", "a frozen lake at dusk, low angle"), item(1, "wolf"), item(3, "none")], never);
    expect(out[0]).toMatchObject({ setting: "a snowy pine forest at dusk, wide shot", subject: { asset: "wolf" } });
    expect(out[1]).toMatchObject({ setting: "a frozen lake at dusk, low angle", subject: { asset: "wolf" } });
  });

  test("another animal the library lacks keeps its own picture", async () => {
    const out = await castSubjects({ lines, pictures, assets, animals: true }, [item(1, "wolf"), item(2, "wolf"), item(3, "none")], never);
    expect(out[2]).toEqual({});
  });

  test("an uncast line in an animal film gets the place alone: the image model may not draw its own version", async () => {
    const out = await castSubjects({ lines, pictures: ["a wolf running", "all of us are strong", "a crow"], assets, animals: true }, [item(1, "wolf"), item(2, "none"), item(3, "none")], never);
    expect(out[1]).toEqual({ setting: "a snowy pine forest at dusk, view 2" });
  });

  test("nothing cast: every picture is what it was", async () => {
    expect(await castSubjects({ lines, pictures, assets, animals: true }, [1, 2, 3].map((n) => item(n, "none")), never)).toEqual([{}, {}, {}]);
  });

  test("one model per kind of animal: a look-alike becomes the one most shots use", async () => {
    const out = await castSubjects({ lines, pictures: ["a wolf", "a wolf", "a wolf"], assets, animals: true }, [item(1, "husky"), item(2, "wolf"), item(3, "wolf")], never);
    expect(out.map((o) => o.subject?.asset)).toEqual(["wolf", "wolf", "wolf"]);
  });

  test("a missing row or a setting that names the animal is asked again with the reason", async () => {
    const asked: Array<[number, string]> = [];
    const out = await castSubjects({ lines, pictures, assets, animals: true }, [item(1, "wolf", "a wolf in the snow at dusk"), item(3, "none")], async (i, why) => {
      asked.push([i, why]);
      return item(i + 1, "wolf", `a quiet ridge at dawn number ${i}`);
    });
    expect(asked.map(([i]) => i)).toEqual([0, 1]);
    expect(asked[0]![1]).toContain("only the place");
    expect(out[0]!.setting).toBe("a quiet ridge at dawn number 0");
  });

  test("still wrong after asking again: a neighbour's place is used, and with none at all the shot keeps its picture", async () => {
    const bad = async (i: number) => item(i + 1, "wolf", "the wolf again in the snow");
    const some = await castSubjects({ lines, pictures, assets, animals: true }, [item(1, "wolf", "the wolf in deep snow"), item(2, "wolf"), item(3, "none")], bad);
    expect(some[0]).toMatchObject({ setting: "a snowy pine forest at dusk, view 2", subject: { asset: "wolf" } });
    const none = await castSubjects({ lines: ["a"], pictures: ["a wolf"], assets, animals: true }, [item(1, "wolf", "the wolf in deep snow")], bad);
    expect(none).toEqual([{}]);
  });

  test("a shot whose own picture shows the cast animal, or a part of one, is cast even when the row says none", async () => {
    const out = await castSubjects({ lines: ["a", "b", "c"], pictures: ["a wolf running", "the wolf looks down in fear", "paws in deep snow"], assets, animals: true },
      [item(1, "wolf"), item(2, "none", "a deep valley at noon, wide shot"), item(3, "none", "a narrow snowy path at dusk, low angle")], never);
    expect(out.map((o) => o.subject?.asset)).toEqual(["wolf", "wolf", "wolf"]);
    expect(out[1]!.setting).toBe("a deep valley at noon, wide shot");
  });

  test("a place already used keeps its place and gets another view, without asking: a model asked again says the same", async () => {
    const film = { lines: ["a", "b", "c", "d"], pictures: ["a wolf", "a wolf", "a wolf", "a wolf"], assets, animals: true };
    const same = "A bare ridge, early light, wide shot.";
    const out = await castSubjects(film, [1, 2, 3, 4].map((n) => item(n, "wolf", same)), never);
    const places = out.map((o) => o.setting!);
    expect(places[0]).toBe(same);
    expect(new Set(places).size).toBe(4);
    for (const p of places.slice(1)) {
      expect(p.startsWith("A bare ridge, ")).toBe(true);
      expect(p).not.toContain("early light"); // one light, not two
      expect(checkSetting(p, "line", assets)).toBeUndefined();
    }
  });

  test("another view drops a time of day named with the place itself", async () => {
    const film = { lines: ["a", "b"], pictures: ["a wolf", "a wolf"], assets, animals: true };
    const same = "a bare ridge at sunrise, wide shot";
    const out = await castSubjects(film, [item(1, "wolf", same), item(2, "wolf", same)], never);
    expect(out[1]!.setting).toBe("a bare ridge, at dusk with long shadows, low angle");
  });
});
