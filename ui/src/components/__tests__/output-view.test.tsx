import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { OutputView } from "@/components/output-view";

/**
 * mock/render writes a .mock.json, not a video. Rendering a <video> for it gave a black
 * player stuck at 0:00, which looks exactly like a render that failed.
 */
describe("OutputView", () => {
  test("plays a real video", () => {
    const { container } = render(<OutputView path="/artifacts/x/render/a.mp4" />);
    expect(container.querySelector("video")).not.toBeNull();
  });

  test("does not build a player for a non-video artifact", () => {
    const { container } = render(<OutputView path="/artifacts/x/render/a.mock.json" />);
    expect(container.querySelector("video")).toBeNull();
    expect(screen.getByText("a.mock.json")).toBeDefined();
  });

  test("offers a link to anything it cannot play", () => {
    render(<OutputView path="/artifacts/x/render/a.mock.json" />);
    const link = screen.getByText("open").closest("a");
    expect(link?.getAttribute("href")).toContain("/api/file?path=");
  });

  test("matches the extension case-insensitively", () => {
    const { container } = render(<OutputView path="/artifacts/x/a.MP4" />);
    expect(container.querySelector("video")).not.toBeNull();
  });
});
