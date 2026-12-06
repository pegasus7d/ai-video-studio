import { describe, expect, test } from "bun:test";
import { unsupportedClaims } from "@shared/grounding.ts";

const NOTES = `
- Director: Destin Daniel Cretton, who previously directed Shang-Chi.
- Tom Holland returns as Peter Parker. Zendaya returns as MJ.
- Release date 31 July 2026. The 38th film in the Marvel Cinematic Universe.
- Sadie Sink joined the cast in March 2025.
- The camera has never been recovered.
`;

describe("unsupportedClaims", () => {
  test("accepts narration that stays inside the notes", () => {
    expect(unsupportedClaims(
      "Destin Daniel Cretton directs. Tom Holland returns as Peter Parker.", NOTES,
    )).toEqual([]);
  });

  test("catches the exact failure observed: a director who is not in the notes", () => {
    // The whole capitalised run is reported — "Director Jon Watts" is more useful to a
    // reader than the bare name, and keeps the detector free of a role-noun list.
    expect(unsupportedClaims("Director Jon Watts has hinted at more depth.", NOTES)
      .join(" | ")).toContain("Jon Watts");
  });

  test("catches invented characters", () => {
    const found = unsupportedClaims(
      "Allies including Iron Man and Doctor Strange will appear.", NOTES,
    );
    expect(found).toContain("Iron Man");
    expect(found).toContain("Doctor Strange");
  });

  test("catches an invented place even when the notes discuss the same subject", () => {
    const everest = "- Camp VI at 26,800 feet on the north-east ridge. Noel Odell saw them.";
    expect(unsupportedClaims("They disappeared above the South Summit.", everest))
      .toContain("South Summit");
  });

  test("catches an invented institution", () => {
    expect(unsupportedClaims("The camera is in the Smithsonian collection.", NOTES))
      .toContain("Smithsonian");
  });

  test("catches a number the notes never give", () => {
    expect(unsupportedClaims("They reached 27,760 feet that morning.", NOTES))
      .toContain("27,760");
  });

  test("accepts numbers that ARE in the notes, in either format", () => {
    expect(unsupportedClaims("Released on 31 July 2026.", NOTES)).toEqual([]);
  });

  test("does not flag an ordinary capitalised sentence opener", () => {
    expect(unsupportedClaims("The film arrives soon. Marvel has said little.", NOTES))
      .toEqual([]);
  });

  test("matches case-insensitively, so casing differences are not false alarms", () => {
    expect(unsupportedClaims("TOM HOLLAND returns.", NOTES)).toEqual([]);
  });

  test("reports each unsupported term once, however often it repeats", () => {
    const found = unsupportedClaims("Jon Watts said it. Jon Watts also said more.", NOTES);
    expect(found.filter((t) => t === "Jon Watts")).toHaveLength(1);
  });

  test("empty notes means nothing can be checked, so nothing is claimed", () => {
    expect(unsupportedClaims("Anything at all about Thanos.", "")).toEqual([]);
  });
});

describe("sentence openers swept into a proper-noun run", () => {
  const notes = "Bill Metzger and Damage Control are the antagonists. Four years passed.";

  test("does not flag a name that IS in the notes because an adverb preceded it", () => {
    // Observed live: "Meanwhile Bill Metzger" was reported unsupported and triggered a
    // pointless revise, even though Bill Metzger is right there in the notes.
    expect(unsupportedClaims("Meanwhile Bill Metzger moves unseen.", notes)).toEqual([]);
  });

  test("still catches a genuinely unsupported name after an adverb", () => {
    expect(unsupportedClaims("Meanwhile Norman Osborn watches.", notes).join(" "))
      .toContain("Norman Osborn");
  });
});

describe("numbers written as words", () => {
  const notes = "The spell was cast four years before this story begins.";

  test("catches a quantity the revise pass silently changed", () => {
    // Observed: the draft said "Four years", matching the notes; the revise wrote
    // "Three years" and it shipped, because only 3+ digit numerals were checked.
    expect(unsupportedClaims("Three years before this story begins.", notes))
      .toContain("three");
  });

  test("accepts the quantity the notes actually give", () => {
    expect(unsupportedClaims("Four years before this story begins.", notes)).toEqual([]);
  });
});
