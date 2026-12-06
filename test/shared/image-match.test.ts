import { describe, expect, test } from "bun:test";
import {
  bestByEmbedding, keysFor, matchImage,
  type DescribedImage, type SuppliedImage,
} from "@shared/image-match.ts";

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

describe("not repeating the same photograph", () => {
  // The real failure this guards: a fourteen-shot run put peter-parker.jpg in three
  // shots at 0.66, 0.64 and 0.62, because every beat was scored on its own.
  const described = (path: string, description: string): DescribedImage =>
    ({ path, keys: keysFor(path), description });

  const PETER = described("peter.jpg", "Peter Parker");
  const MJ = described("mj.jpg", "MJ");

  /** Stands in for cosine: the score is read off a table, so the test fixes the inputs. */
  const scorer = (table: Record<string, number>) =>
    (_beat: ReadonlyArray<number>, v: ReadonlyArray<number>) => table[String(v[0])] ?? 0;

  const IMAGES = [
    { image: PETER, vector: [1] as ReadonlyArray<number> },
    { image: MJ, vector: [2] as ReadonlyArray<number> },
  ];
  const cosine = scorer({ "1": 0.70, "2": 0.66 });

  test("with no penalty the same image wins every time", () => {
    const used = new Map([["peter.jpg", 2]]);
    const hit = bestByEmbedding([0], IMAGES, cosine, 0.6, { used, reusePenalty: 0 });
    expect(hit?.image.path).toBe("peter.jpg");
  });

  test("a used image loses to a fresh one once the penalty bites", () => {
    // peter 0.70 - 0.05 = 0.65, below mj's untouched 0.66.
    const used = new Map([["peter.jpg", 1]]);
    const hit = bestByEmbedding([0], IMAGES, cosine, 0.6, { used, reusePenalty: 0.05 });
    expect(hit?.image.path).toBe("mj.jpg");
  });

  test("the threshold sees the penalised score, so a spent image is generated instead", () => {
    // Only peter is on offer; twice-used he scores 0.70 - 0.10 = 0.60, under the bar.
    const used = new Map([["peter.jpg", 2]]);
    const hit = bestByEmbedding([0], [IMAGES[0]!], cosine, 0.62, { used, reusePenalty: 0.05 });
    expect(hit).toBeUndefined();
  });

  test("the report can still show what the image really scored", () => {
    const used = new Map([["peter.jpg", 1]]);
    const hit = bestByEmbedding([0], [IMAGES[0]!], cosine, 0.6, { used, reusePenalty: 0.05 });
    expect(hit?.raw).toBeCloseTo(0.70);
    expect(hit?.score).toBeCloseTo(0.65);
  });

  test("defaults change nothing, so an unpenalised call behaves as before", () => {
    const hit = bestByEmbedding([0], IMAGES, cosine, 0.6);
    expect(hit?.image.path).toBe("peter.jpg");
    expect(hit?.raw).toBe(hit?.score);
  });

  test("lexical matching skips an image already spent", () => {
    const supplied = [img("01-peter-parker.png"), img("02-mj.png")];
    const spent = new Set(["01-peter-parker.png"]);
    expect(matchImage("Peter Parker walks home.", supplied, spent)).toBeUndefined();
    expect(matchImage("Peter Parker and MJ walk home.", supplied, spent)?.path).toBe("02-mj.png");
  });
});
