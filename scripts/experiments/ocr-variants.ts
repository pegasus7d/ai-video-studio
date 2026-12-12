#!/usr/bin/env bun
/**
 * Which OCR preparation reads the `demo` corpus's 25 text targets (plan 07 S8). A target
 * counts when a word read with confidence ≥ 50 has its centre inside the target's
 * captured box. Run: `bun run scripts/experiments/ocr-variants.ts` (minutes).
 */
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { createWorker } from "tesseract.js";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { CaptureEvents } from "@shared/capture.ts";
const LANG = join(dirname(require.resolve("@tesseract.js-data/eng/package.json")), "4.0.0_best_int");
const cases = JSON.parse(readFileSync("evals/demo/cases.json", "utf8")).locate.filter((c: {icon?: boolean}) => !c.icon);
const ff = (await resolveFfmpeg()).path;
const X2 = "scale=iw*2:ih*2:flags=lanczos";
const T = `${X2},format=gray,geq=lum='if(gt(lum(X\\,Y)\\,170)\\,255\\,0)'`;
const D = (k: number) => `${X2},format=gray,split[a][b];[b]gblur=sigma=10[bb];[a][bb]blend=all_expr='255-min(255\\,${k}*abs(A-B))'`;
const F = (sg: number) => `${T},split[a][b];[b]gblur=sigma=${sg}[bb];[a][bb]blend=all_expr='if(lt(B\\,128)\\,255-A\\,A)'`;
/** Every variant tried, in the order tried (docs/experiments.md, plan 07 S8). "+neg" adds a pass on the negative. */
const variants: Array<[string, string, string]> = [
  ["x2 psm11", X2, "11"], ["x2 psm3", X2, "3"], ["x3 psm11", "scale=iw*3:ih*3:flags=lanczos", "11"],
  ["x2 gray psm11", `${X2},format=gray`, "11"], ["x2 psm11 +neg", X2, "11+neg"],
  ["x2 thr psm11", T, "11"], ["x2 thr psm3", T, "3"], ["x2 thr psm11 +neg", T, "11+neg"],
  ["x2 diff4 psm11", D(4), "11"], ["x2 diff4 psm3", D(4), "3"], ["x2 diff3 psm11", D(3), "11"],
  ["x2 flip20 psm11", F(20), "11"], ["x2 flip20 psm3", F(20), "3"], ["x2 flip12 psm11 (adopted)", F(12), "11"],
];
const worker = await createWorker("eng", 1, { langPath: LANG, cacheMethod: "none", gzip: true });
for (const [name, vf, psm] of variants) {
  let hit = 0; const t0 = Date.now(); const missed: string[] = [];
  for (const app of [...new Set(cases.map((c: {app: string}) => c.app))] as string[]) {
    const ev = CaptureEvents.parse(JSON.parse(readFileSync(`evals/demo/fixtures/${app}/locate/events.json`, "utf8")));
    const tmp = mkdtempSync(join(tmpdir(), "x"));
    const words: Array<{ text: string; cx: number; cy: number }> = [];
    for (const neg of psm.includes("neg") ? [false, true] : [false]) {
      const out = join(tmp, `b${neg}.png`);
      await runOrThrow(ff, ["-v", "error", "-y", "-i", `evals/demo/fixtures/${app}/locate/step-01.png`, "-filter_complex", vf + (neg ? ",negate" : ""), out]);
      const b = readFileSync(out); const W = b.readUInt32BE(16), H = b.readUInt32BE(20);
      await worker.setParameters({ tessedit_pageseg_mode: psm.split("+")[0] as never });
      const { data } = await worker.recognize(out, {}, { blocks: true });
      for (const w of (data.blocks ?? []).flatMap((bl) => bl.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words))))
        if (w.confidence >= 50) words.push({ text: w.text, cx: (w.bbox.x0 + w.bbox.x1) / 2 / W, cy: (w.bbox.y0 + w.bbox.y1) / 2 / H });
    }
    rmSync(tmp, { recursive: true });
    for (const c of cases.filter((c: {app: string}) => c.app === app)) {
      const box = ev.steps.find((s) => s.target === c.target)!.box;
      const ok = words.some((w) => w.cx >= box.x && w.cx <= box.x + box.w && w.cy >= box.y && w.cy <= box.y + box.h);
      if (ok) hit++; else missed.push(c.target);
    }
  }
  console.log(`${name}: ${hit}/${cases.length} in ${Date.now() - t0} ms; missed ${missed.join(", ")}`);
}
await worker.terminate();
