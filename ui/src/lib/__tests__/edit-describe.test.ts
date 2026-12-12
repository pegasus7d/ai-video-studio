import { describe, expect, test } from "bun:test";
import { describeOp, shotNumber } from "@/lib/edit-describe";

/**
 * An op has to read back as the thing the person asked for. They typed English, and
 * a card showing `{"op":"retime","shot":"shot-0001","seconds":9}` is not a
 * confirmation — it is a puzzle.
 */
describe("shotNumber", () => {
  test("ids are zero-padded and zero-based; people count from one", () => {
    expect(shotNumber("shot-0000")).toBe(1);
    expect(shotNumber("shot-0011")).toBe(12);
  });

  test("an id it does not recognise does not crash the card", () => {
    expect(shotNumber("nonsense")).toBeUndefined();
  });
});

describe("describeOp", () => {
  test("retime names the shot and the absolute duration", () => {
    expect(describeOp({ op: "retime", shot: "shot-0001", seconds: 9 }))
      .toBe("Shot 2 runs 9s");
  });

  test("cut says what goes with it, because that is not obvious", () => {
    expect(describeOp({ op: "cut", shot: "shot-0003" }))
      .toBe("Cut shot 4, with its narration");
  });

  test("motion reads as English, not as a camelCase preset", () => {
    expect(describeOp({ op: "motion", shot: "shot-0000", preset: "zoomIn" }))
      .toBe("Shot 1 zooms in");
    expect(describeOp({ op: "motion", shot: "shot-0000", preset: "panLeft" }))
      .toBe("Shot 1 pans left");
  });

  test("level says louder or quieter rather than a signed number alone", () => {
    expect(describeOp({ op: "level", shot: "shot-0001", gainDb: 3 })).toBe("Shot 2 louder (+3dB)");
    expect(describeOp({ op: "level", shot: "shot-0001", gainDb: -6 })).toBe("Shot 2 quieter (-6dB)");
  });

  test("caption shows both words, since the change is the point", () => {
    expect(describeOp({ op: "caption", shot: "shot-0001", ordinal: 0, was: "forgot", text: "lost" }))
      .toBe('Shot 2 caption: "forgot" to "lost"');
  });

  test("a footage film's clip op reads as its verb and the clip it names", () => {
    expect(describeOp({ op: "move", clip: "clip-0002", after: "start" })).toBe("move clip-0002");
    expect(describeOp({ op: "transition", into: "clip-0001", kind: "crossfade", ms: 500 })).toBe("transition clip-0001");
  });
});

describe("the animate op (ADR 0027)", () => {
  test("reads as the shot moving, or staying still", () => {
    expect(describeOp({ op: "animate", shot: "shot-0002", on: true })).toBe("Animate shot 3");
    expect(describeOp({ op: "animate", shot: "shot-0000", on: false })).toBe("Shot 1 stays a still");
  });
});
