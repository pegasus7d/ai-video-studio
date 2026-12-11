import { describe, expect, test } from "bun:test";
import { render, screen, waitFor } from "@testing-library/react";
import { ThinkingTurn } from "@/components/thinking-turn";

/**
 * What a person sees during the eight seconds a director takes.
 *
 * Before this they saw nothing at all, then a finished card. The steps are the
 * reassuring part — that it read the film before it changed it — and they were the
 * part nobody ever saw.
 */
const serve = (...pages: unknown[]): void => {
  let i = 0;
  globalThis.fetch = (async () => {
    const body = pages[Math.min(i++, pages.length - 1)];
    return new Response(JSON.stringify(body), { status: 200 });
  }) as unknown as typeof fetch;
};

describe("while it is thinking", () => {
  test("it says so immediately, before any step has arrived", () => {
    serve({ status: "thinking", steps: [], calls: [] });
    render(<ThinkingTurn turnId="t1" />);
    expect(screen.getByText(/thinking/iu)).toBeDefined();
  });

  test("each step appears as it happens, in the person's words", async () => {
    serve({ status: "thinking", steps: ["reading the film"], calls: [] });
    render(<ThinkingTurn turnId="t2" />);
    await waitFor(() => expect(screen.getByText("reading the film")).toBeDefined());
  });

  test("a refusal is shown as retrying, not as a failure", async () => {
    serve({ status: "thinking", steps: ["staging the changes — refused, trying again"], calls: [] });
    render(<ThinkingTurn turnId="t3" />);
    await waitFor(() =>
      expect(screen.getByText(/refused, trying again/u)).toBeDefined());
  });
});

describe("when it finishes", () => {
  test("the staged result replaces the thinking card", async () => {
    serve({ status: "done", steps: ["staging the changes"], calls: [],
      reply: { kind: "staged", described: ["Shot 1 runs 15s"], turnId: "t4" } });
    render(<ThinkingTurn turnId="t4" />);
    await waitFor(() => expect(screen.getByText("Shot 1 runs 15s")).toBeDefined());
    expect(screen.queryByText(/thinking/iu)).toBeNull();
  });

  test("a question replaces it too", async () => {
    serve({ status: "done", steps: [], calls: [],
      reply: { kind: "ask", question: "Which part drags?", turnId: "t5" } });
    render(<ThinkingTurn turnId="t5" />);
    await waitFor(() => expect(screen.getByText("Which part drags?")).toBeDefined());
  });

  test("a refusal says why rather than vanishing", async () => {
    serve({ status: "done", steps: [], calls: [],
      reply: { kind: "refused", reason: "no director is configured" } });
    render(<ThinkingTurn turnId="t6" />);
    await waitFor(() =>
      expect(screen.getByText(/no director is configured/u)).toBeDefined());
  });
});

describe("when the server cannot be reached", () => {
  test("it says so instead of thinking forever", async () => {
    globalThis.fetch = (async () => { throw new Error("down"); }) as unknown as typeof fetch;
    render(<ThinkingTurn turnId="t7" />);
    await waitFor(() => expect(screen.getByText(/lost track/iu)).toBeDefined());
  });
});
