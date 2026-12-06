import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { Hero } from "@/components/hero";
import type { RunView } from "@/lib/types";

const run = (over: Partial<RunView> = {}): RunView => ({
  runId: "r", startedAt: Date.now(), status: "running", stages: [], outputs: [], ...over,
});

describe("Hero", () => {
  test("plays the video once there is one", () => {
    const { container } = render(<Hero run={run({ status: "done", outputs: ["/a/x.mp4"] })} />);
    expect(container.querySelector("video")).not.toBeNull();
  });

  test("ignores a non-video output rather than trying to play it", () => {
    const { container } = render(
      <Hero run={run({ status: "done", outputs: ["/a/x.mock.json"] })} />,
    );
    expect(container.querySelector("video")).toBeNull();
    expect(screen.getByText("No video from this run")).toBeDefined();
  });

  test("while rendering it shows the running stage's newest line", () => {
    render(<Hero run={run({
      stages: [{
        stage: "image", status: "running", providerId: "flux", units: 10, reused: 0,
        completed: 2, notes: ["generating at 1280x720"], errors: [],
      }],
    })} />);
    expect(screen.getByText("generating at 1280x720")).toBeDefined();
  });

  test("a failed run points at where the error is, not at a blank box", () => {
    render(<Hero run={run({ status: "failed" })} />);
    expect(screen.getByText("This run did not finish")).toBeDefined();
  });

  test("uses the newest frame as a backdrop while waiting", () => {
    const { container } = render(<Hero run={run()} poster="/a/9.png" />);
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toContain("%2Fa%2F9.png");
  });
});
