import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { StageRow } from "@/components/stage-row";
import type { StageView } from "@/lib/types";

/**
 * What a stage row must say. The wording matters more than it looks: "0 to run, 14
 * reused" is the cache working, and a row that renders it as "0/0" reads as a stage
 * that did nothing — which is how a resumed run came to look broken when it was not.
 */
const stage = (over: Partial<StageView> = {}): StageView => ({
  stage: "image", status: "pending", providerId: "", units: 0, reused: 0,
  completed: 0, notes: [], errors: [], ...over,
});

describe("summary line", () => {
  test("a pending stage says it is waiting", () => {
    render(<StageRow stage={stage()} defaultOpen={false} />);
    expect(screen.getByText("waiting")).toBeDefined();
  });

  test("a fully reused stage says so instead of showing 0/0", () => {
    render(<StageRow stage={stage({ status: "done", units: 0, reused: 14 })} defaultOpen={false} />);
    expect(screen.getByText("all 14 reused")).toBeDefined();
  });

  test("a running stage shows progress and the reuse count together", () => {
    render(<StageRow stage={stage({ status: "running", units: 10, reused: 4, completed: 3 })} defaultOpen={false} />);
    expect(screen.getByText("3/10 · 4 reused")).toBeDefined();
  });

  test("a skipped stage shows why", () => {
    render(<StageRow stage={stage({ status: "skipped", skipReason: "routed to none" })} defaultOpen={false} />);
    expect(screen.getByText("routed to none")).toBeDefined();
  });

  test("the provider is named, so you can see which model ran", () => {
    render(<StageRow stage={stage({ status: "running", providerId: "mlx/flux2-klein", units: 1 })} defaultOpen={false} />);
    expect(screen.getByText("mlx/flux2-klein")).toBeDefined();
  });
});

describe("notes", () => {
  test("open shows the pipeline's own commentary in order", () => {
    const notes = ["photo peter-parker.jpg (0.64)", "4 from photos, 10 generated"];
    render(<StageRow stage={stage({ status: "running", notes, units: 14 })} defaultOpen />);
    for (const note of notes) expect(screen.getByText(note)).toBeDefined();
  });

  test("errors are rendered as well as notes, not instead of them", () => {
    render(<StageRow
      stage={stage({ status: "failed", notes: ["started"], errors: ["u1: boom"], units: 1 })}
      defaultOpen
    />);
    expect(screen.getByText("started")).toBeDefined();
    expect(screen.getByText("u1: boom")).toBeDefined();
  });

  test("a stage with no output says so rather than rendering an empty box", () => {
    render(<StageRow stage={stage()} defaultOpen />);
    expect(screen.getByText("no output yet")).toBeDefined();
  });
});

describe("elapsed time", () => {
  test("a finished stage shows the time it took, not the time since", () => {
    const now = Date.now();
    render(<StageRow
      stage={stage({ status: "done", startedAt: now - 65_000, endedAt: now - 5_000, units: 1, completed: 1 })}
      defaultOpen={false}
    />);
    expect(screen.getByText("60.0s")).toBeDefined();
  });

  test("a stage that never started shows nothing rather than 0s", () => {
    const { container } = render(<StageRow stage={stage()} defaultOpen={false} />);
    expect(container.textContent).not.toContain("0.0s");
  });
});
