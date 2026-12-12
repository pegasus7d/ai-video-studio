import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { TurnStream } from "@/components/turn-stream";

/**
 * A director turn, watched as it happens (plan 07 S10).
 *
 * The events are the server's (`/api/turns/:id/events`, named per AG-UI). The card
 * is a list of calls in the order they were made, each with the model's reason, so
 * a refusal is never the last word unless it was — the next attempt sits beneath it.
 */
class FakeSource {
  static last: FakeSource | undefined;
  onmessage: ((m: MessageEvent<string>) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(readonly url: string) { FakeSource.last = this; }
  close(): void { this.closed = true; }
  send(...events: unknown[]): void {
    act(() => { for (const e of events) this.onmessage?.({ data: JSON.stringify(e) } as MessageEvent<string>); });
  }
}
globalThis.EventSource = FakeSource as unknown as typeof EventSource;
afterEach(cleanup);

const call = (seq: number, name: string, args: unknown, why?: string) => [
  ...(why === undefined ? [] : [{ type: "REASONING_MESSAGE_CONTENT", messageId: `t#${seq}/why`, delta: why }]),
  { type: "TOOL_CALL_START", toolCallId: `t#${seq}`, toolCallName: name },
  { type: "TOOL_CALL_ARGS", toolCallId: `t#${seq}`, delta: JSON.stringify(args) },
];
const result = (seq: number, ok: boolean, content: string, code?: string) => [
  { type: "TOOL_CALL_END", toolCallId: `t#${seq}` },
  { type: "TOOL_CALL_RESULT", messageId: `t#${seq}/result`, toolCallId: `t#${seq}`, content, ok, durationMs: 4,
    ...(code === undefined ? {} : { code }) },
];

describe("while it runs", () => {
  test("it subscribes to the turn's events and says it is thinking", () => {
    render(<TurnStream turnId="t" />);
    expect(FakeSource.last?.url).toBe("/api/turns/t/events");
    expect(screen.getByText(/thinking/iu)).toBeDefined();
  });

  test("a call shows the moment it starts, with its reason, before it has a result", () => {
    render(<TurnStream turnId="t" />);
    FakeSource.last?.send({ type: "RUN_STARTED", runId: "t" }, ...call(0, "check_film", {}, "see what is weak first"));
    expect(screen.getByText("see what is weak first")).toBeDefined();
    expect(screen.getByText(/checking what is weak/iu)).toBeDefined();
  });

  test("a refused call shows its code and the next attempt beneath it", () => {
    render(<TurnStream turnId="t" />);
    FakeSource.last?.send(
      { type: "RUN_STARTED", runId: "t" },
      ...call(0, "propose_edit", { ops: [] }, "the middle drags"),
      ...result(0, false, "ops: array must contain at least 1 element", "bad-input"),
      ...call(1, "propose_edit", { ops: [{ op: "retime", shot: "shot-0002", seconds: 4 }] }, "one op this time"),
    );
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText("bad-input")).toBeDefined();
    expect(within(rows[0]!).getByText(/at least 1 element/u)).toBeDefined();
    expect(within(rows[1]!).getByText("one op this time")).toBeDefined();
  });

  test("each row expands to its arguments and its result", () => {
    render(<TurnStream turnId="t" />);
    FakeSource.last?.send(...call(0, "check_film", { run: "run_a" }), ...result(0, true, '{"counts":{"P1":2}}'));
    const row = screen.getByRole("listitem");
    expect(within(row).getByText(/"run": "run_a"/u)).toBeDefined();
    expect(within(row).getByText(/"P1": 2/u)).toBeDefined();
  });
});

describe("when it ends", () => {
  test("the answer appears under the calls, and the stream is closed", () => {
    render(<TurnStream turnId="t" />);
    FakeSource.last?.send(...call(0, "propose_edit", {}), ...result(0, true, "{}"),
      { type: "RUN_FINISHED", runId: "t", result: { kind: "staged", described: ["Shot 2 runs 4s"] } });
    expect(screen.getByText("Shot 2 runs 4s")).toBeDefined();
    expect(screen.queryByText(/thinking/iu)).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(FakeSource.last?.closed).toBe(true);
  });

  test("a call that started a run embeds the run card it was given", () => {
    render(<TurnStream turnId="t" runCard={(id) => <p>card for {id}</p>} />);
    FakeSource.last?.send(...call(0, "render", {}), ...result(0, true, '{"runId":"run_b"}'),
      { type: "CUSTOM", name: "run", value: { runId: "run_b" } });
    expect(screen.getByText("card for run_b")).toBeDefined();
  });

  test("a reconnect replays from the start without doubling the rows", () => {
    render(<TurnStream turnId="t" />);
    const once = [{ type: "RUN_STARTED", runId: "t" }, ...call(0, "check_film", {}), ...result(0, true, "{}")];
    FakeSource.last?.send(...once, ...once);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  test("a lost connection says so instead of thinking forever", () => {
    render(<TurnStream turnId="t" />);
    act(() => FakeSource.last?.onerror?.());
    expect(screen.getByText(/lost track/iu)).toBeDefined();
  });
});
