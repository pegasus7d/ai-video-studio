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
const now = Date.now();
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
