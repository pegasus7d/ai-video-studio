import { describe, expect, test } from "bun:test";
import { begin, get, finish, step } from "@api/director-turns.ts";

/**
 * A director turn you can watch, instead of eight seconds of nothing.
 *
 * `direct()` takes eight to eleven seconds and knows exactly what it is doing the
 * whole time — reads the film, stages an edit, is refused and tries again. The chat
 * blocked on all of it and then produced a finished card, so the one part a person
 * might find reassuring was the part they never saw.
 *
 * The state lives in memory on purpose. A turn is a conversation, not an artifact:
 * it is seconds long, it is worthless after it resolves, and the tool calls are
 * already durable in `tool_calls` for anyone reading it back later.
 */
describe("a turn in flight", () => {
  test("starts as thinking, with nothing done yet", () => {
    begin("t1", "editor");
    expect(get("t1")?.status).toBe("thinking");
    expect(get("t1")?.steps).toEqual([]);
  });

  test("each step appears as it happens, in order", () => {
    begin("t2", "editor");
    step("t2", "reading the film");
    step("t2", "staging 2 changes");
    expect(get("t2")?.steps).toEqual(["reading the film", "staging 2 changes"]);
  });

  test("finishing carries the reply, and the status says so", () => {
    begin("t3", "editor");
    finish("t3", { kind: "staged", described: ["Shot 1 runs 15s"] });
    expect(get("t3")?.status).toBe("done");
    expect((get("t3")?.reply as { kind: string }).kind).toBe("staged");
  });

  test("the steps survive finishing, so the card can still show its working", () => {
    begin("t4", "editor");
    step("t4", "reading the film");
    finish("t4", { kind: "staged" });
    expect(get("t4")?.steps).toEqual(["reading the film"]);
  });

  test("a turn nobody started is undefined, not an empty one that looks stuck", () => {
    expect(get("never")).toBeUndefined();
  });

  test("a step for an unknown turn is ignored rather than inventing one", () => {
    step("never", "x");
    expect(get("never")).toBeUndefined();
  });
});

describe("not growing forever", () => {
  test("old finished turns are dropped, because this is memory not a record", () => {
    // The durable copy is tool_calls. Holding every turn of a long session would
    // be a leak whose only symptom is a slow server days later.
    for (let i = 0; i < 80; i += 1) {
      begin(`bulk${i}`, "editor");
      finish(`bulk${i}`, { kind: "staged" });
    }
    expect(get("bulk0")).toBeUndefined();
    expect(get("bulk79")).toBeDefined();
  });
});
