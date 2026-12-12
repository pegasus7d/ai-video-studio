import { describe, expect, test } from "bun:test";
import { threadFromHash, threadHash } from "@/lib/use-thread";

// Each chat has its own address, so a reload, a bookmark or a second tab opens that chat.
describe("a chat's link", () => {
  test("round-trips an id", () => {
    expect(threadHash("thr_abc123")).toBe("#/t/thr_abc123");
    expect(threadFromHash(threadHash("thr_abc123"))).toBe("thr_abc123");
  });
  test("other routes and an empty hash name no chat", () => {
    expect(threadFromHash("")).toBeUndefined();
    expect(threadFromHash("#/runs/run_1/edit")).toBeUndefined();
    expect(threadFromHash("#/t/")).toBeUndefined();
  });
});
