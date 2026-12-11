import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { hashJson } from "@core/hash.ts";
import { findChrome } from "@shared/browser-page.ts";
import { CLIPS, expectedFrame, frameOf, frameTimes, makeClips } from "./footage-clips.ts";

/**
 * The `footage` baseline (plan 07 §8, first act of S6): what Chrome's own `<video>`
 * seek gives, before any frame extraction is built. For each clip, every film frame
 * at 30 fps is seeked with `currentTime = n/30`, awaited on `seeked`, and the frame on
 * screen is read back from its colour. Two page loads; a frame is "identical" when
 * both loads show the same screenshot bytes, and "right" when it is the source frame
 * whose time has come.
 *
 *   bun run scripts/experiments/footage-native.ts
 */
declare const document: { querySelector(s: string): { currentTime: number; addEventListener(e: string, f: () => void, o: object): void } & object;
  createElement(s: string): { width: number; height: number; getContext(c: string): { drawImage(v: object, x: number, y: number, w: number, h: number): void; getImageData(x: number, y: number, w: number, h: number): { data: number[] } } } };

const dir = join(process.cwd(), "artifacts", "footage-corpus");
const paths = await makeClips(dir);
const browser = await chromium.launch({ executablePath: findChrome(), args: ["--disable-lcd-text", "--hide-scrollbars", "--allow-file-access-from-files"] });

async function load(clip: string, fps: number, frames: number, nudgeS = 0): Promise<{ shown: number[]; shots: string[]; ms: number }> {
  const page = await browser.newPage({ viewport: { width: 320, height: 320 } });
  const html = join(dir, "native.html");
  writeFileSync(html, `<body style="margin:0;background:#000"><video id="v" src="file://${clip}" muted preload="auto" style="width:320px;height:320px;object-fit:contain"></video></body>`);
  await page.goto(`file://${html}`);
  await page.waitForFunction(() => (document.querySelector("#v") as unknown as { readyState: number }).readyState >= 2);
  const shown: number[] = []; const shots: string[] = [];
  const started = Date.now();
  for (let n = 0; n < frames; n++) {
    const rgb = await page.evaluate(async (t: number) => {
      const v = document.querySelector("#v");
      await new Promise<void>((res) => { v.addEventListener("seeked", () => res(), { once: true }); v.currentTime = t; });
      const c = document.createElement("canvas"); c.width = 4; c.height = 4;
      const g = c.getContext("2d"); g.drawImage(v, 0, 0, 4, 4);
      const d = g.getImageData(2, 2, 1, 1).data;
      return [d[0], d[1], d[2]] as [number, number, number];
    }, n / fps + nudgeS);
    shown.push(frameOf(rgb[0]!, rgb[1]!, rgb[2]!));
    shots.push(hashJson([...await page.screenshot({ type: "png" })]));
  }
  const ms = Date.now() - started;
  await page.close();
  return { shown, shots, ms };
}

const FPS = 30;
for (const [i, c] of CLIPS.entries()) {
  const clip = paths[i]!;
  const times = await frameTimes(clip);
  const frames = Math.floor((c.seconds - 0.1) * FPS);
  const a = await load(clip, FPS, frames);
  const b = await load(clip, FPS, frames);
  const want = Array.from({ length: frames }, (_, n) => expectedFrame(times, n / FPS));
  const identical = a.shots.filter((h, n) => h === b.shots[n]).length;
  const right = a.shown.filter((f, n) => f === want[n]).length;
  const worst = Math.max(...a.shown.map((f, n) => Math.abs(f - want[n]!)));
  const nudged = await load(clip, FPS, frames, 0.001);
  const nudgedRight = nudged.shown.filter((f, n) => f === want[n]).length;
  console.log(`${c.name.padEnd(8)} seek n/fps + 1 ms: right frame ${nudgedRight}/${frames}, ${(nudged.ms / frames).toFixed(1)} ms/seek`);
  console.log(`${c.name.padEnd(8)} frames ${frames}  identical across loads ${identical}/${frames}  right frame ${right}/${frames}  worst off by ${worst}  ${(a.ms / frames).toFixed(1)} ms/seek`);
}
await browser.close();
