import { existsSync } from "node:fs";
import { z } from "zod";
import { defineTool } from "@core/tool.ts";
import { locate } from "@shared/locate.ts";
import { modelPick } from "@shared/locate-model.ts";
import { ocrWords } from "@shared/ocr.ts";

/**
 * "The Export button" → a point on a screenshot (plan 07 §4.2). Local OCR reads the
 * words; the local model picks one id from that closed list, or asks. The point is
 * the word's centre, as a fraction of the screenshot — what a demo step's `point` is.
 */
export default defineTool({
  meta: {
    name: "locate",
    mutates: false,
    costs: "ms",
    // Not offered to the director's loop: the local model's work is INSIDE this tool, and
    // the loop has no demo op to use a point with yet. Adding it would change the decision
    // schema the `edit` corpus is measured under, for nothing.
    local: false,
    summary: "Where a labelled thing is on a screenshot, read by OCR and picked by name; asks when it has no label.",
  },
  input: z.strictObject({
    image: z.string().min(1).describe("Path to the screenshot (PNG)."),
    target: z.string().min(1).describe("What to point at, in words: \"the Export button\"."),
  }),
  output: z.strictObject({
    found: z.boolean(),
    id: z.string().optional(),
    text: z.string().optional(),
    point: z.strictObject({ x: z.number(), y: z.number() }).optional(),
    box: z.strictObject({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).optional(),
    ask: z.string().optional(),
  }),
  run: async ({ image, target }) => {
    if (!existsSync(image)) throw new Error(`no screenshot at ${image}`);
    return locate(target, await ocrWords(image), modelPick());
  },
});
