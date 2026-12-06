import { describe, expect, test } from "bun:test";
import { KenBurnsRect } from "@core/timeline.ts";
import { kenBurnsPair } from "@shared/kenburns.ts";
import { assTime, buildAss } from "@shared/ass.ts";

describe("kenBurnsPair", () => {
  test("every rect it produces is valid against the Timeline schema", () => {
    for (let seed = 0; seed < 64; seed++) {
      const { from, to } = kenBurnsPair({ seed });
      expect(() => KenBurnsRect.parse(from)).not.toThrow();
      expect(() => KenBurnsRect.parse(to)).not.toThrow();
    }
  });

  test("is deterministic in the seed — a re-render must match the first one", () => {
    expect(kenBurnsPair({ seed: 7 })).toEqual(kenBurnsPair({ seed: 7 }));
  });

  test("alternates direction so consecutive shots do not all drift the same way", () => {
    const even = kenBurnsPair({ seed: 2 });
    const odd = kenBurnsPair({ seed: 3 });
    expect(even.from.w).toBeGreaterThan(even.to.w); // zooming in
    expect(odd.from.w).toBeLessThan(odd.to.w);      // zooming out
  });

  test("always actually moves — a static rect pair would be a still, not a pan", () => {
    for (let seed = 0; seed < 16; seed++) {
      const { from, to } = kenBurnsPair({ seed });
      expect(from).not.toEqual(to);
    }
  });

  test("clamps an absurd zoom instead of emitting an invalid rect", () => {
    const { from, to } = kenBurnsPair({ seed: 0, zoom: 10 });
    expect(() => KenBurnsRect.parse(from)).not.toThrow();
    expect(() => KenBurnsRect.parse(to)).not.toThrow();
  });
});

describe("assTime", () => {
  test("formats H:MM:SS.cc", () => {
    expect(assTime(0)).toBe("0:00:00.00");
    expect(assTime(1500)).toBe("0:00:01.50");
    expect(assTime(61_234)).toBe("0:01:01.23");
    expect(assTime(3_661_000)).toBe("1:01:01.00");
  });

  test("never emits a negative timestamp", () => {
    expect(assTime(-500)).toBe("0:00:00.00");
  });
});

describe("buildAss", () => {
  const cues = [
    { text: "Once", startMs: 0, endMs: 400 },
    { text: "upon", startMs: 400, endMs: 820 },
  ];

  test("emits one Dialogue line per cue, in order", () => {
    const lines = buildAss(cues).split("\n").filter((l) => l.startsWith("Dialogue:"));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("0:00:00.00,0:00:00.40");
    expect(lines[1]).toContain("Narration,,0,0,0,,upon");
  });

  test("declares the styles and events sections ffmpeg needs", () => {
    const ass = buildAss(cues);
    expect(ass).toContain("[V4+ Styles]");
    expect(ass).toContain("[Events]");
    expect(ass).toContain("PlayResX: 1920");
  });

  test("escapes braces, which would otherwise open an override block", () => {
    expect(buildAss([{ text: "a {b} c", startMs: 0, endMs: 10 }])).toContain("a \\{b\\} c");
  });

  test("turns a newline into a hard break rather than breaking the file format", () => {
    const ass = buildAss([{ text: "one\ntwo", startMs: 0, endMs: 10 }]);
    expect(ass).toContain("one\\Ntwo");
    expect(ass.split("\n").filter((l) => l.startsWith("Dialogue:"))).toHaveLength(1);
  });

  test("an empty cue list still produces a valid header", () => {
    expect(buildAss([])).toContain("[Events]");
  });
});
