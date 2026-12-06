import { describe, expect, test } from "bun:test";
import { spokenLength } from "@shared/spoken-length.ts";

/**
 * How long the film is, said the way a person would say it.
 *
 * Found by reading the debug trace of a real run, which is what it is for:
 *
 *   Outline a 0.16666666666666666-minute narrated documentary about: how a
 *   lighthouse works.
 *
 * A model asked for a 0.16666666666666666-minute documentary is being asked
 * something no one has ever said aloud, and the one number in the prompt that
 * decides the length is the one made unreadable.
 */
describe("spokenLength", () => {
  test("under a minute is seconds", () => {
    expect(spokenLength(10 / 60)).toBe("10-second");
    expect(spokenLength(0.5)).toBe("30-second");
  });

  test("whole minutes are minutes", () => {
    expect(spokenLength(1)).toBe("1-minute");
    expect(spokenLength(4)).toBe("4-minute");
  });

  test("a half minute reads as seconds, not as 0.5 minutes", () => {
    expect(spokenLength(1.5)).toBe("90-second");
  });

  test("rounds to something sayable rather than carrying a float", () => {
    expect(spokenLength(1 / 3)).toBe("20-second");
    expect(spokenLength(2.0001)).toBe("2-minute");
  });

  test("never produces a decimal point", () => {
    for (const m of [0.1, 0.16666666666666666, 0.333, 1.25, 7.5]) {
      expect(spokenLength(m)).not.toContain(".");
    }
  });
});
