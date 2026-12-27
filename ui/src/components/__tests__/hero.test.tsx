import { describe, expect, test } from "bun:test";
import { fireEvent, render, screen } from "@testing-library/react";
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

  test("a 9:16 film plays in its own shape, not inside a 16:9 box", () => {
    const { container } = render(<Hero run={run({ status: "done", outputs: ["/a/x.mp4"] })} />);
    const cls = container.querySelector("video")!.className;
    expect(cls).not.toContain("aspect-video");
    expect(cls).toContain("max-h-[80vh]");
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

  test("a running render can be stopped from where it is shown", () => {
    const calls: string[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: string, init?: RequestInit) => { calls.push(`${init?.method} ${url}`); return new Response("{}"); }) as typeof fetch;
    try {
      render(<Hero run={run({ runId: "run_x" })} />);
      fireEvent.click(screen.getByText("Stop"));
      expect(calls).toEqual(["POST /api/runs/run_x/stop"]);
      expect(screen.getByText("Stopping…")).toBeDefined();
    } finally { globalThis.fetch = real; }
  });

  test("a finished run offers no Stop", () => {
    render(<Hero run={run({ status: "failed" })} />);
    expect(screen.queryByText("Stop")).toBeNull();
  });

  test("before its first step it says a start can be slow, so nobody takes it for dead", () => {
    render(<Hero run={run()} />);
    expect(screen.getByText(/starting: this can take a minute/u)).toBeDefined();
  });
});
