import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createWorker, PSM } from "tesseract.js";
import { runOrThrow } from "@core/sidecar.ts";
import { hashBytes } from "@core/hash.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/**
 * Words on a screenshot, with boxes — the `ocr` analysis `locate` reads (plan 07 §4.2,
 * [OSS §10]). `tesseract.js` (Apache-2.0) with the English model vendored by
 * `@tesseract.js-data/eng` (MIT), so nothing is fetched at run time.
 *
 * The image is prepared first, and each step was measured on the `demo` corpus's 25
 * text targets (`scripts/experiments/ocr-variants.ts`, `docs/experiments.md`):
 * doubled (at 1x, 15 px UI text was not read at all); thresholded to black and white;
 * and flipped wherever the neighbourhood is dark, so white-on-blue button text
 * becomes dark-on-white like everything else — a filled button beside a plain one
 * otherwise broke tesseract's line and lost BOTH (18/25 → 24/25). Read as sparse
 * text: a UI is islands of words, not paragraphs.
 *
 * Cached by the image's bytes, like every analysis artifact: the same screenshot is
 * read once. ponytail: a cache file, not an `ocr` stage; it becomes one when a demo
 * run, rather than a tool call, is what reads screenshots.
 */
export interface OcrWord {
  /** `w1`, `w2`… in reading order: the closed list a model picks from. */
  readonly id: string;
  readonly text: string;
  readonly conf: number;
  /** As fractions of the image. */
  readonly box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

/** Below this tesseract is mostly reading borders and icons as letters. Ours, from the fixture apps. */
const MIN_CONF = 50;
/** x2, black and white at luma 170, inverted where a 12 px blur of it is dark. */
const PREPARE = "scale=iw*2:ih*2:flags=lanczos,format=gray,geq=lum='if(gt(lum(X\\,Y)\\,170)\\,255\\,0)'," +
  "split[a][b];[b]gblur=sigma=12[m];[a][m]blend=all_expr='if(lt(B\\,128)\\,255-A\\,A)'";
const LANG = join(dirname(require.resolve("@tesseract.js-data/eng/package.json")), "4.0.0_best_int");

/**
 * `prepare` is the ffmpeg filter run first. The default is for UI screenshots; a photo
 * needs another (`PHOTO` in shared/no-text.ts) — its hard threshold at 170 erases the
 * mid-grey lettering FLUX draws on a dark sky.
 */
export async function ocrWords(image: string, cacheDir = "artifacts/ocr", prepare = PREPARE): Promise<OcrWord[]> {
  const bytes = readFileSync(image);
  const variant = prepare === PREPARE ? "" : `-${hashBytes(prepare).slice(0, 8)}`;
  const cached = join(cacheDir, `${hashBytes(bytes)}${variant}.json`);
  if (existsSync(cached)) return JSON.parse(readFileSync(cached, "utf8")) as OcrWord[];

  const tmp = mkdtempSync(join(tmpdir(), "avs-ocr-"));
  try {
    const big = join(tmp, "x2.png");
    const ffmpeg = await resolveFfmpeg();
    await runOrThrow(ffmpeg.path, ["-v", "error", "-y", "-i", image, "-filter_complex", prepare, big]);
    const size = await pngSize(big);
    const worker = await createWorker("eng", 1, { langPath: LANG, cacheMethod: "none", gzip: true });
    try {
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
      const { data } = await worker.recognize(big, {}, { blocks: true });
      const found = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)))
        .filter((w) => w.confidence >= MIN_CONF && /[\p{L}\p{N}]/u.test(w.text))
        .map((w, i) => ({
          id: `w${i + 1}`, text: w.text, conf: Math.round(w.confidence),
          box: {
            x: w.bbox.x0 / size.w, y: w.bbox.y0 / size.h,
            w: (w.bbox.x1 - w.bbox.x0) / size.w, h: (w.bbox.y1 - w.bbox.y0) / size.h,
          },
        }));
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(cached, JSON.stringify(found));
      return found;
    } finally {
      await worker.terminate();
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Width and height from a PNG's IHDR, which is all a box needs. */
async function pngSize(path: string): Promise<{ w: number; h: number }> {
  const b = readFileSync(path);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
