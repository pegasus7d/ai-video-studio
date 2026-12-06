/**
 * Decide which beats need a SUPPLIED image and which can be generated.
 *
 * A diffusion model cannot produce a specific person, but it is good at a rain-slick
 * street. Splitting on that is the whole point: use photographs where identity matters,
 * generate where it does not.
 *
 * The decision is a filename match, not a model call — so it is inspectable, free, and
 * gives the same answer every run. Name a file `peter.png` and every beat mentioning
 * Peter uses it.
 */
export interface SuppliedImage {
  readonly path: string;
  /** Lowercased words from the filename, minus any ordering prefix and extension. */
  readonly keys: ReadonlyArray<string>;
}

/**
 * Words too common to identify anything. A length threshold is not enough: "the" is
 * three characters and would match every beat ever written.
 */
const STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "into", "onto", "over", "under", "img", "image",
  "photo", "still", "shot", "pic", "final", "new", "day", "one", "two", "ref",
  // Generic nouns a filename may contain that would otherwise match any narration:
  // "spider-man-suit.webp" must not claim every beat that says "the man under the mask".
  "man", "woman", "boy", "girl", "guy", "hero", "city", "scene", "suit",
  // Two-letter function words, now that short keys are allowed for names like "mj".
  "of", "in", "on", "at", "to", "by", "is", "it", "as", "or", "an", "a",
]);

/** `03-peter-parker.png` -> keys ["peter", "parker", "peter parker"] */
export function keysFor(fileName: string): string[] {
  const stem = fileName
    .replace(/^.*\//u, "")
    .replace(/\.[^.]+$/u, "")
    .replace(/^[0-9]+[-_\s]*/u, "")
    .toLowerCase();
  const words = stem
    .split(/[-_\s]+/u)
    // Two characters is enough for a real name — "mj" — so the stopword list, not a
    // length threshold, is what keeps function words out.
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
  return words.length > 1 ? [...words, words.join(" ")] : words;
}

/**
 * The supplied image a beat should use, or undefined to generate one.
 * Longest key wins, so "peter parker" beats a bare "peter".
 */
export function matchImage(
  text: string,
  supplied: ReadonlyArray<SuppliedImage>,
): SuppliedImage | undefined {
  const haystack = ` ${text.toLowerCase().replace(/[^a-z0-9]+/gu, " ")} `;
  let best: { image: SuppliedImage; length: number } | undefined;

  for (const image of supplied) {
    for (const key of image.keys) {
      if (!haystack.includes(` ${key} `)) continue;
      if (best === undefined || key.length > best.length) {
        best = { image, length: key.length };
      }
    }
  }
  return best?.image;
}

/** A supplied image with the text that describes it, for embedding comparison. */
export interface DescribedImage extends SuppliedImage {
  /** From a sidecar `.txt` beside the file, or the filename words if there is none. */
  readonly description: string;
}

export interface EmbeddingMatch {
  readonly image: DescribedImage;
  readonly score: number;
}

/**
 * Pick the supplied image whose description is nearest the beat, by cosine similarity.
 *
 * This is the primary tier in the retrieval literature (Clips2Story, VideoRAG): encode
 * both sides into one space and compare. Filename matching is the documented LEXICAL
 * FALLBACK, which is what this repo had. The threshold matters more than it looks —
 * short phrases embed close together, so a low bar routes everything to photographs.
 */
export function bestByEmbedding(
  beatVector: ReadonlyArray<number>,
  images: ReadonlyArray<{ image: DescribedImage; vector: ReadonlyArray<number> }>,
  cosine: (a: ReadonlyArray<number>, b: ReadonlyArray<number>) => number,
  threshold: number,
): EmbeddingMatch | undefined {
  let best: EmbeddingMatch | undefined;
  for (const { image, vector } of images) {
    const score = cosine(beatVector, vector);
    if (best === undefined || score > best.score) best = { image, score };
  }
  return best !== undefined && best.score >= threshold ? best : undefined;
}
