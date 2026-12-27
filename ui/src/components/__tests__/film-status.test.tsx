import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FilmStatus } from "@/components/film-status";
import type { RunView, StageView } from "@/lib/types";

/** Owner, 2026-12-27: the old list of stages, tools and milliseconds under a film is one plain line. */
const real = globalThis.fetch;
afterEach(() => { cleanup(); globalThis.fetch = real; });
const stage = (name: string, over: Partial<StageView> = {}): StageView =>
  ({ stage: name, status: "done", providerId: `mlx/${name}`, units: 1, reused: 0, completed: 1, notes: ["warming the model in 492 ms"], errors: [], startedAt: 0, endedAt: 75_000, ...over });
const run = (over: Partial<RunView>): RunView => ({ runId: "run_f", startedAt: 0, endedAt: 75_000, status: "done", units: 0, outputs: [], stages: [stage("compose")], ...over });

describe("the line under a film", () => {
  test("done: one line, no tool names, no milliseconds, nothing to open", () => {
    const { container } = render(<FilmStatus run={run({})} />);
    expect(container.textContent).toBe("Done in 1 min 15 s · no Colab units");
    expect(screen.queryByRole("button")).toBeNull();
  });
  test("failed: the reason in plain words, and Show steps asks for this film's failed card", async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify({ node: "tts", says: "The tts node's tool, mlx/kokoro, is not set up on this machine." }))) as unknown as typeof fetch;
    let asked: unknown;
    const on = (e: Event): void => { asked = (e as CustomEvent).detail; };
    window.addEventListener("avs:workflow", on);
    render(<FilmStatus run={run({ status: "failed", stages: [stage("tts", { status: "failed" })] })} />);
    await waitFor(() => expect(screen.getByText("The Voices step's tool, Kokoro, is not set up on this machine.")).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: "Show steps" }));
    window.removeEventListener("avs:workflow", on);
    expect(asked).toEqual({ open: true, asked: { runId: "run_f", step: "tts" } });
  });
  test("failed with no reason on record: it still says so, and the steps can still be opened", async () => {
    globalThis.fetch = (async () => new Response("{}", { status: 404 })) as unknown as typeof fetch;
    render(<FilmStatus run={run({ status: "failed" })} />);
    expect(screen.getByText("This film did not finish.")).toBeDefined();
    expect(screen.getByRole("button", { name: "Show steps" })).toBeDefined();
  });
});
