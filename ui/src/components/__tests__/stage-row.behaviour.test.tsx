import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { StageRow } from "@/components/stage-row";
import type { StageView } from "@/lib/types";

/**
 * How the panel must behave to be readable while a run is going.
 *
 * Opening it mid-run showed `script` running with a note already written and the note
 * invisible, while `image` — not started — sat expanded on "no output yet". The thinking
 * was hidden and an empty stage was open. These tests pin the opposite.
 */
const stage = (over: Partial<StageView> = {}): StageView => ({
  stage: "script", status: "pending", providerId: "", units: 0, reused: 0,
  completed: 0, notes: [], errors: [], ...over,
});

describe("what is open", () => {
  test("a running stage is open, so its thinking is visible without a click", () => {
    render(<StageRow stage={stage({ status: "running", units: 1, notes: ["outlining"] })} />);
    expect(screen.getByText("outlining")).toBeDefined();
  });

  test("a pending stage is closed — an empty stage must not take the space", () => {
    const { container } = render(<StageRow stage={stage()} />);
    expect(container.textContent).not.toContain("no output yet");
  });

  test("a finished stage collapses again once it has nothing to say", () => {
    const { container } = render(
      <StageRow stage={stage({ status: "done", units: 1, completed: 1, notes: ["outlining"] })} />,
    );
    expect(container.textContent).not.toContain("outlining");
  });

  test("a failed stage stays open, because its error is the thing you came for", () => {
    render(<StageRow stage={stage({ status: "failed", units: 1, errors: ["u1: boom"] })} />);
    expect(screen.getByText("u1: boom")).toBeDefined();
  });
});

describe("the collapsed header still reports", () => {
  test("a finished stage says how long it thought for", () => {
    const now = Date.now();
    render(<StageRow stage={stage({
      status: "done", units: 1, completed: 1,
      startedAt: now - 12_000, endedAt: now, notes: ["a", "b"],
    })} />);
    expect(screen.getByText("thought for 12.0s")).toBeDefined();
  });

  test("a finished stage with no notes reports work, not thinking", () => {
    const now = Date.now();
    render(<StageRow stage={stage({
      status: "done", units: 4, completed: 4, startedAt: now - 3_000, endedAt: now,
    })} />);
    expect(screen.getByText("4/4")).toBeDefined();
  });
});

describe("the live line", () => {
  test("the newest note is shown, not the first", () => {
    render(<StageRow stage={stage({
      status: "running", units: 1, notes: ["outlining", "section 1/3", "section 2/3"],
    })} />);
    expect(screen.getByText("section 2/3")).toBeDefined();
  });
});
