import { describe, expect, test } from "bun:test";
import { render, screen, waitFor } from "@testing-library/react";
import { TurnTrace } from "@/components/turn-trace";

/**
 * "Show the reasoning", on a card a director produced.
 *
 * Closed by default: a person reading their film does not want a debugger, and a
 * trace that is always open makes every staged edit look like an incident. Open, it
 * answers the only question that matters when an edit looks wrong — what did it
 * actually look at, and what did it try that failed.
 */
const calls = [
  { seq: 0, tool: "check_film", ok: true, durationMs: 12, args: {}, caller: "editor" },
  { seq: 1, tool: "propose_edit", ok: false, code: "bad-input",
    detail: "ops: array must contain at least 1 element", durationMs: 3, args: {}, caller: "editor" },
  { seq: 2, tool: "propose_edit", ok: true, durationMs: 5, args: {}, caller: "editor" },
];
const summary = { calls: 3, refused: 1, durationMs: 20, caller: "editor" };

const stub = (payload: unknown, status = 200): void => {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(payload), { status })) as unknown as typeof fetch;
};

describe("closed", () => {
  test("it is one quiet line, not a panel", () => {
    render(<TurnTrace turnId="turn_a" />);
    expect(screen.getByRole("button", { name: /reasoning/iu })).toBeDefined();
    expect(screen.queryByText("check_film")).toBeNull();
  });
});

describe("open", () => {
  test("every call appears, in the order it happened", async () => {
    stub({ calls, summary });
    const { container } = render(<TurnTrace turnId="turn_a" defaultOpen />);
    await waitFor(() => expect(screen.getByText("check_film")).toBeDefined());
    const rows = [...container.querySelectorAll("[data-tool-call]")]
      .map((e) => e.getAttribute("data-tool-call"));
    expect(rows).toEqual(["check_film", "propose_edit", "propose_edit"]);
  });

  test("a refusal shows its reason, not just that it failed", async () => {
    stub({ calls, summary });
    render(<TurnTrace turnId="turn_a" defaultOpen />);
    await waitFor(() => expect(screen.getByText(/at least 1 element/u)).toBeDefined());
  });

  test("the summary says how many were refused, so a bad turn is visible at a glance", async () => {
    stub({ calls, summary });
    render(<TurnTrace turnId="turn_a" defaultOpen />);
    await waitFor(() => expect(screen.getByText(/1 refused/u)).toBeDefined());
  });

  test("a turn with no trace says so rather than showing an empty list", async () => {
    stub({ error: "no turn" }, 404);
    render(<TurnTrace turnId="turn_gone" defaultOpen />);
    await waitFor(() => expect(screen.getByText(/nothing recorded/iu)).toBeDefined());
  });
});
