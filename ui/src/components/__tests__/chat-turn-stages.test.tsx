import { describe, expect, test } from "bun:test";
import { shownStages } from "@/components/chat-turn";

describe("run card stages", () => {
  test("a stage the profile never routes gets no row; one skipped for a reason keeps it", () => {
    const shown = shownStages([
      { stage: "image", status: "done" },
      { stage: "ingest", status: "skipped", skipReason: "routed to none or unrouted" },
      { stage: "music", status: "skipped", skipReason: "no bed for a short" },
    ]).map((s) => s.stage);
    expect(shown).toEqual(["image", "music"]);
  });
});
