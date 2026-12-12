import { describe, expect, test } from "bun:test";
import { chatLink, threadIdFrom } from "@core/chat-link.ts";

/** What the owner pastes: the whole link from the address bar, or just the id. */
describe("threadIdFrom", () => {
  test("a full link, any host", () => {
    expect(threadIdFrom("http://127.0.0.1:4321/#/t/thr_mxkq0557dznj")).toBe("thr_mxkq0557dznj");
    expect(threadIdFrom("https://studio.example:9/#/t/thr_a1")).toBe("thr_a1");
  });
  test("a bare id, or the hash alone", () => {
    expect(threadIdFrom("thr_a1")).toBe("thr_a1");
    expect(threadIdFrom("#/t/thr_a1")).toBe("thr_a1");
  });
  test("anything else is not a chat", () => {
    expect(threadIdFrom("run_abc")).toBeUndefined();
    expect(threadIdFrom("http://127.0.0.1:4321/#/runs/run_1/edit")).toBeUndefined();
    expect(threadIdFrom("")).toBeUndefined();
  });
  test("the link it prints round-trips", () => {
    expect(threadIdFrom(chatLink("thr_a1"))).toBe("thr_a1");
  });
});
