import { describe, expect, test } from "bun:test";
import { repeats, similarity } from "@shared/film-check/repeats.ts";

/**
 * A film that says the same thing twice.
 *
 * Found by hand on a real 14-shot film: shots 3 and 10 were 88% identical, 5 and 12
 * were 96%, 6 and 13 were 71%, 7 and 14 were 83%. Half the second act repeated the
 * first. `check_film` reported EIGHTEEN findings on that film and not one of them was
 * this, because every rule it had measured time.
 *
 * It is the largest quality fault anyone has found in a film from this pipeline, and
 * the one a viewer notices first — you do not need to be told a documentary just
 * repeated itself.
 */
const shot = (id: string, said: string, startMs = 0) => ({
  id, startMs, durationMs: 5000, cues: said.split(" "),
});

describe("measuring sameness", () => {
  test("identical text is 1", () => {
    expect(similarity("the cat sat", "the cat sat")).toBe(1);
  });

  test("nothing in common is near 0", () => {
    expect(similarity("the cat sat", "quantum brick zebra")).toBeLessThan(0.35);
  });

  test("a rewording of the same fact scores high, which is the case that matters", () => {
    // The real pair: "Mallory's body was located in 1999" / "...was discovered in 1999".
    expect(similarity(
      "Mallory's body was located in 1999 at about 26,760 feet",
      "Mallory's body was discovered in 1999 at about 26,760 feet",
    )).toBeGreaterThan(0.8);
  });

  test("word order alone does not make two sentences the same", () => {
    // Otherwise every shot about the same subject would look like a repeat.
    expect(similarity("the lighthouse guides ships", "ships guide the lighthouse"))
      .toBeLessThan(0.95);
  });
});

describe("what it reports", () => {
  test("a film that says one thing twice is flagged, naming BOTH shots", () => {
    const found = repeats([
      shot("shot-0000", "Mallory's body was located in 1999 at about 26760 feet"),
      shot("shot-0001", "The camera they carried was never recovered"),
      shot("shot-0002", "Mallory's body was discovered in 1999 at about 26760 feet"),
    ]);
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toContain("shot-0000");
    expect(found[0]?.message).toContain("shot-0002");
  });

  test("it reports the pair once, not once from each end", () => {
    const found = repeats([
      shot("shot-0000", "the very same words exactly as these here written twice over"),
      shot("shot-0001", "the very same words exactly as these here written twice over"),
    ]);
    expect(found).toHaveLength(1);
  });

  test("a film that says different things each time is clean", () => {
    expect(repeats([
      shot("shot-0000", "A lighthouse is a tower with a light at the top"),
      shot("shot-0001", "Mechanical systems control the flashing pattern"),
    ])).toEqual([]);
  });

  test("two short shots are not a repeat merely for being short", () => {
    // "yes" and "yes" are the same string and mean nothing. A floor on length stops
    // the rule firing on fragments, which would make it noise and get it ignored.
    expect(repeats([shot("shot-0000", "and then"), shot("shot-0001", "and then")]))
      .toEqual([]);
  });

  test("the measurement is in the finding, because a finding without numbers is an opinion", () => {
    const found = repeats([
      shot("shot-0000", "Mallory's body was located in 1999 at about 26760 feet"),
      shot("shot-0001", "Mallory's body was discovered in 1999 at about 26760 feet"),
    ]);
    expect(found[0]?.measured["similarity"]).toBeGreaterThan(0.8);
    expect(found[0]?.floor["maxSimilarity"]).toBeDefined();
  });

  test("it is a P1: a film repeating itself is worse than a caption flashing", () => {
    const found = repeats([
      shot("shot-0000", "Mallory's body was located in 1999 at about 26760 feet"),
      shot("shot-0001", "Mallory's body was discovered in 1999 at about 26760 feet"),
    ]);
    expect(found[0]?.level).toBe("P1");
  });
});
