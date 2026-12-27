import { afterEach, expect, test } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";
import { TurnStream } from "../turn-stream";

/** The cutter's staged edit was only drawn: the chat never learned its head, so "render" said nothing was staged. */
let source: { onmessage?: (m: { data: string }) => void } | undefined;
afterEach(cleanup);

test("a finished turn hands its reply to the chat", () => {
  const real = globalThis.EventSource;
  globalThis.EventSource = class { constructor() { source = this as never; } close(): void {} } as never;
  try {
    const heard: unknown[] = [];
    render(<TurnStream turnId="turn_a" onReply={(r) => heard.push(r)} />);
    act(() => source?.onmessage?.({ data: JSON.stringify({ type: "RUN_FINISHED", result: { kind: "staged", head: "node_9", described: ["x"] } }) }));
    expect(heard).toEqual([{ kind: "staged", head: "node_9", described: ["x"] }]);
  } finally { globalThis.EventSource = real; }
});
