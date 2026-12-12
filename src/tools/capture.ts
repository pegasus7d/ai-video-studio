import { createHash } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";
import { defineTool } from "@core/tool.ts";
import { captureWalkthrough, CaptureStep } from "@shared/capture.ts";

/**
 * Script a walkthrough of a web app and keep what it shows (plan 07 §4.2): a
 * screenshot before each step and an events file with every target's box, so a
 * demo's click points are exact. Host-only: its steps are a list, which the local
 * caller's flat decision schema cannot say — a person or a host writes the script.
 */
export default defineTool({
  meta: {
    name: "capture",
    mutates: false,
    costs: "ms",
    local: false,
    summary: "Click through a web app with Playwright; a screenshot per step and where each target was.",
  },
  input: z.strictObject({
    url: z.string().min(1).describe("The app's URL (http, https or file)."),
    steps: z.array(CaptureStep).min(1).max(40).describe("In order: click, type into or hover a target, named by its visible text or css=<selector>."),
    width: z.number().int().min(320).max(3840).default(1280),
    height: z.number().int().min(240).max(2160).default(720),
    out: z.string().optional().describe("Folder for the screenshots and events.json; default artifacts/capture/<hash of the script>."),
  }),
  output: z.strictObject({ out: z.string(), events: z.string(), screens: z.array(z.string()) }),
  run: async ({ url, steps, width, height, out }) => {
    const dir = out ?? join("artifacts", "capture",
      createHash("sha256").update(JSON.stringify({ url, steps, width, height })).digest("hex").slice(0, 16));
    const events = await captureWalkthrough({ url, steps, width, height, out: dir });
    return { out: dir, events: join(dir, "events.json"), screens: [...events.steps.map((s) => s.screen), events.after] };
  },
});
