import { describe, expect, test } from "bun:test";
import { decideFormat } from "@api/chat-actions.ts";

describe("decideFormat", () => {
  test("a clip and no shape words: the clip decides", async () => {
    expect(await decideFormat(undefined, "ask", "add stars", ["wave.MOV"])).toBe("auto");
  });
  test("words beat the clip", async () => {
    expect(await decideFormat(undefined, "short", "make it vertical", ["wave.mov"])).toBe("short");
  });
  test("an explicit format beats everything", async () => {
    expect(await decideFormat("demo", "ask", "x", ["wave.mov"])).toBe("demo");
  });
});
