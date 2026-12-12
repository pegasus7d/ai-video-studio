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

describe("a P0 film finding is not shipped silently", () => {
  // run_mxk99ypo rendered with "P0 shot_overlong" as the fifth of eight grey notes
  // under a header that said "thought for 0.4s".
  const p0 = "P0 shot_overlong · t=16.4s · shot-0002 · on screen 16.5s with one image → shorten the narration";

  test("the finished stage's header carries the P0, not how long it thought", () => {
    const now = Date.now();
    render(<StageRow stage={stage({
      stage: "compose", status: "done", units: 1, completed: 1, startedAt: now - 400, endedAt: now,
      notes: ["P1 dead_stretch · t=0s", p0, "P1 shot_overlong · t=0.0s"],
    })} />);
    expect(screen.getByText(p0)).toBeDefined();
    expect(screen.queryByText(/thought for/u)).toBeNull();
  });

  test("open, the P0 line is drawn as a fault", () => {
    render(<StageRow stage={stage({ stage: "compose", status: "running", units: 1, notes: [p0, "later"] })} />);
    const line = screen.getAllByText(p0).find((e) => e.tagName === "P");
    expect(line?.className).toContain("text-destructive");
  });
});
