import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CaptureEvents } from "@shared/capture.ts";
import { locate, textPick, type OcrWord } from "@shared/locate.ts";
import { ocrWords } from "@shared/ocr.ts";

/**
 * `locate` for a text-only model (plan 07 §4.2): local OCR turns a screenshot into a
 * closed list of labelled boxes, and the model picks ONE id from it for "the Export
 * button" — or asks. It never gives a coordinate, and an id that is not on the list
 * is a question, not a guess.
 */
const shot = "evals/demo/fixtures/invoices/locate/step-01.png";
const truth = CaptureEvents.parse(JSON.parse(readFileSync("evals/demo/fixtures/invoices/locate/events.json", "utf8")));
const boxOf = (target: string) => truth.steps.find((s) => s.target === target)!.box;
const inside = (p: { x: number; y: number }, b: { x: number; y: number; w: number; h: number }) =>
  p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;

const words: OcrWord[] = [
  { id: "w1", text: "Invoices", conf: 95, box: { x: 0.19, y: 0.12, w: 0.08, h: 0.03 } },
  { id: "w2", text: "Export", conf: 96, box: { x: 0.29, y: 0.19, w: 0.04, h: 0.02 } },
  { id: "w3", text: "Filter", conf: 96, box: { x: 0.36, y: 0.19, w: 0.03, h: 0.02 } },
];

describe("ocr", () => {
  test("reads the toolbar of a real screenshot, with boxes on the words, and caches what it read", async () => {
    const cache = mkdtempSync(join(tmpdir(), "avs-ocr-"));
    const read = await ocrWords(shot, cache);
    const exp = read.find((w) => w.text === "Export");
    expect(exp).toBeDefined();
    expect(inside({ x: exp!.box.x + exp!.box.w / 2, y: exp!.box.y + exp!.box.h / 2 }, boxOf("Export"))).toBe(true);
    expect(new Set(read.map((w) => w.id)).size).toBe(read.length);
    const again = await ocrWords(shot, cache);
    expect(again).toEqual(read);
    expect(existsSync(cache)).toBe(true);
  }, 120_000);
});

describe("locate", () => {
  test("the model sees a closed list, and its pick comes back as that word's box and centre", async () => {
    let shown = "";
    const r = await locate("the Export button", words, async (_t, list) => { shown = list; return { id: "w2" }; });
    expect(shown).toContain('w2 "Export"');
    expect(r).toEqual({ found: true, id: "w2", text: "Export", box: words[1]!.box, point: { x: 0.31, y: 0.2 } });
  });

  test("an id that is not on the list is a question, never a guess", async () => {
    const r = await locate("the Export button", words, async () => ({ id: "w9" }));
    expect(r.found).toBe(false);
  });

  test("when the model asks, the question comes back", async () => {
    const r = await locate("the bell", words, async () => ({ id: "none", ask: "Which icon is the bell?" }));
    expect(r).toEqual({ found: false, ask: "Which icon is the bell?" });
  });

  test("the no-model baseline matches a word the request names, and asks when none does", async () => {
    expect(await locate("the Export button", words, textPick)).toMatchObject({ found: true, id: "w2" });
    expect((await locate("the notifications bell", words, textPick)).found).toBe(false);
  });
});
