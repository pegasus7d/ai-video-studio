import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { ChatTurn } from "@/components/chat-turn";

/**
 * The animate level (ADR 0027) shows on the run, with its estimated cost and how to
 * change it — so a person who wanted every shot moving, or none, finds out before the
 * render, not after it.
 */
(globalThis as { EventSource?: unknown }).EventSource ??= class {
  onmessage = null; onerror = null;
  addEventListener(): void {} removeEventListener(): void {} close(): void {}
};

describe("a started run says its animate level", () => {
  test("the level and its estimate, beside the topic", () => {
    render(<ChatTurn turn={{ role: "studio", reply: { kind: "run", runId: "run_a", topic: "lighthouses", animate: "animating the opening shot — about +15 min (estimate)" } }} />);
    expect(screen.getByText(/animating the opening shot — about \+15 min \(estimate\)/u)).toBeDefined();
    expect(screen.getByText(/animate everything/u)).toBeDefined();
  });

  test("a run from before the setting says nothing about it", () => {
    render(<ChatTurn turn={{ role: "studio", reply: { kind: "run", runId: "run_b", topic: "tides" } }} />);
    expect(screen.queryByText(/animat/u)).toBeNull();
  });
});
