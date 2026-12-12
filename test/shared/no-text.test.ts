import { describe, expect, test } from "bun:test";
import { NO_TEXT_TAIL, noText, textIn, verifyNoText } from "@shared/no-text.ts";
import type { OcrWord } from "@shared/ocr.ts";

/**
 * FLUX cannot spell. Asked for "each color labeled" it draws "The disertcolors trough,
 * togeth" — the owner saw exactly that in 'why the sky is blue'. The beats schema already
 * said "no text"; the 7B wrote "labeled", "diagrammed" and "a ruler with a spectrum line
 * marked" anyway. So the harness scrubs, then reads the result and retries once.
 */
const SKY = [
  "A beam of sunlight splitting into a rainbow spectrum on a celestial background, with each color labeled or indicated by separate beams of light of different lengths and hues, indicating their wavelengths. The narrator points at the diagrammed spectrum as they speak.. cinematic still, muted colour grade",
  "Close-up of a ruler with a spectrum line marked, showing the distance between different colored lights, with blue indicated as closer to one end.. cinematic still, muted colour grade",
  "A diagram showing sunlight entering a cloud or foggy environment, with blue light represented by numerous small arrows scattering in various directions.. cinematic still, muted colour grade",
  "A shop sign with the words 'OPEN' written in neon, a chart of numbers and letters on the wall, captioned.. cinematic still",
];
const ASKS = /\b(label\w*|diagram\w*|chart\w*|signs?|caption\w*|written|writing|words?|letters?|lettering|ruler\w*|mark(ed|ings?)|numbers?)\b/iu;

describe("noText", () => {
  for (const prompt of SKY) {
    test(`asks for no lettering: ${prompt.slice(0, 40)}…`, () => {
      const out = noText(prompt);
      expect(out.replace(NO_TEXT_TAIL, "")).not.toMatch(ASKS);
      expect(out.endsWith(NO_TEXT_TAIL)).toBe(true);
    });
  }

  test("keeps the picture: subject and look survive", () => {
    const out = noText(SKY[0]!);
    expect(out).toContain("rainbow spectrum");
    expect(out).toContain("cinematic still, muted colour grade");
  });

  test("a clean prompt only gains the tail", () => {
    const clean = "A wide shot of a clear blue sky with fluffy white clouds. cinematic still";
    expect(noText(clean)).toBe(`${clean}${NO_TEXT_TAIL}`);
  });

  test("is idempotent, so a scrubbed prompt hashes the same twice", () => {
    expect(noText(noText(SKY[1]!))).toBe(noText(SKY[1]!));
  });
});

const word = (text: string, conf: number): OcrWord => ({ id: "w", text, conf, box: { x: 0, y: 0, w: 0, h: 0 } });

describe("textIn", () => {
  test("photo texture reads as short or doubtful fragments, and is not text", () => {
    expect(textIn([word("A", 89), word("vo", 67), word("Pan", 53), word("LINN", 94)])).toEqual(["LINN"]);
  });

  test("drawn lettering reads as confident words", () => {
    expect(textIn([word("The", 93), word("trrough,", 86), word("colors", 93), word("ic", 93)]))
      .toEqual(["The", "trrough,", "colors"]);
  });
});

describe("verifyNoText", () => {
  const run = async (texty: (unitId: string, seed: number) => boolean) => {
    const notes: string[] = [];
    const calls: Array<Array<{ unitId: string; seed: number }>> = [];
    const jobs = [{ unitId: "a", seed: 1 }, { unitId: "b", seed: 2 }];
    const out: Array<{ unitId: string; path: string }> = [];
    const gen = async function* (batch: ReadonlyArray<{ unitId: string; seed: number }>) {
      calls.push([...batch]);
      for (const j of batch) yield { unitId: j.unitId, ok: true as const, paths: [`${j.unitId}@${j.seed}`] };
    };
    const read = async (path: string) => {
      const [u, s] = path.split("@");
      return texty(u!, Number(s)) ? ["The", "colors"] : [];
    };
    for await (const r of verifyNoText(jobs, gen, read, (u, m) => notes.push(`${u}: ${m}`))) {
      if (r.ok) out.push({ unitId: r.unitId, path: r.paths[0]! });
    }
    return { notes, calls, out };
  };

  test("a clean batch is one generation and no note", async () => {
    const { notes, calls, out } = await run(() => false);
    expect(calls).toHaveLength(1);
    expect(notes).toEqual([]);
    expect(out.map((o) => o.path)).toEqual(["a@1", "b@2"]);
  });

  test("an image that reads words is regenerated once with the next seed, and noted", async () => {
    const { notes, calls, out } = await run((u, s) => u === "a" && s === 1);
    expect(calls[1]).toEqual([{ unitId: "a", seed: 2 }]);
    expect(out.map((o) => o.path)).toEqual(["b@2", "a@2"]);
    expect(notes).toEqual(['a: text in image (OCR read "The colors"): regenerating with seed 2']);
  });

  test("once only: a retry that still reads words is kept, and says so", async () => {
    const { notes, calls, out } = await run((u) => u === "a");
    expect(calls).toHaveLength(2);
    expect(out.map((o) => o.path)).toEqual(["b@2", "a@2"]);
    expect(notes[1]).toBe('a: still reads "The colors" after one retry; kept');
  });
});
