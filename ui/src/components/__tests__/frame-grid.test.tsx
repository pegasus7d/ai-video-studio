import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { FrameGrid } from "@/components/frame-grid";

const frame = (path: string, reused = false) => ({ path, reused });

describe("FrameGrid", () => {
  test("shows a tile for each frame and a placeholder for each still to come", () => {
    const { container } = render(
      <FrameGrid frames={[frame("/a/1.png"), frame("/a/2.png")]} expected={5} />,
    );
    expect(container.querySelectorAll("img")).toHaveLength(2);
    expect(container.querySelectorAll(".shimmer")).toHaveLength(3);
  });

  test("counts progress against what the stage said it would make", () => {
    render(<FrameGrid frames={[frame("/a/1.png")]} expected={14} />);
    expect(screen.getByText("1 / 14")).toBeDefined();
  });

  test("never shows negative placeholders when more frames arrive than expected", () => {
    // reused frames can push the count past a stale `units` figure.
    const { container } = render(
      <FrameGrid frames={[frame("/a/1.png"), frame("/a/2.png")]} expected={1} />,
    );
    expect(container.querySelectorAll(".shimmer")).toHaveLength(0);
  });

  test("marks a reused frame, so the cache is visible rather than mysterious", () => {
    render(<FrameGrid frames={[frame("/a/1.png", true)]} expected={1} />);
    expect(screen.getByText("reused")).toBeDefined();
  });

  test("renders nothing at all before a run has an image stage", () => {
    const { container } = render(<FrameGrid frames={[]} expected={0} />);
    expect(container.firstChild).toBeNull();
  });

  test("links each frame to the file endpoint, url-encoded", () => {
    render(<FrameGrid frames={[frame("/a b/1.png")]} expected={1} />);
    const link = screen.getAllByRole("link")[0];
    expect(link?.getAttribute("href")).toBe("/api/file?path=%2Fa%20b%2F1.png");
  });
});
