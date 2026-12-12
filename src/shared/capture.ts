import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Locator, type Page } from "playwright-core";
import { z } from "zod";
import { findChrome } from "@shared/browser-page.ts";

/**
 * A scripted walkthrough of a web app (plan 07 §4.2, [OSS §9]): Playwright performs
 * each step and writes what the viewer would see before it — a screenshot — plus an
 * events file with exactly where the step's target was. A click point is therefore
 * MEASURED, not detected from pixels afterwards; `locate` exists for screenshots
 * nobody scripted.
 *
 * A target is visible text ("Export") or, prefixed `css=`, a selector. Text is matched
 * exactly first, then as a substring; more than one match takes the first visible.
 * One that is not on the page is an error naming it, never a click somewhere else.
 */
const unit = z.number().min(0).max(1);
export const CaptureStep = z.strictObject({
  do: z.enum(["click", "type", "hover"]),
  target: z.string().min(1),
  /** For `type`. */
  text: z.string().optional(),
  /** The narration word the click should land on (`sync-points.ts`). */
  say: z.string().optional(),
});

export const CaptureEvents = z.strictObject({
  url: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  steps: z.array(z.strictObject({
    index: z.number().int().nonnegative(),
    do: CaptureStep.shape.do,
    target: z.string(),
    /** File name in the capture folder, taken before the step acts. */
    screen: z.string(),
    /** The target's box and its centre, as fractions of the screenshot. */
    box: z.strictObject({ x: unit, y: unit, w: unit, h: unit }),
    point: z.strictObject({ x: unit, y: unit }),
    /** What the target says on screen; empty for a field or an icon. */
    label: z.string(),
    say: z.string().optional(),
    /** Since the page loaded. */
    tMs: z.number().int().nonnegative(),
  })),
  /** The screen after the last step. */
  after: z.string(),
});
export type CaptureStep = z.infer<typeof CaptureStep>;
export type CaptureEvents = z.infer<typeof CaptureEvents>;

interface CaptureOptions {
  readonly url: string;
  readonly steps: ReadonlyArray<CaptureStep>;
  readonly out: string;
  readonly width?: number;
  readonly height?: number;
  readonly executablePath?: string;
}

export async function captureWalkthrough(opts: CaptureOptions): Promise<CaptureEvents> {
  const width = opts.width ?? 1280;
  const height = opts.height ?? 720;
  mkdirSync(opts.out, { recursive: true });
  const browser = await chromium.launch({ executablePath: opts.executablePath ?? findChrome(), args: ["--hide-scrollbars"] });
  try {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    await page.goto(opts.url, { waitUntil: "load" });
    const t0 = Date.now();
    const clip = (v: number) => Math.min(1, Math.max(0, v));
    const steps: CaptureEvents["steps"] = [];
    for (const [index, step] of opts.steps.entries()) {
      const el = await find(page, step.target);
      const b = await el.boundingBox();
      if (b === null) throw new Error(`step ${index + 1}: "${step.target}" is on the page but not drawn`);
      const screen = `step-${String(index + 1).padStart(2, "0")}.png`;
      writeFileSync(join(opts.out, screen), await page.screenshot({ type: "png" }));
      const box = { x: clip(b.x / width), y: clip(b.y / height), w: 0, h: 0 };
      box.w = clip((b.x + b.width) / width) - box.x;
      box.h = clip((b.y + b.height) / height) - box.y;
      const label = (await el.evaluate((n) => (n as unknown as { innerText?: string }).innerText ?? "")).trim();
      steps.push({
        index, do: step.do, target: step.target, screen, box,
        point: { x: box.x + box.w / 2, y: box.y + box.h / 2 }, label,
        ...(step.say === undefined ? {} : { say: step.say }), tMs: Date.now() - t0,
      });
      if (step.do === "click") await el.click();
      else if (step.do === "hover") await el.hover();
      else await el.fill(step.text ?? "");
      // ponytail: a fixed settle; wait on a named selector when an app animates longer than this.
      await page.waitForTimeout(150);
    }
    writeFileSync(join(opts.out, "after.png"), await page.screenshot({ type: "png" }));
    const events: CaptureEvents = { url: opts.url, width, height, steps, after: "after.png" };
    writeFileSync(join(opts.out, "events.json"), JSON.stringify(events, null, 2));
    return events;
  } finally {
    await browser.close();
  }
}

async function find(page: Page, target: string): Promise<Locator> {
  const tries = target.startsWith("css=")
    ? [page.locator(target.slice(4))]
    : [page.getByText(target, { exact: true }), page.getByText(target)];
  for (const loc of tries) {
    const n = await loc.count();
    for (let i = 0; i < n; i++) if (await loc.nth(i).isVisible()) return loc.nth(i);
  }
  throw new Error(`no visible "${target}" on ${page.url()}`);
}
