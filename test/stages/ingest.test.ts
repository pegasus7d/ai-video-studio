import { describe, expect, test } from "bun:test";
import stage from "@stages/ingest/stage.ts";

describe("ingest stage", () => {
  test("declares its kind and upstream", () => {
    expect(stage.kind).toBe("ingest");
    expect(stage.upstream).toEqual([]);
  });

  // plan() against a real video/ folder, unit ids in name order: compose-footage.test.ts.
});
