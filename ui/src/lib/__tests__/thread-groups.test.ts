import { describe, expect, test } from "bun:test";
import { groupThreads, shortTime } from "@/lib/thread-groups";

/**
 * Dated groups, because nine rows read "The last climb of Mallory a…".
 *
 * A title is the first thing asked for, so re-making the same film nine times
 * produces nine identical rows and the list stops being navigable. The date is what
 * tells them apart, and the grouping is what lets you find the one from this morning
 * without reading all nine.
 */
const t = (id: string, ago: number) => ({ id, title: id, updatedAt: ago });

// A Thursday at 14:00, so "yesterday" and "last week" are unambiguous.
const now = new Date("2026-12-10T14:00:00Z").getTime();
const hour = 3_600_000;
const day = 24 * hour;

describe("which group a conversation falls in", () => {
  const groups = groupThreads([
    t("an hour ago", now - hour),
    t("this morning", now - 6 * hour),
    t("yesterday", now - 26 * hour),
    t("four days ago", now - 4 * day),
    t("three weeks ago", now - 21 * day),
    t("last year", now - 400 * day),
  ], now);

  const label = (id: string) =>
    groups.find((g) => g.threads.some((x) => x.id === id))?.label;

  test("today holds anything from the same day", () => {
    expect(label("an hour ago")).toBe("Today");
    expect(label("this morning")).toBe("Today");
  });

  test("yesterday is its own group, not lumped into the week", () => {
    expect(label("yesterday")).toBe("Yesterday");
  });

  test("the rest of the week is one group", () => {
    expect(label("four days ago")).toBe("Previous 7 days");
  });

  test("older than a week falls back to the month, which is how people remember", () => {
    expect(label("three weeks ago")).toBe("November 2026");
  });

  test("a year old says the year, so two Novembers are never confused", () => {
    expect(label("last year")).toBe("November 2025");
  });

  test("groups come newest first, and so does each group's contents", () => {
    expect(groups[0]?.label).toBe("Today");
    expect(groups[0]?.threads.map((x) => x.id)).toEqual(["an hour ago", "this morning"]);
  });

  test("an empty group is not rendered at all", () => {
    expect(groupThreads([t("only one", now)], now).map((g) => g.label)).toEqual(["Today"]);
  });

  test("nothing at all is no groups, not one empty one", () => {
    expect(groupThreads([], now)).toEqual([]);
  });
});

describe("the time on a row, which is what tells nine identical titles apart", () => {
  test("today shows a clock time", () => {
    expect(shortTime(now - hour, now)).toMatch(/\d{1,2}:\d{2}/u);
  });

  test("older than today shows a date instead, because the hour no longer helps", () => {
    expect(shortTime(now - 4 * day, now)).not.toMatch(/:/u);
  });
});
