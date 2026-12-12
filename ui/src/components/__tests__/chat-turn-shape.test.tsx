import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { ChatTurn } from "@/components/chat-turn";

/**
 * The chat picks the shape from the words ("a YouTube Short" is 9:16), so the reply
 * says which it picked: a wrong reading is then one message to correct, not a render.
 */
// The run card follows its run over SSE; nothing here needs it to arrive.
(globalThis as { EventSource?: unknown }).EventSource ??= class {
  onmessage = null; onerror = null;
  addEventListener(): void {} removeEventListener(): void {} close(): void {}
};

describe("a started run says its shape", () => {
  test("the shape is named beside the topic, with how to change it", () => {
    render(<ChatTurn turn={{ role: "studio", reply: { kind: "run", runId: "run_x", topic: "black holes", shape: "9:16 vertical" } }} />);
    expect(screen.getByText(/9:16 vertical/u)).toBeDefined();
    expect(screen.getByText(/make it landscape/u)).toBeDefined();
  });
});

describe("a started run says what it does with the attached pictures", () => {
  test("using your 5 images, generating 0", () => {
    render(<ChatTurn turn={{ role: "studio", reply: { kind: "run", runId: "run_y", topic: "rockets", pictures: "using your 5 images, generating 0" } }} />);
    expect(screen.getByText(/using your 5 images, generating 0/u)).toBeDefined();
  });
});
