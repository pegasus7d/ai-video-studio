import { chromium, type Browser, type Page } from "playwright-core";
import { existsSync } from "node:fs";
import type { FrameSource } from "@shared/frame-loop.ts";

/**
 * The page's own globals, which exist in the browser and not in this process.
 * Declared rather than pulled in via "dom" lib: this file runs in Bun, and a DOM
 * lib here would make every other file think it had a document.
 */
declare const window: { __timelines?: Record<string, { seek(t: number): void }>; __loading?: Array<Promise<unknown>> };
declare const document: { querySelector(s: string): Element | null };
declare function getComputedStyle(el: Element): { getPropertyValue(p: string): string };
interface Element { readonly nodeName: string }

/**
 * A Chrome holding one composition, behind the smallest interface the frame loop
 * needs.
 *
 * `playwright-core` deliberately, not `playwright`: core downloads no browsers.
 * This machine already has Chrome, and a 150 MB download on first render would be
 * a poor trade in a project whose premise is that it owns its own dependencies.
 *
 * Determinism rests on two things here. `--force-device-scale-factor=1` and an
 * exact viewport, so a frame is the size it claims; and `--disable-lcd-text`,
 * because subpixel antialiasing makes text render differently depending on what
 * is behind it, which is invisible to a person and visible to a byte comparison.
 */
export interface CompositionPage extends FrameSource {
  close(): Promise<void>;
  /**
   * Where an element actually is, in viewport pixels.
   *
   * For asserting GEOMETRY, which a screenshot cannot do without a JPEG decoder
   * and which is exactly where the bugs were: a Ken Burns transform written in
   * the wrong order still produces a plausible-looking frame, and so does a
   * composition photographed from the corner. Both are obvious as numbers.
   */
  rect(selector: string): Promise<{ x: number; y: number; width: number; height: number } | undefined>;
  /**
   * One computed style value, for asserting things a screenshot cannot show.
   *
   * A crossfade between two images of the same colour is invisible in pixels and
   * obvious in opacity — and the mock image provider emits one flat red, so
   * pixels could never have proved the transition works.
   */
  style(selector: string, property: string): Promise<string | undefined>;
  /**
   * Evaluate a script in the page; the pixel audit's door (`pixel-check/audit.ts`).
   * A string because this file has no DOM types, and giving it them would make every
   * other Bun file believe it had a document.
   */
  evaluate<R>(script: string): Promise<R>;
  /** A lossless capture of part of the frame, for measuring rather than encoding. */
  png(clip?: { x: number; y: number; width: number; height: number }): Promise<Uint8Array>;
}

export interface OpenOptions {
  readonly url: string;
  /** The composition's own size, in CSS pixels. The page is laid out at this size. */
  readonly width: number;
  readonly height: number;
  /**
   * Device pixels per CSS pixel. Below 1 this renders the SAME layout into fewer
   * pixels, which is the cheap-preview knob.
   *
   * Shrinking the viewport instead is the obvious mistake and it was made here:
   * the page stays 1920 CSS pixels wide, so a 960-wide viewport photographs the
   * top-left quarter of it. The images filled the frame either way, so the render
   * looked right — and every caption, which lives at the bottom centre, was
   * outside the picture.
   */
  readonly deviceScaleFactor?: number;
  readonly executablePath?: string;
  /** Which registered timeline to seek. One composition today; the contract allows many. */
  readonly compositionId?: string;
}

/** Where a Mac keeps the browsers it already has. */
const CANDIDATES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
];

export function findChrome(): string {
  const found = CANDIDATES.find((p) => existsSync(p));
  if (found === undefined) {
    throw new Error(
      "no Chrome found. Install Google Chrome, or set " +
        "providers.browser/hyperframes.chrome to an executable path.",
    );
  }
  return found;
}

export async function openComposition(opts: OpenOptions): Promise<CompositionPage> {
  const browser: Browser = await chromium.launch({
    executablePath: opts.executablePath ?? findChrome(),
    // File access: a Lottie player imports its module and WASM beside the page, which
    // Chrome otherwise refuses from a file URL (origin "null").
    args: ["--disable-lcd-text", "--hide-scrollbars", "--allow-file-access-from-files"],
  });
  const page: Page = await browser.newPage({
    viewport: { width: opts.width, height: opts.height },
    deviceScaleFactor: opts.deviceScaleFactor ?? 1,
  });
  await page.goto(opts.url, { waitUntil: "load" });

  const id = opts.compositionId ?? "main";
  // A composition that never registered its timeline would otherwise render the
  // first frame 2900 times, which reads as a working render of a still image.
  await page.waitForFunction(
    (key: string) => window.__timelines?.[key] !== undefined,
    id,
    { timeout: 10_000 },
  );
  // A player that loads asynchronously (a Lottie's WASM) pushes its promise here while
  // the page parses; the first frame waits for it rather than drawing an empty canvas.
  await page.evaluate(() => Promise.all(window.__loading ?? []));

  return {
    async seek(seconds) {
      await page.evaluate(
        ([key, t]) => { window.__timelines?.[key]?.seek(t); },
        [id, seconds] as [string, number],
      );
    },
    async shot() {
      // JPEG, not PNG: a 1080p PNG is ~3 MB and the pipe is the bottleneck. At
      // quality 95 the difference survives h264 encoding no better than the
      // encoder's own loss.
      return page.screenshot({ type: "jpeg", quality: 95 });
    },
    async rect(selector) {
      const el = await page.$(selector);
      return (await el?.boundingBox()) ?? undefined;
    },
    async style(selector, property) {
      return page.evaluate(
        ([sel, prop]) => {
          const el = document.querySelector(sel);
          return el === null ? undefined : getComputedStyle(el).getPropertyValue(prop);
        },
        [selector, property] as [string, string],
      );
    },
    evaluate: async <R>(script: string) => (await page.evaluate(script)) as R,
    async png(clip) {
      return page.screenshot({ type: "png", ...(clip === undefined ? {} : { clip }) });
    },
    async close() {
      await browser.close();
    },
  };
}
