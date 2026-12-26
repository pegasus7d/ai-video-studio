import type { OcrWord } from "@shared/ocr.ts";

/**
 * No fake lettering in generated pictures.
 *
 * FLUX cannot spell: asked for "each color labeled" it draws "The disertcolors trough,
 * togeth" — 'why the sky is blue' had it in 3 of 4 shots. The beats schema already says
 * "no text" and the 7B writes "labeled", "diagrammed", "a ruler with a spectrum line
 * marked" anyway, so the fix lives in the harness, not in the model: scrub the prompt
 * before the image model sees it (`noText`), then read what came back and regenerate
 * once if it reads words (`verifyNoText`). Labels belong in a motion-graphics block,
 * which sets real type; a picture should never be asked for them.
 *
 * The tail stays negative although FLUX has no negative prompt: two positive tails drew
 * more captions, not fewer (docs/experiments.md, "Inference audit fixes").
 */
export const NO_TEXT_TAIL = ", no text, no letters";

/** Words that ask a picture for lettering. Word-bounded: "design" and "signal" survive. */
const ASKS_FOR_TEXT = new RegExp(
  "\\b(label\\w*|diagram\\w*|chart\\w*|graphs?|infographics?|signs?|signage|signposts?|caption\\w*|" +
    "written|writing|words?|letters?|lettering|texts?|typography|titled?|titles|headlines?|posters?|" +
    "banners?|annotat\\w*|rulers?|mark(ed|ings?)|numbers?|numerals?)\\b",
  "giu",
);
/** A noun that asks for text is the clause's subject: "a diagram showing" becomes "a scene showing". */
const TEXT_NOUN = /\b(diagrams?|charts?|graphs?|infographics?|rulers?|signs?|signposts?|posters?|banners?)\b/giu;
/** A quoted string is the strongest ask of all: 'OPEN' in neon. */
const QUOTED = /(["'‘“])[^"'’”]{1,40}["'’”]/gu;

/**
 * The prompt without anything that asks for lettering, plus the tail.
 *
 * The first clause is the subject, so it is kept with only the asking words cut out;
 * any LATER clause that asks for text is dropped whole — "with each color labeled or
 * indicated by separate beams" is about the label, and half of it is noise. Idempotent,
 * so a prompt scrubbed twice hashes as one artifact.
 */
export function noText(prompt: string): string {
  const body = prompt.endsWith(NO_TEXT_TAIL) ? prompt.slice(0, -NO_TEXT_TAIL.length) : prompt;
  const clauses = body.replace(QUOTED, "").split(/(?<=[,;.])/u);
  const kept = clauses
    .map((c, i) => (i === 0 ? c.replace(TEXT_NOUN, "scene").replace(ASKS_FOR_TEXT, "") : c))
    .filter((c, i) => i === 0 || !new RegExp(ASKS_FOR_TEXT.source, "iu").test(c));
  const tidy = kept.join("")
    .replace(/\s{2,}/gu, " ")
    .replace(/\s+([,;.])/gu, "$1")
    .replace(/,\s*,/gu, ",")
    .replace(/[\s,;]+$/u, "")
    .trim();
  return `${tidy}${NO_TEXT_TAIL}`;
}

/**
 * The words OCR is SURE of: three letters or more at confidence 80+.
 *
 * Calibrated on 33 real generations (docs/experiments.md): photo texture reads as
 * fragments — "vo:67", "Pan:53" — never two confident words; drawn lettering reads
 * 2-18 of them. Two or more is text.
 */
export function textIn(words: ReadonlyArray<OcrWord>): string[] {
  return words.filter((w) => w.conf >= 80 && /^\p{L}{3,}/u.test(w.text)).map((w) => w.text);
}

export const TEXT_WORDS = 2;

/**
 * How a photo is prepared for OCR: doubled and grey, left to tesseract's own binarising.
 * `ocrWords`' default thresholds at luma 170 for UI screenshots, which erased the
 * mid-grey caption FLUX drew across a dark sunset; this read it, and on the 33 images
 * measured it flags all 9 with lettering and none of the 24 without.
 */
export const PHOTO = "scale=iw*2:ih*2:flags=lanczos,format=gray";

type Result = { readonly unitId: string } &
  ({ readonly ok: true; readonly paths: ReadonlyArray<string> } | { readonly ok: false });

/**
 * Generate, read each image, and regenerate ONCE — with the next seed — any that reads
 * words. Clean images stream out as they come; retries go as one second batch, so the
 * model is loaded twice at most rather than per unit (ADR 0004). A retry that still
 * reads words is kept and noted: a third try is a loop, and the note is what a person
 * acts on.
 */
export async function* verifyNoText<J extends { readonly unitId: string; readonly seed: number }, R extends Result>(
  jobs: ReadonlyArray<J>,
  generate: (batch: ReadonlyArray<J>) => AsyncIterable<R>,
  read: (imagePath: string) => Promise<ReadonlyArray<string>>,
  note: (unitId: string, message: string) => void,
): AsyncIterable<R> {
  const again: J[] = [];
  const quote = (words: ReadonlyArray<string>): string => words.slice(0, 5).join(" ");
  for await (const result of generate(jobs)) {
    const words = result.ok && result.paths[0] !== undefined ? await read(result.paths[0]) : [];
    const job = jobs.find((j) => j.unitId === result.unitId);
    if (words.length < TEXT_WORDS || job === undefined) {
      yield result;
      continue;
    }
    note(result.unitId, `text in image (OCR read "${quote(words)}"): regenerating with seed ${job.seed + 1}`);
    again.push({ ...job, seed: job.seed + 1 });
  }
  if (again.length === 0) return;
  for await (const result of generate(again)) {
    const words = result.ok && result.paths[0] !== undefined ? await read(result.paths[0]) : [];
    if (words.length >= TEXT_WORDS) note(result.unitId, `still reads "${quote(words)}" after one retry; kept`);
    yield result;
  }
}
