import { describe, expect, test } from "bun:test";
import stage from "@stages/transcribe/stage.ts";

describe("transcribe stage", () => {
  test("declares its kind and upstream", () => {
    expect(stage.kind).toBe("transcribe");
    expect(stage.upstream).toEqual(["ingest"]);
  });

  // TODO: plan() from real upstream artifacts, and assert the unitIds are stable —
  // resume matches units by id, so a wobbling split silently reruns everything.
});
