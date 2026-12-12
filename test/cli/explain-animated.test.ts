import { describe, expect, test } from "bun:test";
import { filmFindings } from "@cli/explain-command.ts";
import { v2Film } from "../fixtures/v2-film.ts";

/**
 * Quality plan 2, F9: `avs explain` threw "this timeline needs elements, video, which v1
 * cannot say" for every animated film, because it read the film through the v1-only
 * check. An animated film is explained without those checks, and says so.
 */
describe("avs explain on an animated film", () => {
  test("does not throw: no timeline findings, and a note saying why", () => {
    const r = filmFindings({ timeline: v2Film() });
    expect(r.findings).toEqual([]);
    expect(r.notes.join(" ")).toMatch(/not checked here yet/u);
  });

  test("no compose artifact: nothing to check, nothing to say", () => {
    expect(filmFindings(undefined)).toEqual({ findings: [], notes: [] });
  });
});
