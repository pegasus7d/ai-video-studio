import { describe, expect, test } from "bun:test";
import { EditOp, foldLog } from "@core/edits.ts";

describe("two vocabularies in one log", () => {
  test("an overlay (no shot) folds as a block, never as a clip op", () => {
    const e = foldLog([
      EditOp.parse({ op: "overlay", block: "stat-counter", at: 1, seconds: 3 }),
      EditOp.parse({ op: "move", clip: "clip-0002", after: "start" }),
    ]);
    expect(e.overlays?.map((o) => o.block)).toEqual(["stat-counter"]);
    expect(e.clips?.map((c) => c.op)).toEqual(["move"]);
  });
});
