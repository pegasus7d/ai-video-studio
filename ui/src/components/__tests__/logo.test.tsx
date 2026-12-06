import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { render } from "@testing-library/react";
import { Logo } from "@/components/logo";

/**
 * The mark in the rail and the mark in the tab are the same mark.
 *
 * The header was a wordmark with nothing beside it while the tab had a logo, so the
 * product looked like two products. These tests exist to keep the two from drifting
 * once they are the same: the favicon is a file the browser reads and the header is
 * a component React renders, so the geometry is unavoidably written twice.
 */
const FAVICON = readFileSync(new URL("../../../../public/favicon.svg", import.meta.url), "utf8");

describe("Logo", () => {
  test("draws the film frame and the play triangle from the favicon", () => {
    const { container } = render(<Logo />);
    const svg = container.querySelector("[data-logo]");
    expect(svg).not.toBeNull();
    expect(svg?.querySelector("path")?.getAttribute("d"))
      .toBe("M14 13.2 L20.2 16 L14 18.8 Z");
  });

  test("the triangle is the favicon's triangle, not a drifted copy", () => {
    const { container } = render(<Logo />);
    const d = container.querySelector("path")?.getAttribute("d") ?? "";
    expect(FAVICON).toContain(d);
  });

  test("is hidden from screen readers — the wordmark beside it already says the name", () => {
    const { container } = render(<Logo />);
    expect(container.querySelector("[data-logo]")?.getAttribute("aria-hidden")).toBe("true");
  });

  test("takes its colour from the text around it, so it works on either theme", () => {
    const { container } = render(<Logo />);
    expect(container.querySelector("rect")?.getAttribute("stroke")).toBe("currentColor");
  });
});
