import { describe, expect, test } from "bun:test";
import { keysFor, matchImage, type SuppliedImage } from "@shared/image-match.ts";

const img = (path: string): SuppliedImage => ({ path, keys: keysFor(path) });
const SUPPLIED = [img("01-peter-parker.png"), img("02-mj.png"), img("03-bernthal.png")];

describe("keysFor", () => {
  test("strips an ordering prefix and the extension", () => {
    expect(keysFor("03-bernthal.png")).toEqual(["bernthal"]);
  });

  test("a multi-word name matches on each word and on the whole", () => {
    expect(keysFor("01-peter-parker.png")).toEqual(["peter", "parker", "peter parker"]);
  });

  test("ignores very short fragments that would match everything", () => {
    expect(keysFor("04-a-of-the.png")).toEqual([]);
  });
});

describe("matchImage", () => {
  test("a beat naming a person uses that person's photograph", () => {
    expect(matchImage("Peter lives anonymously in the city.", SUPPLIED)?.path)
      .toBe("01-peter-parker.png");
  });

  test("a beat about a place is left to be generated", () => {
    expect(matchImage("Rain falls on an empty street at night.", SUPPLIED)).toBeUndefined();
  });

  test("the longest matching name wins, so a full name beats a first name", () => {
    expect(matchImage("Peter Parker walks home.", [img("01-peter.png"), img("02-peter-parker.png")])?.path)
      .toBe("02-peter-parker.png");
  });

  test("matching is case-insensitive and ignores punctuation", () => {
    expect(matchImage("PETER, alone.", SUPPLIED)?.path).toBe("01-peter-parker.png");
  });

  test("a name inside a longer word does not count", () => {
    // "mj" must not match "majestic".
    expect(matchImage("A majestic skyline.", SUPPLIED)).toBeUndefined();
  });

  test("nothing supplied means everything is generated", () => {
    expect(matchImage("Peter Parker walks home.", [])).toBeUndefined();
  });
});

describe("absolute vs bare paths", () => {
  test("keysFor works on a full path, not just a filename", () => {
    // hybrid hands local/folder absolute paths; its own matcher returns bare names.
    // Mixing the two produced ".../images/Users/.../images/punisher.jpg".
    expect(keysFor("/a/b/images/03-punisher.jpg")).toEqual(["punisher"]);
  });
});
