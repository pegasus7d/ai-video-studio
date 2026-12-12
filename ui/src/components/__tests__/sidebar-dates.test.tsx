import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { Sidebar } from "@/components/sidebar";

/**
 * The rail, as a person reads it.
 *
 * Nine rows saying "The last climb of Mallory a…" is what the real sidebar looked
 * like. These assert what fixes that: a dated heading to scan by, and a time on the
 * row to tell two of them apart.
 */
// Noon today, not now: just after midnight "an hour ago" is yesterday, and the
// Today heading would vanish for that hour.
const now = new Date().setHours(12, 0, 0, 0);
const hour = 3_600_000;
const day = 24 * hour;

const threads = [
  { id: "a", title: "The last climb of Mallory and Irvine", updatedAt: now - hour },
  { id: "b", title: "The last climb of Mallory and Irvine", updatedAt: now - 3 * hour },
  { id: "c", title: "why volcanoes erupt", updatedAt: now - 30 * hour },
  { id: "d", title: "the deep sea", updatedAt: now - 5 * day },
];

const noop = () => {};
const draw = () =>
  render(
    <Sidebar
      threads={threads}
      onNew={noop}
      onPick={noop}
      onRename={noop}
      onDelete={noop}
    />,
  );

describe("dated headings", () => {
  test("today's conversations sit under Today", () => {
    draw();
    expect(screen.getByText("Today")).toBeDefined();
  });

  test("yesterday is its own heading", () => {
    draw();
    expect(screen.getByText("Yesterday")).toBeDefined();
  });

  test("the rest of the week is grouped", () => {
    draw();
    expect(screen.getByText("Previous 7 days")).toBeDefined();
  });

  test("the old single 'Recent' heading is gone, not left beside the new ones", () => {
    draw();
    expect(screen.queryByText("Recent")).toBeNull();
  });
});

describe("telling two identical titles apart", () => {
  /**
   * Under the title, not beside it. Beside it, the time sits against the far edge —
   * at 430px wide that is a hand's width from the words it belongs to, and reads as
   * a separate column rather than as part of the row.
   */
  test("the time sits under the title, in the same block", () => {
    const { container } = draw();
    const stamp = container.querySelector("[data-thread-time]");
    const title = container.querySelector("[data-thread-title]");
    expect(stamp).not.toBeNull();
    expect(title).not.toBeNull();
    // Same parent, title first: that is what "under" means in the DOM.
    expect(stamp?.parentElement).toBe(title?.parentElement as HTMLElement);
    const after = (title as HTMLElement)
      .compareDocumentPosition(stamp as Node) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(after).toBeGreaterThan(0);
  });

  test("each row carries its own time", () => {
    const { container } = draw();
    const stamps = container.querySelectorAll("[data-thread-time]");
    expect(stamps.length).toBe(threads.length);
    expect(new Set([...stamps].map((e) => e.textContent)).size).toBeGreaterThan(1);
  });
});

describe("the width handle", () => {
  test("there is something to drag, and it says what it does", () => {
    draw();
    expect(screen.getByRole("separator", { name: /width/iu })).toBeDefined();
  });

  test("it is a real control, reachable by keyboard rather than mouse-only", () => {
    draw();
    const handle = screen.getByRole("separator", { name: /width/iu });
    expect(handle.getAttribute("tabindex")).toBe("0");
  });
});
